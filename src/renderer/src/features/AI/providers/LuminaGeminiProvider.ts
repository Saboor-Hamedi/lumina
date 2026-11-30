/**
 * LuminaGeminiProvider.ts - Google Gemini AI Provider
 *
 * Streams chat completions and multi-step native function calling via Google's
 * native Gemini REST SSE endpoint (`generativelanguage.googleapis.com/v1beta/models/...:streamGenerateContent?alt=sse`),
 * reusing `BaseProvider.parseSSE` with zero extra SDK dependencies.
 */

import { BaseProvider } from './BaseProvider'
import type { ProviderConfig } from '../types/ai.types'
import { getDefaultModel } from './modelCatalog'
import type { ChatMessageParam, ChatStreamOptions } from './BaseProvider'
import { LUMINA_PATTERNS, normalizeApiKey } from '../../voice/LuminaVoicePatterns'

const GEMINI_MODELS_LIST_URL = 'https://generativelanguage.googleapis.com/v1beta/models'

interface RawGeminiModel {
  name?: string
  displayName?: string
  supportedGenerationMethods?: string[]
}

/**
 * Recursively strips JSON Schema fields not accepted by Google's Gemini
 * `FunctionDeclaration.parameters` schema (`$schema`, `additionalProperties`, etc.).
 */
export function sanitizeGeminiSchema(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object') {
    return { type: 'object', properties: {} }
  }
  const src = raw as Record<string, any>
  const out: Record<string, unknown> = {}

  if (typeof src.type === 'string') {
    out.type = src.type
  } else if (Array.isArray(src.type)) {
    const firstValid = src.type.find((t) => typeof t === 'string' && t !== 'null')
    if (firstValid) out.type = firstValid
  }

  if (typeof src.description === 'string' && src.description.trim()) {
    out.description = src.description.trim()
  }

  if (Array.isArray(src.enum) && src.enum.length > 0) {
    out.enum = src.enum.map((v) => String(v))
    if (!out.type) out.type = 'string'
  }

  if (src.properties && typeof src.properties === 'object') {
    const cleanProps: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(src.properties)) {
      cleanProps[k] = sanitizeGeminiSchema(v)
    }
    out.properties = cleanProps
    if (!out.type) out.type = 'object'
  }

  if (Array.isArray(src.required) && src.required.length > 0) {
    out.required = src.required.filter((r) => typeof r === 'string')
  }

  if (src.items && typeof src.items === 'object') {
    out.items = sanitizeGeminiSchema(src.items)
    if (!out.type) out.type = 'array'
  }

  if (!out.type) {
    out.type = 'string'
  }
  return out
}

/**
 * Converts Lumina AI SDK tools into Gemini `functionDeclarations` format.
 */
export function toGeminiFunctionDeclarations(tools: Record<string, any> = {}) {
  return Object.entries(tools).flatMap(([name, tool]) => {
    const schema = tool?.inputSchema?.jsonSchema || tool?.inputSchema
    if (!tool?.execute || !schema || typeof schema !== 'object') return []
    return [
      {
        name,
        description: String(tool.description || name).slice(0, 1024),
        parameters: sanitizeGeminiSchema(schema)
      }
    ]
  })
}

function serializeGeminiToolResult(result: unknown): Record<string, unknown> {
  try {
    if (result && typeof result === 'object' && !Array.isArray(result)) {
      const compact = { ...(result as Record<string, unknown>) }
      delete compact.writtenContent
      const serialized = JSON.stringify(compact)
      if (serialized.length <= 12000) return compact
      return {
        success: compact.success ?? true,
        summary: String(compact.summary || serialized.slice(0, 4000))
      }
    }
    return { result: typeof result === 'string' ? result.slice(0, 12000) : result }
  } catch {
    return { result: String(result) }
  }
}

async function fetchRawGeminiModels(apiKey: string): Promise<RawGeminiModel[]> {
  const key = normalizeApiKey(apiKey)
  if (!key) return []
  const url = `${GEMINI_MODELS_LIST_URL}?pageSize=100`
  const res = await fetch(url, {
    headers: {
      'x-goog-api-key': key
    }
  })
  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(`Gemini model discovery failed (HTTP ${res.status}): ${errText}`)
  }
  const data = (await res.json().catch(() => null)) as { models?: RawGeminiModel[] } | null
  return Array.isArray(data?.models) ? data.models : []
}

