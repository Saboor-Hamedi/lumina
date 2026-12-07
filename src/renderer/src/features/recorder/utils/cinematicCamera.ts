/**
 * cinematicCamera.ts
 *
 * Screen-Studio-grade cinematic camera solver & lightweight cursor/click telemetry
 * recorder for Lumina's Screen Recorder & Studio Exporter.
 *
 * Project standard: please keep files under 700 lines (and never go beyond 800 lines).
 * Keep telemetry capture, aspect-ratio sizing, and deterministic camera interpolation
 * cleanly isolated here so `shortsStudio.ts` and `recorderEngine.ts` stay focused.
 */

export type CinematicAspectRatio = '9:16' | '16:9' | '1:1'

export interface CursorSample {
  /** Recording elapsed timestamp in seconds */
  t: number
  /** Normalized X coordinate in [0, 1] */
  x: number
  /** Normalized Y coordinate in [0, 1] */
  y: number
}

export interface ClickEvent {
  /** Recording elapsed timestamp in seconds */
  t: number
  /** Normalized X coordinate in [0, 1] */
  x: number
  /** Normalized Y coordinate in [0, 1] */
  y: number
}

export interface RecordingTelemetry {
  samples: CursorSample[]
  clicks: ClickEvent[]
  viewportW: number
  viewportH: number
}

export interface CinematicSettings {
  /** Smooth spring zoom-in toward recorded clicks, gliding back out on pauses */
  autoZoom: boolean
  /** Peak zoom multiplier during click focus (1.25 .. 2.2) */
  autoZoomStrength: number
  /** Subtle 3D perspective tilt + smooth intro scale/lift reveal */
  tilt3D: boolean
  /** Crisp expanding accent ring at each recorded click point */
  clickRipples: boolean
}

export const DEFAULT_CINEMATIC_SETTINGS: CinematicSettings = {
  autoZoom: true,
  autoZoomStrength: 1.55,
  tilt3D: true,
  clickRipples: true
}

export interface ActiveClickRipple {
  x: number
  y: number
  /** 0 (just clicked) .. 1 (faded out) */
  progress: number
}

export interface CinematicCameraFrame {
  zoom: number
  focusX: number
  focusY: number
  /** Smooth intro scale factor (0.86 -> 1.0 over first 0.95s) */
  introScale: number
  /** Smooth intro vertical lift in normalized height units */
  introLiftNorm: number
  /** True 3D Y-axis yaw rotation in degrees (-14 .. 14) */
  rotateYDeg: number
  /** True 3D X-axis pitch rotation in degrees (-9 .. 9) */
  rotateXDeg: number
  /** Subtle horizontal/vertical affine skew fallback */
  skewX: number
  skewY: number
  perspectiveScaleX: number
  perspectiveScaleY: number
  /** Specular glass sheen offset (-1 .. 1) driven by 3D rotation & time */
  sheenPos: number
  /** Active expanding click ripples at this timestamp */
  ripples: ActiveClickRipple[]
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v))
}

/** Smooth cubic ease-out curve for natural Apple-keynote deceleration. */
function easeOutCubic(t: number): number {
  const c = clamp(t, 0, 1)
  return 1 - Math.pow(1 - c, 3)
}

/** Smooth quintic S-curve for silky camera zoom-in / zoom-out transitions. */
function smootherstep(t: number): number {
  const c = clamp(t, 0, 1)
  return c * c * c * (c * (c * 6 - 15) + 10)
}

/** Returns export and live-preview pixel dimensions for a chosen aspect ratio. */
export function getAspectDimensions(aspect: CinematicAspectRatio = '9:16'): {
  exportW: number
  exportH: number
  previewW: number
  previewH: number
} {
  if (aspect === '16:9') {
    return { exportW: 1920, exportH: 1080, previewW: 1280, previewH: 720 }
  }
  if (aspect === '1:1') {
    return { exportW: 1080, exportH: 1080, previewW: 720, previewH: 720 }
  }
  return { exportW: 1080, exportH: 1920, previewW: 720, previewH: 1280 }
}

/**
 * Lightweight passive pointer/click telemetry recorder attached during screen capture.
 * Samples at most 30Hz with zero DOM reads or layout thrashing.
 */
export class CursorTelemetryRecorder {
  private samples: CursorSample[] = []
  private clicks: ClickEvent[] = []
  private lastSampleAt = 0
  private getElapsedMs: () => number
  private isPausedCheck: () => boolean
  private active = false
  private viewportW = 1920
  private viewportH = 1080

