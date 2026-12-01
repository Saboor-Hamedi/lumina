import {
  buildRecordingFilename,
  getVideoBitrateForQuality,
  getVideoConstraintsForQuality,
  selectSupportedMimeType,
  type RecordedClip,
  type RecorderOptions
} from './recorderTypes'

interface ExtendedDisplayMediaOptions extends DisplayMediaStreamOptions {
  preferCurrentTab?: boolean
  selfBrowserSurface?: 'include' | 'exclude'
  surfaceSwitching?: 'include' | 'exclude'
}

export interface RecorderEngineCallbacks {
  onExternalStop?: () => void
  onError?: (message: string) => void
}

/**
 * Encapsulates screen/window capture, crisp voice narration mixing,
 * real-time audio level metering, and MediaRecorder lifecycle with guaranteed cleanup.
 */
export class LuminaRecorderEngine {
  private displayStream: MediaStream | null = null
  private micStream: MediaStream | null = null
  private combinedStream: MediaStream | null = null
  private audioContext: AudioContext | null = null
  private analyser: AnalyserNode | null = null
  private analyserData: Uint8Array<ArrayBuffer> | null = null
  private mediaRecorder: MediaRecorder | null = null
  private chunks: Blob[] = []
  private mimeType = 'video/webm'
  private startedAt = 0
  private pausedAccumulatedMs = 0
  private pausedAt: number | null = null
  private stopPromiseResolver: ((clip: RecordedClip | null) => void) | null = null

  async start(options: RecorderOptions, callbacks: RecorderEngineCallbacks = {}): Promise<void> {
    this.dispose()

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
      throw new Error('Screen recording is not supported in this runtime environment.')
    }

    const displayOptions: ExtendedDisplayMediaOptions = {
      video: {
        ...getVideoConstraintsForQuality(options.quality),
        displaySurface: 'window'
      } as MediaTrackConstraints,
      audio: options.includeSystemAudio,
      preferCurrentTab: true,
      selfBrowserSurface: 'include',
      surfaceSwitching: 'exclude'
    }

    const prevTitle = typeof document !== 'undefined' ? document.title : ''
    if (typeof document !== 'undefined') {
      document.title = 'Lumina'
    }

