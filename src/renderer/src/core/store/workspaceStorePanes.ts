/**
 * workspaceStorePanes.ts
 *
 * Multi-pane split-tree layout actions (`splitPane`, `closePane`, `moveTabToPane`,
 * per-pane tab operations, and divider ratios) for `workspaceStore`.
 *
 * Project standard: please keep files under 700 lines (and never go beyond 800 lines).
 * If this slice starts getting close, break out cohesive helpers into a sibling module.
 */

import {
  clampSplitRatio,
  collectLeafPaneIds,
  splitLeafInTree,
  removeLeafFromTree,
  updateSplitRatioInTree,
  toggleSplitDirectionInTree
} from './splitTree'
import {
  LUMINA_TAB_ID,
  resolveNoteById,
  computeTabsAfterClose,
  nextGeneratedPaneId,
  buildSyncedPaneFields,
  type WorkspacePaneId,
  type SplitOrientation,
  type SplitPosition,
  type PaneState,
  type SplitTreeNode,
  type WorkspaceStoreGet,
  type WorkspaceStoreSet
} from './workspaceStoreTypes'

/**
 * Renames a promoted leaf pane ID (e.g. `'secondary'` -> `'primary'`) across the split tree.
 */
const renameLeafInTree = (node: SplitTreeNode, fromId: string, toId: string): SplitTreeNode =>
  node.kind === 'leaf'
    ? { kind: 'leaf', paneId: node.paneId === fromId ? toId : node.paneId }
    : {
        ...node,
        first: renameLeafInTree(node.first, fromId, toId),
        second: renameLeafInTree(node.second, fromId, toId)
      }

/** Creates the multi-pane split-tree layout action slice for `workspaceStore`. */
export const createWorkspacePanesSlice = (set: WorkspaceStoreSet, get: WorkspaceStoreGet) => ({
  /** Moves focus to another split pane and syncs `selectedNote` to that pane's active tab. */
  setFocusedPane: (pane: WorkspacePaneId) =>
    set((state) => {
      if (state.focusedPane === pane || !state.panes[pane]) return state
      const targetNote = resolveNoteById(state.notes || [], state.panes[pane].activeTabId)
      return {
        focusedPane: pane,
        ...(targetNote ? { selectedNote: targetNote, selectedSnippet: targetNote } : {})
      }
    }),

  /** Updates the split divider ratio (clamped) for a given split node or the root split. */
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

  /** Splits a pane vertically or horizontally into a new pane containing `tabId`. */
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

  /** Closes a split pane and promotes the first surviving leaf to `'primary'` if needed. */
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

  /** Collapses all split panes back into a single primary pane. */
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

  /** Flips the split orientation (vertical <-> horizontal) for the target pane's parent split. */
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

  /** Activates (and opens if needed) a tab inside a specific pane and focuses that pane. */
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

  /** Closes a tab inside a specific pane, collapsing the pane automatically if it becomes empty. */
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

  /** Reorders tabs within a specific pane. */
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

  /** Closes all tabs except `keepId` inside a specific pane. */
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

  /** Closes all tabs to the right of `id` inside a specific pane. */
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

  /** Closes all tabs in a pane (closing the pane itself for non-primary panes). */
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

  /** Moves a tab to another pane or splits a target pane to host it, collapsing emptied panes. */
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
