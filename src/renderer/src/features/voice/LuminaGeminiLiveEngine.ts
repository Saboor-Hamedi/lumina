/**
 * LuminaGeminiLiveEngine.ts - Native Real-Time Audio Engine (Google Gemini Live API)
 *
 * Completely separated from `LuminaLiveVoiceEngine.ts` (DeepSeek Live).
 * Connects directly to Google's Gemini Multimodal Live WebSocket (`BidiGenerateContent`)
 * for true full-duplex, low-latency (~300ms) audio-to-audio conversation:
 *   - Streams 16kHz mono PCM16 microphone audio continuously to Gemini.
 *   - Plays incoming 24kHz PCM16 audio gaplessly via Web Audio API.
 *   - Native server-side barge-in: speaking over Gemini immediately triggers
 *     `serverContent.interrupted` and cuts playback mid-word.
 *   - Syncs live user & assistant transcripts directly into the current Lumina
 *     chat session (`useAIStore`) so conversation history is never lost.
 *
 * Zero extra npm dependencies — uses native WebSocket + Web Audio API.
 */

import { useSettingsStore } from '../../core/store/SettingStore'
import { luminaMemory } from '../../core/ai/memory/luminaMemory'
import { useWorkspaceStore } from '../../core/store/workspaceStore'
import { useAIStore } from '../AI/tools/lumina'
import { discoverGeminiLiveModels } from '../AI/providers/LuminaGeminiProvider'
import { voiceService } from './hooks/Services'
import { stopDeepSeekSpeech } from './hooks/deepseekVoice'
import type { LuminaLivePhase } from './LuminaLiveVoiceEngine'
import {
  normalizeApiKey,
  parsePcmSampleRate,
  stripLuminaTags
} from './LuminaVoicePatterns'
import {
  buildLuminaLiveWorkspaceContextAsync,
  buildLuminaLiveActiveNoteSnapshotAsync
} from './LuminaLiveWorkspaceContext'
import {
  getGeminiLiveFunctionDeclarations,
  executeLuminaLiveTool,
  getLuminaLiveToolStatusLabel,
  LUMINA_LIVE_WORKSPACE_CAPABILITIES_PROMPT
} from './LuminaLiveWorkspaceTools'
import {
  luminaQuietListen,
  detectQuietListenIntent,
  QUIET_LISTEN_LANGUAGE_RULE
} from './LuminaQuietListenMode'

export type LuminaGeminiVoiceName = 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Aoede'

export interface LuminaLiveTranscriptEntry {
  id: string
  role: 'user' | 'assistant'
  text: string
}

export interface LuminaGeminiLiveState {
  isActive: boolean
  phase: LuminaLivePhase
  isMuted: boolean
  voiceName: LuminaGeminiVoiceName
  audioLevel: number
  speechDetected: boolean
  error: string | null
  statusDetail: string
  transcript: LuminaLiveTranscriptEntry[]
}

type GeminiLiveListener = (state: LuminaGeminiLiveState) => void

const GEMINI_VOICE_STORAGE_KEY = 'lumina_gemini_live_voice'

const GEMINI_WS_BASE =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent'

// Ordered from newest native-audio model to stable fallbacks so any Google AI Studio key works
const GEMINI_LIVE_MODELS = [
  'models/gemini-2.5-flash-native-audio-preview-12-2025',
  'models/gemini-2.5-flash-native-audio-preview-09-2025',
  'models/gemini-live-2.5-flash-preview',
  'models/gemini-2.0-flash-live-001'
]

const INPUT_SAMPLE_RATE = 16000
const DEFAULT_OUTPUT_SAMPLE_RATE = 24000

function loadSavedGeminiVoice(): LuminaGeminiVoiceName {
  try {
    const saved = localStorage.getItem(GEMINI_VOICE_STORAGE_KEY)
    if (
      saved === 'Puck' ||
      saved === 'Charon' ||
      saved === 'Kore' ||
      saved === 'Fenrir' ||
      saved === 'Aoede'
    ) {
      return saved
    }
  } catch {
    // ignore
  }
  return 'Puck'
}

