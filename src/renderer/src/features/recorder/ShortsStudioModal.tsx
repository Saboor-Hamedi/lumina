import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  AudioLines,
  Download,
  Eye,
  EyeOff,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Scissors,
  Smartphone,
  Volume2,
  VolumeX,
  Wind,
  X
} from 'lucide-react'
import { useEscapeKeyHandler } from '../../core/shortcuts/useKeyboardShortcuts'
import { formatDuration } from './utils/recorderTypes'
import {
  DEFAULT_AUDIO_ENHANCEMENT,
  DEFAULT_SHORT_CONFIG,
  SHORTS_BACKDROPS,
  applyAudioDspSettings,
  checkFfmpegAvailable,
  createAudioDspChain,
  exportShortVideo,
  renderShortFrame,
  type AudioDspChainNodes,
  type AudioEnhancementSettings,
  type ShortStudioConfig
} from './utils/shortsStudio'

export interface ShortsStudioSource {
  url: string
  filename: string
  durationMs?: number
  draftSessionId?: string
}

export interface ShortsStudioModalProps {
  source: ShortsStudioSource
  audioEnhancement?: AudioEnhancementSettings
  onChangeAudioEnhancement?: (next: AudioEnhancementSettings) => void
  onClose: () => void
  onExported?: (path: string, engine: 'ffmpeg' | 'canvas') => void
}

type SmartPresetId = 'studio' | 'center' | 'left' | 'right'

const SMART_PRESETS: readonly {
  id: SmartPresetId
  label: string
  patch: Partial<ShortStudioConfig>
}[] = [
  { id: 'studio', label: 'Studio', patch: { mode: 'studio-frame', zoom: 1, focusX: 0.5, focusY: 0.5 } },
  { id: 'center', label: 'Center', patch: { mode: 'focus-crop', zoom: 1.05, focusX: 0.5, focusY: 0.5 } },
  { id: 'left', label: 'Left', patch: { mode: 'focus-crop', zoom: 1.15, focusX: 0.12, focusY: 0.5 } },
  { id: 'right', label: 'Right', patch: { mode: 'focus-crop', zoom: 1.15, focusX: 0.88, focusY: 0.5 } }
]

const PREVIEW_W = 540
const PREVIEW_H = 960

function activePresetFor(config: ShortStudioConfig): SmartPresetId {
  if (config.mode === 'studio-frame') return 'studio'
  if (config.focusX < 0.3) return 'left'
  if (config.focusX > 0.7) return 'right'
  return 'center'
}

