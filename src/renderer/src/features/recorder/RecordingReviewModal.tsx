import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  AudioLines,
  Download,
  HardDrive,
  Pause,
  Play,
  RotateCcw,
  Smartphone,
  Volume2,
  VolumeX,
  Wind,
  X
} from 'lucide-react'
import { useEscapeKeyHandler } from '../../core/shortcuts/useKeyboardShortcuts'
import {
  saveRecordedClipWithPicker,
  type SaveProgressInfo
} from './utils/recorderEngine'
import { formatBytes, formatDuration, type RecordedClip } from './utils/recorderTypes'
import {
  DEFAULT_AUDIO_ENHANCEMENT,
  applyAudioDspSettings,
  checkFfmpegAvailable,
  createAudioDspChain,
  type AudioDspChainNodes,
  type AudioEnhancementSettings
} from './utils/shortsStudio'

export interface RecordingReviewModalProps {
  clip: RecordedClip
  clipSaved: boolean
  audioEnhancement?: AudioEnhancementSettings
  onChangeAudioEnhancement?: (next: AudioEnhancementSettings) => void
  onSaved: (path: string) => void
  onOpenShorts: () => void
  onNewRecording: () => void
  onClose: () => void
}

const SPEED_STEPS = [1, 1.25, 1.5, 2, 0.5] as const

function isTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__)
  )
}

