/**
 * SettingStoreLayout.ts
 *
 * UI chrome visibility toggles (title bar, status bar, activity bars, tabs,
 * breadcrumbs, sidebars, editor metadata) and Zen Mode enter/exit/toggle actions.
 *
 * Project standard: please keep files under 700 lines (and never go beyond 800 lines).
 * Keep layout/chrome toggle actions isolated here so persistence stays clean.
 */

import type { Settings, SettingStoreGet, ZenPreState } from './SettingStoreTypes'

/** Creates the UI visibility and Zen Mode action slice for `SettingStore`. */
export const createSettingLayoutSlice = (get: SettingStoreGet) => ({
  /** Toggles the top title bar (updating Zen Mode override if Zen Mode is active). */
  toggleTitleBar: async () => {
    const s = get().settings
    if (s.zenMode?.enabled) {
      const currentlyHidden = s.zenMode.hideTitleBar !== false || s.titleBarVisible === false
      await get().updateSettings({
        titleBarVisible: currentlyHidden,
        zenMode: { ...s.zenMode, hideTitleBar: !currentlyHidden }
      })
      return
    }
    const current = s.titleBarVisible ?? true
    await get().updateSetting('titleBarVisible', !current)
  },

  /** Toggles the bottom status bar (updating Zen Mode override if Zen Mode is active). */
  toggleStatusBar: async () => {
    const s = get().settings
    if (s.zenMode?.enabled) {
      const currentlyHidden = s.zenMode.hideStatusBar !== false || s.statusBarVisible === false
      await get().updateSettings({
        statusBarVisible: currentlyHidden,
        zenMode: { ...s.zenMode, hideStatusBar: !currentlyHidden }
      })
      return
    }
    const current = s.statusBarVisible ?? false
    await get().updateSetting('statusBarVisible', !current)
  },

  /** Toggles the left activity bar (updating Zen Mode override if Zen Mode is active). */
  toggleActivityBar: async () => {
    const s = get().settings
    if (s.zenMode?.enabled) {
      const currentlyHidden = s.zenMode.hideActivityBar !== false || s.activityBarVisible === false
      await get().updateSettings({
        activityBarVisible: currentlyHidden,
        zenMode: { ...s.zenMode, hideActivityBar: !currentlyHidden }
      })
      return
    }
    const current = s.activityBarVisible ?? true
    await get().updateSetting('activityBarVisible', !current)
  },

  /** Toggles the right activity bar (updating Zen Mode override if Zen Mode is active). */
  toggleRightActivityBar: async () => {
    const s = get().settings
    if (s.zenMode?.enabled) {
      const currentlyHidden =
        s.zenMode.hideRightActivityBar !== false || s.rightActivityBarVisible === false
      await get().updateSettings({
        rightActivityBarVisible: currentlyHidden,
        zenMode: { ...s.zenMode, hideRightActivityBar: !currentlyHidden }
      })
      return
    }
    const current = s.rightActivityBarVisible ?? true
    await get().updateSetting('rightActivityBarVisible', !current)
  },

  /** Toggles the workspace tab bar (updating Zen Mode override if Zen Mode is active). */
  toggleTabs: async () => {
    const s = get().settings
    if (s.zenMode?.enabled) {
      const currentlyHidden = s.zenMode.hideTabs !== false || s.tabsVisible === false
      await get().updateSettings({
        tabsVisible: currentlyHidden,
        zenMode: { ...s.zenMode, hideTabs: !currentlyHidden }
      })
      return
    }
    const current = s.tabsVisible ?? true
    await get().updateSetting('tabsVisible', !current)
  },

  /** Toggles the editor breadcrumbs header bar. */
  toggleBreadcrumbs: async () => {
    const current = get().settings.breadcrumbsVisible ?? false
    await get().updateSetting('breadcrumbsVisible', !current)
  },

  /** Toggles the left primary sidebar open or closed. */
  togglePrimarySidebar: async () => {
    const s = get().settings.sidebar || { width: 150, isLeftOpen: true }
    await get().updateSetting('sidebar', { ...s, isLeftOpen: !s.isLeftOpen })
  },

  /** Toggles the right secondary sidebar open or closed. */
  toggleSecondarySidebar: async () => {
    const r = get().settings.rightSidebar || { width: 150, isRightOpen: false }
    await get().updateSetting('rightSidebar', { ...r, isRightOpen: !r.isRightOpen })
  },

  /** Toggles inline note frontmatter/metadata visibility inside the editor. */
  toggleEditorMetadata: async () => {
    const current = get().settings.inlineMetadata ?? true
    await get().updateSetting('inlineMetadata', !current)
  },

  /** Snapshots current chrome visibility and enters distraction-free Zen Mode. */
  enterZenMode: async () => {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-zen-mode', 'true')
    }
    const s = get().settings
    const zen = s.zenMode || {
      enabled: false,
      hideTitleBar: true,
      hideStatusBar: true,
      hideActivityBar: true,
      hidePrimarySidebar: true,
      hideSecondarySidebar: true,
      hideTabs: true
    }

    const preState: ZenPreState = {
      titleBarVisible: s.titleBarVisible ?? true,
      statusBarVisible: s.statusBarVisible ?? true,
      activityBarVisible: s.activityBarVisible ?? true,
      rightActivityBarVisible: s.rightActivityBarVisible ?? true,
      tabsVisible: s.tabsVisible ?? true,
      breadcrumbsVisible: s.breadcrumbsVisible ?? true,
      isLeftOpen: s.sidebar?.isLeftOpen ?? true,
      isRightOpen: s.rightSidebar?.isRightOpen ?? false
    }

    const updates: Partial<Settings> = {
      zenMode: { ...zen, enabled: true },
      zenPreState: preState,
      titleBarVisible: zen.hideTitleBar !== false ? false : s.titleBarVisible,
      breadcrumbsVisible: false,
      sidebar: { ...(s.sidebar || { width: 150, isLeftOpen: true }), isLeftOpen: false },
      rightSidebar: {
        ...(s.rightSidebar || { width: 150, isRightOpen: false }),
        isRightOpen: false
      }
    }

    await get().updateSettings(updates)
  },

  /** Exits Zen Mode and restores the pre-Zen chrome/sidebar visibility snapshot. */
  exitZenMode: async () => {
    if (typeof document !== 'undefined') {
      document.documentElement.removeAttribute('data-zen-mode')
    }
    const s = get().settings
    const zen = s.zenMode || {
      enabled: false,
      hideTitleBar: true,
      hideStatusBar: true,
      hideActivityBar: true,
      hidePrimarySidebar: true,
      hideSecondarySidebar: true,
      hideTabs: true
    }
    const pre = s.zenPreState

    const updates: Partial<Settings> = {
      zenMode: {
        ...zen,
        enabled: false,
        hideTitleBar: true,
        hideStatusBar: true,
        hideActivityBar: true,
        hideRightActivityBar: true,
        hideTabs: true
      },
      zenPreState: null
    }

    if (pre) {
      if (pre.titleBarVisible !== undefined) updates.titleBarVisible = pre.titleBarVisible
      if (pre.statusBarVisible !== undefined) updates.statusBarVisible = pre.statusBarVisible
      if (pre.activityBarVisible !== undefined) updates.activityBarVisible = pre.activityBarVisible
      if (pre.rightActivityBarVisible !== undefined)
        updates.rightActivityBarVisible = pre.rightActivityBarVisible
      if (pre.tabsVisible !== undefined) updates.tabsVisible = pre.tabsVisible
      if (pre.breadcrumbsVisible !== undefined) updates.breadcrumbsVisible = pre.breadcrumbsVisible
      if (pre.isLeftOpen !== undefined) {
        updates.sidebar = {
          ...(s.sidebar || { width: 150, isLeftOpen: true }),
          isLeftOpen: Boolean(s.sidebar?.isLeftOpen || pre.isLeftOpen)
        }
      }
      if (pre.isRightOpen !== undefined) {
        updates.rightSidebar = {
          ...(s.rightSidebar || { width: 150, isRightOpen: false }),
          isRightOpen: Boolean(s.rightSidebar?.isRightOpen || pre.isRightOpen)
        }
      }
    } else {
      updates.titleBarVisible = true
      updates.statusBarVisible = true
      updates.activityBarVisible = true
      updates.rightActivityBarVisible = true
      updates.tabsVisible = true
      updates.breadcrumbsVisible = true
      updates.sidebar = { ...(s.sidebar || { width: 150, isLeftOpen: true }), isLeftOpen: true }
      updates.rightSidebar = {
        ...(s.rightSidebar || { width: 150, isRightOpen: false }),
        isRightOpen: false
      }
    }

    await get().updateSettings(updates)
  },

  /** Convenience toggle between `enterZenMode` and `exitZenMode`. */
  toggleZenMode: async () => {
    const enabled = get().settings.zenMode?.enabled ?? false
    if (enabled) {
      await get().exitZenMode()
    } else {
      await get().enterZenMode()
    }
  }
})
