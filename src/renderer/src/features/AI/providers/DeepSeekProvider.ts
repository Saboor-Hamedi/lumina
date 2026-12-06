import { BaseProvider } from './BaseProvider'
import type { ProviderConfig } from '../types/ai.types'
import { resolveDeepSeekMaxTokens } from '../types/tokenConfig'
import { getDefaultModel } from './modelCatalog'
import type { ChatMessageParam, ChatStreamOptions } from './BaseProvider'

function toDeepSeekTools(tools: Record<string, any> = {}) {
  return Object.entries(tools).flatMap(([name, tool]) => {
    const schema = tool?.inputSchema?.jsonSchema || tool?.inputSchema
    if (!tool?.execute || !schema || typeof schema !== 'object') return []
    return [
      {
        type: 'function' as const,
        function: {
          name,
          description: tool.description || name,
          parameters: schema as Record<string, unknown>
        }
      }
    ]
  })
}

function serializeDeepSeekToolResult(result: unknown): string {
  try {
    if (typeof result === 'string') return result.slice(0, 12000)
    if (result && typeof result === 'object') {
      const compact = { ...(result as Record<string, unknown>) }
      delete compact.writtenContent
      return JSON.stringify(compact).slice(0, 12000)
    }
    return JSON.stringify(result) || String(result)
  } catch {
    return String(result)
  }
}

/**
 * DeepSeek AI Provider.
 * Streams chat completions and multi-step tool calls using DeepSeek's
 * OpenAI-compatible SSE endpoint (`https://api.deepseek.com/chat/completions`).
 */
export class DeepSeekProvider extends BaseProvider {
  constructor(config: ProviderConfig = {}) {
    super(config)
    this.baseUrl = 'https://api.deepseek.com/chat/completions'
    this.defaultModel = getDefaultModel('deepseek') || 'deepseek-flash'
    this.id = 'deepseek'
    this.name = 'DeepSeek'
  }

  async *chatStream(
    messages: ChatMessageParam[],
    options: ChatStreamOptions = {}
  ): AsyncGenerator<string, void, unknown> {
    if (!this.config.apiKey) {
      throw new Error('Missing DeepSeek API Key')
    }

    const sdkTools = (options.tools || {}) as Record<string, any>
    const dsTools = toDeepSeekTools(sdkTools)
    const onToolActivity = options.onToolActivity as
      | ((toolName: string, args: Record<string, any>, result: any) => void)
      | undefined
    const onHeartbeat = options.onHeartbeat as (() => void) | undefined
    const beat = () => {
      try {
        onHeartbeat?.()
      } catch (_) {}
    }
    const conversation: any[] = [...messages]
    const maxSteps = 30

    for (let step = 0; step < maxSteps; step++) {
      const modelId = options.model || this.defaultModel
      const bodyPayload: Record<string, any> = {
        model: modelId,
        messages: conversation,
        temperature: options.temperature ?? 0.7,
        max_tokens: resolveDeepSeekMaxTokens(modelId, options.max_tokens),
        thinking: { type: 'disabled' },
        stream: true
      }

      if (dsTools.length > 0) {
        bodyPayload.tools = dsTools
        bodyPayload.tool_choice = 'auto'
      }

      const response = await fetch(this.baseUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.config.apiKey}`
        },
        body: JSON.stringify(bodyPayload),
        signal: options.signal
      })

      if (!response.ok) {
        const errorText = await response.text()
        throw new Error(`DeepSeek API Error (${response.status}): ${errorText}`)
      }

      let assistantContent = ''
      const toolCallsByIndex = new Map<
        number,
        { id: string; name: string; argumentsText: string }
      >()

      for await (const chunk of this.parseSSE(response, beat)) {
        beat()
        const delta = chunk?.choices?.[0]?.delta
        const content = delta?.content
        if (content) {
          assistantContent += content
          yield content
        }
        if (Array.isArray(delta?.tool_calls)) {
          for (const tc of delta.tool_calls) {
            const idx = typeof tc.index === 'number' ? tc.index : 0
            const existing = toolCallsByIndex.get(idx) || {
              id: tc.id || `call_${step}_${idx}`,
              name: '',
              argumentsText: ''
            }
            if (tc.id) existing.id = tc.id
            if (tc.function?.name) existing.name += tc.function.name
            if (tc.function?.arguments) existing.argumentsText += tc.function.arguments
            toolCallsByIndex.set(idx, existing)
          }
        }
      }

      const pendingToolCalls = Array.from(toolCallsByIndex.values()).filter((tc) => tc.name)
      if (pendingToolCalls.length === 0) {
        break
      }

      conversation.push({
        role: 'assistant',
        content: assistantContent || null,
        tool_calls: pendingToolCalls.map((tc) => ({
          id: tc.id,
          type: 'function',
          function: {
            name: tc.name,
            arguments: tc.argumentsText || '{}'
          }
        }))
      })

      for (const tc of pendingToolCalls) {
        let parsedArgs: Record<string, any> = {}
        try {
          parsedArgs = tc.argumentsText ? JSON.parse(tc.argumentsText) : {}
        } catch {
          parsedArgs = {}
        }

        const tool = sdkTools[tc.name]
        let toolResult: any
        if (!tool?.execute) {
          toolResult = { success: false, error: `Unknown tool "${tc.name}"` }
        } else {
          try {
            onToolActivity?.(tc.name, parsedArgs, null)
            toolResult = await tool.execute(parsedArgs)
            onToolActivity?.(tc.name, parsedArgs, toolResult)
          } catch (err: any) {
            toolResult = { success: false, error: err?.message || `Failed to execute ${tc.name}` }
            onToolActivity?.(tc.name, parsedArgs, toolResult)
          }
        }

        conversation.push({
          role: 'tool',
          tool_call_id: tc.id,
          content: serializeDeepSeekToolResult(toolResult)
        })
      }
    }
  }
}
