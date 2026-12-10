import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createSettingPersistenceSlice } from '../../../../../src/renderer/src/core/store/SettingStorePersistence'
import { createInitialSettings } from '../../../../../src/renderer/src/core/store/SettingStoreDefaults'
import type { Settings } from '../../../../../src/renderer/src/core/store/SettingStoreTypes'

type Api = Record<string, unknown>
const originalApi = (window as unknown as { api?: Api }).api

let api: {
  getSetting: ReturnType<typeof vi.fn>
  saveSetting: ReturnType<typeof vi.fn>
  saveSettings: ReturnType<typeof vi.fn>
  onSettingsChanged: ReturnType<typeof vi.fn>
}

function harness(settingsOverrides: Partial<Settings> = {}) {
  const state: Record<string, unknown> = {
    settings: { ...createInitialSettings(), ...settingsOverrides },
    isLoading: true,
    settingsWatcherUnsubscribe: null
  }
  const set = ((patch: unknown) => {
    const value =
      typeof patch === 'function' ? (patch as (s: typeof state) => Record<string, unknown>)(state) : (patch as Record<string, unknown>)
    Object.assign(state, value)
  }) as never
  // resetToDefaults() delegates to get().updateSettings — wire it to the fake state
  state.updateSettings = async (patch: Record<string, unknown>) => {
    state.settings = { ...(state.settings as Record<string, unknown>), ...patch }
  }
  const get = (() => state) as never
  const slice = createSettingPersistenceSlice(set, get)
  const settings = () => state.settings as Settings
  return { state, slice, settings }
}

beforeEach(() => {
  localStorage.clear()
  api = {
    getSetting: vi.fn(async () => null),
    saveSetting: vi.fn(async () => true),
    saveSettings: vi.fn(async () => true),
    onSettingsChanged: vi.fn(() => () => {})
  }
  ;(window as unknown as { api?: Api }).api = { ...(originalApi as Api), ...api }
})

afterEach(() => {
  ;(window as unknown as { api?: Api }).api = originalApi
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('createSettingPersistenceSlice.init', () => {
  it('merges IPC settings over defaults and clears loading', async () => {
    api.getSetting.mockResolvedValue({
      theme: 'dark',
      fontSize: 20,
      sidebar: { width: 300 }
    })
    const { slice, settings, state } = harness()
    await slice.init()
    expect(settings().theme).toBe('dark')
    expect(settings().fontSize).toBe(20)
    expect(settings().sidebar.width).toBe(300)
    expect(settings().sidebar.isLeftOpen).toBe(true)
    expect(state.isLoading).toBe(false)
    expect(localStorage.getItem('lumina_left_sidebar_width')).toBe('300')
  })

  it('falls back to localStorage theme when IPC theme is "default"', async () => {
    localStorage.setItem('theme-id', 'catppuccin')
    api.getSetting.mockResolvedValue({ theme: 'default' })
    const { slice, settings } = harness()
    await slice.init()
    expect(settings().theme).toBe('catppuccin')
  })

  it('migrates the legacy canvasDrawer shortcut binding', async () => {
    api.getSetting.mockResolvedValue({
      shortcuts: { canvasDrawer: 'Ctrl + Shift + /', canvas: 'Ctrl + Shift + /' }
    })
    const { slice, settings } = harness()
    await slice.init()
    expect(settings().shortcuts?.canvasDrawer).toBe('Ctrl + Shift + ;')
    expect(settings().shortcuts?.canvas).toBe('Ctrl + Shift + ;')
  })

  it('subscribes to external settings changes exactly once', async () => {
    api.getSetting.mockResolvedValue({ fontSize: 13 })
    const unsub = vi.fn()
    let externalCb: ((s: Record<string, unknown>) => void) | null = null
    api.onSettingsChanged.mockImplementation((cb: (s: Record<string, unknown>) => void) => {
      externalCb = cb
      return unsub
    })
    const { slice, settings, state } = harness()
    await slice.init()
    expect(api.onSettingsChanged).toHaveBeenCalledTimes(1)
    expect(state.settingsWatcherUnsubscribe).toBe(unsub)

    externalCb!({ fontSize: 22 })
    expect(settings().fontSize).toBe(22)

    await slice.init()
    expect(api.onSettingsChanged).toHaveBeenCalledTimes(1)
  })

  it('retries the load after 1s when the first IPC call fails', async () => {
    vi.useFakeTimers()
    api.getSetting
      .mockRejectedValueOnce(new Error('ipc down'))
      .mockResolvedValue({ theme: 'dark', fontSize: 21 })
    const { slice, settings } = harness()
    const initPromise = slice.init()
    await vi.advanceTimersByTimeAsync(0)
    await initPromise
    expect(settings().theme).not.toBe('dark')

    await vi.advanceTimersByTimeAsync(1_000)
    expect(settings().theme).toBe('dark')
    expect(settings().fontSize).toBe(21)
  })
})

describe('createSettingPersistenceSlice.updateSetting', () => {
  it('persists a plain setting via saveSetting and applies DOM side effects', async () => {
    const { slice, settings } = harness()
    await slice.updateSetting('theme', 'dark')
    expect(settings().theme).toBe('dark')
    expect(api.saveSetting).toHaveBeenCalledWith('theme', 'dark')
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
  })

  it('unifies cursorStyle into the nested cursor object and batch-saves', async () => {
    const { slice, settings } = harness()
    await slice.updateSetting('cursorStyle', 'line')
    expect(settings().cursorStyle).toBe('sharp')
    expect(settings().cursor!.caretStyle).toBe('sharp')
    expect(api.saveSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        cursorStyle: 'sharp',
        cursor: expect.objectContaining({ caretStyle: 'sharp' })
      })
    )
    expect(api.saveSetting).not.toHaveBeenCalledWith('cursorStyle', expect.anything())
    const themeColors = JSON.parse(localStorage.getItem('theme-colors') || '{}')
    expect(themeColors.caretStyle).toBe('sharp')
  })

  it('unifies caretWidth (including px strings) into the nested cursor', async () => {
    const { slice, settings } = harness()
    await slice.updateSetting('caretWidth', '4px')
    expect(settings().caretWidth).toBe(4)
    expect(settings().cursor!.caretWidth).toBe(4)
    expect(api.saveSettings).toHaveBeenCalledWith(
      expect.objectContaining({ caretWidth: 4 })
    )
  })

  it('merges a cursor object patch and re-normalizes style/width', async () => {
    const { slice, settings } = harness()
    await slice.updateSetting('cursor', { caretColor: '#ff0000', caretStyle: 'bar' })
    expect(settings().cursor!.caretColor).toBe('#ff0000')
    expect(settings().cursor!.caretStyle).toBe('smooth')
    expect(settings().cursorStyle).toBe('smooth')
    expect(settings().cursor!.editorFontFamily).toBe('JetBrains Mono')
  })

  it('mirrors deepSeekKey and sidebar width to localStorage', async () => {
    const { slice } = harness()
    await slice.updateSetting('deepSeekKey', 'sk-test')
    expect(localStorage.getItem('lumina_deepseek_key')).toBe('sk-test')
    await slice.updateSetting('deepSeekKey', '')
    expect(localStorage.getItem('lumina_deepseek_key')).toBeNull()

    await slice.updateSetting('sidebar', { width: 321, isLeftOpen: true })
    expect(localStorage.getItem('lumina_left_sidebar_width')).toBe('321')
  })

  it('notifies listeners for user-facing keys but stays silent for layout keys', async () => {
    const { slice } = harness()
    const handler = vi.fn()
    window.addEventListener('lumina-setting-saved', handler)
    await slice.updateSetting('sidebar', { width: 200, isLeftOpen: true })
    expect(handler).not.toHaveBeenCalled()
    await slice.updateSetting('fontSize', 18)
    expect(handler).toHaveBeenCalledTimes(1)
    const event = handler.mock.calls[0][0] as CustomEvent
    expect(event.detail).toEqual({ keys: ['fontSize'] })
    window.removeEventListener('lumina-setting-saved', handler)
  })
})

