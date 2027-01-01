import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import {
  DEFAULT_RECORDER_OPTIONS,
  LuminaRecorder,
  LuminaRecordingReviewModal,
  SHORTS_HEIGHT,
  SHORTS_WIDTH,
  ShortsStudioModal,
  buildRecordingFilename,
  computeShortFrameLayout,
  formatBytes,
  formatDuration,
  patchWebmBlobDuration,
  useRecorderStore
} from '../../../../../src/renderer/src/features/recorder'
import { openWebcamStream } from '../../../../../src/renderer/src/features/recorder/utils/webcamOverlay'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import {
  APP_BACKDROP_PRESETS,
  DEFAULT_APP_BACKDROP_SETTINGS
} from '../../../../../src/renderer/src/features/backdrop'
import { useSettingsStore } from '../../../../../src/renderer/src/core/store/SettingStore'
import ActivityBar from '../../../../../src/renderer/src/features/Navigation/ActivityBar'

describe('LuminaRecorder feature', () => {
  beforeEach(() => {
    useRecorderStore.setState({
      isOpen: false,
      status: 'idle',
      elapsedMs: 0,
      isMicMuted: false,
      options: { ...DEFAULT_RECORDER_OPTIONS },
      lastClip: null,
      recoverableDrafts: [],
      error: null
    })
    useSettingsStore.setState((state) => ({
      settings: {
        ...state.settings,
        appBackdrop: { ...DEFAULT_APP_BACKDROP_SETTINGS }
      }
    }))
  })

  it('formats durations, byte sizes, and filenames cleanly', () => {
    expect(formatDuration(0)).toBe('00:00')
    expect(formatDuration(65_000)).toBe('01:05')
    expect(formatDuration(3_661_000)).toBe('1:01:01')
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(2048)).toBe('2.0 KB')
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB')

    const fixedDate = new Date(2026, 0, 5, 9, 8, 7)
    expect(buildRecordingFilename('video/webm;codecs=vp9,opus', fixedDate)).toBe(
      'lumina-recording-2026-01-05_09-08-07.webm'
    )
    expect(buildRecordingFilename('video/mp4', fixedDate)).toBe(
      'lumina-recording-2026-01-05_09-08-07.mp4'
    )
  })

  it('opens and closes LuminaRecorder from the ActivityBar button and toggles options', () => {
    render(
      <>
        <ActivityBar />
        <LuminaRecorder />
      </>
    )

    const activityBtn = screen.getByTestId('activity-bar-recorder-btn')
    expect(screen.queryByTestId('lumina-recorder')).not.toBeInTheDocument()

    fireEvent.click(activityBtn)
    expect(screen.getByTestId('lumina-recorder')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Brinsharp Studio Recorder' })).toBeInTheDocument()

    const micChip = screen.getByRole('button', { name: /voice mic/i })
    expect(micChip).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(micChip)
    expect(micChip).toHaveAttribute('aria-pressed', 'false')

    const quality1440 = screen.getByRole('button', { name: '1440p' })
    fireEvent.click(quality1440)
    expect(useRecorderStore.getState().options.quality).toBe('1440p')

    fireEvent.click(screen.getByRole('button', { name: /close recorder/i }))
    expect(screen.queryByTestId('lumina-recorder')).not.toBeInTheDocument()
  })

  it('opens BackdropPopover from ActivityBar with >= 10 presets and smooth sliders', () => {
    render(
      <>
        <ActivityBar />
        <LuminaRecorder />
      </>
    )

    // Clicking ActivityBar Backdrop button opens the portaled BackdropPopover WITHOUT toggling backdrop on
    const backdropBtn = screen.getByTestId('activity-bar-backdrop-btn')
    fireEvent.click(backdropBtn)
    expect(screen.getByTestId('app-backdrop-popover')).toBeInTheDocument()
    expect(useSettingsStore.getState().settings.appBackdrop?.enabled).toBe(false)

    // Includes "None" tile + all wallpaper presets (>= 10)
    const radios = screen.getAllByRole('radio')
    expect(radios.length).toBe(APP_BACKDROP_PRESETS.length + 1)

    // Selecting a wallpaper enables the backdrop
    fireEvent.click(radios[3])
    expect(useSettingsStore.getState().settings.appBackdrop?.presetId).toBe(
      APP_BACKDROP_PRESETS[2].id
    )
    expect(useSettingsStore.getState().settings.appBackdrop?.enabled).toBe(true)

    // Selecting "None" removes the backdrop cleanly (solid app)
    fireEvent.click(screen.getByRole('radio', { name: 'None' }))
    expect(useSettingsStore.getState().settings.appBackdrop?.enabled).toBe(false)

    const paddingSlider = screen.getByLabelText('Frame padding')
    fireEvent.change(paddingSlider, { target: { value: '24' } })
    fireEvent.mouseUp(paddingSlider)
    expect(useSettingsStore.getState().settings.appBackdrop?.padding).toBe(24)

    // Even during active recording, backdrop stays controlled by the single source of truth
    useRecorderStore.setState({ status: 'recording' })
    fireEvent.click(radios[2])
    expect(useSettingsStore.getState().settings.appBackdrop?.enabled).toBe(true)
    fireEvent.click(screen.getByRole('radio', { name: 'None' }))
    expect(useSettingsStore.getState().settings.appBackdrop?.enabled).toBe(false)
    fireEvent.click(radios[1])
    expect(useSettingsStore.getState().settings.appBackdrop?.enabled).toBe(true)

    const blurSlider = screen.getByLabelText('Wallpaper blur')
    fireEvent.change(blurSlider, { target: { value: '10' } })
    fireEvent.mouseUp(blurSlider)
    expect(useSettingsStore.getState().settings.appBackdrop?.blur).toBe(10)
  })

  it('closes overlays in LIFO order on Escape without exiting Zen Mode until all modals are closed', () => {
    useSettingsStore.setState((state) => ({
      settings: {
        ...state.settings,
        zenMode: { ...state.settings.zenMode, enabled: true }
      }
    }))

    render(
      <>
        <ActivityBar />
        <LuminaRecorder />
      </>
    )

    // Open Recorder first, then BackdropPopover on top
    fireEvent.click(screen.getByTestId('activity-bar-recorder-btn'))
    expect(screen.getByTestId('lumina-recorder')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('activity-bar-backdrop-btn'))
    expect(screen.getByTestId('app-backdrop-popover')).toBeInTheDocument()

    // Escape #1: closes topmost BackdropPopover only; Recorder & Zen Mode remain active
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByTestId('app-backdrop-popover')).not.toBeInTheDocument()
    expect(screen.getByTestId('lumina-recorder')).toBeInTheDocument()
    expect(useSettingsStore.getState().settings.zenMode.enabled).toBe(true)

    // Escape #2: closes Recorder only; Zen Mode STILL remains active
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByTestId('lumina-recorder')).not.toBeInTheDocument()
    expect(useSettingsStore.getState().settings.zenMode.enabled).toBe(true)

    // Escape #3: with no overlays left, exits Zen Mode cleanly
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(useSettingsStore.getState().settings.zenMode.enabled).toBe(false)
  })

  it('patches missing EBML Duration into a Chromium-style WebM Blob while preserving trailing Cluster bytes', async () => {
    const rawBytes = new Uint8Array([
      // EBML header (ID 0x1A45DFA3, size 4)
      0x1a, 0x45, 0xdf, 0xa3, 0x84, 0x42, 0x86, 0x81, 0x01,
      // Segment (ID 0x18538067, unknown size)
      0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
      // Info (ID 0x1549A966, size 7) -> TimecodeScale = 1_000_000
      0x15, 0x49, 0xa9, 0x66, 0x87, 0x2a, 0xd7, 0xb1, 0x83, 0x0f, 0x42, 0x40,
      // Trailing Cluster stub
      0x1f, 0x43, 0xb6, 0x75, 0x82, 0xaa, 0xbb
    ])

    const rawBlob = new Blob([rawBytes], { type: 'video/webm;codecs=vp9,opus' })
    const patched = await patchWebmBlobDuration(rawBlob, 600_000)
    const out = await new Promise<Uint8Array>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer))
      reader.onerror = () => reject(reader.error)
      reader.readAsArrayBuffer(patched)
    })

    // 11-byte Duration element inserted (ID 0x4489, VINT size 0x88, 8-byte float64 BE)
    expect(out.length).toBe(rawBytes.length + 11)
    // Verify Duration element ID 0x44 0x89 0x88 is present and decodes to 600_000 ms
    const durIdx = out.findIndex((b, i) => b === 0x44 && out[i + 1] === 0x89 && out[i + 2] === 0x88)
    expect(durIdx).toBeGreaterThan(0)
    const dv = new DataView(out.buffer, out.byteOffset + durIdx + 3, 8)
    expect(dv.getFloat64(0, false)).toBe(600_000)
    // Trailing Cluster bytes preserved
    expect(Array.from(out.slice(-7))).toEqual([0x1f, 0x43, 0xb6, 0x75, 0x82, 0xaa, 0xbb])
  })

  it('surfaces crash-recovered recording drafts and allows discarding them cleanly', async () => {
    useRecorderStore.setState({
      isOpen: true,
      recoverableDrafts: [
        {
          sessionId: 'crash-session-1',
          filePath: 'C:/draft-crash-session-1.webm',
          filename: 'lumina-recording-2026-12-02_17-00-00.webm',
          mimeType: 'video/webm;codecs=vp9,opus',
          durationMs: 615_000,
          sizeBytes: 48 * 1024 * 1024,
          startedAtMs: 1_700_000_000_000,
          updatedAtMs: 1_700_000_615_000,
          finalized: false
        }
      ]
    })

    render(<LuminaRecorder />)
    expect(screen.getByTestId('lumina-recorder-recovery')).toBeInTheDocument()
    expect(screen.getByText('Unsaved recording recovered')).toBeInTheDocument()
    expect(screen.getByText('10:15 · 48.0 MB')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /discard recovered draft/i }))
    await Promise.resolve()
    expect(useRecorderStore.getState().recoverableDrafts).toHaveLength(0)
  })

  it('computes accurate 9:16 layouts for Studio Frame and Focus Crop with clamping', () => {
    const studio = computeShortFrameLayout(1920, 1080, SHORTS_WIDTH, SHORTS_HEIGHT, {
      mode: 'studio-frame',
      zoom: 1,
      focusX: 0.5,
      focusY: 0.5
    })
    expect(studio.sx).toBe(0)
    expect(studio.sw).toBe(1920)
    expect(studio.sh).toBe(1080)
    expect(studio.dw).toBeLessThan(SHORTS_WIDTH)
    expect(studio.cornerRadius).toBeGreaterThan(0)
    // Aspect ratio preserved (16:9) at 1.0x
    expect(studio.dw / studio.dh).toBeCloseTo(16 / 9, 3)

    // Zooming in Studio mode expands card height smoothly with zero aspect distortion
    const studioZoomed = computeShortFrameLayout(1920, 1080, SHORTS_WIDTH, SHORTS_HEIGHT, {
      mode: 'studio-frame',
      zoom: 1.6,
      focusX: 0.7,
      focusY: 0.4
    })
    expect(studioZoomed.dh).toBeGreaterThan(studio.dh)
    expect(studioZoomed.sw / studioZoomed.sh).toBeCloseTo(studioZoomed.dw / studioZoomed.dh, 3)
    expect(studioZoomed.sx + studioZoomed.sw).toBeLessThanOrEqual(1920)

    const cropCenter = computeShortFrameLayout(1920, 1080, SHORTS_WIDTH, SHORTS_HEIGHT, {
      mode: 'focus-crop',
      zoom: 1.5,
      focusX: 0.5,
      focusY: 0.5
    })
    expect(cropCenter.dx).toBe(0)
    expect(cropCenter.dy).toBe(0)
    expect(cropCenter.dw).toBe(SHORTS_WIDTH)
    expect(cropCenter.dh).toBe(SHORTS_HEIGHT)
    expect(cropCenter.sw / cropCenter.sh).toBeCloseTo(9 / 16, 3)
    expect(cropCenter.sx).toBeGreaterThan(0)
    expect(cropCenter.sx + cropCenter.sw).toBeLessThanOrEqual(1920)

    // Extreme focusX=1 clamps cleanly to right edge without overflowing source width
    const cropRight = computeShortFrameLayout(1920, 1080, SHORTS_WIDTH, SHORTS_HEIGHT, {
      mode: 'focus-crop',
      zoom: 1.0,
      focusX: 1.0,
      focusY: 0.0
    })
    expect(cropRight.sx + cropRight.sw).toBeCloseTo(1920, 3)
    expect(cropRight.sy).toBe(0)
  })

  it('renders ShortsStudioModal with smart presets, safe-zone toggle, hook title, and 60s badge', () => {
    const onClose = () => {}
    render(
      <ShortsStudioModal
        source={{
          url: 'blob:test-video',
          filename: 'demo.webm',
          durationMs: 45_000
        }}
        onClose={onClose}
      />
    )

    expect(screen.getByTestId('lumina-shorts-studio')).toBeInTheDocument()
    expect(screen.getByTestId('shorts-duration-pill')).toHaveTextContent('00:45 · Ready')

    // Interactive zoom works directly in Studio mode
    expect(screen.getByText('1.0×')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    expect(screen.getByText('1.1×')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Reset zoom' }))
    expect(screen.getByText('1.0×')).toBeInTheDocument()

    // Switch from Studio preset to Center Focus Crop
    const centerBtn = screen.getByRole('button', { name: 'Center' })
    fireEvent.click(centerBtn)
    expect(centerBtn).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByLabelText('Seek preview')).toBeInTheDocument()

    // Toggle Safe Zones icon button on & off
    const safeZoneBtn = screen.getByRole('button', { name: /toggle tiktok and shorts safe zones/i })
    expect(safeZoneBtn).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(safeZoneBtn)
    expect(safeZoneBtn).toHaveAttribute('aria-pressed', 'true')

    // Lightweight "+ Add title" expands into optional title input
    fireEvent.click(screen.getByRole('button', { name: /add title/i }))
    const titleInput = screen.getByLabelText('Short title') as HTMLInputElement
    fireEvent.change(titleInput, { target: { value: 'Ship faster with Lumina' } })
    expect(titleInput.value).toBe('Ship faster with Lumina')
  })

  it('keeps Full Video Review modal and Short Studio modal on the exact same unified dimensions and supports maximize toggle', () => {
    const css = readFileSync(
      resolve(__dirname, '../../../../../src/renderer/src/features/recorder/css/recorder.css'),
      'utf8'
    )
    expect(css).toContain('--lumina-studio-modal-w:')
    expect(css).toContain('--lumina-studio-modal-h:')
    expect(css).toMatch(/\.lumina-review-modal\s*\{[\s\S]*?height:\s*var\(--lumina-studio-modal-h\)/)
    expect(css).toMatch(/\.lumina-shorts-modal\s*\{[\s\S]*?height:\s*var\(--lumina-studio-modal-h\)/)

    render(
      <LuminaRecordingReviewModal
        clip={{
          blob: new Blob(['demo'], { type: 'video/webm' }),
          url: 'blob:test-review-video',
          filename: 'review.webm',
          mimeType: 'video/webm',
          durationMs: 12_000,
          sizeBytes: 1024 * 64
        }}
        clipSaved={false}
        onSaved={() => {}}
        onOpenShorts={() => {}}
        onNewRecording={() => {}}
        onClose={() => {}}
      />
    )

    const modal = document.querySelector('.lumina-review-modal') as HTMLElement
    expect(modal).toBeTruthy()
    expect(modal.classList.contains('is-maximized')).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: /maximize review/i }))
    expect(modal.classList.contains('is-maximized')).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: /restore review size/i }))
    expect(modal.classList.contains('is-maximized')).toBe(false)
  })

  it('falls back gracefully in openWebcamStream from 1080p to 720p to default camera, while surfacing permission denial', async () => {
    const fakeStream = { getTracks: () => [] } as unknown as MediaStream
    const getUserMedia = vi
      .fn()
      .mockRejectedValueOnce(new DOMException('Overconstrained', 'OverconstrainedError'))
      .mockRejectedValueOnce(new DOMException('Overconstrained 720p', 'OverconstrainedError'))
      .mockResolvedValueOnce(fakeStream)

    const origMediaDevices = navigator.mediaDevices
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia }
    })

    try {
      const stream = await openWebcamStream()
      expect(stream).toBe(fakeStream)
      expect(getUserMedia).toHaveBeenCalledTimes(3)
      expect(getUserMedia).toHaveBeenLastCalledWith({ video: true, audio: false })

      getUserMedia.mockReset()
      getUserMedia.mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'))
      await expect(openWebcamStream()).rejects.toThrow('Denied')
      expect(getUserMedia).toHaveBeenCalledTimes(1)
    } finally {
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: origMediaDevices
      })
    }
  })
})
