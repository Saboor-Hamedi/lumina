import React, { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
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

export interface LuminaWebcamBubbleProps {
  config: WebcamOverlayConfig
  isRecording: boolean
  /** Hide live bubble when Review or Studio modal is open so it never sits behind modals */
  suppressed?: boolean
  /** Bottom viewport clearance (px) reserved for LuminaRecordingDock when webcam is expanded */
  dockClearanceBottom?: number
  onPatch: (patch: Partial<WebcamOverlayConfig>) => void
  onStreamChange: (stream: MediaStream | null) => void
  onError?: (message: string) => void
}

const SHAPE_CYCLE: readonly Exclude<WebcamShape, 'fullscreen'>[] = ['circle', 'rounded', 'cinema']

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v))
}

export const LuminaWebcamBubble: React.FC<LuminaWebcamBubbleProps> = ({
  config,
  isRecording,
  suppressed = false,
  dockClearanceBottom = 28,
  onPatch,
  onStreamChange,
  onError
}) => {
  const bubbleRef = useRef<HTMLDivElement | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const lastNonFullscreenShapeRef = useRef<Exclude<WebcamShape, 'fullscreen'>>('circle')

  const [isDragging, setIsDragging] = useState(false)
  const [isResizing, setIsResizing] = useState(false)
  const [activeStream, setActiveStream] = useState<MediaStream | null>(null)
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 720
  }))

  const bindVideoRef = useCallback((el: HTMLVideoElement | null) => {
    videoRef.current = el
    if (el && streamRef.current && el.srcObject !== streamRef.current) {
      el.srcObject = streamRef.current
      void el.play().catch(() => {})
    }
  }, [])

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
      setActiveStream(null)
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
        setActiveStream(stream)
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
    if (videoRef.current && activeStream && videoRef.current.srcObject !== activeStream) {
      videoRef.current.srcObject = activeStream
      void videoRef.current.play().catch(() => {})
    }
  }, [activeStream, config.shape])

  // Keep webcam video playing seamlessly when switching between Lumina and other apps
  useEffect(() => {
    if (!activeStream) return
    const resumeVideo = () => {
      const v = videoRef.current
      if (v && v.srcObject && v.paused) {
        void v.play().catch(() => {})
      }
    }
    document.addEventListener('visibilitychange', resumeVideo)
    window.addEventListener('focus', resumeVideo)
    return () => {
      document.removeEventListener('visibilitychange', resumeVideo)
      window.removeEventListener('focus', resumeVideo)
    }
  }, [activeStream])

  if (!config.enabled || suppressed) return null

  const isFullscreen = config.shape === 'fullscreen'
  const minSide = Math.min(viewport.w, viewport.h)
  const basePx = Math.round(clamp(config.size, 0.12, 0.45) * minSide)

  // Expanded webcam stays titlebar-safe at top AND reserves clearance above LuminaRecordingDock at bottom
  const titlebarSafeTop = 48
  const safeBottom = Math.max(28, dockClearanceBottom)
  const availableExpandedH = Math.max(200, viewport.h - titlebarSafeTop - safeBottom)
  const expandedMaxW = Math.max(320, Math.min(920, viewport.w - 48))
  const expandedMaxH = Math.min(620, availableExpandedH)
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
    ? Math.round(titlebarSafeTop + Math.max(0, (availableExpandedH - boxH) / 2))
    : Math.round(clamp(config.posY * viewport.h - boxH / 2, titlebarSafeTop, Math.max(titlebarSafeTop, viewport.h - boxH - margin)))

  const handleDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isFullscreen) return
    if ((e.target as HTMLElement).closest('button, .lumina-webcam-toolbar, .lumina-webcam-resize-handle')) {
      return
    }
    const el = bubbleRef.current
    if (!el) return
    e.preventDefault()
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // Ignore synthetic events in tests
    }

    const startX = e.clientX
    const startY = e.clientY
    const minDx = margin - leftPx
    const maxDx = Math.max(margin, viewport.w - boxW - margin) - leftPx
    const minDy = titlebarSafeTop - topPx
    const maxDy = Math.max(titlebarSafeTop, viewport.h - boxH - margin) - topPx
    let lastDx = 0
    let lastDy = 0
    setIsDragging(true)

    const onMove = (ev: PointerEvent) => {
      lastDx = clamp(ev.clientX - startX, minDx, maxDx)
      lastDy = clamp(ev.clientY - startY, minDy, maxDy)
      // Direct GPU transform — zero React re-renders during drag for instant 120fps feel
      el.style.transform = `translate3d(${lastDx}px, ${lastDy}px, 0)`
    }

    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      try {
        el.releasePointerCapture(e.pointerId)
      } catch {
        // Ignore if capture was already released
      }

      if (Math.abs(lastDx) > 0.5 || Math.abs(lastDy) > 0.5) {
        const finalLeft = Math.round(leftPx + lastDx)
        const finalTop = Math.round(topPx + lastDy)
        // Lock final pixel coordinates BEFORE clearing transform while transition: none is active
        el.style.left = `${finalLeft}px`
        el.style.top = `${finalTop}px`
        el.style.transform = ''

        const finalCenterX = finalLeft + boxW / 2
        const finalCenterY = finalTop + boxH / 2
        onPatch({
          posX: Number(clamp(finalCenterX / Math.max(1, viewport.w), 0, 1).toFixed(4)),
          posY: Number(clamp(finalCenterY / Math.max(1, viewport.h), 0, 1).toFixed(4))
        })

        // Keep .is-dragging (transition: none) until React commits the new left/top
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            setIsDragging(false)
          })
        })
      } else {
        el.style.transform = ''
        setIsDragging(false)
      }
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

  const bubbleNode = (
    <div
      ref={bubbleRef}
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
        ref={bindVideoRef}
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
          data-lumina-tooltip="Drag to resize webcam"
        />
      )}
    </div>
  )

  return typeof document !== 'undefined' ? createPortal(bubbleNode, document.body) : bubbleNode
}
