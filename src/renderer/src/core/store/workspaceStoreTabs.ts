/**
 * workspaceStoreTabs.ts
 *
 * Tab management, virtual tabs (Graph, Browser, Lumina Dock, Release Notes),
 * session restoration, and multi-pane split-tree layout actions for `workspaceStore`.
 */

import { useLuminaDockStore } from '../../features/AI/store/luminaDockStore'
import { useBrowserStore } from '../../features/browser/utils/browserStore'
import {
  clampSplitRatio,
  collectLeafPaneIds,
  splitLeafInTree,
  removeLeafFromTree,
  updateSplitRatioInTree,
  toggleSplitDirectionInTree
} from './splitTree'
import {
  GRAPH_TAB_ID,
  LUMINA_TAB_ID,
  BROWSER_TAB_ID,
  RELEASE_NOTES_TAB_ID,
  isVirtualTabId,
  ensureLuminaTab,
  resolveNoteById,
  computeTabsAfterClose,
  nextGeneratedPaneId,
  buildSyncedPaneFields,
  sanitizeRestoredSplitLayout,
  type WorkspaceNote,
  type WorkspacePaneId,
  type SplitOrientation,
  type SplitPosition,
  type PaneState,
  type SplitTreeNode,
  type WorkspaceStoreGet,
  type WorkspaceStoreSet
} from './workspaceStoreTypes'

/**
 * Helper to rename a promoted leaf pane ID to `'primary'` across the split tree.
 */
const renameLeafInTree = (node: SplitTreeNode, fromId: string, toId: string): SplitTreeNode =>
  node.kind === 'leaf'
    ? { kind: 'leaf', paneId: node.paneId === fromId ? toId : node.paneId }
    : {
        ...node,
        first: renameLeafInTree(node.first, fromId, toId),
        second: renameLeafInTree(node.second, fromId, toId)
      }

