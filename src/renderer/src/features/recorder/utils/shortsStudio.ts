import { saveRecordedClipWithPicker } from './recorderEngine'
import { buildRecordingFilename, selectSupportedMimeType } from './recorderTypes'
import { patchWebmBlobDuration } from './webmDuration'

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
}

export const DEFAULT_SHORT_CONFIG: ShortStudioConfig = {
  mode: 'studio-frame',
  backdropId: 'midnight-violet',
  zoom: 1.0,
  focusX: 0.5,
  focusY: 0.5,
  startSec: 0,
  endSec: 60,
  hookTitle: '',
  showSafeZones: true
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
  const padX = dstW * 0.045
  const maxW = dstW - padX * 2
  const srcAspect = safeSrcW / safeSrcH
  const baseDh = Math.min(maxW / srcAspect, dstH * 0.56)
  // As user zooms in, let the Studio card smoothly grow taller (up to 72% of Short height) with zero distortion
  const zoomT = clamp((zoom - 1) / 0.85, 0, 1)
  const maxTallDh = dstH * 0.72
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
  // Shift slightly above center to stay cleanly above TikTok/Shorts bottom UI
  const dy = (dstH - dh) / 2 - dstH * 0.035
  const cornerRadius = Math.round(dstW * 0.026)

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
  renderOptions: { includeSafeZones?: boolean } = {}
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

  // Subtle ambient studio glow behind the video card
  if (config.mode === 'studio-frame' && typeof ctx.createRadialGradient === 'function') {
    const glow = ctx.createRadialGradient(
      dstW * 0.5,
      dstH * 0.44,
      dstW * 0.05,
      dstW * 0.5,
      dstH * 0.44,
      dstW * 0.65
    )
    glow.addColorStop(0, 'rgba(255, 255, 255, 0.08)')
    glow.addColorStop(1, 'rgba(255, 255, 255, 0)')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, dstW, dstH)
  }

  // 2. Draw video frame
  const srcW = video?.videoWidth || 1920
  const srcH = video?.videoHeight || 1080
  const rect = computeShortFrameLayout(srcW, srcH, dstW, dstH, config)

  if (video && video.readyState >= 2) {
    ctx.save()
    if (rect.cornerRadius > 0) {
      // Soft elevation shadow
      ctx.shadowColor = 'rgba(0, 0, 0, 0.52)'
      ctx.shadowBlur = dstW * 0.045
      ctx.shadowOffsetY = dstW * 0.018
      drawRoundedRectPath(ctx, rect.dx, rect.dy, rect.dw, rect.dh, rect.cornerRadius)
      ctx.fillStyle = '#000000'
      ctx.fill()

      // Clip & draw video cleanly inside rounded card
      ctx.shadowColor = 'transparent'
      drawRoundedRectPath(ctx, rect.dx, rect.dy, rect.dw, rect.dh, rect.cornerRadius)
      ctx.clip()
    }
    ctx.drawImage(video, rect.sx, rect.sy, rect.sw, rect.sh, rect.dx, rect.dy, rect.dw, rect.dh)
    ctx.restore()

    if (rect.cornerRadius > 0) {
      ctx.save()
      drawRoundedRectPath(ctx, rect.dx, rect.dy, rect.dw, rect.dh, rect.cornerRadius)
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)'
      ctx.lineWidth = Math.max(1, dstW * 0.0025)
      ctx.stroke()
      ctx.restore()
    }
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
  draftSessionId?: string
  config: ShortStudioConfig
  audioEnhancement?: AudioEnhancementSettings
  useFfmpegFastPath: boolean
  onProgress?: (percent: number, stage: string) => void
  signal?: AbortSignal
}

export type ShortExportResult =
  | { status: 'saved'; path: string; engine: 'ffmpeg' | 'canvas' }
  | { status: 'cancelled' }

function buildShortFilename(ext: 'mp4' | 'webm'): string {
  return buildRecordingFilename(ext === 'mp4' ? 'video/mp4' : 'video/webm').replace(
    'lumina-recording-',
    'lumina-short-9x16-'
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
    draftSessionId,
    config,
    audioEnhancement = DEFAULT_AUDIO_ENHANCEMENT,
    useFfmpegFastPath,
    onProgress,
    signal
  } = params
  const effectiveVolumeGain = audioEnhancement.isMuted
    ? 0
    : Math.max(0, Math.min(2.5, audioEnhancement.volumePct / 100))

  // Fast Path: Rust FFmpeg MP4 export for disk-backed recordings without custom Canvas hook text
  if (
    useFfmpegFastPath &&
    isTauriRuntime() &&
    draftSessionId &&
    config.hookTitle.trim().length === 0
  ) {
    const { invoke } = await import('@tauri-apps/api/core')
    const targetPath = await invoke<string | null>('pick_recording_save_path', {
      defaultName: buildShortFilename('mp4'),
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

  // Universal Canvas 1080x1920 + WebAudio Renderer
  onProgress?.(2, 'Preparing 1080×1920 Short canvas…')

  const canvas = document.createElement('canvas')
  canvas.width = SHORTS_WIDTH
  canvas.height = SHORTS_HEIGHT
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

  // Capture canvas stream + optional video audio
  const canvasStream = canvas.captureStream(30)
  const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()]
  let audioCtx: AudioContext | null = null

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (AudioCtx) {
      audioCtx = new AudioCtx()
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

      const dest = audioCtx.createMediaStreamDestination()
      srcNode
        .connect(highpass)
        .connect(lowpass)
        .connect(presence)
        .connect(compressor)
        .connect(gain)
        .connect(dest)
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
      renderShortFrame(ctx, video, SHORTS_WIDTH, SHORTS_HEIGHT, config, {
        includeSafeZones: false
      })
      const progressed = clamp((video.currentTime - startSec) / totalSec, 0, 1)
      onProgress?.(Math.min(94, Math.round(5 + progressed * 89)), 'Rendering 1080×1920 Short…')

      if (video.currentTime >= endSec || video.ended) {
        if (recorder.state !== 'inactive') recorder.stop()
        return
      }
      rafId = requestAnimationFrame(drawLoop)
    }

    recorder.start(500)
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
  const filename = buildShortFilename(ext)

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
