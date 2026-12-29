/**
 * webcamOverlay.ts
 *
 * Modular Picture-in-Picture & Full-Screen Webcam system for Lumina's Screen Recorder
 * and Cinematic Studio Exporter.
 *
 * Project standard: keep files under 700 lines (never beyond 800 lines).
 */

import { selectSupportedMimeType } from './recorderTypes'
import { patchWebmBlobDuration } from './webmDuration'

export type WebcamShape = 'circle' | 'rounded' | 'cinema' | 'fullscreen'
export type WebcamBorderStyle = 'glass' | 'accent' | 'minimal' | 'none'
export type WebcamCorner = 'bottom-left' | 'bottom-right' | 'top-left' | 'top-right' | 'center'
export type WebcamLookPreset = 'natural' | 'low-light' | 'studio-warm' | 'cinema'

export interface WebcamOverlayConfig {
  enabled: boolean
  shape: WebcamShape
  /** Relative size as fraction of min(width, height) when not fullscreen (0.12 .. 0.45) */
  size: number
  /** Normalized horizontal center [0.08 .. 0.92] */
  posX: number
  /** Normalized vertical center [0.08 .. 0.92] */
  posY: number
  /** Mirror camera horizontally (natural selfie view) */
  mirror: boolean
  /** Automatically shrink bubble during cinematic camera zoom-ins */
  autoShrinkOnZoom: boolean
  borderStyle: WebcamBorderStyle
  shadow: boolean
  /** 0.35 .. 1.0 */
  opacity: number
  /** Hide floating bubble while recording so Studio can composite non-destructively */
  cleanScreenCapture: boolean
  /** Preferred camera deviceId (empty = system default) */
  deviceId: string
  /** Color & low-light enhancement preset */
  lookPreset: WebcamLookPreset
  /** Exposure/brightness multiplier (0.8 .. 1.75) for dark rooms */
  brightness: number
  /** Contrast multiplier (0.85 .. 1.4) */
  contrast: number
  /** Saturation multiplier (0.8 .. 1.4) */
  saturation: number
  /** Soft monitor-edge fill light to physically illuminate face in a dark room */
  screenFillLight: boolean
}

export const WEBCAM_LOOK_PRESETS: Record<
  WebcamLookPreset,
  { label: string; brightness: number; contrast: number; saturation: number; warmth: number }
> = {
  natural: { label: 'Natural', brightness: 1.0, contrast: 1.0, saturation: 1.0, warmth: 0 },
  'low-light': { label: 'Low-Light', brightness: 1.32, contrast: 1.08, saturation: 1.12, warmth: 0.04 },
  'studio-warm': { label: 'Studio', brightness: 1.22, contrast: 1.12, saturation: 1.16, warmth: 0.09 },
  cinema: { label: 'Cinema', brightness: 1.12, contrast: 1.2, saturation: 1.08, warmth: 0.03 }
}

export const DEFAULT_WEBCAM_CONFIG: WebcamOverlayConfig = {
  enabled: false,
  shape: 'circle',
  size: 0.22,
  posX: 0.14,
  posY: 0.82,
  mirror: true,
  autoShrinkOnZoom: true,
  borderStyle: 'glass',
  shadow: true,
  opacity: 1,
  cleanScreenCapture: false,
  deviceId: '',
  lookPreset: 'natural',
  brightness: 1.0,
  contrast: 1.0,
  saturation: 1.0,
  screenFillLight: false
}

/** Builds a GPU-accelerated CSS/Canvas filter string for low-light & studio color grading. */
export function buildWebcamFilterCss(config: Pick<WebcamOverlayConfig, 'lookPreset' | 'brightness' | 'contrast' | 'saturation'>): string {
  const b = clamp(config.brightness ?? 1, 0.8, 1.75)
  const c = clamp(config.contrast ?? 1, 0.85, 1.4)
  const s = clamp(config.saturation ?? 1, 0.8, 1.4)
  const warmth = WEBCAM_LOOK_PRESETS[config.lookPreset ?? 'natural']?.warmth ?? 0
  if (
    Math.abs(b - 1) < 0.01 &&
    Math.abs(c - 1) < 0.01 &&
    Math.abs(s - 1) < 0.01 &&
    warmth < 0.01
  ) {
    return 'none'
  }
  const parts = [
    `brightness(${b.toFixed(2)})`,
    `contrast(${c.toFixed(2)})`,
    `saturate(${s.toFixed(2)})`
  ]
  if (warmth > 0) {
    parts.push(`sepia(${warmth.toFixed(2)})`)
  }
  return parts.join(' ')
}