/**
 * Downsamples Float32 PCM from the device's native sample rate (e.g. 48kHz / 44.1kHz)
 * to 16kHz Int16 PCM expected by Gemini Live.
 */
function downsampleToPcm16(input: Float32Array, inputRate: number, targetRate: number): Int16Array {
  if (inputRate <= 0 || inputRate === targetRate) {
    const out = new Int16Array(input.length)
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]))
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff
    }
    return out
  }

  const ratio = inputRate / targetRate
  const outLen = Math.max(1, Math.floor(input.length / ratio))
  const out = new Int16Array(outLen)
  for (let i = 0; i < outLen; i++) {
    const srcIdx = i * ratio
    const low = Math.floor(srcIdx)
    const high = Math.min(input.length - 1, low + 1)
    const frac = srcIdx - low
    const sample = input[low] + (input[high] - input[low]) * frac
    const clamped = Math.max(-1, Math.min(1, sample))
    out[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff
  }
  return out
}

function int16ToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength)
  let binary = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return btoa(binary)
}

function base64ToFloat32Pcm(b64: string): Float32Array<ArrayBuffer> {
  const binary = atob(b64)
  const len = binary.length
  const bytes = new Uint8Array(len)
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  const view = new DataView(bytes.buffer)
  const sampleCount = Math.floor(len / 2)
  const floats = new Float32Array(new ArrayBuffer(sampleCount * 4))
  for (let i = 0; i < sampleCount; i++) {
    floats[i] = view.getInt16(i * 2, true) / 32768
  }
  return floats
}

/**
 * Builds a concise system instruction seeded with the last few turns of the
 * active Lumina chat so Gemini Live picks up seamlessly where you left off.
 */
async function buildGeminiLiveSystemInstruction(): Promise<string> {
  const messages = useAIStore.getState().chatMessages || []
  const recent = messages
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && m.content?.trim())
    .slice(-6)
    .map((m) => {
      const clean = stripLuminaTags(m.content).slice(0, 400)
      return `${m.role === 'user' ? 'User' : 'Brinsharp'}: ${clean}`
    })
    .join('\n')

  const base =
    'You are Brinsharp, a warm, sharp, deeply intelligent real-time voice assistant built directly into the Brinsharp workspace and notes app. ' +
    QUIET_LISTEN_LANGUAGE_RULE +
    ' ' +
    'You have live visibility into the user\'s permanent memory (name, role, preferences, learned facts), workspace folders, currently open note or PDF, open tabs, and note index provided below. ' +
    'Ground every response in their memory, notes, PDFs, and workspace directly—never claim you cannot see their workspace, memory, notes, or PDFs. ' +
    LUMINA_LIVE_WORKSPACE_CAPABILITIES_PROMPT +
    ' ' +
    'Speak naturally, directly, and concisely in conversational sentences unless the user asks for detail. ' +
    'Never read raw markdown symbols aloud.'

  const [workspaceContext] = await Promise.all([
    buildLuminaLiveWorkspaceContextAsync(),
    luminaMemory.getMemory().catch(() => null)
  ])
  const memoryBlock = luminaMemory.getPromptBlock()
  const parts = [base]
  if (memoryBlock) parts.push(memoryBlock)
  if (workspaceContext) parts.push(workspaceContext)
  if (recent) parts.push(`Recent conversation context:\n${recent}`)
  return parts.join('\n\n')
}

export class LuminaGeminiLiveEngine {
  private listeners: Set<GeminiLiveListener> = new Set()
  private ws: WebSocket | null = null
  private sessionEpoch = 0
  private candidateModels: string[] = [...GEMINI_LIVE_MODELS]
  private modelIndex = 0
  private setupCompleted = false
  private pendingQuietUserText = ''