function rankGeminiModel(id: string): number {
  const lower = id.toLowerCase()
  let score = 0
  // Prioritize Gemini 3 Flash first (verified active free-tier quota)
  if (lower === 'gemini-3-flash-preview' || lower === 'gemini-3-flash') score += 900
  if (lower.includes('3.5')) score += 600
  else if (lower.includes('3.1')) score += 500
  else if (lower.includes('gemini-3')) score += 480
  else if (lower.includes('2.5')) score += 200
  if (lower.includes('flash') && !lower.includes('lite')) score += 100
  else if (lower.includes('flash-lite')) score += 85
  else if (lower.includes('pro')) score += 10
  if (lower.includes('exp') || lower.includes('thinking')) score -= 25
  return score
}

/**
 * Queries Google's `/v1beta/models` endpoint for conversational Gemini models
 * actually enabled on the user's API key, filtering out retired 1.x/2.x models
 * and non-chat models (Genie, Imagen, Veo, embeddings), and sorting Flash models first.
 */
export async function discoverGeminiChatModels(
  apiKey: string
): Promise<Array<{ id: string; name: string }>> {
  const raw = await fetchRawGeminiModels(apiKey)

  const filterWith = (excludeRe: RegExp) =>
    raw
      .filter((m) => {
        const methods = m.supportedGenerationMethods || []
        const name = m.name || ''
        return methods.includes('generateContent') && /gemini/i.test(name) && !excludeRe.test(name)
      })
      .map((m) => {
        const id = String(m.name || '').replace(LUMINA_PATTERNS.modelPathPrefix, '')
        return {
          id,
          name: m.displayName?.trim() || id
        }
      })
      .sort((a, b) => rankGeminiModel(b.id) - rankGeminiModel(a.id))

  // Prefer Gemini 3.x+; fall back to 2.5 if an older key has no 3.x models yet
  const preferred = filterWith(LUMINA_PATTERNS.excludedGeminiChatModels)
  return preferred.length > 0 ? preferred : filterWith(LUMINA_PATTERNS.excludedGeminiNonChatModels)
}

/**
 * Queries Google's `/v1beta/models` endpoint for real-time Live Audio models
 * supporting `bidiGenerateContent` on the user's API key.
 */
export async function discoverGeminiLiveModels(apiKey: string): Promise<string[]> {
  try {
    const raw = await fetchRawGeminiModels(apiKey)
    const live = raw
      .filter((m) => (m.supportedGenerationMethods || []).includes('bidiGenerateContent'))
      .map((m) => String(m.name || '').trim())
      .filter(Boolean)

    // Prioritize native-audio models first, then newest version
    return live.sort((a, b) => {
      const aNative = /native-audio/i.test(a) ? 1000 : 0
      const bNative = /native-audio/i.test(b) ? 1000 : 0
      return bNative + rankGeminiModel(b) - (aNative + rankGeminiModel(a))
    })
  } catch {
    return []
  }
}

export class LuminaGeminiProvider extends BaseProvider {
  constructor(config: ProviderConfig = {}) {
    super(config)
    this.baseUrl = 'https://generativelanguage.googleapis.com/v1beta/models'
    this.defaultModel = getDefaultModel('gemini') || 'gemini-3-flash-preview'
    this.id = 'gemini'
    this.name = 'Gemini'
  }