export const ShortsStudioModal: React.FC<ShortsStudioModalProps> = ({
  source,
  audioEnhancement,
  onChangeAudioEnhancement,
  onClose,
  onExported
}) => {
  const initialDurSec =
    source.durationMs && source.durationMs > 0 ? source.durationMs / 1000 : 60

  const [durationSec, setDurationSec] = useState<number>(initialDurSec)
  const [currentSec, setCurrentSec] = useState<number>(0)
  const [isPlaying, setIsPlaying] = useState<boolean>(false)
  const [ffmpegReady, setFfmpegReady] = useState<boolean>(false)
  const [config, setConfig] = useState<ShortStudioConfig>(() => ({
    ...DEFAULT_SHORT_CONFIG,
    showSafeZones: false,
    startSec: 0,
    endSec: Math.min(60, Math.max(1, initialDurSec))
  }))
  const [localAudio, setLocalAudio] = useState<AudioEnhancementSettings>(DEFAULT_AUDIO_ENHANCEMENT)
  const audio = audioEnhancement ?? localAudio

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

  const [exporting, setExporting] = useState<{ percent: number; stage: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [showTitleInput, setShowTitleInput] = useState<boolean>(false)

  const videoRef = useRef<HTMLVideoElement | null>(null)
  const audioNodesRef = useRef<AudioDspChainNodes | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const trackRef = useRef<HTMLDivElement | null>(null)
  const configRef = useRef<ShortStudioConfig>(config)
  const dragRef = useRef<{ startX: number; startY: number; fx: number; fy: number } | null>(null)
  const trimDragRef = useRef<'start' | 'end' | 'playhead' | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  configRef.current = config

  const ensureAudioChain = useCallback(() => {
    if (audioNodesRef.current || !videoRef.current) return audioNodesRef.current
    const nodes = createAudioDspChain(videoRef.current, audio)
    audioNodesRef.current = nodes
    return nodes
  }, [audio])

  useEffect(() => {
    const nodes = audioNodesRef.current
    if (!nodes) return
    applyAudioDspSettings(nodes, audio)
  }, [audio])

  useEffect(() => {
    let cancelled = false
    void checkFfmpegAvailable().then((ok) => {
      if (!cancelled) setFfmpegReady(ok)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const drawPreview = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    renderShortFrame(ctx, videoRef.current, PREVIEW_W, PREVIEW_H, configRef.current, {
      includeSafeZones: true
    })
  }, [])

  useEffect(() => {
    drawPreview()
  }, [config, drawPreview])

  useEffect(() => {
    if (!isPlaying) return
    let rafId = 0
    const tick = () => {
      const video = videoRef.current
      if (video) {
        const { startSec, endSec } = configRef.current
        if (video.currentTime >= endSec || video.ended) {
          video.currentTime = startSec
        }
        setCurrentSec(video.currentTime)
        drawPreview()
      }
      rafId = requestAnimationFrame(tick)
    }
    rafId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafId)
  }, [isPlaying, drawPreview])

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
      if (audioNodesRef.current) {
        audioNodesRef.current.ctx.close().catch(() => {})
        audioNodesRef.current = null
      }
    }
  }, [])

  useEscapeKeyHandler(() => {
    if (exporting) {
      abortRef.current?.abort()
      return true
    }
    onClose()
    return true
  }, true)

  const handleVideoLoaded = () => {
    const video = videoRef.current
    if (!video) return
    if (Number.isFinite(video.duration) && video.duration > 0) {
      const dur = video.duration
      setDurationSec(dur)
      setConfig((prev) => ({
        ...prev,
        startSec: Math.min(prev.startSec, Math.max(0, dur - 0.5)),
        endSec: Math.min(dur, Math.max(1, Math.min(60, dur)))
      }))
    }
    drawPreview()
  }

  const handleTogglePlay = () => {
    const video = videoRef.current
    if (!video) return
    const nodes = ensureAudioChain()
    if (nodes && nodes.ctx.state === 'suspended') {
      void nodes.ctx.resume()
    }
    if (isPlaying) {
      video.pause()
      setIsPlaying(false)
    } else {
      if (video.currentTime < config.startSec || video.currentTime >= config.endSec) {
        video.currentTime = config.startSec
      }
      void video
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false))
    }
  }

  const seekTo = useCallback(
    (sec: number) => {
      const clamped = Math.max(0, Math.min(durationSec, sec))
      setCurrentSec(clamped)
      if (videoRef.current) {
        videoRef.current.currentTime = clamped
      }
    },
    [durationSec]
  )

  // Direct drag-to-pan + cursor-anchored wheel-to-zoom on the 9:16 preview (works in Studio & Crop modes)
  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      fx: config.focusX,
      fy: config.focusY
    }
  }

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current
    if (!drag) return
    const dx = (e.clientX - drag.startX) / 180
    const dy = (e.clientY - drag.startY) / 300
    setConfig((prev) => ({
      ...prev,
      focusX: Math.max(0, Math.min(1, drag.fx - dx)),
      focusY: Math.max(0, Math.min(1, drag.fy - dy))
    }))
  }

  const handleCanvasPointerUp = () => {
    dragRef.current = null
  }

  const handleCanvasWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault()
    const rect = e.currentTarget.getBoundingClientRect()
    const cursorX = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)))
    const cursorY = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)))
    const delta = e.deltaY < 0 ? 0.12 : -0.12
    setConfig((prev) => {
      const nextZoom = Math.max(1, Math.min(2.5, Number((prev.zoom + delta).toFixed(2))))
      // Gently steer focus toward cursor when zooming in
      const steer = delta > 0 ? 0.25 : 0
      return {
        ...prev,
        zoom: nextZoom,
        focusX: nextZoom <= 1.01 && prev.mode === 'studio-frame'
          ? 0.5
          : Math.max(0, Math.min(1, prev.focusX + (cursorX - prev.focusX) * steer)),
        focusY: nextZoom <= 1.01 && prev.mode === 'studio-frame'
          ? 0.5
          : Math.max(0, Math.min(1, prev.focusY + (cursorY - prev.focusY) * steer))
      }
    })
  }

  const handleCanvasDoubleClick = () => {
    setConfig((prev) => ({
      ...prev,
      zoom: 1,
      focusX: 0.5,
      focusY: 0.5
    }))
  }

  const adjustZoom = (delta: number) => {
    setConfig((prev) => {
      const nextZoom = Math.max(1, Math.min(2.5, Number((prev.zoom + delta).toFixed(2))))
      return {
        ...prev,
        zoom: nextZoom,
        ...(nextZoom <= 1.01 && prev.mode === 'studio-frame' ? { focusX: 0.5, focusY: 0.5 } : {})
      }
    })
  }

  // Unified visual trim timeline pointer interaction
  const secFromTrackClientX = (clientX: number): number => {
    const el = trackRef.current
    if (!el || durationSec <= 0) return 0
    const rect = el.getBoundingClientRect()
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)))
    return ratio * durationSec
  }

  const applyTrimDrag = (clientX: number) => {
    const kind = trimDragRef.current
    if (!kind) return
    const sec = secFromTrackClientX(clientX)
    if (kind === 'start') {
      const next = Math.max(0, Math.min(sec, configRef.current.endSec - 0.5))
      setConfig((prev) => ({ ...prev, startSec: next }))
      seekTo(next)
    } else if (kind === 'end') {
      const next = Math.min(durationSec, Math.max(sec, configRef.current.startSec + 0.5))
      setConfig((prev) => ({ ...prev, endSec: next }))
      if (currentSec > next) seekTo(next)
    } else {
      seekTo(Math.max(configRef.current.startSec, Math.min(configRef.current.endSec, sec)))
    }
  }

  const handleSnap60s = () => {
    const start = Math.max(0, Math.min(currentSec, Math.max(0, durationSec - 1)))
    const end = Math.min(durationSec, start + 60)
    setConfig((prev) => ({ ...prev, startSec: start, endSec: end }))
    seekTo(start)
  }

  const handleExport = async () => {
    if (exporting) return
    setError(null)
    if (isPlaying && videoRef.current) {
      videoRef.current.pause()
      setIsPlaying(false)
    }

    const controller = new AbortController()
    abortRef.current = controller
    setExporting({ percent: 0, stage: 'Starting…' })

    try {
      const result = await exportShortVideo({
        sourceUrl: source.url,
        draftSessionId: source.draftSessionId,
        config,
        audioEnhancement: audio,
        useFfmpegFastPath: ffmpegReady,
        signal: controller.signal,
        onProgress: (percent, stage) => {
          setExporting({ percent, stage })
        }
      })

      if (result.status === 'saved') {
        onExported?.(result.path, result.engine)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to export 9:16 Short.')
    } finally {
      abortRef.current = null
      setExporting(null)
    }
  }

  const clipDurationSec = Math.max(0, config.endSec - config.startSec)
  const isShortsLengthOk = clipDurationSec <= 60.5
  const startPct = durationSec > 0 ? (config.startSec / durationSec) * 100 : 0
  const endPct = durationSec > 0 ? (config.endSec / durationSec) * 100 : 100
  const playPct = durationSec > 0 ? (currentSec / durationSec) * 100 : 0
  const currentPreset = activePresetFor(config)
  const usingFfmpegFast =
    ffmpegReady && Boolean(source.draftSessionId) && config.hookTitle.trim().length === 0

  return (
    <div
      className="lumina-shorts-backdrop"
      onClick={() => {
        if (!exporting) onClose()
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Lumina Shorts Studio"
      data-testid="lumina-shorts-studio"
    >
      <div className="lumina-shorts-modal" onClick={(e) => e.stopPropagation()}>
        <div className="lumina-shorts-header">
          <div className="lumina-recorder-title">
            <Smartphone size={15} />
            <span>Shorts Studio</span>
            <span className="lumina-recorder-badge">9:16</span>
          </div>
          <div className="lumina-shorts-header-actions">
            <button
              type="button"
              className={`lumina-recorder-icon-btn${config.showSafeZones ? ' is-accent' : ''}`}
              onClick={() =>
                setConfig((prev) => ({ ...prev, showSafeZones: !prev.showSafeZones }))
              }
              aria-pressed={config.showSafeZones}
              aria-label="Toggle TikTok and Shorts safe zones"
              title={config.showSafeZones ? 'Hide UI safe zones' : 'Show TikTok / Shorts safe zones'}
            >
              {config.showSafeZones ? <Eye size={14} /> : <EyeOff size={14} />}
            </button>
            <button
              type="button"
              className="lumina-recorder-icon-btn"
              onClick={() => {
                if (exporting) {
                  abortRef.current?.abort()
                } else {
                  onClose()
                }
              }}
              aria-label="Close Shorts Studio"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        <video
          ref={videoRef}
          src={source.url}
          preload="auto"
          playsInline
          onLoadedMetadata={handleVideoLoaded}
          onLoadedData={drawPreview}
          onSeeked={drawPreview}
          style={{ display: 'none' }}
        />

        <div className="lumina-shorts-body">
          {/* Left: Clean 9:16 Phone Preview + Play Overlay */}
          <div className="lumina-shorts-stage">
            <div className="lumina-shorts-phone-frame">
              <canvas
                ref={canvasRef}
                width={PREVIEW_W}
                height={PREVIEW_H}
                className="lumina-shorts-canvas is-pannable"
                onPointerDown={handleCanvasPointerDown}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={handleCanvasPointerUp}
                onPointerCancel={handleCanvasPointerUp}
                onWheel={handleCanvasWheel}
                onDoubleClick={handleCanvasDoubleClick}
                title="Scroll to zoom · Drag to pan · Double-click to reset"
              />
              <div className="lumina-shorts-zoom-pill" aria-label="Zoom controls">
                <button
                  type="button"
                  className="lumina-shorts-zoom-btn"
                  onClick={() => adjustZoom(-0.15)}
                  disabled={config.zoom <= 1}
                  aria-label="Zoom out"
                >
                  <Minus size={11} />
                </button>
                <span className="lumina-shorts-zoom-val">{config.zoom.toFixed(1)}×</span>
                <button
                  type="button"
                  className="lumina-shorts-zoom-btn"
                  onClick={() => adjustZoom(0.15)}
                  disabled={config.zoom >= 2.5}
                  aria-label="Zoom in"
                >
                  <Plus size={11} />
                </button>
                {config.zoom > 1.01 && (
                  <button
                    type="button"
                    className="lumina-shorts-zoom-btn"
                    onClick={handleCanvasDoubleClick}
                    aria-label="Reset zoom"
                    title="Reset zoom"
                  >
                    <RotateCcw size={10} />
                  </button>
                )}
              </div>
              <button
                type="button"
                className="lumina-shorts-play-fab"
                onClick={handleTogglePlay}
                aria-label={isPlaying ? 'Pause preview' : 'Play preview'}
              >
                {isPlaying ? <Pause size={14} /> : <Play size={14} />}
              </button>
            </div>
          </div>

          {/* Right: Smart Minimal Controls */}
          <div className="lumina-shorts-controls">
            <div className="lumina-shorts-section">
              <div className="lumina-shorts-label-row">
                <span className="lumina-shorts-label">Framing</span>
                <span className="lumina-shorts-micro-hint">
                  Scroll to zoom · Drag to pan
                </span>
              </div>
              <div className="lumina-shorts-preset-row" role="group" aria-label="Framing preset">
                {SMART_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className={`lumina-shorts-preset-pill${currentPreset === preset.id ? ' is-active' : ''}`}
                    aria-pressed={currentPreset === preset.id}
                    onClick={() => setConfig((prev) => ({ ...prev, ...preset.patch }))}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {config.mode === 'studio-frame' && (
              <div className="lumina-shorts-section">
                <span className="lumina-shorts-label">Backdrop</span>
                <div className="lumina-shorts-swatches" role="radiogroup" aria-label="Short backdrop">
                  {SHORTS_BACKDROPS.map((bg) => (
                    <button
                      key={bg.id}
                      type="button"
                      role="radio"
                      aria-checked={config.backdropId === bg.id}
                      aria-label={bg.label}
                      title={bg.label}
                      className={`lumina-shorts-swatch${config.backdropId === bg.id ? ' is-active' : ''}`}
                      style={{
                        background: `linear-gradient(135deg, ${bg.stops[0]}, ${bg.stops[1]}, ${bg.stops[2]})`
                      }}
                      onClick={() => setConfig((prev) => ({ ...prev, backdropId: bg.id }))}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Feather-light optional title (hidden until clicked so zero visual weight) */}
            <div className="lumina-shorts-title-slot">
              {showTitleInput || config.hookTitle.length > 0 ? (
                <div className="lumina-shorts-title-field">
                  <input
                    type="text"
                    className="lumina-shorts-title-input"
                    placeholder="Short title…"
                    maxLength={72}
                    autoFocus
                    value={config.hookTitle}
                    onChange={(e) => setConfig((prev) => ({ ...prev, hookTitle: e.target.value }))}
                    onBlur={() => {
                      if (!config.hookTitle.trim()) setShowTitleInput(false)
                    }}
                    aria-label="Short title"
                  />
                  <button
                    type="button"
                    className="lumina-shorts-title-clear"
                    onClick={() => {
                      setConfig((prev) => ({ ...prev, hookTitle: '' }))
                      setShowTitleInput(false)
                    }}
                    aria-label="Clear title"
                  >
                    <X size={12} />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="lumina-shorts-add-title-btn"
                  onClick={() => setShowTitleInput(true)}
                >
                  <Plus size={12} />
                  <span>Add title</span>
                </button>
              )}
            </div>

            {/* Unified Visual Trim Scrubber */}
            <div className="lumina-shorts-section">
              <div className="lumina-shorts-label-row">
                <span className="lumina-shorts-label">
                  Trim · {formatDuration(config.startSec * 1000)} – {formatDuration(config.endSec * 1000)}
                </span>
                <div className="lumina-shorts-trim-meta">
                  {durationSec > 60.5 && (
                    <button
                      type="button"
                      className="lumina-shorts-snap-btn"
                      onClick={handleSnap60s}
                      title="Trim to 60 seconds from playhead"
                    >
                      Auto 60s
                    </button>
                  )}
                  <span
                    className={`lumina-shorts-dur-pill${isShortsLengthOk ? ' is-ok' : ' is-warn'}`}
                    data-testid="shorts-duration-pill"
                  >
                    <Scissors size={10} />
                    {formatDuration(clipDurationSec * 1000)}
                    {isShortsLengthOk ? ' · Ready' : ' · >60s'}
                  </span>
                </div>
              </div>

              <div
                ref={trackRef}
                className="lumina-shorts-trim-track"
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId)
                  trimDragRef.current = 'playhead'
                  applyTrimDrag(e.clientX)
                }}
                onPointerMove={(e) => applyTrimDrag(e.clientX)}
                onPointerUp={() => {
                  trimDragRef.current = null
                }}
                onPointerCancel={() => {
                  trimDragRef.current = null
                }}
              >
                <div
                  className="lumina-shorts-trim-range"
                  style={{ left: `${startPct}%`, width: `${Math.max(2, endPct - startPct)}%` }}
                />
                <div className="lumina-shorts-trim-playhead" style={{ left: `${playPct}%` }} />
                <button
                  type="button"
                  className="lumina-shorts-trim-handle"
                  style={{ left: `${startPct}%` }}
                  aria-label="Trim start"
                  onPointerDown={(e) => {
                    e.stopPropagation()
                    e.currentTarget.setPointerCapture(e.pointerId)
                    trimDragRef.current = 'start'
                  }}
                />
                <button
                  type="button"
                  className="lumina-shorts-trim-handle"
                  style={{ left: `${endPct}%` }}
                  aria-label="Trim end"
                  onPointerDown={(e) => {
                    e.stopPropagation()
                    e.currentTarget.setPointerCapture(e.pointerId)
                    trimDragRef.current = 'end'
                  }}
                />
              </div>
            </div>

            {/* Compact Studio Audio Polish Strip (synced with Review modal) */}
            <div className="lumina-shorts-audio-bar">
              <button
                type="button"
                className={`lumina-shorts-audio-pill${audio.removeNoise ? ' is-active' : ''}`}
                onClick={() => {
                  ensureAudioChain()
                  patchAudio({ removeNoise: !audio.removeNoise })
                }}
                aria-pressed={audio.removeNoise}
                title="Remove background hum and hiss"
              >
                <Wind size={12} />
                <span>Noise</span>
              </button>

              <button
                type="button"
                className={`lumina-shorts-audio-pill${audio.voiceClarity ? ' is-active' : ''}`}
                onClick={() => {
                  ensureAudioChain()
                  patchAudio({ voiceClarity: !audio.voiceClarity })
                }}
                aria-pressed={audio.voiceClarity}
                title="Boost vocal clarity"
              >
                <AudioLines size={12} />
                <span>Clarity</span>
              </button>

              <div className="lumina-shorts-audio-vol">
                <button
                  type="button"
                  className="lumina-recorder-icon-btn"
                  style={{ width: 22, height: 22 }}
                  onClick={() => {
                    ensureAudioChain()
                    patchAudio({ isMuted: !audio.isMuted })
                  }}
                  aria-label={audio.isMuted ? 'Unmute audio' : 'Mute audio'}
                >
                  {audio.isMuted || audio.volumePct === 0 ? (
                    <VolumeX size={13} />
                  ) : (
                    <Volume2 size={13} />
                  )}
                </button>
                <input
                  type="range"
                  min={0}
                  max={250}
                  step={5}
                  value={audio.isMuted ? 0 : audio.volumePct}
                  onChange={(e) => {
                    ensureAudioChain()
                    const next = parseInt(e.target.value, 10)
                    patchAudio({ isMuted: next === 0, volumePct: next })
                  }}
                  aria-label="Short volume boost"
                  title="Volume boost (0%–250%)"
                />
                <span className="lumina-review-vol-pct">
                  {audio.isMuted ? '0%' : `${audio.volumePct}%`}
                </span>
              </div>
            </div>

            {error && <div className="lumina-recorder-error">{error}</div>}

            {exporting && (
              <div className="lumina-recorder-save-progress" data-testid="shorts-export-progress">
                <div className="lumina-recorder-preview-meta">
                  <span>{exporting.stage}</span>
                  <span>{exporting.percent}%</span>
                </div>
                <div className="lumina-recorder-progress-track">
                  <div
                    className="lumina-recorder-progress-fill"
                    style={{ width: `${Math.max(4, exporting.percent)}%` }}
                  />
                </div>
              </div>
            )}

            <div className="lumina-shorts-footer">
              {exporting ? (
                <button
                  type="button"
                  className="lumina-recorder-secondary-btn"
                  style={{ width: '100%' }}
                  onClick={() => abortRef.current?.abort()}
                >
                  Cancel Export
                </button>
              ) : (
                <button
                  type="button"
                  className="lumina-shorts-export-btn"
                  onClick={() => void handleExport()}
                >
                  <span className="lumina-shorts-export-main">
                    <Download size={14} />
                    <span>Export Short</span>
                  </span>
                  <span className="lumina-shorts-export-spec">
                    {usingFfmpegFast ? 'MP4 · 1080×1920' : '1080×1920'}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default ShortsStudioModal
