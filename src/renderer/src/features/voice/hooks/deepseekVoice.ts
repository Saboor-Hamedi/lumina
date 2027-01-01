import type { VoiceApiError } from '../types'
import {
  buildLuminaProAuthHeaders,
  getLuminaProAsrUrl,
  getLuminaProTtsUrl,
  getStoredRefreshToken,
  hasLuminaProAuth,
  refreshLuminaAuthSession
} from '../../../core/luminaProClient'

const DEEPSEEK_ASR_URL = 'https://api.deepseek.com/v1/tools/asr'
const DEEPSEEK_CHAT_URL = 'https://api.deepseek.com/chat/completions'
const DEEPSEEK_TTS_URL = 'https://api.deepseek.com/v1/tools/tts'

function resolveDeepSeekVoiceTarget(
  directUrl: string,
  proxyUrl: string,
  apiKey: string
): { url: string; headers: Record<string, string>; isProxy: boolean } {
  const cleanKey = (apiKey || '').trim()
  if (cleanKey) {
    return { url: directUrl, headers: { Authorization: `Bearer ${cleanKey}` }, isProxy: false }
  }
  if (hasLuminaProAuth()) {
    return { url: proxyUrl, headers: buildLuminaProAuthHeaders(), isProxy: true }
  }
  throw new Error('Sign in to Brinsharp Pro or add an API key in Settings > AI Assistant.')
}

export type DeepSeekVoiceId = 'stella' | 'tide'

export interface RefineVoiceOptions {
  contextHints?: string[]
  signal?: AbortSignal
}

let activeAudio: HTMLAudioElement | null = null
let activeAudioUrl: string | null = null

const PROFANITY_PATTERNS: RegExp[] = [
  /\b(?:fuck\s+you|fuck\s+off|go\s+fuck\s+yourself|motherfuck(?:er|ing|ers)?|fuck(?:ing|ed|er|ers|s)?)\b/gi,
  /\b(?:bullshit|horseshit|shit(?:ty|ting|head|s)?)\b/gi,
  /\b(?:bitch(?:es|ing|y)?|asshole(?:s)?|bastard(?:s)?|dickhead(?:s)?|cunt(?:s)?|slut(?:s)?|whore(?:s)?)\b/gi,
  /\b(?:stfu|gtfo|wtf)\b/gi
]

/**
 * Deterministic profanity scrubber used as a safety net alongside AI cleanup.
 * Uses strict word boundaries so legitimate words are never altered.
 */
export function sanitizeProfanity(rawText: string): string {
  if (!rawText) return ''
  let cleaned = rawText
  for (const pattern of PROFANITY_PATTERNS) {
    cleaned = cleaned.replace(pattern, '')
  }
  return cleaned
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/([,.;:!?]){2,}/g, '$1')
    .replace(/^[\s,.;:]+/, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

function createAbortError(): Error {
  const err = new Error('Transcription cancelled')
  err.name = 'AbortError'
  return err
}

/**
 * Shared fetch wrapper with timeout + caller AbortSignal propagation (DRY).
 */
async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  callerSignal?: AbortSignal
): Promise<Response> {
  if (callerSignal?.aborted) {
    throw createAbortError()
  }

  const controller = new AbortController()
  const onCallerAbort = () => controller.abort()
  callerSignal?.addEventListener('abort', onCallerAbort, { once: true })
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs)

  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } catch (err: unknown) {
    if (callerSignal?.aborted) {
      throw createAbortError()
    }
    if (controller.signal.aborted) {
      const timeoutErr: VoiceApiError = new Error('Voice request timed out. Please try again.')
      timeoutErr.isNetworkError = true
      throw timeoutErr
    }
    const netErr: VoiceApiError = new Error(
      'Network error connecting to voice service. Please check your internet connection.'
    )
    netErr.isNetworkError = true
    throw netErr
  } finally {
    clearTimeout(timeoutId)
    callerSignal?.removeEventListener('abort', onCallerAbort)
  }
}

