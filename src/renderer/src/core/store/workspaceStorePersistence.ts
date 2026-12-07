/**
 * workspaceStorePersistence.ts
 *
 * Debounced settings persistence subscriber for workspace session fields
 * (`openTabs`, `pinnedTabIds`, `lastNoteId`, and `splitLayout`) with a
 * synchronous `beforeunload` flush so rapid tab changes are never lost.
 *
 * Project standard: please keep files under 700 lines (and never go beyond 800 lines).
 */

import type { StoreApi, UseBoundStore } from 'zustand'
import { useSettingsStore } from './SettingStore'
import { workspaceRuntime, type WorkspaceStoreState } from './workspaceStoreTypes'

/** Serializes the active multi-pane split layout for settings storage (or null in single-pane mode). */
const serializeSplitLayout = (state: WorkspaceStoreState) =>
  state.splitTree.kind === 'split'
    ? { splitTree: state.splitTree, panes: state.panes, focusedPane: state.focusedPane }
    : null

/**
 * Subscribes to `useWorkspaceStore` to debounce-save open tabs, pinned tabs, active tab,
 * and split layout to settings, and flushes any pending writes on `beforeunload`.
 */
export function attachWorkspacePersistence(
  store: UseBoundStore<StoreApi<WorkspaceStoreState>>
): void {
  let isStoreInitialized = false
  let lastWorkspaceState = store.getState()
  let saveLastNoteTimeout: ReturnType<typeof setTimeout> | null = null
  let saveOpenTabsTimeout: ReturnType<typeof setTimeout> | null = null
  let savePinnedTabsTimeout: ReturnType<typeof setTimeout> | null = null
  let saveSplitLayoutTimeout: ReturnType<typeof setTimeout> | null = null

  /** Debounces persisting split-pane layout changes (500ms) to avoid IPC spam while resizing. */
  const scheduleSplitLayoutSave = (state: WorkspaceStoreState) => {
    if (saveSplitLayoutTimeout) clearTimeout(saveSplitLayoutTimeout)
    saveSplitLayoutTimeout = setTimeout(() => {
      saveSplitLayoutTimeout = null
      const layout = serializeSplitLayout(state)
      useSettingsStore.getState().updateSetting?.('splitLayout', layout)
    }, 500)
  }

  /** Immediately flushes any pending debounced workspace tab/layout saves before window close. */
  const flushPendingWorkspaceSaves = () => {
    if (saveLastNoteTimeout) {
      clearTimeout(saveLastNoteTimeout)
      saveLastNoteTimeout = null
      const activeTabId = store.getState().activeTabId
      ;(window as any).api?.saveSetting('lastNoteId', activeTabId)?.catch?.(() => {})
    }
    if (saveOpenTabsTimeout) {
      clearTimeout(saveOpenTabsTimeout)
      saveOpenTabsTimeout = null
      const openTabs = store.getState().openTabs
      ;(window as any).api?.saveSetting('openTabs', openTabs)?.catch?.(() => {})
    }
    if (savePinnedTabsTimeout) {
      clearTimeout(savePinnedTabsTimeout)
      savePinnedTabsTimeout = null
      const pinnedTabIds = store.getState().pinnedTabIds
      ;(window as any).api?.saveSetting('pinnedTabIds', pinnedTabIds)?.catch?.(() => {})
    }
    if (saveSplitLayoutTimeout) {
      clearTimeout(saveSplitLayoutTimeout)
      saveSplitLayoutTimeout = null
      const layout = serializeSplitLayout(store.getState())
      ;(window as any).api?.saveSetting('splitLayout', layout)?.catch?.(() => {})
    }
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('beforeunload', flushPendingWorkspaceSaves)
  }

  store.subscribe((state) => {
    if (state.isLoading) return

    const splitChanged =
      state.splitTree !== lastWorkspaceState.splitTree ||
      state.panes !== lastWorkspaceState.panes ||
      state.focusedPane !== lastWorkspaceState.focusedPane

    if (!isStoreInitialized) {
      if ((state.notes && state.notes.length > 0) || workspaceRuntime.hasLoadedWorkspaceOnce) {
        isStoreInitialized = true
        if (splitChanged) {
          scheduleSplitLayoutSave(state)
        }
        lastWorkspaceState = state
      }
      return
    }

    // 1. Open tabs persistence: debounced IPC to settings
    if (state.openTabs !== lastWorkspaceState.openTabs) {
      if (saveOpenTabsTimeout) clearTimeout(saveOpenTabsTimeout)
      saveOpenTabsTimeout = setTimeout(() => {
        saveOpenTabsTimeout = null
        useSettingsStore.getState().updateSetting?.('openTabs', state.openTabs)
      }, 800)
    }

    // 2. Pinned tabs persistence: debounced IPC to settings
    if (state.pinnedTabIds !== lastWorkspaceState.pinnedTabIds) {
      if (savePinnedTabsTimeout) clearTimeout(savePinnedTabsTimeout)
      savePinnedTabsTimeout = setTimeout(() => {
        savePinnedTabsTimeout = null
        useSettingsStore.getState().updateSetting?.('pinnedTabIds', state.pinnedTabIds)
      }, 800)
    }

    // 3. Active tab persistence: in-memory update with debounced IPC
    if (state.activeTabId !== lastWorkspaceState.activeTabId) {
      const settingsObj = useSettingsStore.getState().settings
      if (settingsObj) {
        settingsObj.lastNoteId = state.activeTabId
      }
      if (saveLastNoteTimeout) clearTimeout(saveLastNoteTimeout)
      saveLastNoteTimeout = setTimeout(() => {
        saveLastNoteTimeout = null
        ;(window as any).api?.saveSetting('lastNoteId', state.activeTabId)?.catch?.(() => {})
      }, 1200)
    }

    // 4. Split-view layout persistence: debounced IPC to settings
    if (splitChanged) {
      scheduleSplitLayoutSave(state)
    }

    lastWorkspaceState = state
  })
}