  constructor(getElapsedMs: () => number, isPausedCheck: () => boolean) {
    this.getElapsedMs = getElapsedMs
    this.isPausedCheck = isPausedCheck
  }

  private handlePointerMove = (e: PointerEvent): void => {
    if (!this.active || this.isPausedCheck()) return
    const now = performance.now()
    if (now - this.lastSampleAt < 33) return // ~30Hz cap
    this.lastSampleAt = now
    const w = Math.max(1, window.innerWidth || this.viewportW)
    const h = Math.max(1, window.innerHeight || this.viewportH)
    this.samples.push({
      t: Math.round(this.getElapsedMs()) / 1000,
      x: clamp(e.clientX / w, 0, 1),
      y: clamp(e.clientY / h, 0, 1)
    })
    // Cap at 60 minutes @ 30Hz (108k samples) to guarantee bounded memory
    if (this.samples.length > 108_000) {
      this.samples.shift()
    }
  }

  private handlePointerDown = (e: PointerEvent): void => {
    if (!this.active || this.isPausedCheck()) return
    const w = Math.max(1, window.innerWidth || this.viewportW)
    const h = Math.max(1, window.innerHeight || this.viewportH)
    const x = clamp(e.clientX / w, 0, 1)
    const y = clamp(e.clientY / h, 0, 1)
    const t = Math.round(this.getElapsedMs()) / 1000
    this.clicks.push({ t, x, y })
    this.samples.push({ t, x, y })
  }

  /** Starts capturing passive cursor and click telemetry. */
  start(): void {
    this.stop()
    if (typeof window === 'undefined') return
    this.samples = []
    this.clicks = []
    this.lastSampleAt = 0
    this.viewportW = Math.max(1, window.innerWidth || 1920)
    this.viewportH = Math.max(1, window.innerHeight || 1080)
    this.active = true
    window.addEventListener('pointermove', this.handlePointerMove, { capture: true, passive: true })
    window.addEventListener('pointerdown', this.handlePointerDown, { capture: true, passive: true })
  }

  /** Stops capturing and returns the recorded telemetry snapshot. */
  stop(): RecordingTelemetry {
    if (this.active && typeof window !== 'undefined') {
      window.removeEventListener('pointermove', this.handlePointerMove, true)
      window.removeEventListener('pointerdown', this.handlePointerDown, true)
    }
    this.active = false
    return {
      samples: this.samples,
      clicks: this.clicks,
      viewportW: this.viewportW,
      viewportH: this.viewportH
    }
  }
}

/**
 * Pure deterministic cinematic camera evaluator for any playback/export timestamp `timeSec`.
 * Works identically when scrubbing backwards, forwards, or exporting frame-by-frame.
 */
