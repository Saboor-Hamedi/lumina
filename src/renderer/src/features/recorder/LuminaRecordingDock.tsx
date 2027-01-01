import React, { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Camera,
  CameraOff,
  GripHorizontal,
  Keyboard,
  Mic,
  MicOff,
  Pause,
  Play,
  ShieldCheck,
  Smartphone,
  Square,
  Trash2,
  Video,
  Volume2,
  X
} from 'lucide-react'
import { useEscapeKeyHandler } from '../../core/shortcuts/useKeyboardShortcuts'
import { LuminaKeystrokeOverlay } from './LuminaKeystrokeOverlay'
import type { LuminaShortsStudioSource } from './LuminaShortsStudioModal'
import {
  DEFAULT_AUDIO_ENHANCEMENT,
  type AudioEnhancementSettings
} from './utils/shortsStudio'
import type { MusicTrackConfig } from './utils/audioMixer'
import {
  LuminaRecorderEngine,
  discardRecordingDraft,
  listRecoverableDrafts,
  loadDraftAsClip
} from './utils/recorderEngine'
import { TOGGLE_RECORDER_EVENT, useRecorderStore } from './utils/recorderStore'
import {
  formatBytes,
  formatDuration,
  type RecorderQuality,
  type RecordingDraftMeta
} from './utils/recorderTypes'
import { WebcamTrackRecorder } from './utils/webcamOverlay'
import { useI18n } from '../../core/i18n'
import './css/recorder.css'

const LuminaRecordingReviewModal = React.lazy(() => import('./LuminaRecordingReviewModal'))
const LuminaShortsStudioModal = React.lazy(() =>
  import('./LuminaShortsStudioModal').then((m) => ({ default: m.LuminaShortsStudioModal }))
)
const LuminaWebcamBubble = React.lazy(() =>
  import('./LuminaWebcamBubble').then((m) => ({ default: m.LuminaWebcamBubble }))
)

const QUALITY_OPTIONS: readonly { value: RecorderQuality; label: string }[] = [
  { value: '1080p', label: '1080p' },
  { value: '1440p', label: '1440p' },
  { value: 'source', label: 'Native' }
]

const FPS_OPTIONS: readonly (30 | 60)[] = [30, 60]
const TIMER_OPTIONS: readonly { value: number; label: string }[] = [
  { value: 0, label: 'Off' },
  { value: 3, label: '3s' },
  { value: 5, label: '5s' }
]

const TITLEBAR_SAFE_TOP = 44

function dispatchToast(
  message: string,
  type: 'info' | 'success' | 'warning' | 'error' = 'info',
  duration = 4000
): void {
  window.dispatchEvent(
    new CustomEvent('show-toast', {
      detail: { message, type, duration }
    })
  )
}

function formatCaptureError(err: unknown): string {
  const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.userAgent)
  const isLinux = typeof navigator !== 'undefined' && /linux/i.test(navigator.userAgent)
  if (err instanceof Error && err.name === 'NotAllowedError') {
    if (isMac) {
      return 'Screen recording permission denied. Enable Brinsharp under macOS System Settings → Privacy & Security → Screen Recording.'
    }
    if (isLinux) {
      return 'Screen capture was cancelled or blocked by the desktop portal (PipeWire/XDG Desktop Portal).'
    }
    return 'Screen capture permission was cancelled.'
  }
  return err instanceof Error ? err.message : 'Unable to start screen recording.'
}

