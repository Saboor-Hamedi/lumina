import { BaseProvider } from './BaseProvider'
import type { ChatMessageParam, ChatStreamOptions } from './BaseProvider'
import type { ProviderConfig } from '../types/ai.types'
import { resolveMaxOutputTokens } from '../types/tokenConfig'
import { getDefaultModel } from './modelCatalog'
import {
  normalizePlanState,
  getPlanProgress,
  buildPlanContinuationPrompt,
  type LuminaPlanState
} from '../tools/updatePlan'

const OPENROUTER_CHAT_URL = 'https://openrouter.ai/api/v1/chat/completions'
const OPENROUTER_MODELS_URL = 'https://openrouter.ai/api/v1/models'
const MAX_TOOL_STEPS = 30

const OPENROUTER_HEADERS = {
  'HTTP-Referer': 'https://lumina.app',
  'X-Title': 'Brinsharp'
}

interface ParsedOpenRouterError {
  code: number
  message: string
  rawDetail: string
  providerName: string
}

function extractNestedMessage(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  if (trimmed.startsWith('{')) {
    try {
      const nested = JSON.parse(trimmed)
      const msg =
        nested?.error?.message ||
        nested?.message ||
        nested?.detail ||
        ''
      if (typeof msg === 'string' && msg.trim()) {
        return msg.trim()
      }
    } catch {
      // Fall through to plain text cleanup
    }
  }
  return trimmed
}

function cleanErrorSnippet(text: string): string {
  const withoutUrls = text.replace(/\s*:?\s*https?:\/\/\S+/gi, '').trim()
  const singleLine = withoutUrls.replace(/\s+/g, ' ').replace(/[.,;:\s]+$/, '')
  if (singleLine.length <= 180) return singleLine
  return `${singleLine.slice(0, 177).trimEnd()}...`
}

function parseOpenRouterError(status: number, payload: unknown): ParsedOpenRouterError {
  let obj: any = payload
  if (typeof payload === 'string') {
    const trimmed = payload.trim()
    if (trimmed.startsWith('{')) {
      try {
        obj = JSON.parse(trimmed)
      } catch {
        obj = { message: trimmed }
      }
    } else {
      obj = { message: trimmed }
    }
  }

  const errObj = obj?.error && typeof obj.error === 'object' ? obj.error : obj
  const code = Number(errObj?.code) || status || 500
  const message = typeof errObj?.message === 'string' ? errObj.message.trim() : ''
  const rawField =
    typeof errObj?.metadata?.raw === 'string'
      ? extractNestedMessage(errObj.metadata.raw)
      : ''
  const providerName =
    typeof errObj?.metadata?.provider_name === 'string'
      ? errObj.metadata.provider_name.trim()
      : ''

  return { code, message, rawDetail: rawField, providerName }
}

/**
 * Turns OpenRouter's verbose JSON error responses into short, human-readable messages.
 */
export function formatOpenRouterError(
  status: number,
  payload: unknown,
  model: string
): string {
  const { code, message, rawDetail, providerName } = parseOpenRouterError(status, payload)
  const combined = `${rawDetail} ${message}`.toLowerCase()
  const providerSuffix = providerName ? ` (${providerName})` : ''
  const modelLabel = model || 'This model'

  if (code === 429 || /rate[- ]?limit|too many requests|quota/i.test(combined)) {
    if (modelLabel.endsWith(':free') || modelLabel === 'openrouter/free' || /free|upstream/i.test(combined)) {
      return `${modelLabel} is temporarily rate-limited on OpenRouter${providerSuffix}. Retry in a moment or switch to another model.`
    }
    return `OpenRouter rate limit reached for ${modelLabel}${providerSuffix}. Wait a moment and try again, or switch models.`
  }

  if (code === 402 || /insufficient credits|more credits|afford/i.test(combined)) {
    return `Not enough OpenRouter credits for ${modelLabel}. Add credits on openrouter.ai or switch to a free model.`
  }

  if (code === 401 || /invalid api key|unauthorized|no auth credentials|user not found/i.test(combined)) {
    return 'OpenRouter sign-in expired or API key is invalid. Reconnect OpenRouter in Settings → Assistant.'
  }

  if (code === 403) {
    if (/moderat|flagged|policy|safety/i.test(combined)) {
      return `Request was blocked by the provider's content filter${providerSuffix}.`
    }
    return `Access denied by OpenRouter for ${modelLabel}${providerSuffix}. Check your account or try another model.`
  }

  if (code === 404 || /no endpoints found|not a valid model/i.test(combined)) {
    return `${modelLabel} is currently unavailable on OpenRouter. Try selecting another model.`
  }

  if (code === 400) {
    if (/tool|function.?call/i.test(combined)) {
      return `${modelLabel} does not support tool calling on OpenRouter. Try another model (e.g. Claude, GPT, Gemini, or DeepSeek).`
    }
    if (/context length|maximum context|too many tokens|token limit/i.test(combined)) {
      return `This conversation exceeds ${modelLabel}'s context limit. Start a new chat or switch to a larger-context model.`
    }
  }

  if (code === 502 || code === 503 || code === 504 || /overloaded|temporarily unavailable/i.test(combined)) {
    return `The model provider${providerSuffix} is temporarily unavailable for ${modelLabel}. Retry shortly or switch models.`
  }

  const bestText = cleanErrorSnippet(
    rawDetail || (message && message !== 'Provider returned error' ? message : '')
  )
  if (bestText) {
    return `OpenRouter error (${code}): ${bestText}.`
  }
  return `OpenRouter request failed (${code}). Please try again or switch models.`
}