function isSilenceHallucination(rawText: string): boolean {
  if (!rawText) return true
  const cleaned = rawText
    .toLowerCase()
    .replace(/[.,!?;:"'\-–—()[\]{}]/g, '')
    .trim()
  if (!cleaned) return true

  const fillerTokens = new Set([
    'thank',
    'you',
    'very',
    'much',
    'thanks',
    'for',
    'watching',
    'subscribe',
    'bye',
    'goodbye',
    'subtitles',
    'yep',
    'yeah'
  ])

  const words = cleaned.split(/\s+/).filter(Boolean)
  if (words.length > 0 && words.every((w) => fillerTokens.has(w))) {
    return true
  }
  return false
}

/**
 * Encodes a mono Float32Array PCM buffer into a standard 16-bit PCM WAV Blob.
 * DeepSeek ASR strictly accepts 16-bit PCM WAV or Ogg Opus (not WebM).
 */
function encodePcm16Wav(samples: Float32Array, sampleRate: number): Blob {
  const numChannels = 1
  const bitsPerSample = 16
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8
  const blockAlign = (numChannels * bitsPerSample) / 8
  const dataSize = samples.length * 2
  const buffer = new ArrayBuffer(44 + dataSize)
  const view = new DataView(buffer)

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i))
    }
  }

  writeAscii(0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeAscii(8, 'WAVE')
  writeAscii(12, 'fmt ')
  view.setUint32(16, 16, true) // PCM chunk size
  view.setUint16(20, 1, true) // PCM format
  view.setUint16(22, numChannels, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, byteRate, true)
  view.setUint16(32, blockAlign, true)
  view.setUint16(34, bitsPerSample, true)
  writeAscii(36, 'data')
  view.setUint32(40, dataSize, true)

  let offset = 44
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]))
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true)
    offset += 2
  }

  return new Blob([buffer], { type: 'audio/wav' })
}

/**
 * Downsamples a Float32Array to targetRate using linear interpolation.
 */
function downsampleMono(
  input: Float32Array,
  inputRate: number,
  targetRate: number
): Float32Array {
  if (inputRate === targetRate || inputRate <= 0) return input
  const ratio = inputRate / targetRate
  const outLength = Math.max(1, Math.round(input.length / ratio))
  const output = new Float32Array(outLength)
  for (let i = 0; i < outLength; i++) {
    const srcIdx = i * ratio
    const low = Math.floor(srcIdx)
    const high = Math.min(input.length - 1, low + 1)
    const frac = srcIdx - low
    output[i] = input[low] + (input[high] - input[low]) * frac
  }
  return output
}

/**
 * Ensures the audio Blob is in a format accepted by DeepSeek ASR
 * (16-bit PCM WAV or Ogg Opus). Converts browser WebM/MP4 blobs to 16kHz mono WAV.
 */
