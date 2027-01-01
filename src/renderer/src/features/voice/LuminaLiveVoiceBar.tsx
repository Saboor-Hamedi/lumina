/**
 * LuminaLiveVoiceBar.tsx - Draggable In-Editor Borderless Live Voice Stage
 *
 * Mounted once at app root (`App.tsx`) so Live Voice works anywhere via
 * `Shift+Alt+L`, Command Palette, or the Live Voice button in Editor / Composer.
 * Portals directly inside the active `.markdown-editor` pane (falling back to
 * `.lumina-chat` or `document.body`), supports smooth 60fps pointer dragging
 * clamped strictly inside the pane, and includes a clean Islands-style
 * floating transcript card.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
  Check,
  GripHorizontal
} from 'lucide-react'
import ToolTip from '../../components/atoms/ToolTip'
import { useSettingsStore } from '../../core/store/SettingStore'
import { useWorkspaceStore } from '../../core/store/workspaceStore'
import { useLuminaDockStore } from '../AI/store/luminaDockStore'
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
const EDGE_PAD = 14
const DRAG_THRESHOLD_PX = 5

interface DragPos {
  left: number
  top: number
}

interface DragState {
  pointerId: number
  startClientX: number
  startClientY: number
  originLeft: number
  originTop: number
  moved: boolean
}

function findPortalHost(): HTMLElement | null {
  if (typeof document === 'undefined') return null

  // Prefer the visible Markdown Editor pane so the stage lives literally inside the Editor
  const editors = document.querySelectorAll<HTMLElement>('.markdown-editor')
  for (const el of editors) {
    const rect = el.getBoundingClientRect()
    if (rect.width >= 240 && rect.height >= 160) {
      return el
    }
  }

  // Fallback to AI Chat pane if positioned
  const chats = document.querySelectorAll<HTMLElement>('.lumina-chat')
  for (const el of chats) {
    const rect = el.getBoundingClientRect()
    if (rect.width >= 240 && rect.height >= 160) {
      const pos = window.getComputedStyle(el).position
      if (pos && pos !== 'static') return el
    }
  }

  return document.body
}

function getHostDimensions(host: HTMLElement | null): { width: number; height: number } {
  if (typeof window === 'undefined') return { width: 960, height: 640 }
  if (!host || host === document.body) {
    return { width: window.innerWidth, height: window.innerHeight }
  }
  return {
    width: Math.max(240, host.clientWidth || host.getBoundingClientRect().width),
    height: Math.max(160, host.clientHeight || host.getBoundingClientRect().height)
  }
}

function clampPosition(
  pos: DragPos,
  host: HTMLElement | null,
  stageEl: HTMLElement | null
): DragPos {
  const { width: hostW, height: hostH } = getHostDimensions(host)
  const stageW = stageEl?.offsetWidth || 168
  const stageH = stageEl?.offsetHeight || 140
  const minTop = host === document.body ? 48 : EDGE_PAD
  const maxLeft = Math.max(EDGE_PAD, hostW - stageW - EDGE_PAD)
  const maxTop = Math.max(minTop, hostH - stageH - EDGE_PAD)
  return {
    left: Math.round(Math.min(Math.max(EDGE_PAD, pos.left), maxLeft)),
    top: Math.round(Math.min(Math.max(minTop, pos.top), maxTop))
  }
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

let spotlightVisibleGlobal = false
const spotlightListeners = new Set<(v: boolean) => void>()
let spotlightSyncBooted = false

function setSpotlightVisibleGlobal(next: boolean): void {
  if (spotlightVisibleGlobal === next) return
  spotlightVisibleGlobal = next
  spotlightListeners.forEach((fn) => fn(next))
}

function ensureSpotlightSync(): void {
  if (spotlightSyncBooted || typeof window === 'undefined') return
  const isTauri = Boolean(
    (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__
  )
  if (!isTauri) return
  spotlightSyncBooted = true

  void import('@tauri-apps/api/core')
    .then(({ invoke }) => invoke<boolean>('is_spotlight_visible'))
    .then((visible) => setSpotlightVisibleGlobal(Boolean(visible)))
    .catch(() => {})

  void import('@tauri-apps/api/event')
    .then(({ listen }) =>
      listen<boolean>('live-voice-spotlight-state', (ev) => {
        setSpotlightVisibleGlobal(Boolean(ev.payload))
      })
    )
    .catch(() => {
      spotlightSyncBooted = false
    })
}

export function useSpotlightVisible(): boolean {
  const [visible, setVisible] = useState<boolean>(() => spotlightVisibleGlobal)

  useEffect(() => {
    ensureSpotlightSync()
    spotlightListeners.add(setVisible)
    setVisible(spotlightVisibleGlobal)
    return () => {
      spotlightListeners.delete(setVisible)
    }
  }, [])

  return visible
}

/**
 * Toggles Live Voice directly inline inside Lumina Chat (no popup modal or floating window).
 * Strictly blocked while Spotlight is open — Spotlight only closes when double-clicked directly.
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
  // Never open inline Live Chat or close Spotlight while Spotlight is active
  if (spotlightVisibleGlobal) {
    return
  }
  // Ensure the isolated Lumina chat dock is open so live conversation appears right in chat
  useLuminaDockStore.getState().open()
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
 * Shows a lightweight pulsing/wave animation whenever live voice is active.
 */
