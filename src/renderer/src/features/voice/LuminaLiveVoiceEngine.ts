/**
 * LuminaLiveVoiceEngine.ts - Real-Time Hands-Free Voice Loop for Lumina AI
 *
 * Orchestrates low-latency two-way voice conversation directly inside the active
 * Lumina chat session:
 *   1. Ultra-low-latency STT: uses live browser SpeechRecognition when available for
 *      near-0ms end-of-speech turnaround, with automatic seamless fallback to
 *      500ms-VAD `AudioRecorder` + DeepSeek ASR.
 *   2. True streaming TTS: flushes the very first spoken clause/sentence while
 *      DeepSeek is still streaming tokens (never waits for the full reply).
 *      Supports `fast` (0ms local/OS neural voice) as well as DeepSeek `stella` / `tide`.
 *   3. Automatic Voice Barge-In: keeps a lightweight echo-cancelled mic monitor
 *      running while Lumina speaks/thinks so talking over Lumina cuts it off
 *      mid-sentence and immediately captures your next prompt.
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
import {
  sanitizeTextForSpeech,
  extractSpeakableChunks,
  normalizeApiKey
} from './LuminaVoicePatterns'

export type LuminaLivePhase = 'idle' | 'listening' | 'transcribing' | 'thinking' | 'speaking'

/**
 * `'fast'` uses the OS/WebView built-in neural voice (`speechSynthesis`) for ~0ms TTS latency.
 * `'stella'` and `'tide'` use DeepSeek's cloud neural TTS endpoint.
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
}

export interface LuminaLiveChatBridge {
  onSendPrompt: (text: string) => Promise<void> | void
  onCancelAI: () => void
}

type LiveVoiceListener = (state: LuminaLiveVoiceState) => void

interface QueuedSpeechChunk {
  epoch: number
  text: string
  mode: LuminaLiveVoiceId
  blobPromise: Promise<Blob | null> | null
}

const VOICE_STORAGE_KEY = 'lumina_live_voice_id'

// VAD tuning constants (normalized AnalyserNode volume is 0..1)
const SPEECH_START_THRESHOLD = 0.09
const SPEECH_SILENCE_THRESHOLD = 0.055
const SPEECH_MIN_ACTIVE_MS = 110
const SILENCE_AUTO_SEND_MS = 520
const MAX_UTTERANCE_MS = 35_000
const POST_SPEECH_ECHO_GUARD_MS = 140

// Voice Barge-In tuning while Lumina is speaking (higher threshold to ignore speaker bleed)
const BARGE_IN_THRESHOLD = 0.21
const BARGE_IN_HOLD_MS = 170
const BARGE_IN_GRACE_MS = 320

/**
 * Picks the highest-quality natural English voice available in the host WebView/OS
 * (e.g. Microsoft Aria/Jenny Natural on Windows WebView2, Samantha/Siri on macOS).
 */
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
  private bridge: LuminaLiveChatBridge | null = null

  private turnEpoch = 0
  private abortController: AbortController | null = null

  // Browser SpeechRecognition (fast-path STT) with automatic fallback to DeepSeek ASR
  private browserSttSupported: boolean = Boolean(getSpeechRecognitionCtor())
  private recognition: any = null
  private recognitionFinalText = ''
  private recognitionSilenceTimer: ReturnType<typeof setTimeout> | null = null

  // VAD tracking for DeepSeek ASR fallback listening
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
  private resumeListenTimer: ReturnType<typeof setTimeout> | null = null
  private speakingPulseTimer: ReturnType<typeof setInterval> | null = null

  public state: LuminaLiveVoiceState = {
    isActive: false,
    phase: 'idle',
    isMuted: false,
    voiceId: loadSavedVoiceId(),
    audioLevel: 0,
    speechDetected: false,
    error: null,
    statusDetail: ''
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

  registerChatBridge(bridge: LuminaLiveChatBridge | null): void {
    this.bridge = bridge
  }

  private getApiKey(): string {
    return normalizeApiKey(useSettingsStore.getState().settings?.deepSeekKey)
  }

  setVoiceId(voiceId: LuminaLiveVoiceId): void {
    try {
      localStorage.setItem(VOICE_STORAGE_KEY, voiceId)
    } catch {
      // ignore
    }
    this.emit({ voiceId })
  }

  /**
   * Starts a hands-free Live Voice session inside the current chat.
   */
  async start(): Promise<void> {
    if (this.state.isActive) return

    const apiKey = this.getApiKey()
    if (!apiKey) {
      window.dispatchEvent(
        new CustomEvent('show-toast', {
          detail: {
            message: 'Add your DeepSeek API key in Settings > AI Assistant to use Live Voice',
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

    // Warm up system voices list early (Chromium populates getVoices() asynchronously)
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.getVoices()
      } catch {
        // ignore
      }
    }

    this.turnEpoch += 1
    this.clearTimers()
    this.emit({
      isActive: true,
      isMuted: false,
      error: null,
      phase: 'listening',
      audioLevel: 0,
      speechDetected: false,
      statusDetail: 'Listening…'
    })

    await this.beginListening(this.turnEpoch)
  }

  /**
   * Ends Live Voice mode cleanly and releases all microphone resources.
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

    this.emit({
      isActive: false,
      phase: 'idle',
      isMuted: false,
      audioLevel: 0,
      speechDetected: false,
      error: null,
      statusDetail: ''
    })
  }

  toggle(): void {
    if (this.state.isActive) {
      this.stop()
    } else {
      void this.start()
    }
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
   * Barge-in: immediately cuts off Lumina's voice (and cancels streaming if still thinking)
   * and jumps straight back into listening for your next question.
   */
  interrupt(): void {
    if (!this.state.isActive) return

    const wasThinkingOrStreaming =
      this.state.phase === 'thinking' || (this.state.phase === 'speaking' && !this.streamFinished)
    this.turnEpoch += 1
    this.clearTimers()
    this.stopBargeInMonitor(false)
    this.stopCurrentPlayback()
    this.abortInFlight()
    this.audioQueue = []
    this.spokenCursor = 0
    this.streamFinished = true

    if (wasThinkingOrStreaming) {
      this.bridge?.onCancelAI()
    }

    if (this.state.isMuted) {
      this.emit({ isMuted: false })
    }

    void this.beginListening(this.turnEpoch)
  }

  /**
   * Finishes the current listening turn immediately without waiting for the silence timer.
   */
  sendNow(): void {
    if (!this.state.isActive || this.state.phase !== 'listening' || this.isStoppingTurn) return
    if (this.recognition) {
      const pending = this.recognitionFinalText.trim()
      this.stopBrowserRecognition()
      if (pending) {
        void this.dispatchSpokenPrompt(pending, this.turnEpoch)
      }
      return
    }
    void this.finishVadTurn(this.turnEpoch)
  }

  /**
   * Feeds the latest streamed assistant response text into the sentence-chunked TTS queue.
   * Safe to call on every render/token update while Live Voice is active.
   */
  feedAssistantStream(rawContent: string, isFinal: boolean): void {
    if (!this.state.isActive) return
    if (this.state.phase !== 'thinking' && this.state.phase !== 'speaking') return

    const epoch = this.turnEpoch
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
        const apiKey = this.getApiKey()
        if (!this.abortController || this.abortController.signal.aborted) {
          this.abortController = new AbortController()
        }
        const signal = this.abortController.signal

        for (const chunk of chunks) {
          if (mode === 'fast') {
            this.audioQueue.push({ epoch, text: chunk, mode, blobPromise: null })
          } else {
            const blobPromise = synthesizeDeepSeekSpeech(
              chunk,
              apiKey,
              mode,
              signal
            ).catch((err) => {
              if (err instanceof Error && err.name === 'AbortError') return null
              console.warn('[LuminaLiveVoice] TTS chunk failed:', err)
              return null
            })
            this.audioQueue.push({ epoch, text: chunk, mode, blobPromise })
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
      statusDetail: 'Listening…'
    })

    // Fast path: live streaming browser SpeechRecognition (~0ms end-of-speech latency)
    if (this.browserSttSupported && this.tryStartBrowserRecognition(epoch)) {
      return
    }

    // Universal fallback: AudioRecorder with 520ms VAD + DeepSeek ASR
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
            void this.dispatchSpokenPrompt(finalPrompt, epoch)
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
          if (res.isFinal) {
            finalStr += transcript
          } else {
            interimStr += transcript
          }
        }
        latestCombined = `${finalStr} ${interimStr}`.replace(/\s+/g, ' ').trim()
        this.recognitionFinalText = latestCombined

        if (latestCombined) {
          hasHeardWords = true
          const preview =
            latestCombined.length > 42 ? `…${latestCombined.slice(-40)}` : latestCombined
          this.emit({
            speechDetected: true,
            audioLevel: 0.62,
            statusDetail: preview
          })
          scheduleSubmit()
        }
      }

      rec.onerror = (event: any) => {
        const errCode = String(event?.error || '')
        if (!this.state.isActive || epoch !== this.turnEpoch) return
        if (errCode === 'aborted') return

        // If the WebView lacks Google speech service or network, permanently fall back to DeepSeek ASR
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
          void this.dispatchSpokenPrompt(finalPrompt, epoch)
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
          if (this.speechStartedAt === 0) {
            this.speechStartedAt = now
          }
          this.lastVoiceActiveAt = now

          if (!this.hasDetectedSpeech && now - this.speechStartedAt >= SPEECH_MIN_ACTIVE_MS) {
            this.hasDetectedSpeech = true
            this.emit({ speechDetected: true, statusDetail: 'Hearing you…' })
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
      statusDetail: 'Transcribing…'
    })

    try {
      const audioBlob = await this.recorder.stop()
      if (!this.state.isActive || epoch !== this.turnEpoch) return

      if (!audioBlob || audioBlob.size < 400) {
        await this.beginListening(epoch)
        return
      }

      const apiKey = this.getApiKey()
      this.abortController = new AbortController()
      const transcript = await transcribeWithDeepSeek(
        audioBlob,
        apiKey,
        this.abortController.signal
      )

      if (!this.state.isActive || epoch !== this.turnEpoch) return

      const cleanPrompt = transcript.trim()
      if (!cleanPrompt) {
        await this.beginListening(epoch)
        return
      }

      await this.dispatchSpokenPrompt(cleanPrompt, epoch)
    } catch (err) {
      if (!this.state.isActive || epoch !== this.turnEpoch) return
      if (err instanceof Error && err.name === 'AbortError') return

      console.warn('[LuminaLiveVoice] Turn error:', err)
      this.emit({
        error: err instanceof Error ? err.message : 'Voice error',
        statusDetail: 'Retrying…'
      })
      this.scheduleResumeListening(epoch, 800)
    }
  }

  private async dispatchSpokenPrompt(cleanPrompt: string, epoch: number): Promise<void> {
    if (!this.state.isActive || epoch !== this.turnEpoch) return

    this.spokenCursor = 0
    this.streamFinished = false
    this.audioQueue = []
    this.emit({
      phase: 'thinking',
      audioLevel: 0,
      speechDetected: false,
      statusDetail: 'Thinking…'
    })

    // Start echo-cancelled barge-in monitor so you can interrupt by simply speaking
    if (!this.state.isMuted) {
      void this.startBargeInMonitor(epoch)
    }

    if (this.bridge) {
      await this.bridge.onSendPrompt(cleanPrompt)
    } else {
      await this.beginListening(epoch)
    }
  }

  // ── Automatic Voice Barge-In Monitor (talk over Lumina to interrupt) ───────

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
          (this.state.phase !== 'speaking' && this.state.phase !== 'thinking')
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
              // User is speaking over Lumina — cut off playback and listen immediately!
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
      // Non-fatal: user can still interrupt with Space or clicking the orb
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
          this.emit({
            phase: 'speaking',
            statusDetail: 'Speaking…'
          })
          await this.speakWithSystemVoice(item.text, epoch)
          continue
        }

        const blob = item.blobPromise ? await item.blobPromise : null
        if (!blob || !this.state.isActive || epoch !== this.turnEpoch) continue

        this.emit({
          phase: 'speaking',
          statusDetail: 'Speaking…'
        })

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
      const utterance = new SpeechSynthesisUtterance(text)
      const preferred = pickBestSystemVoice()
      if (preferred) utterance.voice = preferred
      utterance.rate = 1.08
      utterance.pitch = 1.0

      this.startSpeakingPulse(epoch)

      let settled = false
      const done = () => {
        if (settled) return
        settled = true
        window.clearTimeout(safetyTimer)
        resolve()
      }

      const safetyTimer = window.setTimeout(done, Math.max(4000, text.length * 105))
      utterance.onend = done
      utterance.onerror = done

      try {
        synth.speak(utterance)
      } catch {
        done()
      }
    })
  }

  private playBlob(blob: Blob, epoch: number): Promise<void> {
    return new Promise((resolve) => {
      if (!this.state.isActive || epoch !== this.turnEpoch) {
        resolve()
        return
      }

      this.stopCurrentPlayback()
      const objectUrl = URL.createObjectURL(blob)
      const audio = new Audio(objectUrl)
      this.currentAudio = audio
      this.currentAudioUrl = objectUrl

      this.startSpeakingPulse(epoch)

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
    this.speakingPulseTimer = setInterval(() => {
      if (!this.state.isActive || epoch !== this.turnEpoch || this.state.phase !== 'speaking') {
        this.stopSpeakingPulse()
        return
      }
      tick += 1
      const level = 0.35 + Math.abs(Math.sin(tick * 0.65)) * 0.45
      this.emit({ audioLevel: level })
    }, 85)
  }

  private stopSpeakingPulse(): void {
    if (this.speakingPulseTimer) {
      clearInterval(this.speakingPulseTimer)
      this.speakingPulseTimer = null
    }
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