  // Input mic capture (16kHz PCM16)
  private micStream: MediaStream | null = null
  private inputCtx: AudioContext | null = null
  private inputSource: MediaStreamAudioSourceNode | null = null
  private inputProcessor: ScriptProcessorNode | null = null
  private inputMuteGain: GainNode | null = null

  // Output gapless audio playback (24kHz PCM16)
  private outputCtx: AudioContext | null = null
  private nextPlayTime = 0
  private activeSources: Set<AudioBufferSourceNode> = new Set()
  private speakingPulseTimer: ReturnType<typeof setInterval> | null = null

  // Live transcript sync into current Lumina chat session
  private activeUserMsgId: string | null = null
  private activeUserText = ''
  private activeAssistantMsgId: string | null = null
  private activeAssistantText = ''

  // Mid-session active-note sync (pushes silent context update on tab switch)
  private workspaceUnsub: (() => void) | null = null
  private lastSyncedNoteId: string | null = null

  public state: LuminaGeminiLiveState = {
    isActive: false,
    phase: 'idle',
    isMuted: false,
    voiceName: loadSavedGeminiVoice(),
    audioLevel: 0,
    speechDetected: false,
    error: null,
    statusDetail: '',
    transcript: []
  }

  subscribe(listener: GeminiLiveListener): () => void {
    this.listeners.add(listener)
    listener(this.state)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private emit(patch: Partial<LuminaGeminiLiveState>): void {
    this.state = { ...this.state, ...patch }
    this.listeners.forEach((fn) => fn(this.state))
  }

  private getApiKey(): string {
    return normalizeApiKey(useSettingsStore.getState().settings?.geminiKey)
  }

  setVoiceName(voiceName: LuminaGeminiVoiceName): void {
    try {
      localStorage.setItem(GEMINI_VOICE_STORAGE_KEY, voiceName)
    } catch {
      // ignore
    }
    this.emit({ voiceName })
    // If live session is running, reconnect cleanly so the new voice takes effect immediately
    if (this.state.isActive) {
      this.stop()
      void this.start()
    }
  }

  clearTranscript(): void {
    this.emit({ transcript: [] })
  }

  /**
   * Connects to Gemini Live over WebSocket and starts full-duplex real-time audio.
   */
  async start(): Promise<void> {
    if (this.state.isActive) return

    const apiKey = this.getApiKey()
    if (!apiKey) {
      const noAiMessage =
        'No AI provider is available. Add your Gemini API key in Settings → AI Assistant → Google Gemini to start Live Voice.'
      this.emit({
        isActive: true,
        isMuted: true,
        phase: 'idle',
        audioLevel: 0,
        speechDetected: false,
        error: null,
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

    this.sessionEpoch += 1
    this.modelIndex = 0
    this.setupCompleted = false
    this.resetTurnTranscripts()

    this.emit({
      isActive: true,
      isMuted: false,
      error: null,
      phase: 'thinking',
      audioLevel: 0,
      speechDetected: false,
      statusDetail: 'Connecting…',
      transcript: []
    })

    // Discover live-audio models enabled on this key while acquiring the mic in parallel
    const [micReady, discoveredLive] = await Promise.all([
      this.initMicrophone(this.sessionEpoch),
      discoverGeminiLiveModels(apiKey)
    ])
    if (!micReady) {
      this.stop()
      return
    }

    this.candidateModels = Array.from(new Set([...discoveredLive, ...GEMINI_LIVE_MODELS]))
    this.connectWebSocket(apiKey, this.sessionEpoch)
  }

  /**
   * Closes the Gemini Live WebSocket and releases all audio hardware cleanly.
   */
  stop(): void {
    if (!this.state.isActive) return

    this.sessionEpoch += 1
    this.detachWorkspaceSync()
    this.finalizeTurnTranscripts()
    this.stopOutputPlayback()
    this.teardownMicrophone()
    this.closeWebSocket()

    if (this.outputCtx && this.outputCtx.state !== 'closed') {
      try {
        void this.outputCtx.close()
      } catch {
        // ignore
      }
      this.outputCtx = null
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
    if (this.state.isActive) {
      this.stop()
    } else {
      void this.start()
    }
  }

  toggleMute(): void {
    if (!this.state.isActive) return
    const nextMuted = !this.state.isMuted
    if (this.micStream) {
      this.micStream.getAudioTracks().forEach((t) => {
        t.enabled = !nextMuted
      })
    }
    this.emit({
      isMuted: nextMuted,
      audioLevel: nextMuted ? 0 : this.state.audioLevel,
      speechDetected: false,
      statusDetail: nextMuted ? 'Muted' : this.state.phase === 'speaking' ? 'Speaking…' : 'Listening…'
    })
  }

  /**
   * Manual interrupt (in addition to Gemini's automatic voice barge-in):
   * immediately stops local audio playback and returns to listening.
   */
  interrupt(): void {
    if (!this.state.isActive) return
    this.stopOutputPlayback()
    this.emit({
      phase: 'listening',
      audioLevel: 0,
      statusDetail: this.state.isMuted ? 'Muted' : 'Listening…'
    })
  }

  // ── WebSocket Connection & Protocol ────────────────────────────────────────

  private connectWebSocket(apiKey: string, epoch: number): void {
    if (!this.state.isActive || epoch !== this.sessionEpoch) return

    this.closeWebSocket()
    this.setupCompleted = false

    const modelName = this.candidateModels[this.modelIndex] || GEMINI_LIVE_MODELS[0]
    const wsUrl = `${GEMINI_WS_BASE}?key=${encodeURIComponent(apiKey)}`

    try {
      const ws = new WebSocket(wsUrl)
      this.ws = ws

      ws.onopen = async () => {
        if (epoch !== this.sessionEpoch || this.ws !== ws) return
        const systemText = await buildGeminiLiveSystemInstruction()
        if (epoch !== this.sessionEpoch || this.ws !== ws || ws.readyState !== WebSocket.OPEN) return
        const setupPayload = {
          setup: {
            model: modelName,
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: {
                    voiceName: this.state.voiceName
                  }
                }
              }
            },
            systemInstruction: {
              parts: [{ text: systemText }]
            },
            tools: [
              {
                functionDeclarations: getGeminiLiveFunctionDeclarations()
              }
            ],
            inputAudioTranscription: {},
            outputAudioTranscription: {}
          }
        }
        ws.send(JSON.stringify(setupPayload))
      }

      ws.onmessage = async (event: MessageEvent) => {
        if (epoch !== this.sessionEpoch || this.ws !== ws) return
        try {
          const rawText =
            typeof event.data === 'string'
              ? event.data
              : event.data instanceof Blob
                ? await event.data.text()
                : ''
          if (!rawText) return
          const msg = JSON.parse(rawText)
          this.handleServerMessage(msg, epoch)
        } catch (err) {
          console.warn('[LuminaGeminiLive] Failed to parse server frame:', err)
        }
      }

      ws.onerror = () => {
        if (epoch !== this.sessionEpoch || this.ws !== ws) return
        // onclose will handle fallback or error reporting cleanly
      }

      ws.onclose = (event: CloseEvent) => {
        if (epoch !== this.sessionEpoch || this.ws !== ws) return
        this.ws = null

        // If the selected preview model isn't enabled for this key, automatically try the next fallback
        if (!this.setupCompleted && this.modelIndex + 1 < this.candidateModels.length) {
          this.modelIndex += 1
          this.connectWebSocket(apiKey, epoch)
          return
        }

        if (this.state.isActive) {
          const reason = event.reason || `Connection closed (${event.code})`
          window.dispatchEvent(
            new CustomEvent('show-toast', {
              detail: {
                message: `Gemini Live disconnected: ${reason}`,
                type: 'error'
              }
            })
          )
          this.stop()
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to connect to Gemini Live'
      this.emit({ error: msg, statusDetail: 'Connection failed' })
      this.stop()
    }
  }

  private closeWebSocket(): void {
    if (this.ws) {
      const ws = this.ws
      this.ws = null
      try {
        ws.onopen = null
        ws.onmessage = null
        ws.onerror = null
        ws.onclose = null
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.close()
        }
      } catch {
        // ignore
      }
    }
  }

  private attachWorkspaceSync(epoch: number): void {
    this.detachWorkspaceSync()
    this.lastSyncedNoteId = useWorkspaceStore.getState().selectedNote?.id || null

    this.workspaceUnsub = useWorkspaceStore.subscribe((state) => {
      if (!this.state.isActive || epoch !== this.sessionEpoch || !this.setupCompleted) return
      const nextId = state.selectedNote?.id || null
      if (!nextId || nextId === this.lastSyncedNoteId) return
      this.lastSyncedNoteId = nextId

      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return
      void (async () => {
        const snapshot = await buildLuminaLiveActiveNoteSnapshotAsync()
        if (!snapshot || !this.state.isActive || epoch !== this.sessionEpoch) return
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return

        try {
          this.ws.send(
            JSON.stringify({
              clientContent: {
                turns: [
                  {
                    role: 'user',
                    parts: [{ text: snapshot.text }]
                  }
                ],
                turnComplete: false
              }
            })
          )
        } catch (err) {
          console.warn('[LuminaGeminiLive] Failed to sync active note switch:', err)
        }
      })()
    })
  }

  private detachWorkspaceSync(): void {
    if (this.workspaceUnsub) {
      try {
        this.workspaceUnsub()
      } catch {
        // ignore
      }
      this.workspaceUnsub = null
    }
    this.lastSyncedNoteId = null
  }

  private async handleToolCalls(
    functionCalls: Array<{ id?: string; name?: string; args?: Record<string, any> }>,
    epoch: number
  ): Promise<void> {
    if (!this.state.isActive || epoch !== this.sessionEpoch) return

    const functionResponses: Array<{
      id?: string
      name: string
      response: Record<string, unknown>
    }> = []

    for (const call of functionCalls) {
      if (!this.state.isActive || epoch !== this.sessionEpoch) return
      const name = String(call?.name || '').trim()
      if (!name) continue
      const args = call?.args && typeof call.args === 'object' ? call.args : {}

      this.emit({
        phase: 'thinking',
        statusDetail: getLuminaLiveToolStatusLabel(name, args)
      })

      const result = await executeLuminaLiveTool(name, args)
      functionResponses.push({
        ...(call?.id ? { id: call.id } : {}),
        name,
        response: result
      })
    }

    if (
      !this.state.isActive ||
      epoch !== this.sessionEpoch ||
      !this.ws ||
      this.ws.readyState !== WebSocket.OPEN ||
      functionResponses.length === 0
    ) {
      return
    }

    try {
      this.ws.send(
        JSON.stringify({
          toolResponse: {
            functionResponses
          }
        })
      )
    } catch (err) {
      console.warn('[LuminaGeminiLive] Failed to send toolResponse:', err)
    }
  }

  private handleServerMessage(msg: any, epoch: number): void {
    if (!this.state.isActive || epoch !== this.sessionEpoch) return

    // 1. Setup acknowledged — Gemini is now live and listening!
    if (msg.setupComplete) {
      this.setupCompleted = true
      this.attachWorkspaceSync(epoch)
      this.emit({
        phase: 'listening',
        error: null,
        statusDetail: this.state.isMuted ? 'Muted' : 'Listening…'
      })
      return
    }

    // 1b. Native workspace tool calls from Gemini Live -> execute and reply with toolResponse
    if (Array.isArray(msg.toolCall?.functionCalls) && msg.toolCall.functionCalls.length > 0) {
      void this.handleToolCalls(msg.toolCall.functionCalls, epoch)
      return
    }

    const sc = msg.serverContent
    if (!sc) return

    // 2. Native server-side barge-in: user spoke over Gemini -> cut audio instantaneously!
    if (sc.interrupted) {
      this.stopOutputPlayback()
      this.finalizeAssistantMessage()
      this.emit({
        phase: 'listening',
        audioLevel: 0,
        statusDetail: this.state.isMuted ? 'Muted' : 'Listening…'
      })
      return
    }

    // 3. Live user speech transcription -> check quiet-listen mode & sync into current chat session
    if (sc.inputTranscription?.text) {
      const frag = String(sc.inputTranscription.text)
      this.appendUserTranscript(frag)
      this.pendingQuietUserText = `${this.pendingQuietUserText} ${frag}`.trim()

      // Immediately cut audio if the user asks Lumina to stay quiet mid-turn
      const earlyIntent = detectQuietListenIntent(this.pendingQuietUserText)
      if (earlyIntent === 'enter-quiet' || earlyIntent === 'enter-quiet-note') {
        this.stopOutputPlayback()
        void luminaQuietListen.handleUtterance(this.pendingQuietUserText).then((res) => {
          if (res.handledSilently) {
            this.emit({
              phase: 'listening',
              audioLevel: 0,
              statusDetail: res.statusLabel || 'Quietly listening'
            })
          }
        })
        this.pendingQuietUserText = ''
        return
      }
    }

    // 4. Live assistant speech transcription -> suppress while in quiet-listen mode
    if (sc.outputTranscription?.text && !luminaQuietListen.isQuiet) {
      this.appendAssistantTranscript(String(sc.outputTranscription.text))
    }

    // 5. Incoming 24kHz PCM audio chunks -> suppress while in quiet-listen mode
    const parts = sc.modelTurn?.parts
    if (Array.isArray(parts) && !luminaQuietListen.isQuiet) {
      for (const part of parts) {
        const inline = part?.inlineData
        if (inline?.data && String(inline.mimeType || '').toLowerCase().startsWith('audio/pcm')) {
          const sampleRate = parsePcmSampleRate(inline.mimeType)
          this.enqueueOutputPcm(inline.data, sampleRate, epoch)
        }
      }
    }

    // 6. Turn complete -> process buffered quiet-listen utterance & save chat history cleanly
    if (sc.turnComplete) {
      const spokenTurn = this.pendingQuietUserText.trim()
      this.pendingQuietUserText = ''
      if (spokenTurn && luminaQuietListen.isQuiet) {
        void luminaQuietListen.handleUtterance(spokenTurn).then((res) => {
          if (!res.handledSilently && res.resumePrompt && this.ws?.readyState === WebSocket.OPEN) {
            try {
              this.ws.send(
                JSON.stringify({
                  clientContent: {
                    turns: [{ role: 'user', parts: [{ text: res.resumePrompt }] }],
                    turnComplete: true
                  }
                })
              )
            } catch {
              // ignore send error
            }
          }
        })
      }
      this.finalizeTurnTranscripts()
    }
  }

  // ── Full-Duplex Microphone Capture (16kHz PCM16) ───────────────────────────

  private async initMicrophone(epoch: number): Promise<boolean> {
    try {
      this.micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      })

      if (!this.state.isActive || epoch !== this.sessionEpoch) {
        this.teardownMicrophone()
        return false
      }

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      this.inputCtx = new AudioCtx()
      if (this.inputCtx.state === 'suspended') {
        await this.inputCtx.resume().catch(() => {})
      }

      this.inputSource = this.inputCtx.createMediaStreamSource(this.micStream)
      // 4096 frames @ 48kHz ≈ 85ms low-latency audio chunks
      this.inputProcessor = this.inputCtx.createScriptProcessor(4096, 1, 1)

      // Route through a 0-gain node so the user never hears their own raw mic echo
      this.inputMuteGain = this.inputCtx.createGain()
      this.inputMuteGain.gain.value = 0

      this.inputProcessor.onaudioprocess = (e: AudioProcessingEvent) => {
        if (!this.state.isActive || epoch !== this.sessionEpoch || this.state.isMuted) return
        if (!this.setupCompleted || !this.ws || this.ws.readyState !== WebSocket.OPEN) return

        const floatSamples = e.inputBuffer.getChannelData(0)

        // Compute normalized RMS volume for live orb animation
        let sumSq = 0
        for (let i = 0; i < floatSamples.length; i += 4) {
          sumSq += floatSamples[i] * floatSamples[i]
        }
        const rms = Math.sqrt(sumSq / (floatSamples.length / 4))
        const level = Math.min(1, rms * 5.5)

        if (this.state.phase === 'listening') {
          this.emit({
            audioLevel: level,
            speechDetected: level > 0.1
          })
        }

        const pcm16 = downsampleToPcm16(
          floatSamples,
          this.inputCtx?.sampleRate || 48000,
          INPUT_SAMPLE_RATE
        )
        const base64 = int16ToBase64(pcm16)

        try {
          this.ws.send(
            JSON.stringify({
              realtimeInput: {
                mediaChunks: [
                  {
                    mimeType: `audio/pcm;rate=${INPUT_SAMPLE_RATE}`,
                    data: base64
                  }
                ]
              }
            })
          )
        } catch {
          // ignore transient socket send errors
        }
      }

      this.inputSource.connect(this.inputProcessor)
      this.inputProcessor.connect(this.inputMuteGain)
      this.inputMuteGain.connect(this.inputCtx.destination)
      return true
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Microphone access denied'
      this.emit({ error: msg, statusDetail: 'Mic unavailable' })
      return false
    }
  }

  private teardownMicrophone(): void {
    if (this.inputProcessor) {
      try {
        this.inputProcessor.onaudioprocess = null
        this.inputProcessor.disconnect()
      } catch {
        // ignore
      }
      this.inputProcessor = null
    }
    if (this.inputSource) {
      try {
        this.inputSource.disconnect()
      } catch {
        // ignore
      }
      this.inputSource = null
    }
    if (this.inputMuteGain) {
      try {
        this.inputMuteGain.disconnect()
      } catch {
        // ignore
      }
      this.inputMuteGain = null
    }
    if (this.inputCtx && this.inputCtx.state !== 'closed') {
      try {
        void this.inputCtx.close()
      } catch {
        // ignore
      }
      this.inputCtx = null
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop())
      this.micStream = null
    }
  }

