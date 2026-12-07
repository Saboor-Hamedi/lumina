import React, { useEffect, useRef, useState } from 'react'
import {
  Circle,
  FlipHorizontal2,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  RectangleHorizontal,
  Square,
  Sun,
  X
} from 'lucide-react'
import {
  WEBCAM_LOOK_PRESETS,
  buildWebcamFilterCss,
  openWebcamStream,
  type WebcamOverlayConfig,
  type WebcamShape
} from './utils/webcamOverlay'
import './css/webcam.css'

export interface WebcamBubbleProps {
  config: WebcamOverlayConfig
  isRecording: boolean
  /** Hide live bubble when Review or Studio modal is open so it never sits behind modals */
  suppressed?: boolean
  onPatch: (patch: Partial<WebcamOverlayConfig>) => void
  onStreamChange: (stream: MediaStream | null) => void
  onError?: (message: string) => void
}

const SHAPE_CYCLE: readonly Exclude<WebcamShape, 'fullscreen'>[] = ['circle', 'rounded', 'cinema']

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v))
}

export const WebcamBubble: React.FC<WebcamBubbleProps> = ({
  config,
  isRecording,
  suppressed = false,
  onPatch,
  onStreamChange,
  onError
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const lastNonFullscreenShapeRef = useRef<Exclude<WebcamShape, 'fullscreen'>>('circle')

  const [isDragging, setIsDragging] = useState(false)
  const [isResizing, setIsResizing] = useState(false)
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 720
  }))

  if (config.shape !== 'fullscreen') {
    lastNonFullscreenShapeRef.current = config.shape
  }

  useEffect(() => {
    const onResize = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight })
    }
    window.addEventListener('resize', onResize, { passive: true })
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // Manage live MediaStream lifecycle when enabled
  useEffect(() => {
    if (!config.enabled || suppressed) {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop())
        streamRef.current = null
      }
      onStreamChange(null)
      return
    }

    let cancelled = false
    void openWebcamStream(config.deviceId || undefined)
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((t) => t.stop())
        }
        streamRef.current = stream
        onStreamChange(stream)
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          void videoRef.current.play().catch(() => {})
        }
      })
      .catch((err) => {
        if (cancelled) return
        onError?.(
          err instanceof Error
            ? `Webcam unavailable: ${err.message}`
            : 'Unable to access webcam.'
        )
        onPatch({ enabled: false })
      })

    return () => {
      cancelled = true
    }
  }, [config.enabled, config.deviceId, suppressed, onError, onPatch, onStreamChange])

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop())
        streamRef.current = null
      }
      onStreamChange(null)
    }
  }, [onStreamChange])

  useEffect(() => {
    if (videoRef.current && streamRef.current && videoRef.current.srcObject !== streamRef.current) {
      videoRef.current.srcObject = streamRef.current
      void videoRef.current.play().catch(() => {})
    }
  }, [config.shape])

  if (!config.enabled || suppressed) return null

  const isFullscreen = config.shape === 'fullscreen'
  const minSide = Math.min(viewport.w, viewport.h)
  const basePx = Math.round(clamp(config.size, 0.12, 0.45) * minSide)

  // Expanded webcam matches titlebar-safe recording modal bounds (never under TitleBar)
  const titlebarSafeTop = 48
  const expandedMaxW = Math.max(320, Math.min(920, viewport.w - 48))
  const expandedMaxH = Math.max(220, Math.min(620, viewport.h - titlebarSafeTop - 28))
  const expandedW = Math.round(Math.min(expandedMaxW, expandedMaxH * (16 / 9)))
  const expandedH = Math.round(expandedW * (9 / 16))

  const boxW = isFullscreen
    ? expandedW
    : config.shape === 'cinema'
      ? Math.round(basePx * 1.48)
      : basePx
  const boxH = isFullscreen
    ? expandedH
    : config.shape === 'cinema'
      ? Math.round(basePx * 0.92)
      : basePx

  const margin = 16
  const leftPx = isFullscreen
    ? Math.round((viewport.w - boxW) / 2)
    : Math.round(clamp(config.posX * viewport.w - boxW / 2, margin, Math.max(margin, viewport.w - boxW - margin)))
  const topPx = isFullscreen
    ? Math.round(titlebarSafeTop + Math.max(0, (viewport.h - titlebarSafeTop - 24 - boxH) / 2))
    : Math.round(clamp(config.posY * viewport.h - boxH / 2, titlebarSafeTop, Math.max(titlebarSafeTop, viewport.h - boxH - margin)))

  const handleDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isFullscreen) return
    if ((e.target as HTMLElement).closest('button, .lumina-webcam-toolbar, .lumina-webcam-resize-handle')) {
      return
    }
    e.preventDefault()
    const startX = e.clientX
    const startY = e.clientY
    const origPosX = config.posX
    const origPosY = config.posY
    setIsDragging(true)

    let rafId = 0
    let pending: { posX: number; posY: number } | null = null

    const onMove = (ev: PointerEvent) => {
      const nextX = clamp(origPosX + (ev.clientX - startX) / Math.max(1, viewport.w), 0.06, 0.94)
      const nextY = clamp(origPosY + (ev.clientY - startY) / Math.max(1, viewport.h), 0.08, 0.92)
      pending = { posX: nextX, posY: nextY }
      if (!rafId) {
        rafId = requestAnimationFrame(() => {
          rafId = 0
          if (pending) onPatch(pending)
        })
      }
    }

    const onUp = () => {
      if (rafId) cancelAnimationFrame(rafId)
      setIsDragging(false)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }

    window.addEventListener('pointermove', onMove, { passive: true })
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  const handleResizeStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isFullscreen) return
    e.preventDefault()
    e.stopPropagation()
    const startX = e.clientX
    const startY = e.clientY
    const origSize = config.size
    setIsResizing(true)

    const onMove = (ev: PointerEvent) => {
      const deltaPx = (ev.clientX - startX + (ev.clientY - startY)) * 0.5
      const nextSize = clamp(origSize + deltaPx / Math.max(240, minSide), 0.12, 0.45)
      onPatch({ size: Number(nextSize.toFixed(3)) })
    }

    const onUp = () => {
      setIsResizing(false)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }

    window.addEventListener('pointermove', onMove, { passive: true })
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  const toggleFullscreen = () => {
    if (isFullscreen) {
      onPatch({ shape: lastNonFullscreenShapeRef.current })
    } else {
      onPatch({ shape: 'fullscreen' })
    }
  }

  const handleBubbleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, .lumina-webcam-toolbar')) {
      return
    }
    toggleFullscreen()
  }

  const adjustSize = (delta: number) => {
    const next = clamp(Number((config.size + delta).toFixed(2)), 0.12, 0.45)
    onPatch({
      size: next,
      ...(isFullscreen ? { shape: lastNonFullscreenShapeRef.current } : {})
    })
  }

  const cycleShape = () => {
    const cur: Exclude<WebcamShape, 'fullscreen'> =
      config.shape === 'fullscreen' ? lastNonFullscreenShapeRef.current : config.shape
    const idx = SHAPE_CYCLE.indexOf(cur)
    const next = SHAPE_CYCLE[(idx + 1) % SHAPE_CYCLE.length]
    onPatch({ shape: next })
  }

  const isLowLightOn = config.lookPreset === 'low-light' || config.brightness > 1.08
  const toggleLowLight = () => {
    if (isLowLightOn) {
      const p = WEBCAM_LOOK_PRESETS.natural
      onPatch({
        lookPreset: 'natural',
        brightness: p.brightness,
        contrast: p.contrast,
        saturation: p.saturation
      })
    } else {
      const p = WEBCAM_LOOK_PRESETS['low-light']
      onPatch({
        lookPreset: 'low-light',
        brightness: p.brightness,
        contrast: p.contrast,
        saturation: p.saturation
      })
    }
  }

  const videoFilterCss = buildWebcamFilterCss(config)

  return (
    <div
      className={[
        'lumina-webcam-bubble',
        `shape-${config.shape}`,
        `border-${config.borderStyle}`,
        config.shadow ? 'has-shadow' : '',
        isDragging || isResizing ? 'is-dragging' : ''
      ]
        .filter(Boolean)
        .join(' ')}
      style={{
        left: `${leftPx}px`,
        top: `${topPx}px`,
        width: `${boxW}px`,
        height: `${boxH}px`,
        opacity: config.opacity
      }}
      onPointerDown={handleDragStart}
      onDoubleClick={handleBubbleDoubleClick}
      data-testid="lumina-webcam-bubble"
      aria-label="Webcam overlay"
    >
      <video
        ref={videoRef}
        autoPlay
        muted
        playsInline
        className={`lumina-webcam-video${config.mirror ? ' is-mirrored' : ''}`}
        style={videoFilterCss !== 'none' ? { filter: videoFilterCss } : undefined}
      />

      {/* Clean Minimal Hover Toolbar */}
      <div
        className={`lumina-webcam-toolbar${isFullscreen ? ' is-fullscreen' : ''}`}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="lumina-webcam-btn"
          onClick={() => adjustSize(-0.04)}
          title="Smaller"
          aria-label="Make webcam smaller"
        >
          <Minus size={12} />
        </button>
        <button
          type="button"
          className="lumina-webcam-btn"
          onClick={() => adjustSize(0.04)}
          title="Larger"
          aria-label="Make webcam larger"
        >
          <Plus size={12} />
        </button>
        <button
          type="button"
          className={`lumina-webcam-btn${isFullscreen ? ' is-active' : ''}`}
          onClick={toggleFullscreen}
          title={isFullscreen ? 'Shrink webcam' : 'Expand webcam'}
          aria-label={isFullscreen ? 'Shrink webcam' : 'Expand webcam'}
        >
          {isFullscreen ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
        </button>
        <button
          type="button"
          className="lumina-webcam-btn"
          onClick={cycleShape}
          title="Switch shape (Circle / Rounded / 16:9)"
          aria-label="Switch webcam shape"
        >
          {config.shape === 'circle' ? (
            <Circle size={12} />
          ) : config.shape === 'cinema' ? (
            <RectangleHorizontal size={12} />
          ) : (
            <Square size={12} />
          )}
        </button>
        <button
          type="button"
          className={`lumina-webcam-btn${config.mirror ? ' is-active' : ''}`}
          onClick={() => onPatch({ mirror: !config.mirror })}
          title="Mirror camera"
          aria-label="Mirror camera"
        >
          <FlipHorizontal2 size={12} />
        </button>
        <button
          type="button"
          className={`lumina-webcam-btn${isLowLightOn ? ' is-active' : ''}`}
          onClick={toggleLowLight}
          title={isLowLightOn ? 'Turn off Low-Light boost' : 'Boost Low-Light (dark rooms)'}
          aria-label="Toggle low-light boost"
        >
          <Sun size={12} />
        </button>
        {!isRecording && (
          <button
            type="button"
            className="lumina-webcam-btn is-danger"
            onClick={(e) => {
              e.stopPropagation()
              onPatch({ enabled: false })
            }}
            title="Turn off webcam"
            aria-label="Turn off webcam"
          >
            <X size={12} />
          </button>
        )}
      </div>

      {/* Corner Drag-to-Resize Handle */}
      {!isFullscreen && (
        <div
          className="lumina-webcam-resize-handle"
          onPointerDown={handleResizeStart}
          title="Drag to resize webcam"
        />
      )}
    </div>
  )
}
