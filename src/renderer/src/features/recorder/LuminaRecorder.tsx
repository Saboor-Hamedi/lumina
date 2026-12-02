import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  Download,
  HardDrive,
  Image as ImageIcon,
  Keyboard,
  Mic,
  MicOff,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Square,
  Trash2,
  Video,
  Volume2,
  X
} from 'lucide-react'
import {
  APP_BACKDROP_STUDIO_EVENT,
  normalizeBackdropSettings,
  type StudioBackdropOverride
} from '../backdrop'
import { useSettingsStore } from '../../core/store/SettingStore'
import { useEscapeKeyHandler } from '../../core/shortcuts/useKeyboardShortcuts'
import { KeystrokeOverlay } from './KeystrokeOverlay'
import { ShortsStudioModal, type ShortsStudioSource } from './ShortsStudioModal'
import {
  LuminaRecorderEngine,
  discardRecordingDraft,
  listRecoverableDrafts,
  loadDraftAsClip,
  saveRecordedClipWithPicker,
  type SaveProgressInfo
} from './utils/recorderEngine'
import { TOGGLE_RECORDER_EVENT, useRecorderStore } from './utils/recorderStore'
import {
  formatBytes,
  formatDuration,
  type RecorderQuality,
  type RecordingDraftMeta
} from './utils/recorderTypes'
import './css/recorder.css'

const QUALITY_OPTIONS: readonly { value: RecorderQuality; label: string }[] = [
  { value: '1080p', label: '1080p' },
  { value: '1440p', label: '1440p' },
  { value: 'source', label: 'Native' }
]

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
      return 'Screen recording permission denied. Enable Lumina under macOS System Settings → Privacy & Security → Screen Recording.'
    }
    if (isLinux) {
      return 'Screen capture was cancelled or blocked by the desktop portal (PipeWire/XDG Desktop Portal).'
    }
    return 'Screen capture permission was cancelled.'
  }
  return err instanceof Error ? err.message : 'Unable to start screen recording.'
}

