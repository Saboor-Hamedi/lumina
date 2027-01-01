/**
 * SettingStorePersistence.ts
 *
 * Settings initialization (`init`), single/batch IPC persistence (`updateSetting`,
 * `updateSettings`), pinned folders, and factory reset (`resetToDefaults`) slice.
 *
 * Project standard: please keep files under 700 lines (and never go beyond 800 lines).
 * If persistence or migration rules grow, extract migrations into a sibling helper.
 */

import { applyTheme } from '../../features/theme/hooks/themeDefinitions'
import { saveWorkspaceProfile } from '../../features/Settings/hook/workspaceProfile'
import {
  applyLinkCardDomAttributes,
  DEFAULT_LINK_CARD_SETTINGS,
  LINK_CARDS_CONFIG_EVENT
} from '../../features/links/linkCardConfig'
import {
  mergeSettingsWithDefaults,
  normalizeCaretStyle,
  normalizeCaretWidthNumber,
  notifySettingSaved,
  syncSidebarWidthsToStorage
} from './SettingStoreDefaults'
import type { Settings, SettingStoreGet, SettingStoreSet } from './SettingStoreTypes'
import { applyLanguageDomAttributes, buildFontFamilyStack } from '../i18n'

const LINK_CARD_SETTING_KEYS = new Set([
  'linkCardsEnabled',
  'linkCardStyle',
  'linkCardWidth',
  'linkCardSize',
  'linkCardThumbnailPosition',
  'linkCardColumns',
  'linkCardShowDescription',
  'youtubeOpenInModal'
])

/** Applies caret width and style CSS attributes to the root element. */
function applyCaretDomAttributes(settings: Partial<Settings>): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  const rawStyle = settings.cursor?.caretStyle ?? settings.cursorStyle
  if (rawStyle !== undefined) {
    const style = normalizeCaretStyle(rawStyle)
    root.style.setProperty('--caret-style', style)
    root.setAttribute('data-caret-style', style)
  }
  const rawWidth = settings.cursor?.caretWidth ?? settings.caretWidth
  if (rawWidth !== undefined && rawWidth !== null) {
    const widthNum = normalizeCaretWidthNumber(rawWidth)
    root.style.setProperty('--caret-width', `${widthNum}px`)
  }
}

/** Mirrors caret fields into `localStorage('theme-colors')` so theme switches and reloads preserve them. */
function syncCaretToLocalStorage(cursorPatch: Record<string, any>): void {
  if (typeof localStorage === 'undefined') return
  try {
    const existingRaw = localStorage.getItem('theme-colors')
    const existing = existingRaw ? JSON.parse(existingRaw) : {}
    localStorage.setItem('theme-colors', JSON.stringify({ ...existing, ...cursorPatch }))
  } catch {
    // Ignore storage quota or parse errors
  }
}

/** Applies agent chat typography CSS custom properties onto `:root`. */
export function applyAgentTypographyDomAttributes(settings: Partial<Settings>): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  const rawFamily = settings.agentFontFamily
  if (rawFamily && rawFamily !== 'Inherit' && rawFamily !== 'System Default') {
    root.style.setProperty('--font-agent', buildFontFamilyStack(rawFamily, false))
  } else {
    root.style.removeProperty('--font-agent')
  }
  const rawSize = Number(settings.agentFontSize)
  const size = Number.isFinite(rawSize) && rawSize >= 10 && rawSize <= 20 ? rawSize : 12
  root.style.setProperty('--font-size-agent', `${size}px`)
  const rawLh = Number(settings.agentLineHeight)
  const lh = Number.isFinite(rawLh) && rawLh >= 1.25 && rawLh <= 2.2 ? rawLh : 1.55
  root.style.setProperty('--line-height-agent', String(lh))
}