  // ── Gapless 24kHz PCM16 Playback ───────────────────────────────────────────

  private enqueueOutputPcm(base64: string, sampleRate: number, epoch: number): void {
    if (!this.state.isActive || epoch !== this.sessionEpoch) return

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return

    if (!this.outputCtx || this.outputCtx.state === 'closed') {
      this.outputCtx = new AudioCtx({ sampleRate })
      this.nextPlayTime = 0
    }
    if (this.outputCtx.state === 'suspended') {
      void this.outputCtx.resume().catch(() => {})
    }

    const floats = base64ToFloat32Pcm(base64)
    if (floats.length === 0) return

    // Compute real RMS speech amplitude from incoming 24kHz PCM for accurate lip-sync
    let sumSq = 0
    const step = Math.max(1, Math.floor(floats.length / 256))
    let count = 0
    for (let i = 0; i < floats.length; i += step) {
      sumSq += floats[i] * floats[i]
      count += 1
    }
    const chunkLevel = Math.min(1, Math.sqrt(sumSq / Math.max(1, count)) * 4.2)

    const buffer = this.outputCtx.createBuffer(1, floats.length, sampleRate)
    buffer.copyToChannel(floats, 0)

    const source = this.outputCtx.createBufferSource()
    source.buffer = buffer
    source.connect(this.outputCtx.destination)

    const now = this.outputCtx.currentTime
    const startAt = Math.max(now + 0.015, this.nextPlayTime)
    this.nextPlayTime = startAt + buffer.duration

    this.activeSources.add(source)
    this.emit({
      phase: 'speaking',
      statusDetail: 'Speaking',
      audioLevel: chunkLevel
    })

    source.onended = () => {
      this.activeSources.delete(source)
      if (this.activeSources.size === 0 && this.state.isActive && epoch === this.sessionEpoch) {
        this.stopSpeakingPulse()
        this.emit({
          phase: 'listening',
          audioLevel: 0,
          statusDetail: this.state.isMuted ? 'Muted' : 'Listening…'
        })
      }
    }

    source.start(startAt)
  }

