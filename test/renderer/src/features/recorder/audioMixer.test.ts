import { describe, expect, it } from 'vitest'
import {
  computeMusicGainAtTime,
  computeMusicPlaybackTime,
  createMusicTrackConfig,
  getMusicSliceDuration
} from '../../../../../src/renderer/src/features/recorder/utils/audioMixer'

describe('recorder audioMixer', () => {
  it('auto-trims long songs to video length and auto-loops short sounds', () => {
    const longSong = createMusicTrackConfig('blob:long', 'song.mp3', 180, 30)
    expect(longSong.startSec).toBe(0)
    expect(longSong.endSec).toBe(30)
    expect(longSong.loop).toBe(false)
    expect(longSong.volumePct).toBe(30)

    const shortSfx = createMusicTrackConfig('blob:short', 'beat.wav', 6, 30)
    expect(shortSfx.startSec).toBe(0)
    expect(shortSfx.endSec).toBe(6)
    expect(shortSfx.loop).toBe(true)
  })

  it('computes trimmed slice playback time with looping and start offset', () => {
    const looping = {
      startSec: 2,
      endSec: 6, // 4s slice
      durationSec: 20,
      videoOffsetSec: 5,
      loop: true
    }

    // Before offset -> inactive
    expect(computeMusicPlaybackTime(looping, 3, 0)).toBeNull()
    // Right at offset -> slice start (2s)
    expect(computeMusicPlaybackTime(looping, 5, 0)).toBeCloseTo(2, 5)
    // 1.5s after offset -> 3.5s
    expect(computeMusicPlaybackTime(looping, 6.5, 0)).toBeCloseTo(3.5, 5)
    // 5s after offset -> wraps around 4s slice -> 3s
    expect(computeMusicPlaybackTime(looping, 10, 0)).toBeCloseTo(3, 5)

    // Non-looping stops after slice finishes
    const once = { ...looping, loop: false }
    expect(computeMusicPlaybackTime(once, 9.5, 0)).toBeNull()
    expect(getMusicSliceDuration(once)).toBeCloseTo(4, 5)
  })

  it('applies smooth fade-in, fade-out, voice ducking, and mute to music gain', () => {
    const track = {
      url: 'blob:m',
      name: 'bg.mp3',
      durationSec: 60,
      startSec: 0,
      endSec: 60,
      videoOffsetSec: 0,
      volumePct: 50, // 0.5 linear
      loop: true,
      fadeInSec: 2,
      fadeOutSec: 2,
      duckUnderVoice: true,
      isMuted: false
    }

    // Halfway through 2s fade-in -> ~0.25
    expect(computeMusicGainAtTime(track, 1, 0, 20, false)).toBeCloseTo(0.25, 3)
    // Mid-track without voice -> 0.5
    expect(computeMusicGainAtTime(track, 10, 0, 20, false)).toBeCloseTo(0.5, 3)
    // Mid-track with voice ducking -> 0.5 * 0.62 = 0.31
    expect(computeMusicGainAtTime(track, 10, 0, 20, true)).toBeCloseTo(0.31, 3)
    // Halfway through 2s fade-out -> ~0.25
    expect(computeMusicGainAtTime(track, 19, 0, 20, false)).toBeCloseTo(0.25, 3)
    // Muted -> 0
    expect(computeMusicGainAtTime({ ...track, isMuted: true }, 10, 0, 20, false)).toBe(0)
  })
})
