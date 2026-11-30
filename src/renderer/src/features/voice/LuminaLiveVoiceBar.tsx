/**
 * LuminaLiveVoiceBar.tsx - App-Wide Right-Floating Borderless Live Voice Stage
 *
 * Mounted once at app root (`App.tsx`) so Live Voice works anywhere via
 * `Shift+Alt+L`, Command Palette, or the Live Voice button in Editor / Composer.
 * Confines itself cleanly to the top-right corner of the active Editor pane
 * (or Chat pane when in chat) with zero layout polling and zero blur overhead.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AudioLines,
  Mic,
  MicOff,
  PhoneOff,
  Hand,
  MessageSquareText,
  Volume2,
  Trash2,
  Copy,
  Check
} from 'lucide-react'
import ToolTip from '../../components/atoms/ToolTip'
import { useSettingsStore } from '../../core/store/SettingStore'
import { useWorkspaceStore } from '../../core/store/workspaceStore'
import {
  luminaLiveVoice,
  type LuminaLiveVoiceId,
  type LuminaLiveVoiceState
} from './LuminaLiveVoiceEngine'
import {
  luminaGeminiLive,
  type LuminaGeminiVoiceName,
  type LuminaGeminiLiveState
} from './LuminaGeminiLiveEngine'
import { LuminaLiveAvatar } from './LuminaLiveAvatar'
import './LuminaLiveVoice.css'

const TRANSCRIPT_PREF_KEY = 'lumina_live_show_transcript'
const GEMINI_VOICES: LuminaGeminiVoiceName[] = ['Puck', 'Kore', 'Aoede', 'Charon', 'Fenrir']
const DEEPSEEK_VOICES: LuminaLiveVoiceId[] = ['stella', 'tide']

interface AnchorPos {
  top: number
  right: number
  maxWidth: number
}

function findAnchorElement(): HTMLElement | null {
  if (typeof document === 'undefined') return null
  const selectors = ['.markdown-editor', '.lumina-chat']
  for (const selector of selectors) {
    const nodes = document.querySelectorAll<HTMLElement>(selector)
    for (const el of nodes) {
      const rect = el.getBoundingClientRect()
      if (rect.width >= 240 && rect.height >= 160) {
        return el
      }
    }
  }
  return null
}

function computeEditorAnchor(targetEl?: HTMLElement | null): AnchorPos {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { top: 56, right: 20, maxWidth: 276 }
  }
  const el = targetEl ?? findAnchorElement()
  if (el) {
    const rect = el.getBoundingClientRect()
    if (rect.width >= 240 && rect.height >= 160) {
      const vw = window.innerWidth
      const right = Math.max(14, Math.round(vw - rect.right + 18))
      const top = Math.max(46, Math.round(rect.top + 16))
      const maxWidth = Math.max(210, Math.min(276, Math.round(rect.width - 36)))
      return { top, right, maxWidth }
    }
  }
  return { top: 56, right: 20, maxWidth: 276 }
}

function loadTranscriptPref(): boolean {
  try {
    return localStorage.getItem(TRANSCRIPT_PREF_KEY) === 'true'
  } catch {
    return false
  }
}

function formatElapsed(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60)
  const secs = totalSeconds % 60
  return `${mins < 10 ? '0' : ''}${mins}:${secs < 10 ? '0' : ''}${secs}`
}

export function useLuminaLiveVoice(): LuminaLiveVoiceState {
  const [state, setState] = useState<LuminaLiveVoiceState>(() => luminaLiveVoice.state)

  useEffect(() => {
    return luminaLiveVoice.subscribe(setState)
  }, [])

  return state
}

export function useLuminaGeminiLive(): LuminaGeminiLiveState {
  const [state, setState] = useState<LuminaGeminiLiveState>(() => luminaGeminiLive.state)

  useEffect(() => {
    return luminaGeminiLive.subscribe(setState)
  }, [])

  return state
}

function resolvePreferredEngine(): 'universal' | 'gemini' {
  return useSettingsStore.getState().settings?.activeProvider === 'gemini' ? 'gemini' : 'universal'
}

/**
 * Toggles Live Voice globally from anywhere in Lumina.
 */
