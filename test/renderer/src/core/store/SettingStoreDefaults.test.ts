import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  SILENT_SETTING_KEYS,
  notifySettingSaved,
  normalizeCaretWidthNumber,
  normalizeCaretStyle,
  mergeSettingsWithDefaults,
  syncSidebarWidthsToStorage,
  createInitialSettings
} from '../../../../../src/renderer/src/core/store/SettingStoreDefaults'

beforeEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('SILENT_SETTING_KEYS', () => {
  it('contains the silent layout/geometry keys', () => {
    for (const key of ['sidebar', 'rightSidebar', 'expandedFolders', 'noteOrder', 'folderOrder']) {
      expect(SILENT_SETTING_KEYS.has(key)).toBe(true)
    }
    expect(SILENT_SETTING_KEYS.has('theme')).toBe(false)
    expect(SILENT_SETTING_KEYS.has('fontSize')).toBe(false)
  })
})

describe('notifySettingSaved', () => {
  it('dispatches lumina-setting-saved with only user-facing keys', () => {
    const handler = vi.fn()
    window.addEventListener('lumina-setting-saved', handler)
    notifySettingSaved(['theme', 'sidebar', 'fontSize'])
    expect(handler).toHaveBeenCalledTimes(1)
    const event = handler.mock.calls[0][0] as CustomEvent
    expect(event.detail).toEqual({ keys: ['theme', 'fontSize'] })
    window.removeEventListener('lumina-setting-saved', handler)
  })

  it('stays silent when every key is silent (or none are given)', () => {
    const handler = vi.fn()
    window.addEventListener('lumina-setting-saved', handler)
    notifySettingSaved(['sidebar', 'expandedFolders'])
    notifySettingSaved([])
    expect(handler).not.toHaveBeenCalled()
    window.removeEventListener('lumina-setting-saved', handler)
  })
})

describe('normalizeCaretWidthNumber', () => {
  it('falls back for missing or invalid values', () => {
    expect(normalizeCaretWidthNumber(undefined)).toBe(2)
    expect(normalizeCaretWidthNumber(null)).toBe(2)
    expect(normalizeCaretWidthNumber('')).toBe(2)
    expect(normalizeCaretWidthNumber('abc')).toBe(2)
    expect(normalizeCaretWidthNumber(0)).toBe(2)
    expect(normalizeCaretWidthNumber(-3)).toBe(2)
    expect(normalizeCaretWidthNumber(undefined, 5)).toBe(5)
  })

  it('parses px strings and rounds', () => {
    expect(normalizeCaretWidthNumber('3px')).toBe(3)
    expect(normalizeCaretWidthNumber(' 4 ')).toBe(4)
    expect(normalizeCaretWidthNumber(4.6)).toBe(5)
  })

  it('clamps into [1, 10]', () => {
    expect(normalizeCaretWidthNumber(99)).toBe(10)
    expect(normalizeCaretWidthNumber(1)).toBe(1)
  })
})

describe('normalizeCaretStyle', () => {
  it('maps legacy aliases bar->smooth and line->sharp', () => {
    expect(normalizeCaretStyle('bar')).toBe('smooth')
    expect(normalizeCaretStyle('line')).toBe('sharp')
  })

  it('falls back for non-strings and blanks, passes through trimmed values', () => {
    expect(normalizeCaretStyle(undefined)).toBe('smooth')
    expect(normalizeCaretStyle('   ')).toBe('smooth')
    expect(normalizeCaretStyle(42 as never)).toBe('smooth')
    expect(normalizeCaretStyle('  block  ')).toBe('block')
    expect(normalizeCaretStyle('', 'sharp')).toBe('sharp')
  })
})