export function evaluateCinematicFrame(
  timeSec: number,
  clipStartSec: number,
  telemetry: RecordingTelemetry | undefined,
  cinematic: CinematicSettings | undefined,
  base: { zoom: number; focusX: number; focusY: number }
): CinematicCameraFrame {
  const settings = cinematic ?? DEFAULT_CINEMATIC_SETTINGS
  let zoom = base.zoom
  let focusX = base.focusX
  let focusY = base.focusY

  // 1. Auto-Zoom toward recorded clicks with silky quintic ease-in / hold / ease-out
  if (settings.autoZoom && telemetry && telemetry.clicks.length > 0) {
    const zoomInDur = 0.42
    const holdDur = 1.25
    const zoomOutDur = 0.65
    const peakBoost = clamp(settings.autoZoomStrength, 1.15, 2.2) - 1

    let totalWeight = 0
    let weightedX = 0
    let weightedY = 0
    let maxEnvelope = 0

    for (let i = 0; i < telemetry.clicks.length; i++) {
      const click = telemetry.clicks[i]
      const dt = timeSec - click.t
      if (dt < -zoomInDur || dt > holdDur + zoomOutDur) continue

      let env = 0
      if (dt < 0) {
        env = smootherstep(1 + dt / zoomInDur)
      } else if (dt <= holdDur) {
        env = 1
      } else {
        env = 1 - smootherstep((dt - holdDur) / zoomOutDur)
      }

      if (env > 0.001) {
        maxEnvelope = Math.max(maxEnvelope, env)
        totalWeight += env
        weightedX += click.x * env
        weightedY += click.y * env
      }
    }

    if (maxEnvelope > 0.001 && totalWeight > 0) {
      const targetX = weightedX / totalWeight
      const targetY = weightedY / totalWeight
      zoom = clamp(base.zoom + peakBoost * maxEnvelope, 1, 2.5)
      focusX = base.focusX + (targetX - base.focusX) * maxEnvelope
      focusY = base.focusY + (targetY - base.focusY) * maxEnvelope
    }
  }

  // 2. Smooth 3D Perspective Stage & Dramatic Keynote Intro Sweep
  let introScale = 1
  let introLiftNorm = 0
  let rotateYDeg = 0
  let rotateXDeg = 0
  let skewX = 0
  let skewY = 0
  let perspectiveScaleX = 1
  let perspectiveScaleY = 1
  let sheenPos = 0

  if (settings.tilt3D) {
    const localTime = Math.max(0, timeSec - clipStartSec)
    const introT = easeOutCubic(localTime / 0.95)
    const introInv = 1 - introT
    introScale = 0.86 + 0.14 * introT
    introLiftNorm = introInv * 0.048

    // Gentle living camera float + dynamic 3D banking toward active focus/clicks
    const offsetX = focusX - 0.5
    const offsetY = focusY - 0.5
    const idleBreathY = Math.sin(localTime * 0.85) * 2.2
    const idleBreathX = Math.cos(localTime * 0.65) * 1.4
    const zoomBank = clamp((zoom - 1) * 1.15 + 0.45, 0.45, 1.35)

    // Hero 3D intro sweeps from -12deg yaw / +7deg pitch into a living floating angle
    rotateYDeg = clamp(
      -introInv * 12.5 + -offsetX * 15 * zoomBank + idleBreathY,
      -15,
      15
    )
    rotateXDeg = clamp(
      introInv * 7.5 + offsetY * 9 * zoomBank + idleBreathX,
      -10,
      10
    )

    skewX = clamp((-rotateYDeg / 15) * 0.028, -0.032, 0.032)
    skewY = clamp((rotateXDeg / 10) * 0.022, -0.026, 0.026)
    perspectiveScaleX = Math.cos((rotateYDeg * Math.PI) / 180)
    perspectiveScaleY = Math.cos((rotateXDeg * Math.PI) / 180)
    sheenPos = clamp(rotateYDeg / 14 + Math.sin(localTime * 0.5) * 0.25, -1, 1)
  }

  // 3. Expanding Click Ripples
  const ripples: ActiveClickRipple[] = []
  if (settings.clickRipples && telemetry && telemetry.clicks.length > 0) {
    const rippleDur = 0.6
    for (let i = 0; i < telemetry.clicks.length; i++) {
      const click = telemetry.clicks[i]
      const dt = timeSec - click.t
      if (dt >= 0 && dt <= rippleDur) {
        ripples.push({
          x: click.x,
          y: click.y,
          progress: clamp(dt / rippleDur, 0, 1)
        })
      }
    }
  }

  return {
    zoom,
    focusX,
    focusY,
    introScale,
    introLiftNorm,
    rotateYDeg,
    rotateXDeg,
    skewX,
    skewY,
    perspectiveScaleX,
    perspectiveScaleY,
    sheenPos,
    ripples
  }
}

let cachedCardBuffer: HTMLCanvasElement | null = null

/**
 * Draws an offscreen rounded video card onto `ctx` with genuine 3D perspective
 * foreshortening (multi-strip perspective projection), specular glass sheen,
 * and soft deep studio floor shadow.
 */
