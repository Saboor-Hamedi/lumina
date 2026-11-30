/**
 * LuminaLiveVoiceEngine.ts - Universal Real-Time Hands-Free Voice Engine
 *
 * Powers real-time two-way voice conversation for ALL text/streaming providers
 * configured in Lumina (DeepSeek, OpenAI, Anthropic/Claude, and Ollama),
 * completely isolated from the main Lumina chat store:
 *   1. Uses `AIProviderFactory` + `resolveProviderConfig` directly so switching
 *      providers in Settings automatically works in Live Voice.
 *   2. Never writes into `chatMessages` — maintains its own bounded sliding-window
 *      history and ring-buffer transcript so memory stays flat across millions of words.
 *   3. Ultra-low-latency STT (live browser SpeechRecognition with DeepSeek ASR fallback),
 *      streaming clause-level TTS (`fast` local neural voice + optional DeepSeek voices),
 *      and automatic echo-cancelled voice barge-in.
 */

import { AudioRecorder } from './hooks/Record'
import {
  transcribeWithDeepSeek,
  synthesizeDeepSeekSpeech,
  stopDeepSeekSpeech,
  type DeepSeekVoiceId
} from './hooks/deepseekVoice'
import { voiceService } from './hooks/Services'
import { useSettingsStore } from '../../core/store/SettingStore'
import { AIProviderFactory, resolveProviderConfig } from '../AI/providers'
import type { ChatMessageParam } from '../AI/providers/BaseProvider'
import type { LuminaLiveTranscriptEntry } from './LuminaGeminiLiveEngine'
import {
  sanitizeTextForSpeech,
  extractSpeakableChunks,
  normalizeApiKey
} from './LuminaVoicePatterns'

export type LuminaLivePhase = 'idle' | 'listening' | 'transcribing' | 'thinking' | 'speaking'

/**
 * `'fast'` uses the OS/WebView built-in neural voice (`speechSynthesis`) for ~0ms TTS latency.
 * `'stella'` and `'tide'` use DeepSeek's cloud neural TTS endpoint when a DeepSeek key is present.
 */
export type LuminaLiveVoiceId = 'fast' | DeepSeekVoiceId

export interface LuminaLiveVoiceState {
  isActive: boolean
  phase: LuminaLivePhase
  isMuted: boolean
  voiceId: LuminaLiveVoiceId
  audioLevel: number
  speechDetected: boolean
  error: string | null
  statusDetail: string
  transcript: LuminaLiveTranscriptEntry[]
}

type LiveVoiceListener = (state: LuminaLiveVoiceState) => void

interface QueuedSpeechChunk {
  epoch: number
  text: string
  mode: LuminaLiveVoiceId
  blobPromise: Promise<Blob | null> | null
}

const VOICE_STORAGE_KEY = 'lumina_live_voice_id'

// Bounded sliding windows so memory & DOM stay O(1) even across millions of words
const MAX_HISTORY_MESSAGES = 20
const MAX_TRANSCRIPT_ENTRIES = 60
const MAX_HISTORY_CHARS_PER_MSG = 1200

// VAD tuning constants (normalized AnalyserNode volume is 0..1)
const SPEECH_START_THRESHOLD = 0.075
const SPEECH_SILENCE_THRESHOLD = 0.048
const SPEECH_MIN_ACTIVE_MS = 100
const SILENCE_AUTO_SEND_MS = 580
const MAX_UTTERANCE_MS = 35_000
const POST_SPEECH_ECHO_GUARD_MS = 180

// Voice Barge-In tuning while Lumina is actively speaking (firm threshold to avoid false aborts)
const BARGE_IN_THRESHOLD = 0.34
const BARGE_IN_HOLD_MS = 260
const BARGE_IN_GRACE_MS = 450

const LIVE_VOICE_SYSTEM_PROMPT =
  'You are Lumina, a calm, sharp, real-time voice assistant. ' +
  'Respond naturally in 1–3 concise spoken sentences unless the user asks for a deeper explanation. ' +
  'Avoid markdown tables, bullet lists, code fences, or filler preambles so your answer sounds immediate and conversational.'

function pickBestSystemVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null
  const voices = window.speechSynthesis.getVoices()
  if (!voices || voices.length === 0) return null

  const preferredPatterns = [
    /aria.*natural/i,
    /jenny.*natural/i,
    /guy.*natural/i,
    /natural/i,
    /google us english/i,
    /samantha/i,
    /en[-_]us/i,
    /^en/i
  ]

  for (const pattern of preferredPatterns) {
    const match = voices.find((v) => pattern.test(v.name) || pattern.test(v.lang))
    if (match) return match
  }
  return voices[0] || null
}

function loadSavedVoiceId(): LuminaLiveVoiceId {
  try {
    const saved = localStorage.getItem(VOICE_STORAGE_KEY)
    if (saved === 'fast' || saved === 'tide' || saved === 'stella') return saved
  } catch {
    // ignore storage errors
  }
  return 'fast'
}