export function toggleLuminaLiveVoice(): void {
  if (luminaLiveVoice.state.isActive) {
    luminaLiveVoice.stop()
    return
  }
  if (luminaGeminiLive.state.isActive) {
    luminaGeminiLive.stop()
    return
  }
  if (resolvePreferredEngine() === 'gemini') {
    void luminaGeminiLive.start()
  } else {
    void luminaLiveVoice.start()
  }
}

export interface LuminaLiveVoiceButtonProps {
  tooltipPosition?: 'top' | 'bottom'
}

/**
 * Compact live-voice trigger button placed alongside the mic button in Composer & Editor.
 */
export const LuminaLiveVoiceButton: React.FC<LuminaLiveVoiceButtonProps> = ({
  tooltipPosition = 'top'
}) => {
  const universalState = useLuminaLiveVoice()
  const geminiState = useLuminaGeminiLive()
  const isActive = universalState.isActive || geminiState.isActive

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault()
    e.stopPropagation()
    toggleLuminaLiveVoice()
  }

  const tooltip = isActive ? 'End Live Voice (Shift+Alt+L)' : 'Live Voice (Shift+Alt+L)'

  return (
    <div style={{ display: 'inline-flex', alignItems: 'center' }}>
      <ToolTip text={tooltip} position={tooltipPosition}>
        <button
          type="button"
          className={`voice-trigger-btn lumina-live-trigger-btn ${isActive ? 'is-live' : ''}`}
          onClick={handleClick}
          aria-label={tooltip}
          aria-pressed={isActive}
        >
          <AudioLines size={13} />
        </button>
      </ToolTip>
    </div>
  )
}

/**
 * Right-floating, borderless, compact Live Voice stage confined inside the Editor.
 */
