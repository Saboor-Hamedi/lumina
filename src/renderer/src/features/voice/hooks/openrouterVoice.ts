import type { DeepSeekVoiceId } from './deepseekVoice'

const OPENROUTER_TTS_URL = 'https://openrouter.ai/api/v1/audio/speech'
const OPENROUTER_TTS_MODEL = 'openai/gpt-4o-mini-tts-2025-12-15'
const OPENAI_TTS_URL = 'https://api.openai.com/v1/audio/speech'
const OPENAI_TTS_MODEL = 'gpt-4o-mini-tts'

/**
 * Maps Lumina's voice selection (`stella` / `tide`) to natural neural voices.
 * - `stella` -> `nova` (warm, expressive female neural voice)
 * - `tide`   -> `onyx` (warm, deep male neural voice)
 */
export function resolveOpenRouterVoiceName(voiceId: DeepSeekVoiceId): 'nova' | 'onyx' {
  return voiceId === 'tide' ? 'onyx' : 'nova'
}

/**
 * DRY helper that streams raw 24kHz 16-bit signed little-endian linear PCM from any
 * OpenAI-compatible `/audio/speech` endpoint (OpenAI or OpenRouter).
 */
async function streamOpenAICompatibleSpeechPcm(
  endpoint: string,
  model: string,
  label: string,
  text: string,
  apiKey: string,
  voiceId: DeepSeekVoiceId,
  onChunk: (floats: Float32Array<ArrayBuffer>) => void,
  extraHeaders: Record<string, string> = {},
  signal?: AbortSignal
): Promise<void> {
  const cleanText = text.trim()
  if (!cleanText) return
  const key = apiKey.trim()
  if (!key) {
    throw new Error('Sign in to Brinsharp AI or add an API key in Settings > AI Assistant.')
  }

  const controller = new AbortController()
  const onCallerAbort = () => controller.abort()
  if (signal) {
    if (signal.aborted) {
      controller.abort()
    } else {
      signal.addEventListener('abort', onCallerAbort, { once: true })
    }
  }
  const timeoutId = setTimeout(() => controller.abort(), 18_000)

  let response: Response
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        ...extraHeaders
      },
      body: JSON.stringify({
        model,
        input: cleanText,
        voice: resolveOpenRouterVoiceName(voiceId),
        response_format: 'pcm'
      }),
      signal: controller.signal
    })
  } finally {
    clearTimeout(timeoutId)
    signal?.removeEventListener('abort', onCallerAbort)
  }

  if (!response.ok) {
    throw new Error(`Brinsharp AI voice failed (HTTP ${response.status})`)
  }
  if (!response.body) {
    throw new Error('Brinsharp AI voice returned empty stream')
  }

  const reader = response.body.getReader()
  let leftoverByte: number | null = null

  try {
    while (true) {
      if (signal?.aborted) break
      const { done, value } = await reader.read()
      if (done) break
      if (!value || value.byteLength === 0) continue

      let bytes: Uint8Array
      if (leftoverByte !== null) {
        bytes = new Uint8Array(value.byteLength + 1)
        bytes[0] = leftoverByte
        bytes.set(value, 1)
        leftoverByte = null
      } else {
        bytes = value
      }

      const usableBytes = bytes.byteLength - (bytes.byteLength % 2)
      if (bytes.byteLength % 2 === 1) {
        leftoverByte = bytes[bytes.byteLength - 1]
      }
      if (usableBytes < 2) continue

      const sampleCount = usableBytes / 2
      const view = new DataView(bytes.buffer, bytes.byteOffset, usableBytes)
      const floats = new Float32Array(new ArrayBuffer(sampleCount * 4))
      for (let i = 0; i < sampleCount; i++) {
        floats[i] = view.getInt16(i * 2, true) / 32768
      }
      onChunk(floats)
    }
  } finally {
    reader.releaseLock()
  }
}

/** Streams raw 24kHz PCM from OpenRouter's `/api/v1/audio/speech` endpoint. */
export function streamOpenRouterSpeechPcm(
  text: string,
  apiKey: string,
  voiceId: DeepSeekVoiceId = 'stella',
  onChunk: (floats: Float32Array<ArrayBuffer>) => void,
  signal?: AbortSignal
): Promise<void> {
  return streamOpenAICompatibleSpeechPcm(
    OPENROUTER_TTS_URL,
    OPENROUTER_TTS_MODEL,
    'OpenRouter',
    text,
    apiKey,
    voiceId,
    onChunk,
    { 'HTTP-Referer': 'https://lumina.app', 'X-Title': 'Brinsharp' },
    signal
  )
}

/** Streams raw 24kHz PCM from OpenAI's `/v1/audio/speech` endpoint (`gpt-4o-mini-tts`). */
export function streamOpenAISpeechPcm(
  text: string,
  apiKey: string,
  voiceId: DeepSeekVoiceId = 'stella',
  onChunk: (floats: Float32Array<ArrayBuffer>) => void,
  signal?: AbortSignal
): Promise<void> {
  return streamOpenAICompatibleSpeechPcm(
    OPENAI_TTS_URL,
    OPENAI_TTS_MODEL,
    'OpenAI',
    text,
    apiKey,
    voiceId,
    onChunk,
    {},
    signal
  )
}