export interface WebcamDeviceInfo {
  deviceId: string
  label: string
}

export interface RecordedWebcamTrack {
  blob: Blob
  url: string
  mimeType: string
  /** True when the live bubble was hidden during capture so Studio should show it by default */
  cleanScreenCapture: boolean
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v))
}

/** Maps a named corner preset to normalized center coordinates. */
export function getCornerCoordinates(corner: WebcamCorner): { posX: number; posY: number } {
  switch (corner) {
    case 'top-left':
      return { posX: 0.14, posY: 0.18 }
    case 'top-right':
      return { posX: 0.86, posY: 0.18 }
    case 'bottom-left':
      return { posX: 0.14, posY: 0.82 }
    case 'bottom-right':
      return { posX: 0.86, posY: 0.82 }
    case 'center':
      return { posX: 0.5, posY: 0.5 }
  }
}

/** Lists available video input (webcam) devices safely. */
export async function listWebcamDevices(): Promise<WebcamDeviceInfo[]> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.enumerateDevices !== 'function'
  ) {
    return []
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices()
    return devices
      .filter((d) => d.kind === 'videoinput')
      .map((d, idx) => ({
        deviceId: d.deviceId,
        label: d.label?.trim() || `Camera ${idx + 1}`
      }))
  } catch {
    return []
  }
}

/** Opens a high-definition (1920×1080@30fps ideal, graceful 720p/default fallback) webcam MediaStream. */
export async function openWebcamStream(deviceId?: string): Promise<MediaStream> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== 'function'
  ) {
    throw new Error('Webcam capture is not supported in this environment.')
  }
  const hdConstraints: MediaTrackConstraints = {
    width: { ideal: 1920, min: 640 },
    height: { ideal: 1080, min: 360 },
    frameRate: { ideal: 30 },
    ...(deviceId ? { deviceId: { exact: deviceId } } : {})
  }
  try {
    return await navigator.mediaDevices.getUserMedia({ video: hdConstraints, audio: false })
  } catch (err) {
    const errName = err instanceof DOMException || err instanceof Error ? err.name : ''
    // Do not retry if the user explicitly denied permission or no camera hardware exists
    if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError' || errName === 'NotFoundError') {
      throw err
    }
    try {
      return await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
        audio: false
      })
    } catch {
      // Final fallback to unconstrained default camera
      return navigator.mediaDevices.getUserMedia({ video: true, audio: false })
    }
  }
}

/**
 * Records a synchronized webcam-only video track alongside the main screen recording
 * so Studio can non-destructively resize, reposition, switch shapes/fullscreen, or
 * auto-shrink the webcam on zoom-ins after recording finishes.
 */
export class WebcamTrackRecorder {
  private recorder: MediaRecorder | null = null
  private chunks: Blob[] = []
  private mimeType = 'video/webm'
  private startedAt = 0
  private cleanScreenCapture = false

