import {
  buildRecordingFilename,
  getVideoBitrateForQuality,
  getVideoConstraintsForQuality,
  selectSupportedMimeType,
  type RecordedClip,
  type RecorderOptions,
  type RecordingDraftMeta
} from './recorderTypes'
import { patchWebmBlobDuration } from './webmDuration'
import { CursorTelemetryRecorder } from './cinematicCamera'

interface ExtendedDisplayMediaOptions extends DisplayMediaStreamOptions {
  preferCurrentTab?: boolean
  selfBrowserSurface?: 'include' | 'exclude'
  surfaceSwitching?: 'include' | 'exclude'
}

export interface RecorderEngineCallbacks {
  onExternalStop?: () => void
  onError?: (message: string) => void
}

const SAVE_CHUNK_BYTES = 2 * 1024 * 1024 // 2 MB chunks for non-draft fallback saves
const MAX_IN_MEMORY_PREVIEW_BYTES = 80 * 1024 * 1024 // 80 MB cap keeps RAM flat for 10–60+ min captures
const MAX_RECOVERED_PREVIEW_BYTES = 40 * 1024 * 1024 // 40 MB cap for loading crash-recovered preview

function isTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__)
  )
}

async function invokeTauri<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke<T>(cmd, args)
}

async function filePathToAssetUrl(filePath?: string | null): Promise<string | null> {
  if (!filePath || !isTauriRuntime()) return null
  try {
    const { convertFileSrc } = await import('@tauri-apps/api/core')
    return typeof convertFileSrc === 'function' ? convertFileSrc(filePath) : null
  } catch {
    return null
  }
}

function uint8ToBase64(bytes: Uint8Array): string {
  const step = 0x8000
  const parts: string[] = []
  for (let i = 0; i < bytes.length; i += step) {
    // Pass Uint8Array directly to fromCharCode (avoids allocating a boxed Array via Array.from)
    parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + step) as unknown as number[]))
  }
  return btoa(parts.join(''))
}

/**
 * Encodes a recorded video Blob to base64 using native browser FileReader
 * instead of blocking the JS main thread with boxed Array.from() allocations.
 */
function blobToBase64(blob: Blob): Promise<string> {
  if (typeof FileReader !== 'undefined') {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => {
        const result = reader.result
        if (typeof result !== 'string') {
          reject(new Error('Unexpected FileReader result'))
          return
        }
        const marker = ';base64,'
        const markerIdx = result.indexOf(marker)
        if (markerIdx >= 0) {
          resolve(result.slice(markerIdx + marker.length))
          return
        }
        const commaIdx = result.lastIndexOf(',')
        resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result)
      }
      reader.onerror = () => reject(reader.error ?? new Error('Failed to encode chunk'))
      reader.readAsDataURL(blob)
    })
  }
  return blob.arrayBuffer().then((buf) => uint8ToBase64(new Uint8Array(buf)))
}

function base64ToUint8(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64)
  const out = new Uint8Array(new ArrayBuffer(binary.length))
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}

function createSessionId(): string {
  const rand = Math.random().toString(36).slice(2, 10)
  return `${Date.now().toString(36)}-${rand}`
}

/**
 * Encapsulates screen/window capture, crisp voice narration mixing, real-time
 * audio metering, live-to-disk crash-safe streaming (Tauri/Rust), and WebM
 * duration patching with guaranteed resource cleanup.
 */
export class LuminaRecorderEngine {
  private displayStream: MediaStream | null = null
  private micStream: MediaStream | null = null
  private combinedStream: MediaStream | null = null
  private audioContext: AudioContext | null = null
  private audioDestination: MediaStreamAudioDestinationNode | null = null
  private audioNodes: AudioNode[] = []
  private analyser: AnalyserNode | null = null
  private analyserData: Uint8Array<ArrayBuffer> | null = null
  private gateTimer: ReturnType<typeof setInterval> | null = null
  private visibilityGuard: (() => void) | null = null
  private mediaRecorder: MediaRecorder | null = null
  private chunks: Blob[] = []
  private memoryBytes = 0
  private memoryCapped = false
  private totalRecordedBytes = 0
  private mimeType = 'video/webm'
  private filename = ''
  private startedAt = 0
  private pausedAccumulatedMs = 0
  private pausedAt: number | null = null
  private draftSessionId: string | null = null
  private draftWriteWarned = false
  private diskWriteChain: Promise<void> = Promise.resolve()
  private stopPromiseResolver: ((clip: RecordedClip | null) => void) | null = null
  private callbacks: RecorderEngineCallbacks = {}
  private telemetryRecorder: CursorTelemetryRecorder | null = null