    try {
      this.displayStream = await navigator.mediaDevices.getDisplayMedia(displayOptions)
    } catch (err) {
      // WKWebView (macOS) and WebKitGTK (Linux) may reject Chromium-specific display hints
      if (err instanceof Error && (err.name === 'TypeError' || err.name === 'OverconstrainedError')) {
        this.displayStream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: options.includeSystemAudio
        })
      } else {
        if (typeof document !== 'undefined' && prevTitle) {
          document.title = prevTitle
        }
        throw err
      }
    } finally {
      if (typeof document !== 'undefined' && prevTitle) {
        document.title = prevTitle
      }
    }

    // Capture crisp voice narration if requested
    if (options.includeMic && typeof navigator.mediaDevices.getUserMedia === 'function') {
      try {
        this.micStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            sampleRate: 48000,
            channelCount: 1
          },
          video: false
        })
      } catch (err) {
        callbacks.onError?.(
          err instanceof Error
            ? `Microphone unavailable (${err.message}); recording video only.`
            : 'Microphone unavailable; recording video only.'
        )
      }
    }

    const tracks: MediaStreamTrack[] = [...this.displayStream.getVideoTracks()]
    const mixedAudioTrack = this.buildMixedAudioTrack()
    if (mixedAudioTrack) {
      tracks.push(mixedAudioTrack)
    }

    this.combinedStream = new MediaStream(tracks)
    this.mimeType = selectSupportedMimeType()
    this.chunks = []

    const supportsSelectedMime =
      typeof MediaRecorder !== 'undefined' &&
      typeof MediaRecorder.isTypeSupported === 'function' &&
      MediaRecorder.isTypeSupported(this.mimeType)

    const recorderOptions: MediaRecorderOptions = {
      ...(supportsSelectedMime ? { mimeType: this.mimeType } : {}),
      videoBitsPerSecond: getVideoBitrateForQuality(options.quality),
      audioBitsPerSecond: 128_000
    }

    this.mediaRecorder = new MediaRecorder(this.combinedStream, recorderOptions)
    if (this.mediaRecorder.mimeType) {
      this.mimeType = this.mediaRecorder.mimeType
    }
    this.mediaRecorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        this.chunks.push(event.data)
      }
    }

    this.mediaRecorder.onstop = () => {
      const elapsed = this.getElapsedMs()
      const blob = new Blob(this.chunks, { type: this.mimeType })
      const clip: RecordedClip | null =
        blob.size > 0
          ? {
              blob,
              url: URL.createObjectURL(blob),
              filename: buildRecordingFilename(this.mimeType),
              mimeType: this.mimeType,
              durationMs: elapsed,
              sizeBytes: blob.size
            }
          : null

      const resolve = this.stopPromiseResolver
      this.stopPromiseResolver = null
      this.cleanupStreams()
      resolve?.(clip)
    }

    // Handle user clicking browser/OS "Stop sharing" button
    const primaryVideoTrack = this.displayStream.getVideoTracks()[0]
    if (primaryVideoTrack) {
      primaryVideoTrack.onended = () => {
        callbacks.onExternalStop?.()
      }
    }

    this.startedAt = Date.now()
    this.pausedAccumulatedMs = 0
    this.pausedAt = null
    // 1000ms timeslice reduces JS chunk allocations 4x vs 250ms while keeping stop latency low
    this.mediaRecorder.start(1000)
  }

  private buildMixedAudioTrack(): MediaStreamTrack | null {
    const displayAudioTracks = this.displayStream?.getAudioTracks() ?? []
    const micAudioTracks = this.micStream?.getAudioTracks() ?? []
    if (displayAudioTracks.length === 0 && micAudioTracks.length === 0) {
      return null
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) {
      return micAudioTracks[0] ?? displayAudioTracks[0] ?? null
    }

    try {
      this.audioContext = new AudioCtx()
      const destination = this.audioContext.createMediaStreamDestination()

      if (displayAudioTracks.length > 0) {
        const displayAudioSource = this.audioContext.createMediaStreamSource(
          new MediaStream(displayAudioTracks)
        )
        displayAudioSource.connect(destination)
      }

      if (micAudioTracks.length > 0) {
        const micSource = this.audioContext.createMediaStreamSource(new MediaStream(micAudioTracks))
        const analyser = this.audioContext.createAnalyser()
        analyser.fftSize = 256
        micSource.connect(analyser)
        analyser.connect(destination)
        this.analyser = analyser
        this.analyserData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount))
      }

      return destination.stream.getAudioTracks()[0] ?? null
    } catch {
      return micAudioTracks[0] ?? displayAudioTracks[0] ?? null
    }
  }

  setMicMuted(muted: boolean): void {
    if (!this.micStream) return
    for (const track of this.micStream.getAudioTracks()) {
      track.enabled = !muted
    }
  }

  getAudioLevel(): number {
    if (!this.analyser || !this.analyserData) return 0
    this.analyser.getByteTimeDomainData(this.analyserData)
    let sum = 0
    for (let i = 0; i < this.analyserData.length; i++) {
      const v = (this.analyserData[i] - 128) / 128
      sum += v * v
    }
    const rms = Math.sqrt(sum / this.analyserData.length)
    return Math.min(1, rms * 3.2)
  }

  getElapsedMs(): number {
    if (!this.startedAt) return 0
    const end = this.pausedAt ?? Date.now()
    return Math.max(0, end - this.startedAt - this.pausedAccumulatedMs)
  }

  pause(): void {
    if (this.mediaRecorder && this.mediaRecorder.state === 'recording') {
      this.mediaRecorder.pause()
      this.pausedAt = Date.now()
      this.audioContext?.suspend().catch(() => {})
    }
  }

  resume(): void {
    if (this.mediaRecorder && this.mediaRecorder.state === 'paused') {
      if (this.pausedAt !== null) {
        this.pausedAccumulatedMs += Date.now() - this.pausedAt
        this.pausedAt = null
      }
      this.audioContext?.resume().catch(() => {})
      this.mediaRecorder.resume()
    }
  }

  stop(): Promise<RecordedClip | null> {
    if (!this.mediaRecorder || this.mediaRecorder.state === 'inactive') {
      this.cleanupStreams()
      return Promise.resolve(null)
    }
    return new Promise((resolve) => {
      this.stopPromiseResolver = resolve
      try {
        this.mediaRecorder?.stop()
      } catch {
        this.stopPromiseResolver = null
        this.cleanupStreams()
        resolve(null)
      }
    })
  }

  private cleanupStreams(): void {
    for (const stream of [this.displayStream, this.micStream, this.combinedStream]) {
      stream?.getTracks().forEach((track) => {
        track.onended = null
        track.stop()
      })
    }
    this.displayStream = null
    this.micStream = null
    this.combinedStream = null
    this.analyser = null
    this.analyserData = null
    if (this.audioContext) {
      this.audioContext.close().catch(() => {})
      this.audioContext = null
    }
    this.mediaRecorder = null
  }

  dispose(): void {
    this.stopPromiseResolver = null
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      try {
        this.mediaRecorder.onstop = null
        this.mediaRecorder.stop()
      } catch {
        // Ignore teardown errors
      }
    }
    this.cleanupStreams()
    this.chunks = []
    this.startedAt = 0
    this.pausedAccumulatedMs = 0
    this.pausedAt = null
  }
}

