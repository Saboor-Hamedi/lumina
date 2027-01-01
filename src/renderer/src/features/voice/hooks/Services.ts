/**
 * Services.ts - DeepSeek Voice Orchestrator
 *
 * Coordinates clean full-utterance recording, DeepSeek ASR transcription,
 * context-aware voice refinement (typos, grammar, profanity filtering),
 * and focus tracking.
 */

import { AudioRecorder } from './Record'
import {
  transcribeWithDeepSeek,
  sanitizeProfanity,
  VOICE_REFINER_SYSTEM_PROMPT
} from './deepseekVoice'
import { getHexVoiceStatus, tryTranscribeWithHexIfEnabled } from './hexVoice'
import { AIProviderFactory, resolveProviderConfig } from '../../AI/providers'
import { useSettingsStore } from '../../../core/store/SettingStore'
import { hasLuminaProAuth } from '../../../core/luminaProClient'
import { useWorkspaceStore } from '../../../core/store/workspaceStore'
import type { VoiceState, VoiceListener } from '../types'

declare global {
  interface Window {
    __luminaLastVoiceTarget?: string
  }
}

export class VoiceService {
  private recorder: AudioRecorder
  private listeners: Set<VoiceListener> = new Set()
  private timerInterval: ReturnType<typeof setInterval> | null = null

  public state: VoiceState = {
    isRecording: false,
    isTranscribing: false,
    recordingDuration: 0,
    audioLevel: 0,
    activeInstanceId: null,
    interimText: '',
    error: null
  }

  private isStarting: boolean = false
  private lastToggleTime: number = 0
  private recordingStartTime: number = 0
  private abortController: AbortController | null = null

  constructor() {
    this.recorder = new AudioRecorder()

    if (typeof window !== 'undefined') {
      window.addEventListener('toggle-voice-dictation', (e: Event) => {
        const customEvent = e as CustomEvent<{ target?: string }>
        this.toggleDictation(customEvent?.detail?.target)
      })

      // Track cursor focus so Shift+Alt+V automatically knows where to type
      document.addEventListener('focusin', (e: FocusEvent) => {
        const target = e.target as HTMLElement | null
        if (target?.closest?.('.composer-container, .composer-textarea, .lumina-chat') || target?.classList?.contains('composer-textarea')) {
          window.__luminaLastVoiceTarget = 'composer-voice'
        } else if (target?.closest?.('.cm-editor, .cm-content, .editor-container')) {
          window.__luminaLastVoiceTarget = 'editor-voice'
        }
      }, true)
    }
  }

  /**
   * Toggles dictation on/off with debouncing to prevent audio hardware collision.
   */
  toggleDictation(targetHint: string | null = null): void {
    const now = Date.now()
    if (now - this.lastToggleTime < 400) {
      return
    }
    this.lastToggleTime = now

    if (this.isStarting) {
      return
    }

    if (this.state.isRecording) {
      if (now - this.recordingStartTime < 450) {
        return
      }

      void this.stopRecordingAndTranscribe()
      return
    }

    if (this.state.isTranscribing) return

    let target = targetHint
    if (!target) {
      const findVisible = (selector: string): HTMLElement | null => {
        if (typeof document === 'undefined') return null
        const nodes = document.querySelectorAll<HTMLElement>(selector)
        for (const el of nodes) {
          const rect = el.getBoundingClientRect()
          if (rect.width > 0 && rect.height > 0) return el
        }
        return null
      }

      const activeEl = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null
      const visibleComposer = findVisible('.composer-card, .composer-textarea')
      const visibleEditor = findVisible('.cm-editor')

      if (
        activeEl?.closest?.('.composer-container, .composer-textarea, .lumina-chat') ||
        activeEl?.classList?.contains?.('composer-textarea')
      ) {
        target = 'composer-voice'
      } else if (activeEl?.closest?.('.cm-editor, .cm-content, .editor-container') && visibleEditor) {
        target = 'editor-voice'
      } else if (visibleComposer && !visibleEditor) {
        target = 'composer-voice'
      } else if (typeof window !== 'undefined' && window.__luminaLastVoiceTarget === 'composer-voice' && visibleComposer) {
        target = 'composer-voice'
      } else if (typeof window !== 'undefined' && window.__luminaLastVoiceTarget === 'editor-voice' && visibleEditor) {
        target = 'editor-voice'
      } else if (visibleComposer) {
        target = 'composer-voice'
      } else {
        target = 'editor-voice'
      }
    }

    if (target === 'composer-voice' && typeof document !== 'undefined') {
      const textareas = document.querySelectorAll<HTMLTextAreaElement>('.composer-textarea')
      for (const ta of textareas) {
        const rect = ta.getBoundingClientRect()
        if (rect.width > 0 && rect.height > 0) {
          ta.focus()
          break
        }
      }
    }

    this.setActiveInstance(target)
    this.startRecording().catch(() => {})
  }