export const RecordingReviewModal: React.FC<RecordingReviewModalProps> = ({
  clip,
  clipSaved,
  audioEnhancement,
  onChangeAudioEnhancement,
  onSaved,
  onOpenShorts,
  onNewRecording,
  onClose
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const audioNodesRef = useRef<AudioDspChainNodes | null>(null)

  const [isPlaying, setIsPlaying] = useState(false)
  const [currentSec, setCurrentSec] = useState(0)
  const [durationSec, setDurationSec] = useState(() =>
    clip.durationMs > 0 ? clip.durationMs / 1000 : 0
  )
  const [speedIdx, setSpeedIdx] = useState(0)

  // Real-time Studio Audio Enhancement controls (lifted to LuminaRecorder so switching to Short preserves them)
  const [localAudio, setLocalAudio] = useState<AudioEnhancementSettings>(DEFAULT_AUDIO_ENHANCEMENT)
  const audio = audioEnhancement ?? localAudio
  const { removeNoise, voiceClarity, volumePct, isMuted } = audio

  const patchAudio = useCallback(
    (patch: Partial<AudioEnhancementSettings>) => {
      const next: AudioEnhancementSettings = { ...audio, ...patch }
      if (onChangeAudioEnhancement) {
        onChangeAudioEnhancement(next)
      } else {
        setLocalAudio(next)
      }
    },
    [audio, onChangeAudioEnhancement]
  )

  const [ffmpegReady, setFfmpegReady] = useState(false)

  const [saveProgress, setSaveProgress] = useState<SaveProgressInfo | null>(null)
  const [error, setError] = useState<string | null>(null)

  const playbackRate = SPEED_STEPS[speedIdx]
  const hasAudioEnhancements = removeNoise || voiceClarity || volumePct !== 100 || isMuted

  useEffect(() => {
    let cancelled = false
    void checkFfmpegAvailable().then((ok) => {
      if (!cancelled) setFfmpegReady(ok)
    })
    return () => {
      cancelled = true
    }
  }, [])

  // Build WebAudio DSP graph lazily on first play/enhancement so live preview reflects
  // background noise removal, voice clarity, and >100% volume boost immediately.
  const ensureAudioChain = useCallback(() => {
    if (audioNodesRef.current || !videoRef.current) return audioNodesRef.current
    const nodes = createAudioDspChain(videoRef.current, audio)
    audioNodesRef.current = nodes
    return nodes
  }, [audio])

  // Sync live DSP parameters whenever user toggles noise reduction, voice clarity, or volume
  useEffect(() => {
    const nodes = audioNodesRef.current
    if (!nodes) return
    applyAudioDspSettings(nodes, audio)
  }, [audio])

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = playbackRate
    }
  }, [playbackRate])

  useEffect(() => {
    return () => {
      if (audioNodesRef.current) {
        audioNodesRef.current.ctx.close().catch(() => {})
        audioNodesRef.current = null
      }
    }
  }, [])

  useEscapeKeyHandler(() => {
    if (!saveProgress) {
      onClose()
      return true
    }
    return false
  }, !saveProgress)

  const handleTogglePlay = () => {
    const video = videoRef.current
    if (!video) return
    const nodes = ensureAudioChain()
    if (nodes && nodes.ctx.state === 'suspended') {
      void nodes.ctx.resume()
    }
    if (video.paused || video.ended) {
      void video
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false))
    } else {
      video.pause()
      setIsPlaying(false)
    }
  }

  const handleMetadata = (e: React.SyntheticEvent<HTMLVideoElement>) => {
    const v = e.currentTarget
    if (v.duration === Infinity || Number.isNaN(v.duration)) {
      const restore = () => {
        v.removeEventListener('timeupdate', restore)
        if (Number.isFinite(v.duration) && v.duration > 0) {
          setDurationSec(v.duration)
        }
        v.currentTime = 0
      }
      v.addEventListener('timeupdate', restore)
      v.currentTime = 1e101
    } else if (v.duration > 0) {
      setDurationSec(v.duration)
    }
  }

  const handleSeek = (sec: number) => {
    const clamped = Math.max(0, Math.min(durationSec || 0, sec))
    setCurrentSec(clamped)
    if (videoRef.current) {
      videoRef.current.currentTime = clamped
    }
  }

  const handleSave = async () => {
    if (saveProgress) return
    setError(null)
    if (videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause()
      setIsPlaying(false)
    }

    // Fast lossless-video audio enhancement path via Rust FFmpeg when DSP is enabled
    if (hasAudioEnhancements && ffmpegReady && isTauriRuntime() && clip.draftSessionId) {
      try {
        const { invoke } = await import('@tauri-apps/api/core')
        const ext = clip.mimeType.toLowerCase().includes('mp4') ? 'mp4' : 'webm'
        const targetPath = await invoke<string | null>('pick_recording_save_path', {
          defaultName: clip.filename,
          extension: ext
        })
        if (!targetPath) return

        setSaveProgress({ percent: 35, writtenBytes: 0, totalBytes: clip.sizeBytes })
        const savedPath = await invoke<string>('export_enhanced_recording', {
          request: {
            draftSessionId: clip.draftSessionId,
            targetPath,
            removeNoise,
            voiceClarity,
            volumeGain: isMuted ? 0 : volumePct / 100
          }
        })
        setSaveProgress({
          percent: 100,
          writtenBytes: clip.sizeBytes,
          totalBytes: clip.sizeBytes
        })
        onSaved(savedPath)
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to save enhanced recording.')
      } finally {
        setSaveProgress(null)
      }
      return
    }

    // Standard instant native save
    setSaveProgress({ percent: 0, writtenBytes: 0, totalBytes: clip.sizeBytes })
    try {
      const result = await saveRecordedClipWithPicker(clip, (info) => {
        setSaveProgress(info)
      })
      if (result.status === 'saved') {
        onSaved(result.path)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save recording.')
    } finally {
      setSaveProgress(null)
    }
  }

  const progressPct = durationSec > 0 ? Math.min(100, (currentSec / durationSec) * 100) : 0

  return (
    <div
      className="lumina-shorts-backdrop"
      onClick={() => {
        if (!saveProgress) onClose()
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Recording Review"
      data-testid="lumina-recorder-review-modal"
    >
      <div className="lumina-review-modal" onClick={(e) => e.stopPropagation()}>
        <div className="lumina-shorts-header">
          <div className="lumina-recorder-title">
            <span>{clip.recovered ? 'Recovered Recording' : 'Recording Review'}</span>
            <span className="lumina-recorder-badge">
              {formatDuration(clip.durationMs)} · {formatBytes(clip.sizeBytes)}
            </span>
          </div>
          <button
            type="button"
            className="lumina-recorder-icon-btn"
            onClick={() => {
              if (!saveProgress) onClose()
            }}
            aria-label="Close review"
          >
            <X size={15} />
          </button>
        </div>

        <div className="lumina-review-body">
          {/* Embedded Custom Player — stays cleanly inside modal, never forces OS fullscreen */}
          {clip.url ? (
            <div className="lumina-review-player">
              <video
                ref={videoRef}
                className="lumina-review-video"
                src={clip.url}
                playsInline
                disablePictureInPicture
                preload="metadata"
                onClick={handleTogglePlay}
                onLoadedMetadata={handleMetadata}
                onTimeUpdate={(e) => setCurrentSec(e.currentTarget.currentTime)}
                onEnded={() => setIsPlaying(false)}
              />

              <div className="lumina-review-controls">
                <button
                  type="button"
                  className="lumina-recorder-icon-btn"
                  onClick={handleTogglePlay}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                >
                  {isPlaying ? <Pause size={15} /> : <Play size={15} />}
                </button>

                <span className="lumina-review-time">
                  {formatDuration(currentSec * 1000)}
                </span>

                <input
                  type="range"
                  className="lumina-review-scrubber"
                  min={0}
                  max={Math.max(0.1, durationSec)}
                  step={0.05}
                  value={currentSec}
                  style={{ '--seek-pct': `${progressPct}%` } as React.CSSProperties}
                  onChange={(e) => handleSeek(parseFloat(e.target.value))}
                  aria-label="Seek video"
                />

                <span className="lumina-review-time">
                  {formatDuration((durationSec || clip.durationMs / 1000) * 1000)}
                </span>

                <button
                  type="button"
                  className="lumina-review-speed-btn"
                  onClick={() => setSpeedIdx((i) => (i + 1) % SPEED_STEPS.length)}
                  title="Playback speed"
                  aria-label="Playback speed"
                >
                  {playbackRate}×
                </button>
              </div>
            </div>
          ) : (
            <div className="lumina-recorder-disk-placeholder">
              <HardDrive size={20} />
              <div>
                <strong>Saved to Crash-Safe Disk Draft</strong>
                <p>
                  Large recording ({formatBytes(clip.sizeBytes)}) is stored on disk to keep memory
                  low. Save Video to export directly.
                </p>
              </div>
            </div>
          )}

          {/* Studio Audio Enhancement Strip */}
          <div className="lumina-review-audio-bar">
            <button
              type="button"
              className={`lumina-review-pill${removeNoise ? ' is-active' : ''}`}
              onClick={() => {
                ensureAudioChain()
                patchAudio({ removeNoise: !removeNoise })
              }}
              aria-pressed={removeNoise}
              title="Filter out background fan/room hum and hiss"
            >
              <Wind size={13} />
              <span>Remove Noise</span>
            </button>

            <button
              type="button"
              className={`lumina-review-pill${voiceClarity ? ' is-active' : ''}`}
              onClick={() => {
                ensureAudioChain()
                patchAudio({ voiceClarity: !voiceClarity })
              }}
              aria-pressed={voiceClarity}
              title="Boost vocal clarity and level out quiet/loud moments"
            >
              <AudioLines size={13} />
              <span>Voice Clarity</span>
            </button>

            <div className="lumina-review-volume">
              <button
                type="button"
                className="lumina-recorder-icon-btn"
                onClick={() => {
                  ensureAudioChain()
                  patchAudio({ isMuted: !isMuted })
                }}
                aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
              >
                {isMuted || volumePct === 0 ? <VolumeX size={14} /> : <Volume2 size={14} />}
              </button>
              <input
                type="range"
                min={0}
                max={250}
                step={5}
                value={isMuted ? 0 : volumePct}
                onChange={(e) => {
                  ensureAudioChain()
                  const next = parseInt(e.target.value, 10)
                  patchAudio({ isMuted: next === 0, volumePct: next })
                }}
                aria-label="Volume boost"
                title="Adjust volume (up to 250% boost)"
              />
              <span className="lumina-review-vol-pct">{isMuted ? '0%' : `${volumePct}%`}</span>
            </div>
          </div>

          {error && <div className="lumina-recorder-error">{error}</div>}

          {saveProgress && (
            <div className="lumina-recorder-save-progress" data-testid="lumina-recorder-save-progress">
              <div className="lumina-recorder-preview-meta">
                <span>
                  {hasAudioEnhancements && ffmpegReady ? 'Applying audio polish…' : 'Saving video…'}
                </span>
                <span>{saveProgress.percent}%</span>
              </div>
              <div className="lumina-recorder-progress-track">
                <div
                  className="lumina-recorder-progress-fill"
                  style={{ width: `${Math.max(4, saveProgress.percent)}%` }}
                />
              </div>
            </div>
          )}

          {/* Footer Actions */}
          <div className="lumina-review-footer">
            <button
              type="button"
              className="lumina-recorder-secondary-btn"
              onClick={onNewRecording}
              disabled={Boolean(saveProgress)}
            >
              <RotateCcw size={13} />
              <span>New</span>
            </button>

            <div className="lumina-review-footer-right">
              {clip.url && (
                <button
                  type="button"
                  className="lumina-recorder-secondary-btn"
                  onClick={onOpenShorts}
                  disabled={Boolean(saveProgress)}
                >
                  <Smartphone size={13} />
                  <span>9:16 Short</span>
                </button>
              )}
              <button
                type="button"
                className="lumina-shorts-export-btn"
                style={{ width: 'auto', minWidth: '148px' }}
                onClick={() => void handleSave()}
                disabled={Boolean(saveProgress)}
              >
                <span className="lumina-shorts-export-main">
                  <Download size={14} />
                  <span>
                    {saveProgress
                      ? `Saving ${saveProgress.percent}%…`
                      : clipSaved
                        ? 'Save Copy…'
                        : 'Save Video…'}
                  </span>
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default RecordingReviewModal
