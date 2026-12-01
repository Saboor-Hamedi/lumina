import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  Download,
  Image as ImageIcon,
  Keyboard,
  Mic,
  MicOff,
  Pause,
  Play,
  RotateCcw,
  Square,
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
import {
  LuminaRecorderEngine,
  saveRecordedClipWithPicker,
  type SaveProgressInfo
} from './utils/recorderEngine'
import { TOGGLE_RECORDER_EVENT, useRecorderStore } from './utils/recorderStore'
import {
  formatBytes,
  formatDuration,
  type RecorderQuality
} from './utils/recorderTypes'
import './css/recorder.css'

const QUALITY_OPTIONS: readonly { value: RecorderQuality; label: string }[] = [
  { value: '1080p', label: '1080p' },
  { value: '1440p', label: '1440p' },
  { value: 'source', label: 'Native' }
]

export const LuminaRecorder: React.FC = () => {
  const isOpen = useRecorderStore((s) => s.isOpen)
  const status = useRecorderStore((s) => s.status)
  const elapsedMs = useRecorderStore((s) => s.elapsedMs)
  const isMicMuted = useRecorderStore((s) => s.isMicMuted)
  const options = useRecorderStore((s) => s.options)
  const lastClip = useRecorderStore((s) => s.lastClip)
  const error = useRecorderStore((s) => s.error)

  const setOpen = useRecorderStore((s) => s.setOpen)
  const toggleOpen = useRecorderStore((s) => s.toggleOpen)
  const setStatus = useRecorderStore((s) => s.setStatus)
  const setElapsedMs = useRecorderStore((s) => s.setElapsedMs)
  const setMicMuted = useRecorderStore((s) => s.setMicMuted)
  const patchOptions = useRecorderStore((s) => s.patchOptions)
  const setLastClip = useRecorderStore((s) => s.setLastClip)
  const setError = useRecorderStore((s) => s.setError)

  const engineRef = useRef<LuminaRecorderEngine | null>(null)
  const [countdownVal, setCountdownVal] = useState<number>(0)
  const [audioLevel, setAudioLevel] = useState<number>(0)
  const [showPermissionPrompt, setShowPermissionPrompt] = useState<boolean>(false)
  const [processingPercent, setProcessingPercent] = useState<number>(0)
  const [saveProgress, setSaveProgress] = useState<SaveProgressInfo | null>(null)
  const rawBackdrop = useSettingsStore((s) => s.settings?.appBackdrop)
  const backdropConfig = normalizeBackdropSettings(rawBackdrop)

  const setStudioBackdropOverride = useCallback((mode: StudioBackdropOverride) => {
    window.dispatchEvent(new CustomEvent(APP_BACKDROP_STUDIO_EVENT, { detail: { mode } }))
  }, [])

  // Coordinate a single backdrop stage between App Backdrop and Studio Recorder (never duplicates):
  // - If App Backdrop is already enabled and studioBackdrop is ON -> reuse it directly (mode: null).
  // - If App Backdrop is off and studioBackdrop is ON -> temporarily force-on while open/recording.
  // - If App Backdrop is on and studioBackdrop is OFF -> temporarily force-off while open/recording.
  // - When recorder is closed & idle -> restore normal App Backdrop setting (mode: null).
  useEffect(() => {
    const recorderEngaged =
      isOpen || status === 'countdown' || status === 'recording' || status === 'paused'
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

  const stopRecording = useCallback(async () => {
    const engine = engineRef.current
    if (!engine) {
      setStatus('idle')
      setStudioBackdropOverride(null)
      return
    }
    setStatus('saving')
    setOpen(true)
    setProcessingPercent(18)

    // Smooth visual progress while MediaRecorder flushes buffered tracks for long recordings
    const progressTimer = setInterval(() => {
      setProcessingPercent((prev) => (prev < 88 ? prev + 6 : prev))
    }, 180)

    try {
      // Yield one frame so the Processing UI paints immediately before blob finalization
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
        setLastClip(clip)
        setStatus('idle')
        setOpen(true)
        window.dispatchEvent(
          new CustomEvent('show-toast', {
            detail: {
              message: `Recording ready (${formatDuration(clip.durationMs)} · ${formatBytes(clip.sizeBytes)})`,
              type: 'success',
              duration: 4000
            }
          })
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

  const beginCapture = useCallback(async () => {
    setError(null)
    setLastClip(null)
    setMicMuted(false)
    setElapsedMs(0)

    if (options.studioBackdrop && !backdropConfig.enabled) {
      setStudioBackdropOverride('force-on')
    } else if (!options.studioBackdrop && backdropConfig.enabled) {
      setStudioBackdropOverride('force-off')
    }

    const engine = engineRef.current ?? new LuminaRecorderEngine()
    engineRef.current = engine

    try {
      await engine.start(options, {
        onExternalStop: () => {
          void stopRecording()
        },
        onError: (msg) => {
          window.dispatchEvent(
            new CustomEvent('show-toast', {
              detail: { message: msg, type: 'warning', duration: 4000 }
            })
          )
        }
      })
      setStatus('recording')
    } catch (err) {
      setStudioBackdropOverride(null)
      setStatus('idle')
      const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.userAgent)
      const isLinux = typeof navigator !== 'undefined' && /linux/i.test(navigator.userAgent)
      const message =
        err instanceof Error && err.name === 'NotAllowedError'
          ? isMac
            ? 'Screen recording permission denied. Enable Lumina under macOS System Settings → Privacy & Security → Screen Recording.'
            : isLinux
              ? 'Screen capture was cancelled or blocked by the desktop portal (PipeWire/XDG Desktop Portal).'
              : 'Screen capture permission was cancelled.'
          : err instanceof Error
            ? err.message
            : 'Unable to start screen recording.'
      setError(message)
    }
  }, [
    backdropConfig.enabled,
    options,
    setElapsedMs,
    setError,
    setLastClip,
    setMicMuted,
    setStatus,
    setStudioBackdropOverride,
    stopRecording
  ])

  const handleStartClick = useCallback(() => {
    setError(null)
    setShowPermissionPrompt(true)
  }, [setError])

  const handleConfirmRecord = useCallback(() => {
    setShowPermissionPrompt(false)
    if (options.countdownSeconds <= 0) {
      void beginCapture()
      return
    }
    setStatus('countdown')
    setCountdownVal(options.countdownSeconds)
  }, [beginCapture, options.countdownSeconds, setStatus])

  // Drive countdown timer
  useEffect(() => {
    if (status !== 'countdown') return
    if (countdownVal <= 0) {
      void beginCapture()
      return
    }
    const timer = setTimeout(() => {
      setCountdownVal((prev) => prev - 1)
    }, 850)
    return () => clearTimeout(timer)
  }, [status, countdownVal, beginCapture])

  // Update elapsed timer once per second (avoiding store churn while typing)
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

  // LIFO Escape handling: closes permission prompt, countdown, or recorder modal without exiting Zen Mode
  useEscapeKeyHandler(() => {
    if (showPermissionPrompt) {
      setShowPermissionPrompt(false)
      return true
    }
    if (status === 'countdown') {
      setStatus('idle')
      setCountdownVal(0)
      return true
    }
    if (isOpen && !isLive) {
      if (lastClip) setLastClip(null)
      setOpen(false)
      return true
    }
    return false
  }, showPermissionPrompt || status === 'countdown' || (isOpen && !isLive))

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
        window.dispatchEvent(
          new CustomEvent('show-toast', {
            detail: {
              message: `Saved recording to ${result.path}`,
              type: 'success',
              duration: 4500
            }
          })
        )
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save recording.'
      setError(msg)
      window.dispatchEvent(
        new CustomEvent('show-toast', {
          detail: { message: msg, type: 'error', duration: 5000 }
        })
      )
    } finally {
      setSaveProgress(null)
    }
  }

  return (
    <>
      <KeystrokeOverlay active={status === 'recording' && options.showKeystrokes} />

      {showPermissionPrompt && (
        <div
          className="lumina-recorder-countdown"
          onClick={() => setShowPermissionPrompt(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Allow Lumina to record workspace"
          data-testid="lumina-recorder-confirm"
        >
          <div
            className="lumina-recorder-confirm-card"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="lumina-recorder-header">
              <div className="lumina-recorder-title">
                <Video size={16} />
                <span>Record Lumina Workspace</span>
              </div>
              <button
                type="button"
                className="lumina-recorder-icon-btn"
                onClick={() => setShowPermissionPrompt(false)}
                aria-label="Cancel recording"
              >
                <X size={15} />
              </button>
            </div>
            <p className="lumina-recorder-confirm-text">
              Lumina will capture this window
              {options.includeMic ? ' with your microphone voice' : ''}
              {options.includeSystemAudio ? ' and app audio' : ''}. Nothing leaves your device.
            </p>
            <div className="lumina-recorder-preview-actions">
              <button
                type="button"
                className="lumina-recorder-secondary-btn"
                onClick={() => setShowPermissionPrompt(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="lumina-recorder-start-btn"
                style={{ flex: 1, height: '32px', fontSize: '12.5px' }}
                onClick={handleConfirmRecord}
              >
                Allow &amp; Record
              </button>
            </div>
          </div>
        </div>
      )}

      {status === 'countdown' && countdownVal > 0 && (
        <div
          className="lumina-recorder-countdown"
          onClick={() => {
            setStatus('idle')
            setCountdownVal(0)
          }}
          role="dialog"
          aria-label="Recording countdown"
        >
          <div className="lumina-recorder-countdown-num">{countdownVal}</div>
        </div>
      )}

      {(isOpen || isLive || status === 'saving') && (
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
                  <span>Processing Recording…</span>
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
                Finalizing video tracks and audio streams. Longer recordings may take a few seconds.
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
                  <span>Recording Complete</span>
                </div>
                <button
                  type="button"
                  className="lumina-recorder-icon-btn"
                  onClick={() => {
                    setLastClip(null)
                    setOpen(false)
                  }}
                  aria-label="Close recorder"
                >
                  <X size={15} />
                </button>
              </div>

              <video className="lumina-recorder-video" src={lastClip.url} controls />

              <div className="lumina-recorder-preview-meta">
                <span>{lastClip.filename}</span>
                <span>
                  {formatDuration(lastClip.durationMs)} · {formatBytes(lastClip.sizeBytes)}
                </span>
              </div>

              {error && <div className="lumina-recorder-error">{error}</div>}

              {saveProgress && (
                <div className="lumina-recorder-save-progress" data-testid="lumina-recorder-save-progress">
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
                  <span>{saveProgress ? `Saving ${saveProgress.percent}%…` : 'Save Video…'}</span>
                </button>
                <button
                  type="button"
                  className="lumina-recorder-secondary-btn"
                  onClick={() => setLastClip(null)}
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
                <button
                  type="button"
                  className="lumina-recorder-icon-btn"
                  onClick={() => setOpen(false)}
                  aria-label="Close recorder"
                >
                  <X size={15} />
                </button>
              </div>

              {error && <div className="lumina-recorder-error">{error}</div>}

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
                <div className="lumina-recorder-quality-pills" role="group" aria-label="Video quality">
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
                onClick={handleStartClick}
                disabled={status === 'countdown'}
              >
                <Video size={15} />
                <span>Start Recording</span>
              </button>
            </div>
          )}
        </div>
      )}
    </>
  )
}

export default LuminaRecorder