  subscribe(listener: VoiceListener): () => void {
    this.listeners.add(listener)
    listener(this.state)
    return () => {
      this.listeners.delete(listener)
    }
  }

  updateState(partial: Partial<VoiceState>): void {
    this.state = { ...this.state, ...partial }
    this.listeners.forEach((listener) => listener(this.state))
  }

  setActiveInstance(id: string | null): void {
    this.updateState({ activeInstanceId: id })
  }

  private getStoredDeepSeekKey(): string | null {
    try {
      const fromStore = useSettingsStore.getState().settings?.deepSeekKey
      if (fromStore) return fromStore
    } catch {
      // ignore
    }
    return null
  }

  private getVoiceContextHints(): string[] {
    try {
      const ws = useWorkspaceStore.getState()
      const hints: string[] = []
      if (ws.selectedNote?.title) {
        hints.push(String(ws.selectedNote.title))
      }
      const notes = Array.isArray(ws.notes) ? ws.notes : []
      for (const note of notes.slice(0, 12)) {
        if (note?.title) hints.push(String(note.title))
      }
      return hints
    } catch {
      return []
    }
  }

  async startRecording(): Promise<void> {
    if (this.state.isRecording || this.state.isTranscribing || this.isStarting) return

    const settings = useSettingsStore.getState().settings || {}
    const deepSeekKey = this.getStoredDeepSeekKey()?.trim() || ''
    const openaiKey = (settings.openaiKey || '').trim()
    const geminiKey = (settings.geminiKey || '').trim()
    const hexEnabled = Boolean(settings.useHexVoice)
    const hexReady = hexEnabled ? (await getHexVoiceStatus().catch(() => null))?.installed ?? false : false

    if (!hexReady && !hasLuminaProAuth() && !deepSeekKey && !openaiKey && !geminiKey) {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('show-toast', {
            detail: { message: 'Enable local voice or sign in to Brinsharp AI', type: 'error' }
          })
        )
      }
      this.updateState({
        error: 'Voice dictation is not configured'
      })
      return
    }

    this.isStarting = true
    try {
      // Start actual microphone capture BEFORE showing the live recording state,
      // so the moment VoiceCapsule appears, Lumina is already capturing speech.
      await this.recorder.start((level) => {
        this.updateState({ audioLevel: level })
      })

      this.recordingStartTime = Date.now()
      this.updateState({
        isRecording: true,
        recordingDuration: 0,
        audioLevel: 0,
        interimText: '',
        error: null
      })

      if (this.timerInterval) clearInterval(this.timerInterval)
      this.timerInterval = setInterval(() => {
        const nextDuration = this.state.recordingDuration + 1
        this.updateState({ recordingDuration: nextDuration })
        // Auto-finish safely under DeepSeek ASR's 120s limit
        if (nextDuration >= 115 && this.state.isRecording) {
          void this.stopRecordingAndTranscribe()
        }
      }, 1000)
    } catch (err: unknown) {
      if (this.timerInterval) {
        clearInterval(this.timerInterval)
        this.timerInterval = null
      }
      const message = err instanceof Error ? err.message : 'Could not access microphone'
      this.updateState({
        isRecording: false,
        recordingDuration: 0,
        audioLevel: 0,
        interimText: '',
        error: message
      })
      throw err
    } finally {
      this.isStarting = false
    }
  }

  async stopRecordingAndTranscribe(): Promise<string | null> {
    if (!this.state.isRecording && !this.isStarting) return null

    if (this.timerInterval) {
      clearInterval(this.timerInterval)
      this.timerInterval = null
    }

    this.abortController?.abort()
    this.abortController = new AbortController()
    const signal = this.abortController.signal

    this.updateState({
      isRecording: false,
      isTranscribing: true,
      audioLevel: 0
    })

    try {
      const audioData = await this.recorder.stop()
      if (signal.aborted) {
        this.updateState({ isTranscribing: false })
        return null
      }
      if (!audioData || audioData.size === 0) {
        this.updateState({ isTranscribing: false })
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('show-toast', {
              detail: { message: 'No microphone audio captured. Check your mic input.', type: 'warning' }
            })
          )
        }
        return null
      }

      const durationMs = Date.now() - (this.recordingStartTime || 0)
      if (durationMs < 350 || audioData.size < 1800) {
        this.updateState({ isTranscribing: false, interimText: '', error: null })
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('show-toast', {
              detail: { message: 'No speech detected', type: 'info', duration: 1800 }
            })
          )
        }
        return null
      }

      // Prefer optional local Hex STT when enabled and installed (free, offline, zero subscription)
      const hexResult = await tryTranscribeWithHexIfEnabled(audioData)

      const settings = useSettingsStore.getState().settings || {}
      const activeProvider = settings.activeProvider || 'deepseek'
      const deepSeekKey = this.getStoredDeepSeekKey()?.trim() || ''
      const canUseDeepSeekPro = hasLuminaProAuth()
      const openaiKey = (settings.openaiKey || '').trim()
      const geminiKey = (settings.geminiKey || '').trim()

      if (!hexResult.handled && !deepSeekKey && !canUseDeepSeekPro && !openaiKey && !geminiKey) {
        this.updateState({
          isTranscribing: false,
          error: 'Enable local voice in Settings > Voice, or sign in to Brinsharp AI.'
        })
        return null
      }

      const transcribeOpenAI = async (): Promise<string> => {
        const form = new FormData()
        form.append('file', audioData, 'dictation.webm')
        form.append('model', 'whisper-1')
        const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
          method: 'POST',
          headers: { Authorization: `Bearer ${openaiKey}` },
          body: form,
          signal
        })
        if (!res.ok) throw new Error(`Brinsharp AI voice error (HTTP ${res.status})`)
        const data = (await res.json()) as { text?: string }
        return (data.text || '').trim()
      }

      const transcribeGemini = async (): Promise<string> => {
        const buf = new Uint8Array(await audioData.arrayBuffer())
        let bin = ''
        for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i])
        const b64 = btoa(bin)
        // Strip `;codecs=opus` because Gemini REST rejects parameterized MIME types with HTTP 400
        const cleanMime = (audioData.type || 'audio/webm').split(';')[0].trim() || 'audio/webm'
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
        for (const model of modelCandidates) {
          const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(geminiKey)}`
          const res = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    {
                      text: 'Transcribe this audio verbatim with clean punctuation. Return only the spoken words, no commentary.'
                    },
                    { inline_data: { mime_type: cleanMime, data: b64 } }
                  ]
                }
              ]
            }),
            signal
          })
          if (res.ok) {
            const data = (await res.json()) as {
              candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
            }
            const text = (data.candidates?.[0]?.content?.parts?.[0]?.text || '').trim()
            if (text) return text
          } else {
            const errBody = await res.text().catch(() => '')
            gemErr = `Brinsharp AI voice error (HTTP ${res.status})${errBody ? `: ${errBody.slice(0, 140)}` : ''}`
            if (res.status === 401 || res.status === 403) break
          }
        }
        throw new Error(gemErr)
      }

      let rawText = ''
      let usedProvider: 'hex' | 'gemini' | 'openai' | 'deepseek' = 'deepseek'

      if (hexResult.handled) {
        rawText = hexResult.text
        usedProvider = 'hex'
      } else {
        const tryOrder: Array<'gemini' | 'openai' | 'deepseek'> = []
        // Prefer OpenAI Whisper whenever an OpenAI key is available (even for non-Pro users)
        if (openaiKey) tryOrder.push('openai')
        if (activeProvider === 'gemini' && geminiKey) tryOrder.push('gemini')
        if (activeProvider === 'deepseek' && (deepSeekKey || canUseDeepSeekPro)) tryOrder.push('deepseek')
        if (geminiKey && !tryOrder.includes('gemini')) tryOrder.push('gemini')
        if ((deepSeekKey || canUseDeepSeekPro) && !tryOrder.includes('deepseek')) {
          tryOrder.push('deepseek')
        }

        let firstErr: unknown = null
        for (const p of tryOrder) {
          try {
            if (p === 'openai') rawText = await transcribeOpenAI()
            else if (p === 'gemini') rawText = await transcribeGemini()
            else rawText = await transcribeWithDeepSeek(audioData, deepSeekKey, signal)
            usedProvider = p
            firstErr = null
            break
          } catch (err) {
            if (signal.aborted || (err instanceof Error && err.name === 'AbortError')) throw err
            console.warn(`[VoiceService] ${p} transcription failed:`, err)
            if (!firstErr) firstErr = err
          }
        }
        if (firstErr) throw firstErr
      }

      if (signal.aborted) {
        this.updateState({ isTranscribing: false })
        return null
      }

      let cleanedText = sanitizeProfanity(rawText)
      if (cleanedText) {
        const contextHints = this.getVoiceContextHints()
        // Always refine via the active AI provider (works identically for Hex, OpenAI,
        // Google AI Studio, Lumina Pro, Anthropic, and Ollama — never bypasses active provider
        // or fails silently on a stale personal key).
        const resolved = resolveProviderConfig(settings)
        const canRefine =
          resolved.providerType === 'ollama' ||
          Boolean(resolved.apiKey?.trim()) ||
          (resolved.providerType === 'deepseek' && canUseDeepSeekPro)
        if (canRefine) {
          try {
            const provider = AIProviderFactory.createProvider(resolved.providerType, {
              apiKey: resolved.apiKey || undefined,
              baseUrl: resolved.baseUrl
            })
            const hintsBlock =
              contextHints.length > 0 ? `Context hints: ${contextHints.slice(0, 12).join(', ')}\n\n` : ''
            let out = ''
            const refineAbort = new AbortController()
            const onAbort = () => refineAbort.abort()
            signal.addEventListener('abort', onAbort, { once: true })
            const timer = setTimeout(() => refineAbort.abort(), 8000)
            try {
              for await (const delta of provider.chatStream(
                [
                  { role: 'system', content: VOICE_REFINER_SYSTEM_PROMPT },
                  { role: 'user', content: `${hintsBlock}Transcript:\n${cleanedText}` }
                ],
                {
                  model: resolved.activeModel || undefined,
                  temperature: 0.1,
                  max_tokens: 512,
                  signal: refineAbort.signal
                }
              )) {
                if (delta) out += delta
              }
            } finally {
              clearTimeout(timer)
              signal.removeEventListener('abort', onAbort)
            }
            const stripped = sanitizeProfanity(out.replace(/^["']|["']$/g, '').trim())
            if (stripped && stripped.length <= cleanedText.length * 2.5 + 80) {
              cleanedText = stripped
            } else if (!stripped) {
              console.warn('[VoiceService] Transcript refinement returned empty output.')
            }
          } catch (refineErr) {
            console.warn('[VoiceService] Transcript refinement failed:', refineErr)
          }
        }
      }

      if (signal.aborted) {
        this.updateState({ isTranscribing: false })
        return null
      }

      this.updateState({ isTranscribing: false, interimText: '', error: null })
      if (cleanedText && typeof window !== 'undefined') {
        let instanceId = this.state.activeInstanceId || 'editor-voice'
        if (instanceId === 'editor-voice' && typeof document !== 'undefined') {
          const hasVisibleEditor = Array.from(document.querySelectorAll<HTMLElement>('.cm-editor')).some((el) => {
            const r = el.getBoundingClientRect()
            return r.width > 0 && r.height > 0
          })
          const hasVisibleComposer = Array.from(
            document.querySelectorAll<HTMLElement>('.composer-card, .composer-textarea')
          ).some((el) => {
            const r = el.getBoundingClientRect()
            return r.width > 0 && r.height > 0
          })
          if (!hasVisibleEditor && hasVisibleComposer) {
            instanceId = 'composer-voice'
          }
        }
        window.dispatchEvent(
          new CustomEvent('voice-insert-text', {
            detail: { text: cleanedText, instanceId, isSegment: false }
          })
        )
      }
      return cleanedText || null
    } catch (err: unknown) {
      if (signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
        this.updateState({ isTranscribing: false, interimText: '', error: null })
        return null
      }
      const rawMessage = err instanceof Error ? err.message : 'Transcription failed'
      const isNoSpeech =
        rawMessage === 'NO_SPEECH_DETECTED' ||
        /unable to decode audio data|encodingerror/i.test(rawMessage)

      if (isNoSpeech) {
        this.updateState({ isTranscribing: false, interimText: '', error: null })
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('show-toast', {
              detail: { message: 'No speech detected', type: 'info', duration: 1800 }
            })
          )
        }
        return null
      }

      console.error('[VoiceService] Transcription error:', err)
      this.updateState({
        isTranscribing: false,
        error: rawMessage
      })
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('show-toast', {
            detail: { message: rawMessage, type: 'error' }
          })
        )
      }
      return null
    } finally {
      if (this.abortController?.signal === signal) {
        this.abortController = null
      }
    }
  }

  cancelRecording(): void {
    this.isStarting = false
    if (this.abortController) {
      this.abortController.abort()
      this.abortController = null
    }
    if (this.timerInterval) {
      clearInterval(this.timerInterval)
      this.timerInterval = null
    }
    this.recorder.cancel()
    const currentInstanceId = this.state.activeInstanceId
    this.updateState({
      isRecording: false,
      isTranscribing: false,
      recordingDuration: 0,
      audioLevel: 0,
      interimText: '',
      error: null
    })
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('voice-live-cancel', {
          detail: { instanceId: currentInstanceId }
        })
      )
    }
  }

  clearError(): void {
    this.updateState({ error: null })
  }
}

const globalVoiceHost = globalThis as unknown as { __luminaVoiceService?: VoiceService }
if (globalVoiceHost.__luminaVoiceService) {
  Object.setPrototypeOf(globalVoiceHost.__luminaVoiceService, VoiceService.prototype)
}
export const voiceService =
  globalVoiceHost.__luminaVoiceService ?? (globalVoiceHost.__luminaVoiceService = new VoiceService())