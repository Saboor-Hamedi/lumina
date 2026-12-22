import { saveRecordedClipWithPicker } from './recorderEngine'
import { buildRecordingFilename, selectSupportedMimeType } from './recorderTypes'
import { patchWebmBlobDuration } from './webmDuration'
import {
  DEFAULT_CINEMATIC_SETTINGS,
  drawPerspective3DCard,
  evaluateCinematicFrame,
  getAspectDimensions,
  getReusableCardBuffer,
  type CinematicAspectRatio,
  type CinematicSettings,
  type RecordingTelemetry
} from './cinematicCamera'
import {
  drawWebcamOverlay,
  type WebcamOverlayConfig
} from './webcamOverlay'
import {
  computeMusicGainAtTime,
  computeMusicPlaybackTime,
  type MusicTrackConfig
} from './audioMixer'

export {
  DEFAULT_CINEMATIC_SETTINGS,
  getAspectDimensions,
  type CinematicAspectRatio,
  type CinematicSettings,
  type RecordingTelemetry
}

export type ShortLayoutMode = 'studio-frame' | 'focus-crop'

export interface ShortBackdropPreset {
  id: string
  label: string
  stops: [string, string, string]
  solidHex: string
}

export const SHORTS_WIDTH = 1080
export const SHORTS_HEIGHT = 1920

export const SHORTS_BACKDROPS: readonly ShortBackdropPreset[] = [
  {
    id: 'midnight-violet',
    label: 'Midnight Violet',
    stops: ['#120f29', '#24174d', '#0d152e'],
    solidHex: '#181338'
  },
  {
    id: 'obsidian-slate',
    label: 'Obsidian Slate',
    stops: ['#0c0e14', '#181d2b', '#090b10'],
    solidHex: '#121620'
  },
  {
    id: 'sunset-ember',
    label: 'Sunset Ember',
    stops: ['#24101a', '#4a1c2e', '#1a1226'],
    solidHex: '#2f1422'
  },
  {
    id: 'ocean-deep',
    label: 'Ocean Deep',
    stops: ['#081a28', '#0e364f', '#07131f'],
    solidHex: '#0b2538'
  },
  {
    id: 'emerald-night',
    label: 'Emerald Night',
    stops: ['#071e19', '#0f3d33', '#08141a'],
    solidHex: '#0b2b24'
  },
  {
    id: 'pure-black',
    label: 'Pure Black',
    stops: ['#050507', '#0a0a0e', '#040406'],
    solidHex: '#070709'
  }
]

export interface ShortStudioConfig {
  mode: ShortLayoutMode
  aspectRatio?: CinematicAspectRatio
  backdropId: string
  /** 1.0 .. 2.2 (used in focus-crop mode) */
  zoom: number
  /** 0.0 (left) .. 1.0 (right) */
  focusX: number
  /** 0.0 (top) .. 1.0 (bottom) */
  focusY: number
  startSec: number
  endSec: number
  hookTitle: string
  showSafeZones: boolean
  cinematic?: CinematicSettings
  webcam?: WebcamOverlayConfig
}

export const DEFAULT_SHORT_CONFIG: ShortStudioConfig = {
  mode: 'studio-frame',
  aspectRatio: '9:16',
  backdropId: 'midnight-violet',
  zoom: 1.0,
  focusX: 0.5,
  focusY: 0.5,
  startSec: 0,
  endSec: 60,
  hookTitle: '',
  showSafeZones: true,
  cinematic: { ...DEFAULT_CINEMATIC_SETTINGS }
}

export interface ShortFrameRect {
  sx: number
  sy: number
  sw: number
  sh: number
  dx: number
  dy: number
  dw: number
  dh: number
  cornerRadius: number
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v))
}

export function getShortBackdrop(backdropId: string): ShortBackdropPreset {
  return SHORTS_BACKDROPS.find((b) => b.id === backdropId) ?? SHORTS_BACKDROPS[0]
}

/**
 * Pure geometric layout solver shared by BOTH live preview and 1080x1920 export.
 * Guarantees zero distortion and clamped source bounds.
 */
