/**
 * Pure audio track & background music mixing helpers for Lumina Studio.
 * Shared identically by live preview playback and WebAudio + MediaRecorder export.
 */

export interface MusicTrackConfig {
  /** Object URL (blob:) for the selected audio file */
  url: string
  /** Display filename */
  name: string
  /** Total duration of the source audio file in seconds */
  durationSec: number
  /** Trim start inside the source audio file (seconds) */
  startSec: number
  /** Trim end inside the source audio file (seconds) */
  endSec: number
  /** Offset into the exported video timeline where this music cue begins (seconds) */
  videoOffsetSec: number
  /** 0..150% linear volume multiplier (defaults to 30% so it sits cleanly under voice) */
  volumePct: number
  /** Automatically repeat short audio clips to fill the video duration */
  loop: boolean
  /** Smooth fade-in length in seconds */
  fadeInSec: number
  /** Smooth fade-out length in seconds */
  fadeOutSec: number
  /** Gently lower music volume when Voice Clarity / mic speech is emphasized */
  duckUnderVoice: boolean
  /** Temporarily mute background music without removing it */
  isMuted: boolean
}

export const DEFAULT_MUSIC_TRACK_OPTIONS: Omit<MusicTrackConfig, 'url' | 'name' | 'durationSec' | 'endSec'> = {
  startSec: 0,
  videoOffsetSec: 0,
  volumePct: 30,
  loop: true,
  fadeInSec: 1.2,
  fadeOutSec: 1.8,
  duckUnderVoice: true,
  isMuted: false
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v))
}

/**
 * Picks a smart initial end time when dropping a new music track onto a video.
 * - Long songs (> video clip length) stay trimmed to the clip length so users don't drag endlessly.
 * - Short sounds (<= video clip length) keep their full length and auto-loop.
 */
export function createMusicTrackConfig(
  url: string,
  name: string,
  durationSec: number,
  videoClipSec: number
): MusicTrackConfig {
  const safeDur = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 10
  const safeVideo = Number.isFinite(videoClipSec) && videoClipSec > 0 ? videoClipSec : safeDur
  const isLongTrack = safeDur > safeVideo + 1
  return {
    ...DEFAULT_MUSIC_TRACK_OPTIONS,
    url,
    name,
    durationSec: safeDur,
    startSec: 0,
    endSec: isLongTrack ? Math.min(safeDur, Math.max(1, safeVideo)) : safeDur,
    loop: !isLongTrack
  }
}

/** Returns the effective duration of the trimmed audio slice. */
export function getMusicSliceDuration(music: Pick<MusicTrackConfig, 'startSec' | 'endSec' | 'durationSec'>): number {
  const start = clamp(music.startSec, 0, Math.max(0, music.durationSec - 0.1))
  const end = clamp(music.endSec, start + 0.1, Math.max(0.2, music.durationSec))
  return Math.max(0.1, end - start)
}

/**
 * Given the current video timeline position (`videoTimeSec`), computes which exact second
 * inside the audio file should be playing — or `null` if the track is inactive at this time
 * (before `videoOffsetSec`, or after the clip ends when `loop` is false).
 */
export function computeMusicPlaybackTime(
  music: Pick<MusicTrackConfig, 'startSec' | 'endSec' | 'durationSec' | 'videoOffsetSec' | 'loop'>,
  videoTimeSec: number,
  clipStartSec: number
): number | null {
  const elapsedInClip = videoTimeSec - clipStartSec - Math.max(0, music.videoOffsetSec)
  if (elapsedInClip < 0) return null

  const start = clamp(music.startSec, 0, Math.max(0, music.durationSec - 0.1))
  const end = clamp(music.endSec, start + 0.1, Math.max(0.2, music.durationSec))
  const sliceLen = Math.max(0.1, end - start)

  if (music.loop) {
    return start + (elapsedInClip % sliceLen)
  }
  if (elapsedInClip >= sliceLen) return null
  return start + elapsedInClip
}

/**
 * Computes the linear gain (0..1.5) for the background music at `videoTimeSec`,
 * including smooth fade-in, fade-out, voice ducking, and mute state.
 */
export function computeMusicGainAtTime(
  music: MusicTrackConfig,
  videoTimeSec: number,
  clipStartSec: number,
  clipEndSec: number,
  voicePresent = false
): number {
  if (music.isMuted || music.volumePct <= 0) return 0

  const musicStartOnVideo = clipStartSec + Math.max(0, music.videoOffsetSec)
  const sliceLen = getMusicSliceDuration(music)
  const naturalEndOnVideo = music.loop ? clipEndSec : Math.min(clipEndSec, musicStartOnVideo + sliceLen)

  if (videoTimeSec < musicStartOnVideo || videoTimeSec >= naturalEndOnVideo) {
    return 0
  }

  let gain = clamp(music.volumePct / 100, 0, 1.5)

  if (music.duckUnderVoice && voicePresent) {
    gain *= 0.62
  }

  const activeLen = Math.max(0.1, naturalEndOnVideo - musicStartOnVideo)
  const fromStart = videoTimeSec - musicStartOnVideo
  const toEnd = naturalEndOnVideo - videoTimeSec

  const effFadeIn = Math.min(Math.max(0, music.fadeInSec), activeLen * 0.45)
  const effFadeOut = Math.min(Math.max(0, music.fadeOutSec), activeLen * 0.45)

  if (effFadeIn > 0.01 && fromStart < effFadeIn) {
    gain *= clamp(fromStart / effFadeIn, 0, 1)
  }
  if (effFadeOut > 0.01 && toEnd < effFadeOut) {
    gain *= clamp(toEnd / effFadeOut, 0, 1)
  }

  return gain
}

/** Reads the duration of an audio file URL using a lightweight temporary HTMLAudioElement. */
export function probeAudioDuration(url: string): Promise<number> {
  return new Promise((resolve) => {
    const audio = document.createElement('audio')
    audio.preload = 'metadata'
    const done = (dur: number) => {
      audio.removeEventListener('loadedmetadata', onMeta)
      audio.removeEventListener('error', onErr)
      audio.removeAttribute('src')
      resolve(Number.isFinite(dur) && dur > 0 ? dur : 10)
    }
    const onMeta = () => done(audio.duration)
    const onErr = () => done(10)
    audio.addEventListener('loadedmetadata', onMeta)
    audio.addEventListener('error', onErr)
    audio.src = url
  })
}