/** Applies DOM side effects for a set of changed setting keys across single, batch, and external updates. */
function applySettingDomSideEffects(keys: string[], settings: Settings): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  const keySet = new Set(keys)

  if (keySet.has('theme') && settings.theme) {
    root.setAttribute('data-theme', settings.theme)
  }
  if (keySet.has('graphLayoutMode') && settings.graphLayoutMode && typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem('lumina_graph_layout_mode', String(settings.graphLayoutMode))
    } catch {
      // Ignore storage quota errors
    }
  }
  if (keySet.has('language')) {
    applyLanguageDomAttributes(settings.language)
  }
  if (keySet.has('modernUi')) {
    root.setAttribute('data-modern-ui', String(Boolean(settings.modernUi)))
  }
  if (keySet.has('animatedBrandLogo')) {
    const enabled = settings.animatedBrandLogo !== false
    root.setAttribute('data-logo-motion', enabled ? 'on' : 'off')
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem('lumina_logo_motion', enabled ? 'on' : 'off')
      } catch {
        // Ignore storage quota errors
      }
    }
  }
  if (keySet.has('fontFamily') && settings.fontFamily) {
    root.style.setProperty('--font-editor', buildFontFamilyStack(settings.fontFamily, false))
  }
  if (keySet.has('fontSize') && settings.fontSize) {
    root.style.setProperty('--font-size-editor', `${settings.fontSize}px`)
  }
  if (keySet.has('agentFontFamily') || keySet.has('agentFontSize') || keySet.has('agentLineHeight')) {
    applyAgentTypographyDomAttributes(settings)
  }
  if (keySet.has('cursor') || keySet.has('cursorStyle') || keySet.has('caretWidth')) {
    applyCaretDomAttributes(settings)
  }
  if (keys.some((k) => LINK_CARD_SETTING_KEYS.has(k))) {
    applyLinkCardDomAttributes(settings)
    if (
      (keySet.has('linkCardsEnabled') || keySet.has('linkCardColumns')) &&
      typeof window !== 'undefined'
    ) {
      window.dispatchEvent(new CustomEvent(LINK_CARDS_CONFIG_EVENT))
    }
  }
}