  /**
   * Stage 1: Request OS screen/window permission & microphone immediately.
   * Does NOT begin recording yet so a clean transparent countdown can run
   * after the user picks their window, with zero picker frames recorded.
   */
  async prepareCapture(
    options: RecorderOptions,
    callbacks: RecorderEngineCallbacks = {}
  ): Promise<void> {
    this.dispose()
    this.callbacks = callbacks

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
      throw new Error('Screen recording is not supported in this runtime environment.')
    }

    const displayOptions: ExtendedDisplayMediaOptions = {
      video: {
        ...getVideoConstraintsForQuality(options.quality, options.fps),
        displaySurface: 'window'
      } as MediaTrackConstraints,
      audio: options.includeSystemAudio,
      preferCurrentTab: true,
      selfBrowserSurface: 'include',
      surfaceSwitching: 'exclude'
    }

    const prevTitle = typeof document !== 'undefined' ? document.title : ''
    if (typeof document !== 'undefined') {
      document.title = 'Brinsharp'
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
            // Disable aggressive WebRTC AGC so voice level stays steady instead of pumping up/down
            autoGainControl: false,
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
    this.memoryBytes = 0
    this.memoryCapped = false
    this.totalRecordedBytes = 0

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
    this.filename = buildRecordingFilename(this.mimeType)

    // Handle user clicking browser/OS "Stop sharing" button (even during countdown)
    const primaryVideoTrack = this.displayStream.getVideoTracks()[0]
    if (primaryVideoTrack) {
      primaryVideoTrack.onended = () => {
        this.callbacks.onExternalStop?.()
      }
    }
  }

  /**
   * Stage 2: Start MediaRecorder and live-to-disk crash-safe draft streaming.
   * Call after `prepareCapture()` (and optional countdown).
   */
  async beginRecording(): Promise<void> {
    if (!this.mediaRecorder || !this.combinedStream) {
      throw new Error('Capture stream is not prepared.')
    }

    this.startedAt = Date.now()
    this.pausedAccumulatedMs = 0
    this.pausedAt = null
    this.draftSessionId = null
    this.draftWriteWarned = false
    this.diskWriteChain = Promise.resolve()

    // Open crash-safe disk draft in Tauri before starting MediaRecorder
    if (isTauriRuntime()) {
      const sessionId = createSessionId()
      try {
        await invokeTauri<RecordingDraftMeta>('start_recording_draft', {
          sessionId,
          filename: this.filename,
          mimeType: this.mimeType
        })
        this.draftSessionId = sessionId
      } catch (err) {
        this.callbacks.onError?.(
          err instanceof Error
            ? `Disk draft unavailable (${err.message}); recording in memory.`
            : 'Disk draft unavailable; recording in memory.'
        )
      }
    }

    this.mediaRecorder.ondataavailable = (event) => {
      const chunk = event.data
      if (!chunk || chunk.size === 0) return

      this.totalRecordedBytes += chunk.size

      if (this.draftSessionId) {
        // Stream chunk sequentially to Rust disk draft so crashes never lose footage
        const sessionId = this.draftSessionId
        const durationSnapshot = this.getElapsedMs()
        this.diskWriteChain = this.diskWriteChain
          .then(async () => {
            const chunkBase64 = await blobToBase64(chunk)
            await invokeTauri<number>('append_recording_draft_chunk', {
              sessionId,
              chunkBase64,
              durationMs: durationSnapshot
            })
          })
          .catch((err) => {
            if (this.draftWriteWarned) return
            this.draftWriteWarned = true
            const detail =
              err instanceof Error
                ? err.message
                : typeof err === 'string' && err.trim()
                  ? err
                  : 'Disk write failed.'
            this.callbacks.onError?.(`Draft write warning: ${detail}`)
          })

        // Keep an in-memory preview copy only while under the safe RAM cap
        if (!this.memoryCapped) {
          if (this.memoryBytes + chunk.size <= MAX_IN_MEMORY_PREVIEW_BYTES) {
            this.chunks.push(chunk)
            this.memoryBytes += chunk.size
          } else {
            this.chunks = []
            this.memoryBytes = 0
            this.memoryCapped = true
          }
        }
      } else {
        this.chunks.push(chunk)
        this.memoryBytes += chunk.size
      }
    }

    this.mediaRecorder.onstop = () => {
      void this.finalizeStop()
    }

    // 2500ms timeslice cuts IPC/encoding/disk churn by 2.5x while staying crash-safe
    this.telemetryRecorder = new CursorTelemetryRecorder(
      () => this.getElapsedMs(),
      () => this.pausedAt !== null
    )
    this.telemetryRecorder.start()
    if (this.audioContext && this.audioContext.state === 'suspended') {
      try {
        await this.audioContext.resume()
      } catch {
        // Continue recording even if resume rejects
      }
    }

    this.mediaRecorder.start(2500)
  }

