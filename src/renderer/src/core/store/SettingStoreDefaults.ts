/**
 * SettingStoreDefaults.ts
 *
 * Default settings hydration (synchronous `localStorage` first-paint helpers),
 * DOM side-effect helpers, and toast notification filtering for `SettingStore`.
 *
 * Project standard: please keep files under 700 lines (and never go beyond 800 lines).
 * Keep defaults and lightweight DOM helpers here so persistence/layout slices stay focused.
 */

import { DEFAULT_APP_BACKDROP_SETTINGS } from '../../features/backdrop/utils/backdropConfig'
import { DEFAULT_LINK_CARD_SETTINGS } from '../../features/links/linkCardConfig'
import { DEFAULT_TELEGRAM_BOT_SETTINGS } from '../../features/bot/botTypes'
import type { Settings } from './SettingStoreTypes'

/** Setting keys that update silently (layout geometry, modal size, tree state) without showing a toast. */
export const SILENT_SETTING_KEYS = new Set([
  'settingsModalMaximized',
  'previewModalMaximized',
  'themeModalMaximized',
  'graphModalMaximized',
  'docsModalMaximized',
  'guideModalMaximized',
  'templateModalMaximized',
  'aiModalMaximized',
  'sidebar',
  'rightSidebar',
  'luminaDockOpen',
  'luminaDockWidth',
  'luminaDockSide',
  'expandedFolders',
  'sidebarCollapsedSections',
  'explorerSectionWeights',
  'drawGridMode',
  'graphLayoutMode',
  'graphColorMode',
  'graphShowClusters',
  'graphEnablePulses',
  'aiAvailableModelsByProvider',
  'activeModelProvider',
  'noteOrder',
  'folderOrder'
])

/** Dispatches a `lumina-setting-saved` event when at least one user-facing setting key changed. */
export function notifySettingSaved(keys: string[]): void {
  if (typeof window === 'undefined') return
  const userFacingKeys = keys.filter((k) => !SILENT_SETTING_KEYS.has(k))
  if (userFacingKeys.length === 0) return
  window.dispatchEvent(
    new CustomEvent('lumina-setting-saved', {
      detail: { keys: userFacingKeys }
    })
  )
}

/** Reads a clamped sidebar width from `localStorage` so first paint avoids layout jump. */
function readCachedSidebarWidth(storageKey: string, min: number, max: number, fallback: number): number {
  try {
    const w = Number(typeof localStorage !== 'undefined' ? localStorage.getItem(storageKey) : 0)
    return w >= min && w <= max ? w : fallback
  } catch {
    return fallback
  }
}

/** Normalizes a caret width value (number or `'3px'` string) to a clamped integer in `[1, 10]`. */
export function normalizeCaretWidthNumber(raw: unknown, fallback = 2): number {
  if (raw === undefined || raw === null || raw === '') return fallback
  const parsed =
    typeof raw === 'number' ? raw : parseInt(String(raw).replace('px', '').trim(), 10)
  if (isNaN(parsed) || parsed < 1) return fallback
  return Math.max(1, Math.min(10, Math.round(parsed)))
}

/** Normalizes legacy caret style aliases (`bar` -> `smooth`, `line` -> `sharp`). */
export function normalizeCaretStyle(raw: unknown, fallback = 'smooth'): string {
  if (typeof raw !== 'string' || !raw.trim()) return fallback
  const trimmed = raw.trim()
  if (trimmed === 'bar') return 'smooth'
  if (trimmed === 'line') return 'sharp'
  return trimmed
}