describe('createSettingPersistenceSlice.updateSettings', () => {
  it('batch-persists, mirrors modernUi, and normalizes cursor patches', async () => {
    const { slice, settings } = harness()
    await slice.updateSettings({ fontSize: 18, modernUi: false, cursorStyle: 'bar' })
    expect(settings().fontSize).toBe(18)
    expect(settings().cursorStyle).toBe('smooth')
    expect(settings().cursor!.caretStyle).toBe('smooth')
    expect(api.saveSettings).toHaveBeenCalledWith(
      expect.objectContaining({ fontSize: 18, modernUi: false })
    )
    expect(localStorage.getItem('lumina_modern_ui')).toBe('false')
    expect(document.documentElement.getAttribute('data-modern-ui')).toBe('false')
  })
})

describe('createSettingPersistenceSlice.togglePinnedFolder', () => {
  it('adds and removes pinned folders, persisting each change', async () => {
    const { slice, settings } = harness({ pinnedFolders: [] })
    await slice.togglePinnedFolder('Docs')
    expect(settings().pinnedFolders).toEqual(['Docs'])
    expect(api.saveSetting).toHaveBeenCalledWith('pinnedFolders', ['Docs'])
    await slice.togglePinnedFolder('Docs')
    expect(settings().pinnedFolders).toEqual([])
    expect(api.saveSetting).toHaveBeenCalledWith('pinnedFolders', [])
  })
})

describe('createSettingPersistenceSlice.resetToDefaults', () => {
  it('resets preferences but preserves AI credentials and provider choices', async () => {
    const { slice, settings } = harness({
      theme: 'dark',
      fontSize: 22,
      deepSeekKey: 'sk-keep-me',
      deepSeekModel: 'deepseek-chat',
      openaiKey: 'sk-openai',
      activeProvider: 'openai',
      activeModel: 'gpt-x',
      workspacePath: '/vault' as never
    })
    const onReset = vi.fn()
    window.addEventListener('lumina-settings-reset', onReset)
    await slice.resetToDefaults()

    expect(settings().theme).toBe('light')
    expect(settings().fontSize).toBe(12)
    expect(settings().cursor).toMatchObject({ caretWidth: 2, caretStyle: 'smooth' })
    expect(settings().deepSeekKey).toBe('sk-keep-me')
    expect(settings().deepSeekModel).toBe('deepseek-chat')
    expect(settings().openaiKey).toBe('sk-openai')
    expect(settings().activeProvider).toBe('openai')
    expect(settings().activeModel).toBe('gpt-x')
    expect(localStorage.getItem('theme-id')).toBe('light')
    expect(onReset).toHaveBeenCalledTimes(1)
    window.removeEventListener('lumina-settings-reset', onReset)
  })
})
