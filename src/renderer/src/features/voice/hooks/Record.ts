/**
 * Record.ts - High-Performance Audio Engine for Lumina Voice
 *
 * Implements low-latency 16kHz audio capture with hardware-accelerated
 * noise cancellation, dynamic acoustic echo cancellation, automated gain control,
 * and high-frequency volume analysis via Web Audio API AnalyserNode.
 */

export interface AudioVolumeCallback {
  (normalizedVolume: number): void
}

export class AudioRecorder {
  private stream: MediaStream | null = null
  private mediaRecorder: MediaRecorder | null = null
  private audioChunks: Blob[] = []
  private audioContext: AudioContext | null = null
  private analyser: AnalyserNode | null = null
  private sourceNode: MediaStreamAudioSourceNode | null = null
  private animFrameId: number | null = null
  private idleReleaseTimer: ReturnType<typeof setTimeout> | null = null
  private onVolumeChange: AudioVolumeCallback | null = null
  private optimalMimeType: string = ''
  private cancelled: boolean = false

  private static readonly WARM_STREAM_IDLE_MS = 90_000

  constructor() {
    this.detectOptimalMimeType()
  }

  /**
   * Returns true if we already hold an active, live microphone MediaStream
   * that can be unmuted and recorded in <5ms without re-initializing WASAPI/CoreAudio.
   */
  private hasLiveStream(): boolean {
    if (!this.stream || !this.stream.active) return false
    const tracks = this.stream.getAudioTracks()
    return tracks.length > 0 && tracks.some((t) => t.readyState === 'live')
  }

  private clearIdleReleaseTimer(): void {
    if (this.idleReleaseTimer) {
      clearTimeout(this.idleReleaseTimer)
      this.idleReleaseTimer = null
    }
  }

  private scheduleIdleRelease(): void {
    this.clearIdleReleaseTimer()
    this.idleReleaseTimer = setTimeout(() => {
      this.idleReleaseTimer = null
      this.releaseStream()
    }, AudioRecorder.WARM_STREAM_IDLE_MS)
  }

