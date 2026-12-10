import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createSettingLayoutSlice } from '../../../../../src/renderer/src/core/store/SettingStoreLayout'
import { createInitialSettings } from '../../../../../src/renderer/src/core/store/SettingStoreDefaults'
import type { Settings } from '../../../../../src/renderer/src/core/store/SettingStoreTypes'

function harness(settingsOverrides: Partial<Settings> = {}) {
  const state = {
    settings: { ...createInitialSettings(), ...settingsOverrides }
  }
  const updateSetting = vi.fn(async (key: string, value: unknown) => {
    ;(state.settings as Record<string, unknown>)[key] = value
  })
  const updateSettings = vi.fn(async (patch: Partial<Settings>) => {
    Object.assign(state.settings, patch)
  })
  const enterZenMode = vi.fn(async () => {})
  const exitZenMode = vi.fn(async () => {})
  const get = () =>
    ({
      settings: state.settings,
      updateSetting,
      updateSettings,
      enterZenMode,
      exitZenMode
    }) as never
  const slice = createSettingLayoutSlice(get)
  return { state, slice, updateSetting, updateSettings, enterZenMode, exitZenMode }
}

beforeEach(() => {
  document.documentElement.removeAttribute('data-zen-mode')
})

afterEach(() => {
  document.documentElement.removeAttribute('data-zen-mode')
})

describe('createSettingLayoutSlice chrome toggles', () => {
  it('toggleTitleBar flips visibility outside Zen mode', async () => {
    const { slice, state, updateSetting } = harness({ titleBarVisible: true })
    await slice.toggleTitleBar()
    expect(updateSetting).toHaveBeenCalledWith('titleBarVisible', false)
    expect(state.settings.titleBarVisible).toBe(false)
    await slice.toggleTitleBar()
    expect(state.settings.titleBarVisible).toBe(true)
  })

  it('toggleTitleBar flips the Zen override while Zen mode is active', async () => {
    const { slice, updateSettings } = harness({
      titleBarVisible: false,
      zenMode: {
        enabled: true,
        hideTitleBar: true,
        hideStatusBar: true,
        hideActivityBar: true,
        hideRightActivityBar: true,
        hidePrimarySidebar: true,
        hideSecondarySidebar: true,
        hideTabs: true
      }
    })
    await slice.toggleTitleBar()
    expect(updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        titleBarVisible: true,
        zenMode: expect.objectContaining({ hideTitleBar: false })
      })
    )
  })

  it('toggleStatusBar and toggleActivityBar flip their flags', async () => {
    const { slice, state } = harness({})
    state.settings.statusBarVisible = true
    await slice.toggleStatusBar()
    expect(state.settings.statusBarVisible).toBe(false)
    await slice.toggleActivityBar()
    expect(state.settings.activityBarVisible).toBe(false)
    await slice.toggleRightActivityBar()
    expect(state.settings.rightActivityBarVisible).toBe(false)
    await slice.toggleTabs()
    expect(state.settings.tabsVisible).toBe(false)
  })

  it('toggleBreadcrumbs and toggleEditorMetadata flip their flags', async () => {
    const { slice, state } = harness({})
    await slice.toggleBreadcrumbs()
    expect(state.settings.breadcrumbsVisible).toBe(false)
    await slice.toggleEditorMetadata()
    expect(state.settings.inlineMetadata).toBe(false)
  })

  it('sidebar toggles flip open state while preserving width', async () => {
    const { slice, state } = harness({
      sidebar: { width: 321, isLeftOpen: true },
      rightSidebar: { width: 222, isRightOpen: false }
    })
    await slice.togglePrimarySidebar()
    expect(state.settings.sidebar).toEqual({ width: 321, isLeftOpen: false })
    await slice.toggleSecondarySidebar()
    expect(state.settings.rightSidebar).toEqual({ width: 222, isRightOpen: true })
  })
})

describe('createSettingLayoutSlice Zen mode', () => {
  it('enterZenMode snapshots visibility, hides chrome and sets the DOM attribute', async () => {
    const { slice, state } = harness({
      titleBarVisible: true,
      breadcrumbsVisible: true,
      sidebar: { width: 260, isLeftOpen: true },
      rightSidebar: { width: 300, isRightOpen: true }
    })
    await slice.enterZenMode()
    expect(document.documentElement.getAttribute('data-zen-mode')).toBe('true')
    expect(state.settings.zenMode.enabled).toBe(true)
    expect(state.settings.titleBarVisible).toBe(false)
    expect(state.settings.breadcrumbsVisible).toBe(false)
    expect(state.settings.sidebar.isLeftOpen).toBe(false)
    expect(state.settings.rightSidebar.isRightOpen).toBe(false)
    expect(state.settings.zenPreState).toMatchObject({
      titleBarVisible: true,
      breadcrumbsVisible: true,
      isLeftOpen: true,
      isRightOpen: true
    })
  })

  it('exitZenMode restores the snapshot and clears the DOM attribute', async () => {
    const { slice, state } = harness({
      titleBarVisible: false,
      zenMode: {
        enabled: true,
        hideTitleBar: true,
        hideStatusBar: true,
        hideActivityBar: true,
        hideRightActivityBar: true,
        hidePrimarySidebar: true,
        hideSecondarySidebar: true,
        hideTabs: true
      },
      zenPreState: {
        titleBarVisible: true,
        statusBarVisible: false,
        activityBarVisible: true,
        rightActivityBarVisible: true,
        tabsVisible: false,
        breadcrumbsVisible: true,
        isLeftOpen: true,
        isRightOpen: false
      },
      sidebar: { width: 260, isLeftOpen: false },
      rightSidebar: { width: 300, isRightOpen: false }
    })
    document.documentElement.setAttribute('data-zen-mode', 'true')
    await slice.exitZenMode()
    expect(document.documentElement.getAttribute('data-zen-mode')).toBeNull()
    expect(state.settings.zenMode.enabled).toBe(false)
    expect(state.settings.zenPreState).toBeNull()
    expect(state.settings.titleBarVisible).toBe(true)
    expect(state.settings.statusBarVisible).toBe(false)
    expect(state.settings.tabsVisible).toBe(false)
    expect(state.settings.sidebar.isLeftOpen).toBe(true)
    expect(state.settings.rightSidebar.isRightOpen).toBe(false)
  })

  it('exitZenMode without a snapshot restores the default visibility', async () => {
    const { slice, state } = harness({ zenPreState: null })
    state.settings.titleBarVisible = false
    await slice.exitZenMode()
    expect(state.settings.titleBarVisible).toBe(true)
    expect(state.settings.sidebar.isLeftOpen).toBe(true)
    expect(state.settings.rightSidebar.isRightOpen).toBe(false)
  })

  it('toggleZenMode delegates to enter/exit based on current state', async () => {
    const off = harness({})
    await off.slice.toggleZenMode()
    expect(off.enterZenMode).toHaveBeenCalledTimes(1)
    expect(off.exitZenMode).not.toHaveBeenCalled()

    const on = harness({ zenMode: { ...createInitialSettings().zenMode, enabled: true } })
    await on.slice.toggleZenMode()
    expect(on.exitZenMode).toHaveBeenCalledTimes(1)
    expect(on.enterZenMode).not.toHaveBeenCalled()
  })
})