export const createWorkspaceTabsSlice = (set: WorkspaceStoreSet, get: WorkspaceStoreGet) => ({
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

  setPinnedTabs: (pinnedTabIds: string[]) =>
    set((state) => ({
      pinnedTabIds: pinnedTabIds.filter((id) => state.openTabs.includes(id)).slice(0, 1)
    })),

  setFocusedPane: (pane: WorkspacePaneId) =>
    set((state) => {
      if (state.focusedPane === pane || !state.panes[pane]) return state
      const targetNote = resolveNoteById(state.notes || [], state.panes[pane].activeTabId)
      return {
        focusedPane: pane,
        ...(targetNote ? { selectedNote: targetNote, selectedSnippet: targetNote } : {})
      }
    }),

  setSplitRatio: (ratio: number, splitId?: string) =>
    set((state) => {
      if (state.splitTree.kind !== 'split') {
        return { splitRatio: clampSplitRatio(ratio) }
      }
      const targetSplitId = splitId || state.splitTree.id
      const nextTree = updateSplitRatioInTree(state.splitTree, targetSplitId, ratio)
      return {
        splitTree: nextTree,
        splitRatio: nextTree.kind === 'split' ? nextTree.ratio : clampSplitRatio(ratio)
      }
    }),

  splitPane: (
    direction: 'vertical' | 'horizontal',
    tabId?: string,
    targetPaneId?: WorkspacePaneId,
    position: SplitPosition = 'after'
  ) =>
    set((state) => {
      const sourcePaneId =
        targetPaneId && state.panes[targetPaneId] ? targetPaneId : state.focusedPane
      const sourcePane = state.panes[sourcePaneId] || {
        id: 'primary',
        tabs: state.openTabs,
        activeTabId: state.activeTabId
      }
      const targetTabId =
        tabId ||
        sourcePane.activeTabId ||
        sourcePane.tabs[0] ||
        state.activeTabId ||
        state.openTabs[0] ||
        null
      if (!targetTabId) return state

      const newPaneId = nextGeneratedPaneId(state.panes)
      const nextPanes: Record<WorkspacePaneId, PaneState> = {
        ...state.panes,
        [sourcePaneId]: sourcePane,
        [newPaneId]: {
          id: newPaneId,
          tabs: [targetTabId],
          activeTabId: targetTabId
        }
      }
      const nextTree = splitLeafInTree(
        state.splitTree,
        sourcePaneId,
        newPaneId,
        direction,
        position
      )
      return buildSyncedPaneFields(nextPanes, nextTree, newPaneId, state.notes || [])
    }),

  closePane: (paneId: WorkspacePaneId) =>
    set((state) => {
      if (state.splitTree.kind !== 'split') return state
      const nextTree = removeLeafFromTree(state.splitTree, paneId)
      if (!nextTree) return state

      const nextPanes = { ...state.panes }
      delete nextPanes[paneId]

      // If 'primary' was closed, promote the first surviving leaf to 'primary'
      if (paneId === 'primary') {
        const survivingIds = collectLeafPaneIds(nextTree)
        const firstId = survivingIds[0]
        if (firstId && nextPanes[firstId]) {
          const promoted = nextPanes[firstId]
          delete nextPanes[firstId]
          nextPanes.primary = { ...promoted, id: 'primary' }
          const renamedTree = renameLeafInTree(nextTree, firstId, 'primary')
          return buildSyncedPaneFields(nextPanes, renamedTree, 'primary', state.notes || [])
        }
      }

      const nextFocus = nextPanes[state.focusedPane] ? state.focusedPane : 'primary'
      return buildSyncedPaneFields(nextPanes, nextTree, nextFocus, state.notes || [])
    }),

  closeSplit: () =>
    set((state) => {
      if (state.splitTree.kind !== 'split') return state
      const primaryPane = state.panes.primary || {
        id: 'primary',
        tabs: state.openTabs,
        activeTabId: state.activeTabId
      }
      const nextPanes: Record<WorkspacePaneId, PaneState> = { primary: primaryPane }
      const nextTree: SplitTreeNode = { kind: 'leaf', paneId: 'primary' }
      return buildSyncedPaneFields(nextPanes, nextTree, 'primary', state.notes || [])
    }),

  toggleSplitDirection: (paneId?: WorkspacePaneId) =>
    set((state) => {
      if (state.splitTree.kind !== 'split') return state
      const targetId = paneId || state.focusedPane
      const nextTree = toggleSplitDirectionInTree(state.splitTree, targetId)
      return {
        splitTree: nextTree,
        splitDirection: nextTree.kind === 'split' ? nextTree.direction : 'none'
      }
    }),

  setPaneActiveTabId: (pane: WorkspacePaneId, id: string | null) => {
    if (pane === 'primary') {
      set({ focusedPane: 'primary' })
      get().setActiveTabId(id)
      set((state) => ({
        panes: {
          ...state.panes,
          primary: { id: 'primary', tabs: state.openTabs, activeTabId: state.activeTabId }
        }
      }))
      return
    }
    set((state) => {
      const targetPane = state.panes[pane]
      if (!targetPane) return state
      if (!id) {
        const nextPanes = { ...state.panes, [pane]: { ...targetPane, activeTabId: null } }
        return buildSyncedPaneFields(nextPanes, state.splitTree, pane, state.notes || [])
      }
      const nextTabs = targetPane.tabs.includes(id) ? targetPane.tabs : [...targetPane.tabs, id]
      const nextPanes = {
        ...state.panes,
        [pane]: { ...targetPane, tabs: nextTabs, activeTabId: id }
      }
      return buildSyncedPaneFields(nextPanes, state.splitTree, pane, state.notes || [])
    })
  },

  closePaneTab: (pane: WorkspacePaneId, id: string) => {
    const curr = get()
    // In single-pane mode, closing Lumina starts a fresh AI session instead of leaving a blank workspace;
    // in split mode, closing Lumina closes the tab/pane normally so split screens can always be closed.
    if (pane === 'primary' && id === LUMINA_TAB_ID && curr.splitTree.kind !== 'split') {
      get().closeTab(id)
      return
    }
    set((state) => {
      const currentPane = state.panes[pane] || {
        id: pane,
        tabs: pane === 'primary' ? state.openTabs : [],
        activeTabId: pane === 'primary' ? state.activeTabId : null
      }
      const { nextTabs, nextActiveId } = computeTabsAfterClose(
        currentPane.tabs,
        currentPane.activeTabId,
        id
      )

      if (nextTabs.length === 0 && state.splitTree.kind === 'split') {
        const nextTree = removeLeafFromTree(state.splitTree, pane)
        if (nextTree) {
          const nextPanes = { ...state.panes }
          delete nextPanes[pane]
          if (pane === 'primary') {
            const firstId = collectLeafPaneIds(nextTree)[0]
            if (firstId && nextPanes[firstId]) {
              const promoted = nextPanes[firstId]
              delete nextPanes[firstId]
              nextPanes.primary = { ...promoted, id: 'primary' }
              return {
                ...buildSyncedPaneFields(
                  nextPanes,
                  renameLeafInTree(nextTree, firstId, 'primary'),
                  'primary',
                  state.notes || []
                ),
                pinnedTabIds: []
              }
            }
          }
          const nextFocus = nextPanes[state.focusedPane] ? state.focusedPane : 'primary'
          return {
            ...buildSyncedPaneFields(nextPanes, nextTree, nextFocus, state.notes || []),
            ...(pane === 'primary'
              ? { pinnedTabIds: state.pinnedTabIds.filter((tid) => nextTabs.includes(tid)) }
              : {})
          }
        }
      }

      const nextPanes = {
        ...state.panes,
        [pane]: { ...currentPane, tabs: nextTabs, activeTabId: nextActiveId }
      }
      return {
        ...buildSyncedPaneFields(nextPanes, state.splitTree, pane, state.notes || []),
        ...(pane === 'primary'
          ? { pinnedTabIds: state.pinnedTabIds.filter((tid) => nextTabs.includes(tid)) }
          : {})
      }
    })
  },

  reorderPaneTabs: (pane: WorkspacePaneId, newTabs: string[]) => {
    if (pane === 'primary') {
      get().reorderTabs(newTabs)
      set((state) => ({
        panes: {
          ...state.panes,
          primary: { id: 'primary', tabs: state.openTabs, activeTabId: state.activeTabId }
        }
      }))
      return
    }
    set((state) => {
      const targetPane = state.panes[pane]
      if (!targetPane) return state
      const nextPanes = { ...state.panes, [pane]: { ...targetPane, tabs: newTabs } }
      return buildSyncedPaneFields(nextPanes, state.splitTree, state.focusedPane, state.notes || [])
    })
  },

  closeOtherPaneTabs: (pane: WorkspacePaneId, keepId: string) => {
    if (pane === 'primary') {
      get().closeOtherTabs(keepId)
      set((state) => ({
        panes: {
          ...state.panes,
          primary: { id: 'primary', tabs: state.openTabs, activeTabId: state.activeTabId }
        }
      }))
      return
    }
    set((state) => {
      const targetPane = state.panes[pane]
      if (!targetPane) return state
      const nextPanes = {
        ...state.panes,
        [pane]: { ...targetPane, tabs: [keepId], activeTabId: keepId }
      }
      return buildSyncedPaneFields(nextPanes, state.splitTree, pane, state.notes || [])
    })
  },

  closePaneTabsToRight: (pane: WorkspacePaneId, id: string) => {
    if (pane === 'primary') {
      get().closeTabsToRight(id)
      set((state) => ({
        panes: {
          ...state.panes,
          primary: { id: 'primary', tabs: state.openTabs, activeTabId: state.activeTabId }
        }
      }))
      return
    }
    set((state) => {
      const targetPane = state.panes[pane]
      if (!targetPane) return state
      const idx = targetPane.tabs.indexOf(id)
      const nextTabs = idx === -1 ? targetPane.tabs : targetPane.tabs.slice(0, idx + 1)
      const nextActiveId = nextTabs.includes(targetPane.activeTabId || '')
        ? targetPane.activeTabId
        : id
      const nextPanes = {
        ...state.panes,
        [pane]: { ...targetPane, tabs: nextTabs, activeTabId: nextActiveId }
      }
      return buildSyncedPaneFields(nextPanes, state.splitTree, pane, state.notes || [])
    })
  },

  closeAllPaneTabs: (pane: WorkspacePaneId) => {
    if (pane === 'primary') {
      get().closeAllTabs()
      set((state) => ({
        panes: {
          ...state.panes,
          primary: { id: 'primary', tabs: state.openTabs, activeTabId: state.activeTabId }
        }
      }))
      return
    }
    get().closePane(pane)
  },

  moveTabToPane: (
    id: string,
    targetPane: WorkspacePaneId,
    splitOptions?:
      | SplitOrientation
      | { direction: SplitOrientation; position?: SplitPosition; sourcePane?: WorkspacePaneId }
  ) =>
    set((state) => {
      const notes = state.notes || []
      const normalizedSplit =
        typeof splitOptions === 'string'
          ? { direction: splitOptions, position: 'after' as SplitPosition }
          : splitOptions
      const sourcePaneId =
        normalizedSplit?.sourcePane ||
        Object.keys(state.panes).find((pid) => state.panes[pid]?.tabs.includes(id)) ||
        'primary'
      const sourcePane = state.panes[sourcePaneId] || {
        id: sourcePaneId,
        tabs: state.openTabs,
        activeTabId: state.activeTabId
      }

      // Case 1: Split targetPane into a new column/row and place tab there
      if (normalizedSplit) {
        const { direction, position = 'after' } = normalizedSplit
        const anchorPaneId = state.panes[targetPane] ? targetPane : sourcePaneId
        const newPaneId = nextGeneratedPaneId(state.panes)
        const nextPanes: Record<WorkspacePaneId, PaneState> = { ...state.panes }
        let nextTree = splitLeafInTree(
          state.splitTree,
          anchorPaneId,
          newPaneId,
          direction,
          position
        )
        nextPanes[newPaneId] = { id: newPaneId, tabs: [id], activeTabId: id }

        const { nextTabs: nextSrcTabs, nextActiveId: nextSrcActive } = computeTabsAfterClose(
          sourcePane.tabs,
          sourcePane.activeTabId,
          id
        )

        if (nextSrcTabs.length > 0) {
          nextPanes[sourcePaneId] = {
            ...sourcePane,
            tabs: nextSrcTabs,
            activeTabId: nextSrcActive
          }
        } else if (sourcePaneId !== anchorPaneId && state.splitTree.kind === 'split') {
          const collapsed = removeLeafFromTree(nextTree, sourcePaneId)
          if (collapsed) {
            nextTree = collapsed
            delete nextPanes[sourcePaneId]
          }
        }

        return {
          ...buildSyncedPaneFields(nextPanes, nextTree, newPaneId, notes),
          pinnedTabIds:
            sourcePaneId === 'primary'
              ? state.pinnedTabIds.filter((tid) => nextPanes.primary?.tabs.includes(tid))
              : state.pinnedTabIds
        }
      }

      // Case 2: Move tab into an existing targetPane (or create 'secondary' if not yet open)
      if (!state.panes[targetPane]) {
        const newPaneId = targetPane
        const nextPanes: Record<WorkspacePaneId, PaneState> = { ...state.panes }
        const nextTree = splitLeafInTree(
          state.splitTree,
          sourcePaneId,
          newPaneId,
          'vertical',
          'after'
        )
        nextPanes[newPaneId] = { id: newPaneId, tabs: [id], activeTabId: id }
        const { nextTabs: nextSrcTabs, nextActiveId: nextSrcActive } = computeTabsAfterClose(
          sourcePane.tabs,
          sourcePane.activeTabId,
          id
        )
        if (nextSrcTabs.length > 0) {
          nextPanes[sourcePaneId] = {
            ...sourcePane,
            tabs: nextSrcTabs,
            activeTabId: nextSrcActive
          }
        }
        return {
          ...buildSyncedPaneFields(nextPanes, nextTree, newPaneId, notes),
          pinnedTabIds:
            sourcePaneId === 'primary'
              ? state.pinnedTabIds.filter((tid) => nextPanes.primary?.tabs.includes(tid))
              : state.pinnedTabIds
        }
      }

      if (sourcePaneId === targetPane) return state

      const destPane = state.panes[targetPane]
      const nextDestTabs = destPane.tabs.includes(id) ? destPane.tabs : [...destPane.tabs, id]
      const nextPanes: Record<WorkspacePaneId, PaneState> = {
        ...state.panes,
        [targetPane]: { ...destPane, tabs: nextDestTabs, activeTabId: id }
      }
      let nextTree = state.splitTree
      const { nextTabs: nextSrcTabs, nextActiveId: nextSrcActive } = computeTabsAfterClose(
        sourcePane.tabs,
        sourcePane.activeTabId,
        id
      )

      if (nextSrcTabs.length > 0) {
        nextPanes[sourcePaneId] = { ...sourcePane, tabs: nextSrcTabs, activeTabId: nextSrcActive }
      } else if (nextTree.kind === 'split') {
        const collapsed = removeLeafFromTree(nextTree, sourcePaneId)
        if (collapsed) {
          nextTree = collapsed
          delete nextPanes[sourcePaneId]
          if (sourcePaneId === 'primary' && targetPane !== 'primary') {
            nextPanes.primary = { ...nextPanes[targetPane], id: 'primary' }
            delete nextPanes[targetPane]
            nextTree = renameLeafInTree(nextTree, targetPane, 'primary')
            return {
              ...buildSyncedPaneFields(nextPanes, nextTree, 'primary', notes),
              pinnedTabIds: []
            }
          }
        }
      }

      return {
        ...buildSyncedPaneFields(nextPanes, nextTree, targetPane, notes),
        pinnedTabIds:
          sourcePaneId === 'primary'
            ? state.pinnedTabIds.filter((tid) => nextPanes.primary?.tabs.includes(tid))
            : state.pinnedTabIds
      }
    })
})
