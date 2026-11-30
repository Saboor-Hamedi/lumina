/**
 * LuminaGeminiProvider.ts - Google Gemini AI Provider
 *
 * Mirrors `DeepSeekProvider.ts` and streams chat completions via Google's
 * OpenAI-compatible SSE endpoint (`generativelanguage.googleapis.com/v1beta/openai/chat/completions`),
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

    // Convert Lumina chat messages into native Gemini `systemInstruction` + `contents`
    const systemParts: string[] = []
    const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = []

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

    // Reuse BaseProvider's SSE parser on native Gemini `candidates[0].content.parts`
    for await (const chunk of this.parseSSE(response)) {
      const candidate = chunk?.candidates?.[0]
      const parts = candidate?.content?.parts
      if (Array.isArray(parts)) {
        for (const part of parts) {
          if (part?.thought) continue
          if (typeof part?.text === 'string' && part.text.length > 0) {
            yield part.text
          }
        }
      }
      if (candidate?.finishReason === 'MAX_TOKENS') {
        console.warn(
          `[LuminaGeminiProvider] Stream truncated with finishReason=MAX_TOKENS (cap=${maxOutputTokens}) on "${modelId}"`
        )
      }
    }
  }
}
