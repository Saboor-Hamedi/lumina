/**
 * workspaceStoreTabs.ts
 *
 * Tab management, virtual tabs (Graph, Browser, Lumina Dock, Release Notes),
 * session restoration, and multi-pane split-tree layout actions for `workspaceStore`.
 *
 * Project standard: please keep files under 700 lines (and never go beyond 800 lines).
 * If this slice starts getting close, split new tab/layout logic into a sibling module.
 */

import { useLuminaDockStore } from '../../features/AI/store/luminaDockStore'
import { useBrowserStore } from '../../features/browser/utils/browserStore'
import {
  GRAPH_TAB_ID,
  LUMINA_TAB_ID,
  BROWSER_TAB_ID,
  RELEASE_NOTES_TAB_ID,
  isVirtualTabId,
  ensureLuminaTab,
  buildSyncedPaneFields,
  sanitizeRestoredSplitLayout,
  type WorkspaceNote,
  type WorkspacePaneId,
  type PaneState,
  type WorkspaceStoreSet
} from './workspaceStoreTypes'

/** Creates the primary tabs, virtual tabs, and session restore slice for `workspaceStore`. */
export const createWorkspaceTabsSlice = (set: WorkspaceStoreSet) => ({
  /** Restores saved tabs, active tab, pinned tab, and split layout against the live note list. */
  restoreSession: (
    tabs: string[],
    activeId: string | null,
    pinnedIds: string[] = [],
    splitLayout?: any
  ) => {
    set((state) => {
      const allNotes = state.notes || []
      const noteIdSet = new Set(allNotes.map((n) => n.id))
      const validTabs = ensureLuminaTab(
        tabs.filter((id) => isVirtualTabId(id) || noteIdSet.has(id))
      )
      const validPinned = pinnedIds.filter((id) => validTabs.includes(id)).slice(0, 1)

      const validActiveId = activeId && validTabs.includes(activeId) ? activeId : null
      const finalActiveId = validActiveId || (validTabs.length ? validTabs[0] : null)

      const activeNote = isVirtualTabId(finalActiveId)
        ? null
        : finalActiveId
          ? allNotes.find((n) => n.id === finalActiveId) || null
          : null

      const layoutToRestore =
        splitLayout !== undefined
          ? splitLayout
          : state.splitTree.kind === 'split'
            ? { splitTree: state.splitTree, panes: state.panes, focusedPane: state.focusedPane }
            : null

      const syncedLayout = sanitizeRestoredSplitLayout(
        layoutToRestore,
        noteIdSet,
        validTabs,
        finalActiveId,
        allNotes
      )

      return {
        ...syncedLayout,
        pinnedTabIds: validPinned,
        ...(syncedLayout.splitTree.kind === 'leaf'
          ? { selectedNote: activeNote, selectedSnippet: activeNote }
          : {})
      }
    })
  },

  /** Selects a note and opens/activates its tab in the currently focused pane. */
  setSelectedNote: (note: WorkspaceNote | null) => {
    if (!note) {
      set((state) => ({
        selectedNote: null,
        selectedSnippet: null,
        activeTabId: null,
        panes: {
          ...state.panes,
          primary: { ...(state.panes.primary || { id: 'primary', tabs: [] }), activeTabId: null }
        }
      }))
      return
    }

    set((state) => {
      const targetPaneId =
        state.splitTree.kind === 'split' && state.panes[state.focusedPane]
          ? state.focusedPane
          : 'primary'

      if (targetPaneId !== 'primary') {
        const targetPane = state.panes[targetPaneId]
        const isAlreadyOpen = targetPane.tabs.includes(note.id)
        if (
          targetPane.activeTabId === note.id &&
          state.selectedNote?.id === note.id &&
          isAlreadyOpen
        ) {
          return state
        }
        const nextTabs = isAlreadyOpen ? targetPane.tabs : [...targetPane.tabs, note.id]
        const nextPanes = {
          ...state.panes,
          [targetPaneId]: { ...targetPane, tabs: nextTabs, activeTabId: note.id }
        }
        return buildSyncedPaneFields(nextPanes, state.splitTree, targetPaneId, state.notes || [])
      }

      if (
        state.activeTabId === note.id &&
        state.selectedNote?.id === note.id &&
        state.openTabs.includes(note.id)
      ) {
        return state
      }
      const isAlreadyOpen = state.openTabs.includes(note.id)
      const nextTabs = ensureLuminaTab(
        isAlreadyOpen ? state.openTabs : [...state.openTabs, note.id]
      )
      const nextPanes = {
        ...state.panes,
        primary: { id: 'primary', tabs: nextTabs, activeTabId: note.id }
      }
      return {
        ...buildSyncedPaneFields(nextPanes, state.splitTree, 'primary', state.notes || []),
        selectedNote: note,
        selectedSnippet: note
      }
    })
  },

  /** Activates a tab (note or virtual) in the primary pane, opening it if not already present. */
  setActiveTabId: (id: string | null) => {
    let selectedItem: WorkspaceNote | null = null
    set((state) => {
      if (
        state.activeTabId === id &&
        (!id || state.selectedNote?.id === id || isVirtualTabId(id)) &&
        state.panes.primary?.activeTabId === id
      ) {
        return state
      }
      if (isVirtualTabId(id) && id) {
        const isAlreadyOpen = state.openTabs.includes(id)
        const nextTabs = isAlreadyOpen ? state.openTabs : [...state.openTabs, id]
        return {
          activeTabId: id,
          selectedNote: null,
          selectedSnippet: null,
          openTabs: nextTabs,
          panes: {
            ...state.panes,
            primary: { id: 'primary', tabs: nextTabs, activeTabId: id }
          }
        }
      }
      if (!id) {
        return {
          activeTabId: null,
          selectedNote: null,
          selectedSnippet: null,
          panes: {
            ...state.panes,
            primary: { id: 'primary', tabs: state.openTabs, activeTabId: null }
          }
        }
      }
      const allNotes = state.notes || []
      const note = allNotes.find((n) => n.id === id) || null
      const isAlreadyOpen = state.openTabs.includes(id)
      const nextTabs = isAlreadyOpen ? state.openTabs : [...state.openTabs, id]
      selectedItem = note
      return {
        activeTabId: id,
        selectedNote: selectedItem,
        selectedSnippet: selectedItem,
        openTabs: nextTabs,
        panes: {
          ...state.panes,
          primary: { id: 'primary', tabs: nextTabs, activeTabId: id }
        }
      }
    })
  },

  /** Closes a tab in the primary pane and falls back to the nearest remaining tab. */
  closeTab: (id: string) => {
    set((state) => {
      const nextTabs = state.openTabs.filter((tid) => tid !== id)
      const isClosingActive = state.activeTabId === id || state.selectedNote?.id === id

      let nextActiveId = state.activeTabId
      if (isClosingActive || !nextTabs.includes(nextActiveId || '')) {
        const idx = state.openTabs.indexOf(id)
        if (idx === -1) {
          nextActiveId = nextTabs[0] || null
        } else {
          nextActiveId = nextTabs[idx] || nextTabs[idx - 1] || null
        }
      }

      if (!nextActiveId && nextTabs.length > 0) {
        nextActiveId = nextTabs[0]
      }

      const allNotes = state.notes || []
      const nextSelected = isClosingActive
        ? nextActiveId && !isVirtualTabId(nextActiveId)
          ? allNotes.find((n) => n.id === nextActiveId) || null
          : null
        : state.selectedNote

      const nextPanes: Record<WorkspacePaneId, PaneState> = {
        ...state.panes,
        primary: { id: 'primary', tabs: nextTabs, activeTabId: nextActiveId }
      }

      return {
        openTabs: nextTabs,
        pinnedTabIds: state.pinnedTabIds.filter((tabId) => nextTabs.includes(tabId)),
        activeTabId: nextActiveId,
        selectedNote: nextSelected,
        selectedSnippet: nextSelected,
        panes: nextPanes
      }
    })
  },

  /** Reorders primary pane tabs while keeping pinned tabs anchored at the front. */
  reorderTabs: (newTabs: string[]) => {
    set((state) => {
      const pinnedSet = new Set(state.pinnedTabIds)
      const pTabs = newTabs.filter((tid) => pinnedSet.has(tid))
      const rTabs = newTabs.filter((tid) => !pinnedSet.has(tid))
      const nextTabs = [...pTabs, ...rTabs]

      return {
        openTabs: nextTabs,
        panes: {
          ...state.panes,
          primary: { id: 'primary', tabs: nextTabs, activeTabId: state.activeTabId }
        }
      }
    })
  },

  /** Closes every tab in the primary pane except `keepId`. */
  closeOtherTabs: (keepId: string) => {
    set((state) => {
      const nextActiveId = keepId
      const allNotes = state.notes || []
      const nextSelected = isVirtualTabId(keepId)
        ? null
        : allNotes.find((n) => n.id === keepId) || null
      const nextTabs = ensureLuminaTab([keepId])
      return {
        openTabs: nextTabs,
        pinnedTabIds: state.pinnedTabIds.filter((tid) => nextTabs.includes(tid)),
        activeTabId: nextActiveId,
        selectedNote: nextSelected,
        selectedSnippet: nextSelected,
        panes: {
          ...state.panes,
          primary: { id: 'primary', tabs: nextTabs, activeTabId: nextActiveId }
        }
      }
    })
  },

  /** Closes all primary pane tabs positioned to the right of `id`. */
  closeTabsToRight: (id: string) => {
    set((state) => {
      const idx = state.openTabs.indexOf(id)
      const nextTabs = ensureLuminaTab(state.openTabs.slice(0, idx + 1))
      let nextActiveId = state.activeTabId
      if (!nextTabs.includes(state.activeTabId || '')) {
        nextActiveId = id
      }
      const allNotes = state.notes || []
      const nextSelected = isVirtualTabId(nextActiveId)
        ? null
        : allNotes.find((n) => n.id === nextActiveId) || null
      return {
        openTabs: nextTabs,
        pinnedTabIds: state.pinnedTabIds.filter((tabId) => nextTabs.includes(tabId)),
        activeTabId: nextActiveId,
        selectedNote: nextSelected,
        selectedSnippet: nextSelected,
        panes: {
          ...state.panes,
          primary: { id: 'primary', tabs: nextTabs, activeTabId: nextActiveId }
        }
      }
    })
  },

  /** Closes all unpinned tabs in the primary pane. */
  closeAllTabs: () => {
    set((state) => {
      const allNotes = state.notes || []
      const nextTabs = ensureLuminaTab(
        state.openTabs.filter((id) => state.pinnedTabIds.includes(id))
      )
      const activeId = nextTabs[0] || null
      const activeNote = isVirtualTabId(activeId)
        ? null
        : allNotes.find((n) => n.id === activeId) || null
      return {
        openTabs: nextTabs,
        activeTabId: activeId,
        selectedNote: activeNote,
        selectedSnippet: activeNote,
        panes: {
          ...state.panes,
          primary: { id: 'primary', tabs: nextTabs, activeTabId: activeId }
        }
      }
    })
  },

  /** Toggles the single pinned tab slot and moves the pinned tab to the front. */
  togglePinTab: (id: string) => {
    set((state) => {
      const isPinned = state.pinnedTabIds.includes(id)
      // Tabs use a single pinned slot. Pinning another tab replaces the
      // previous one; unpinning the current tab leaves the slot empty.
      const nextPinned = isPinned ? [] : [id]

      const pinnedSet = new Set(nextPinned)
      const pTabs = state.openTabs.filter((tid) => pinnedSet.has(tid))
      const rTabs = state.openTabs.filter((tid) => !pinnedSet.has(tid))
      const nextTabs = [...pTabs, ...rTabs]

      return {
        pinnedTabIds: nextPinned,
        openTabs: nextTabs,
        panes: {
          ...state.panes,
          primary: { id: 'primary', tabs: nextTabs, activeTabId: state.activeTabId }
        }
      }
    })
  },

  /** Opens and activates the Knowledge Graph virtual tab in the primary pane. */
  openGraphTab: () => {
    set((state) => {
      const isAlreadyOpen = state.openTabs.includes(GRAPH_TAB_ID)
      const nextTabs = isAlreadyOpen ? state.openTabs : [...state.openTabs, GRAPH_TAB_ID]
      return {
        openTabs: nextTabs,
        activeTabId: GRAPH_TAB_ID,
        selectedNote: null,
        panes: {
          ...state.panes,
          primary: { id: 'primary', tabs: nextTabs, activeTabId: GRAPH_TAB_ID }
        }
      }
    })
  },

  /** Toggles the isolated Lumina Browser dock and strips any legacy browser tab entry. */
  openBrowserTab: () => {
    useBrowserStore.getState().toggleDock()
    set((state) => {
      if (!state.openTabs.includes(BROWSER_TAB_ID)) return state
      const nextTabs = state.openTabs.filter((id) => id !== BROWSER_TAB_ID)
      const nextActive =
        state.activeTabId === BROWSER_TAB_ID ? (nextTabs[0] ?? null) : state.activeTabId
      return {
        openTabs: nextTabs,
        activeTabId: nextActive,
        panes: {
          ...state.panes,
          primary: { id: 'primary', tabs: nextTabs, activeTabId: nextActive }
        }
      }
    })
  },

  /** Opens the isolated Lumina AI side dock and strips any legacy Lumina tab entry. */
  openLuminaTab: () => {
    useLuminaDockStore.getState().open()
    set((state) => {
      if (!state.openTabs.includes(LUMINA_TAB_ID)) return state
      const nextTabs = state.openTabs.filter((id) => id !== LUMINA_TAB_ID)
      const nextActive =
        state.activeTabId === LUMINA_TAB_ID
          ? nextTabs[nextTabs.length - 1] || null
          : state.activeTabId
      return {
        openTabs: nextTabs,
        activeTabId: nextActive,
        panes: {
          ...state.panes,
          primary: {
            id: 'primary',
            tabs: (state.panes.primary?.tabs || []).filter((id) => id !== LUMINA_TAB_ID),
            activeTabId:
              state.panes.primary?.activeTabId === LUMINA_TAB_ID
                ? nextActive
                : state.panes.primary?.activeTabId || null
          }
        }
      }
    })
  },

  /** Opens and activates the Release Notes virtual tab in the primary pane. */
  openReleaseNotesTab: () =>
    set((state) => {
      const isAlreadyOpen = state.openTabs.includes(RELEASE_NOTES_TAB_ID)
      const nextTabs = isAlreadyOpen ? state.openTabs : [...state.openTabs, RELEASE_NOTES_TAB_ID]
      const nextPanes = {
        ...state.panes,
        primary: {
          ...(state.panes.primary || { id: 'primary', tabs: [] }),
          tabs: nextTabs,
          activeTabId: RELEASE_NOTES_TAB_ID
        }
      }
      return {
        openTabs: nextTabs,
        activeTabId: RELEASE_NOTES_TAB_ID,
        panes: nextPanes,
        selectedNote: null,
        selectedSnippet: null
      }
    }),

  /** Replaces the pinned tab list (clamped to the single pinned slot and open tabs). */
  setPinnedTabs: (pinnedTabIds: string[]) =>
    set((state) => ({
      pinnedTabIds: pinnedTabIds.filter((id) => state.openTabs.includes(id)).slice(0, 1)
    }))
})