export function computeShortFrameLayout(
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
  config: Pick<ShortStudioConfig, 'mode' | 'zoom' | 'focusX' | 'focusY'>
): ShortFrameRect {
  const safeSrcW = Math.max(1, srcW)
  const safeSrcH = Math.max(1, srcH)
  const fx = clamp(config.focusX, 0, 1)
  const fy = clamp(config.focusY, 0, 1)

  if (config.mode === 'focus-crop') {
    const zoom = clamp(config.zoom, 1, 2.5)
    const dstAspect = dstW / dstH
    const srcAspect = safeSrcW / safeSrcH

    let baseCropW: number
    let baseCropH: number
    if (srcAspect > dstAspect) {
      baseCropH = safeSrcH
      baseCropW = safeSrcH * dstAspect
    } else {
      baseCropW = safeSrcW
      baseCropH = safeSrcW / dstAspect
    }

    const sw = baseCropW / zoom
    const sh = baseCropH / zoom
    const sx = (safeSrcW - sw) * fx
    const sy = (safeSrcH - sh) * fy

    return {
      sx,
      sy,
      sw,
      sh,
      dx: 0,
      dy: 0,
      dw: dstW,
      dh: dstH,
      cornerRadius: 0
    }
  }

  // studio-frame: crisp rounded card over studio backdrop with interactive zoom & pan
  const zoom = clamp(config.zoom, 1, 2.5)
  const isLandscapeOrSquare = dstW >= dstH
  const padX = dstW * (isLandscapeOrSquare ? 0.065 : 0.045)
  const maxW = dstW - padX * 2
  const srcAspect = safeSrcW / safeSrcH
  const baseDh = isLandscapeOrSquare
    ? Math.min(maxW / srcAspect, dstH * 0.84)
    : Math.min(maxW / srcAspect, dstH * 0.56)
  // As user zooms in, let the Studio card smoothly grow taller with zero distortion
  const zoomT = clamp((zoom - 1) / 0.85, 0, 1)
  const maxTallDh = isLandscapeOrSquare ? dstH * 0.9 : dstH * 0.72
  const dh = baseDh + (maxTallDh - baseDh) * zoomT
  const dw = Math.min(maxW, dh * srcAspect * zoom)
  const cardAspect = dw / Math.max(1, dh)

  let sw = safeSrcW
  let sh = safeSrcH
  if (zoom > 1.0001) {
    sw = safeSrcW / zoom
    sh = sw / cardAspect
    if (sh > safeSrcH) {
      sh = safeSrcH
      sw = sh * cardAspect
    }
    if (sw > safeSrcW) {
      sw = safeSrcW
      sh = sw / cardAspect
    }
  }

  const sx = (safeSrcW - sw) * fx
  const sy = (safeSrcH - sh) * fy
  const dx = (dstW - dw) / 2
  // Shift slightly above center only in vertical 9:16 Shorts to clear TikTok/Shorts bottom UI
  const dy = isLandscapeOrSquare ? (dstH - dh) / 2 : (dstH - dh) / 2 - dstH * 0.035
  const cornerRadius = Math.round(Math.min(dstW, dstH) * 0.022)

  return {
    sx,
    sy,
    sw,
    sh,
    dx,
    dy,
    dw,
    dh,
    cornerRadius
  }
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.lineTo(x + w - radius, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius)
  ctx.lineTo(x + w, y + h - radius)
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h)
  ctx.lineTo(x + radius, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius)
  ctx.lineTo(x, y + radius)
  ctx.quadraticCurveTo(x, y, x + radius, y)
  ctx.closePath()
}

function wrapTextLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  if (typeof ctx.measureText !== 'function') return [text.trim()]
  const lines: string[] = []
  let current = words[0]
  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate
    } else {
      lines.push(current)
      current = words[i]
    }
  }
  lines.push(current)
  return lines.slice(0, 3)
}

/**
 * Render a single 9:16 Short frame onto `ctx`.
 * Identical rendering pipeline for both live preview and exported video.
 */
