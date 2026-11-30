/**
 * LuminaLiveVoiceBar.tsx - Composer Live Voice Toggle & Native Lumina Live Modal
 *
 * Unifies all configured providers behind one calm, zero-animation top floating modal
 * styled with Lumina's "Precision Paper & Ink" design tokens:
 *  - Gemini -> `luminaGeminiLive` (native full-duplex audio WebSocket)
 *  - DeepSeek / OpenAI / Anthropic (Claude) / Ollama -> `luminaLiveVoice` (universal streaming voice)
 *
 * Completely isolated from the main Lumina chat thread: includes a Transcript On/Off
 * drawer (with Copy & Clear), live session timer, and bounded O(1) memory footprint.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AudioLines, Mic, MicOff, PhoneOff, Hand, Captions, X, Trash2, Copy, Check } from 'lucide-react'
import ToolTip from '../../components/atoms/ToolTip'
import { useSettingsStore } from '../../core/store/SettingStore'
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
const UNIVERSAL_VOICES: LuminaLiveVoiceId[] = ['fast', 'stella', 'tide']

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

/**
 * Routes Live Voice to the native audio engine when Gemini is active,
 * or to the universal streaming engine for DeepSeek, OpenAI, Claude, and Ollama.
 */
function resolvePreferredEngine(): 'universal' | 'gemini' {
  return useSettingsStore.getState().settings?.activeProvider === 'gemini' ? 'gemini' : 'universal'
}

export interface LuminaLiveVoiceButtonProps {
  tooltipPosition?: 'top' | 'bottom'
}

/**
 * Compact live-voice trigger button placed directly alongside the mic button in Composer.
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

    if (universalState.isActive) {
      luminaLiveVoice.stop()
      return
    }
    if (geminiState.isActive) {
      luminaGeminiLive.stop()
      return
    }

    if (resolvePreferredEngine() === 'gemini') {
      void luminaGeminiLive.start()
    } else {
      void luminaLiveVoice.start()
    }
  }

  const tooltip = isActive ? 'End Live Voice' : 'Live Voice'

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
 * Calm, zero-animation top floating Live Voice modal styled with Lumina's native
 * Precision Paper & Ink design system. Works across all providers with an isolated
 * Transcript On/Off drawer.
 */