  start(stream: MediaStream, cleanScreenCapture: boolean): void {
    this.dispose()
    this.cleanScreenCapture = cleanScreenCapture
    this.chunks = []
    this.mimeType = selectSupportedMimeType()
    const supportsMime =
      typeof MediaRecorder !== 'undefined' &&
      typeof MediaRecorder.isTypeSupported === 'function' &&
      MediaRecorder.isTypeSupported(this.mimeType)

    const videoOnlyStream = new MediaStream(stream.getVideoTracks())
    this.recorder = new MediaRecorder(videoOnlyStream, {
      ...(supportsMime ? { mimeType: this.mimeType } : {}),
      videoBitsPerSecond: 4_500_000
    })
    if (this.recorder.mimeType) {
      this.mimeType = this.recorder.mimeType
    }
    this.recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) this.chunks.push(ev.data)
    }
    this.startedAt = Date.now()
    this.recorder.start(1000)
  }

  pause(): void {
    if (this.recorder?.state === 'recording') {
      this.recorder.pause()
    }
  }

  resume(): void {
    if (this.recorder?.state === 'paused') {
      this.recorder.resume()
    }
  }

  async stop(): Promise<RecordedWebcamTrack | null> {
    const rec = this.recorder
    if (!rec) return null
    const durationMs = Math.max(500, Date.now() - this.startedAt)
    const cleanScreen = this.cleanScreenCapture

    const rawBlob = await new Promise<Blob | null>((resolve) => {
      if (rec.state === 'inactive') {
        resolve(this.chunks.length > 0 ? new Blob(this.chunks, { type: this.mimeType }) : null)
        return
      }
      rec.onstop = () => {
        resolve(this.chunks.length > 0 ? new Blob(this.chunks, { type: this.mimeType }) : null)
      }
      rec.onerror = () => resolve(null)
      try {
        rec.stop()
      } catch {
        resolve(null)
      }
    })

    this.recorder = null
    this.chunks = []
    if (!rawBlob || rawBlob.size === 0) return null

    const patched = await patchWebmBlobDuration(rawBlob, durationMs)
    const url = URL.createObjectURL(patched)
    return {
      blob: patched,
      url,
      mimeType: patched.type || this.mimeType,
      cleanScreenCapture: cleanScreen
    }
  }

  dispose(): void {
    if (this.recorder) {
      try {
        if (this.recorder.state !== 'inactive') this.recorder.stop()
      } catch {
        // Ignore stop errors
      }
      this.recorder = null
    }
    this.chunks = []
  }
}

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + rad, y)
  ctx.lineTo(x + w - rad, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad)
  ctx.lineTo(x + w, y + h - rad)
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h)
  ctx.lineTo(x + rad, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad)
  ctx.lineTo(x, y + rad)
  ctx.quadraticCurveTo(x, y, x + rad, y)
  ctx.closePath()
}

/**
 * Draws the webcam overlay onto a Studio preview or export canvas.
 * Supports Full Screen, Circle, Rounded Square, Cinema 16:9, Auto-Shrink on Zoom,
 * Mirror flip, Border styles, Shadow, Opacity, and distortion-free cover crop.
 */