export const LuminaLiveVoiceBar: React.FC = () => {
  const universalState = useLuminaLiveVoice()
  const geminiState = useLuminaGeminiLive()
  const hasDeepSeekKey = useSettingsStore((s) => Boolean(s.settings?.deepSeekKey?.trim()))
  const activeTabId = useWorkspaceStore((s) => s.activeTabId)
  const splitDirection = useWorkspaceStore((s) => s.splitDirection)

  const [showTranscript, setShowTranscript] = useState<boolean>(loadTranscriptPref)
  const [elapsedSec, setElapsedSec] = useState<number>(0)
  const [copiedTranscript, setCopiedTranscript] = useState<boolean>(false)
  const [anchor, setAnchor] = useState<AnchorPos>(() => computeEditorAnchor())
  const transcriptEndRef = useRef<HTMLDivElement | null>(null)

  // Global shortcut & Command Palette listener (works anywhere in Lumina)
  useEffect(() => {
    const onToggleLive = () => toggleLuminaLiveVoice()
    window.addEventListener('toggle-live-voice', onToggleLive)
    return () => window.removeEventListener('toggle-live-voice', onToggleLive)
  }, [])

  const activeEngine: 'gemini' | 'universal' | null = geminiState.isActive
    ? 'gemini'
    : universalState.isActive
      ? 'universal'
      : null

  const activeState = activeEngine === 'gemini' ? geminiState : universalState
  const { isActive, phase, isMuted, audioLevel, speechDetected, statusDetail, error, transcript } =
    activeState

  // Confine inside the visible Editor pane — automatically shifts when right/left sidebar or splits resize
  useEffect(() => {
    if (!isActive) return
    let rafId = 0
    const targetEl = findAnchorElement()
    const update = () => {
      if (rafId) cancelAnimationFrame(rafId)
      rafId = requestAnimationFrame(() => {
        rafId = 0
        setAnchor(computeEditorAnchor(targetEl && targetEl.isConnected ? targetEl : null))
      })
    }
    update()

    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined' && targetEl) {
      ro = new ResizeObserver(update)
      ro.observe(targetEl)
    }
    window.addEventListener('resize', update, { passive: true })
    return () => {
      if (rafId) cancelAnimationFrame(rafId)
      ro?.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [isActive, activeTabId, splitDirection])

  const ctrl = useMemo(() => {
    if (activeEngine === 'gemini') {
      return {
        isGemini: true,
        stop: () => luminaGeminiLive.stop(),
        toggleMute: () => luminaGeminiLive.toggleMute(),
        interrupt: () => luminaGeminiLive.interrupt(),
        sendNow: () => {},
        clearTranscript: () => luminaGeminiLive.clearTranscript()
      }
    }
    return {
      isGemini: false,
      stop: () => luminaLiveVoice.stop(),
      toggleMute: () => luminaLiveVoice.toggleMute(),
      interrupt: () => luminaLiveVoice.interrupt(),
      sendNow: () => luminaLiveVoice.sendNow(),
      clearTranscript: () => luminaLiveVoice.clearTranscript()
    }
  }, [activeEngine])

  useEffect(() => {
    if (!isActive) {
      setElapsedSec(0)
      return
    }
    const id = window.setInterval(() => setElapsedSec((s) => s + 1), 1000)
    return () => window.clearInterval(id)
  }, [isActive])

  useEffect(() => {
    if (showTranscript && transcriptEndRef.current) {
      transcriptEndRef.current.scrollIntoView({ behavior: 'auto', block: 'end' })
    }
  }, [showTranscript, transcript])

  useEffect(() => {
    if (!isActive || !activeEngine) return

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const inEditable = Boolean(
        target &&
          (target.tagName === 'TEXTAREA' ||
            target.tagName === 'INPUT' ||
            target.isContentEditable)
      )
      if (inEditable) return

      if (e.code === 'Space' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault()
        if (phase === 'speaking' || (!ctrl.isGemini && phase === 'thinking')) {
          ctrl.interrupt()
        } else if (!ctrl.isGemini && phase === 'listening' && speechDetected) {
          ctrl.sendNow()
        }
      } else if (e.key === 'Escape') {
        e.preventDefault()
        ctrl.stop()
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isActive, activeEngine, phase, speechDetected, ctrl])

  if (!isActive || !activeEngine || typeof document === 'undefined') return null

  const canInterrupt = phase === 'speaking' || (!ctrl.isGemini && phase === 'thinking')
  const canSendNow = !ctrl.isGemini && phase === 'listening' && speechDetected
  const canSwitchUniversalVoice = !ctrl.isGemini && hasDeepSeekKey
  const showVoiceSwitch = ctrl.isGemini || canSwitchUniversalVoice

  const toggleTranscript = (e: React.MouseEvent) => {
    e.stopPropagation()
    setShowTranscript((prev) => {
      const next = !prev
      try {
        localStorage.setItem(TRANSCRIPT_PREF_KEY, String(next))
      } catch {
        // ignore
      }
      return next
    })
  }

  const handleOrbClick = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (canInterrupt) ctrl.interrupt()
    else if (canSendNow) ctrl.sendNow()
    else if (isMuted) ctrl.toggleMute()
  }

  const handleVoiceSwitch = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (ctrl.isGemini) {
      const idx = GEMINI_VOICES.indexOf(geminiState.voiceName)
      luminaGeminiLive.setVoiceName(GEMINI_VOICES[(idx + 1) % GEMINI_VOICES.length])
    } else if (canSwitchUniversalVoice) {
      const idx = DEEPSEEK_VOICES.indexOf(universalState.voiceId)
      luminaLiveVoice.setVoiceId(DEEPSEEK_VOICES[(idx + 1) % DEEPSEEK_VOICES.length])
    }
  }

  const handleCopyTranscript = async (e: React.MouseEvent) => {
    e.stopPropagation()
    if (transcript.length === 0) return
    const text = transcript
      .map((item) => `${item.role === 'user' ? 'You' : 'Lumina'}: ${item.text}`)
      .join('\n\n')
    try {
      await navigator.clipboard.writeText(text)
      setCopiedTranscript(true)
      window.setTimeout(() => setCopiedTranscript(false), 1500)
    } catch {
      // ignore
    }
  }

  const voiceLabel = ctrl.isGemini
    ? geminiState.voiceName
    : universalState.voiceId === 'fast'
      ? 'Natural'
      : universalState.voiceId === 'stella'
        ? 'Stella'
        : 'Tide'

  const phaseTitle = isMuted
    ? 'Muted'
    : statusDetail || (phase === 'speaking' ? 'Speaking' : phase === 'thinking' ? 'Thinking' : 'Listening')

  const stage = (
    <div
      className={`lumina-live-stage-root phase-${phase} ${isMuted ? 'is-muted' : ''}`}
      style={{ top: `${anchor.top}px`, right: `${anchor.right}px` }}
      role="dialog"
      aria-label="Lumina Live"
    >
      {/* Compact weightless floating orb */}
      <button
        type="button"
        className="lumina-live-orb-trigger"
        onClick={handleOrbClick}
        aria-label={canInterrupt ? 'Interrupt speaking' : phaseTitle}
        title={canInterrupt ? 'Click or press Space to interrupt' : phaseTitle}
      >
        <LuminaLiveAvatar
          phase={phase}
          audioLevel={audioLevel}
          isMuted={isMuted}
          speechDetected={speechDetected}
        />
      </button>

      {/* Ultra-minimal whisper status line (no heavy badge) */}
      <div className={`lumina-live-status-line ${error ? 'is-error' : ''}`}>
        <span className={`lumina-live-status-dot phase-${phase} ${isMuted ? 'is-muted' : ''}`} />
        <span className="lumina-live-status-label">{error || phaseTitle}</span>
        {!error && <span className="lumina-live-status-time">{formatElapsed(elapsedSec)}</span>}
      </div>

      {/* Compact all-icon borderless floating pill dock */}
      <div className="lumina-live-floating-dock" onClick={(e) => e.stopPropagation()}>
        {showVoiceSwitch && (
          <ToolTip text={`Voice: ${voiceLabel} (click to switch)`} position="bottom">
            <button
              type="button"
              className="lumina-live-round-btn"
              onClick={handleVoiceSwitch}
              aria-label={`Switch voice (${voiceLabel})`}
            >
              <Volume2 size={13} />
            </button>
          </ToolTip>
        )}

        <ToolTip text={isMuted ? 'Unmute' : 'Mute'} position="bottom">
          <button
            type="button"
            className={`lumina-live-round-btn ${isMuted ? 'is-muted' : ''}`}
            onClick={(e) => {
              e.stopPropagation()
              ctrl.toggleMute()
            }}
            aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
          >
            {isMuted ? <MicOff size={13} /> : <Mic size={13} />}
          </button>
        </ToolTip>

        <ToolTip text={showTranscript ? 'Hide captions' : 'Show captions'} position="bottom">
          <button
            type="button"
            className={`lumina-live-round-btn ${showTranscript ? 'is-active' : ''}`}
            onClick={toggleTranscript}
            aria-label={showTranscript ? 'Hide captions' : 'Show captions'}
            aria-pressed={showTranscript}
          >
            <MessageSquareText size={13} />
          </button>
        </ToolTip>

        {canInterrupt && (
          <ToolTip text="Interrupt (Space)" position="bottom">
            <button
              type="button"
              className="lumina-live-round-btn"
              onClick={(e) => {
                e.stopPropagation()
                ctrl.interrupt()
              }}
              aria-label="Interrupt"
            >
              <Hand size={13} />
            </button>
          </ToolTip>
        )}

        <ToolTip text="End (Esc)" position="bottom">
          <button
            type="button"
            className="lumina-live-round-btn is-end"
            onClick={(e) => {
              e.stopPropagation()
              ctrl.stop()
            }}
            aria-label="End Live Voice"
          >
            <PhoneOff size={13} />
          </button>
        </ToolTip>
      </div>

      {/* Clean, feather-light borderless floating captions */}
      {showTranscript && (
        <div
          className="lumina-live-transcript-card"
          style={{ width: `${anchor.maxWidth}px` }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="lumina-live-transcript-scroll">
            {transcript.length === 0 ? (
              <div className="lumina-live-transcript-empty">Listening for speech…</div>
            ) : (
              transcript.map((item) => (
                <div key={item.id} className={`lumina-live-caption is-${item.role}`}>
                  {item.text}
                </div>
              ))
            )}
            <div ref={transcriptEndRef} />
          </div>

          {transcript.length > 0 && (
            <div className="lumina-live-transcript-footer">
              <ToolTip text={copiedTranscript ? 'Copied' : 'Copy'} position="top">
                <button
                  type="button"
                  className="lumina-live-mini-btn"
                  onClick={handleCopyTranscript}
                  aria-label="Copy transcript"
                >
                  {copiedTranscript ? <Check size={11} /> : <Copy size={11} />}
                </button>
              </ToolTip>
              <ToolTip text="Clear" position="top">
                <button
                  type="button"
                  className="lumina-live-mini-btn is-danger"
                  onClick={(e) => {
                    e.stopPropagation()
                    ctrl.clearTranscript()
                  }}
                  aria-label="Clear transcript"
                >
                  <Trash2 size={11} />
                </button>
              </ToolTip>
            </div>
          )}
        </div>
      )}
    </div>
  )

  return createPortal(stage, document.body)
}