export const LuminaRecorder: React.FC = () => {
  const isOpen = useRecorderStore((s) => s.isOpen)
  const status = useRecorderStore((s) => s.status)
  const elapsedMs = useRecorderStore((s) => s.elapsedMs)
  const isMicMuted = useRecorderStore((s) => s.isMicMuted)
  const options = useRecorderStore((s) => s.options)
  const lastClip = useRecorderStore((s) => s.lastClip)
  const recoverableDrafts = useRecorderStore((s) => s.recoverableDrafts)
  const error = useRecorderStore((s) => s.error)

  const setOpen = useRecorderStore((s) => s.setOpen)
  const toggleOpen = useRecorderStore((s) => s.toggleOpen)
  const setStatus = useRecorderStore((s) => s.setStatus)
  const setElapsedMs = useRecorderStore((s) => s.setElapsedMs)
  const setMicMuted = useRecorderStore((s) => s.setMicMuted)
  const patchOptions = useRecorderStore((s) => s.patchOptions)
  const setLastClip = useRecorderStore((s) => s.setLastClip)
  const setRecoverableDrafts = useRecorderStore((s) => s.setRecoverableDrafts)
  const removeRecoverableDraft = useRecorderStore((s) => s.removeRecoverableDraft)
  const setError = useRecorderStore((s) => s.setError)

  const engineRef = useRef<LuminaRecorderEngine | null>(null)
  const videoFileInputRef = useRef<HTMLInputElement | null>(null)
  const shortsOwnsUrlRef = useRef<boolean>(false)
  const [countdownVal, setCountdownVal] = useState<number>(0)
  const [audioLevel, setAudioLevel] = useState<number>(0)
  const [processingPercent, setProcessingPercent] = useState<number>(0)
  const [saveProgress, setSaveProgress] = useState<SaveProgressInfo | null>(null)
  const [clipSaved, setClipSaved] = useState<boolean>(false)
  const [recoveringId, setRecoveringId] = useState<string | null>(null)
  const [shortsSource, setShortsSource] = useState<ShortsStudioSource | null>(null)
  const rawBackdrop = useSettingsStore((s) => s.settings?.appBackdrop)
  const backdropConfig = normalizeBackdropSettings(rawBackdrop)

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
    setShortsSource({
      url,
      filename: file.name
    })
  }

  const setStudioBackdropOverride = useCallback((mode: StudioBackdropOverride) => {
    window.dispatchEvent(new CustomEvent(APP_BACKDROP_STUDIO_EVENT, { detail: { mode } }))
  }, [])

  // Coordinate a single backdrop stage between App Backdrop and Studio Recorder (never duplicates)
  useEffect(() => {
    const recorderEngaged =
      isOpen ||
      status === 'selecting' ||
      status === 'countdown' ||
      status === 'recording' ||
      status === 'paused'
    if (!recorderEngaged) {
      setStudioBackdropOverride(null)
      return
    }
    if (options.studioBackdrop) {
      setStudioBackdropOverride(backdropConfig.enabled ? null : 'force-on')
    } else {
      setStudioBackdropOverride(backdropConfig.enabled ? 'force-off' : null)
    }
  }, [backdropConfig.enabled, isOpen, options.studioBackdrop, setStudioBackdropOverride, status])

  // Check for crash-recovered or unsaved recording drafts on startup
  useEffect(() => {
    let cancelled = false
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
    return () => {
      cancelled = true
    }
  }, [setRecoverableDrafts])

  const cancelPreparedCapture = useCallback(() => {
    engineRef.current?.dispose()
    setCountdownVal(0)
    setStatus('idle')
    setStudioBackdropOverride(null)
  }, [setStatus, setStudioBackdropOverride])

  const stopRecording = useCallback(async () => {
    const engine = engineRef.current
    if (!engine) {
      setStatus('idle')
      setStudioBackdropOverride(null)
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

      const clip = await engine.stop()
      clearInterval(progressTimer)
      setProcessingPercent(100)
      setStudioBackdropOverride(null)
      setAudioLevel(0)

      if (clip) {
        setClipSaved(false)
        setLastClip(clip)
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
      setStudioBackdropOverride(null)
      setStatus('idle')
      setError(err instanceof Error ? err.message : 'Failed to process recording.')
    } finally {
      setProcessingPercent(0)
    }
  }, [setError, setLastClip, setOpen, setStatus, setStudioBackdropOverride])

  const startPreparedRecording = useCallback(async () => {
    const engine = engineRef.current
    if (!engine || !engine.isPrepared()) {
      setStatus('idle')
      return
    }
    try {
      await engine.beginRecording()
      setStatus('recording')
    } catch (err) {
      engine.dispose()
      setStudioBackdropOverride(null)
      setStatus('idle')
      setError(formatCaptureError(err))
    }
  }, [setError, setStatus, setStudioBackdropOverride])

  // Stage 1: Open OS window/screen picker immediately (no redundant modal, no pre-picker countdown)
  const handleStartClick = useCallback(async () => {
    if (status === 'selecting' || status === 'countdown') return
    setError(null)
    setClipSaved(false)
    if (lastClip?.draftSessionId) {
      void discardRecordingDraft(lastClip.draftSessionId)
      removeRecoverableDraft(lastClip.draftSessionId)
    }
    setLastClip(null)
    setMicMuted(false)
    setElapsedMs(0)
    setStatus('selecting')

    if (options.studioBackdrop && !backdropConfig.enabled) {
      setStudioBackdropOverride('force-on')
    } else if (!options.studioBackdrop && backdropConfig.enabled) {
      setStudioBackdropOverride('force-off')
    }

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
      setStudioBackdropOverride(null)
      setStatus('idle')
      setError(formatCaptureError(err))
    }
  }, [
    backdropConfig.enabled,
    cancelPreparedCapture,
    lastClip?.draftSessionId,
    options,
    removeRecoverableDraft,
    setElapsedMs,
    setError,
    setLastClip,
    setMicMuted,
    setStatus,
    setStudioBackdropOverride,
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
      setAudioLevel(engine.getAudioLevel())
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
      setStudioBackdropOverride(null)
    }
  }, [setStudioBackdropOverride])

  const isLive = status === 'recording' || status === 'paused'

  const dismissCurrentClip = useCallback(
    (closePanel: boolean) => {
      if (lastClip?.draftSessionId && clipSaved) {
        void discardRecordingDraft(lastClip.draftSessionId)
        removeRecoverableDraft(lastClip.draftSessionId)
      }
      setLastClip(null)
      setClipSaved(false)
      if (closePanel) setOpen(false)
    },
    [clipSaved, lastClip?.draftSessionId, removeRecoverableDraft, setLastClip, setOpen]
  )

  // LIFO Escape handling: cancels countdown or closes recorder modal without exiting Zen Mode
  useEscapeKeyHandler(() => {
    if (status === 'countdown') {
      cancelPreparedCapture()
      return true
    }
    if (isOpen && !isLive && status !== 'selecting' && status !== 'saving') {
      if (lastClip) {
        dismissCurrentClip(true)
      } else {
        setOpen(false)
      }
      return true
    }
    return false
  }, status === 'countdown' || (isOpen && !isLive && status !== 'selecting' && status !== 'saving'))

  const handleTogglePause = () => {
    const engine = engineRef.current
    if (!engine) return
    if (status === 'recording') {
      engine.pause()
      setStatus('paused')
    } else if (status === 'paused') {
      engine.resume()
      setStatus('recording')
    }
  }

  const handleToggleMicMute = () => {
    const nextMuted = !isMicMuted
    setMicMuted(nextMuted)
    engineRef.current?.setMicMuted(nextMuted)
  }

  const handleSaveClip = async () => {
    if (!lastClip || saveProgress) return
    setError(null)
    setSaveProgress({ percent: 0, writtenBytes: 0, totalBytes: lastClip.sizeBytes })
    try {
      const result = await saveRecordedClipWithPicker(lastClip, (info) => {
        setSaveProgress(info)
      })
      if (result.status === 'saved') {
        setClipSaved(true)
        if (lastClip.draftSessionId) {
          void discardRecordingDraft(lastClip.draftSessionId)
          removeRecoverableDraft(lastClip.draftSessionId)
        }
        dispatchToast(`Saved recording to ${result.path}`, 'success', 4500)
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save recording.'
      setError(msg)
      dispatchToast(msg, 'error', 5000)
    } finally {
      setSaveProgress(null)
    }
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

  // Fallback seekbar guard if a browser codec still reports Infinity duration
  const handlePreviewMetadata = (e: React.SyntheticEvent<HTMLVideoElement>) => {
    const video = e.currentTarget
    if (video.duration === Infinity || Number.isNaN(video.duration)) {
      const restore = () => {
        video.removeEventListener('timeupdate', restore)
        video.currentTime = 0
      }
      video.addEventListener('timeupdate', restore)
      video.currentTime = 1e101
    }
  }

  const showDock = (isOpen || isLive || status === 'saving') && status !== 'countdown'

  return (
    <>
      <KeystrokeOverlay active={status === 'recording' && options.showKeystrokes} />

      {status === 'countdown' && countdownVal > 0 && (
        <div
          className="lumina-recorder-countdown"
          onClick={cancelPreparedCapture}
          role="dialog"
          aria-label="Recording countdown"
          data-testid="lumina-recorder-countdown"
        >
          <div className="lumina-recorder-countdown-num">{countdownVal}</div>
          <span className="lumina-recorder-countdown-hint">Click or press Esc to cancel</span>
        </div>
      )}

      {showDock && (
        <div className="lumina-recorder-dock" data-testid="lumina-recorder">
          {status === 'saving' ? (
            <div
              className="lumina-recorder-panel"
              role="status"
              aria-live="polite"
              data-testid="lumina-recorder-processing"
            >
              <div className="lumina-recorder-header">
                <div className="lumina-recorder-title">
                  <Video size={15} />
                  <span>Finalizing Recording…</span>
                </div>
                <span className="lumina-recorder-progress-pct">{processingPercent}%</span>
              </div>
              <div className="lumina-recorder-progress-track">
                <div
                  className="lumina-recorder-progress-fill"
                  style={{ width: `${Math.max(8, processingPercent)}%` }}
                />
              </div>
              <p className="lumina-recorder-confirm-text">
                Flushing disk stream and indexing video duration for smooth seeking.
              </p>
            </div>
          ) : isLive ? (
            <div className="lumina-recorder-live-bar" role="region" aria-label="Recording controls">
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
                  {isMicMuted ? <MicOff size={15} /> : <Mic size={15} />}
                </button>
              )}

              <button
                type="button"
                className="lumina-recorder-icon-btn"
                onClick={handleTogglePause}
                title={status === 'paused' ? 'Resume recording' : 'Pause recording'}
                aria-label={status === 'paused' ? 'Resume recording' : 'Pause recording'}
              >
                {status === 'paused' ? <Play size={15} /> : <Pause size={15} />}
              </button>

              <button
                type="button"
                className="lumina-recorder-stop-btn"
                onClick={() => void stopRecording()}
                aria-label="Stop recording"
              >
                <Square size={12} fill="currentColor" />
                <span>Stop</span>
              </button>
            </div>
          ) : lastClip ? (
            <div className="lumina-recorder-preview" role="region" aria-label="Recording preview">
              <div className="lumina-recorder-header">
                <div className="lumina-recorder-title">
                  <Video size={15} />
                  <span>{lastClip.recovered ? 'Recovered Recording' : 'Recording Complete'}</span>
                  {lastClip.draftSessionId && (
                    <span className="lumina-recorder-badge" title="Streamed live to disk">
                      Crash-safe
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  className="lumina-recorder-icon-btn"
                  onClick={() => dismissCurrentClip(true)}
                  aria-label="Close recorder"
                >
                  <X size={15} />
                </button>
              </div>

              {lastClip.url ? (
                <video
                  className="lumina-recorder-video"
                  src={lastClip.url}
                  controls
                  preload="metadata"
                  onLoadedMetadata={handlePreviewMetadata}
                />
              ) : (
                <div className="lumina-recorder-disk-placeholder">
                  <HardDrive size={20} />
                  <div>
                    <strong>Saved to Disk Draft</strong>
                    <p>
                      Large recording ({formatBytes(lastClip.sizeBytes)}) is stored safely on disk
                      to keep memory low. Click Save Video to export instantly.
                    </p>
                  </div>
                </div>
              )}

              <div className="lumina-recorder-preview-meta">
                <span>{lastClip.filename}</span>
                <span>
                  {formatDuration(lastClip.durationMs)} · {formatBytes(lastClip.sizeBytes)}
                </span>
              </div>

              {error && <div className="lumina-recorder-error">{error}</div>}

              {saveProgress && (
                <div
                  className="lumina-recorder-save-progress"
                  data-testid="lumina-recorder-save-progress"
                >
                  <div className="lumina-recorder-preview-meta">
                    <span>Saving video…</span>
                    <span>
                      {saveProgress.percent}% · {formatBytes(saveProgress.writtenBytes)} /{' '}
                      {formatBytes(saveProgress.totalBytes)}
                    </span>
                  </div>
                  <div className="lumina-recorder-progress-track">
                    <div
                      className="lumina-recorder-progress-fill"
                      style={{ width: `${Math.max(4, saveProgress.percent)}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="lumina-recorder-preview-actions">
                <button
                  type="button"
                  className="lumina-recorder-save-btn"
                  onClick={() => void handleSaveClip()}
                  disabled={Boolean(saveProgress)}
                >
                  <Download size={14} />
                  <span>
                    {saveProgress
                      ? `Saving ${saveProgress.percent}%…`
                      : clipSaved
                        ? 'Save Another Copy…'
                        : 'Save Video…'}
                  </span>
                </button>
                {lastClip.url && (
                  <button
                    type="button"
                    className="lumina-recorder-secondary-btn"
                    onClick={() => {
                      shortsOwnsUrlRef.current = false
                      setShortsSource({
                        url: lastClip.url!,
                        filename: lastClip.filename,
                        durationMs: lastClip.durationMs,
                        draftSessionId: lastClip.draftSessionId
                      })
                    }}
                    disabled={Boolean(saveProgress)}
                    title="Convert to 9:16 Vertical Short for TikTok / YouTube Shorts"
                  >
                    <Smartphone size={13} />
                    <span>9:16 Short</span>
                  </button>
                )}
                <button
                  type="button"
                  className="lumina-recorder-secondary-btn"
                  onClick={() => dismissCurrentClip(false)}
                  disabled={Boolean(saveProgress)}
                >
                  <RotateCcw size={13} />
                  <span>New</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="lumina-recorder-panel" role="region" aria-label="Lumina Studio Recorder">
              <div className="lumina-recorder-header">
                <div className="lumina-recorder-title">
                  <Video size={15} />
                  <span>Lumina Recorder</span>
                  <span className="lumina-recorder-badge">Studio</span>
                </div>
                <div className="lumina-shorts-header-actions">
                  <button
                    type="button"
                    className="lumina-recorder-icon-btn"
                    onClick={() => videoFileInputRef.current?.click()}
                    disabled={status === 'selecting'}
                    title="Open saved video in 9:16 Shorts Studio"
                    aria-label="Open saved video in Shorts Studio"
                  >
                    <Smartphone size={14} />
                  </button>
                  <button
                    type="button"
                    className="lumina-recorder-icon-btn"
                    onClick={() => setOpen(false)}
                    aria-label="Close recorder"
                  >
                    <X size={15} />
                  </button>
                </div>
              </div>

              {error && <div className="lumina-recorder-error">{error}</div>}

              {recoverableDrafts.length > 0 && (
                <div
                  className="lumina-recorder-recovery-card"
                  data-testid="lumina-recorder-recovery"
                >
                  <div className="lumina-recorder-recovery-info">
                    <ShieldCheck size={15} />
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
                      style={{ height: '28px', fontSize: '11.5px' }}
                      onClick={() => void handleRecoverDraft(recoverableDrafts[0])}
                      disabled={Boolean(recoveringId)}
                    >
                      {recoveringId === recoverableDrafts[0].sessionId ? 'Loading…' : 'Recover'}
                    </button>
                    <button
                      type="button"
                      className="lumina-recorder-icon-btn"
                      onClick={() => void handleDiscardDraft(recoverableDrafts[0].sessionId)}
                      title="Discard recovered draft"
                      aria-label="Discard recovered draft"
                    >
                      <Trash2 size={14} />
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
                  {options.includeMic ? <Mic size={14} /> : <MicOff size={14} />}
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
                  <Volume2 size={14} />
                  <span>App Audio</span>
                </button>

                <button
                  type="button"
                  className={`lumina-recorder-chip${options.studioBackdrop ? ' is-active' : ''}`}
                  onClick={() => patchOptions({ studioBackdrop: !options.studioBackdrop })}
                  aria-pressed={options.studioBackdrop}
                >
                  <ImageIcon size={14} />
                  <span>Backdrop Frame</span>
                </button>

                <button
                  type="button"
                  className={`lumina-recorder-chip${options.showKeystrokes ? ' is-active' : ''}`}
                  onClick={() => patchOptions({ showKeystrokes: !options.showKeystrokes })}
                  aria-pressed={options.showKeystrokes}
                >
                  <Keyboard size={14} />
                  <span>Keystrokes</span>
                </button>
              </div>

              <div className="lumina-recorder-quality-row">
                <span>Video Quality</span>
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

              <button
                type="button"
                className="lumina-recorder-start-btn"
                onClick={() => void handleStartClick()}
                disabled={status === 'selecting'}
              >
                <Video size={15} />
                <span>{status === 'selecting' ? 'Choose Window to Record…' : 'Start Recording'}</span>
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
          )}
        </div>
      )}

      {shortsSource && (
        <ShortsStudioModal
          source={shortsSource}
          onClose={closeShortsStudio}
          onExported={(path, engine) => {
            dispatchToast(
              `Exported 9:16 Short (${engine === 'ffmpeg' ? 'FFmpeg MP4' : '1080×1920'}) to ${path}`,
              'success',
              5000
            )
            closeShortsStudio()
          }}
        />
      )}
    </>
  )
}

export default LuminaRecorder