  async *chatStream(
    messages: ChatMessageParam[],
    options: ChatStreamOptions = {}
  ): AsyncGenerator<string, void, unknown> {
    const cleanKey = normalizeApiKey(this.config.apiKey)
    if (!cleanKey) {
      throw new Error('Missing Gemini API Key')
    }

    const modelId = String(options.model || this.defaultModel).replace(
      LUMINA_PATTERNS.modelPathPrefix,
      ''
    )
    // Ensure generous output token budget (8192 default) so Gemini 3 Flash thinking + answer never hits MAX_TOKENS
    const maxOutputTokens = Math.max(options.max_tokens || 8192, 4096)

    const sdkTools = (options.tools || {}) as Record<string, any>
    const functionDeclarations = toGeminiFunctionDeclarations(sdkTools)
    const onToolActivity = options.onToolActivity as
      | ((toolName: string, args: Record<string, any>, result: any) => void)
      | undefined

    // Convert Lumina chat messages into native Gemini `systemInstruction` + `contents`
    const systemParts: string[] = []
    const contents: Array<{ role: 'user' | 'model'; parts: Array<Record<string, any>> }> = []

    const extractMessageText = (rawContent: unknown): string => {
      if (typeof rawContent === 'string') return rawContent
      if (Array.isArray(rawContent)) {
        return rawContent
          .map((item: any) =>
            typeof item === 'string'
              ? item
              : typeof item?.text === 'string'
                ? item.text
                : ''
          )
          .filter(Boolean)
          .join('\n')
      }
      return rawContent ? String(rawContent) : ''
    }

    for (const msg of messages) {
      const text = extractMessageText(msg.content)
      if (!text.trim()) continue
      if (msg.role === 'system') {
        systemParts.push(text)
      } else {
        const geminiRole: 'user' | 'model' = msg.role === 'assistant' ? 'model' : 'user'
        const prev = contents[contents.length - 1]
        if (prev && prev.role === geminiRole) {
          prev.parts.push({ text })
        } else {
          contents.push({ role: geminiRole, parts: [{ text }] })
        }
      }
    }

    // Gemini native API requires the first turn in `contents` to have role 'user'
    if (contents.length === 0) {
      contents.push({ role: 'user', parts: [{ text: 'Hello' }] })
    } else if (contents[0].role !== 'user') {
      contents.unshift({ role: 'user', parts: [{ text: 'Continue.' }] })
    }

    const url = `${this.baseUrl}/${encodeURIComponent(modelId)}:streamGenerateContent?alt=sse`
    const maxSteps = 8

    for (let step = 0; step < maxSteps; step++) {
      const body: Record<string, any> = {
        contents,
        generationConfig: {
          temperature: options.temperature ?? 0.7,
          maxOutputTokens
        }
      }
      if (systemParts.length > 0) {
        body.systemInstruction = {
          parts: [{ text: systemParts.join('\n\n') }]
        }
      }
      if (functionDeclarations.length > 0) {
        body.tools = [{ functionDeclarations }]
      }

      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': cleanKey
        },
        body: JSON.stringify(body),
        signal: options.signal
      })

      if (!response.ok) {
        const errorText = await response.text()
        console.warn(`[LuminaGeminiProvider] HTTP ${response.status} on model "${modelId}":`, errorText)
        if (response.status === 429 && LUMINA_PATTERNS.quotaZeroLimit.test(errorText)) {
          throw new Error(
            `Model "${modelId}" has 0 free-tier quota on this Gemini key. Switch to Gemini 3 Flash (gemini-3-flash-preview) in Settings > AI Assistant.`
          )
        }
        if (response.status === 429) {
          const retryMatch = errorText.match(LUMINA_PATTERNS.retryDelayHint)
          const retryHint = retryMatch ? ` Retry in ${retryMatch[1]}.` : ''
          throw new Error(
            `Gemini rate limit (429 RESOURCE_EXHAUSTED) on "${modelId}".${retryHint}`
          )
        }
        throw new Error(`Gemini API Error (${response.status}) on "${modelId}": ${errorText}`)
      }

      const modelTurnParts: Array<Record<string, any>> = []
      const pendingCalls: Array<{ name: string; args: Record<string, any> }> = []

      // Reuse BaseProvider's SSE parser on native Gemini `candidates[0].content.parts`
      for await (const chunk of this.parseSSE(response)) {
        const candidate = chunk?.candidates?.[0]
        const parts = candidate?.content?.parts
        if (Array.isArray(parts)) {
          for (const part of parts) {
            if (part?.thought) continue
            if (typeof part?.text === 'string' && part.text.length > 0) {
              modelTurnParts.push({ text: part.text })
              yield part.text
            }
            if (part?.functionCall && typeof part.functionCall.name === 'string') {
              // Preserve the exact part (including thoughtSignature for Gemini 3 models)
              modelTurnParts.push(part)
              pendingCalls.push({
                name: part.functionCall.name,
                args:
                  part.functionCall.args && typeof part.functionCall.args === 'object'
                    ? part.functionCall.args
                    : {}
              })
            }
          }
        }
        if (candidate?.finishReason === 'MAX_TOKENS') {
          console.warn(
            `[LuminaGeminiProvider] Stream truncated with finishReason=MAX_TOKENS (cap=${maxOutputTokens}) on "${modelId}"`
          )
        }
      }

      if (pendingCalls.length === 0) {
        break
      }

      contents.push({ role: 'model', parts: modelTurnParts })

      const responseParts: Array<Record<string, any>> = []
      for (const call of pendingCalls) {
        const tool = sdkTools[call.name]
        let toolResult: any
        if (!tool?.execute) {
          toolResult = { success: false, error: `Unknown tool "${call.name}"` }
        } else {
          try {
            onToolActivity?.(call.name, call.args, null)
            toolResult = await tool.execute(call.args)
            onToolActivity?.(call.name, call.args, toolResult)
          } catch (err: any) {
            toolResult = { success: false, error: err?.message || `Failed to execute ${call.name}` }
            onToolActivity?.(call.name, call.args, toolResult)
          }
        }

        responseParts.push({
          functionResponse: {
            name: call.name,
            response: serializeGeminiToolResult(toolResult)
          }
        })
      }

      contents.push({ role: 'user', parts: responseParts })
    }
  }
}