export async function ensureDeepSeekAudioBlob(
  audioBlob: Blob
): Promise<{ blob: Blob; filename: string }> {
  const mime = (audioBlob.type || '').toLowerCase()
  if (mime.includes('wav')) {
    return { blob: audioBlob, filename: 'speech.wav' }
  }
  if (mime.includes('ogg')) {
    return { blob: audioBlob, filename: 'speech.ogg' }
  }

  // Convert WebM/MP4 to 16kHz 16-bit mono PCM WAV via Web Audio API
  const AudioCtx =
    typeof window !== 'undefined'
      ? window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined

  if (!AudioCtx || typeof audioBlob.arrayBuffer !== 'function') {
    return { blob: audioBlob, filename: 'speech.wav' }
  }

  const ctx = new AudioCtx()
  try {
    const rawBuf = await audioBlob.arrayBuffer()
    if (!rawBuf || rawBuf.byteLength === 0) {
      throw new Error('NO_SPEECH_DETECTED')
    }
    let decoded: AudioBuffer
    try {
      decoded = await Promise.race<AudioBuffer>([
        ctx.decodeAudioData(rawBuf.slice(0)),
        new Promise<AudioBuffer>((_, reject) =>
          setTimeout(() => reject(new Error('Audio decode timed out')), 5000)
        )
      ])
    } catch (decodeErr) {
      const msg = decodeErr instanceof Error ? decodeErr.message : String(decodeErr || '')
      if (/decode|encoding/i.test(msg)) {
        throw new Error('NO_SPEECH_DETECTED')
      }
      throw decodeErr
    }
    const channelData = decoded.getChannelData(0)
    // Detect pure silence before sending to ASR
    let peak = 0
    for (let i = 0; i < channelData.length; i += 16) {
      const v = Math.abs(channelData[i])
      if (v > peak) peak = v
    }
    if (peak < 0.004) {
      throw new Error('NO_SPEECH_DETECTED')
    }
    // Trim leading/trailing silence (keeping ~120ms padding) so ASR uploads are smaller and faster
    const trimThreshold = Math.max(0.004, peak * 0.04)
    let firstVoice = 0
    while (firstVoice < channelData.length && Math.abs(channelData[firstVoice]) < trimThreshold) {
      firstVoice += 8
    }
    let lastVoice = channelData.length - 1
    while (lastVoice > firstVoice && Math.abs(channelData[lastVoice]) < trimThreshold) {
      lastVoice -= 8
    }
    const padSamples = Math.floor(decoded.sampleRate * 0.12)
    const sliceStart = Math.max(0, firstVoice - padSamples)
    const sliceEnd = Math.min(channelData.length, lastVoice + padSamples)
    const trimmed =
      sliceEnd - sliceStart > Math.floor(decoded.sampleRate * 0.15)
        ? channelData.subarray(sliceStart, sliceEnd)
        : channelData

    const pcm16k = downsampleMono(trimmed, decoded.sampleRate, 16000)
    const wavBlob = encodePcm16Wav(pcm16k, 16000)
    return { blob: wavBlob, filename: 'speech.wav' }
  } finally {
    await ctx.close().catch(() => {})
  }
}

/**
 * Transcribes an audio Blob using DeepSeek's native Speech-to-Text (ASR) endpoint.
 * Reuses the user's existing DeepSeek API key — zero extra keys or SDKs required.
 */
export async function transcribeWithDeepSeek(
  audioBlob: Blob | null,
  apiKey: string,
  signal?: AbortSignal
): Promise<string> {
  const target = resolveDeepSeekVoiceTarget(DEEPSEEK_ASR_URL, getLuminaProAsrUrl(), apiKey)

  if (!audioBlob || audioBlob.size < 1200) {
    return ''
  }

  if (signal?.aborted) {
    throw createAbortError()
  }

  const { blob: readyBlob, filename } = await ensureDeepSeekAudioBlob(audioBlob)

  const formData = new FormData()
  formData.append('file', readyBlob, filename)

  let response = await fetchWithTimeout(
    target.url,
    {
      method: 'POST',
      headers: target.headers,
      body: formData
    },
    15000,
    signal
  )

  // If a stale personal key returned 401/403, or the signed-in JWT expired (401/402),
  // refresh the Supabase session and retry once through the managed Brinsharp Pro proxy.
  if (
    (response.status === 401 || response.status === 402 || response.status === 403) &&
    hasLuminaProAuth()
  ) {
    const refreshed = getStoredRefreshToken() ? await refreshLuminaAuthSession() : null
    response = await fetchWithTimeout(
      getLuminaProAsrUrl(),
      {
        method: 'POST',
        headers: buildLuminaProAuthHeaders(refreshed || undefined),
        body: formData
      },
      15000,
      signal
    )
  }

  if (!response.ok) {
    let errMsg = `Voice transcription failed (HTTP ${response.status})`
    let isQuotaError = false
    let isAuthError = false

    try {
      const errJson = await response.json()
      const parsedMsg =
        typeof errJson?.error === 'string'
          ? errJson.error
          : errJson?.error?.message || errJson?.message
      if (parsedMsg) errMsg = `${parsedMsg} (HTTP ${response.status})`
      const errLower = errMsg.toLowerCase()
      if (
        response.status === 429 ||
        errLower.includes('rate limit') ||
        errLower.includes('quota') ||
        errLower.includes('balance') ||
        errLower.includes('insufficient')
      ) {
        isQuotaError = true
        errMsg = 'Voice rate limit or balance exceeded.'
      } else if (response.status === 401 || response.status === 403 || errLower.includes('api key')) {
        isAuthError = true
        errMsg = 'Voice authentication failed. Check Settings > AI Assistant.'
      }
    } catch {
      errMsg = `HTTP ${response.status}: ${response.statusText}`
    }

    const error: VoiceApiError = new Error(errMsg)
    error.status = response.status
    error.isQuotaError = isQuotaError
    error.isAuthError = isAuthError
    throw error
  }

  let data: { text?: string; transcript?: string } | null = null
  try {
    data = await response.json()
  } catch {
    return ''
  }

  const rawText = (data?.text || data?.transcript || '').trim()
  if (isSilenceHallucination(rawText)) {
    return ''
  }
  return rawText
}

