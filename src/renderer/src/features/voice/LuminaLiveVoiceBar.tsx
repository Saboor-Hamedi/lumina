/**
 * LuminaLiveVoiceBar.tsx - Composer Live Voice Toggle & Compact Live Session Bar
 *
 * Bridges two completely separate live voice engines behind one clean, non-destructive UI:
 *  - `luminaLiveVoice` (`LuminaLiveVoiceEngine.ts`) -> DeepSeek Live (uses `deepSeekKey`)
 *  - `luminaGeminiLive` (`LuminaGeminiLiveEngine.ts`) -> Gemini Native Audio Live (uses `geminiKey`)
 *
 * Exports:
 *  - `useLuminaLiveVoice`: React subscription hook for DeepSeek Live state.
 *  - `useLuminaGeminiLive`: React subscription hook for Gemini Live state.
 *  - `LuminaLiveVoiceButton`: Compact icon button placed right next to the mic in Composer.
 *  - `LuminaLiveVoiceBar`: Slim live control strip rendered above the Composer card.
 */

import React, { useEffect, useState } from 'react'
import { AudioLines, Mic, MicOff, PhoneOff, Hand } from 'lucide-react'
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
import './LuminaLiveVoice.css'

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
 * Resolves which Live Voice engine should launch when the user clicks the Live icon.
 * Follows the active AI provider automatically:
 *  - If Primary AI Brain is Gemini (or only a Gemini key is configured) -> Gemini Live
 *  - Otherwise -> DeepSeek Live (falling back to Gemini Live if only Gemini key is present)
 */
function resolvePreferredEngine(): 'deepseek' | 'gemini' {
  const settings = useSettingsStore.getState().settings
  const hasGemini = Boolean(settings?.geminiKey?.trim())
  const hasDeepSeek = Boolean(settings?.deepSeekKey?.trim())

  if (settings?.activeProvider === 'gemini') return 'gemini'
  if (settings?.activeProvider === 'deepseek' && hasDeepSeek) return 'deepseek'
  if (hasGemini && !hasDeepSeek) return 'gemini'
  return 'deepseek'
}

export interface LuminaLiveVoiceButtonProps {
  tooltipPosition?: 'top' | 'bottom'
}

/**
 * Compact live-chat trigger button placed directly alongside the mic button in Composer.
 */
