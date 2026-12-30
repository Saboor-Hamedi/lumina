import type { RecordingTelemetry } from './cinematicCamera'
import type { RecordedWebcamTrack } from './webcamOverlay'

export type RecorderStatus =
  | 'idle'
  | 'selecting'
  | 'countdown'
  | 'recording'
  | 'paused'
  | 'saving'

export type RecorderQuality = '1080p' | '1440p' | 'source'

export interface RecorderOptions {
  includeMic: boolean
  includeSystemAudio: boolean
  showKeystrokes: boolean
  quality: RecorderQuality
  fps: 30 | 60
  countdownSeconds: number
}

export interface RecordingDraftMeta {
  sessionId: string
  filePath: string
  filename: string
  mimeType: string
  durationMs: number
  sizeBytes: number
  startedAtMs: number
  updatedAtMs: number
  finalized: boolean
}

export interface RecordedClip {
  /** In-memory Blob for preview & non-Tauri save; null for very large disk-backed clips */
  blob: Blob | null
  /** Object URL for `<video>` preview; null when clip exceeds preview RAM cap */
  url: string | null
  filename: string
  mimeType: string
  durationMs: number
  sizeBytes: number
  /** Present when chunks were streamed live to a crash-safe Rust disk draft */
  draftSessionId?: string
  /** True when restored from a previous crashed or closed session */
  recovered?: boolean
  /** Lightweight cursor & click telemetry captured during recording for cinematic auto-zoom & ripples */
  telemetry?: RecordingTelemetry
  /** Optional synchronized webcam track for non-destructive Studio PiP / Full-Screen editing */
  webcamTrack?: RecordedWebcamTrack
}

export const DEFAULT_RECORDER_OPTIONS: RecorderOptions = {
  includeMic: true,
  includeSystemAudio: true,
  showKeystrokes: true,
  quality: '1080p',
  fps: 30,
  countdownSeconds: 3
}

const PREFERRED_MIME_TYPES = [
  'video/mp4;codecs=avc1,mp4a.40.2',
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4',
  'video/webm;codecs=h264,opus',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm'
] as const

export function selectSupportedMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return 'video/webm'
  }
  for (const mime of PREFERRED_MIME_TYPES) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime
    }
  }
  return 'video/webm'
}

export function buildRecordingFilename(mimeType: string, now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`
  const ext = mimeType.toLowerCase().includes('mp4') ? 'mp4' : 'webm'
  return `lumina-recording-${stamp}.${ext}`
}

export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  const mm = String(minutes).padStart(2, '0')
  const ss = String(seconds).padStart(2, '0')
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  const kb = bytes / 1024
  if (kb < 1024) return `${kb.toFixed(1)} KB`
  return `${(kb / 1024).toFixed(1)} MB`
}

export function getVideoConstraintsForQuality(
  quality: RecorderQuality,
  fps: 30 | 60 = 30
): MediaTrackConstraints {
  // Default 30fps keeps CPU/GPU encoding lightweight; 60fps available for ultra-smooth demos
  const base: MediaTrackConstraints = {
    frameRate: { ideal: fps, max: fps }
  }
  if (quality === '1080p') {
    return { ...base, width: { ideal: 1920 }, height: { ideal: 1080 } }
  }
  if (quality === '1440p') {
    return { ...base, width: { ideal: 2560 }, height: { ideal: 1440 } }
  }
  return base
}

export function getVideoBitrateForQuality(quality: RecorderQuality): number {
  if (quality === '1440p' || quality === 'source') return 5_000_000
  return 3_500_000
}