export function drawWebcamOverlay(
  ctx: CanvasRenderingContext2D,
  webcamVideo: HTMLVideoElement | null,
  dstW: number,
  dstH: number,
  config: WebcamOverlayConfig | undefined,
  cameraZoom = 1
): void {
  if (!config || !config.enabled || !webcamVideo || webcamVideo.readyState < 2) return
  const vw = webcamVideo.videoWidth
  const vh = webcamVideo.videoHeight
  if (!vw || !vh) return

  const isFullscreen = config.shape === 'fullscreen'
  const minSide = Math.min(dstW, dstH)

  // Smooth auto-shrink when cinematic camera zooms in (never blocks zoomed UI)
  const zoomShrink =
    !isFullscreen && config.autoShrinkOnZoom && cameraZoom > 1.04
      ? 1 - clamp((cameraZoom - 1) / 1.2, 0, 1) * 0.34
      : 1

  let boxW: number
  let boxH: number
  let boxX: number
  let boxY: number
  let cornerRadius: number

  if (isFullscreen) {
    boxW = dstW
    boxH = dstH
    boxX = 0
    boxY = 0
    cornerRadius = 0
  } else {
    const baseSize = clamp(config.size, 0.12, 0.45) * minSide * zoomShrink
    if (config.shape === 'cinema') {
      boxW = baseSize * 1.48
      boxH = baseSize * 0.92
      cornerRadius = Math.round(boxH * 0.16)
    } else if (config.shape === 'rounded') {
      boxW = baseSize
      boxH = baseSize
      cornerRadius = Math.round(baseSize * 0.24)
    } else {
      // circle
      boxW = baseSize
      boxH = baseSize
      cornerRadius = boxW / 2
    }

    const margin = minSide * 0.03
    const cx = clamp(config.posX, 0.05, 0.95) * dstW
    const cy = clamp(config.posY, 0.05, 0.95) * dstH
    boxX = clamp(cx - boxW / 2, margin, Math.max(margin, dstW - boxW - margin))
    boxY = clamp(cy - boxH / 2, margin, Math.max(margin, dstH - boxH - margin))
  }

  // Compute distortion-free center-cover source crop
  const srcAspect = vw / vh
  const boxAspect = boxW / Math.max(1, boxH)
  let sx = 0
  let sy = 0
  let sw = vw
  let sh = vh
  if (srcAspect > boxAspect) {
    sw = vh * boxAspect
    sx = (vw - sw) / 2
  } else {
    sh = vw / boxAspect
    sy = (vh - sh) / 2
  }

  ctx.save()
  ctx.globalAlpha = clamp(config.opacity, 0.35, 1)
  ctx.imageSmoothingEnabled = true
  if ('imageSmoothingQuality' in ctx) {
    ctx.imageSmoothingQuality = 'high'
  }

  // 1. Soft studio drop shadow (zero-blur layered fill for fast 30fps preview)
  if (!isFullscreen && config.shadow) {
    ctx.save()
    const shadowPad = Math.max(4, minSide * 0.012)
    ctx.fillStyle = 'rgba(0, 0, 0, 0.34)'
    if (config.shape === 'circle') {
      ctx.beginPath()
      ctx.arc(boxX + boxW / 2, boxY + boxH / 2 + shadowPad * 0.9, boxW / 2 + shadowPad * 0.5, 0, Math.PI * 2)
      ctx.fill()
    } else {
      traceRoundedRect(
        ctx,
        boxX - shadowPad * 0.4,
        boxY + shadowPad * 0.7,
        boxW + shadowPad * 0.8,
        boxH + shadowPad * 0.4,
        cornerRadius + shadowPad * 0.4
      )
      ctx.fill()
    }
    ctx.restore()
  }

  // 2. Clip to chosen shape & draw webcam video with low-light / studio color grading
  ctx.save()
  const filterCss = buildWebcamFilterCss(config)
  if (filterCss !== 'none' && 'filter' in ctx) {
    ctx.filter = filterCss
  }
  if (isFullscreen) {
    // No clip needed
  } else if (config.shape === 'circle') {
    ctx.beginPath()
    ctx.arc(boxX + boxW / 2, boxY + boxH / 2, boxW / 2, 0, Math.PI * 2)
    ctx.clip()
  } else {
    traceRoundedRect(ctx, boxX, boxY, boxW, boxH, cornerRadius)
    ctx.clip()
  }

  if (config.mirror) {
    ctx.translate(boxX + boxW, boxY)
    ctx.scale(-1, 1)
    ctx.drawImage(webcamVideo, sx, sy, sw, sh, 0, 0, boxW, boxH)
  } else {
    ctx.drawImage(webcamVideo, sx, sy, sw, sh, boxX, boxY, boxW, boxH)
  }
  ctx.restore()

  // 3. Border / Ring styling
  if (!isFullscreen && config.borderStyle !== 'none') {
    ctx.save()
    const strokeW = Math.max(2, minSide * 0.0045)
    if (config.borderStyle === 'accent' && typeof ctx.createLinearGradient === 'function') {
      const ringGrad = ctx.createLinearGradient(boxX, boxY, boxX + boxW, boxY + boxH)
      ringGrad.addColorStop(0, '#818cf8')
      ringGrad.addColorStop(0.5, '#c084fc')
      ringGrad.addColorStop(1, '#38bdf8')
      ctx.strokeStyle = ringGrad
      ctx.lineWidth = strokeW * 1.45
    } else if (config.borderStyle === 'glass') {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.36)'
      ctx.lineWidth = strokeW * 1.15
    } else {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)'
      ctx.lineWidth = Math.max(1.5, strokeW * 0.75)
    }

    if (config.shape === 'circle') {
      ctx.beginPath()
      ctx.arc(boxX + boxW / 2, boxY + boxH / 2, boxW / 2 - ctx.lineWidth / 2, 0, Math.PI * 2)
      ctx.stroke()
    } else {
      traceRoundedRect(
        ctx,
        boxX + ctx.lineWidth / 2,
        boxY + ctx.lineWidth / 2,
        boxW - ctx.lineWidth,
        boxH - ctx.lineWidth,
        cornerRadius
      )
      ctx.stroke()
    }
    ctx.restore()
  }

  ctx.restore()
}