/** Deep-merges persisted settings onto defaults so partial nested objects never lose required keys. */
export function mergeSettingsWithDefaults(base: Settings, incoming: Partial<Settings>): Settings {
  const mergedCursor = {
    ...(base.cursor || {}),
    ...(incoming.cursor && typeof incoming.cursor === 'object' ? incoming.cursor : {})
  }
  const resolvedCaretStyle = normalizeCaretStyle(
    mergedCursor.caretStyle ?? incoming.cursorStyle ?? base.cursorStyle
  )
  const resolvedCaretWidth = normalizeCaretWidthNumber(
    mergedCursor.caretWidth ?? incoming.caretWidth ?? base.caretWidth
  )
  mergedCursor.caretStyle = resolvedCaretStyle
  mergedCursor.caretWidth = resolvedCaretWidth

  return {
    ...base,
    ...incoming,
    cursorStyle: resolvedCaretStyle,
    caretWidth: resolvedCaretWidth,
    cursor: mergedCursor,
    sidebar: {
      ...base.sidebar,
      ...(incoming.sidebar && typeof incoming.sidebar === 'object' ? incoming.sidebar : {})
    },
    rightSidebar: {
      ...base.rightSidebar,
      ...(incoming.rightSidebar && typeof incoming.rightSidebar === 'object'
        ? incoming.rightSidebar
        : {})
    },
    zenMode: {
      ...base.zenMode,
      ...(incoming.zenMode && typeof incoming.zenMode === 'object' ? incoming.zenMode : {})
    },
    appBackdrop: {
      ...DEFAULT_APP_BACKDROP_SETTINGS,
      ...(base.appBackdrop || {}),
      ...(incoming.appBackdrop && typeof incoming.appBackdrop === 'object'
        ? incoming.appBackdrop
        : {})
    },
    sidebarCollapsedSections: {
      ...base.sidebarCollapsedSections,
      ...(incoming.sidebarCollapsedSections &&
      typeof incoming.sidebarCollapsedSections === 'object'
        ? incoming.sidebarCollapsedSections
        : {})
    },
    explorerSectionWeights: {
      notes: 1,
      canvases: 1,
      pdfs: 1,
      ...(base.explorerSectionWeights || {}),
      ...(incoming.explorerSectionWeights &&
      typeof incoming.explorerSectionWeights === 'object'
        ? incoming.explorerSectionWeights
        : {})
    }
  }
}

/** Mirrors sidebar widths to `localStorage` so subsequent launches hydrate without flicker. */
export function syncSidebarWidthsToStorage(settings: Partial<Settings>): void {
  if (typeof localStorage === 'undefined') return
  if (typeof settings.sidebar?.isLeftOpen === 'boolean') {
    localStorage.setItem('lumina_left_sidebar_open', String(settings.sidebar.isLeftOpen))
  }
  if (typeof settings.rightSidebar?.isRightOpen === 'boolean') {
    localStorage.setItem('lumina_right_sidebar_open', String(settings.rightSidebar.isRightOpen))
  }
  if (typeof settings.sidebar?.width === 'number') {
    localStorage.setItem('lumina_left_sidebar_width', String(settings.sidebar.width))
  }
  if (typeof settings.rightSidebar?.width === 'number') {
    localStorage.setItem('lumina_right_sidebar_width', String(settings.rightSidebar.width))
  }
}

