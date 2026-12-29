import React, { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AudioLines,
  Download,
  FastForward,
  HardDrive,
  Maximize2,
  Minimize2,
  Minus,
  Pause,
  Play,
  Rewind,
  RotateCcw,
  Smartphone,
  Video,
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
  DEFAULT_SHORT_CONFIG,
  applyAudioDspSettings,
  checkFfmpegAvailable,
  createAudioDspChain,
  exportShortVideo,
  type AudioDspChainNodes,
  type AudioEnhancementSettings
} from './utils/shortsStudio'
import { LuminaMusicControls } from './LuminaMusicControls'
import {
  computeMusicGainAtTime,
  computeMusicPlaybackTime,
  type MusicTrackConfig
} from './utils/audioMixer'

export interface LuminaRecordingReviewModalProps {
  clip: RecordedClip
  clipSaved: boolean
  audioEnhancement?: AudioEnhancementSettings
  onChangeAudioEnhancement?: (next: AudioEnhancementSettings) => void
  musicTrack?: MusicTrackConfig | null
  onChangeMusicTrack?: (next: MusicTrackConfig | null) => void
  initialTimeSec?: number
  onTimeChange?: (sec: number) => void
  suppressEntrance?: boolean
  isMaximized?: boolean
  onToggleMaximized?: () => void
  /** When true, renders the modal card directly inside a shared persistent backdrop (no second portal/scrim). */
  embedded?: boolean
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

export const LuminaRecordingReviewModal: React.FC<LuminaRecordingReviewModalProps> = ({
  clip,
  clipSaved,
  audioEnhancement,
  onChangeAudioEnhancement,
  musicTrack: musicTrackProp,
  onChangeMusicTrack,
  initialTimeSec = 0,
  onTimeChange,
  suppressEntrance = false,
  isMaximized: isMaximizedProp,
  onToggleMaximized,
  embedded = false,
  onSaved,
  onOpenShorts,
  onNewRecording,
  onClose
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const musicAudioRef = useRef<HTMLAudioElement | null>(null)
  const audioNodesRef = useRef<AudioDspChainNodes | null>(null)

  const [isPlaying, setIsPlaying] = useState(false)
  const [currentSec, setCurrentSec] = useState(() => Math.max(0, initialTimeSec))
  const [durationSec, setDurationSec] = useState(() =>
    clip.durationMs > 0 ? clip.durationMs / 1000 : 0
  )
  const [speedIdx, setSpeedIdx] = useState(0)
  const [localMaximized, setLocalMaximized] = useState(false)
  const isMaximized = isMaximizedProp ?? localMaximized
  const toggleMaximized = () => {
    if (onToggleMaximized) onToggleMaximized()
    else setLocalMaximized((v) => !v)
  }
  const [isMinimized, setIsMinimized] = useState(false)

  // Real-time Studio Audio Enhancement controls (lifted to LuminaRecorder so switching to Short preserves them)
  const [localAudio, setLocalAudio] = useState<AudioEnhancementSettings>(DEFAULT_AUDIO_ENHANCEMENT)
  const [localMusic, setLocalMusic] = useState<MusicTrackConfig | null>(null)
  const audio = audioEnhancement ?? localAudio
  const musicTrack = musicTrackProp !== undefined ? musicTrackProp : localMusic
  const setMusicTrack = useCallback(
    (next: MusicTrackConfig | null) => {
      if (onChangeMusicTrack) {
        onChangeMusicTrack(next)
      } else {
        setLocalMusic(next)
      }
    },
    [onChangeMusicTrack]
  )
  const musicTrackRef = useRef<MusicTrackConfig | null>(musicTrack)
  musicTrackRef.current = musicTrack
  const { removeNoise, voiceClarity, volumePct, isMuted } = audio
  const hasActiveMusic = Boolean(musicTrack && !musicTrack.isMuted && musicTrack.volumePct > 0)

  const syncMusicPlayback = useCallback(
    (videoTimeSec: number, shouldPlay: boolean) => {
      const mEl = musicAudioRef.current
      const mTrack = musicTrackRef.current
      if (!mEl || !mTrack) return
      const clipEnd = durationSec || (clip.durationMs > 0 ? clip.durationMs / 1000 : 10)
      const targetTime = computeMusicPlaybackTime(mTrack, videoTimeSec, 0)
      const gain = computeMusicGainAtTime(mTrack, videoTimeSec, 0, clipEnd, voiceClarity && !isMuted)
      mEl.volume = Math.max(0, Math.min(1, gain))
      mEl.muted = gain <= 0.001
      if (targetTime === null || !shouldPlay) {
        if (!mEl.paused) mEl.pause()
        if (targetTime !== null && Math.abs(mEl.currentTime - targetTime) > 0.25) {
          mEl.currentTime = targetTime
        }
        return
      }
      if (Math.abs(mEl.currentTime - targetTime) > 0.28) {
        mEl.currentTime = targetTime
      }
      if (mEl.paused) {
        void mEl.play().catch(() => {})
      }
    },
    [clip.durationMs, durationSec, isMuted, voiceClarity]
  )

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
      syncMusicPlayback(video.currentTime, true)
      void video
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false))
    } else {
      video.pause()
      musicAudioRef.current?.pause()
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
      if (Number.isFinite(v.duration) && v.duration > 0) {
        const clamped = Math.max(0, Math.min(v.duration, initialTimeSec))
        if (clamped > 0.05) {
          v.currentTime = clamped
          setCurrentSec(clamped)
        }
      }
    } else if (v.duration > 0) {
      setDurationSec(v.duration)
      const clamped = Math.max(0, Math.min(v.duration, initialTimeSec))
      if (clamped > 0.05) {
        v.currentTime = clamped
        setCurrentSec(clamped)
      }
    }
  }

  const handleSeek = useCallback(
    (sec: number) => {
      const clamped = Math.max(0, Math.min(durationSec || 0, sec))
      setCurrentSec(clamped)
      onTimeChange?.(clamped)
      if (videoRef.current) {
        videoRef.current.currentTime = clamped
      }
      syncMusicPlayback(clamped, isPlaying)
    },
    [durationSec, isPlaying, onTimeChange, syncMusicPlayback]
  )

  const skipBy = useCallback(
    (deltaSec: number) => {
      const base = videoRef.current?.currentTime ?? currentSec
      handleSeek(base + deltaSec)
    },
    [currentSec, handleSeek]
  )

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isMinimized) return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        skipBy(-5)
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        skipBy(5)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isMinimized, skipBy])

  const handleSave = async () => {
    if (saveProgress) return
    setError(null)
    if (videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause()
      musicAudioRef.current?.pause()
      setIsPlaying(false)
    }

    // If user added background music / sound effects, mix it directly into the exported video
    if (hasActiveMusic && musicTrack && clip.url) {
      setSaveProgress({ percent: 4, writtenBytes: 0, totalBytes: clip.sizeBytes })
      try {
        const result = await exportShortVideo({
          sourceUrl: clip.url,
          draftSessionId: clip.draftSessionId,
          telemetry: clip.telemetry,
          config: {
            ...DEFAULT_SHORT_CONFIG,
            aspectRatio: '16:9',
            mode: 'focus-crop',
            zoom: 1,
            focusX: 0.5,
            focusY: 0.5,
            showSafeZones: false,
            startSec: 0,
            endSec: durationSec || Math.max(1, clip.durationMs / 1000)
          },
          audioEnhancement: audio,
          musicTrack,
          useFfmpegFastPath: false,
          onProgress: (percent) => {
            setSaveProgress({
              percent,
              writtenBytes: Math.round((percent / 100) * clip.sizeBytes),
              totalBytes: clip.sizeBytes
            })
          }
        })
        if (result.status === 'saved') {
          onSaved(result.path)
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to export video with music.')
      } finally {
        setSaveProgress(null)
      }
      return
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

  const minimizedPill = (
      <div
        className="lumina-recorder-dock"
        style={{ transform: 'translate3d(-50%, 0, 0)' }}
        data-testid="lumina-recorder-review-minimized"
      >
        <div className="lumina-recorder-mini-btn">
          <button
            type="button"
            className="lumina-recorder-mini-expand"
            onClick={() => setIsMinimized(false)}
            data-lumina-tooltip="Restore recording review"
            aria-label="Restore recording review"
          >
            <Video size={13} />
            <span>
              {formatDuration(clip.durationMs)} · {formatBytes(clip.sizeBytes)}
            </span>
          </button>
          <button
            type="button"
            className="lumina-recorder-icon-btn"
            onClick={() => {
              setIsMinimized(false)
              void handleSave()
            }}
            data-lumina-tooltip="Save video"
            aria-label="Save video"
            style={{ width: 22, height: 22 }}
          >
            <Download size={12} />
          </button>
          <button
            type="button"
            className="lumina-recorder-icon-btn"
            onClick={() => {
              if (!saveProgress) onClose()
            }}
            data-lumina-tooltip="Close review"
            aria-label="Close review"
            style={{ width: 22, height: 22 }}
          >
            <X size={12} />
          </button>
        </div>
      </div>
  )
  const modalCard = (
      <div
        className={`lumina-review-modal${isMaximized ? ' is-maximized' : ''}${suppressEntrance || embedded ? ' is-switching' : ''}`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Recording Review"
        data-testid="lumina-recorder-review-modal"
      >
        <div className="lumina-shorts-header">
          <div className="lumina-recorder-title">
            <Video size={15} />
            <span>{clip.recovered ? 'Recovered Recording' : 'Recording Review'}</span>
            <span className="lumina-recorder-badge">
              {formatDuration(clip.durationMs)} · {formatBytes(clip.sizeBytes)}
            </span>
          </div>
          {clip.url && (
            <div className="lumina-mode-switch" role="tablist" aria-label="Editor mode">
              <button
                type="button"
                role="tab"
                aria-selected="true"
                className="lumina-mode-switch-btn is-active"
              >
                Full Video
              </button>
              <button
                type="button"
                role="tab"
                aria-selected="false"
                className="lumina-mode-switch-btn"
                onClick={() => {
                  if (saveProgress) return
                  videoRef.current?.pause()
                  musicAudioRef.current?.pause()
                  setIsPlaying(false)
                  onOpenShorts()
                }}
                disabled={Boolean(saveProgress)}
                data-lumina-tooltip="Switch to Short Studio (9:16, 1:1, 16:9, trim & 3D tilt)"
              >
                Short Studio
              </button>
            </div>
          )}
          <div className="lumina-shorts-header-actions">
            <button
              type="button"
              className="lumina-recorder-icon-btn"
              onClick={() => {
                if (videoRef.current && !videoRef.current.paused) {
                  videoRef.current.pause()
                  setIsPlaying(false)
                }
                setIsMinimized(true)
              }}
              title="Minimize review"
              aria-label="Minimize review"
            >
              <Minus size={14} />
            </button>
            <button
              type="button"
              className="lumina-recorder-icon-btn"
              onClick={toggleMaximized}
              title={isMaximized ? 'Restore size' : 'Maximize review'}
              aria-label={isMaximized ? 'Restore review size' : 'Maximize review'}
            >
              {isMaximized ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            </button>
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
        </div>

        <div className="lumina-review-body">
          {/* Embedded Custom Player — stays cleanly inside modal, never forces OS fullscreen */}
          {clip.url ? (
            <div className="lumina-review-player">
              <div className="lumina-review-video-stage" onClick={handleTogglePlay}>
                <video
                  ref={videoRef}
                  className="lumina-review-video"
                  src={clip.url}
                  playsInline
                  disablePictureInPicture
                  preload="metadata"
                  onLoadedMetadata={handleMetadata}
                  onTimeUpdate={(e) => {
                    const t = e.currentTarget.currentTime
                    setCurrentSec(t)
                    onTimeChange?.(t)
                    if (!e.currentTarget.paused) {
                      syncMusicPlayback(t, true)
                    }
                  }}
                  onPlay={() => setIsPlaying(true)}
                  onPause={() => {
                    musicAudioRef.current?.pause()
                    setIsPlaying(false)
                  }}
                  onEnded={() => {
                    musicAudioRef.current?.pause()
                    setIsPlaying(false)
                  }}
                />
                {!isPlaying && (
                  <button
                    type="button"
                    className="lumina-review-center-play"
                    onClick={(e) => {
                      e.stopPropagation()
                      handleTogglePlay()
                    }}
                    aria-label="Play video"
                    title="Click to play"
                  >
                    <Play size={22} fill="currentColor" style={{ marginLeft: 2 }} />
                  </button>
                )}
              </div>

              <div className="lumina-review-controls">
                <button
                  type="button"
                  className="lumina-recorder-icon-btn"
                  onClick={() => skipBy(-5)}
                  title="Back 5 seconds (Left Arrow)"
                  aria-label="Back 5 seconds"
                >
                  <Rewind size={13} />
                </button>

                <button
                  type="button"
                  className="lumina-recorder-icon-btn"
                  onClick={handleTogglePlay}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                >
                  {isPlaying ? <Pause size={15} /> : <Play size={15} />}
                </button>

                <button
                  type="button"
                  className="lumina-recorder-icon-btn"
                  onClick={() => skipBy(5)}
                  title="Forward 5 seconds (Right Arrow)"
                  aria-label="Forward 5 seconds"
                >
                  <FastForward size={13} />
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

          {musicTrack && (
            <audio
              ref={musicAudioRef}
              src={musicTrack.url}
              preload="auto"
              style={{ display: 'none' }}
              aria-hidden="true"
            />
          )}

          {clip.url && (
            <LuminaMusicControls
              track={musicTrack}
              videoClipSec={Math.max(1, durationSec || clip.durationMs / 1000)}
              onChange={(next) => {
                setMusicTrack(next)
                musicTrackRef.current = next
                if (next && videoRef.current) {
                  syncMusicPlayback(videoRef.current.currentTime, isPlaying)
                } else {
                  musicAudioRef.current?.pause()
                }
              }}
            />
          )}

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
  )

  if (isMinimized) {
    return typeof document !== 'undefined' ? createPortal(minimizedPill, document.body) : minimizedPill
  }

  if (embedded) {
    return modalCard
  }

  const wrapped = (
    <div
      className="lumina-shorts-backdrop"
      onClick={() => {
        if (!saveProgress) onClose()
      }}
    >
      {modalCard}
    </div>
  )

  return typeof document !== 'undefined' ? createPortal(wrapped, document.body) : wrapped
}

export default LuminaRecordingReviewModal