export const LuminaLiveVoiceButton: React.FC<LuminaLiveVoiceButtonProps> = ({
  tooltipPosition = 'top'
}) => {
  const deepSeekState = useLuminaLiveVoice()
  const geminiState = useLuminaGeminiLive()

  const isActive = deepSeekState.isActive || geminiState.isActive
  const isSpeaking =
    (deepSeekState.isActive && deepSeekState.phase === 'speaking') ||
    (geminiState.isActive && geminiState.phase === 'speaking')

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault()
    e.stopPropagation()

    if (deepSeekState.isActive) {
      luminaLiveVoice.stop()
      return
    }
    if (geminiState.isActive) {
      luminaGeminiLive.stop()
      return
    }

    const engine = resolvePreferredEngine()
    if (engine === 'gemini') {
      void luminaGeminiLive.start()
    } else {
      void luminaLiveVoice.start()
    }
  }

  const tooltip = isActive ? 'End Live Voice' : 'Live Voice Chat'

  return (
    <div style={{ display: 'inline-flex', alignItems: 'center' }}>
      <ToolTip text={tooltip} position={tooltipPosition}>
        <button
          type="button"
          className={`voice-trigger-btn lumina-live-trigger-btn ${isActive ? 'is-live' : ''} ${isSpeaking ? 'is-speaking' : ''}`}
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

const WAVE_WEIGHTS = [0.45, 0.85, 1.0, 0.78, 0.5]
const GEMINI_VOICES: LuminaGeminiVoiceName[] = ['Puck', 'Kore', 'Aoede', 'Charon', 'Fenrir']
const DEEPSEEK_VOICES: LuminaLiveVoiceId[] = ['fast', 'stella', 'tide']

/**
 * Compact hands-free Live Voice strip rendered above the Composer card.
 * Keeps the full chat conversation visible and lets you switch cleanly between
 * Gemini Live (native audio) and DeepSeek Live at any time.
 */
export const LuminaLiveVoiceBar: React.FC = () => {
  const deepSeekState = useLuminaLiveVoice()
  const geminiState = useLuminaGeminiLive()

  const activeEngine: 'gemini' | 'deepseek' | null = geminiState.isActive
    ? 'gemini'
    : deepSeekState.isActive
      ? 'deepseek'
      : null

  const activeState = activeEngine === 'gemini' ? geminiState : deepSeekState
  const { isActive, phase, isMuted, audioLevel, speechDetected, statusDetail, error } = activeState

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
        if (activeEngine === 'gemini') {
          if (phase === 'speaking') luminaGeminiLive.interrupt()
        } else if (phase === 'speaking' || phase === 'thinking') {
          luminaLiveVoice.interrupt()
        } else if (phase === 'listening' && speechDetected) {
          luminaLiveVoice.sendNow()
        }
      } else if (e.key === 'Escape') {
        e.preventDefault()
        if (activeEngine === 'gemini') luminaGeminiLive.stop()
        else luminaLiveVoice.stop()
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isActive, activeEngine, phase, speechDetected])

  if (!isActive || !activeEngine) return null

  const isGemini = activeEngine === 'gemini'
  const canInterrupt = phase === 'speaking' || (!isGemini && phase === 'thinking')
  const canSendNow = !isGemini && phase === 'listening' && speechDetected

  const handleOrbClick = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (canInterrupt) {
      if (isGemini) luminaGeminiLive.interrupt()
      else luminaLiveVoice.interrupt()
    } else if (canSendNow) {
      luminaLiveVoice.sendNow()
    } else if (isMuted) {
      if (isGemini) luminaGeminiLive.toggleMute()
      else luminaLiveVoice.toggleMute()
    }
  }

  const handleVoiceSwitch = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (isGemini) {
      const idx = GEMINI_VOICES.indexOf(geminiState.voiceName)
      const next = GEMINI_VOICES[(idx + 1) % GEMINI_VOICES.length]
      luminaGeminiLive.setVoiceName(next)
    } else {
      const idx = DEEPSEEK_VOICES.indexOf(deepSeekState.voiceId)
      const next = DEEPSEEK_VOICES[(idx + 1) % DEEPSEEK_VOICES.length]
      luminaLiveVoice.setVoiceId(next)
    }
  }

  const voiceLabel = isGemini
    ? geminiState.voiceName
    : deepSeekState.voiceId === 'fast'
      ? 'Fast'
      : deepSeekState.voiceId === 'stella'
        ? 'Stella'
        : 'Tide'

  const voiceTooltip = `Voice: ${voiceLabel} (click to switch)`

  const hintText = error
    ? error
    : canInterrupt
      ? 'Speak over or tap Space to interrupt'
      : canSendNow
        ? 'Pause to send · Space now'
        : isMuted
          ? 'Mic paused'
          : isGemini
            ? 'Native real-time audio'
            : 'Speak naturally'

  return (
    <div
      className={`lumina-live-bar phase-${phase} ${isMuted ? 'is-muted' : ''}`}
      onClick={(e) => e.stopPropagation()}
      role="region"
      aria-label="Lumina Live Voice"
    >
      <button
        type="button"
        className="lumina-live-orb-btn"
        onClick={handleOrbClick}
        title={canInterrupt ? 'Interrupt Lumina' : canSendNow ? 'Send now' : 'Live Voice'}
      >
        <span className="lumina-live-wave" aria-hidden="true">
          {WAVE_WEIGHTS.map((weight, idx) => {
            const activeAmp =
              isMuted || phase === 'transcribing'
                ? 0.15
                : phase === 'thinking'
                  ? 0.3
                  : Math.max(0.18, Math.min(1, audioLevel * 1.45))
            const heightPx = Math.round(3 + activeAmp * weight * 11)
            return (
              <span
                key={idx}
                className="lumina-live-wave-bar"
                style={{ height: `${heightPx}px` }}
              />
            )
          })}
        </span>
      </button>

      <div className="lumina-live-status">
        <span className="lumina-live-phase-label">{statusDetail || 'Live'}</span>
        <span className="lumina-live-hint">{hintText}</span>
      </div>

      <div className="lumina-live-controls">
        {canInterrupt && (
          <ToolTip text="Interrupt (Space)" position="top">
            <button
              type="button"
              className="lumina-live-ctrl-btn"
              onClick={(e) => {
                e.stopPropagation()
                if (isGemini) luminaGeminiLive.interrupt()
                else luminaLiveVoice.interrupt()
              }}
              aria-label="Interrupt"
            >
              <Hand size={12} />
            </button>
          </ToolTip>
        )}

        <ToolTip text={voiceTooltip} position="top">
          <button
            type="button"
            className="lumina-live-voice-pill"
            onClick={handleVoiceSwitch}
            aria-label="Switch voice"
          >
            {voiceLabel}
          </button>
        </ToolTip>

        <ToolTip text={isMuted ? 'Unmute mic' : 'Mute mic'} position="top">
          <button
            type="button"
            className={`lumina-live-ctrl-btn ${isMuted ? 'is-muted-btn' : ''}`}
            onClick={(e) => {
              e.stopPropagation()
              if (isGemini) luminaGeminiLive.toggleMute()
              else luminaLiveVoice.toggleMute()
            }}
            aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
          >
            {isMuted ? <MicOff size={12} /> : <Mic size={12} />}
          </button>
        </ToolTip>

        <ToolTip text="End Live Voice (Esc)" position="top">
          <button
            type="button"
            className="lumina-live-end-btn"
            onClick={(e) => {
              e.stopPropagation()
              if (isGemini) luminaGeminiLive.stop()
              else luminaLiveVoice.stop()
            }}
            aria-label="End Live Voice"
          >
            <PhoneOff size={12} />
          </button>
        </ToolTip>
      </div>
    </div>
  )
}
