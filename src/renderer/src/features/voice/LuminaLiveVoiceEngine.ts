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
  streamDeepSeekSpeechPcm,
  stopDeepSeekSpeech,
  type DeepSeekVoiceId
} from './hooks/deepseekVoice'
import { streamOpenAISpeechPcm, streamOpenRouterSpeechPcm } from './hooks/openrouterVoice'
import { tryTranscribeWithHexIfEnabled } from './hooks/hexVoice'
import { hasLuminaProAuth } from '../../core/luminaProClient'
import { voiceService } from './hooks/Services'
import { useSettingsStore } from '../../core/store/SettingStore'
import { extractMemoryCapture, luminaMemory } from '../../core/ai/memory/luminaMemory'
import { useAIStore } from '../AI/tools/lumina'
import { AIProviderFactory, resolveProviderConfig } from '../AI/providers'
import type { ChatMessageParam } from '../AI/providers/BaseProvider'
import type { LuminaLiveTranscriptEntry } from './LuminaGeminiLiveEngine'
import {
  sanitizeTextForSpeech,
  extractSpeakableChunks,
  normalizeApiKey
} from './LuminaVoicePatterns'
import { buildLuminaLiveWorkspaceContextAsync } from './LuminaLiveWorkspaceContext'
import {
  getLuminaLiveWorkspaceTools,
  getLuminaLiveToolStatusLabel,
  publishLiveToolResultToChat,
  LUMINA_LIVE_WORKSPACE_CAPABILITIES_PROMPT
} from './LuminaLiveWorkspaceTools'
import {
  cleanRawToolLeaks,
  parseAndExecuteDSML
} from '../AI/services/streaming/toolCallInterceptor'
import {
  luminaQuietListen,
  QUIET_LISTEN_LANGUAGE_RULE
} from './LuminaQuietListenMode'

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
}

const VOICE_STORAGE_KEY = 'lumina_live_voice_id'

// Bounded sliding windows so memory & token spend stay low across non-stop voice sessions
const MAX_HISTORY_MESSAGES = 10
const MAX_TRANSCRIPT_ENTRIES = 60
const MAX_HISTORY_CHARS_PER_MSG = 400

// Only skip tool schemas on trivial 1-2 word greetings/acks to keep tokens lean
const PURE_GREETING_RE =
  /^(?:hi|hey|hello|yo|thanks?|thank\s+you|ok(?:ay)?|got\s+it|cool|nice|great|bye|goodbye)[\s!.,?]*$/i

// Adaptive VAD tuning (adapts to each laptop's ambient noise floor so it never hangs)
const SPEECH_MIN_ACTIVE_MS = 100
const SILENCE_AUTO_SEND_MS = 520
const MAX_UTTERANCE_MS = 15_000
const POST_SPEECH_ECHO_GUARD_MS = 160
const DEEPSEEK_PCM_SAMPLE_RATE = 24000

// Common Whisper/ASR silence hallucinations (often stray Chinese subtitle phrases on quiet mic noise)
const STT_HALLUCINATION_RE =
  /^(?:谢谢观看|感谢观看|感谢收看|请不吝点赞|订阅|字幕由|中文字幕|谢谢大家|拜拜|thank you for watching|thanks for watching|subtitles by|amara\.org|\.{2,}|[。\s,，!?！？]+)$/i

function isLikelySttHallucination(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed) return true
  if (STT_HALLUCINATION_RE.test(trimmed)) return true
  // Filter stray short CJK-only bursts (<= 6 chars) when browser locale is non-Chinese
  const lang = typeof navigator !== 'undefined' ? (navigator.language || '').toLowerCase() : 'en'
  if (!lang.startsWith('zh') && /^[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef\s]{1,8}$/.test(trimmed)) {
    return true
  }
  return false
}

const LIVE_VOICE_SYSTEM_PROMPT =
  'You are Brinsharp, a calm, sharp, deeply intelligent real-time voice assistant built directly into the Brinsharp workspace and notes app. ' +
  QUIET_LISTEN_LANGUAGE_RULE +
  ' ' +
  'You have live visibility into the user\'s permanent memory (name, role, preferences, learned facts), workspace folders, currently open note or PDF (including unsaved edits), open tabs, and relevant notes provided below. ' +
  'Ground your answers directly in that memory and workspace context—never claim you cannot see their notes, PDFs, memory, or workspace. ' +
  LUMINA_LIVE_WORKSPACE_CAPABILITIES_PROMPT +
  ' ' +
  'Never output raw XML/tool tags like <searchPdf> or </searchPdf>. ' +
  'Spell out page and section numbers naturally in words (e.g. "page four", "section two"). ' +
  'Be direct, insightful, and conversational in 1–3 concise spoken sentences unless the user asks for depth. ' +
  'Avoid markdown tables, bullet lists, code fences, or filler preambles so your answer sounds immediate and natural.'

function pickBestSystemVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null
  const voices = window.speechSynthesis.getVoices()
  if (!voices || voices.length === 0) return null

  const englishVoices = voices.filter((v) => /^en([-_]|$)/i.test(v.lang))
  const pool = englishVoices.length > 0 ? englishVoices : voices

  const preferredPatterns = [
    /aria.*natural/i,
    /jenny.*natural/i,
    /andrew.*natural/i,
    /guy.*natural/i,
    /emma.*natural/i,
    /brian.*natural/i,
    /natural/i,
    /google us english/i,
    /samantha/i,
    /en[-_]us/i,
    /^en/i
  ]

  for (const pattern of preferredPatterns) {
    const match = pool.find((v) => pattern.test(v.name) || pattern.test(v.lang))
    if (match) return match
  }
  return pool[0] || null
}

function loadSavedVoiceId(): LuminaLiveVoiceId {
  try {
    const saved = localStorage.getItem(VOICE_STORAGE_KEY)
    if (saved === 'fast' || saved === 'tide' || saved === 'stella') return saved
  } catch {
    // ignore storage errors
  }
  return 'stella'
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

  // VAD tracking for audio-recorder listening (with live ambient noise-floor calibration)
  private listenStartedAt = 0
  private speechStartedAt = 0
  private lastVoiceActiveAt = 0
  private hasDetectedSpeech = false
  private isStoppingTurn = false
  private ambientNoiseFloor = 0.04
  private utterancePeak = 0

  // Streaming TTS state (gapless 24kHz PCM playback for DeepSeek + system voice fallback)
  private spokenCursor = 0
  private streamFinished = false
  private audioQueue: QueuedSpeechChunk[] = []
  private isDrainingAudio = false
  private playbackCtx: AudioContext | null = null
  private nextPcmPlayTime = 0
  private activePcmSources: Set<AudioBufferSourceNode> = new Set()
  private resumeListenTimer: ReturnType<typeof setTimeout> | null = null
  private speakingPulseTimer: ReturnType<typeof setInterval> | null = null
  private speechWordPeak = 0.45

  // Hands-free echo-cancelled barge-in monitor (stops Lumina instantly when user starts talking)
  private bargeInStream: MediaStream | null = null
  private bargeInCtx: AudioContext | null = null
  private bargeInTimer: ReturnType<typeof setInterval> | null = null
  private bargeInSpeechSince = 0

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

  private getOpenRouterKey(): string {
    return normalizeApiKey(useSettingsStore.getState().settings?.openrouterKey)
  }

  private getOpenAIKey(): string {
    return normalizeApiKey(useSettingsStore.getState().settings?.openaiKey)
  }

  private getGeminiKey(): string {
    return normalizeApiKey(useSettingsStore.getState().settings?.geminiKey)
  }

  private isOpenRouterActive(): boolean {
    return useSettingsStore.getState().settings?.activeProvider === 'openrouter'
  }

  private hasNeuralTtsKey(): boolean {
    return Boolean(
      this.getOpenRouterKey() ||
        this.getOpenAIKey() ||
        this.getDeepSeekKey() ||
        hasLuminaProAuth()
    )
  }

  setVoiceId(voiceId: LuminaLiveVoiceId): void {
    // Allow cloud neural voices when DeepSeek or OpenRouter (when active) has a key configured
    const effective: LuminaLiveVoiceId =
      voiceId !== 'fast' && !this.hasNeuralTtsKey() ? 'fast' : voiceId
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
    const hasProAuth = resolved.providerType === 'deepseek' && hasLuminaProAuth()
    if (resolved.providerType !== 'ollama' && !hasProAuth && !normalizeApiKey(resolved.apiKey)) {
      const noAiMessage =
        'No AI provider is available. Add an API key in Settings → AI Assistant to start Spotlight.'
      this.emit({
        isActive: true,
        isMuted: true,
        phase: 'idle',
        audioLevel: 0,
        speechDetected: false,
        error: noAiMessage,
        statusDetail: 'No AI available',
        transcript: [
          {
            id: `no-ai-${Date.now()}`,
            role: 'assistant',
            text: noAiMessage
          }
        ]
      })
      window.dispatchEvent(
        new CustomEvent('show-toast', {
          detail: {
            message: noAiMessage,
            type: 'warning'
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

    // Prefer natural cloud neural voices (`stella`/`tide`) whenever any cloud TTS key
    // or Lumina Pro auth is available — avoids robotic OS voices.
    // Paired with sentence prefetching in `drainAudioQueue` for gapless playback.
    const effectiveVoice: LuminaLiveVoiceId = this.hasNeuralTtsKey()
      ? this.state.voiceId === 'tide'
        ? 'tide'
        : 'stella'
      : 'fast'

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
    this.stopBargeInMonitor()
    this.stopBrowserRecognition()
    this.stopCurrentPlayback()
    this.abortInFlight()
    this.recorder.cancel()
    this.recorder.cleanup(true)
    this.history = []

    if (this.playbackCtx && this.playbackCtx.state !== 'closed') {
      try {
        void this.playbackCtx.close()
      } catch {
        // ignore
      }
      this.playbackCtx = null
    }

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
      }
    }
  }

  /**
   * Interrupt: immediately cuts off Lumina's voice and any active LLM stream,
   * then jumps straight back into listening.
   */
  interrupt(): void {
    if (!this.state.isActive) return

    this.turnEpoch += 1
    this.clearTimers()
    this.stopBargeInMonitor()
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

    // Quiet / Silent-Listening Mode check (isolated controller)
    const quietResult = await luminaQuietListen.handleUtterance(cleanPrompt)
    if (!this.state.isActive || epoch !== this.turnEpoch) return
    if (quietResult.handledSilently) {
      this.audioQueue = []
      stopDeepSeekSpeech()
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel()
        } catch {
          // ignore
        }
      }
      this.emit({
        phase: 'listening',
        audioLevel: 0,
        speechDetected: false,
        error: null,
        statusDetail: quietResult.statusLabel || 'Quietly listening'
      })
      this.scheduleResumeListening(epoch, 80)
      return
    }
    const effectivePrompt = quietResult.resumePrompt || cleanPrompt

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
      // Load permanent memory & workspace context in parallel and auto-capture memorable facts
      const memoryCapture = extractMemoryCapture(effectivePrompt)
      const [workspaceContext] = await Promise.all([
        buildLuminaLiveWorkspaceContextAsync(effectivePrompt),
        luminaMemory.getMemory().catch(() => null),
        memoryCapture
          ? luminaMemory
              .saveFact({
                fact: memoryCapture.fact,
                category: memoryCapture.category,
                key: memoryCapture.key
              })
              .catch(() => null)
          : Promise.resolve(null)
      ])
      const memoryBlock = luminaMemory.getPromptBlock()
      const systemSections = [LIVE_VOICE_SYSTEM_PROMPT]
      if (memoryBlock) systemSections.push(memoryBlock)
      if (workspaceContext) systemSections.push(workspaceContext)
      const systemContent = systemSections.join('\n\n')
      const messages: ChatMessageParam[] = [
        { role: 'system', content: systemContent },
        ...this.history,
        { role: 'user', content: effectivePrompt }
      ]

      const needsWorkspaceTools = !PURE_GREETING_RE.test(effectivePrompt)
      const liveTools = needsWorkspaceTools ? getLuminaLiveWorkspaceTools() : undefined
      const executedSummaries: string[] = []
      let fullReply = ''
      for await (const delta of provider.chatStream(messages, {
        model: resolved.activeModel || undefined,
        temperature: 0.45,
        max_tokens: needsWorkspaceTools ? 2048 : 320,
        signal: this.abortController.signal,
        tools: liveTools,
        onToolActivity: (toolName: string, args: Record<string, any>, result: any) => {
          if (!this.state.isActive || epoch !== this.turnEpoch) return
          if (result) {
            publishLiveToolResultToChat(toolName, args || {}, result)
          }
          if (!result) {
            this.emit({
              phase: 'thinking',
              statusDetail: getLuminaLiveToolStatusLabel(toolName, args)
            })
          } else if (typeof result?.summary === 'string' && result.summary.trim()) {
            executedSummaries.push(result.summary.trim())
          }
        }
      })) {
        if (!this.state.isActive || epoch !== this.turnEpoch) return
        if (!delta) continue
        fullReply += delta
        const visibleReply = cleanRawToolLeaks(fullReply)
        if (visibleReply) {
          this.upsertTranscriptEntry(assistantEntryId, 'assistant', visibleReply)
          this.feedAssistantStream(visibleReply, false, epoch)
        }
      }

      if (!this.state.isActive || epoch !== this.turnEpoch) return

      // Safety fallback: if a model leaked XML/DSML tool markup instead of native tool calls, execute it now
      if (fullReply && liveTools) {
        const intercepted = await parseAndExecuteDSML(fullReply, liveTools, executedSummaries)
        if (intercepted.didExecute) {
          fullReply = intercepted.cleanedText
        }
      }

      let finalVisibleReply = cleanRawToolLeaks(fullReply).trim()
      if (!finalVisibleReply && executedSummaries.length > 0) {
        finalVisibleReply = `Done. ${executedSummaries.join(' ')}`
      }

      if (!finalVisibleReply) {
        this.emit({
          error: 'No response received from model.',
          statusDetail: 'No reply'
        })
        this.scheduleResumeListening(epoch, 1000)
        return
      }

      this.upsertTranscriptEntry(assistantEntryId, 'assistant', finalVisibleReply)
      this.pushHistoryTurn(cleanPrompt, finalVisibleReply)
      this.feedAssistantStream(finalVisibleReply, true, epoch)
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

    // Mirror live turns directly into Lumina Chat so replies, badges, and search results appear in-chat
    try {
      const ai = useAIStore.getState()
      const current = [...(ai.chatMessages || [])]
      const msgIdx = current.findIndex((m: any) => m.id === id)
      if (msgIdx !== -1) {
        current[msgIdx] = { ...current[msgIdx], content: clean }
      } else {
        current.push({
          id,
          role,
          content: clean,
          timestamp: Date.now()
        })
      }
      useAIStore.setState({ chatMessages: current })
    } catch {
      // ignore store sync errors
    }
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
        const effectiveMode: LuminaLiveVoiceId =
          mode !== 'fast' && this.hasNeuralTtsKey() ? mode : 'fast'

        for (const chunk of chunks) {
          this.audioQueue.push({ epoch, text: chunk, mode: effectiveMode })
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
    this.ambientNoiseFloor = 0.04
    this.utterancePeak = 0

    let lastUiEmitAt = 0

    try {
      await this.recorder.start((volume: number) => {
        if (!this.state.isActive || epoch !== this.turnEpoch || this.isStoppingTurn) return

        const now = Date.now()
        if (now - lastUiEmitAt >= 65) {
          lastUiEmitAt = now
          this.emit({ audioLevel: volume })
        }

        // Continuously adapt noise floor while idle so laptop fans / AGC never stall end-of-speech
        if (!this.hasDetectedSpeech) {
          const alpha = now - this.listenStartedAt < 450 ? 0.25 : 0.05
          if (volume < this.ambientNoiseFloor * 1.8 + 0.06) {
            this.ambientNoiseFloor = this.ambientNoiseFloor * (1 - alpha) + volume * alpha
          }
        }

        const startThreshold = Math.max(0.08, this.ambientNoiseFloor * 1.85 + 0.035)
        const silenceThreshold = Math.max(
          this.ambientNoiseFloor * 1.3 + 0.018,
          this.utterancePeak * 0.34
        )

        if (!this.hasDetectedSpeech) {
          if (volume >= startThreshold) {
            if (this.speechStartedAt === 0) this.speechStartedAt = now
            this.lastVoiceActiveAt = now
            if (volume > this.utterancePeak) this.utterancePeak = volume

            if (now - this.speechStartedAt >= SPEECH_MIN_ACTIVE_MS) {
              this.hasDetectedSpeech = true
              this.emit({ speechDetected: true, statusDetail: 'Listening' })
            }
          } else if (this.speechStartedAt > 0 && now - this.lastVoiceActiveAt > 200) {
            this.speechStartedAt = 0
            this.utterancePeak = 0
          }
        } else {
          if (volume > this.utterancePeak) this.utterancePeak = volume
          if (volume >= silenceThreshold) {
            this.lastVoiceActiveAt = now
          }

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

      // Prefer optional local Hex STT when enabled and installed (free, offline, zero subscription)
      const hexResult = await tryTranscribeWithHexIfEnabled(audioBlob)
      if (!this.state.isActive || epoch !== this.turnEpoch) return

      let transcript = ''
      if (hexResult.handled) {
        transcript = hexResult.text
      } else {
        const settings = useSettingsStore.getState().settings || {}
        const activeProvider = settings.activeProvider || 'deepseek'
        const dsKey = this.getDeepSeekKey()
        const canUseDeepSeekVoice = Boolean(dsKey || hasLuminaProAuth())
        const openaiKey = this.getOpenAIKey()
        const geminiKey = this.getGeminiKey()
        if (!canUseDeepSeekVoice && !openaiKey && !geminiKey) {
          this.emit({
            error: 'No voice service available. Enable local dictation in Settings → Voice, or sign in to Brinsharp AI.',
            statusDetail: 'Voice unavailable'
          })
          this.scheduleResumeListening(epoch, 1500)
          return
        }

        this.abortController = new AbortController()
        const tryOrder: Array<'gemini' | 'openai' | 'deepseek'> = []
        if (activeProvider === 'gemini' && geminiKey) tryOrder.push('gemini')
        if (activeProvider === 'openai' && openaiKey) tryOrder.push('openai')
        if (activeProvider === 'deepseek' && canUseDeepSeekVoice) tryOrder.push('deepseek')
        if (openaiKey && !tryOrder.includes('openai')) tryOrder.push('openai')
        if (geminiKey && !tryOrder.includes('gemini')) tryOrder.push('gemini')
        if (canUseDeepSeekVoice && !tryOrder.includes('deepseek') && tryOrder.length === 0) tryOrder.push('deepseek')

        let firstErr: unknown = null
        for (const p of tryOrder) {
          try {
            if (p === 'deepseek') {
              transcript = await transcribeWithDeepSeek(audioBlob, dsKey, this.abortController.signal)
            } else if (p === 'openai') {
              const form = new FormData()
              form.append('file', audioBlob, 'voice.webm')
              form.append('model', 'whisper-1')
              const sttRes = await fetch('https://api.openai.com/v1/audio/transcriptions', {
                method: 'POST',
                headers: { Authorization: `Bearer ${openaiKey}` },
                body: form,
                signal: this.abortController.signal
              })
              if (!sttRes.ok) throw new Error(`Brinsharp AI voice error (HTTP ${sttRes.status})`)
              const sttData = (await sttRes.json()) as { text?: string }
              transcript = sttData.text || ''
            } else if (p === 'gemini') {
              const buf = new Uint8Array(await audioBlob.arrayBuffer())
              let bin = ''
              for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i])
              const b64 = btoa(bin)
              const cleanMime = (audioBlob.type || 'audio/webm').split(';')[0].trim() || 'audio/webm'
              const modelCandidates = Array.from(
                new Set(
                  [
                    activeProvider === 'gemini' && settings.activeModel ? String(settings.activeModel) : '',
                    'gemini-2.5-flash',
                    'gemini-2.0-flash',
                    'gemini-1.5-flash'
                  ].filter(Boolean)
                )
              )
              let gemErr = 'Brinsharp AI voice transcription failed'
              let ok = false
              for (const model of modelCandidates) {
                const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(geminiKey)}`
                const sttRes = await fetch(endpoint, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    contents: [
                      {
                        parts: [
                          { text: 'Transcribe this audio verbatim. Return only the spoken words.' },
                          { inline_data: { mime_type: cleanMime, data: b64 } }
                        ]
                      }
                    ]
                  }),
                  signal: this.abortController.signal
                })
                if (sttRes.ok) {
                  const sttData = (await sttRes.json()) as {
                    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
                  }
                  transcript = sttData.candidates?.[0]?.content?.parts?.[0]?.text || ''
                  ok = true
                  break
                }
                const errBody = await sttRes.text().catch(() => '')
                gemErr = `Brinsharp AI voice error (HTTP ${sttRes.status})${errBody ? `: ${errBody.slice(0, 120)}` : ''}`
                if (sttRes.status === 401 || sttRes.status === 403) break
              }
              if (!ok) throw new Error(gemErr)
            }
            firstErr = null
            break
          } catch (err) {
            if (this.abortController.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
              throw err
            }
            console.warn(`[LuminaLiveVoice] ${p} STT failed:`, err)
            if (!firstErr) firstErr = err
          }
        }
        if (firstErr) throw firstErr
      }

      if (!this.state.isActive || epoch !== this.turnEpoch) return

      const cleanPrompt = transcript.trim()
      if (!cleanPrompt || isLikelySttHallucination(cleanPrompt)) {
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

  // ── Streaming TTS Audio Queue (24kHz PCM streaming + system voice fallback) ─

  private async schedulePrefetchedPcm(
    chunks: Float32Array<ArrayBuffer>[],
    epoch: number
  ): Promise<void> {
    const ctx = await this.ensurePlaybackContext()
    if (!ctx || !this.state.isActive || epoch !== this.turnEpoch) return

    let smoothLevel = 0.3
    let lastEmitAt = 0

    for (const floats of chunks) {
      if (!this.state.isActive || epoch !== this.turnEpoch || !this.playbackCtx) return
      if (floats.length === 0) continue

      let sumSq = 0
      const step = Math.max(1, Math.floor(floats.length / 128))
      let count = 0
      for (let i = 0; i < floats.length; i += step) {
        sumSq += floats[i] * floats[i]
        count += 1
      }
      const target = Math.min(1, Math.sqrt(sumSq / Math.max(1, count)) * 3.8)
      smoothLevel = smoothLevel * 0.5 + target * 0.5

      const nowMs = performance.now()
      if (this.state.phase !== 'speaking' || nowMs - lastEmitAt >= 60) {
        lastEmitAt = nowMs
        this.emit({ phase: 'speaking', statusDetail: 'Speaking', audioLevel: smoothLevel })
      }

      const buffer = this.playbackCtx.createBuffer(1, floats.length, DEEPSEEK_PCM_SAMPLE_RATE)
      buffer.copyToChannel(floats, 0)

      const source = this.playbackCtx.createBufferSource()
      source.buffer = buffer
      source.connect(this.playbackCtx.destination)

      const now = this.playbackCtx.currentTime
      const startAt = Math.max(now + 0.015, this.nextPcmPlayTime)
      this.nextPcmPlayTime = startAt + buffer.duration

      this.activePcmSources.add(source)
      source.onended = () => {
        this.activePcmSources.delete(source)
      }
      source.start(startAt)
    }
  }

  /**
   * Prefetches the next queued cloud-TTS sentence into memory while the current sentence
   * is playing, eliminating HTTP round-trip gaps between sentences.
   */
  private startCloudTtsPrefetch(
    item: QueuedSpeechChunk,
    signal?: AbortSignal
  ): Promise<Float32Array<ArrayBuffer>[] | null> {
    const chunks: Float32Array<ArrayBuffer>[] = []
    const collect = (floats: Float32Array<ArrayBuffer>) => {
      if (floats.length > 0) chunks.push(floats)
    }

    return (async () => {
      if (this.isOpenRouterActive()) {
        const orKey = this.getOpenRouterKey()
        if (orKey) {
          try {
            await streamOpenRouterSpeechPcm(item.text, orKey, item.mode as DeepSeekVoiceId, collect, signal)
            return chunks.length > 0 ? chunks : null
          } catch {
            chunks.length = 0
          }
        }
      }
      const openaiKey = this.getOpenAIKey()
      if (openaiKey) {
        try {
          await streamOpenAISpeechPcm(item.text, openaiKey, item.mode as DeepSeekVoiceId, collect, signal)
          return chunks.length > 0 ? chunks : null
        } catch {
          chunks.length = 0
        }
      }
      const dsKey = this.getDeepSeekKey()
      if (dsKey || hasLuminaProAuth()) {
        try {
          await streamDeepSeekSpeechPcm(item.text, dsKey, item.mode as DeepSeekVoiceId, collect, signal)
          return chunks.length > 0 ? chunks : null
        } catch {
          chunks.length = 0
        }
      }
      return null
    })()
  }

  private async drainAudioQueue(epoch: number): Promise<void> {
    if (this.isDrainingAudio) return
    this.isDrainingAudio = true

    const prefetchedMap = new Map<QueuedSpeechChunk, Promise<Float32Array<ArrayBuffer>[] | null>>()

    const maybePrefetchNext = () => {
      const next = this.audioQueue[0]
      if (!next || next.epoch !== epoch || next.mode === 'fast') return
      if (prefetchedMap.has(next)) return
      prefetchedMap.set(next, this.startCloudTtsPrefetch(next, this.abortController?.signal))
    }

    try {
      this.startBargeInMonitor(epoch)
      while (this.audioQueue.length > 0) {
        if (!this.state.isActive || epoch !== this.turnEpoch) return

        const item = this.audioQueue.shift()!
        if (item.epoch !== this.turnEpoch) continue

        if (item.mode === 'fast') {
          this.emit({ phase: 'speaking', statusDetail: 'Speaking' })
          await this.speakWithSystemVoice(item.text, epoch)
          continue
        }

        // Kick off prefetch for the following sentence while this sentence synthesizes/plays
        maybePrefetchNext()

        const prefetchedPromise = prefetchedMap.get(item)
        if (prefetchedPromise) {
          prefetchedMap.delete(item)
          const prefetchedChunks = await prefetchedPromise
          if (!this.state.isActive || epoch !== this.turnEpoch) return
          if (prefetchedChunks && prefetchedChunks.length > 0) {
            await this.schedulePrefetchedPcm(prefetchedChunks, epoch)
            continue
          }
        }

        if (this.isOpenRouterActive()) {
          const orKey = this.getOpenRouterKey()
          if (orKey) {
            try {
              await this.streamAndPlayOpenRouterPcm(item.text, orKey, item.mode, epoch)
              continue
            } catch (err) {
              if (!this.state.isActive || epoch !== this.turnEpoch) return
              if (err instanceof Error && err.name === 'AbortError') return
              console.warn('[LuminaLiveVoice] OpenRouter PCM TTS failed, falling back:', err)
            }
          }
        }

        // Prefer OpenAI neural TTS (`gpt-4o-mini-tts`) when an OpenAI key is configured
        const openaiKey = this.getOpenAIKey()
        if (openaiKey) {
          try {
            await this.streamAndPlayOpenAIPcm(item.text, openaiKey, item.mode, epoch)
            continue
          } catch (err) {
            if (!this.state.isActive || epoch !== this.turnEpoch) return
            if (err instanceof Error && err.name === 'AbortError') return
            console.warn('[LuminaLiveVoice] OpenAI PCM TTS failed, falling back:', err)
          }
        }

        const dsKey = this.getDeepSeekKey()
        if (dsKey || hasLuminaProAuth()) {
          try {
            await this.streamAndPlayDeepSeekPcm(item.text, dsKey, item.mode, epoch)
            continue
          } catch (err) {
            if (!this.state.isActive || epoch !== this.turnEpoch) return
            if (err instanceof Error && err.name === 'AbortError') return
            console.warn('[LuminaLiveVoice] DeepSeek PCM TTS failed, falling back:', err)
          }
        }

        // Last-resort fallback: OS system voice only when no API TTS key is configured
        this.emit({ phase: 'speaking', statusDetail: 'Speaking' })
        await this.speakWithSystemVoice(item.text, epoch)
      }

      // Wait for any scheduled tail PCM buffers to finish playing before returning to listening
      await this.waitForScheduledPcmDrain(epoch)
    } finally {
      prefetchedMap.clear()
      this.stopBargeInMonitor()
      this.isDrainingAudio = false
      this.stopSpeakingPulse()
    }

    if (this.state.isActive && epoch === this.turnEpoch && this.streamFinished) {
      this.scheduleResumeListening(epoch)
    }
  }

  private async ensurePlaybackContext(): Promise<AudioContext | null> {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return null
    if (!this.playbackCtx || this.playbackCtx.state === 'closed') {
      this.playbackCtx = new AudioCtx({ sampleRate: DEEPSEEK_PCM_SAMPLE_RATE })
      this.nextPcmPlayTime = 0
    }
    if (this.playbackCtx.state === 'suspended') {
      await this.playbackCtx.resume().catch(() => {})
    }
    return this.playbackCtx
  }

  /** Streams raw 24kHz PCM from OpenAI TTS (`gpt-4o-mini-tts`) onto Web Audio. */
  private async streamAndPlayOpenAIPcm(
    text: string,
    apiKey: string,
    voiceId: DeepSeekVoiceId,
    epoch: number
  ): Promise<void> {
    const ctx = await this.ensurePlaybackContext()
    if (!ctx || !this.state.isActive || epoch !== this.turnEpoch) return

    let smoothLevel = 0.3
    let lastEmitAt = 0

    await streamOpenAISpeechPcm(
      text,
      apiKey,
      voiceId,
      (floats) => {
        if (!this.state.isActive || epoch !== this.turnEpoch || !this.playbackCtx) return
        if (floats.length === 0) return

        let sumSq = 0
        const step = Math.max(1, Math.floor(floats.length / 128))
        let count = 0
        for (let i = 0; i < floats.length; i += step) {
          sumSq += floats[i] * floats[i]
          count += 1
        }
        const target = Math.min(1, Math.sqrt(sumSq / Math.max(1, count)) * 3.8)
        smoothLevel = smoothLevel * 0.5 + target * 0.5

        const nowMs = performance.now()
        if (this.state.phase !== 'speaking' || nowMs - lastEmitAt >= 60) {
          lastEmitAt = nowMs
          this.emit({ phase: 'speaking', statusDetail: 'Speaking', audioLevel: smoothLevel })
        }

        const buffer = this.playbackCtx.createBuffer(1, floats.length, DEEPSEEK_PCM_SAMPLE_RATE)
        buffer.copyToChannel(floats, 0)

        const source = this.playbackCtx.createBufferSource()
        source.buffer = buffer
        source.connect(this.playbackCtx.destination)

        const now = this.playbackCtx.currentTime
        const startAt = Math.max(now + 0.015, this.nextPcmPlayTime)
        this.nextPcmPlayTime = startAt + buffer.duration

        this.activePcmSources.add(source)
        source.onended = () => {
          this.activePcmSources.delete(source)
        }
        source.start(startAt)
      },
      this.abortController?.signal
    )
  }

  /**
   * Streams raw 24kHz PCM from OpenRouter's native TTS endpoint (`/api/v1/audio/speech`)
   * and schedules each chunk gaplessly on Web Audio with real RMS lip-sync.
   */
  private async streamAndPlayOpenRouterPcm(
    text: string,
    apiKey: string,
    voiceId: DeepSeekVoiceId,
    epoch: number
  ): Promise<void> {
    const ctx = await this.ensurePlaybackContext()
    if (!ctx || !this.state.isActive || epoch !== this.turnEpoch) return

    let smoothLevel = 0.3
    let lastEmitAt = 0

    await streamOpenRouterSpeechPcm(
      text,
      apiKey,
      voiceId,
      (floats) => {
        if (!this.state.isActive || epoch !== this.turnEpoch || !this.playbackCtx) return
        if (floats.length === 0) return

        let sumSq = 0
        const step = Math.max(1, Math.floor(floats.length / 128))
        let count = 0
        for (let i = 0; i < floats.length; i += step) {
          sumSq += floats[i] * floats[i]
          count += 1
        }
        const target = Math.min(1, Math.sqrt(sumSq / Math.max(1, count)) * 3.8)
        smoothLevel = smoothLevel * 0.5 + target * 0.5

        const nowMs = performance.now()
        if (this.state.phase !== 'speaking' || nowMs - lastEmitAt >= 60) {
          lastEmitAt = nowMs
          this.emit({ phase: 'speaking', statusDetail: 'Speaking', audioLevel: smoothLevel })
        }

        const buffer = this.playbackCtx.createBuffer(1, floats.length, DEEPSEEK_PCM_SAMPLE_RATE)
        buffer.copyToChannel(floats, 0)

        const source = this.playbackCtx.createBufferSource()
        source.buffer = buffer
        source.connect(this.playbackCtx.destination)

        const now = this.playbackCtx.currentTime
        const startAt = Math.max(now + 0.015, this.nextPcmPlayTime)
        this.nextPcmPlayTime = startAt + buffer.duration

        this.activePcmSources.add(source)
        source.onended = () => {
          this.activePcmSources.delete(source)
        }
        source.start(startAt)
      },
      this.abortController?.signal
    )
  }

  /**
   * Streams raw 24kHz PCM from DeepSeek TTS and schedules each chunk gaplessly
   * on Web Audio the moment bytes arrive (~0.8s TTFA, with real RMS lip-sync).
   */
  private async streamAndPlayDeepSeekPcm(
    text: string,
    apiKey: string,
    voiceId: DeepSeekVoiceId,
    epoch: number
  ): Promise<void> {
    const ctx = await this.ensurePlaybackContext()
    if (!ctx || !this.state.isActive || epoch !== this.turnEpoch) return

    let smoothLevel = 0.3
    let lastEmitAt = 0

    await streamDeepSeekSpeechPcm(
      text,
      apiKey,
      voiceId,
      (floats) => {
        if (!this.state.isActive || epoch !== this.turnEpoch || !this.playbackCtx) return
        if (floats.length === 0) return

        // Real RMS speech amplitude for smooth lip-sync
        let sumSq = 0
        const step = Math.max(1, Math.floor(floats.length / 128))
        let count = 0
        for (let i = 0; i < floats.length; i += step) {
          sumSq += floats[i] * floats[i]
          count += 1
        }
        const target = Math.min(1, Math.sqrt(sumSq / Math.max(1, count)) * 3.8)
        smoothLevel = smoothLevel * 0.5 + target * 0.5

        const nowMs = performance.now()
        if (this.state.phase !== 'speaking' || nowMs - lastEmitAt >= 60) {
          lastEmitAt = nowMs
          this.emit({ phase: 'speaking', statusDetail: 'Speaking', audioLevel: smoothLevel })
        }

        const buffer = this.playbackCtx.createBuffer(1, floats.length, DEEPSEEK_PCM_SAMPLE_RATE)
        buffer.copyToChannel(floats, 0)

        const source = this.playbackCtx.createBufferSource()
        source.buffer = buffer
        source.connect(this.playbackCtx.destination)

        const now = this.playbackCtx.currentTime
        const startAt = Math.max(now + 0.015, this.nextPcmPlayTime)
        this.nextPcmPlayTime = startAt + buffer.duration

        this.activePcmSources.add(source)
        source.onended = () => {
          this.activePcmSources.delete(source)
        }
        source.start(startAt)
      },
      this.abortController?.signal
    )
  }

  private waitForScheduledPcmDrain(epoch: number): Promise<void> {
    if (!this.playbackCtx || this.activePcmSources.size === 0) return Promise.resolve()
    const remainingSec = Math.max(0, this.nextPcmPlayTime - this.playbackCtx.currentTime)
    if (remainingSec <= 0.02) return Promise.resolve()

    return new Promise((resolve) => {
      const timer = window.setTimeout(resolve, Math.ceil(remainingSec * 1000) + 40)
      const checkAbort = () => {
        if (!this.state.isActive || epoch !== this.turnEpoch) {
          window.clearTimeout(timer)
          resolve()
        }
      }
      this.abortController?.signal.addEventListener('abort', checkAbort, { once: true })
    })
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
    for (const src of this.activePcmSources) {
      try {
        src.onended = null
        src.stop()
        src.disconnect()
      } catch {
        // ignore
      }
    }
    this.activePcmSources.clear()
    this.nextPcmPlayTime = 0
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

  private startBargeInMonitor(epoch: number): void {
    this.stopBargeInMonitor()
    if (
      !this.state.isActive ||
      this.state.isMuted ||
      epoch !== this.turnEpoch ||
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      return
    }

    const startedAt = Date.now()
    void navigator.mediaDevices
      .getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      })
      .then((stream) => {
        if (!this.state.isActive || this.state.isMuted || epoch !== this.turnEpoch || !this.isDrainingAudio) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }

        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
        if (!AudioCtx) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }

        const ctx = new AudioCtx()
        const source = ctx.createMediaStreamSource(stream)
        const analyser = ctx.createAnalyser()
        analyser.fftSize = 512
        source.connect(analyser)
        const samples = new Uint8Array(analyser.fftSize)

        this.bargeInStream = stream
        this.bargeInCtx = ctx
        this.bargeInSpeechSince = 0

        this.bargeInTimer = setInterval(() => {
          if (!this.state.isActive || this.state.isMuted || epoch !== this.turnEpoch) {
            this.stopBargeInMonitor()
            return
          }
          // Ignore the brief initial guard right after user finishes speaking
          if (Date.now() - startedAt < 450) return

          analyser.getByteTimeDomainData(samples)
          let sumSq = 0
          for (let i = 0; i < samples.length; i++) {
            const norm = (samples[i] - 128) / 128
            sumSq += norm * norm
          }
          const rms = Math.sqrt(sumSq / samples.length)
          const threshold = Math.max(0.085, this.ambientNoiseFloor * 2.8)

          if (rms >= threshold) {
            if (!this.bargeInSpeechSince) {
              this.bargeInSpeechSince = Date.now()
            } else if (Date.now() - this.bargeInSpeechSince >= 220) {
              this.interrupt()
            }
          } else {
            this.bargeInSpeechSince = 0
          }
        }, 60)
      })
      .catch(() => {
        // Silently ignore if mic permission or secondary stream is unavailable
      })
  }

  private stopBargeInMonitor(): void {
    if (this.bargeInTimer) {
      clearInterval(this.bargeInTimer)
      this.bargeInTimer = null
    }
    this.bargeInSpeechSince = 0
    if (this.bargeInStream) {
      this.bargeInStream.getTracks().forEach((t) => {
        try {
          t.stop()
        } catch {
          // ignore
        }
      })
      this.bargeInStream = null
    }
    if (this.bargeInCtx) {
      try {
        void this.bargeInCtx.close()
      } catch {
        // ignore
      }
      this.bargeInCtx = null
    }
  }

  private clearTimers(): void {
    this.clearResumeTimer()
    this.stopSpeakingPulse()
    this.stopBargeInMonitor()
  }
}

export const luminaLiveVoice = new LuminaLiveVoiceEngine()