/** Builds the initial default settings object with synchronous `localStorage` theme/sidebar hydration. */
export function createInitialSettings(): Settings {
  return {
    language: 'en',
    theme: (typeof localStorage !== 'undefined' && localStorage.getItem('theme-id')) || 'light',
    fontSize: 12,
    fontFamily: 'Inter',
    lineHeight: 1.6,
    agentFontFamily: 'System Default',
    agentFontSize: 12,
    agentLineHeight: 1.55,
    showLineNumbers: false,
    autoSave: true,
    cursorStyle: 'smooth',
    caretWidth: 2,
    cursor: {
      caretWidth: 2,
      caretStyle: 'smooth',
      caretColor: '',
      editorFontFamily: 'JetBrains Mono',
      editorFontSize: 12,
      previewFontFamily: 'JetBrains Mono',
      previewFontSize: 12
    },
    smoothScrolling: true,
    animatedBrandLogo:
      typeof localStorage !== 'undefined' && localStorage.getItem('lumina_logo_motion') === 'off'
        ? false
        : true,
    sidebarCollapsedSections: {
      pinned: false,
      recent: false,
      all: false
    },
    sortBy: 'name',
    sortDirection: 'asc',
    noteOrder: null, // Array of snippet IDs for custom drag sort order
    inlineMetadata: true,
    inlineTitle: true,
    appBackdrop: { ...DEFAULT_APP_BACKDROP_SETTINGS },
    ...DEFAULT_LINK_CARD_SETTINGS,
    graphTheme: 'default',
    graphNodeSize: 1.5,
    graphShowTexts: true,
    graphNodeColor: '#40bafa',
    graphSidebarOpen: true,
    graph3DMode: false,
    graphLayoutMode:
      (typeof localStorage !== 'undefined' &&
        (localStorage.getItem('lumina_graph_layout_mode') as any)) ||
      'force',
    graphColorMode: 'default',
    graphShowClusters: false,
    graphEnablePulses: true,

    // AI Settings - loaded from app_config via settings IPC
    deepSeekKey: null,
    deepSeekModel: 'deepseek-flash',
    huggingFaceKey: null,

    // Multi-Provider Support
    telegramBot: { ...DEFAULT_TELEGRAM_BOT_SETTINGS },
    activeProvider: 'deepseek',
    activeModel: null,
    activeModelProvider: null,
    aiModelsByProvider: null,
    aiAvailableModelsByProvider: null,
    activeAIMode: 'Code',
    aiChatDisplayMode: 'sidebar',
    luminaDockOpen:
      typeof localStorage !== 'undefined' && localStorage.getItem('lumina_dock_open') === 'false'
        ? false
        : true,
    luminaDockSide: 'right',
    luminaDockWidth: 390,
    openaiKey: null,
    anthropicKey: null,
    geminiKey: null,
    openrouterKey: null,
    ollamaUrl: 'http://localhost:11434/api/chat',
    ollamaModel: null,

    // Command Palette
    commandPaletteMode: 'search',
    commandPaletteSplitRatio: 50,

    // Desktop Integration
    launchOnStartup: false,
    globalShortcut: 'Ctrl+Space',
    windowOpacity: 1.0,
    modernUi: true,

    // Notifications
    notificationsEnabled: true,
    notificationPosition: 'bottom-center',
    notificationDuration: 'medium',
    notifyOnNoteSave: true,
    notifyOnSettingSave: true,
    notifyOnUpdates: true,
    notifyOnWorkspaceEvents: true,
    voiceAutoSend: false,

    // Status Bar item visibility (null = all items visible by default)
    statusBarItems: null,

    // Favorites & Ordering
    pinnedFolders: [],
    folderOrder: [],
    expandedFolders: [],

    // Sidebars geometry & state (hydrate width synchronously for zero-jump first paint)
    sidebar: {
      width: readCachedSidebarWidth('lumina_left_sidebar_width', 130, 600, 220),
      isLeftOpen: typeof localStorage === 'undefined' || localStorage.getItem('lumina_left_sidebar_open') !== 'false'
    },
    rightSidebar: {
      width: readCachedSidebarWidth('lumina_right_sidebar_width', 130, 750, 220),
      isRightOpen: typeof localStorage !== 'undefined' && localStorage.getItem('lumina_right_sidebar_open') === 'true'
    },

    // Component Visibility & Zen Mode Defaults
    titleBarVisible: true,
    statusBarVisible: true,
    activityBarVisible: true,
    rightActivityBarVisible: true,
    tabsVisible: true,
    breadcrumbsVisible: true,
    zenMode: {
      enabled: false,
      hideTitleBar: true,
      hideStatusBar: true,
      hideActivityBar: true,
      hideRightActivityBar: true,
      hidePrimarySidebar: true,
      hideSecondarySidebar: true,
      hideTabs: true
    },
    zenPreState: null,

    // Modal Window Persistence
    previewModalMaximized: false,
    settingsModalMaximized: false,
    themeModalMaximized: false,
    graphModalMaximized: false,
    docsModalMaximized: false,
    guideModalMaximized: false,
    templateModalMaximized: false,
    aiModalMaximized: false,

    // Calendar & Timer Suite
    calendarEvents: [],
    calendarAlarms: [],
    calendarCountdown: null,
    calendarCoverTheme: 0,

    // Email Modal Geometry & State Persistence (settings.json)
    emailModalWidth: 840,
    emailModalHeight: 510,
    emailSidebarWidth: 195,
    emailListWidth: 300,
    emailSidebarOpen: true,
    emailDetailOpen: true,

    // Integrated Terminal default shell
    defaultTerminalShell: 'bash.exe',

    // Default Lumina Canvas surface: clean whiteboard (no grid)
    drawGridMode: 'clean',

    // File Explorer 3-pane flex weights (Notes / Canvases / PDFs)
    explorerSectionWeights: {
      notes: 1,
      canvases: 1,
      pdfs: 1
    },

    // Image carousel groups & alignments (persisted in app_config.json)
    separatedCarouselGroups: [],
    groupedCarouselGroups: [],
    carouselAlignments: {},
    explorerImagesCollapsed: false,
    explorerActiveTab: 'notes'
  }
}