  private stopOutputPlayback(): void {
    this.stopSpeakingPulse()
    for (const src of this.activeSources) {
      try {
        src.onended = null
        src.stop()
        src.disconnect()
      } catch {
        // ignore
      }
    }
    this.activeSources.clear()
    this.nextPlayTime = 0
  }

  private startSpeakingPulse(epoch: number): void {
    this.stopSpeakingPulse()
    let tick = 0
    this.speakingPulseTimer = setInterval(() => {
      if (!this.state.isActive || epoch !== this.sessionEpoch || this.state.phase !== 'speaking') {
        this.stopSpeakingPulse()
        return
      }
      tick += 1
      const level = 0.35 + Math.abs(Math.sin(tick * 0.7)) * 0.48
      this.emit({ audioLevel: level })
    }, 80)
  }

  private stopSpeakingPulse(): void {
    if (this.speakingPulseTimer) {
      clearInterval(this.speakingPulseTimer)
      this.speakingPulseTimer = null
    }
  }

  // ── Isolated In-Modal Live Transcript (never mutates Lumina chat) ──────────

  private appendUserTranscript(delta: string): void {
    if (!delta) return
    this.activeUserText = `${this.activeUserText}${delta}`
    const trimmed = this.activeUserText.trim()
    if (!trimmed) return

    const next = [...this.state.transcript]
    if (!this.activeUserMsgId) {
      this.activeUserMsgId = crypto.randomUUID()
      next.push({ id: this.activeUserMsgId, role: 'user', text: trimmed })
    } else {
      const idx = next.findIndex((m) => m.id === this.activeUserMsgId)
      if (idx !== -1) next[idx] = { ...next[idx], text: trimmed }
    }

    this.emit({ transcript: next.slice(-24) })
  }

  private appendAssistantTranscript(delta: string): void {
    if (!delta) return
    this.activeAssistantText = `${this.activeAssistantText}${delta}`
    const trimmed = this.activeAssistantText.trim()
    if (!trimmed) return

    const next = [...this.state.transcript]
    if (!this.activeAssistantMsgId) {
      this.activeAssistantMsgId = crypto.randomUUID()
      next.push({ id: this.activeAssistantMsgId, role: 'assistant', text: trimmed })
    } else {
      const idx = next.findIndex((m) => m.id === this.activeAssistantMsgId)
      if (idx !== -1) next[idx] = { ...next[idx], text: trimmed }
    }

    this.emit({ transcript: next.slice(-24) })
  }

  private finalizeAssistantMessage(): void {
    this.activeAssistantMsgId = null
    this.activeAssistantText = ''
  }

  private finalizeTurnTranscripts(): void {
    this.finalizeAssistantMessage()
    this.activeUserMsgId = null
    this.activeUserText = ''
  }

  private resetTurnTranscripts(): void {
    this.activeUserMsgId = null
    this.activeUserText = ''
    this.activeAssistantMsgId = null
    this.activeAssistantText = ''
  }
}

export const luminaGeminiLive = new LuminaGeminiLiveEngine()