function toOpenRouterTools(tools: Record<string, any> = {}) {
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

function serializeToolResult(result: unknown): string {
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

export interface DiscoveredOpenRouterModel {
  id: string
  name: string
  isFree: boolean
  contextLength?: number
}

const FEATURED_MODEL_PREFIXES = [
  'stealth/',
  'openrouter/',
  'anthropic/claude',
  'openai/gpt',
  'google/gemini',
  'deepseek/',
  'meta-llama/',
  'qwen/'
]

const OPENROUTER_MODELS_CACHE_TTL_MS = 5 * 60 * 1000
let cachedOpenRouterModels: {
  keyHash: string
  fetchedAt: number
  models: DiscoveredOpenRouterModel[]
} | null = null

/**
 * Fetches ALL live conversational models from OpenRouter (including newly released
 * stealth models like `stealth/tinsel-alpha` and `:free` models), cached for 5 minutes
 * so Settings opens instantly while `forceRefresh` fetches fresh releases on demand.
 */
export async function discoverOpenRouterModels(
  apiKey?: string,
  forceRefresh = false
): Promise<DiscoveredOpenRouterModel[]> {
  const trimmedKey = apiKey?.trim() || ''
  const keyHash = trimmedKey ? `${trimmedKey.slice(0, 12)}:${trimmedKey.length}` : 'anon'
  const now = Date.now()
  if (
    !forceRefresh &&
    cachedOpenRouterModels &&
    cachedOpenRouterModels.keyHash === keyHash &&
    now - cachedOpenRouterModels.fetchedAt < OPENROUTER_MODELS_CACHE_TTL_MS
  ) {
    return cachedOpenRouterModels.models
  }

  const headers: Record<string, string> = { ...OPENROUTER_HEADERS }
  if (trimmedKey) {
    headers.Authorization = `Bearer ${trimmedKey}`
  }

  const response = await fetch(OPENROUTER_MODELS_URL, { headers })
  if (!response.ok) {
    throw new Error(`OpenRouter models request failed (${response.status})`)
  }

  const payload = await response.json()
  const rawList: any[] = Array.isArray(payload?.data) ? payload.data : []

  const parsed: DiscoveredOpenRouterModel[] = []
  for (const item of rawList) {
    const id = typeof item?.id === 'string' ? item.id.trim() : ''
    if (!id) continue
    const promptPrice = Number(item?.pricing?.prompt ?? NaN)
    const completionPrice = Number(item?.pricing?.completion ?? NaN)
    const isFree =
      id.endsWith(':free') ||
      id === 'openrouter/free' ||
      id.startsWith('stealth/') ||
      (Number.isFinite(promptPrice) &&
        Number.isFinite(completionPrice) &&
        promptPrice === 0 &&
        completionPrice === 0)

    const contextLength =
      typeof item?.context_length === 'number' && item.context_length > 0
        ? item.context_length
        : undefined

    const rawName = typeof item?.name === 'string' && item.name.trim() ? item.name.trim() : id
    const cleanName = isFree && !/\bfree\b/i.test(rawName) ? `${rawName} (Free)` : rawName
    parsed.push({ id, name: cleanName, isFree, contextLength })
  }

  const scoreModel = (m: DiscoveredOpenRouterModel): number => {
    let score = 0
    if (m.id.startsWith('stealth/')) score += 260
    if (m.isFree) score += 200
    const featuredIdx = FEATURED_MODEL_PREFIXES.findIndex((p) => m.id.startsWith(p))
    if (featuredIdx >= 0) score += 100 - featuredIdx * 10
    return score
  }

  parsed.sort((a, b) => scoreModel(b) - scoreModel(a) || a.name.localeCompare(b.name))
  cachedOpenRouterModels = { keyHash, fetchedAt: now, models: parsed }
  return parsed
}

/**
 * OpenRouter Provider.
 * Streams chat completions and multi-step tool calls through OpenRouter's
 * OpenAI-compatible `/v1/chat/completions` SSE endpoint.
 */
export class OpenRouterProvider extends BaseProvider {
  constructor(config: ProviderConfig = {}) {
    super(config)
    this.baseUrl = OPENROUTER_CHAT_URL
    this.defaultModel = getDefaultModel('openrouter') || 'openrouter/free'
    this.id = 'openrouter'
    this.name = 'OpenRouter'
  }

  async *chatStream(
    messages: ChatMessageParam[],
    options: ChatStreamOptions = {}
  ): AsyncGenerator<string, void, unknown> {
    if (!this.config.apiKey) {
      throw new Error('OpenRouter is not connected. Sign in with OpenRouter in AI Settings.')
    }

    const sdkTools = (options.tools || {}) as Record<string, any>
    const openRouterTools = toOpenRouterTools(sdkTools)
    const onToolActivity = options.onToolActivity as
      | ((toolName: string, args: Record<string, any>, result: any) => void)
      | undefined
    const onHeartbeat = options.onHeartbeat as (() => void) | undefined
    const onThinkingStatusUpdate = options.onThinkingStatusUpdate as
      | ((status: string) => void)
      | undefined
    let lastBeatAt = 0
    const beat = (force = false) => {
      const now = Date.now()
      if (!force && now - lastBeatAt < 150) return
      lastBeatAt = now
      try {
        onHeartbeat?.()
      } catch (_) {}
    }

    const conversation: any[] = [...messages]
    const model = options.model || this.defaultModel
    let emittedVisibleText = false
    let executedToolCalls = 0
    let hitStepLimit = false
    let latestPlan: LuminaPlanState | null = null
    let autoContinueCount = 0
    const MAX_AUTO_CONTINUES = 2

    const streamCompletion = async function* (
      self: OpenRouterProvider,
      payload: Record<string, any>,
      stepIdx: number
    ): AsyncGenerator<
      string,
      {
        assistantContent: string
        pendingToolCalls: Array<{ id: string; name: string; argumentsText: string }>
        finishReason: string | null
      },
      unknown
    > {
      beat()
      const response = await fetch(self.baseUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${self.config.apiKey}`,
          ...OPENROUTER_HEADERS
        },
        body: JSON.stringify(payload),
        signal: options.signal
      })

      if (!response.ok) {
        const errorText = await response.text()
        throw new Error(formatOpenRouterError(response.status, errorText, model))
      }

      beat()
      let assistantContent = ''
      let finishReason: string | null = null
      let notifiedReasoning = false
      const toolCallsByIndex = new Map<
        number,
        { id: string; name: string; argumentsText: string }
      >()

      for await (const chunk of self.parseSSE(response, beat)) {
        if (options.signal?.aborted) break
        beat()
        if (chunk?.error) {
          throw new Error(
            formatOpenRouterError(Number(chunk.error?.code) || 500, { error: chunk.error }, model)
          )
        }
        const choice = chunk?.choices?.[0]
        if (typeof choice?.finish_reason === 'string' && choice.finish_reason) {
          finishReason = choice.finish_reason
        }
        const delta = choice?.delta
        const reasoning = delta?.reasoning ?? delta?.reasoning_content
        if (reasoning && !notifiedReasoning) {
          notifiedReasoning = true
          onThinkingStatusUpdate?.('Thinking...')
        }
        const content = delta?.content
        if (content) {
          assistantContent += content
          emittedVisibleText = true
          yield content
        }
        if (Array.isArray(delta?.tool_calls)) {
          for (const tc of delta.tool_calls) {
            const idx = typeof tc.index === 'number' ? tc.index : 0
            const existing = toolCallsByIndex.get(idx) || {
              id: tc.id || `call_${stepIdx}_${idx}`,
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

      return {
        assistantContent,
        pendingToolCalls: Array.from(toolCallsByIndex.values()).filter((tc) => tc.name),
        finishReason
      }
    }

    for (let step = 0; step < MAX_TOOL_STEPS; step++) {
      if (options.signal?.aborted) break

      const bodyPayload: Record<string, any> = {
        model,
        messages: conversation,
        temperature: options.temperature ?? 0.7,
        max_tokens: resolveMaxOutputTokens(options.max_tokens),
        stream: true
      }

      if (openRouterTools.length > 0) {
        bodyPayload.tools = openRouterTools
        bodyPayload.tool_choice = 'auto'
      }

      const stepResult = yield* streamCompletion(this, bodyPayload, step)
      const { assistantContent, pendingToolCalls, finishReason } = stepResult

      if (pendingToolCalls.length === 0) {
        // Self-aware plan check: if Lumina stopped while plan steps are still unfinished,
        // automatically nudge it to fix/complete the remaining steps (bounded).
        if (
          latestPlan &&
          !getPlanProgress(latestPlan).isComplete &&
          autoContinueCount < MAX_AUTO_CONTINUES &&
          step < MAX_TOOL_STEPS - 1 &&
          !options.signal?.aborted
        ) {
          autoContinueCount += 1
          if (assistantContent.trim()) {
            conversation.push({ role: 'assistant', content: assistantContent })
          }
          conversation.push({
            role: 'user',
            content: buildPlanContinuationPrompt(latestPlan)
          })
          onThinkingStatusUpdate?.('Continuing unfinished plan...')
          continue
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
        if (options.signal?.aborted) break
        beat()

        let parsedArgs: Record<string, any> = {}
        let parseFailed = false
        try {
          parsedArgs = tc.argumentsText ? JSON.parse(tc.argumentsText) : {}
        } catch {
          parseFailed = true
          parsedArgs = {}
        }

        let toolResult: any
        if (parseFailed) {
          toolResult = {
            success: false,
            error:
              finishReason === 'length'
                ? 'Tool call arguments were truncated because max output tokens was reached. Break the edit into smaller steps or shorter content.'
                : 'Invalid JSON in tool call arguments. Please retry with valid JSON arguments.'
          }
          onToolActivity?.(tc.name, parsedArgs, toolResult)
        } else {
          onToolActivity?.(tc.name, parsedArgs, null)
          toolResult = { success: false, error: `Unknown tool: ${tc.name}` }
          if (sdkTools[tc.name]?.execute) {
            try {
              toolResult = await sdkTools[tc.name].execute(parsedArgs)
            } catch (err: any) {
              toolResult = { success: false, error: err?.message || String(err) }
            }
          }
          onToolActivity?.(tc.name, parsedArgs, toolResult)
        }

        beat()
        executedToolCalls += 1
        if (tc.name === 'updatePlan' && toolResult?.success !== false && toolResult?.result) {
          const normalized = normalizePlanState(toolResult.result)
          if (normalized) latestPlan = normalized
        }
        conversation.push({
          role: 'tool',
          tool_call_id: tc.id,
          content: serializeToolResult(toolResult)
        })
      }

      if (step === MAX_TOOL_STEPS - 1) {
        hitStepLimit = true
      }
    }

    // If the model hit the step limit or finished tool calls without emitting any summary text,
    // run one final tool-free wrap-up turn so the user always gets a clear status update.
    if (!options.signal?.aborted && (hitStepLimit || (executedToolCalls > 0 && !emittedVisibleText))) {
      onThinkingStatusUpdate?.('Summarizing progress...')
      const wrapUpMessages = [
        ...conversation,
        {
          role: 'user',
          content: hitStepLimit
            ? 'You reached the per-turn tool step limit. Summarize clearly what you have completed so far and what still remains so I can ask you to continue.'
            : 'Provide a concise summary of the tool actions you just completed and the results.'
        }
      ]
      yield* streamCompletion(
        this,
        {
          model,
          messages: wrapUpMessages,
          temperature: options.temperature ?? 0.5,
          max_tokens: resolveMaxOutputTokens(options.max_tokens),
          stream: true
        },
        MAX_TOOL_STEPS
      )
    }
  }
}