export const LuminaLiveVoiceBar: React.FC = () => {
  const universalState = useLuminaLiveVoice()
  const geminiState = useLuminaGeminiLive()
  const hasDeepSeekKey = useSettingsStore((s) => Boolean(s.settings?.deepSeekKey?.trim()))

  const [showTranscript, setShowTranscript] = useState<boolean>(loadTranscriptPref)
  const [elapsedSec, setElapsedSec] = useState<number>(0)
  const [copiedTranscript, setCopiedTranscript] = useState<boolean>(false)
  const transcriptEndRef = useRef<HTMLDivElement | null>(null)

  const activeEngine: 'gemini' | 'universal' | null = geminiState.isActive
    ? 'gemini'
    : universalState.isActive
      ? 'universal'
      : null

  const activeState = activeEngine === 'gemini' ? geminiState : universalState
  const { isActive, phase, isMuted, audioLevel, speechDetected, statusDetail, error, transcript } =
    activeState

  // Single DRY controller facade for whichever engine is currently active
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

  // Lightweight 1s session timer while Live Voice is active
  useEffect(() => {
    if (!isActive) {
      setElapsedSec(0)
      return
    }
    const id = window.setInterval(() => setElapsedSec((s) => s + 1), 1000)
    return () => window.clearInterval(id)
  }, [isActive])

  // Keep transcript scrolled to the latest spoken line
  useEffect(() => {
    if (showTranscript && transcriptEndRef.current) {
      transcriptEndRef.current.scrollIntoView({ behavior: 'auto' })
    }
  }, [showTranscript, transcript])

  // Hands-free keyboard controls while Live Voice is active (outside text inputs)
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

  const handleStageClick = (e: React.MouseEvent) => {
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
      const idx = UNIVERSAL_VOICES.indexOf(universalState.voiceId)
      luminaLiveVoice.setVoiceId(UNIVERSAL_VOICES[(idx + 1) % UNIVERSAL_VOICES.length])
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
      // ignore clipboard errors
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

  const subtitle = error
    ? error
    : canInterrupt
      ? 'Speak over or press Space to interrupt'
      : canSendNow
        ? 'Pause to send · Space now'
        : isMuted
          ? 'Tap mic to resume'
          : 'Speak naturally'

  const modal = (
    <div
      className={`lumina-live-sheet phase-${phase} ${isMuted ? 'is-muted' : ''}`}
      onClick={(e) => e.stopPropagation()}
      role="dialog"
      aria-label="Lumina Live"
    >
      {/* Top hairline header */}
      <div className="lumina-live-header">
        <div className="lumina-live-brand">
          <span className={`lumina-live-dot phase-${phase} ${isMuted ? 'is-muted' : ''}`} />
          <span className="lumina-live-title">Lumina Live</span>
          <span className="lumina-live-timer">{formatElapsed(elapsedSec)}</span>
        </div>

        <div className="lumina-live-header-actions">
          <button
            type="button"
            className={`lumina-live-transcript-toggle ${showTranscript ? 'is-on' : ''}`}
            onClick={toggleTranscript}
            aria-pressed={showTranscript}
          >
            <Captions size={12} />
            <span>Transcript</span>
          </button>

          <button
            type="button"
            className="lumina-live-close-btn"
            onClick={(e) => {
              e.stopPropagation()
              ctrl.stop()
            }}
            aria-label="Close Live Voice"
            title="End (Esc)"
          >
            <X size={13} />
          </button>
        </div>
      </div>

      {/* Centered speaking avatar stage */}
      <div
        className="lumina-live-stage"
        onClick={handleStageClick}
        role="button"
        tabIndex={0}
        aria-label={canInterrupt ? 'Interrupt' : phaseTitle}
      >
        <LuminaLiveAvatar
          phase={phase}
          audioLevel={audioLevel}
          isMuted={isMuted}
          speechDetected={speechDetected}
        />

        <div className="lumina-live-stage-text">
          <span className="lumina-live-stage-phase">{phaseTitle}</span>
          <span className={`lumina-live-stage-sub ${error ? 'is-error' : ''}`}>{subtitle}</span>
        </div>
      </div>

      {/* Optional collapsible in-modal transcript drawer */}
      {showTranscript && (
        <div className="lumina-live-drawer">
          <div className="lumina-live-drawer-bar">
            <span className="lumina-live-drawer-label">Transcript</span>
            {transcript.length > 0 && (
              <div className="lumina-live-drawer-actions">
                <button
                  type="button"
                  className="lumina-live-drawer-btn"
                  onClick={handleCopyTranscript}
                  title="Copy transcript"
                >
                  {copiedTranscript ? <Check size={11} /> : <Copy size={11} />}
                  <span>{copiedTranscript ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  className="lumina-live-drawer-btn"
                  onClick={(e) => {
                    e.stopPropagation()
                    ctrl.clearTranscript()
                  }}
                  title="Clear transcript"
                >
                  <Trash2 size={11} />
                  <span>Clear</span>
                </button>
              </div>
            )}
          </div>

          <div className="lumina-live-transcript">
            {transcript.length === 0 ? (
              <div className="lumina-live-transcript-empty">
                Live transcript will appear here…
              </div>
            ) : (
              transcript.map((item) => (
                <div key={item.id} className={`lumina-live-msg is-${item.role}`}>
                  <span className="lumina-live-msg-role">
                    {item.role === 'user' ? 'You' : 'Lumina'}
                  </span>
                  <span className="lumina-live-msg-text">{item.text}</span>
                </div>
              ))
            )}
            <div ref={transcriptEndRef} />
          </div>
        </div>
      )}

      {/* Centered action dock */}
      <div className="lumina-live-dock">
        {showVoiceSwitch && (
          <ToolTip text="Switch voice" position="bottom">
            <button
              type="button"
              className="lumina-live-dock-pill"
              onClick={handleVoiceSwitch}
              aria-label="Switch voice"
            >
              {voiceLabel}
            </button>
          </ToolTip>
        )}

        <ToolTip text={isMuted ? 'Unmute' : 'Mute'} position="bottom">
          <button
            type="button"
            className={`lumina-live-dock-circle ${isMuted ? 'is-muted' : ''}`}
            onClick={(e) => {
              e.stopPropagation()
              ctrl.toggleMute()
            }}
            aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
          >
            {isMuted ? <MicOff size={15} /> : <Mic size={15} />}
          </button>
        </ToolTip>

        {canInterrupt && (
          <ToolTip text="Interrupt (Space)" position="bottom">
            <button
              type="button"
              className="lumina-live-dock-circle"
              onClick={(e) => {
                e.stopPropagation()
                ctrl.interrupt()
              }}
              aria-label="Interrupt"
            >
              <Hand size={15} />
            </button>
          </ToolTip>
        )}

        <ToolTip text="End (Esc)" position="bottom">
          <button
            type="button"
            className="lumina-live-dock-circle is-end"
            onClick={(e) => {
              e.stopPropagation()
              ctrl.stop()
            }}
            aria-label="End Live Voice"
          >
            <PhoneOff size={15} />
          </button>
        </ToolTip>
      </div>
    </div>
  )

  return createPortal(modal, document.body)
}
