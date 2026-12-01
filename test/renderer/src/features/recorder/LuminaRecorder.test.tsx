import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import {
  DEFAULT_RECORDER_OPTIONS,
  LuminaRecorder,
  buildRecordingFilename,
  formatBytes,
  formatDuration,
  useRecorderStore
} from '../../../../../src/renderer/src/features/recorder'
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
    expect(screen.getByText('Lumina Recorder')).toBeInTheDocument()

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
})
