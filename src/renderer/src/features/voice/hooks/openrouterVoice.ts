import type { DeepSeekVoiceId } from './deepseekVoice'

const OPENROUTER_TTS_URL = 'https://openrouter.ai/api/v1/audio/speech'
const OPENROUTER_TTS_MODEL = 'openai/gpt-4o-mini-tts-2025-12-15'

/**
 * Maps Lumina's voice selection (`stella` / `tide`) to OpenRouter's natural neural voices.
 * - `stella` -> `nova` (warm, expressive female neural voice)
 * - `tide`   -> `onyx` (warm, deep male neural voice)
 */
export function resolveOpenRouterVoiceName(voiceId: DeepSeekVoiceId): 'nova' | 'onyx' {
  return voiceId === 'tide' ? 'onyx' : 'nova'
}

/**
 * Streams raw 24kHz 16-bit signed little-endian linear PCM from OpenRouter's
 * `/api/v1/audio/speech` endpoint and emits decoded Float32 chunks as bytes arrive.
 */
export async function streamOpenRouterSpeechPcm(
  text: string,
  apiKey: string,
  voiceId: DeepSeekVoiceId = 'stella',
  onChunk: (floats: Float32Array<ArrayBuffer>) => void,
  signal?: AbortSignal
): Promise<void> {
  const cleanText = text.trim()
  if (!cleanText) return
  const key = apiKey.trim()
  if (!key) {
    throw new Error('Add your OpenRouter API key in Settings > AI Assistant.')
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
    response = await fetch(OPENROUTER_TTS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://lumina.app',
        'X-Title': 'Lumina'
      },
      body: JSON.stringify({
        model: OPENROUTER_TTS_MODEL,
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
    throw new Error(`OpenRouter TTS failed (HTTP ${response.status})`)
  }
  if (!response.body) {
    throw new Error('OpenRouter TTS returned empty stream')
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