export const LuminaLiveVoiceButton: React.FC<LuminaLiveVoiceButtonProps> = ({
  tooltipPosition = 'top'
}) => {
  const universalState = useLuminaLiveVoice()
  const geminiState = useLuminaGeminiLive()
  const spotlightOpen = useSpotlightVisible()
  const isActive = universalState.isActive || geminiState.isActive
  const activePhase = geminiState.isActive
    ? geminiState.phase
    : universalState.isActive
      ? universalState.phase
      : 'idle'

  const disabledBySpotlight = spotlightOpen && !isActive

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault()
    e.stopPropagation()
    if (disabledBySpotlight) return
    toggleLuminaLiveVoice()
  }

  const tooltip = disabledBySpotlight
    ? 'Close Spotlight first'
    : isActive
      ? 'End Live Voice (Space to stop)'
      : 'Live Voice'

  return (
    <div style={{ display: 'inline-flex', alignItems: 'center' }}>
      <ToolTip text={tooltip} position={tooltipPosition}>
        <button
          type="button"
          className={`voice-trigger-btn lumina-live-trigger-btn${isActive ? ` is-live phase-${activePhase}` : ''}`}
          onClick={handleClick}
          disabled={disabledBySpotlight}
          style={disabledBySpotlight ? { opacity: 0.4, cursor: 'not-allowed' } : undefined}
          aria-label={tooltip}
          aria-pressed={isActive}
          aria-disabled={disabledBySpotlight}
        >
          <AudioLines size={13} className={isActive ? 'lumina-live-icon-anim' : undefined} />
        </button>
      </ToolTip>
    </div>
  )
}

export interface LuminaLiveVoiceBarProps {
  /** When true, renders inside the standalone transparent Tauri floating window. */
  standalone?: boolean
  /** Optional close handler used by the standalone floating window to hide itself. */
  onStandaloneClose?: () => void
}

/**
 * Draggable, borderless, compact Live Voice stage.
 * Renders identically both inside the active Editor pane and inside the standalone
 * floating desktop window (`standalone={true}`).
 */