export const LuminaRecordingDock: React.FC = () => {
  const { t } = useI18n()
  const isOpen = useRecorderStore((s) => s.isOpen)
  const status = useRecorderStore((s) => s.status)
  const elapsedMs = useRecorderStore((s) => s.elapsedMs)
  const isMicMuted = useRecorderStore((s) => s.isMicMuted)
  const options = useRecorderStore((s) => s.options)
  const webcam = useRecorderStore((s) => s.webcam)
  const lastClip = useRecorderStore((s) => s.lastClip)
  const recoverableDrafts = useRecorderStore((s) => s.recoverableDrafts)
  const error = useRecorderStore((s) => s.error)

  const setOpen = useRecorderStore((s) => s.setOpen)
  const toggleOpen = useRecorderStore((s) => s.toggleOpen)
  const setStatus = useRecorderStore((s) => s.setStatus)
  const setElapsedMs = useRecorderStore((s) => s.setElapsedMs)
  const setMicMuted = useRecorderStore((s) => s.setMicMuted)
  const patchOptions = useRecorderStore((s) => s.patchOptions)
  const patchWebcam = useRecorderStore((s) => s.patchWebcam)
  const hydrateWebcamFromAppConfig = useRecorderStore((s) => s.hydrateWebcamFromAppConfig)
  const setLastClip = useRecorderStore((s) => s.setLastClip)
  const setRecoverableDrafts = useRecorderStore((s) => s.setRecoverableDrafts)
  const removeRecoverableDraft = useRecorderStore((s) => s.removeRecoverableDraft)
  const setError = useRecorderStore((s) => s.setError)

  const engineRef = useRef<LuminaRecorderEngine | null>(null)
  const webcamStreamRef = useRef<MediaStream | null>(null)
  const webcamRecorderRef = useRef<WebcamTrackRecorder | null>(null)
  const dockRef = useRef<HTMLDivElement | null>(null)
  const videoFileInputRef = useRef<HTMLInputElement | null>(null)
  const shortsOwnsUrlRef = useRef<boolean>(false)
  const dragStateRef = useRef<{
    startX: number
    startY: number
    origX: number
    origY: number
    halfW: number
    height: number
  } | null>(null)

  const [dockOffset, setDockOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 })
  const [isDraggingDock, setIsDraggingDock] = useState<boolean>(false)
  const [isDockMinimized, setIsDockMinimized] = useState<boolean>(false)
  const [countdownVal, setCountdownVal] = useState<number>(0)
  const [audioLevel, setAudioLevel] = useState<number>(0)
  const [processingPercent, setProcessingPercent] = useState<number>(0)
  const [clipSaved, setClipSaved] = useState<boolean>(false)
  const [audioEnhancement, setAudioEnhancement] =
    useState<AudioEnhancementSettings>(DEFAULT_AUDIO_ENHANCEMENT)
  const [musicTrack, setMusicTrack] = useState<MusicTrackConfig | null>(null)
  const [sharedPlaybackSec, setSharedPlaybackSec] = useState<number>(0)
  const [didSwitchMode, setDidSwitchMode] = useState<boolean>(false)
  const [isStudioMaximized, setIsStudioMaximized] = useState<boolean>(false)
  const sharedPlaybackSecRef = useRef<number>(0)
  const handleSharedTimeChange = useCallback((sec: number) => {
    sharedPlaybackSecRef.current = sec
  }, [])

  // Preload Studio chunk as soon as a recording finishes so Full Video ⇄ Short Studio is instant
  useEffect(() => {
    if (!lastClip) return
    void import('./LuminaShortsStudioModal')
  }, [lastClip])
  const [recoveringId, setRecoveringId] = useState<string | null>(null)
  const [shortsSource, setShortsSource] = useState<LuminaShortsStudioSource | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const [menuCoords, setMenuCoords] = useState<{ top: number; left: number }>({ top: 140, left: 48 })

  const isIdleMenuOpen =
    isOpen &&
    status !== 'countdown' &&
    status !== 'saving' &&
    status !== 'recording' &&
    status !== 'paused' &&
    !lastClip &&
    !isDockMinimized

  // Anchor the idle Recorder dropdown menu cleanly beside the ActivityBar recorder icon
  useLayoutEffect(() => {
    if (!isIdleMenuOpen) return
    const updatePosition = () => {
      const anchor = document.querySelector('[data-testid="activity-bar-recorder-btn"]') as HTMLElement | null
      const vw = document.documentElement.clientWidth || window.innerWidth
      const vh = document.documentElement.clientHeight || window.innerHeight
      const menuW = menuRef.current?.offsetWidth || 272
      const menuH = menuRef.current?.offsetHeight || 312

      if (!anchor) {
        setMenuCoords({
          left: Math.round(Math.max(12, Math.min(48, vw - menuW - 12))),
          top: Math.round(Math.max(44, Math.min(vh - menuH - 12, vh / 2 - menuH / 2)))
        })
        return
      }

      const rect = anchor.getBoundingClientRect()
      const fitsRight = rect.right + 8 + menuW <= vw - 12
      const left = fitsRight
        ? Math.round(rect.right + 8)
        : Math.round(Math.max(12, Math.min(rect.left - menuW - 8, vw - menuW - 12)))
      const maxTop = Math.max(44, vh - menuH - 12)
      setMenuCoords({
        left,
        top: Math.round(Math.max(44, Math.min(rect.top, maxTop)))
      })
    }
    updatePosition()
    window.addEventListener('resize', updatePosition)
    return () => window.removeEventListener('resize', updatePosition)
  }, [isIdleMenuOpen, error, recoverableDrafts.length])

  // Close the dropdown menu smoothly when clicking outside
  useEffect(() => {
    if (!isIdleMenuOpen) return
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null
      if (!target) return
      if (menuRef.current?.contains(target)) return
      if (target.closest('[data-testid="activity-bar-recorder-btn"]')) return
      if (target.closest('.lumina-webcam-bubble')) return
      setOpen(false)
    }
    document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [isIdleMenuOpen, setOpen])

  const closeShortsStudio = useCallback(() => {
    setShortsSource((prev) => {
      if (prev && shortsOwnsUrlRef.current) {
        try {
          URL.revokeObjectURL(prev.url)
        } catch {
          // Ignore revoke errors
        }
      }
      shortsOwnsUrlRef.current = false
      return null
    })
  }, [])

  const handleImportVideoForShort = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const url = URL.createObjectURL(file)
    shortsOwnsUrlRef.current = true
    setAudioEnhancement(DEFAULT_AUDIO_ENHANCEMENT)
    setShortsSource({
      url,
      filename: file.name
    })
  }

  // Smooth, viewport-clamped dragging for the floating recorder dock & live bar
  const handleDockPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    // Ignore clicks on interactive buttons inside the header/bar
    if ((e.target as HTMLElement).closest('button, input')) return
    const dockEl = dockRef.current
    if (!dockEl) return
    e.preventDefault()
    const rect = dockEl.getBoundingClientRect()
    dragStateRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: dockOffset.x,
      origY: dockOffset.y,
      halfW: rect.width / 2,
      height: rect.height
    }
    setIsDraggingDock(true)

    let dragRafId = 0
    let pendingOffset: { x: number; y: number } | null = null

    const onMove = (ev: PointerEvent) => {
      const drag = dragStateRef.current
      if (!drag) return
      const vw = window.innerWidth
      const vh = window.innerHeight
      const rawX = drag.origX + (ev.clientX - drag.startX)
      const rawY = drag.origY + (ev.clientY - drag.startY)

      // Base dock is centered horizontally (left: 50%) and 18px above bottom
      const maxOffsetX = Math.max(0, vw / 2 - drag.halfW - 8)
      const minOffsetY = -(vh - drag.height - 18 - TITLEBAR_SAFE_TOP)
      const maxOffsetY = 10
      pendingOffset = {
        x: Math.max(-maxOffsetX, Math.min(maxOffsetX, rawX)),
        y: Math.max(Math.min(minOffsetY, 0), Math.min(maxOffsetY, rawY))
      }

      if (!dragRafId) {
        dragRafId = requestAnimationFrame(() => {
          dragRafId = 0
          if (pendingOffset) setDockOffset(pendingOffset)
        })
      }
    }

    const onUp = () => {
      if (dragRafId) {
        cancelAnimationFrame(dragRafId)
        dragRafId = 0
      }
      dragStateRef.current = null
      setIsDraggingDock(false)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }

    window.addEventListener('pointermove', onMove, { passive: true })
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  // Defer startup draft scan & webcam hydration slightly so they never contend with
  // SettingStore.init() or workspace boot on startup/reload.
  useEffect(() => {
    let cancelled = false
    const timer = setTimeout(() => {
      if (cancelled) return
      void hydrateWebcamFromAppConfig()
      void listRecoverableDrafts().then((drafts) => {
        if (cancelled || drafts.length === 0) return
        setRecoverableDrafts(drafts)
        const latest = drafts[0]
        dispatchToast(
          `Recovered unsaved recording (${formatDuration(latest.durationMs)} · ${formatBytes(latest.sizeBytes)}). Open Recorder to save it.`,
          'warning',
          6000
        )
      })
    }, 350)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [hydrateWebcamFromAppConfig, setRecoverableDrafts])

  const cancelPreparedCapture = useCallback(() => {
    engineRef.current?.dispose()
    setCountdownVal(0)
    setStatus('idle')
  }, [setStatus])

  const stopRecording = useCallback(async () => {
    const engine = engineRef.current
    if (!engine) {
      setStatus('idle')
      return
    }
    setStatus('saving')
    setOpen(true)
    setProcessingPercent(20)

    const progressTimer = setInterval(() => {
      setProcessingPercent((prev) => (prev < 88 ? prev + 6 : prev))
    }, 160)

    try {
      await new Promise<void>((resolve) => {
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => resolve())
        } else {
          setTimeout(resolve, 0)
        }
      })

      const [clip, webcamTrack] = await Promise.all([
        engine.stop(),
        webcamRecorderRef.current ? webcamRecorderRef.current.stop() : Promise.resolve(null)
      ])
      webcamRecorderRef.current = null
      clearInterval(progressTimer)
      setProcessingPercent(100)
      setAudioLevel(0)

      if (clip) {
        const enrichedClip = webcamTrack ? { ...clip, webcamTrack } : clip
        setClipSaved(false)
        setLastClip(enrichedClip)
        setStatus('idle')
        setOpen(true)
        dispatchToast(
          `Recording ready (${formatDuration(clip.durationMs)} · ${formatBytes(clip.sizeBytes)})`,
          'success',
          4000
        )
      } else {
        setStatus('idle')
      }
    } catch (err) {
      clearInterval(progressTimer)
      setStatus('idle')
      setError(err instanceof Error ? err.message : 'Failed to process recording.')
    } finally {
      setProcessingPercent(0)
    }
  }, [setError, setLastClip, setOpen, setStatus])

  const startPreparedRecording = useCallback(async () => {
    const engine = engineRef.current
    if (!engine || !engine.isPrepared()) {
      setStatus('idle')
      return
    }
    try {
      await engine.beginRecording()
      const liveCam = webcamStreamRef.current
      const camCfg = useRecorderStore.getState().webcam
      if (camCfg.enabled && liveCam) {
        const camRec = new WebcamTrackRecorder()
        camRec.start(liveCam, camCfg.cleanScreenCapture)
        webcamRecorderRef.current = camRec
      }
      setIsDockMinimized(true)
      setStatus('recording')
    } catch (err) {
      engine.dispose()
      setStatus('idle')
      setError(formatCaptureError(err))
    }
  }, [setError, setStatus])

  // Stage 1: Open OS window/screen picker immediately (no redundant modal, no pre-picker countdown)
  const handleStartClick = useCallback(async () => {
    if (status === 'selecting' || status === 'countdown') return
    setError(null)
    setClipSaved(false)
    setAudioEnhancement(DEFAULT_AUDIO_ENHANCEMENT)
    if (lastClip?.draftSessionId) {
      void discardRecordingDraft(lastClip.draftSessionId)
      removeRecoverableDraft(lastClip.draftSessionId)
    }
    setLastClip(null)
    setMicMuted(false)
    setElapsedMs(0)
    setStatus('selecting')

    const engine = engineRef.current ?? new LuminaRecorderEngine()
    engineRef.current = engine

    try {
      await engine.prepareCapture(options, {
        onExternalStop: () => {
          const curStatus = useRecorderStore.getState().status
          if (curStatus === 'countdown' || curStatus === 'selecting') {
            cancelPreparedCapture()
          } else if (curStatus === 'recording' || curStatus === 'paused') {
            void stopRecording()
          }
        },
        onError: (msg) => {
          dispatchToast(msg, 'warning', 4000)
        }
      })

      if (options.countdownSeconds <= 0) {
        await startPreparedRecording()
      } else {
        setStatus('countdown')
        setCountdownVal(options.countdownSeconds)
      }
    } catch (err) {
      engine.dispose()
      setStatus('idle')
      setError(formatCaptureError(err))
    }
  }, [
    cancelPreparedCapture,
    lastClip?.draftSessionId,
    options,
    removeRecoverableDraft,
    setElapsedMs,
    setError,
    setLastClip,
    setMicMuted,
    setStatus,
    startPreparedRecording,
    status,
    stopRecording
  ])

  // Stage 2: Drive transparent countdown AFTER permission is granted, then begin recording at 0
  useEffect(() => {
    if (status !== 'countdown') return
    if (countdownVal <= 0) {
      void startPreparedRecording()
      return
    }
    const timer = setTimeout(() => {
      setCountdownVal((prev) => prev - 1)
    }, 850)
    return () => clearTimeout(timer)
  }, [status, countdownVal, startPreparedRecording])

  // Update elapsed timer once per second
  useEffect(() => {
    if (status !== 'recording' && status !== 'paused') return
    const tick = () => {
      const engine = engineRef.current
      if (!engine) return
      setElapsedMs(engine.getElapsedMs())
    }
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [status, setElapsedMs])

  // Lightweight mic level meter polling only while unmuted and recording
  useEffect(() => {
    if (status !== 'recording' || !options.includeMic || isMicMuted) {
      setAudioLevel(0)
      return
    }
    const meterTimer = setInterval(() => {
      const engine = engineRef.current
      if (!engine) return
      const next = engine.getAudioLevel()
      setAudioLevel((prev) => {
        if (next === 0 && prev === 0) return prev
        if (Math.abs(next - prev) < 0.04) return prev
        return next
      })
    }, 240)
    return () => clearInterval(meterTimer)
  }, [status, options.includeMic, isMicMuted])

  // Listen for toggle shortcut / ActivityBar trigger
  useEffect(() => {
    const handleToggle = () => {
      toggleOpen()
    }
    window.addEventListener(TOGGLE_RECORDER_EVENT, handleToggle)
    return () => {
      window.removeEventListener(TOGGLE_RECORDER_EVENT, handleToggle)
    }
  }, [toggleOpen])

  // Clean up capture resources on unmount
  useEffect(() => {
    return () => {
      engineRef.current?.dispose()
      engineRef.current = null
      webcamRecorderRef.current?.dispose()
      webcamRecorderRef.current = null
    }
  }, [])

  const isLive = status === 'recording' || status === 'paused'

  const dismissCurrentClip = useCallback(
    (closePanel: boolean) => {
      // Explicit user close / new recording discards the draft cleanly so next launch
      // never mistakes an intentional close for a crash recovery.
      if (lastClip?.draftSessionId) {
        void discardRecordingDraft(lastClip.draftSessionId)
        removeRecoverableDraft(lastClip.draftSessionId)
      }
      setLastClip(null)
      setClipSaved(false)
      setSharedPlaybackSec(0)
      sharedPlaybackSecRef.current = 0
      setDidSwitchMode(false)
      if (closePanel) setIsStudioMaximized(false)
      setAudioEnhancement(DEFAULT_AUDIO_ENHANCEMENT)
      setMusicTrack((prev) => {
        if (prev?.url?.startsWith('blob:')) {
          try {
            URL.revokeObjectURL(prev.url)
          } catch {
            // Ignore revoke errors
          }
        }
        return null
      })
      if (closePanel) {
        setIsDockMinimized(false)
        setOpen(false)
        patchWebcam({ enabled: false }, false)
      }
    },
    [lastClip?.draftSessionId, patchWebcam, removeRecoverableDraft, setLastClip, setOpen]
  )

  // LIFO Escape handling: cancels countdown or closes recorder dock without exiting Zen Mode
  useEscapeKeyHandler(() => {
    if (status === 'countdown') {
      cancelPreparedCapture()
      return true
    }
    if (isOpen && !isLive && !lastClip && status !== 'selecting' && status !== 'saving') {
      setOpen(false)
      patchWebcam({ enabled: false }, false)
      return true
    }
    return false
  }, status === 'countdown' || (isOpen && !isLive && !lastClip && status !== 'selecting' && status !== 'saving'))

  const handleTogglePause = () => {
    const engine = engineRef.current
    if (!engine) return
    if (status === 'recording') {
      engine.pause()
      webcamRecorderRef.current?.pause()
      setStatus('paused')
    } else if (status === 'paused') {
      engine.resume()
      webcamRecorderRef.current?.resume()
      setStatus('recording')
    }
  }

  const handleToggleMicMute = () => {
    const nextMuted = !isMicMuted
    setMicMuted(nextMuted)
    engineRef.current?.setMicMuted(nextMuted)
  }

  const handleRecoverDraft = async (draft: RecordingDraftMeta) => {
    if (recoveringId) return
    setRecoveringId(draft.sessionId)
    setError(null)
    try {
      const clip = await loadDraftAsClip(draft)
      setClipSaved(false)
      setLastClip(clip)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load recovered recording.')
    } finally {
      setRecoveringId(null)
    }
  }

  const handleDiscardDraft = async (sessionId: string) => {
    await discardRecordingDraft(sessionId)
    removeRecoverableDraft(sessionId)
  }

  const showDock =
    (isOpen || isLive || status === 'saving') &&
    status !== 'countdown' &&
    !(lastClip && !isLive && status !== 'saving')

  const handleWebcamStreamChange = useCallback((stream: MediaStream | null) => {
    webcamStreamRef.current = stream
    // If the user enables the webcam mid-recording, start recording the webcam track too
    const state = useRecorderStore.getState()
    if (
      stream &&
      state.webcam.enabled &&
      (state.status === 'recording' || state.status === 'paused') &&
      !webcamRecorderRef.current
    ) {
      const camRec = new WebcamTrackRecorder()
      camRec.start(stream, state.webcam.cleanScreenCapture)
      if (state.status === 'paused') camRec.pause()
      webcamRecorderRef.current = camRec
    }
  }, [])

  const handleWebcamError = useCallback((msg: string) => {
    dispatchToast(msg, 'warning', 4000)
  }, [])

  const webcamDockClearance = !showDock
    ? 28
    : isDockMinimized || isLive || status === 'saving'
      ? 84
      : 248

  return (
    <>
      <LuminaKeystrokeOverlay active={status === 'recording' && options.showKeystrokes} />

      {webcam.enabled && (
        <Suspense fallback={null}>
          <LuminaWebcamBubble
            config={webcam}
            isRecording={isLive}
            suppressed={Boolean(lastClip && !isLive && status !== 'saving') || Boolean(shortsSource)}
            dockClearanceBottom={webcamDockClearance}
            onPatch={patchWebcam}
            onStreamChange={handleWebcamStreamChange}
            onError={handleWebcamError}
          />
        </Suspense>
      )}

      {status === 'countdown' && countdownVal > 0 &&
        (typeof document !== 'undefined'
          ? createPortal(
              <div
                className={`lumina-recorder-countdown${webcam.enabled ? ' is-above-webcam' : ''}`}
                onClick={cancelPreparedCapture}
                role="dialog"
                aria-label="Recording countdown"
                data-testid="lumina-recorder-countdown"
              >
                <div className="lumina-recorder-countdown-num">{countdownVal}</div>
                <span className="lumina-recorder-countdown-hint">Click or press Esc to cancel</span>
              </div>,
              document.body
            )
          : (
              <div
                className={`lumina-recorder-countdown${webcam.enabled ? ' is-above-webcam' : ''}`}
                onClick={cancelPreparedCapture}
                role="dialog"
                aria-label="Recording countdown"
                data-testid="lumina-recorder-countdown"
              >
                <div className="lumina-recorder-countdown-num">{countdownVal}</div>
                <span className="lumina-recorder-countdown-hint">Click or press Esc to cancel</span>
              </div>
            ))}

      {showDock && !isIdleMenuOpen &&
        createPortal(
          <div
            ref={dockRef}
            className={`lumina-recorder-dock${isDraggingDock ? ' is-dragging' : ''}`}
            style={{
              transform: `translate3d(calc(-50% + ${dockOffset.x}px), ${dockOffset.y}px, 0)`
            }}
            data-testid="lumina-recorder"
          >
          {status === 'saving' ? (
            <div
              className="lumina-recorder-panel"
              role="status"
              aria-live="polite"
              data-testid="lumina-recorder-processing"
            >
              <div className="lumina-recorder-header">
                <div className="lumina-recorder-title">
                  <Video size={14} />
                  <span>Finalizing…</span>
                </div>
                <span className="lumina-recorder-progress-pct">{processingPercent}%</span>
              </div>
              <div className="lumina-recorder-progress-track">
                <div
                  className="lumina-recorder-progress-fill"
                  style={{ width: `${Math.max(8, processingPercent)}%` }}
                />
              </div>
            </div>
          ) : isDockMinimized ? (
            <div
              className="lumina-recorder-mini-btn lumina-recorder-draggable"
              role="region"
              aria-label="Minimized recorder controls"
              onPointerDown={handleDockPointerDown}
              onDoubleClick={() => setIsDockMinimized(false)}
              title="Drag to move · Click to expand recorder"
            >
              <GripHorizontal size={12} className="lumina-recorder-grip" aria-hidden="true" />
              <button
                type="button"
                className="lumina-recorder-mini-expand"
                onClick={() => setIsDockMinimized(false)}
                aria-label="Expand recorder controls"
              >
                {isLive ? (
                  <>
                    <span
                      className={`lumina-recorder-dot${status === 'paused' ? ' is-paused' : ''}`}
                      aria-hidden="true"
                    />
                    <span className="lumina-recorder-timer">{formatDuration(elapsedMs)}</span>
                  </>
                ) : (
                  <>
                    <Video size={13} />
                    <span>Rec</span>
                  </>
                )}
              </button>
              {isLive && (
                <button
                  type="button"
                  className="lumina-recorder-icon-btn"
                  onClick={() => void stopRecording()}
                  title="Stop recording"
                  aria-label="Stop recording"
                  style={{ width: 22, height: 22 }}
                >
                  <Square size={10} fill="currentColor" />
                </button>
              )}
            </div>
          ) : isLive ? (
            <div
              className="lumina-recorder-live-bar lumina-recorder-draggable"
              role="region"
              aria-label="Recording controls"
              onPointerDown={handleDockPointerDown}
              onDoubleClick={() => setDockOffset({ x: 0, y: 0 })}
              title="Drag to move · Double-click to center"
            >
              <GripHorizontal size={13} className="lumina-recorder-grip" aria-hidden="true" />
              <span
                className={`lumina-recorder-dot${status === 'paused' ? ' is-paused' : ''}`}
                aria-hidden="true"
              />
              <span className="lumina-recorder-timer">{formatDuration(elapsedMs)}</span>

              {options.includeMic && (
                <div className="lumina-recorder-meter" aria-label="Microphone level">
                  {[0.35, 0.7, 1, 0.65].map((weight, idx) => (
                    <span
                      key={idx}
                      className="lumina-recorder-meter-bar"
                      style={{
                        height: `${Math.max(3, Math.round(audioLevel * weight * 14))}px`
                      }}
                    />
                  ))}
                </div>
              )}

              <span className="lumina-recorder-divider" aria-hidden="true" />

              {options.includeMic && (
                <button
                  type="button"
                  className="lumina-recorder-icon-btn"
                  onClick={handleToggleMicMute}
                  title={isMicMuted ? 'Unmute microphone' : 'Mute microphone'}
                  aria-label={isMicMuted ? 'Unmute microphone' : 'Mute microphone'}
                >
                  {isMicMuted ? <MicOff size={14} /> : <Mic size={14} />}
                </button>
              )}

              <button
                type="button"
                className={`lumina-recorder-icon-btn${webcam.enabled ? ' is-accent' : ''}`}
                onClick={() => patchWebcam({ enabled: !webcam.enabled })}
                title={webcam.enabled ? 'Turn off webcam' : 'Turn on webcam'}
                aria-label={webcam.enabled ? 'Turn off webcam' : 'Turn on webcam'}
              >
                {webcam.enabled ? <Camera size={14} /> : <CameraOff size={14} />}
              </button>

              <button
                type="button"
                className="lumina-recorder-icon-btn"
                onClick={handleTogglePause}
                title={status === 'paused' ? 'Resume recording' : 'Pause recording'}
                aria-label={status === 'paused' ? 'Resume recording' : 'Pause recording'}
              >
                {status === 'paused' ? <Play size={14} /> : <Pause size={14} />}
              </button>

              <button
                type="button"
                className="lumina-recorder-icon-btn"
                onClick={() => setIsDockMinimized(true)}
                title="Minimize to small button"
                aria-label="Minimize recorder bar"
              >
                <span style={{ fontSize: 13, lineHeight: 1 }}>—</span>
              </button>

              <button
                type="button"
                className="lumina-recorder-stop-btn"
                onClick={() => void stopRecording()}
                aria-label="Stop recording"
              >
                <Square size={11} fill="currentColor" />
                <span>{t('recorder.stop')}</span>
              </button>
            </div>
          ) : null}
          </div>,
          document.body
        )}

      {isIdleMenuOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            className="lumina-recorder-menu"
            style={{ top: `${menuCoords.top}px`, left: `${menuCoords.left}px` }}
            role="region"
            aria-label="Brinsharp Studio Recorder"
            data-testid="lumina-recorder"
          >
            <div className="lumina-recorder-menu-head">
              <div className="lumina-recorder-title">
                <Video size={13} />
                <span>{t('recorder.title')}</span>
              </div>
              <div className="lumina-recorder-header-actions">
                <button
                  type="button"
                  className="lumina-recorder-header-btn"
                  onClick={() => videoFileInputRef.current?.click()}
                  disabled={status === 'selecting'}
                  data-lumina-tooltip="Open video in Studio (add music, trim, 9:16)"
                  aria-label="Open saved video in Shorts Studio"
                >
                  <Smartphone size={13} />
                </button>
                <button
                  type="button"
                  className="lumina-recorder-header-btn"
                  onClick={() => {
                    setOpen(false)
                    patchWebcam({ enabled: false }, false)
                  }}
                  aria-label="Close recorder"
                  data-lumina-tooltip="Close"
                >
                  <X size={13} />
                </button>
              </div>
            </div>

            <div className="lumina-recorder-menu-body">
              {error && <div className="lumina-recorder-error">{error}</div>}

              {recoverableDrafts.length > 0 && (
                <div
                  className="lumina-recorder-recovery-card"
                  data-testid="lumina-recorder-recovery"
                >
                  <div className="lumina-recorder-recovery-info">
                    <ShieldCheck size={14} />
                    <div>
                      <strong>Unsaved recording recovered</strong>
                      <span>
                        {formatDuration(recoverableDrafts[0].durationMs)} ·{' '}
                        {formatBytes(recoverableDrafts[0].sizeBytes)}
                      </span>
                    </div>
                  </div>
                  <div className="lumina-recorder-recovery-actions">
                    <button
                      type="button"
                      className="lumina-recorder-save-btn"
                      style={{ height: '24px', fontSize: '11px', padding: '0 8px' }}
                      onClick={() => void handleRecoverDraft(recoverableDrafts[0])}
                      disabled={Boolean(recoveringId)}
                    >
                      {recoveringId === recoverableDrafts[0].sessionId ? 'Loading…' : 'Recover'}
                    </button>
                    <button
                      type="button"
                      className="lumina-recorder-icon-btn"
                      style={{ width: 24, height: 24 }}
                      onClick={() => void handleDiscardDraft(recoverableDrafts[0].sessionId)}
                      data-lumina-tooltip="Discard recovered draft"
                      aria-label="Discard recovered draft"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              )}

              <div className="lumina-recorder-options">
                <button
                  type="button"
                  className={`lumina-recorder-chip${options.includeMic ? ' is-active' : ''}`}
                  onClick={() => patchOptions({ includeMic: !options.includeMic })}
                  aria-pressed={options.includeMic}
                >
                  {options.includeMic ? <Mic size={13} /> : <MicOff size={13} />}
                  <span>Voice Mic</span>
                </button>

                <button
                  type="button"
                  className={`lumina-recorder-chip${options.includeSystemAudio ? ' is-active' : ''}`}
                  onClick={() =>
                    patchOptions({ includeSystemAudio: !options.includeSystemAudio })
                  }
                  aria-pressed={options.includeSystemAudio}
                >
                  <Volume2 size={13} />
                  <span>App Audio</span>
                </button>

                <button
                  type="button"
                  className={`lumina-recorder-chip${options.showKeystrokes ? ' is-active' : ''}`}
                  onClick={() => patchOptions({ showKeystrokes: !options.showKeystrokes })}
                  aria-pressed={options.showKeystrokes}
                >
                  <Keyboard size={13} />
                  <span>Keystrokes</span>
                </button>

                <button
                  type="button"
                  className={`lumina-recorder-chip${webcam.enabled ? ' is-active' : ''}`}
                  onClick={() => patchWebcam({ enabled: !webcam.enabled })}
                  aria-pressed={webcam.enabled}
                >
                  {webcam.enabled ? <Camera size={13} /> : <CameraOff size={13} />}
                  <span>{t('recorder.webcam')}</span>
                </button>
              </div>

              <div className="lumina-recorder-menu-sep" />

              <div className="lumina-recorder-quality-row">
                <span>Quality</span>
                <div
                  className="lumina-recorder-quality-pills"
                  role="group"
                  aria-label="Video quality"
                >
                  {QUALITY_OPTIONS.map((q) => (
                    <button
                      key={q.value}
                      type="button"
                      className={`lumina-recorder-quality-btn${options.quality === q.value ? ' is-active' : ''}`}
                      onClick={() => patchOptions({ quality: q.value })}
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="lumina-recorder-dual-row">
                <div className="lumina-recorder-quality-row">
                  <span>FPS</span>
                  <div className="lumina-recorder-quality-pills" role="group" aria-label="Frame rate">
                    {FPS_OPTIONS.map((fps) => (
                      <button
                        key={fps}
                        type="button"
                        className={`lumina-recorder-quality-btn${options.fps === fps ? ' is-active' : ''}`}
                        onClick={() => patchOptions({ fps })}
                      >
                        {fps}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="lumina-recorder-quality-row">
                  <span>Timer</span>
                  <div className="lumina-recorder-quality-pills" role="group" aria-label="Countdown timer">
                    {TIMER_OPTIONS.map((t) => (
                      <button
                        key={t.value}
                        type="button"
                        className={`lumina-recorder-quality-btn${options.countdownSeconds === t.value ? ' is-active' : ''}`}
                        onClick={() => patchOptions({ countdownSeconds: t.value })}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <button
                type="button"
                className="lumina-recorder-start-btn"
                onClick={() => void handleStartClick()}
                disabled={status === 'selecting'}
              >
                <Video size={14} />
                <span>{status === 'selecting' ? 'Choose Window…' : t('recorder.start')}</span>
              </button>

              <input
                ref={videoFileInputRef}
                type="file"
                accept="video/*"
                onChange={handleImportVideoForShort}
                style={{ display: 'none' }}
                aria-hidden="true"
              />
            </div>
          </div>,
          document.body
        )}

      {/* Shared persistent portal backdrop — zero flash/hide when switching Full Video ⇄ Short Studio */}
      {((lastClip && !isLive && status !== 'saving') || Boolean(shortsSource)) &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="lumina-shorts-backdrop"
            onClick={() => {
              if (shortsSource) {
                setDidSwitchMode(false)
                setIsStudioMaximized(false)
                closeShortsStudio()
              } else {
                dismissCurrentClip(true)
              }
            }}
          >
            {lastClip && !isLive && status !== 'saving' && !shortsSource && (
              <Suspense fallback={null}>
                <LuminaRecordingReviewModal
                  clip={lastClip}
                  clipSaved={clipSaved}
                  audioEnhancement={audioEnhancement}
                  onChangeAudioEnhancement={setAudioEnhancement}
                  musicTrack={musicTrack}
                  onChangeMusicTrack={setMusicTrack}
                  initialTimeSec={sharedPlaybackSec}
                  onTimeChange={handleSharedTimeChange}
                  suppressEntrance={didSwitchMode}
                  isMaximized={isStudioMaximized}
                  onToggleMaximized={() => setIsStudioMaximized((v) => !v)}
                  embedded
                  onSaved={(path) => {
                    setClipSaved(true)
                    if (lastClip.draftSessionId) {
                      void discardRecordingDraft(lastClip.draftSessionId)
                      removeRecoverableDraft(lastClip.draftSessionId)
                    }
                    dispatchToast(`Saved recording to ${path}`, 'success', 4500)
                  }}
                  onOpenShorts={() => {
                    if (!lastClip.url) return
                    shortsOwnsUrlRef.current = false
                    setSharedPlaybackSec(sharedPlaybackSecRef.current)
                    setDidSwitchMode(true)
                    setShortsSource({
                      url: lastClip.url,
                      filename: lastClip.filename,
                      durationMs: lastClip.durationMs,
                      draftSessionId: lastClip.draftSessionId,
                      telemetry: lastClip.telemetry,
                      webcamTrack: lastClip.webcamTrack
                    })
                  }}
                  onNewRecording={() => dismissCurrentClip(false)}
                  onClose={() => dismissCurrentClip(true)}
                />
              </Suspense>
            )}

            {shortsSource && (
              <Suspense fallback={null}>
                <LuminaShortsStudioModal
                  source={shortsSource}
                  audioEnhancement={audioEnhancement}
                  onChangeAudioEnhancement={setAudioEnhancement}
                  musicTrack={musicTrack}
                  onChangeMusicTrack={setMusicTrack}
                  initialTimeSec={sharedPlaybackSec}
                  onTimeChange={handleSharedTimeChange}
                  suppressEntrance={didSwitchMode}
                  isMaximized={isStudioMaximized}
                  onToggleMaximized={() => setIsStudioMaximized((v) => !v)}
                  embedded
                  onBackToReview={
                    lastClip
                      ? () => {
                          setSharedPlaybackSec(sharedPlaybackSecRef.current)
                          setDidSwitchMode(true)
                          closeShortsStudio()
                        }
                      : undefined
                  }
                  onClose={() => {
                    setDidSwitchMode(false)
                    setIsStudioMaximized(false)
                    closeShortsStudio()
                  }}
                  onExported={(path, engine) => {
                    dispatchToast(
                      `Exported 9:16 Short (${engine === 'ffmpeg' ? 'FFmpeg MP4' : '1080×1920'}) to ${path}`,
                      'success',
                      5000
                    )
                    setDidSwitchMode(false)
                    setIsStudioMaximized(false)
                    closeShortsStudio()
                  }}
                />
              </Suspense>
            )}
          </div>,
          document.body
        )}
    </>
  )
}

export default LuminaRecordingDock
