import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import {
  APP_BACKDROP_PRESETS,
  AppBackdrop,
  DEFAULT_APP_BACKDROP_SETTINGS,
  TOGGLE_APP_BACKDROP_EVENT,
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

  it('uses settings.appBackdrop as the single source of truth and toggles cleanly on/off', () => {
    render(
      <AppBackdrop>
        <div data-testid="inner-shell">Lumina Shell</div>
      </AppBackdrop>
    )

    const stage = screen.getByTestId('app-backdrop-stage')
    expect(stage).not.toHaveClass('is-active')
    expect(screen.getByTestId('inner-shell')).toBeInTheDocument()
    expect(document.documentElement.getAttribute('data-app-backdrop')).toBeNull()

    act(() => {
      window.dispatchEvent(new Event(TOGGLE_APP_BACKDROP_EVENT))
    })
    expect(stage).toHaveClass('is-active')
    expect(document.documentElement.getAttribute('data-app-backdrop')).toBe('true')
    expect(stage.querySelectorAll('.lumina-backdrop-bg-img').length).toBe(1)

    act(() => {
      window.dispatchEvent(new Event(TOGGLE_APP_BACKDROP_EVENT))
    })
    expect(stage).not.toHaveClass('is-active')
    expect(stage.querySelectorAll('.lumina-backdrop-bg-img').length).toBe(0)
  })

  it('allows disabling and re-enabling backdrop freely with live slider CSS variables', () => {
    useSettingsStore.setState((state) => ({
      settings: {
        ...state.settings,
        appBackdrop: { ...DEFAULT_APP_BACKDROP_SETTINGS, enabled: true, padding: 20, blur: 6 }
      }
    }))

    render(
      <AppBackdrop>
        <div>Shell</div>
      </AppBackdrop>
    )

    const stage = screen.getByTestId('app-backdrop-stage')
    expect(stage).toHaveClass('is-active')
    expect(stage.style.getPropertyValue('--lumina-backdrop-padding')).toBe('20px')
    expect(stage.style.getPropertyValue('--lumina-backdrop-blur')).toBe('6px')

    // Turn off backdrop
    act(() => {
      useSettingsStore.getState().updateSetting('appBackdrop', {
        ...DEFAULT_APP_BACKDROP_SETTINGS,
        enabled: false
      })
    })
    expect(stage).not.toHaveClass('is-active')

    // Bring backdrop back immediately — no stuck override
    act(() => {
      useSettingsStore.getState().updateSetting('appBackdrop', {
        ...DEFAULT_APP_BACKDROP_SETTINGS,
        enabled: true,
        padding: 28,
        blur: 0
      })
    })
    expect(stage).toHaveClass('is-active')
    expect(stage.style.getPropertyValue('--lumina-backdrop-padding')).toBe('28px')
    expect(stage.style.getPropertyValue('--lumina-backdrop-scale')).toBe('1')
  })
})