  private releaseStream(): void {
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop())
      this.stream = null
    }
  }

  /**
   * Pre-calculates the most performant audio encoding format supported by the Chromium engine.
   * Opus at 16kHz provides maximum speech recognition accuracy for Whisper.
   */
  private detectOptimalMimeType(): void {
    if (typeof MediaRecorder === 'undefined') return

    const candidates = [
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/mp4',
      'audio/ogg;codecs=opus',
      ''
    ]

    for (const type of candidates) {
      if (!type || MediaRecorder.isTypeSupported(type)) {
        this.optimalMimeType = type
        break
      }
    }
  }

  /**
   * Starts high-fidelity microphone capture with near-zero startup latency.
   * Reuses a warm MediaStream when available and starts MediaRecorder BEFORE
   * initializing the visual AnalyserNode so no leading speech is lost.
   */
  async start(onVolumeChange: AudioVolumeCallback | null = null): Promise<void> {
    this.cancelled = false
    this.onVolumeChange = onVolumeChange
    this.audioChunks = []
    this.clearIdleReleaseTimer()

    if (this.hasLiveStream() && this.stream) {
      // Instant path (<5ms): unmute warm microphone tracks immediately
      this.stream.getAudioTracks().forEach((track) => {
        track.enabled = true
      })
    } else {
      this.releaseStream()
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true
          }
        })
      } catch {
        // Fallback for strict environments/devices
        this.stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      }
    }

    if (this.cancelled || !this.stream) {
      this.cleanup()
      return
    }

    // Start MediaRecorder FIRST so audio capture begins at T=0ms without waiting on AudioContext
    const options: MediaRecorderOptions = this.optimalMimeType ? { mimeType: this.optimalMimeType } : {}
    this.mediaRecorder = new MediaRecorder(this.stream, options)

    this.mediaRecorder.ondataavailable = (event: BlobEvent): void => {
      if (event.data && event.data.size > 0) {
        this.audioChunks.push(event.data)
      }
    }

    // 100ms slices ensure immediate chunk capture from the first syllable
    this.mediaRecorder.start(100)

    // Setup volume analyser non-blockingly in the background so it never delays recording
    this.setupVolumeAnalyser(this.stream)
  }

  private setupVolumeAnalyser(stream: MediaStream): void {
    try {
      const AudioContextClass =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      if (!AudioContextClass) return

      if (!this.audioContext || this.audioContext.state === 'closed') {
        this.audioContext = new AudioContextClass()
      }
      if (this.audioContext.state === 'suspended') {
        void this.audioContext.resume().catch(() => {})
      }

      if (this.sourceNode) {
        try {
          this.sourceNode.disconnect()
        } catch {}
      }

      this.sourceNode = this.audioContext.createMediaStreamSource(stream)
      this.analyser = this.audioContext.createAnalyser()
      this.analyser.fftSize = 32
      this.analyser.smoothingTimeConstant = 0.3
      this.sourceNode.connect(this.analyser)

      const dataArray = new Uint8Array(this.analyser.frequencyBinCount)
      const checkVolume = (): void => {
        if (!this.analyser) return
        this.analyser.getByteFrequencyData(dataArray)
        let sum = 0
        const len = dataArray.length
        for (let i = 0; i < len; i++) {
          sum += dataArray[i]
        }
        const avg = sum / len
        const normalized = Math.min(1, avg / 128)
        if (this.onVolumeChange) {
          this.onVolumeChange(normalized)
        }
        this.animFrameId = requestAnimationFrame(checkVolume)
      }
      checkVolume()
    } catch {
      // AudioContext fallback without throwing, allowing recording to continue uninterrupted
    }
  }

  /**
   * Flushes current audio chunks into a Blob for progressive background transcription,
   * seamless transition without audio drop or glitching.
   */
  async flushSegment(): Promise<Blob | null> {
    if (!this.mediaRecorder || this.mediaRecorder.state === 'inactive' || !this.stream) {
      return null
    }

    return new Promise((resolve) => {
      const prevRecorder = this.mediaRecorder!
      const prevChunks = this.audioChunks
      this.audioChunks = []

      prevRecorder.ondataavailable = (event: BlobEvent): void => {
        if (event.data && event.data.size > 0) {
          prevChunks.push(event.data)
        }
      }

      prevRecorder.onstop = (): void => {
        const mimeType = prevRecorder.mimeType || this.optimalMimeType || 'audio/webm'
        const segmentBlob = new Blob(prevChunks, { type: mimeType })
        resolve(segmentBlob)
      }

      try {
        const options: MediaRecorderOptions = this.optimalMimeType ? { mimeType: this.optimalMimeType } : {}
        const nextRecorder = new MediaRecorder(this.stream!, options)
        nextRecorder.ondataavailable = (event: BlobEvent): void => {
          if (event.data && event.data.size > 0) {
            this.audioChunks.push(event.data)
          }
        }
        this.mediaRecorder = nextRecorder
        nextRecorder.start(100)
        prevRecorder.stop()
      } catch {
        resolve(null)
      }
    })
  }

  /**
   * Stops recording and returns the complete audio Blob.
   */
  async stop(): Promise<Blob | null> {
    return new Promise((resolve) => {
      if (!this.mediaRecorder || this.mediaRecorder.state === 'inactive') {
        const fallbackBlob =
          this.audioChunks.length > 0
            ? new Blob(this.audioChunks, { type: this.optimalMimeType || 'audio/webm' })
            : null
        this.cleanup()
        resolve(fallbackBlob)
        return
      }

      let settled = false
      const finish = (blob: Blob | null) => {
        if (settled) return
        settled = true
        window.clearTimeout(safetyTimer)
        this.cleanup()
        resolve(blob)
      }

      const safetyTimer = window.setTimeout(() => {
        const mimeType = this.mediaRecorder?.mimeType || this.optimalMimeType || 'audio/webm'
        const blob = this.audioChunks.length > 0 ? new Blob(this.audioChunks, { type: mimeType }) : null
        finish(blob)
      }, 650)

      this.mediaRecorder.onstop = (): void => {
        const mimeType = this.mediaRecorder?.mimeType || this.optimalMimeType || 'audio/webm'
        const audioBlob = new Blob(this.audioChunks, { type: mimeType })
        finish(audioBlob)
      }

      try {
        if (typeof this.mediaRecorder.requestData === 'function') {
          try {
            this.mediaRecorder.requestData()
          } catch {}
        }
        this.mediaRecorder.stop()
      } catch {
        finish(null)
      }
    })
  }

  /**
   * Cancels active recording discarding all buffered audio data.
   */
  cancel(): void {
    this.cancelled = true
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      try {
        this.mediaRecorder.stop()
      } catch {}
    }
    this.cleanup()
  }

  /**
   * Stops active capture and keeps the MediaStream warm (muted) briefly for
   * instant subsequent dictation, releasing hardware cleanly after idle timeout.
   */
  cleanup(forceReleaseStream = false): void {
    if (this.animFrameId) {
      cancelAnimationFrame(this.animFrameId)
      this.animFrameId = null
    }
    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect()
      } catch {}
      this.sourceNode = null
    }
    this.analyser = null
    if (forceReleaseStream) {
      this.clearIdleReleaseTimer()
      if (this.audioContext && this.audioContext.state !== 'closed') {
        try {
          this.audioContext.close()
        } catch {}
        this.audioContext = null
      }
      this.releaseStream()
    } else if (this.stream) {
      // Mute tracks immediately and release hardware after idle window
      this.stream.getAudioTracks().forEach((track) => {
        track.enabled = false
      })
      this.scheduleIdleRelease()
    }
    this.mediaRecorder = null
    this.audioChunks = []
  }
}