function getSpeechRecognitionCtor(): (new () => any) | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as {
    SpeechRecognition?: new () => any
    webkitSpeechRecognition?: new () => any
  }
  return w.SpeechRecognition || w.webkitSpeechRecognition || null
}

export class LuminaLiveVoiceEngine {
  private recorder: AudioRecorder = new AudioRecorder()
  private listeners: Set<LiveVoiceListener> = new Set()

  private turnEpoch = 0
  private abortController: AbortController | null = null

  // Isolated bounded conversation history (never mutates main Lumina chat)
  private history: ChatMessageParam[] = []

  // Browser SpeechRecognition (universal fast-path STT) with DeepSeek ASR fallback
  private browserSttSupported: boolean = Boolean(getSpeechRecognitionCtor())
  private recognition: any = null
  private recognitionFinalText = ''
  private recognitionSilenceTimer: ReturnType<typeof setTimeout> | null = null

  // VAD tracking for audio-recorder fallback listening
  private listenStartedAt = 0
  private speechStartedAt = 0
  private lastVoiceActiveAt = 0
  private hasDetectedSpeech = false
  private isStoppingTurn = false

  // Lightweight mic monitor for automatic voice barge-in while Lumina speaks/thinks
  private bargeStream: MediaStream | null = null
  private bargeAudioCtx: AudioContext | null = null
  private bargeAnalyser: AnalyserNode | null = null
  private bargeSource: MediaStreamAudioSourceNode | null = null
  private bargeRafId: number | null = null
  private bargeVoiceStartedAt = 0
  private bargeMonitorStartedAt = 0

  // Streaming TTS state for the current assistant turn
  private spokenCursor = 0
  private streamFinished = false
  private audioQueue: QueuedSpeechChunk[] = []
  private isDrainingAudio = false
  private currentAudio: HTMLAudioElement | null = null
  private currentAudioUrl: string | null = null
  private playbackCtx: AudioContext | null = null
  private playbackAnalyser: AnalyserNode | null = null
  private playbackRafId: number | null = null
  private resumeListenTimer: ReturnType<typeof setTimeout> | null = null
  private speakingPulseTimer: ReturnType<typeof setInterval> | null = null
  private speechWordPeak = 0.45

  public state: LuminaLiveVoiceState = {
    isActive: false,
    phase: 'idle',
    isMuted: false,
    voiceId: loadSavedVoiceId(),
    audioLevel: 0,
    speechDetected: false,
    error: null,
    statusDetail: '',
    transcript: []
  }

  subscribe(listener: LiveVoiceListener): () => void {
    this.listeners.add(listener)
    listener(this.state)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private emit(patch: Partial<LuminaLiveVoiceState>): void {
    this.state = { ...this.state, ...patch }
    this.listeners.forEach((fn) => fn(this.state))
  }

  private getDeepSeekKey(): string {
    return normalizeApiKey(useSettingsStore.getState().settings?.deepSeekKey)
  }

  setVoiceId(voiceId: LuminaLiveVoiceId): void {
    // Only allow DeepSeek cloud voices when a DeepSeek key is configured
    const effective: LuminaLiveVoiceId =
      voiceId !== 'fast' && !this.getDeepSeekKey() ? 'fast' : voiceId
    try {
      localStorage.setItem(VOICE_STORAGE_KEY, effective)
    } catch {
      // ignore
    }
    this.emit({ voiceId: effective })
  }

  clearTranscript(): void {
    this.history = []
    this.emit({ transcript: [] })
  }

  /**
   * Starts a hands-free Live Voice session using the user's currently configured AI provider.
   */
  async start(): Promise<void> {
    if (this.state.isActive) return

    const settings = useSettingsStore.getState().settings || {}
    const resolved = resolveProviderConfig(settings)
    if (resolved.providerType !== 'ollama' && !normalizeApiKey(resolved.apiKey)) {
      window.dispatchEvent(
        new CustomEvent('show-toast', {
          detail: {
            message: 'Add your API key in Settings > AI Assistant to use Live Voice',
            type: 'error'
          }
        })
      )
      return
    }

    if (voiceService.state.isRecording || voiceService.state.isTranscribing) {
      voiceService.cancelRecording()
    }
    stopDeepSeekSpeech()

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.getVoices()
      } catch {
        // ignore
      }
    }

    const effectiveVoice: LuminaLiveVoiceId =
      this.state.voiceId !== 'fast' && !this.getDeepSeekKey() ? 'fast' : this.state.voiceId

    this.turnEpoch += 1
    this.history = []
    this.clearTimers()
    this.emit({
      isActive: true,
      isMuted: false,
      voiceId: effectiveVoice,
      error: null,
      phase: 'listening',
      audioLevel: 0,
      speechDetected: false,
      statusDetail: 'Listening',
      transcript: []
    })

