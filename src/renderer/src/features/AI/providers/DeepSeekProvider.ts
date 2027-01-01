import { BaseProvider } from './BaseProvider'
import type { ProviderConfig } from '../types/ai.types'
import { resolveDeepSeekMaxTokens } from '../types/tokenConfig'
import type { ChatMessageParam, ChatStreamOptions } from './BaseProvider'
import {
  buildLuminaProAuthHeaders,
  fetchLuminaProStatus,
  getLuminaProChatUrl,
  getStoredRefreshToken,
  isLuminaOffline,
  LUMINA_PRO_QUOTA_EVENT,
  refreshLuminaAuthSession
} from '../../../core/luminaProClient'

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
 * Managed Lumina AI Provider (internally id `'deepseek'`, backed by Lumina's
 * server-side proxy at `https://share.luminatabula.com/api/pro/chat`).
 *
 * Users never supply a DeepSeek API key: guests get a starter trial, signed-in
 * accounts get 250k tokens, Polar Pro subscribers get 5M/mo, and admins are unlimited.
 */
export class DeepSeekProvider extends BaseProvider {
  constructor(config: ProviderConfig = {}) {
    super(config)
    this.baseUrl = getLuminaProChatUrl()
    this.defaultModel = 'deepseek-chat'
    this.id = 'deepseek'
    this.name = 'Brinsharp AI'
  }

  async *chatStream(
    messages: ChatMessageParam[],
    options: ChatStreamOptions = {}
  ): AsyncGenerator<string, void, unknown> {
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
      const requestedModel = options.model || this.defaultModel
      const modelId = requestedModel === 'deepseek-reasoner' ? 'deepseek-reasoner' : 'deepseek-chat'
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

      if (isLuminaOffline()) {
        throw new Error("You're offline. Connect to the internet to use Brinsharp AI.")
      }

      const authHeaders = buildLuminaProAuthHeaders()
      let response = await fetch(getLuminaProChatUrl(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders
        },
        body: JSON.stringify(bodyPayload),
        signal: options.signal
      })

      if ((response.status === 401 || response.status === 402) && getStoredRefreshToken()) {
        const refreshedToken = await refreshLuminaAuthSession()
        if (refreshedToken) {
          response = await fetch(getLuminaProChatUrl(), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...buildLuminaProAuthHeaders(refreshedToken)
            },
            body: JSON.stringify(bodyPayload),
            signal: options.signal
          })
        }
      }

      if (!response.ok) {
        const errorText = await response.text().catch(() => '')
        let parsedErr: { error?: string; code?: string; tier?: string } | null = null
        try {
          parsedErr = JSON.parse(errorText)
        } catch {
          parsedErr = null
        }

        if (response.status === 402 || parsedErr?.code === 'QUOTA_EXCEEDED') {
          if (typeof window !== 'undefined') {
            window.dispatchEvent(
              new CustomEvent(LUMINA_PRO_QUOTA_EVENT, {
                detail: { tier: parsedErr?.tier || 'guest' }
              })
            )
          }
          throw new Error(
            parsedErr?.error ||
              'Brinsharp AI token limit reached. Upgrade to Brinsharp Pro in Settings → AI Assistant to continue.'
          )
        }

        throw new Error(
          'Brinsharp AI is temporarily unavailable. Please try again in a moment, or switch providers in Settings.'
        )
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
        if (typeof window !== 'undefined') {
          setTimeout(() => {
            void fetchLuminaProStatus().catch(() => {})
          }, 1800)
        }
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