export function drawPerspective3DCard(
  ctx: CanvasRenderingContext2D,
  cardCanvas: HTMLCanvasElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  camera: CinematicCameraFrame,
  dstW: number,
  dstH: number
): void {
  const cx = dx + dw / 2
  const cy = dy + dh / 2 + camera.introLiftNorm * dstH
  const yawRad = (camera.rotateYDeg * Math.PI) / 180
  const pitchRad = (camera.rotateXDeg * Math.PI) / 180
  const cosY = Math.cos(yawRad)
  const sinY = Math.sin(yawRad)
  const sinX = Math.sin(pitchRad)
  const scaledW = dw * camera.introScale * cosY
  const scaledH = dh * camera.introScale * Math.cos(pitchRad)
  const focal = Math.max(dw, dh) * 1.95

  // 1. Fast zero-blur layered ambient floor shadow (10x faster than Canvas shadowBlur)
  ctx.save()
  const shadowOffsetX = -sinY * dstW * 0.04
  const shadowOffsetY = Math.min(dstW, dstH) * 0.032 + sinX * dstH * 0.018
  const baseRadius = Math.round(Math.min(dstW, dstH) * 0.024)
  const layers = [
    { pad: Math.min(dstW, dstH) * 0.028, alpha: 0.14 },
    { pad: Math.min(dstW, dstH) * 0.012, alpha: 0.24 }
  ]
  for (const layer of layers) {
    ctx.fillStyle = `rgba(0, 0, 0, ${layer.alpha})`
    ctx.beginPath()
    ctx.roundRect?.(
      cx - scaledW * 0.48 - layer.pad + shadowOffsetX,
      cy - scaledH * 0.47 - layer.pad + shadowOffsetY,
      scaledW * 0.96 + layer.pad * 2,
      scaledH * 0.94 + layer.pad * 2,
      baseRadius + layer.pad * 0.6
    )
    ctx.fill()
  }
  ctx.restore()

  // 2. Crisp multi-strip true perspective projection
  // Integer-snapped destination edges + exact proportional source slices prevent
  // horizontal stretching and double-bilinear blur on UI text.
  const baseLeft = cx - scaledW / 2
  const isNearlyFlat = Math.abs(camera.rotateYDeg) < 0.35 && Math.abs(camera.rotateXDeg) < 0.35

  ctx.save()
  ctx.imageSmoothingEnabled = true
  if ('imageSmoothingQuality' in ctx) {
    ctx.imageSmoothingQuality = 'high'
  }

  if (isNearlyFlat) {
    ctx.drawImage(
      cardCanvas,
      0,
      0,
      cardCanvas.width,
      cardCanvas.height,
      Math.round(baseLeft),
      Math.round(cy - scaledH / 2),
      Math.round(scaledW),
      Math.round(scaledH)
    )
  } else {
    const strips = dstW > 1400 ? 64 : 48
    const totalLeftPx = Math.round(baseLeft)
    const totalRightPx = Math.round(baseLeft + scaledW)
    const totalSpanPx = Math.max(1, totalRightPx - totalLeftPx)

    for (let i = 0; i < strips; i++) {
      const ix0 = totalLeftPx + Math.round((i / strips) * totalSpanPx)
      const ix1 = totalLeftPx + Math.round(((i + 1) / strips) * totalSpanPx)
      const drawW = ix1 - ix0
      if (drawW <= 0) continue

      const t0 = (ix0 - totalLeftPx) / totalSpanPx
      const t1 = (ix1 - totalLeftPx) / totalSpanPx
      const tMid = (t0 + t1) * 0.5
      const relX = (tMid - 0.5) * dw * camera.introScale
      // Depth z from Y-axis rotation: closer edge gets larger, farther edge tapers cleanly
      const z = relX * sinY
      const persp = focal / Math.max(focal * 0.45, focal + z)
      const stripH = scaledH * persp
      const pitchShiftY = relX * sinX * 0.14
      const drawY = cy - stripH / 2 + pitchShiftY

      const srcX0 = t0 * cardCanvas.width
      const srcW = Math.max(0.5, (t1 - t0) * cardCanvas.width)

      ctx.drawImage(
        cardCanvas,
        srcX0,
        0,
        srcW,
        cardCanvas.height,
        ix0,
        drawY,
        drawW,
        stripH
      )
    }
  }

  // 3. Lightweight diagonal specular glass reflection (standard alpha blend — zero composite cost)
  if (typeof ctx.createLinearGradient === 'function') {
    const sheenX = cx + camera.sheenPos * scaledW * 0.45
    const grad = ctx.createLinearGradient(
      sheenX - scaledW * 0.35,
      cy - scaledH * 0.5,
      sheenX + scaledW * 0.35,
      cy + scaledH * 0.5
    )
    grad.addColorStop(0, 'rgba(255, 255, 255, 0)')
    grad.addColorStop(0.47, 'rgba(255, 255, 255, 0.045)')
    grad.addColorStop(0.53, 'rgba(255, 255, 255, 0.07)')
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)')
    ctx.fillStyle = grad
    ctx.fillRect(cx - scaledW / 2, cy - scaledH / 2, scaledW, scaledH)
  }
  ctx.restore()
}

/** Returns a reusable offscreen canvas buffer sized to `(w, h)` for zero-GC 3D card rendering. */
export function getReusableCardBuffer(w: number, h: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null
  const iw = Math.max(1, Math.round(w))
  const ih = Math.max(1, Math.round(h))
  if (!cachedCardBuffer) {
    cachedCardBuffer = document.createElement('canvas')
  }
  if (cachedCardBuffer.width !== iw) cachedCardBuffer.width = iw
  if (cachedCardBuffer.height !== ih) cachedCardBuffer.height = ih
  return cachedCardBuffer
}