describe('mergeSettingsWithDefaults', () => {
  it('deep-merges nested sidebar/cursor/zenMode objects', () => {
    const base = createInitialSettings()
    const merged = mergeSettingsWithDefaults(base, {
      sidebar: { width: 300 },
      zenMode: { enabled: true },
      cursor: { caretColor: '#ff0000' }
    } as never)
    expect(merged.sidebar!.width).toBe(300)
    expect(merged.sidebar!.isLeftOpen).toBe(base.sidebar!.isLeftOpen)
    expect(merged.zenMode!.enabled).toBe(true)
    expect(merged.zenMode!.hideTabs).toBe(base.zenMode!.hideTabs)
    expect(merged.cursor!.caretColor).toBe('#ff0000')
    expect(merged.cursor!.editorFontFamily).toBe(base.cursor!.editorFontFamily)
  })

  it('normalizes legacy top-level caret style/width into the merged cursor', () => {
    const base = createInitialSettings()
    const merged = mergeSettingsWithDefaults(base, {
      cursorStyle: 'line',
      caretWidth: '4px' as never
    })
    // the nested cursor values from the base win over legacy top-level keys
    expect(merged.cursorStyle).toBe('smooth')
    expect(merged.caretWidth).toBe(2)
    expect(merged.cursor!.caretStyle).toBe('smooth')

    // with no nested caret values, the legacy top-level keys are normalized in
    const legacyBase = {
      ...base,
      cursor: { ...base.cursor, caretStyle: undefined as never, caretWidth: undefined as never },
      cursorStyle: undefined as never,
      caretWidth: undefined as never
    }
    const legacy = mergeSettingsWithDefaults(legacyBase, {
      cursorStyle: 'line',
      caretWidth: '4px' as never
    })
    expect(legacy.cursorStyle).toBe('sharp')
    expect(legacy.caretWidth).toBe(4)
    expect(legacy.cursor!.caretStyle).toBe('sharp')
    expect(legacy.cursor!.caretWidth).toBe(4)
  })

  it('ignores non-object nested values instead of crashing', () => {
    const base = createInitialSettings()
    const merged = mergeSettingsWithDefaults(base, {
      sidebar: 'broken' as never,
      cursor: 42 as never
    })
    expect(merged.sidebar).toEqual(base.sidebar)
    expect(merged.cursor!.editorFontFamily).toBe(base.cursor!.editorFontFamily)
  })

  it('does not mutate the base settings', () => {
    const base = createInitialSettings()
    const before = JSON.parse(JSON.stringify(base.sidebar))
    mergeSettingsWithDefaults(base, { sidebar: { width: 999 } } as never)
    expect(base.sidebar).toEqual(before)
  })
})

describe('syncSidebarWidthsToStorage', () => {
  it('mirrors numeric widths to localStorage', () => {
    syncSidebarWidthsToStorage({ sidebar: { width: 321, isLeftOpen: true } })
    expect(localStorage.getItem('lumina_left_sidebar_width')).toBe('321')
    syncSidebarWidthsToStorage({
      rightSidebar: { width: 222, isRightOpen: false }
    })
    expect(localStorage.getItem('lumina_right_sidebar_width')).toBe('222')
  })

  it('ignores missing or non-numeric widths', () => {
    syncSidebarWidthsToStorage({})
    syncSidebarWidthsToStorage({ sidebar: { isLeftOpen: true } as never })
    expect(localStorage.getItem('lumina_left_sidebar_width')).toBeNull()
  })
})

describe('createInitialSettings', () => {
  it('hydrates the theme from localStorage theme-id, defaulting to light', () => {
    expect(createInitialSettings().theme).toBe('light')
    localStorage.setItem('theme-id', 'catppuccin')
    expect(createInitialSettings().theme).toBe('catppuccin')
  })

  it('hydrates clamped sidebar widths from localStorage', () => {
    localStorage.setItem('lumina_left_sidebar_width', '300')
    localStorage.setItem('lumina_right_sidebar_width', '9999')
    const settings = createInitialSettings()
    expect(settings.sidebar.width).toBe(300)
    // out-of-range right width falls back to 220
    expect(settings.rightSidebar.width).toBe(220)

    localStorage.setItem('lumina_left_sidebar_width', 'not-a-number')
    expect(createInitialSettings().sidebar.width).toBe(220)
  })

  it('provides sane editor/AI/calendar defaults', () => {
    const settings = createInitialSettings()
    expect(settings.fontSize).toBe(12)
    expect(settings.fontFamily).toBe('Inter')
    expect(settings.activeProvider).toBe('deepseek')
    expect(settings.deepSeekKey).toBeNull()
    expect(settings.calendarCountdown).toBeNull()
    expect(settings.calendarAlarms).toEqual([])
    expect(settings.zenMode.enabled).toBe(false)
    expect(settings.rightSidebar.isRightOpen).toBe(false)
    expect(settings.cursor).toMatchObject({ caretWidth: 2, caretStyle: 'smooth' })
  })
})