export function renderShortFrame(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement | null,
  dstW: number,
  dstH: number,
  config: ShortStudioConfig,
  renderOptions: {
    includeSafeZones?: boolean
    timeSec?: number
    telemetry?: RecordingTelemetry
    webcamVideo?: HTMLVideoElement | null
  } = {}
): void {
  const backdrop = getShortBackdrop(config.backdropId)

  // 1. Studio gradient backdrop
  if (typeof ctx.createLinearGradient === 'function') {
    const grad = ctx.createLinearGradient(0, 0, dstW, dstH)
    grad.addColorStop(0, backdrop.stops[0])
    grad.addColorStop(0.52, backdrop.stops[1])
    grad.addColorStop(1, backdrop.stops[2])
    ctx.fillStyle = grad
  } else {
    ctx.fillStyle = backdrop.solidHex
  }
  ctx.fillRect(0, 0, dstW, dstH)

  // Animated multi-orb studio aurora glow behind the floating video card
  if (config.mode === 'studio-frame' && typeof ctx.createRadialGradient === 'function') {
    const t = renderOptions.timeSec ?? 0
    const driftX = Math.sin(t * 0.45) * dstW * 0.08
    const driftY = Math.cos(t * 0.38) * dstH * 0.05
    const glow = ctx.createRadialGradient(
      dstW * 0.5 + driftX,
      dstH * 0.44 + driftY,
      dstW * 0.04,
      dstW * 0.5 + driftX,
      dstH * 0.44 + driftY,
      Math.max(dstW, dstH) * 0.65
    )
    glow.addColorStop(0, 'rgba(139, 92, 246, 0.16)')
    glow.addColorStop(0.45, 'rgba(56, 189, 248, 0.08)')
    glow.addColorStop(1, 'rgba(255, 255, 255, 0)')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, dstW, dstH)
  }

  // Evaluate deterministic cinematic camera (auto-zoom, 3D tilt, intro reveal, click ripples)
  const useCinematic = Boolean(config.cinematic) && typeof renderOptions.timeSec === 'number'
  const camera = useCinematic
    ? evaluateCinematicFrame(
        renderOptions.timeSec ?? config.startSec,
        config.startSec,
        renderOptions.telemetry,
        config.cinematic,
        { zoom: config.zoom, focusX: config.focusX, focusY: config.focusY }
      )
    : null

  // 2. Draw video frame
  const srcW = video?.videoWidth || 1920
  const srcH = video?.videoHeight || 1080
  const rect = computeShortFrameLayout(srcW, srcH, dstW, dstH, {
    mode: config.mode,
    zoom: camera ? camera.zoom : config.zoom,
    focusX: camera ? camera.focusX : config.focusX,
    focusY: camera ? camera.focusY : config.focusY
  })

  if (video && video.readyState >= 2) {
    const useTrue3D =
      Boolean(camera) && config.mode === 'studio-frame' && Boolean(config.cinematic?.tilt3D)
    // Supersample offscreen card up to 2x (capped at source video resolution) so the 3D
    // perspective pass samples crisp native pixels instead of double-downsampling text.
    const supersample = useTrue3D
      ? Math.max(1, Math.min(2, srcW / Math.max(1, rect.dw), srcH / Math.max(1, rect.dh)))
      : 1
    const cardBuffer = useTrue3D
      ? getReusableCardBuffer(rect.dw * supersample, rect.dh * supersample)
      : null
    const cardCtx = cardBuffer?.getContext('2d') ?? null

    if (useTrue3D && cardBuffer && cardCtx && camera) {
      const scaledRadius = rect.cornerRadius * supersample
      cardCtx.clearRect(0, 0, cardBuffer.width, cardBuffer.height)
      cardCtx.save()
      cardCtx.imageSmoothingEnabled = true
      if ('imageSmoothingQuality' in cardCtx) {
        cardCtx.imageSmoothingQuality = 'high'
      }
      drawRoundedRectPath(cardCtx, 0, 0, cardBuffer.width, cardBuffer.height, scaledRadius)
      cardCtx.clip()
      cardCtx.drawImage(
        video,
        rect.sx,
        rect.sy,
        rect.sw,
        rect.sh,
        0,
        0,
        cardBuffer.width,
        cardBuffer.height
      )

      // Dual-ring pro click ripples baked cleanly inside the 3D card surface
      if (camera.ripples.length > 0) {
        for (const ripple of camera.ripples) {
          const px = ((ripple.x * srcW - rect.sx) / Math.max(1, rect.sw)) * cardBuffer.width
          const py = ((ripple.y * srcH - rect.sy) / Math.max(1, rect.sh)) * cardBuffer.height
          const alpha = (1 - ripple.progress) * 0.9
          const maxR = Math.min(cardBuffer.width, cardBuffer.height) * 0.065
          const rOuter = maxR * (0.2 + 0.8 * (1 - Math.pow(1 - ripple.progress, 2)))
          const rInner = rOuter * 0.48
          cardCtx.save()
          cardCtx.beginPath()
          cardCtx.arc(px, py, rOuter, 0, Math.PI * 2)
          cardCtx.strokeStyle = `rgba(96, 165, 250, ${alpha.toFixed(3)})`
          cardCtx.lineWidth = Math.max(2, Math.min(dstW, dstH) * 0.004 * supersample)
          cardCtx.stroke()
          cardCtx.beginPath()
          cardCtx.arc(px, py, rInner, 0, Math.PI * 2)
          cardCtx.fillStyle = `rgba(191, 219, 254, ${(alpha * 0.45).toFixed(3)})`
          cardCtx.fill()
          cardCtx.restore()
        }
      }

      // Crisp double-ring glass bezel highlight
      drawRoundedRectPath(
        cardCtx,
        0.5 * supersample,
        0.5 * supersample,
        cardBuffer.width - supersample,
        cardBuffer.height - supersample,
        scaledRadius
      )
      cardCtx.strokeStyle = 'rgba(255, 255, 255, 0.24)'
      cardCtx.lineWidth = Math.max(1.5, Math.min(dstW, dstH) * 0.0028 * supersample)
      cardCtx.stroke()
      cardCtx.restore()

      drawPerspective3DCard(ctx, cardBuffer, rect.dx, rect.dy, rect.dw, rect.dh, camera, dstW, dstH)
    } else {
      ctx.save()
      if (rect.cornerRadius > 0) {
        ctx.shadowColor = 'rgba(0, 0, 0, 0.56)'
        ctx.shadowBlur = Math.min(dstW, dstH) * 0.055
        ctx.shadowOffsetY = Math.min(dstW, dstH) * 0.024
        drawRoundedRectPath(ctx, rect.dx, rect.dy, rect.dw, rect.dh, rect.cornerRadius)
        ctx.fillStyle = '#000000'
        ctx.fill()

        ctx.shadowColor = 'transparent'
        drawRoundedRectPath(ctx, rect.dx, rect.dy, rect.dw, rect.dh, rect.cornerRadius)
        ctx.clip()
      }
      ctx.drawImage(video, rect.sx, rect.sy, rect.sw, rect.sh, rect.dx, rect.dy, rect.dw, rect.dh)

      if (camera && camera.ripples.length > 0) {
        for (const ripple of camera.ripples) {
          const px = rect.dx + ((ripple.x * srcW - rect.sx) / Math.max(1, rect.sw)) * rect.dw
          const py = rect.dy + ((ripple.y * srcH - rect.sy) / Math.max(1, rect.sh)) * rect.dh
          const alpha = (1 - ripple.progress) * 0.88
          const maxR = Math.min(dstW, dstH) * 0.045
          const r = maxR * (0.2 + 0.8 * (1 - Math.pow(1 - ripple.progress, 2)))
          ctx.save()
          ctx.beginPath()
          ctx.arc(px, py, r, 0, Math.PI * 2)
          ctx.strokeStyle = `rgba(96, 165, 250, ${alpha.toFixed(3)})`
          ctx.lineWidth = Math.max(2, Math.min(dstW, dstH) * 0.004)
          ctx.stroke()
          ctx.fillStyle = `rgba(147, 197, 253, ${(alpha * 0.28).toFixed(3)})`
          ctx.fill()
          ctx.restore()
        }
      }
      ctx.restore()

      if (rect.cornerRadius > 0) {
        ctx.save()
        drawRoundedRectPath(ctx, rect.dx, rect.dy, rect.dw, rect.dh, rect.cornerRadius)
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)'
        ctx.lineWidth = Math.max(1, Math.min(dstW, dstH) * 0.0022)
        ctx.stroke()
        ctx.restore()
      }
    }
  }

  // 2b. Optional Picture-in-Picture / Full-Screen Webcam Overlay (with auto-shrink on zoom)
  if (renderOptions.webcamVideo && config.webcam?.enabled) {
    drawWebcamOverlay(
      ctx,
      renderOptions.webcamVideo,
      dstW,
      dstH,
      config.webcam,
      camera ? camera.zoom : config.zoom
    )
  }

  // 3. Optional Hook Title in upper safe zone
  const title = config.hookTitle.trim()
  if (title) {
    ctx.save()
    const fontSize = Math.round(dstW * 0.052)
    ctx.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const maxTextW = dstW * 0.82
    const lines = wrapTextLines(ctx, title, maxTextW)
    const lineHeight = fontSize * 1.24
    const startY = dstH * 0.145
    ctx.shadowColor = 'rgba(0, 0, 0, 0.62)'
    ctx.shadowBlur = fontSize * 0.35
    ctx.shadowOffsetY = Math.max(2, fontSize * 0.06)
    ctx.fillStyle = '#ffffff'
    lines.forEach((line, idx) => {
      ctx.fillText?.(line, dstW / 2, startY + idx * lineHeight)
    })
    ctx.restore()
  }

  // 4. Optional Minimal TikTok / YouTube Shorts Safe-Zone Hairlines (preview ONLY)
  if (renderOptions.includeSafeZones && config.showSafeZones) {
    ctx.save()
    const topBarH = dstH * 0.1
    const bottomBarH = dstH * 0.22
    const rightBarW = dstW * 0.14

    // Subtle dark vignette only on masked UI strips (no harsh red blocks)
    ctx.fillStyle = 'rgba(0, 0, 0, 0.26)'
    ctx.fillRect(0, 0, dstW, topBarH)
    ctx.fillRect(0, dstH - bottomBarH, dstW, bottomBarH)
    ctx.fillRect(dstW - rightBarW, topBarH, rightBarW, dstH - topBarH - bottomBarH)

    // Clean translucent white hairline for safe content frame
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)'
    ctx.lineWidth = Math.max(1, dstW * 0.0022)
    ctx.setLineDash?.([dstW * 0.014, dstW * 0.012])
    ctx.strokeRect?.(
      dstW * 0.025,
      topBarH,
      dstW - rightBarW - dstW * 0.025,
      dstH - topBarH - bottomBarH
    )

    const labelSize = Math.max(10, Math.round(dstW * 0.024))
    ctx.setLineDash?.([])
    ctx.font = `500 ${labelSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
    ctx.fillStyle = 'rgba(255, 255, 255, 0.56)'
    ctx.textAlign = 'center'
    ctx.fillText?.('UI Safe Zone', dstW / 2, dstH - bottomBarH / 2)
    ctx.restore()
  }
}

function isTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__)
  )
}

export async function checkFfmpegAvailable(): Promise<boolean> {
  if (!isTauriRuntime()) return false
  try {
    const { invoke } = await import('@tauri-apps/api/core')
    return await invoke<boolean>('check_ffmpeg_available')
  } catch {
    return false
  }
}

export interface AudioEnhancementSettings {
  removeNoise: boolean
  voiceClarity: boolean
  /** 0..250% linear volume multiplier */
  volumePct: number
  isMuted: boolean
}

export const DEFAULT_AUDIO_ENHANCEMENT: AudioEnhancementSettings = {
  removeNoise: false,
  voiceClarity: false,
  volumePct: 100,
  isMuted: false
}

export interface AudioDspChainNodes {
  ctx: AudioContext
  highpass: BiquadFilterNode
  lowpass: BiquadFilterNode
  presence: BiquadFilterNode
  compressor: DynamicsCompressorNode
  gain: GainNode
}

export function applyAudioDspSettings(
  nodes: AudioDspChainNodes,
  settings: AudioEnhancementSettings
): void {
  const now = nodes.ctx.currentTime
  nodes.highpass.frequency.setTargetAtTime(settings.removeNoise ? 95 : 10, now, 0.02)
  nodes.lowpass.frequency.setTargetAtTime(settings.removeNoise ? 7800 : 20_000, now, 0.02)
  nodes.presence.gain.setTargetAtTime(settings.voiceClarity ? 3.5 : 0, now, 0.02)
  nodes.compressor.threshold.setTargetAtTime(
    settings.voiceClarity ? -20 : settings.removeNoise ? -28 : -2,
    now,
    0.02
  )
  nodes.compressor.ratio.setTargetAtTime(
    settings.voiceClarity ? 3.5 : settings.removeNoise ? 2.2 : 1,
    now,
    0.02
  )
  const targetGain = settings.isMuted ? 0 : Math.max(0, Math.min(2.5, settings.volumePct / 100))
  nodes.gain.gain.setTargetAtTime(targetGain, now, 0.015)
}

export function createAudioDspChain(
  video: HTMLVideoElement,
  settings: AudioEnhancementSettings,
  destination?: AudioNode
): AudioDspChainNodes | null {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AudioCtx) return null
  try {
    const ctx = new AudioCtx()
    const source = ctx.createMediaElementSource(video)

    const highpass = ctx.createBiquadFilter()
    highpass.type = 'highpass'
    highpass.frequency.value = settings.removeNoise ? 95 : 10

    const lowpass = ctx.createBiquadFilter()
    lowpass.type = 'lowpass'
    lowpass.frequency.value = settings.removeNoise ? 7800 : 20_000

    const presence = ctx.createBiquadFilter()
    presence.type = 'peaking'
    presence.frequency.value = 3200
    presence.Q.value = 1.2
    presence.gain.value = settings.voiceClarity ? 3.5 : 0

    const compressor = ctx.createDynamicsCompressor()
    compressor.threshold.value = settings.voiceClarity ? -20 : settings.removeNoise ? -28 : -2
    compressor.ratio.value = settings.voiceClarity ? 3.5 : settings.removeNoise ? 2.2 : 1
    compressor.attack.value = 0.008
    compressor.release.value = 0.12

    const gain = ctx.createGain()
    gain.gain.value = settings.isMuted ? 0 : Math.max(0, Math.min(2.5, settings.volumePct / 100))

    source
      .connect(highpass)
      .connect(lowpass)
      .connect(presence)
      .connect(compressor)
      .connect(gain)
      .connect(destination ?? ctx.destination)

    return { ctx, highpass, lowpass, presence, compressor, gain }
  } catch {
    return null
  }
}

export interface ShortExportParams {
  sourceUrl: string
  webcamUrl?: string
  draftSessionId?: string
  telemetry?: RecordingTelemetry
  config: ShortStudioConfig
  audioEnhancement?: AudioEnhancementSettings
  musicTrack?: MusicTrackConfig | null
  useFfmpegFastPath: boolean
  onProgress?: (percent: number, stage: string) => void
  signal?: AbortSignal
}

export type ShortExportResult =
  | { status: 'saved'; path: string; engine: 'ffmpeg' | 'canvas' }
  | { status: 'cancelled' }

function buildShortFilename(ext: 'mp4' | 'webm', aspect: CinematicAspectRatio = '9:16'): string {
  const tag = aspect === '16:9' ? '16x9' : aspect === '1:1' ? '1x1' : '9x16'
  return buildRecordingFilename(ext === 'mp4' ? 'video/mp4' : 'video/webm').replace(
    'lumina-recording-',
    `lumina-studio-${tag}-`
  )
}

/**
 * Exports a 1080x1920 9:16 Short via:
 * 1. Native Rust FFmpeg MP4 (H.264 + AAC + faststart) when available & no hook text overlay.
 * 2. Universal Canvas 1080x1920 + AudioContext renderer (full gradient, rounded card, hook title).
 */
export async function exportShortVideo(params: ShortExportParams): Promise<ShortExportResult> {
  const {
    sourceUrl,
    webcamUrl,
    draftSessionId,
    telemetry,
    config,
    audioEnhancement = DEFAULT_AUDIO_ENHANCEMENT,
    musicTrack = null,
    useFfmpegFastPath,
    onProgress,
    signal
  } = params
  const hasMusicTrack = Boolean(musicTrack && musicTrack.url && !musicTrack.isMuted && musicTrack.volumePct > 0)
  const aspect: CinematicAspectRatio = config.aspectRatio ?? '9:16'
  const { exportW, exportH } = getAspectDimensions(aspect)
  const hasWebcamOverlay = Boolean(webcamUrl && config.webcam?.enabled)
  const hasCinematicMotion = Boolean(
    hasWebcamOverlay ||
      (config.cinematic &&
        (config.cinematic.tilt3D ||
          (config.cinematic.autoZoom && (telemetry?.clicks?.length ?? 0) > 0) ||
          (config.cinematic.clickRipples && (telemetry?.clicks?.length ?? 0) > 0)))
  )
  const effectiveVolumeGain = audioEnhancement.isMuted
    ? 0
    : Math.max(0, Math.min(2.5, audioEnhancement.volumePct / 100))

  // Fast Path: Rust FFmpeg MP4 export for static 9:16 disk-backed recordings without Canvas motion/text/music
  if (
    useFfmpegFastPath &&
    isTauriRuntime() &&
    draftSessionId &&
    aspect === '9:16' &&
    !hasCinematicMotion &&
    !hasMusicTrack &&
    config.hookTitle.trim().length === 0
  ) {
    const { invoke } = await import('@tauri-apps/api/core')
    const targetPath = await invoke<string | null>('pick_recording_save_path', {
      defaultName: buildShortFilename('mp4', aspect),
      extension: 'mp4'
    })
    if (!targetPath) return { status: 'cancelled' }

    onProgress?.(25, 'Encoding 1080×1920 MP4 via FFmpeg…')
    const backdrop = getShortBackdrop(config.backdropId)
    const savedPath = await invoke<string>('export_short_with_ffmpeg', {
      request: {
        draftSessionId,
        sourcePath: null,
        targetPath,
        mode: config.mode,
        startSec: config.startSec,
        endSec: config.endSec,
        zoom: config.zoom,
        focusX: config.focusX,
        focusY: config.focusY,
        bgHex: backdrop.solidHex,
        removeNoise: audioEnhancement.removeNoise,
        voiceClarity: audioEnhancement.voiceClarity,
        volumeGain: effectiveVolumeGain
      }
    })
    onProgress?.(100, 'Export complete')
    return { status: 'saved', path: savedPath, engine: 'ffmpeg' }
  }

  // Universal Cinematic Canvas + WebAudio Renderer
  onProgress?.(2, `Preparing ${exportW}×${exportH} Studio canvas…`)

  const canvas = document.createElement('canvas')
  canvas.width = exportW
  canvas.height = exportH
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('2D canvas context unavailable for Short export.')
  }

  const video = document.createElement('video')
  video.src = sourceUrl
  video.muted = false
  video.playsInline = true
  video.preload = 'auto'

  await new Promise<void>((resolve, reject) => {
    const onReady = () => {
      video.removeEventListener('loadeddata', onReady)
      video.removeEventListener('error', onErr)
      resolve()
    }
    const onErr = () => {
      video.removeEventListener('loadeddata', onReady)
      video.removeEventListener('error', onErr)
      reject(new Error('Failed to load source video for Short export.'))
    }
    video.addEventListener('loadeddata', onReady)
    video.addEventListener('error', onErr)
    video.load()
  })

  const startSec = Math.max(0, config.startSec)
  const videoDur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : config.endSec
  const endSec = Math.min(videoDur, Math.max(startSec + 0.5, config.endSec))
  const totalSec = Math.max(0.5, endSec - startSec)

  // Seek to trim start
  await new Promise<void>((resolve) => {
    const onSeeked = () => {
      video.removeEventListener('seeked', onSeeked)
      resolve()
    }
    video.addEventListener('seeked', onSeeked)
    video.currentTime = startSec
  })

  // Optional synchronized webcam video element for PiP / Full-Screen compositing
  let webcamVideo: HTMLVideoElement | null = null
  if (hasWebcamOverlay && webcamUrl) {
    const camEl = document.createElement('video')
    camEl.src = webcamUrl
    camEl.muted = true
    camEl.playsInline = true
    camEl.preload = 'auto'
    try {
      await new Promise<void>((resolve, reject) => {
        const onReady = () => {
          camEl.removeEventListener('loadeddata', onReady)
          camEl.removeEventListener('error', onErr)
          resolve()
        }
        const onErr = () => {
          camEl.removeEventListener('loadeddata', onReady)
          camEl.removeEventListener('error', onErr)
          reject(new Error('Webcam track failed to load'))
        }
        camEl.addEventListener('loadeddata', onReady)
        camEl.addEventListener('error', onErr)
        camEl.load()
      })
      camEl.currentTime = startSec
      webcamVideo = camEl
    } catch {
      webcamVideo = null
    }
  }

  // Capture canvas stream + optional video audio + optional background music track
  const canvasStream = canvas.captureStream(30)
  const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()]
  let audioCtx: AudioContext | null = null
  let musicAudioEl: HTMLAudioElement | null = null
  let musicGainNode: GainNode | null = null

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (AudioCtx) {
      audioCtx = new AudioCtx()
      const dest = audioCtx.createMediaStreamDestination()

      const srcNode = audioCtx.createMediaElementSource(video)
      const highpass = audioCtx.createBiquadFilter()
      highpass.type = 'highpass'
      highpass.frequency.value = audioEnhancement.removeNoise ? 95 : 10

      const lowpass = audioCtx.createBiquadFilter()
      lowpass.type = 'lowpass'
      lowpass.frequency.value = audioEnhancement.removeNoise ? 7800 : 20_000

      const presence = audioCtx.createBiquadFilter()
      presence.type = 'peaking'
      presence.frequency.value = 3200
      presence.Q.value = 1.2
      presence.gain.value = audioEnhancement.voiceClarity ? 3.5 : 0

      const compressor = audioCtx.createDynamicsCompressor()
      compressor.threshold.value = audioEnhancement.voiceClarity
        ? -20
        : audioEnhancement.removeNoise
          ? -28
          : -2
      compressor.ratio.value = audioEnhancement.voiceClarity
        ? 3.5
        : audioEnhancement.removeNoise
          ? 2.2
          : 1
      compressor.attack.value = 0.008
      compressor.release.value = 0.12

      const gain = audioCtx.createGain()
      gain.gain.value = effectiveVolumeGain

      srcNode
        .connect(highpass)
        .connect(lowpass)
        .connect(presence)
        .connect(compressor)
        .connect(gain)
        .connect(dest)

      if (hasMusicTrack && musicTrack) {
        try {
          const mEl = document.createElement('audio')
          mEl.src = musicTrack.url
          mEl.preload = 'auto'
          await new Promise<void>((resolve, reject) => {
            const onReady = () => {
              mEl.removeEventListener('canplaythrough', onReady)
              mEl.removeEventListener('loadeddata', onReady)
              mEl.removeEventListener('error', onErr)
              resolve()
            }
            const onErr = () => {
              mEl.removeEventListener('canplaythrough', onReady)
              mEl.removeEventListener('loadeddata', onReady)
              mEl.removeEventListener('error', onErr)
              reject(new Error('Music track failed to load'))
            }
            mEl.addEventListener('canplaythrough', onReady)
            mEl.addEventListener('loadeddata', onReady)
            mEl.addEventListener('error', onErr)
            mEl.load()
          })
          const mSrc = audioCtx.createMediaElementSource(mEl)
          const mGain = audioCtx.createGain()
          mGain.gain.value = computeMusicGainAtTime(
            musicTrack,
            startSec,
            startSec,
            endSec,
            audioEnhancement.voiceClarity && !audioEnhancement.isMuted
          )
          mSrc.connect(mGain).connect(dest)
          musicAudioEl = mEl
          musicGainNode = mGain
        } catch {
          musicAudioEl = null
          musicGainNode = null
        }
      }

      const audioTrack = dest.stream.getAudioTracks()[0]
      if (audioTrack) tracks.push(audioTrack)
    }
  } catch {
    // Video without audio track or restricted AudioContext — continue with video only
  }

  const combined = new MediaStream(tracks)
  // Prefer MP4 when supported by browser/WebView for direct TikTok/Shorts upload
  const preferredShortMimes = [
    'video/mp4;codecs=avc1,mp4a.40.2',
    'video/mp4',
    selectSupportedMimeType()
  ]
  const mimeType =
    preferredShortMimes.find(
      (m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported?.(m)
    ) ?? 'video/webm'

  const chunks: Blob[] = []
  const recorder = new MediaRecorder(combined, {
    mimeType,
    videoBitsPerSecond: 6_000_000,
    audioBitsPerSecond: 160_000
  })

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data)
  }

  let rafId = 0
  let aborted = false

  const cleanup = () => {
    if (rafId) cancelAnimationFrame(rafId)
    video.pause()
    video.removeAttribute('src')
    video.load()
    if (webcamVideo) {
      webcamVideo.pause()
      webcamVideo.removeAttribute('src')
      webcamVideo.load()
      webcamVideo = null
    }
    if (musicAudioEl) {
      musicAudioEl.pause()
      musicAudioEl.removeAttribute('src')
      musicAudioEl.load()
      musicAudioEl = null
      musicGainNode = null
    }
    combined.getTracks().forEach((t) => t.stop())
    if (audioCtx) {
      audioCtx.close().catch(() => {})
      audioCtx = null
    }
  }

  const renderedBlob = await new Promise<Blob | null>((resolve, reject) => {
    const onAbort = () => {
      aborted = true
      try {
        if (recorder.state !== 'inactive') recorder.stop()
      } catch {
        // Ignore stop errors
      }
      cleanup()
      resolve(null)
    }
    signal?.addEventListener('abort', onAbort, { once: true })

    recorder.onstop = () => {
      signal?.removeEventListener('abort', onAbort)
      cleanup()
      if (aborted) {
        resolve(null)
        return
      }
      resolve(new Blob(chunks, { type: recorder.mimeType || mimeType }))
    }

    recorder.onerror = () => {
      signal?.removeEventListener('abort', onAbort)
      cleanup()
      reject(new Error('MediaRecorder error while exporting Short.'))
    }

    const drawLoop = () => {
      if (aborted) return
      renderShortFrame(ctx, video, exportW, exportH, config, {
        includeSafeZones: false,
        timeSec: video.currentTime,
        telemetry,
        webcamVideo
      })
      const progressed = clamp((video.currentTime - startSec) / totalSec, 0, 1)
      onProgress?.(Math.min(94, Math.round(5 + progressed * 89)), `Rendering ${exportW}×${exportH} Studio…`)

      if (musicAudioEl && musicGainNode && musicTrack) {
        const targetMusicTime = computeMusicPlaybackTime(musicTrack, video.currentTime, startSec)
        if (targetMusicTime === null) {
          if (!musicAudioEl.paused) musicAudioEl.pause()
        } else {
          if (Math.abs(musicAudioEl.currentTime - targetMusicTime) > 0.25) {
            musicAudioEl.currentTime = targetMusicTime
          }
          if (musicAudioEl.paused) {
            void musicAudioEl.play().catch(() => {})
          }
        }
        const mGain = computeMusicGainAtTime(
          musicTrack,
          video.currentTime,
          startSec,
          endSec,
          audioEnhancement.voiceClarity && !audioEnhancement.isMuted
        )
        if (audioCtx) {
          musicGainNode.gain.setTargetAtTime(mGain, audioCtx.currentTime, 0.04)
        } else {
          musicGainNode.gain.value = mGain
        }
      }

      if (video.currentTime >= endSec || video.ended) {
        if (recorder.state !== 'inactive') recorder.stop()
        return
      }
      rafId = requestAnimationFrame(drawLoop)
    }

    recorder.start(500)
    if (webcamVideo) {
      void webcamVideo.play().catch(() => {})
    }
    if (musicAudioEl && musicTrack) {
      const startMusicTime = computeMusicPlaybackTime(musicTrack, startSec, startSec)
      if (startMusicTime !== null) {
        musicAudioEl.currentTime = startMusicTime
        void musicAudioEl.play().catch(() => {})
      }
    }
    void video
      .play()
      .then(() => {
        rafId = requestAnimationFrame(drawLoop)
      })
      .catch((err) => {
        signal?.removeEventListener('abort', onAbort)
        cleanup()
        reject(err instanceof Error ? err : new Error('Playback failed during Short export.'))
      })
  })

  if (!renderedBlob || aborted) {
    return { status: 'cancelled' }
  }

  const durationMs = Math.round(totalSec * 1000)
  const finalBlob = await patchWebmBlobDuration(renderedBlob, durationMs)
  const ext: 'mp4' | 'webm' = finalBlob.type.toLowerCase().includes('mp4') ? 'mp4' : 'webm'
  const filename = buildShortFilename(ext, aspect)

  onProgress?.(96, 'Saving Short to disk…')
  const saveResult = await saveRecordedClipWithPicker(
    {
      blob: finalBlob,
      url: null,
      filename,
      mimeType: finalBlob.type || mimeType,
      durationMs,
      sizeBytes: finalBlob.size
    },
    (info) => {
      onProgress?.(96 + Math.round(info.percent * 0.04), 'Saving Short to disk…')
    }
  )

  if (saveResult.status === 'cancelled') {
    return { status: 'cancelled' }
  }
  return { status: 'saved', path: saveResult.path, engine: 'canvas' }
}