    await this.beginListening(this.turnEpoch)
  }

  /**
   * Ends Live Voice mode cleanly and releases all microphone & audio resources.
   */
  stop(): void {
    if (!this.state.isActive) return

    this.turnEpoch += 1
    this.clearTimers()
    this.stopBrowserRecognition()
    this.stopBargeInMonitor(true)
    this.stopCurrentPlayback()
    this.abortInFlight()
    this.recorder.cancel()
    this.recorder.cleanup(true)
    this.history = []

    this.emit({
      isActive: false,
      phase: 'idle',
      isMuted: false,
      audioLevel: 0,
      speechDetected: false,
      error: null,
      statusDetail: '',
      transcript: []
    })
  }

  toggle(): void {
    if (this.state.isActive) this.stop()
    else void this.start()
  }

  toggleMute(): void {
    if (!this.state.isActive) return

    const nextMuted = !this.state.isMuted
    if (nextMuted) {
      this.turnEpoch += 1
      this.clearTimers()
      this.stopBrowserRecognition()
      this.stopBargeInMonitor(false)
      this.recorder.cancel()
      this.emit({
        isMuted: true,
        audioLevel: 0,
        speechDetected: false,
        statusDetail: this.state.phase === 'listening' ? 'Muted' : this.state.statusDetail
      })
    } else {
      this.emit({ isMuted: false, error: null })
      if (this.state.phase === 'listening' || this.state.phase === 'idle') {
        this.turnEpoch += 1
        void this.beginListening(this.turnEpoch)
      } else if (this.state.phase === 'speaking' || this.state.phase === 'thinking') {
        void this.startBargeInMonitor(this.turnEpoch)
      }
    }
  }

  /**
   * Barge-in: immediately cuts off Lumina's voice and any active LLM stream,
   * then jumps straight back into listening.
   */
  interrupt(): void {
    if (!this.state.isActive) return

    this.turnEpoch += 1
    this.clearTimers()
    this.stopBargeInMonitor(false)
    this.stopCurrentPlayback()
    this.abortInFlight()
    this.audioQueue = []
    this.spokenCursor = 0
    this.streamFinished = true

    if (this.state.isMuted) {
      this.emit({ isMuted: false })
    }

    void this.beginListening(this.turnEpoch)
  }

  sendNow(): void {
    if (!this.state.isActive || this.state.phase !== 'listening' || this.isStoppingTurn) return
    if (this.recognition) {
      const pending = this.recognitionFinalText.trim()
      this.stopBrowserRecognition()
      if (pending) {
        void this.runProviderTurn(pending, this.turnEpoch)
      }
      return
    }
    void this.finishVadTurn(this.turnEpoch)
  }

  // ── Direct Universal Provider Streaming (DeepSeek, OpenAI, Claude, Ollama) ─

  private async runProviderTurn(cleanPrompt: string, epoch: number): Promise<void> {
    if (!this.state.isActive || epoch !== this.turnEpoch) return

    const userEntryId = crypto.randomUUID()
    const assistantEntryId = crypto.randomUUID()
    this.upsertTranscriptEntry(userEntryId, 'user', cleanPrompt)

    this.spokenCursor = 0
    this.streamFinished = false
    this.audioQueue = []
    this.emit({
      phase: 'thinking',
      audioLevel: 0,
      speechDetected: false,
      error: null,
      statusDetail: 'Thinking'
    })

    const settings = useSettingsStore.getState().settings || {}
    const resolved = resolveProviderConfig(settings)

    try {
      const provider = AIProviderFactory.createProvider(resolved.providerType, {
        apiKey: resolved.apiKey || undefined,
        baseUrl: resolved.baseUrl
      })

      this.abortController = new AbortController()
      const messages: ChatMessageParam[] = [
        { role: 'system', content: LIVE_VOICE_SYSTEM_PROMPT },
        ...this.history,
        { role: 'user', content: cleanPrompt }
      ]

      let fullReply = ''
      for await (const delta of provider.chatStream(messages, {
        model: resolved.activeModel || undefined,
        temperature: 0.7,
        max_tokens: 2048,
        signal: this.abortController.signal
      })) {
        if (!this.state.isActive || epoch !== this.turnEpoch) return
        if (!delta) continue
        fullReply += delta
        this.upsertTranscriptEntry(assistantEntryId, 'assistant', fullReply)
        this.feedAssistantStream(fullReply, false, epoch)
      }

      if (!this.state.isActive || epoch !== this.turnEpoch) return

      const trimmedReply = fullReply.trim()
      if (!trimmedReply) {
        this.emit({
          error: 'No response received from model.',
          statusDetail: 'No reply'
        })
        this.scheduleResumeListening(epoch, 1000)
        return
      }

      this.pushHistoryTurn(cleanPrompt, trimmedReply)
      this.feedAssistantStream(fullReply, true, epoch)
    } catch (err) {
      if (!this.state.isActive || epoch !== this.turnEpoch) return
      if (err instanceof Error && err.name === 'AbortError') return

      const msg = err instanceof Error ? err.message : 'Voice response failed'
      console.warn('[LuminaLiveVoice] Provider stream error:', msg)
      this.emit({ error: msg, statusDetail: 'Error' })
      this.scheduleResumeListening(epoch, 1400)
    }
  }

  private pushHistoryTurn(userText: string, assistantText: string): void {
    this.history.push(
      { role: 'user', content: userText.slice(0, MAX_HISTORY_CHARS_PER_MSG) },
      { role: 'assistant', content: assistantText.slice(0, MAX_HISTORY_CHARS_PER_MSG) }
    )
    if (this.history.length > MAX_HISTORY_MESSAGES) {
      this.history = this.history.slice(-MAX_HISTORY_MESSAGES)
    }
  }

  private upsertTranscriptEntry(id: string, role: 'user' | 'assistant', text: string): void {
    const clean = text.trim()
    if (!clean) return
    const list = [...this.state.transcript]
    const idx = list.findIndex((item) => item.id === id)
    if (idx !== -1) {
      list[idx] = { ...list[idx], text: clean }
    } else {
      list.push({ id, role, text: clean })
    }
    this.emit({
      transcript: list.length > MAX_TRANSCRIPT_ENTRIES ? list.slice(-MAX_TRANSCRIPT_ENTRIES) : list
    })
  }

  private feedAssistantStream(rawContent: string, isFinal: boolean, epoch: number): void {
    if (!this.state.isActive || epoch !== this.turnEpoch) return

    const sanitized = sanitizeTextForSpeech(rawContent, isFinal)

    if (sanitized.length > this.spokenCursor) {
      const remaining = sanitized.slice(this.spokenCursor)
      const isFirstChunk = this.spokenCursor === 0
      const { chunks, consumed } = extractSpeakableChunks(remaining, isFinal, isFirstChunk)

      if (consumed > 0) {
        this.spokenCursor += consumed
      }

      if (chunks.length > 0) {
        const mode = this.state.voiceId
        const dsKey = this.getDeepSeekKey()
        const effectiveMode: LuminaLiveVoiceId = mode !== 'fast' && dsKey ? mode : 'fast'

        if (!this.abortController || this.abortController.signal.aborted) {
          this.abortController = new AbortController()
        }
        const signal = this.abortController.signal

        for (const chunk of chunks) {
          if (effectiveMode === 'fast') {
            this.audioQueue.push({ epoch, text: chunk, mode: 'fast', blobPromise: null })
          } else {
            const blobPromise = synthesizeDeepSeekSpeech(
              chunk,
              dsKey,
              effectiveMode,
              signal
            ).catch((err) => {
              if (err instanceof Error && err.name === 'AbortError') return null
              console.warn('[LuminaLiveVoice] TTS chunk failed:', err)
              return null
            })
            this.audioQueue.push({ epoch, text: chunk, mode: effectiveMode, blobPromise })
          }
        }

        if (!this.isDrainingAudio) {
          void this.drainAudioQueue(epoch)
        }
      }
    }

    if (isFinal) {
      this.streamFinished = true
      if (!this.isDrainingAudio && this.audioQueue.length === 0) {
        this.scheduleResumeListening(epoch)
      }
    }
  }

  // ── Listening (Live Browser STT fast path + DeepSeek ASR VAD fallback) ─────

  private async beginListening(epoch: number): Promise<void> {
    if (!this.state.isActive || epoch !== this.turnEpoch) return
    this.stopBargeInMonitor(false)

    if (this.state.isMuted) {
      this.emit({ phase: 'listening', audioLevel: 0, speechDetected: false, statusDetail: 'Muted' })
      return
    }

    this.hasDetectedSpeech = false
    this.isStoppingTurn = false

    this.emit({
      phase: 'listening',
      audioLevel: 0,
      speechDetected: false,
      error: null,
      statusDetail: 'Listening'
    })

    // Prefer our proven AudioRecorder VAD + DeepSeek ASR whenever a DeepSeek key is available
    // (Chromium's webkitSpeechRecognition is unavailable/blocked in desktop WebView2).
    if (!this.getDeepSeekKey() && this.browserSttSupported && this.tryStartBrowserRecognition(epoch)) {
      return
    }

    await this.beginVadListening(epoch)
  }

  private tryStartBrowserRecognition(epoch: number): boolean {
    const Ctor = getSpeechRecognitionCtor()
    if (!Ctor) return false

    this.stopBrowserRecognition()
    this.recognitionFinalText = ''

    try {
      const rec = new Ctor()
      rec.continuous = true
      rec.interimResults = true
      rec.lang = (typeof navigator !== 'undefined' && navigator.language) || 'en-US'

      let latestCombined = ''
      let hasHeardWords = false

      const scheduleSubmit = () => {
        if (this.recognitionSilenceTimer) {
          clearTimeout(this.recognitionSilenceTimer)
        }
        this.recognitionSilenceTimer = setTimeout(() => {
          this.recognitionSilenceTimer = null
          if (!this.state.isActive || epoch !== this.turnEpoch || this.state.phase !== 'listening') {
            return
          }
          const finalPrompt = latestCombined.trim()
          this.stopBrowserRecognition()
          if (finalPrompt) {
            void this.runProviderTurn(finalPrompt, epoch)
          } else {
            void this.beginListening(epoch)
          }
        }, SILENCE_AUTO_SEND_MS)
      }

      rec.onresult = (event: any) => {
        if (!this.state.isActive || epoch !== this.turnEpoch) return
        let finalStr = ''
        let interimStr = ''
        for (let i = 0; i < event.results.length; i++) {
          const res = event.results[i]
          const transcript = res?.[0]?.transcript || ''
          if (res.isFinal) finalStr += transcript
          else interimStr += transcript
        }
        latestCombined = `${finalStr} ${interimStr}`.replace(/\s+/g, ' ').trim()
        this.recognitionFinalText = latestCombined

        if (latestCombined) {
          hasHeardWords = true
          this.emit({
            speechDetected: true,
            audioLevel: 0.62,
            statusDetail: 'Listening'
          })
          scheduleSubmit()
        }
      }

      rec.onerror = (event: any) => {
        const errCode = String(event?.error || '')
        if (!this.state.isActive || epoch !== this.turnEpoch) return
        if (errCode === 'aborted') return

        if (
          errCode === 'service-not-allowed' ||
          errCode === 'network' ||
          errCode === 'not-allowed' ||
          errCode === 'audio-capture'
        ) {
          this.browserSttSupported = false
          this.stopBrowserRecognition()
          void this.beginVadListening(epoch)
        }
      }

      rec.onend = () => {
        if (!this.state.isActive || epoch !== this.turnEpoch) return
        if (this.recognition !== rec) return
        this.recognition = null
        if (this.recognitionSilenceTimer) {
          clearTimeout(this.recognitionSilenceTimer)
          this.recognitionSilenceTimer = null
        }

        const finalPrompt = latestCombined.trim()
        if (hasHeardWords && finalPrompt && this.state.phase === 'listening') {
          void this.runProviderTurn(finalPrompt, epoch)
        } else if (this.state.phase === 'listening' && !this.state.isMuted) {
          void this.beginListening(epoch)
        }
      }

      this.recognition = rec
      rec.start()
      return true
    } catch {
      this.browserSttSupported = false
      this.recognition = null
      return false
    }
  }

  private stopBrowserRecognition(): void {
    if (this.recognitionSilenceTimer) {
      clearTimeout(this.recognitionSilenceTimer)
      this.recognitionSilenceTimer = null
    }
    if (this.recognition) {
      const rec = this.recognition
      this.recognition = null
      try {
        rec.onresult = null
        rec.onerror = null
        rec.onend = null
        rec.abort()
      } catch {
        // ignore
      }
    }
  }

  private async beginVadListening(epoch: number): Promise<void> {
    if (!this.state.isActive || epoch !== this.turnEpoch) return

    this.listenStartedAt = Date.now()
    this.speechStartedAt = 0
    this.lastVoiceActiveAt = 0

    try {
      await this.recorder.start((volume: number) => {
        if (!this.state.isActive || epoch !== this.turnEpoch || this.isStoppingTurn) return

        const now = Date.now()
        this.emit({ audioLevel: volume })

        if (volume >= SPEECH_START_THRESHOLD) {
          if (this.speechStartedAt === 0) this.speechStartedAt = now
          this.lastVoiceActiveAt = now

          if (!this.hasDetectedSpeech && now - this.speechStartedAt >= SPEECH_MIN_ACTIVE_MS) {
            this.hasDetectedSpeech = true
            this.emit({ speechDetected: true, statusDetail: 'Listening' })
          }
        } else if (volume < SPEECH_SILENCE_THRESHOLD) {
          if (!this.hasDetectedSpeech && this.speechStartedAt > 0 && now - this.lastVoiceActiveAt > 240) {
            this.speechStartedAt = 0
          }
        } else if (this.hasDetectedSpeech) {
          this.lastVoiceActiveAt = now
        }

        if (this.hasDetectedSpeech) {
          const silenceElapsed = now - this.lastVoiceActiveAt
          const totalElapsed = now - this.listenStartedAt
          if (silenceElapsed >= SILENCE_AUTO_SEND_MS || totalElapsed >= MAX_UTTERANCE_MS) {
            void this.finishVadTurn(epoch)
          }
        }
      })
    } catch (err) {
      if (epoch !== this.turnEpoch) return
      const msg = err instanceof Error ? err.message : 'Microphone access denied'
      this.emit({ error: msg, statusDetail: 'Mic unavailable' })
      this.stop()
    }
  }

  private async finishVadTurn(epoch: number): Promise<void> {
    if (this.isStoppingTurn || epoch !== this.turnEpoch || !this.state.isActive) return
    this.isStoppingTurn = true

    this.emit({
      phase: 'transcribing',
      audioLevel: 0,
      speechDetected: false,
      statusDetail: 'Transcribing'
    })

    try {
      const audioBlob = await this.recorder.stop()
      if (!this.state.isActive || epoch !== this.turnEpoch) return

      if (!audioBlob || audioBlob.size < 400) {
        await this.beginListening(epoch)
        return
      }

      const dsKey = this.getDeepSeekKey()
      if (!dsKey) {
        this.emit({
          error: 'Browser speech recognition unavailable on this device.',
          statusDetail: 'Mic unavailable'
        })
        this.scheduleResumeListening(epoch, 1200)
        return
      }

      this.abortController = new AbortController()
      const transcript = await transcribeWithDeepSeek(
        audioBlob,
        dsKey,
        this.abortController.signal
      )

      if (!this.state.isActive || epoch !== this.turnEpoch) return

      const cleanPrompt = transcript.trim()
      if (!cleanPrompt) {
        await this.beginListening(epoch)
        return
      }

      await this.runProviderTurn(cleanPrompt, epoch)
    } catch (err) {
      if (!this.state.isActive || epoch !== this.turnEpoch) return
      if (err instanceof Error && err.name === 'AbortError') return

      console.warn('[LuminaLiveVoice] Turn error:', err)
      this.emit({
        error: err instanceof Error ? err.message : 'Voice error',
        statusDetail: 'Retrying'
      })
      this.scheduleResumeListening(epoch, 800)
    }
  }

  // ── Automatic Voice Barge-In Monitor ───────────────────────────────────────

  private async startBargeInMonitor(epoch: number): Promise<void> {
    if (!this.state.isActive || this.state.isMuted || epoch !== this.turnEpoch) return
    if (this.bargeRafId !== null) return

    try {
      if (!this.bargeStream || !this.bargeStream.active) {
        this.bargeStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true
          }
        })
      } else {
        this.bargeStream.getAudioTracks().forEach((t) => {
          t.enabled = true
        })
      }

      if (!this.state.isActive || epoch !== this.turnEpoch) return

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      if (!AudioCtx) return

      if (!this.bargeAudioCtx || this.bargeAudioCtx.state === 'closed') {
        this.bargeAudioCtx = new AudioCtx()
      }
      if (this.bargeAudioCtx.state === 'suspended') {
        await this.bargeAudioCtx.resume().catch(() => {})
      }

      if (this.bargeSource) {
        try {
          this.bargeSource.disconnect()
        } catch {
          // ignore
        }
      }

      this.bargeSource = this.bargeAudioCtx.createMediaStreamSource(this.bargeStream)
      this.bargeAnalyser = this.bargeAudioCtx.createAnalyser()
      this.bargeAnalyser.fftSize = 32
      this.bargeAnalyser.smoothingTimeConstant = 0.25
      this.bargeSource.connect(this.bargeAnalyser)

      const bins = new Uint8Array(this.bargeAnalyser.frequencyBinCount)
      this.bargeVoiceStartedAt = 0
      this.bargeMonitorStartedAt = Date.now()

      const tick = () => {
        if (
          !this.state.isActive ||
          this.state.isMuted ||
          epoch !== this.turnEpoch ||
          !this.bargeAnalyser ||
          this.state.phase !== 'speaking'
        ) {
          this.bargeRafId = null
          return
        }

        const now = Date.now()
        if (now - this.bargeMonitorStartedAt >= BARGE_IN_GRACE_MS) {
          this.bargeAnalyser.getByteFrequencyData(bins)
          let sum = 0
          for (let i = 0; i < bins.length; i++) sum += bins[i]
          const level = Math.min(1, sum / bins.length / 128)

          if (level >= BARGE_IN_THRESHOLD) {
            if (this.bargeVoiceStartedAt === 0) {
              this.bargeVoiceStartedAt = now
            } else if (now - this.bargeVoiceStartedAt >= BARGE_IN_HOLD_MS) {
              this.bargeRafId = null
              this.interrupt()
              return
            }
          } else {
            this.bargeVoiceStartedAt = 0
          }
        }

        this.bargeRafId = requestAnimationFrame(tick)
      }

      this.bargeRafId = requestAnimationFrame(tick)
    } catch {
      // Non-fatal: user can still interrupt with Space or the button
    }
  }

  private stopBargeInMonitor(releaseStream: boolean): void {
    if (this.bargeRafId !== null) {
      cancelAnimationFrame(this.bargeRafId)
      this.bargeRafId = null
    }
    this.bargeVoiceStartedAt = 0
    if (this.bargeSource) {
      try {
        this.bargeSource.disconnect()
      } catch {
        // ignore
      }
      this.bargeSource = null
    }
    this.bargeAnalyser = null

    if (releaseStream) {
      if (this.bargeAudioCtx && this.bargeAudioCtx.state !== 'closed') {
        try {
          void this.bargeAudioCtx.close()
        } catch {
          // ignore
        }
        this.bargeAudioCtx = null
      }
      if (this.bargeStream) {
        this.bargeStream.getTracks().forEach((t) => t.stop())
        this.bargeStream = null
      }
    } else if (this.bargeStream) {
      this.bargeStream.getAudioTracks().forEach((t) => {
        t.enabled = false
      })
    }
  }

  // ── Streaming TTS Audio Queue ──────────────────────────────────────────────

  private async drainAudioQueue(epoch: number): Promise<void> {
    if (this.isDrainingAudio) return
    this.isDrainingAudio = true

    try {
      while (this.audioQueue.length > 0) {
        if (!this.state.isActive || epoch !== this.turnEpoch) return

        const item = this.audioQueue.shift()!
        if (item.epoch !== this.turnEpoch) continue

        if (item.mode === 'fast') {
          this.emit({ phase: 'speaking', statusDetail: 'Speaking' })
          await this.speakWithSystemVoice(item.text, epoch)
          continue
        }

        const blob = item.blobPromise ? await item.blobPromise : null
        if (!this.state.isActive || epoch !== this.turnEpoch) continue

        if (!blob) {
          // Graceful fallback to instant local neural voice if cloud TTS fails for a chunk
          this.emit({ phase: 'speaking', statusDetail: 'Speaking' })
          await this.speakWithSystemVoice(item.text, epoch)
          continue
        }

        this.emit({ phase: 'speaking', statusDetail: 'Speaking' })
        await this.playBlob(blob, epoch)
      }
    } finally {
      this.isDrainingAudio = false
      this.stopSpeakingPulse()
    }

    if (this.state.isActive && epoch === this.turnEpoch && this.streamFinished) {
      this.scheduleResumeListening(epoch)
    }
  }

  private speakWithSystemVoice(text: string, epoch: number): Promise<void> {
    return new Promise((resolve) => {
      if (
        !this.state.isActive ||
        epoch !== this.turnEpoch ||
        typeof window === 'undefined' ||
        !('speechSynthesis' in window)
      ) {
        resolve()
        return
      }

      const synth = window.speechSynthesis
      if (synth.paused) {
        try {
          synth.resume()
        } catch {
          // ignore
        }
      }

      let settled = false
      let retriedDefault = false
      const done = () => {
        if (settled) return
        settled = true
        window.clearTimeout(safetyTimer)
        resolve()
      }

      const safetyTimer = window.setTimeout(done, Math.max(4500, text.length * 115))

      const startUtterance = (usePreferredVoice: boolean) => {
        const utterance = new SpeechSynthesisUtterance(text)
        if (usePreferredVoice) {
          const preferred = pickBestSystemVoice()
          if (preferred) utterance.voice = preferred
        }
        utterance.rate = 1.06
        utterance.pitch = 1.0

        this.speechWordPeak = 0.72
        this.startSpeakingPulse(epoch)

        utterance.onboundary = () => {
          this.speechWordPeak = 0.55 + Math.random() * 0.42
        }
        utterance.onend = done
        utterance.onerror = () => {
          if (!retriedDefault && usePreferredVoice && this.state.isActive && epoch === this.turnEpoch) {
            retriedDefault = true
            startUtterance(false)
            return
          }
          done()
        }

        try {
          synth.speak(utterance)
        } catch {
          done()
        }
      }

      startUtterance(true)
    })
  }

  private async playBlob(blob: Blob, epoch: number): Promise<void> {
    if (!this.state.isActive || epoch !== this.turnEpoch) return

    this.stopCurrentPlayback()
    const objectUrl = URL.createObjectURL(blob)
    const audio = new Audio(objectUrl)
    this.currentAudio = audio
    this.currentAudioUrl = objectUrl

    // Only route through Web Audio AnalyserNode if AudioContext is actively running;
    // otherwise play <audio> directly so a suspended AudioContext can never mute playback.
    let usingRealAnalyser = false
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      if (AudioCtx) {
        if (!this.playbackCtx || this.playbackCtx.state === 'closed') {
          this.playbackCtx = new AudioCtx()
        }
        if (this.playbackCtx.state === 'suspended') {
          await this.playbackCtx.resume().catch(() => {})
        }
        if (this.playbackCtx.state === 'running' && this.currentAudio === audio) {
          const source = this.playbackCtx.createMediaElementSource(audio)
          const analyser = this.playbackCtx.createAnalyser()
          analyser.fftSize = 64
          analyser.smoothingTimeConstant = 0.35
          source.connect(analyser)
          analyser.connect(this.playbackCtx.destination)
          this.playbackAnalyser = analyser
          usingRealAnalyser = true

          const bins = new Uint8Array(analyser.frequencyBinCount)
          let smoothLevel = 0.25
          let lastEmitAt = 0
          const sampleLoop = () => {
            if (
              !this.state.isActive ||
              epoch !== this.turnEpoch ||
              this.currentAudio !== audio ||
              !this.playbackAnalyser
            ) {
              this.playbackRafId = null
              return
            }
            const now = performance.now()
            if (now - lastEmitAt >= 60) {
              lastEmitAt = now
              this.playbackAnalyser.getByteTimeDomainData(bins)
              let sumSq = 0
              for (let i = 0; i < bins.length; i++) {
                const centered = (bins[i] - 128) / 128
                sumSq += centered * centered
              }
              const target = Math.min(1, Math.sqrt(sumSq / bins.length) * 3.4)
              smoothLevel = smoothLevel * 0.55 + target * 0.45
              this.emit({ audioLevel: smoothLevel })
            }
            this.playbackRafId = requestAnimationFrame(sampleLoop)
          }
          this.playbackRafId = requestAnimationFrame(sampleLoop)
        }
      }
    } catch {
      usingRealAnalyser = false
    }

    if (!usingRealAnalyser) {
      this.startSpeakingPulse(epoch)
    }

    await new Promise<void>((resolve) => {
      let settled = false
      const done = () => {
        if (settled) return
        settled = true
        if (this.currentAudio === audio) {
          this.stopCurrentPlayback()
        } else {
          try {
            URL.revokeObjectURL(objectUrl)
          } catch {
            // ignore
          }
        }
        resolve()
      }

      audio.addEventListener('ended', done, { once: true })
      audio.addEventListener('error', done, { once: true })

      audio.play().catch((err) => {
        console.warn('[LuminaLiveVoice] Audio playback blocked:', err)
        done()
      })
    })
  }

  private startSpeakingPulse(epoch: number): void {
    this.stopSpeakingPulse()
    let tick = 0
    let smoothLevel = 0.35
    this.speakingPulseTimer = setInterval(() => {
      if (!this.state.isActive || epoch !== this.turnEpoch || this.state.phase !== 'speaking') {
        this.stopSpeakingPulse()
        return
      }
      tick += 1
      this.speechWordPeak = Math.max(0.2, this.speechWordPeak * 0.84)
      const cadence = 0.25 + Math.abs(Math.sin(tick * 0.65)) * 0.38
      const target = Math.min(1, Math.max(this.speechWordPeak, cadence))
      smoothLevel = smoothLevel * 0.5 + target * 0.5
      this.emit({ audioLevel: smoothLevel })
    }, 80)
  }

  private stopSpeakingPulse(): void {
    if (this.speakingPulseTimer) {
      clearInterval(this.speakingPulseTimer)
      this.speakingPulseTimer = null
    }
    if (this.playbackRafId !== null) {
      cancelAnimationFrame(this.playbackRafId)
      this.playbackRafId = null
    }
    this.playbackAnalyser = null
  }

  private stopCurrentPlayback(): void {
    this.stopSpeakingPulse()
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel()
      } catch {
        // ignore
      }
    }
    if (this.currentAudio) {
      try {
        this.currentAudio.pause()
        this.currentAudio.src = ''
      } catch {
        // ignore
      }
      this.currentAudio = null
    }
    if (this.currentAudioUrl) {
      try {
        URL.revokeObjectURL(this.currentAudioUrl)
      } catch {
        // ignore
      }
      this.currentAudioUrl = null
    }
  }

  private abortInFlight(): void {
    if (this.abortController) {
      try {
        this.abortController.abort()
      } catch {
        // ignore
      }
      this.abortController = null
    }
  }

  private scheduleResumeListening(epoch: number, delayMs = POST_SPEECH_ECHO_GUARD_MS): void {
    this.clearResumeTimer()
    this.resumeListenTimer = setTimeout(() => {
      this.resumeListenTimer = null
      if (this.state.isActive && epoch === this.turnEpoch) {
        void this.beginListening(epoch)
      }
    }, delayMs)
  }

  private clearResumeTimer(): void {
    if (this.resumeListenTimer) {
      clearTimeout(this.resumeListenTimer)
      this.resumeListenTimer = null
    }
  }

  private clearTimers(): void {
    this.clearResumeTimer()
    this.stopSpeakingPulse()
  }
}

export const luminaLiveVoice = new LuminaLiveVoiceEngine()