  /** Convenience single-step start (prepare + immediately begin recording). */
  async start(options: RecorderOptions, callbacks: RecorderEngineCallbacks = {}): Promise<void> {
    await this.prepareCapture(options, callbacks)
    await this.beginRecording()
  }

  private async finalizeStop(): Promise<void> {
    const elapsed = this.getElapsedMs()
    const draftId = this.draftSessionId
    const mimeType = this.mimeType
    const filename = this.filename || buildRecordingFilename(mimeType)
    const rawChunks = this.chunks
    const totalBytesFallback = this.totalRecordedBytes
    const telemetry = this.telemetryRecorder?.stop()
    this.telemetryRecorder = null

    this.cleanupStreams()

    // Ensure all queued disk chunks are flushed before finalizing the draft header
    await this.diskWriteChain

    let finalSizeBytes = totalBytesFallback
    let finalizedFilePath: string | null = null
    if (draftId) {
      try {
        const meta = await invokeTauri<RecordingDraftMeta>('finalize_recording_draft', {
          sessionId: draftId,
          durationMs: elapsed
        })
        finalSizeBytes = meta.sizeBytes || finalSizeBytes
        finalizedFilePath = meta.filePath || null
      } catch {
        // Keep whatever bytes were already streamed
      }
    }

    let previewBlob: Blob | null = null
    let previewUrl: string | null = null
    if (!this.memoryCapped && rawChunks.length > 0) {
      const assembled = new Blob(rawChunks, { type: mimeType })
      if (assembled.size > 0) {
        previewBlob = await patchWebmBlobDuration(assembled, elapsed)
        previewUrl = URL.createObjectURL(previewBlob)
        if (!draftId) {
          finalSizeBytes = previewBlob.size
        }
      }
    }

    // For large disk-backed recordings (> 80 MB), stream directly from disk via Tauri asset URL
    // so the user can always play, scrub, and open Studio with zero extra RAM.
    if (!previewUrl && finalizedFilePath) {
      previewUrl = await filePathToAssetUrl(finalizedFilePath)
    }

    const clip: RecordedClip | null =
      finalSizeBytes > 0
        ? {
            blob: previewBlob,
            url: previewUrl,
            filename,
            mimeType,
            durationMs: elapsed,
            sizeBytes: finalSizeBytes,
            ...(draftId ? { draftSessionId: draftId } : {}),
            ...(telemetry && (telemetry.clicks.length > 0 || telemetry.samples.length > 0)
              ? { telemetry }
              : {})
          }
        : null

    this.chunks = []
    this.memoryBytes = 0
    this.memoryCapped = false
    this.draftSessionId = null

    const resolve = this.stopPromiseResolver
    this.stopPromiseResolver = null
    resolve?.(clip)
  }