export interface SaveProgressInfo {
  percent: number
  writtenBytes: number
  totalBytes: number
}

export type SaveClipResult =
  | { status: 'saved'; path: string }
  | { status: 'cancelled' }

const SAVE_CHUNK_BYTES = 2 * 1024 * 1024 // 2 MB chunks keep IPC & RAM flat for 10+ min videos

function uint8ToBase64(bytes: Uint8Array): string {
  const step = 0x8000
  const parts: string[] = []
  for (let i = 0; i < bytes.length; i += step) {
    parts.push(String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + step))))
  }
  return btoa(parts.join(''))
}

export function downloadRecordedClip(clip: RecordedClip): void {
  const link = document.createElement('a')
  link.href = clip.url
  link.download = clip.filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
}

/**
 * Opens a native OS Save File Picker and streams the recorded video to disk in 2MB chunks
 * so large captures (2–60+ min) save reliably with live progress and zero WebView download failures.
 */
export async function saveRecordedClipWithPicker(
  clip: RecordedClip,
  onProgress?: (info: SaveProgressInfo) => void
): Promise<SaveClipResult> {
  const totalBytes = clip.blob.size
  const ext = clip.mimeType.toLowerCase().includes('mp4') ? 'mp4' : 'webm'
  const isTauri =
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__)

  if (isTauri) {
    const { invoke } = await import('@tauri-apps/api/core')
    const chosenPath = await invoke<string | null>('pick_recording_save_path', {
      defaultName: clip.filename,
      extension: ext
    })
    if (!chosenPath) {
      return { status: 'cancelled' }
    }

    let offset = 0
    onProgress?.({ percent: 0, writtenBytes: 0, totalBytes })

    while (offset < totalBytes) {
      const end = Math.min(totalBytes, offset + SAVE_CHUNK_BYTES)
      const slice = clip.blob.slice(offset, end)
      const buffer = await slice.arrayBuffer()
      const chunkBase64 = uint8ToBase64(new Uint8Array(buffer))

      await invoke('write_recording_chunk', {
        path: chosenPath,
        chunkBase64,
        append: offset > 0
      })

      offset = end
      const percent = totalBytes > 0 ? Math.min(100, Math.round((offset / totalBytes) * 100)) : 100
      onProgress?.({ percent, writtenBytes: offset, totalBytes })
    }

    return { status: 'saved', path: chosenPath }
  }

  // Browser File System Access API fallback (Chromium)
  const winPicker = (
    window as unknown as {
      showSaveFilePicker?: (opts: unknown) => Promise<{
        name?: string
        createWritable: () => Promise<{
          write: (data: Blob) => Promise<void>
          close: () => Promise<void>
        }>
      }>
    }
  ).showSaveFilePicker

  if (typeof winPicker === 'function') {
    try {
      const handle = await winPicker({
        suggestedName: clip.filename,
        types: [
          {
            description: 'Video Recording',
            accept: { [clip.mimeType.split(';')[0] || 'video/webm']: [`.${ext}`] }
          }
        ]
      })
      const writable = await handle.createWritable()
      let offset = 0
      onProgress?.({ percent: 0, writtenBytes: 0, totalBytes })
      while (offset < totalBytes) {
        const end = Math.min(totalBytes, offset + SAVE_CHUNK_BYTES)
        await writable.write(clip.blob.slice(offset, end))
        offset = end
        const percent = totalBytes > 0 ? Math.min(100, Math.round((offset / totalBytes) * 100)) : 100
        onProgress?.({ percent, writtenBytes: offset, totalBytes })
      }
      await writable.close()
      return { status: 'saved', path: handle.name || clip.filename }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return { status: 'cancelled' }
      }
    }
  }

  // Final fallback for environments without native picker
  downloadRecordedClip(clip)
  onProgress?.({ percent: 100, writtenBytes: totalBytes, totalBytes })
  return { status: 'saved', path: clip.filename }
}