export const VOICE_REFINER_SYSTEM_PROMPT = [
  'You are a silent voice-transcript editor for Brinsharp.',
  'Fix speech-to-text typos, broken grammar, missing verbs or articles, and punctuation so every sentence reads naturally.',
  'Remove accidental repeated phrases, duplicate clauses, or stutters when clearly said twice.',
  'Use the optional context hints ONLY to recognize misheard names or technical terms — NEVER inject unrelated terms.',
  'Preserve the user\'s exact meaning, language, and intent.',
  'NEVER answer the user, NEVER add your own ideas, explanations, or filler words, and NEVER wrap the result in quotes.',
  'Cleanly remove any profanity, slurs, or abusive words while keeping the rest of the message natural.',
  'Return ONLY the cleaned text.'
].join(' ')

/**
 * Context-aware post-processor for voice transcripts ONLY (never applied to typed text).
 * Fixes ASR typos/grammar using lightweight workspace context and strips profanity
 * without adding new content. Falls back safely to deterministic cleanup on error.
 */
export async function refineVoiceTranscript(
  rawText: string,
  apiKey: string,
  options: RefineVoiceOptions = {}
): Promise<string> {
  const preCleaned = sanitizeProfanity(rawText)
  if (!preCleaned) return ''
  if (!apiKey || !apiKey.trim()) return preCleaned

  const { contextHints = [], signal } = options
  const uniqueHints = Array.from(
    new Set(
      ['Brinsharp', 'Markdown', ...contextHints]
        .map((h) => h.trim())
        .filter((h) => h.length > 0 && h.length <= 60)
    )
  ).slice(0, 16)

  const userContent =
    uniqueHints.length > 0
      ? `Context hints: ${uniqueHints.join(', ')}\n\nTranscript:\n${preCleaned}`
      : preCleaned

  try {
    const response = await fetchWithTimeout(
      DEEPSEEK_CHAT_URL,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey.trim()}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: 'deepseek-chat',
          temperature: 0.1,
          max_tokens: 512,
          messages: [
            { role: 'system', content: VOICE_REFINER_SYSTEM_PROMPT },
            { role: 'user', content: userContent }
          ]
        })
      },
      8000,
      signal
    )

    if (!response.ok) {
      return preCleaned
    }

    const data = (await response.json().catch(() => null)) as {
      choices?: Array<{ message?: { content?: string } }>
    } | null

    const refined = data?.choices?.[0]?.message?.content?.trim() || ''
    if (!refined) return preCleaned

    // Guard against accidental model verbosity/hallucination
    const stripped = sanitizeProfanity(refined.replace(/^["']|["']$/g, '').trim())
    if (!stripped || stripped.length > preCleaned.length * 2.5 + 80) {
      return preCleaned
    }

    return stripped
  } catch (err: unknown) {
    if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
      throw createAbortError()
    }
    return preCleaned
  }
}

/**
 * Stops any currently playing DeepSeek TTS audio and releases its object URL.
 */
export function stopDeepSeekSpeech(): void {
  if (activeAudio) {
    try {
      activeAudio.pause()
      activeAudio.src = ''
    } catch {
      // ignore
    }
    activeAudio = null
  }
  if (activeAudioUrl) {
    try {
      URL.revokeObjectURL(activeAudioUrl)
    } catch {
      // ignore
    }
    activeAudioUrl = null
  }
}

/**
 * Streams raw 24kHz 16-bit mono PCM audio chunks from DeepSeek's native TTS endpoint
 * as soon as the first bytes arrive (~0.8s TTFA instead of waiting for a full WAV download).
 */
