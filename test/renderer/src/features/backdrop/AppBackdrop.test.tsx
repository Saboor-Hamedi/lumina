import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import {
  APP_BACKDROP_PRESETS,
  APP_BACKDROP_STUDIO_EVENT,
  AppBackdrop,
  DEFAULT_APP_BACKDROP_SETTINGS,
  normalizeBackdropSettings,
  resolveBackdropImageSrc
} from '../../../../../src/renderer/src/features/backdrop'
import { useSettingsStore } from '../../../../../src/renderer/src/core/store/SettingStore'

describe('AppBackdrop feature', () => {
  beforeEach(() => {
    useSettingsStore.setState((state) => ({
      settings: {
        ...state.settings,
        appBackdrop: { ...DEFAULT_APP_BACKDROP_SETTINGS }
      }
    }))
    document.documentElement.removeAttribute('data-app-backdrop')
  })

  it('normalizes and clamps backdrop settings safely', () => {
    const normalized = normalizeBackdropSettings({
      enabled: true,
      presetId: 'unknown-preset',
      padding: 999,
      borderRadius: -5,
      blur: 100,
      dim: 90
    })

    expect(normalized.enabled).toBe(true)
    expect(normalized.presetId).toBe(DEFAULT_APP_BACKDROP_SETTINGS.presetId)
    expect(normalized.padding).toBe(36)
    expect(normalized.borderRadius).toBe(0)
    expect(normalized.blur).toBe(24)
    expect(normalized.dim).toBe(65)
  })

  it('prefers customImage over preset wallpaper when set', () => {
    const customUrl = 'data:image/jpeg;base64,abc123'
    expect(
      resolveBackdropImageSrc({
        ...DEFAULT_APP_BACKDROP_SETTINGS,
        customImage: customUrl
      })
    ).toBe(customUrl)

    expect(resolveBackdropImageSrc(DEFAULT_APP_BACKDROP_SETTINGS)).toBe(
      APP_BACKDROP_PRESETS[0].value
    )
  })

  it('renders inactive by default and activates via settings or studio override event', () => {
    render(
      <AppBackdrop>
        <div data-testid="inner-shell">Lumina Shell</div>
      </AppBackdrop>
    )

    const stage = screen.getByTestId('app-backdrop-stage')
    expect(stage).not.toHaveClass('is-active')
    expect(screen.getByTestId('inner-shell')).toBeInTheDocument()
    expect(document.documentElement.getAttribute('data-app-backdrop')).toBeNull()

    // Studio recorder temporary override activates the backdrop stage
    act(() => {
      window.dispatchEvent(new CustomEvent(APP_BACKDROP_STUDIO_EVENT, { detail: { active: true } }))
    })
    expect(stage).toHaveClass('is-active')
    expect(document.documentElement.getAttribute('data-app-backdrop')).toBe('true')
    expect(stage.querySelector('.lumina-backdrop-bg-img')).toBeInTheDocument()

    act(() => {
      window.dispatchEvent(new CustomEvent(APP_BACKDROP_STUDIO_EVENT, { detail: { active: false } }))
    })
    expect(stage).not.toHaveClass('is-active')
  })

  it('never renders a duplicate backdrop layer and supports force-off override without mutating app setting', () => {
    useSettingsStore.setState((state) => ({
      settings: {
        ...state.settings,
        appBackdrop: { ...DEFAULT_APP_BACKDROP_SETTINGS, enabled: true }
      }
    }))

    render(
      <AppBackdrop>
        <div>Shell</div>
      </AppBackdrop>
    )

    const stage = screen.getByTestId('app-backdrop-stage')
    expect(stage).toHaveClass('is-active')
    expect(stage.querySelectorAll('.lumina-backdrop-bg-img').length).toBe(1)

    // Even if studio override also requests force-on, still strictly one backdrop layer
    act(() => {
      window.dispatchEvent(
        new CustomEvent(APP_BACKDROP_STUDIO_EVENT, { detail: { mode: 'force-on' } })
      )
    })
    expect(stage.querySelectorAll('.lumina-backdrop-bg-img').length).toBe(1)

    // Recorder can temporarily hide backdrop via force-off without turning off saved App Backdrop
    act(() => {
      window.dispatchEvent(
        new CustomEvent(APP_BACKDROP_STUDIO_EVENT, { detail: { mode: 'force-off' } })
      )
    })
    expect(stage).not.toHaveClass('is-active')
    expect(useSettingsStore.getState().settings.appBackdrop?.enabled).toBe(true)

    // Clearing override restores App Backdrop
    act(() => {
      window.dispatchEvent(
        new CustomEvent(APP_BACKDROP_STUDIO_EVENT, { detail: { mode: null } })
      )
    })
    expect(stage).toHaveClass('is-active')
  })
})