/** Creates the persistence, hydration, and reset action slice for `SettingStore`. */
export function createSettingPersistenceSlice(set: SettingStoreSet, get: SettingStoreGet) {
  return {
  /** Hydrates settings from `settings.json` via IPC, applies DOM theme/fonts, and subscribes to external changes. */
  init: async () => {
    try {
      const api = (window as any).api
      if (api && api.getSetting) {
        const allSettings = await api.getSetting()
        if (allSettings) {
          const currentSettings = get().settings
          const mergedSettings = mergeSettingsWithDefaults(currentSettings, allSettings)
          const activeTheme =
            mergedSettings.theme && mergedSettings.theme !== 'default'
              ? mergedSettings.theme
              : (typeof localStorage !== 'undefined' && localStorage.getItem('theme-id')) || 'light'
          mergedSettings.theme = activeTheme
          if (!allSettings.language && typeof localStorage !== 'undefined') {
            const cachedLang = localStorage.getItem('lumina-boot-lang')
            if (cachedLang) mergedSettings.language = cachedLang
          }
          if (mergedSettings.shortcuts?.canvasDrawer === 'Ctrl + Shift + /') {
            mergedSettings.shortcuts.canvasDrawer = 'Ctrl + Shift + ;'
          }
          if (mergedSettings.shortcuts?.canvas === 'Ctrl + Shift + /') {
            mergedSettings.shortcuts.canvas = 'Ctrl + Shift + ;'
          }

          set({ settings: mergedSettings })
          syncSidebarWidthsToStorage(mergedSettings)

          if (typeof document !== 'undefined') {
            const root = document.documentElement
            applyTheme(activeTheme)
            applyLinkCardDomAttributes(mergedSettings)
            root.setAttribute('data-modern-ui', String(Boolean(mergedSettings.modernUi)))
            root.setAttribute('data-logo-motion', mergedSettings.animatedBrandLogo === false ? 'off' : 'on')
            const resolvedFont = mergedSettings.cursor?.editorFontFamily || mergedSettings.fontFamily
            const resolvedSize = mergedSettings.cursor?.editorFontSize ?? mergedSettings.fontSize
            if (resolvedFont) {
              const isMono = /mono|code/i.test(String(resolvedFont))
              root.style.setProperty('--font-editor', buildFontFamilyStack(resolvedFont, isMono))
            }
            if (resolvedSize !== undefined && resolvedSize !== null && !isNaN(Number(resolvedSize))) {
              root.style.setProperty('--font-size-editor', `${Number(resolvedSize)}px`)
            }
            applyAgentTypographyDomAttributes(mergedSettings)
            applyCaretDomAttributes(mergedSettings)
            applyLanguageDomAttributes(mergedSettings.language)
          }

          if (api && typeof api.onSettingsChanged === 'function') {
            if (!get().settingsWatcherUnsubscribe) {
              const unsub = api.onSettingsChanged((newSettings: Partial<Settings>) => {
                try {
                  const active = get().settings
                  const updatedParams = mergeSettingsWithDefaults(active, newSettings)
                  set({ settings: updatedParams })
                  if (newSettings.sidebar || newSettings.rightSidebar) syncSidebarWidthsToStorage(updatedParams)

                  if (typeof document !== 'undefined' && newSettings && typeof newSettings === 'object') {
                    const root = document.documentElement
                    const changedKeys = Object.keys(newSettings)
                    if (newSettings.theme && newSettings.theme !== 'default') {
                      applyTheme(newSettings.theme)
                    } else if ('theme' in newSettings && updatedParams.theme) {
                      root.setAttribute('data-theme', updatedParams.theme)
                    }
                    if ('modernUi' in newSettings) {
                      root.setAttribute('data-modern-ui', String(Boolean(updatedParams.modernUi)))
                    }
                    if ('animatedBrandLogo' in newSettings) {
                      const enabled = updatedParams.animatedBrandLogo !== false
                      root.setAttribute('data-logo-motion', enabled ? 'on' : 'off')
                    }
                    if (changedKeys.some((k) => LINK_CARD_SETTING_KEYS.has(k))) {
                      applyLinkCardDomAttributes(updatedParams)
                    }
                    const incomingCursor =
                      newSettings.cursor && typeof newSettings.cursor === 'object' ? newSettings.cursor : null
                    if ('fontFamily' in newSettings || (incomingCursor && 'editorFontFamily' in incomingCursor)) {
                      const nextFont = incomingCursor?.editorFontFamily || updatedParams.fontFamily
                      if (nextFont) {
                        const isMono = /mono|code/i.test(String(nextFont))
                        root.style.setProperty('--font-editor', buildFontFamilyStack(nextFont, isMono))
                      }
                    }
                    if ('fontSize' in newSettings || (incomingCursor && 'editorFontSize' in incomingCursor)) {
                      const nextSize = incomingCursor?.editorFontSize ?? updatedParams.fontSize
                      if (nextSize !== undefined && nextSize !== null && !isNaN(Number(nextSize))) {
                        root.style.setProperty('--font-size-editor', `${Number(nextSize)}px`)
                      }
                    }
                    if (
                      'agentFontFamily' in newSettings ||
                      'agentFontSize' in newSettings ||
                      'agentLineHeight' in newSettings
                    ) {
                      applyAgentTypographyDomAttributes(updatedParams)
                    }
                    if ('cursor' in newSettings || 'cursorStyle' in newSettings || 'caretWidth' in newSettings) {
                      applyCaretDomAttributes(updatedParams)
                    }
                    if ('language' in newSettings) {
                      applyLanguageDomAttributes(updatedParams.language)
                    }
                  }
                } catch (err) {
                  console.error('[SettingStore] Error applying external settings:', err)
                }
              })
              set({ settingsWatcherUnsubscribe: unsub })
            }
          }
        }
      }
    } catch (err) {
      console.error('Failed to load settings:', err)
      setTimeout(async () => {
        try {
          const api = (window as any).api
          if (api && api.getSetting) {
            const allSettings = await api.getSetting().catch(() => null)
            if (allSettings) {
              const currentDefaults = get().settings
              const mergedSettings = mergeSettingsWithDefaults(currentDefaults, allSettings)
              const activeTheme =
                mergedSettings.theme && mergedSettings.theme !== 'default'
                  ? mergedSettings.theme
                  : (typeof localStorage !== 'undefined' && localStorage.getItem('theme-id')) ||
                    'dark'
              mergedSettings.theme = activeTheme
              set({ settings: mergedSettings })
              syncSidebarWidthsToStorage(mergedSettings)
              if (typeof document !== 'undefined') {
                const root = document.documentElement
                root.setAttribute('data-theme', mergedSettings.theme)
                root.setAttribute('data-modern-ui', String(Boolean(mergedSettings.modernUi)))
            root.setAttribute('data-logo-motion', mergedSettings.animatedBrandLogo === false ? 'off' : 'on')
                root.style.setProperty('--font-editor', buildFontFamilyStack(mergedSettings.fontFamily, false))
                root.style.setProperty('--font-size-editor', `${mergedSettings.fontSize}px`)
                applyCaretDomAttributes(mergedSettings)
              }
            }
          }
        } catch (e) {
          console.warn('Retry failed', e)
        }
      }, 1000)
    } finally {
      set({ isLoading: false })
    }
  },

  /** Optimistically updates a single setting, applies DOM/localStorage side effects, and persists via IPC. */
  updateSetting: async (key: string, value: any) => {
    // Keep top-level cursor keys (`cursorStyle`, `caretWidth`) and nested `cursor` object unified
    let extraUpdates: Partial<Settings> = {}
    let persistPayload: Record<string, any> | null = null

    if (key === 'cursorStyle') {
      const style = normalizeCaretStyle(value)
      const nextCursor = { ...(get().settings.cursor || {}), caretStyle: style }
      extraUpdates = { cursorStyle: style, cursor: nextCursor }
      persistPayload = { cursorStyle: style, cursor: nextCursor }
      syncCaretToLocalStorage({ caretStyle: style })
    } else if (key === 'caretWidth') {
      const widthNum = normalizeCaretWidthNumber(value)
      const nextCursor = { ...(get().settings.cursor || {}), caretWidth: widthNum }
      extraUpdates = { caretWidth: widthNum, cursor: nextCursor }
      persistPayload = { caretWidth: widthNum, cursor: nextCursor }
      syncCaretToLocalStorage({ caretWidth: widthNum })
    } else if (key === 'cursor' && value && typeof value === 'object') {
      const mergedCursor = { ...(get().settings.cursor || {}), ...value }
      const style = normalizeCaretStyle(mergedCursor.caretStyle ?? get().settings.cursorStyle)
      const widthNum = normalizeCaretWidthNumber(mergedCursor.caretWidth ?? get().settings.caretWidth)
      mergedCursor.caretStyle = style
      mergedCursor.caretWidth = widthNum
      extraUpdates = { cursor: mergedCursor, cursorStyle: style, caretWidth: widthNum }
      persistPayload = { cursor: mergedCursor, cursorStyle: style, caretWidth: widthNum }
      syncCaretToLocalStorage(mergedCursor)
    }

    set((state) => ({
      settings: { ...state.settings, [key]: value, ...extraUpdates }
    }))

    // Persist per-workspace theme, accent color, and AI mode profiles automatically
    if (key === 'theme' || key === 'accentColor' || key === 'activeAIMode') {
      const s = get().settings
      const wsPath = s.workspacePath || s.vaultPath
      if (wsPath) {
        saveWorkspaceProfile(wsPath, { [key]: value })
      }
    }

    // Apply specific DOM side effects
    applySettingDomSideEffects([key, ...Object.keys(extraUpdates)], get().settings)

    if (typeof localStorage !== 'undefined') {
      if (key === 'sidebar' || key === 'rightSidebar') syncSidebarWidthsToStorage({ [key]: value })
      if (key === 'modernUi') localStorage.setItem('lumina_modern_ui', String(Boolean(value)))
      if (key === 'deepSeekKey') {
        if (value) localStorage.setItem('lumina_deepseek_key', String(value))
        else localStorage.removeItem('lumina_deepseek_key')
      }
      if (key === 'previewModalMaximized') {
        localStorage.setItem('lumina_modal_maximized_preview', String(Boolean(value)))
      }
      if (key === 'sidebar' && typeof value?.width === 'number') {
        localStorage.setItem('lumina_left_sidebar_width', String(value.width))
      }
      if (key === 'rightSidebar' && typeof value?.width === 'number') {
        localStorage.setItem('lumina_right_sidebar_width', String(value.width))
      }
    }

    try {
      const api = (window as any).api
      if (persistPayload && api && typeof api.saveSettings === 'function') {
        await api.saveSettings(persistPayload)
      } else if (api && typeof api.saveSetting === 'function') {
        await api.saveSetting(key, value)
      }
      notifySettingSaved([key])
    } catch (err) {
      console.error(`Failed to save setting ${key}:`, err)
    }
  },

  /** Adds or removes a folder path from the pinned favorites list and saves via IPC. */
  togglePinnedFolder: async (folderId: string) => {
    const current = get().settings.pinnedFolders || []
    const newPinned = current.includes(folderId)
      ? current.filter((id) => id !== folderId)
      : [...current, folderId]

    set((state) => ({
      settings: { ...state.settings, pinnedFolders: newPinned }
    }))

    try {
      const api = (window as any).api
      if (api && api.saveSetting) {
        await api.saveSetting('pinnedFolders', newPinned)
      }
    } catch (err) {
      console.error(`Failed to save pinnedFolders:`, err)
    }
  },

  /** Batch-updates multiple settings optimistically, applies DOM/localStorage side effects, and persists via IPC. */
  updateSettings: async (newSettings: Partial<Settings>) => {
    const normalizedPatch: Partial<Settings> = { ...newSettings }
    if (
      normalizedPatch.cursor !== undefined ||
      normalizedPatch.cursorStyle !== undefined ||
      normalizedPatch.caretWidth !== undefined
    ) {
      const mergedCursor = {
        ...(get().settings.cursor || {}),
        ...(normalizedPatch.cursor && typeof normalizedPatch.cursor === 'object'
          ? normalizedPatch.cursor
          : {})
      }
      if (normalizedPatch.cursorStyle !== undefined) {
        mergedCursor.caretStyle = normalizeCaretStyle(normalizedPatch.cursorStyle)
      } else if (mergedCursor.caretStyle !== undefined) {
        mergedCursor.caretStyle = normalizeCaretStyle(mergedCursor.caretStyle)
      }
      if (normalizedPatch.caretWidth !== undefined) {
        mergedCursor.caretWidth = normalizeCaretWidthNumber(normalizedPatch.caretWidth)
      } else if (mergedCursor.caretWidth !== undefined) {
        mergedCursor.caretWidth = normalizeCaretWidthNumber(mergedCursor.caretWidth)
      }
      normalizedPatch.cursor = mergedCursor
      if (mergedCursor.caretStyle !== undefined) normalizedPatch.cursorStyle = mergedCursor.caretStyle
      if (mergedCursor.caretWidth !== undefined) normalizedPatch.caretWidth = mergedCursor.caretWidth
      syncCaretToLocalStorage(mergedCursor)
    }

    set((state) => ({
      settings: { ...state.settings, ...normalizedPatch }
    }))

    applySettingDomSideEffects(Object.keys(normalizedPatch), get().settings)

    if (typeof localStorage !== 'undefined') {
      if (normalizedPatch.modernUi !== undefined) {
        localStorage.setItem('lumina_modern_ui', String(Boolean(normalizedPatch.modernUi)))
      }
      syncSidebarWidthsToStorage(normalizedPatch)
      if (normalizedPatch.deepSeekKey !== undefined) {
        if (normalizedPatch.deepSeekKey) {
          localStorage.setItem('lumina_deepseek_key', String(normalizedPatch.deepSeekKey))
        } else {
          localStorage.removeItem('lumina_deepseek_key')
        }
      }
      if (normalizedPatch.previewModalMaximized !== undefined) {
        localStorage.setItem(
          'lumina_modal_maximized_preview',
          String(Boolean(normalizedPatch.previewModalMaximized))
        )
      }
    }

    try {
      const api = (window as any).api
      if (api && api.saveSettings) {
        await api.saveSettings(normalizedPatch)
      }
      notifySettingSaved(Object.keys(normalizedPatch))
    } catch (err) {
      console.error(`Failed to save multiple settings:`, err)
    }
  },

  /** Resets all UI, theme, typography, layout, and shortcut preferences while preserving AI keys and workspace paths. */
  resetToDefaults: async () => {
    const current = get().settings
    const defaultCursor = {
      caretWidth: 2,
      caretStyle: 'smooth',
      caretColor: '',
      editorFontFamily: 'JetBrains Mono',
      editorFontSize: 12,
      previewFontFamily: 'JetBrains Mono',
      previewFontSize: 12
    }

    const updates: Partial<Settings> = {
      theme: 'light',
      fontSize: 12,
      fontFamily: 'JetBrains Mono',
      lineHeight: 1.6,
      showLineNumbers: false,
      autoSave: true,
      cursorStyle: 'smooth',
      cursor: defaultCursor,
      smoothScrolling: true,
      inlineMetadata: true,
      inlineTitle: true,
      ...DEFAULT_LINK_CARD_SETTINGS,
      graphTheme: 'default',
      graphNodeSize: 1.5,
      graphShowTexts: true,
      graphNodeColor: '#0284c7',
      graphSidebarOpen: true,
      graph3DMode: false,
      graphLayoutMode: 'force',
      graphColorMode: 'default',
      graphShowClusters: false,
      graphEnablePulses: true,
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
      statusBarItems: null,
      shortcuts: {},
      drawGridMode: 'clean',
      explorerSectionWeights: { notes: 1, canvases: 1, pdfs: 1 },
      sidebar: { width: 220, isLeftOpen: true },
      rightSidebar: { width: 220, isRightOpen: false },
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
      // Explicitly retain AI / Agent credentials & workspace location
      deepSeekKey: current.deepSeekKey,
      deepSeekModel: current.deepSeekModel,
      huggingFaceKey: current.huggingFaceKey,
      openaiKey: current.openaiKey,
      anthropicKey: current.anthropicKey,
      geminiKey: current.geminiKey,
      openrouterKey: current.openrouterKey,
      ollamaUrl: current.ollamaUrl,
      ollamaModel: current.ollamaModel,
      activeProvider: current.activeProvider,
      activeModel: current.activeModel,
      activeModelProvider: current.activeModelProvider,
      aiModelsByProvider: current.aiModelsByProvider,
      aiAvailableModelsByProvider: current.aiAvailableModelsByProvider,
      activeAIMode: current.activeAIMode,
      aiChatDisplayMode: current.aiChatDisplayMode
    }

    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('theme-id', 'light')
      localStorage.setItem('theme-colors', JSON.stringify(defaultCursor))
      localStorage.setItem('lumina_left_sidebar_width', '220')
      localStorage.setItem('lumina_right_sidebar_width', '220')
    }

    if (typeof document !== 'undefined') {
      applyTheme('light', true)
      applyLinkCardDomAttributes(DEFAULT_LINK_CARD_SETTINGS)
      const root = document.documentElement
      root.setAttribute('data-modern-ui', 'true')
      root.style.setProperty('--font-size-editor', '12px')
      root.style.setProperty('--editor-font-size', `${12 / 16}rem`)
      root.style.setProperty('--preview-font-size', `${12 / 16}rem`)
      root.style.setProperty('--preview-font-size-px', '12px')
    }

    await get().updateSettings(updates)

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('lumina-settings-reset', { detail: defaultCursor }))
    }
  }
  }
}