export const LuminaLiveVoiceBar: React.FC<LuminaLiveVoiceBarProps> = ({
  standalone = false,
  onStandaloneClose
}) => {
  const universalState = useLuminaLiveVoice()
  const geminiState = useLuminaGeminiLive()
  const hasDeepSeekKey = useSettingsStore((s) => Boolean(s.settings?.deepSeekKey?.trim()))
  const activeTabId = useWorkspaceStore((s) => s.activeTabId)
  const splitDirection = useWorkspaceStore((s) => s.splitDirection)

  const [showTranscript, setShowTranscript] = useState<boolean>(loadTranscriptPref)
  const [elapsedSec, setElapsedSec] = useState<number>(0)
  const [copiedTranscript, setCopiedTranscript] = useState<boolean>(false)
  const [portalHost, setPortalHost] = useState<HTMLElement | null>(null)
  const [dragPos, setDragPos] = useState<DragPos | null>(null)
  const [isDragging, setIsDragging] = useState<boolean>(false)
  const [cardWidth, setCardWidth] = useState<number>(288)

  const stageRef = useRef<HTMLDivElement | null>(null)
  const dragRef = useRef<DragState | null>(null)
  const suppressClickRef = useRef<boolean>(false)
  const transcriptScrollRef = useRef<HTMLDivElement | null>(null)

  // Global shortcut & Command Palette listener (syncs spotlight state; never auto-closes each other)
  useEffect(() => {
    if (standalone) return
    ensureSpotlightSync()
    const onToggleLive = () => toggleLuminaLiveVoice()
    window.addEventListener('toggle-live-voice', onToggleLive)
    return () => {
      window.removeEventListener('toggle-live-voice', onToggleLive)
    }
  }, [standalone])

  const activeEngine: 'gemini' | 'universal' | null = geminiState.isActive
    ? 'gemini'
    : universalState.isActive
      ? 'universal'
      : null

  const activeState = activeEngine === 'gemini' ? geminiState : universalState
  const { isActive, phase, isMuted, audioLevel, speechDetected, statusDetail, error, transcript } =
    activeState

  // Inform Rust when inline Live Chat is active so Spotlight cannot open simultaneously
  useEffect(() => {
    if (standalone) return
    const isTauri = Boolean(
      (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__
    )
    if (!isTauri) return
    void import('@tauri-apps/api/core')
      .then(({ invoke }) => invoke('set_inline_live_voice_active', { active: isActive }))
      .catch(() => {})
  }, [standalone, isActive])

  // Resolve and track the active Editor host so the widget lives literally inside the Editor
  useEffect(() => {
    if (standalone || !isActive) {
      setPortalHost(null)
      return
    }

    let rafId = 0
    const syncHostAndBounds = () => {
      if (rafId) cancelAnimationFrame(rafId)
      rafId = requestAnimationFrame(() => {
        rafId = 0
        const nextHost = findPortalHost()
        setPortalHost((prev) => (prev === nextHost ? prev : nextHost))

        const { width } = getHostDimensions(nextHost)
        setCardWidth(Math.max(228, Math.min(296, Math.round(width - EDGE_PAD * 2 - 12))))

        setDragPos((prev) => (prev ? clampPosition(prev, nextHost, stageRef.current) : null))
      })
    }

    syncHostAndBounds()
    const hostNow = findPortalHost()
    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined' && hostNow && hostNow !== document.body) {
      ro = new ResizeObserver(syncHostAndBounds)
      ro.observe(hostNow)
    }
    window.addEventListener('resize', syncHostAndBounds, { passive: true })

    return () => {
      if (rafId) cancelAnimationFrame(rafId)
      ro?.disconnect()
      window.removeEventListener('resize', syncHostAndBounds)
    }
  }, [isActive, activeTabId, splitDirection])

  // Auto-open transcript card when no AI key is configured so the chat message is immediately visible
  useEffect(() => {
    if (
      isActive &&
      (geminiState.statusDetail === 'No AI available' ||
        universalState.statusDetail === 'No AI available')
    ) {
      setShowTranscript(true)
    }
  }, [isActive, geminiState.statusDetail, universalState.statusDetail])

  // Re-clamp dragged position whenever transcript opens/closes so the card never clips off-pane
  useEffect(() => {
    if (!isActive || !dragPos) return
    const id = requestAnimationFrame(() => {
      setDragPos((prev) => (prev ? clampPosition(prev, portalHost, stageRef.current) : null))
    })
    return () => cancelAnimationFrame(id)
  }, [isActive, showTranscript, portalHost])

  const ctrl = useMemo(() => {
    const closeStandalone = () => {
      if (standalone && onStandaloneClose) onStandaloneClose()
    }
    if (activeEngine === 'gemini') {
      return {
        isGemini: true,
        stop: () => {
          luminaGeminiLive.stop()
          closeStandalone()
        },
        toggleMute: () => luminaGeminiLive.toggleMute(),
        interrupt: () => luminaGeminiLive.interrupt(),
        sendNow: () => {},
        clearTranscript: () => luminaGeminiLive.clearTranscript()
      }
    }
    return {
      isGemini: false,
      stop: () => {
        luminaLiveVoice.stop()
        closeStandalone()
      },
      toggleMute: () => luminaLiveVoice.toggleMute(),
      interrupt: () => luminaLiveVoice.interrupt(),
      sendNow: () => luminaLiveVoice.sendNow(),
      clearTranscript: () => luminaLiveVoice.clearTranscript()
    }
  }, [activeEngine, standalone, onStandaloneClose])

  useEffect(() => {
    if (!isActive) {
      setElapsedSec(0)
      return
    }
    const id = window.setInterval(() => setElapsedSec((s) => s + 1), 1000)
    return () => window.clearInterval(id)
  }, [isActive])

  useEffect(() => {
    if (showTranscript && transcriptScrollRef.current) {
      transcriptScrollRef.current.scrollTop = transcriptScrollRef.current.scrollHeight
    }
  }, [showTranscript, transcript])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' && e.key !== 'Escape') return
      const target = e.target as HTMLElement | null
      const inEditable = Boolean(
        target &&
          (target.tagName === 'TEXTAREA' ||
            target.tagName === 'INPUT' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable ||
            target.closest('.cm-editor, .cm-content, .xterm, [contenteditable="true"]'))
      )
      if (inEditable) return

      if (e.code === 'Space' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        // Bare Space only stops an ALREADY-ACTIVE Live Voice session or ALREADY-VISIBLE Spotlight.
        // Opening Spotlight is strictly handled by the user's configured `spotlight` shortcut (e.g. Ctrl + Space).
        if (isActive && activeEngine) {
          e.preventDefault()
          e.stopPropagation()
          ctrl.stop()
          return
        }

        if (!standalone && spotlightVisibleGlobal) {
          e.preventDefault()
          e.stopPropagation()
          const isTauri = Boolean(
            (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__
          )
          if (isTauri) {
            void import('@tauri-apps/api/core')
              .then(({ invoke }) => invoke('hide_live_voice_window'))
              .catch(() => {})
          }
        }
      } else if (e.key === 'Escape' && isActive && activeEngine) {
        e.preventDefault()
        ctrl.stop()
      }
    }

    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [isActive, activeEngine, phase, speechDetected, ctrl, standalone])

  // Smooth 60fps pointer dragging (native OS window drag in standalone mode; clamped pane drag in-editor)
  const beginDrag = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return
      if (standalone) {
        void import('@tauri-apps/api/window')
          .then(({ getCurrentWindow }) => getCurrentWindow().startDragging())
          .catch(() => {})
        return
      }
      const stageEl = stageRef.current
      if (!stageEl) return

      const host = portalHost || findPortalHost()
      const stageRect = stageEl.getBoundingClientRect()
      const hostRect =
        host && host !== document.body
          ? host.getBoundingClientRect()
          : { left: 0, top: 0 }

      const originLeft = dragPos ? dragPos.left : Math.round(stageRect.left - hostRect.left)
      const originTop = dragPos ? dragPos.top : Math.round(stageRect.top - hostRect.top)

      dragRef.current = {
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        originLeft,
        originTop,
        moved: false
      }
      suppressClickRef.current = false
      try {
        e.currentTarget.setPointerCapture(e.pointerId)
      } catch {
        // ignore capture errors on synthetic events
      }
    },
    [dragPos, portalHost, standalone]
  )

  const moveDrag = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      const d = dragRef.current
      if (!d || d.pointerId !== e.pointerId) return
      const dx = e.clientX - d.startClientX
      const dy = e.clientY - d.startClientY

      if (!d.moved) {
        if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return
        d.moved = true
        suppressClickRef.current = true
        setIsDragging(true)
      }

      const host = portalHost || findPortalHost()
      const clamped = clampPosition(
        { left: d.originLeft + dx, top: d.originTop + dy },
        host,
        stageRef.current
      )
      setDragPos(clamped)
    },
    [portalHost]
  )

  const endDrag = useCallback((e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current
    if (!d || d.pointerId !== e.pointerId) return
    dragRef.current = null
    if (d.moved) {
      setIsDragging(false)
      window.setTimeout(() => {
        suppressClickRef.current = false
      }, 60)
    }
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {
      // ignore
    }
  }, [])

  const resetPosition = useCallback((e: React.MouseEvent) => {
    e.stopPropagation()
    setDragPos(null)
  }, [])

  if (!standalone && (!isActive || !activeEngine || typeof document === 'undefined')) return null
  if (typeof document === 'undefined') return null

  const effectiveHost = portalHost && portalHost.isConnected ? portalHost : document.body
  const isInPane = !standalone && effectiveHost !== document.body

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
    if (suppressClickRef.current) return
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
      .map((item) => `${item.role === 'user' ? 'You' : 'Brinsharp'}: ${item.text}`)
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

  const stageStyle: React.CSSProperties = standalone
    ? {}
    : dragPos
      ? { left: `${dragPos.left}px`, top: `${dragPos.top}px`, right: 'auto' }
      : { top: isInPane ? `${EDGE_PAD}px` : '56px', right: `${EDGE_PAD}px` }

  const stage = (
    <div
      ref={stageRef}
      className={`lumina-live-stage-root phase-${phase} ${isMuted ? 'is-muted' : ''} ${standalone ? 'is-standalone' : isInPane ? 'is-in-pane' : ''} ${isDragging ? 'is-dragging' : ''}`}
      style={stageStyle}
      role="dialog"
      aria-label="Brinsharp Live"
    >
      {/* Balanced top row: orb centered + vertical action rail on its right */}
      <div className="lumina-live-head-row">
        <div className="lumina-live-head-spacer" aria-hidden="true" />

        <div className="lumina-live-orb-column">
          <button
            type="button"
            className="lumina-live-orb-trigger"
            onPointerDown={beginDrag}
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onDoubleClick={resetPosition}
            onClick={handleOrbClick}
            aria-label={canInterrupt ? 'Interrupt speaking (drag to move)' : `${phaseTitle} (drag to move)`}
            title={canInterrupt ? 'Click to interrupt • Drag to move' : 'Drag to move • Double-click to reset'}
          >
            <LuminaLiveAvatar
              phase={phase}
              audioLevel={audioLevel}
              isMuted={isMuted}
              speechDetected={speechDetected}
            />
          </button>

          <div className={`lumina-live-status-line ${error ? 'is-error' : ''}`}>
            <span className={`lumina-live-status-dot phase-${phase} ${isMuted ? 'is-muted' : ''}`} />
            <span className="lumina-live-status-label">{error || phaseTitle}</span>
            {!error && <span className="lumina-live-status-time">{formatElapsed(elapsedSec)}</span>}
          </div>
        </div>

        {/* Vertical compact icon rail on the right side of the orb */}
        <div className="lumina-live-floating-dock is-vertical" onClick={(e) => e.stopPropagation()}>
          <ToolTip text="Drag to move (double-click to reset)" position="left">
            <div
              className="lumina-live-drag-grip"
              onPointerDown={beginDrag}
              onPointerMove={moveDrag}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onDoubleClick={resetPosition}
              aria-label="Move Live Voice"
            >
              <GripHorizontal size={12} />
            </div>
          </ToolTip>

          {showVoiceSwitch && (
            <ToolTip text={`Voice: ${voiceLabel} (click to switch)`} position="left">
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

          <ToolTip text={isMuted ? 'Unmute' : 'Mute'} position="left">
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

          <ToolTip text={showTranscript ? 'Hide transcript' : 'Show transcript'} position="left">
            <button
              type="button"
              className={`lumina-live-round-btn ${showTranscript ? 'is-active' : ''}`}
              onClick={toggleTranscript}
              aria-label={showTranscript ? 'Hide transcript' : 'Show transcript'}
              aria-pressed={showTranscript}
            >
              <MessageSquareText size={13} />
            </button>
          </ToolTip>

          {canInterrupt && (
            <ToolTip text="Interrupt (Space)" position="left">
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

          <ToolTip text="End (Esc)" position="left">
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
      </div>

      {/* Minimal borderless editorial transcript (no header, no bubble backgrounds) */}
      {showTranscript && (
        <div
          className="lumina-live-transcript-card"
          style={{ width: `${cardWidth}px` }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="lumina-live-transcript-scroll" ref={transcriptScrollRef}>
            {transcript.length === 0 ? (
              <div className="lumina-live-transcript-empty">Listening…</div>
            ) : (
              transcript.map((item, idx) => {
                const prevRole = idx > 0 ? transcript[idx - 1].role : null
                const showSpeaker = item.role !== prevRole
                return (
                  <div key={item.id} className={`lumina-live-turn is-${item.role}`}>
                    {showSpeaker && (
                      <span className={`lumina-live-turn-speaker is-${item.role}`}>
                        {item.role === 'user' ? 'You' : 'Brinsharp'}
                      </span>
                    )}
                    <div className={`lumina-live-caption is-${item.role}`}>{item.text}</div>
                  </div>
                )
              })
            )}
          </div>

          {transcript.length > 0 && (
            <div className="lumina-live-transcript-actions">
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

  if (standalone) {
    return <div className="lumina-live-standalone-shell">{stage}</div>
  }

  // In-app Live Voice streams directly inside Lumina Chat with the animated Composer icon —
  // no floating popup over the editor (the floating orb stage is reserved for Spotlight).
  return null
}