export async function streamDeepSeekSpeechPcm(
  text: string,
  apiKey: string,
  voiceId: DeepSeekVoiceId = 'stella',
  onChunk: (pcmFloat32: Float32Array<ArrayBuffer>) => void,
  signal?: AbortSignal
): Promise<void> {
  const cleanText = text.trim()
  if (!cleanText) return
  const target = resolveDeepSeekVoiceTarget(DEEPSEEK_TTS_URL, getLuminaProTtsUrl(), apiKey)

  let response = await fetchWithTimeout(
    target.url,
    {
      method: 'POST',
      headers: {
        ...target.headers,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        text: cleanText,
        voice_id: voiceId,
        format: 'pcm',
        filter_markdown: true
      })
    },
    18_000,
    signal
  )

  // If a stale personal key returned 401/403, or the signed-in JWT expired (401/402),
  // refresh the Supabase session and retry once through the managed Lumina Pro proxy.
  if (
    (response.status === 401 || response.status === 402 || response.status === 403) &&
    hasLuminaProAuth()
  ) {
    const refreshed = getStoredRefreshToken() ? await refreshLuminaAuthSession() : null
    response = await fetchWithTimeout(
      getLuminaProTtsUrl(),
      {
        method: 'POST',
        headers: {
          ...buildLuminaProAuthHeaders(refreshed || undefined),
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          text: cleanText,
          voice_id: voiceId,
          format: 'pcm',
          filter_markdown: true
        })
      },
      18_000,
      signal
    )
  }

  if (!response.ok) {
    throw new Error(`Voice TTS failed (HTTP ${response.status})`)
  }

  if (!response.body) {
    throw new Error('Voice TTS returned empty stream')
  }

  const reader = response.body.getReader()
  let leftoverByte: number | null = null

  try {
    while (true) {
      if (signal?.aborted) break
      const { done, value } = await reader.read()
      if (done) break
      if (!value || value.byteLength === 0) continue

      // Align to 2-byte Int16 PCM sample boundaries across network packets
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

/**
 * Synthesizes speech into a WAV Blob using DeepSeek's native TTS endpoint.
 * Shared by both one-shot playback (`speakWithDeepSeek`) and the streaming
 * sentence queue in `LuminaLiveVoiceEngine`.
 */
export async function synthesizeDeepSeekSpeech(
  text: string,
  apiKey: string,
  voiceId: DeepSeekVoiceId = 'stella',
  signal?: AbortSignal
): Promise<Blob> {
  const cleanText = text.trim()
  if (!cleanText) {
    throw new Error('Nothing to read aloud.')
  }
  if (!apiKey || !apiKey.trim()) {
    throw new Error('Sign in to Brinsharp Pro or add an API key in Settings > AI Assistant.')
  }

  const response = await fetchWithTimeout(
    DEEPSEEK_TTS_URL,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey.trim()}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        text: cleanText,
        voice_id: voiceId,
        format: 'wav'
      })
    },
    20_000,
    signal
  )

  if (!response.ok) {
    throw new Error(`Voice TTS failed (HTTP ${response.status})`)
  }

  return response.blob()
}

/**
 * Synthesizes and plays speech using DeepSeek's native Text-to-Speech (TTS) endpoint.
 */
export async function speakWithDeepSeek(
  text: string,
  apiKey: string,
  voiceId: DeepSeekVoiceId = 'stella'
): Promise<HTMLAudioElement> {
  stopDeepSeekSpeech()

  const audioBlob = await synthesizeDeepSeekSpeech(text, apiKey, voiceId)
  const objectUrl = URL.createObjectURL(audioBlob)
  const audio = new Audio(objectUrl)

  activeAudio = audio
  activeAudioUrl = objectUrl

  const cleanup = () => {
    if (activeAudio === audio) {
      stopDeepSeekSpeech()
    } else {
      URL.revokeObjectURL(objectUrl)
    }
  }
  audio.addEventListener('ended', cleanup, { once: true })
  audio.addEventListener('error', cleanup, { once: true })

  await audio.play()
  return audio
}