  private buildMixedAudioTrack(): MediaStreamTrack | null {
    const displayAudioTracks = this.displayStream?.getAudioTracks() ?? []
    const micAudioTracks = this.micStream?.getAudioTracks() ?? []
    if (displayAudioTracks.length === 0 && micAudioTracks.length === 0) {
      return null
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) {
      return micAudioTracks[0] ?? displayAudioTracks[0] ?? null
    }

    try {
      this.audioContext = new AudioCtx()
      // Start running immediately so WebView2/Chromium doesn't stay suspended on long captures
      if (this.audioContext.state === 'suspended') {
        void this.audioContext.resume().catch(() => {})
      }
      const destination = this.audioContext.createMediaStreamDestination()
      this.audioDestination = destination
      this.audioNodes = [destination]

      if (displayAudioTracks.length > 0) {
        const displayAudioSource = this.audioContext.createMediaStreamSource(
          new MediaStream(displayAudioTracks)
        )
        displayAudioSource.connect(destination)
        this.audioNodes.push(displayAudioSource)
      }

      if (micAudioTracks.length > 0) {
        const micSource = this.audioContext.createMediaStreamSource(new MediaStream(micAudioTracks))

        // Gentle, transparent voice chain: removes low rumble while keeping
        // voice level and tone completely natural and steady (no pumping/warble).
        const highpass = this.audioContext.createBiquadFilter()
        highpass.type = 'highpass'
        highpass.frequency.value = 80
        highpass.Q.value = 0.707

        const compressor = this.audioContext.createDynamicsCompressor()
        compressor.threshold.value = -18
        compressor.knee.value = 24
        compressor.ratio.value = 2.0
        compressor.attack.value = 0.015
        compressor.release.value = 0.25

        const analyser = this.audioContext.createAnalyser()
        analyser.fftSize = 256
        const gateData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount))

        micSource.connect(highpass)
        highpass.connect(compressor)
        compressor.connect(analyser)
        analyser.connect(destination)

        // Pin every AudioNode on the instance so V8/Chromium NEVER garbage-collects
        // the live microphone/filter graph mid-recording on long videos.
        this.audioNodes.push(micSource, highpass, compressor, analyser)

        this.analyser = analyser
        this.analyserData = gateData

        // Lightweight keep-alive check so WebView2 never suspends the AudioContext mid-capture
        this.gateTimer = setInterval(() => {
          const ctx = this.audioContext
          if (!ctx || ctx.state === 'closed') return
          if (ctx.state === 'suspended' && this.mediaRecorder?.state === 'recording') {
            void ctx.resume().catch(() => {})
          }
        }, 500)

        if (typeof document !== 'undefined') {
          const keepAudioAlive = () => {
            if (this.audioContext?.state === 'suspended' && this.mediaRecorder?.state === 'recording') {
              void this.audioContext.resume().catch(() => {})
            }
          }
          document.addEventListener('visibilitychange', keepAudioAlive)
          window.addEventListener('blur', keepAudioAlive)
          this.visibilityGuard = () => {
            document.removeEventListener('visibilitychange', keepAudioAlive)
            window.removeEventListener('blur', keepAudioAlive)
          }
        }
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

  isPrepared(): boolean {
    return Boolean(this.mediaRecorder && this.combinedStream)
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
    for (const node of this.audioNodes) {
      try {
        node.disconnect()
      } catch {
        // Ignore already-disconnected nodes
      }
    }
    this.audioNodes = []
    this.audioDestination = null
    if (this.gateTimer) {
      clearInterval(this.gateTimer)
      this.gateTimer = null
    }
    if (this.visibilityGuard) {
      this.visibilityGuard()
      this.visibilityGuard = null
    }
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
    this.memoryBytes = 0
    this.memoryCapped = false
    this.totalRecordedBytes = 0
    this.startedAt = 0
    this.pausedAccumulatedMs = 0
    this.pausedAt = null
    this.draftSessionId = null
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

export function downloadRecordedClip(clip: RecordedClip): void {
  if (!clip.url) return
  const link = document.createElement('a')
  link.href = clip.url
  link.download = clip.filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
}

export async function listRecoverableDrafts(): Promise<RecordingDraftMeta[]> {
  if (!isTauriRuntime()) return []
  try {
    return await invokeTauri<RecordingDraftMeta[]>('list_recoverable_recordings')
  } catch {
    return []
  }
}

export async function discardRecordingDraft(sessionId?: string): Promise<void> {
  if (!sessionId || !isTauriRuntime()) return
  try {
    await invokeTauri('discard_recording_draft', { sessionId })
  } catch {
    // Ignore cleanup errors
  }
}

export async function loadDraftAsClip(meta: RecordingDraftMeta): Promise<RecordedClip> {
  let blob: Blob | null = null
  let url: string | null = null

  if (isTauriRuntime() && meta.sizeBytes <= MAX_RECOVERED_PREVIEW_BYTES) {
    try {
      const b64 = await invokeTauri<string | null>('read_recording_draft_preview', {
        sessionId: meta.sessionId,
        maxBytes: MAX_RECOVERED_PREVIEW_BYTES
      })
      if (b64) {
        const rawBlob = new Blob([base64ToUint8(b64)], { type: meta.mimeType || 'video/webm' })
        blob = await patchWebmBlobDuration(rawBlob, meta.durationMs)
        url = URL.createObjectURL(blob)
      }
    } catch {
      // Fall back to metadata-only clip (still saves natively from disk)
    }
  }

  // Stream large recovered disk drafts directly from disk via Tauri asset URL (zero RAM copy)
  if (!url && meta.filePath) {
    url = await filePathToAssetUrl(meta.filePath)
  }

  return {
    blob,
    url,
    filename: meta.filename,
    mimeType: meta.mimeType,
    durationMs: meta.durationMs,
    sizeBytes: meta.sizeBytes,
    draftSessionId: meta.sessionId,
    recovered: true
  }
}

/**
 * Opens a native OS Save File Picker and saves the recorded video.
 * - For disk-backed Tauri drafts (including crash-recovered clips), performs an
 *   instant native Rust file copy with automatic WebM duration repair.
 * - Otherwise streams in 2 MB chunks so large captures save cleanly.
 */
export async function saveRecordedClipWithPicker(
  clip: RecordedClip,
  onProgress?: (info: SaveProgressInfo) => void
): Promise<SaveClipResult> {
  const totalBytes = clip.blob?.size ?? clip.sizeBytes
  const ext = clip.mimeType.toLowerCase().includes('mp4') ? 'mp4' : 'webm'

  if (isTauriRuntime()) {
    const chosenPath = await invokeTauri<string | null>('pick_recording_save_path', {
      defaultName: clip.filename,
      extension: ext
    })
    if (!chosenPath) {
      return { status: 'cancelled' }
    }

    // Fast path: native Rust copy from the live-streamed disk draft
    if (clip.draftSessionId) {
      onProgress?.({ percent: 15, writtenBytes: 0, totalBytes })
      const copied = await invokeTauri<number>('save_recording_draft_to_path', {
        sessionId: clip.draftSessionId,
        targetPath: chosenPath
      })
      onProgress?.({ percent: 100, writtenBytes: copied || totalBytes, totalBytes })
      return { status: 'saved', path: chosenPath }
    }

    // Fallback chunked writer when no disk draft exists
    if (!clip.blob) {
      throw new Error('Recording data is unavailable.')
    }
    let offset = 0
    onProgress?.({ percent: 0, writtenBytes: 0, totalBytes })

    while (offset < totalBytes) {
      const end = Math.min(totalBytes, offset + SAVE_CHUNK_BYTES)
      const slice = clip.blob.slice(offset, end)
      const buffer = await slice.arrayBuffer()
      const chunkBase64 = uint8ToBase64(new Uint8Array(buffer))

      await invokeTauri('write_recording_chunk', {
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

  if (!clip.blob) {
    throw new Error('Recording data is unavailable.')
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
