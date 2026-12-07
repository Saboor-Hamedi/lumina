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
import { notifySettingSaved, syncSidebarWidthsToStorage } from './SettingStoreDefaults'
import type { Settings, SettingStoreGet, SettingStoreSet } from './SettingStoreTypes'

/** Creates the persistence, hydration, and reset action slice for `SettingStore`. */
export const createSettingPersistenceSlice = (set: SettingStoreSet, get: SettingStoreGet) => ({
  /** Hydrates settings from `settings.json` via IPC, applies DOM theme/fonts, and subscribes to external changes. */
  init: async () => {
    try {
      const api = (window as any).api
      if (api && api.getSetting) {
        const allSettings = await api.getSetting()
        if (allSettings) {
          const currentSettings = get().settings
          const mergedSettings: Settings = { ...currentSettings, ...allSettings }
          const activeTheme =
            mergedSettings.theme && mergedSettings.theme !== 'default'
              ? mergedSettings.theme
              : (typeof localStorage !== 'undefined' && localStorage.getItem('theme-id')) || 'light'
          mergedSettings.theme = activeTheme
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
            root.style.setProperty('--font-editor', mergedSettings.fontFamily)
            root.style.setProperty('--font-size-editor', `${mergedSettings.fontSize}px`)
          }

          if (api && typeof api.onSettingsChanged === 'function') {
            if (!get().settingsWatcherUnsubscribe) {
              const unsub = api.onSettingsChanged((newSettings: Partial<Settings>) => {
                try {
                  const active = get().settings
                  const updatedParams: Settings = { ...active, ...newSettings }
                  set({ settings: updatedParams })

                  if (typeof document !== 'undefined') {
                    const root = document.documentElement
                    if (newSettings.theme && newSettings.theme !== 'default') {
                      applyTheme(newSettings.theme)
                    } else if (updatedParams.theme) {
                      root.setAttribute('data-theme', updatedParams.theme)
                    }
                    root.setAttribute('data-modern-ui', String(Boolean(updatedParams.modernUi)))
                    applyLinkCardDomAttributes(updatedParams)
                    root.style.setProperty('--font-editor', updatedParams.fontFamily)
                    root.style.setProperty('--font-size-editor', `${updatedParams.fontSize}px`)
                    root.style.setProperty('--cursor-style', updatedParams.cursorStyle)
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
              const mergedSettings: Settings = { ...currentDefaults, ...allSettings }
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
                root.style.setProperty('--font-editor', mergedSettings.fontFamily)
                root.style.setProperty('--font-size-editor', `${mergedSettings.fontSize}px`)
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
    set((state) => ({
      settings: { ...state.settings, [key]: value }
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
    if (typeof document !== 'undefined') {
      const root = document.documentElement
      if (key === 'theme') root.setAttribute('data-theme', value)
      if (key === 'modernUi') {
        root.setAttribute('data-modern-ui', String(Boolean(value)))
      }
      if (key === 'fontFamily') root.style.setProperty('--font-editor', value)
      if (key === 'fontSize') root.style.setProperty('--font-size-editor', `${value}px`)
      if (
        key === 'linkCardsEnabled' ||
        key === 'linkCardStyle' ||
        key === 'linkCardWidth' ||
        key === 'linkCardSize' ||
        key === 'linkCardThumbnailPosition' ||
        key === 'linkCardColumns' ||
        key === 'linkCardShowDescription' ||
        key === 'youtubeOpenInModal'
      ) {
        applyLinkCardDomAttributes(get().settings)
        if (
          (key === 'linkCardsEnabled' || key === 'linkCardColumns') &&
          typeof window !== 'undefined'
        ) {
          window.dispatchEvent(new CustomEvent(LINK_CARDS_CONFIG_EVENT))
        }
      }
    }

    if (typeof localStorage !== 'undefined') {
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
      if (api && typeof api.saveSetting === 'function') {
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

  /** Batch-updates multiple settings optimistically, syncs localStorage caches, and persists via IPC. */
  updateSettings: async (newSettings: Partial<Settings>) => {
    set((state) => ({
      settings: { ...state.settings, ...newSettings }
    }))

    if (typeof localStorage !== 'undefined') {
      if (newSettings.modernUi !== undefined) {
        localStorage.setItem('lumina_modern_ui', String(Boolean(newSettings.modernUi)))
      }
      syncSidebarWidthsToStorage(newSettings)
      if (newSettings.deepSeekKey !== undefined) {
        if (newSettings.deepSeekKey) {
          localStorage.setItem('lumina_deepseek_key', String(newSettings.deepSeekKey))
        } else {
          localStorage.removeItem('lumina_deepseek_key')
        }
      }
      if (newSettings.previewModalMaximized !== undefined) {
        localStorage.setItem(
          'lumina_modal_maximized_preview',
          String(Boolean(newSettings.previewModalMaximized))
        )
      }
    }

    try {
      const api = (window as any).api
      if (api && api.saveSettings) {
        await api.saveSettings(newSettings)
      }
      notifySettingSaved(Object.keys(newSettings))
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
})
