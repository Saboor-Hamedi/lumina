/**
 * workspaceStoreTypes.ts
 *
 * Shared types, virtual tab constants, pure layout/tab helpers, and runtime
 * coordination state used across the modular `workspaceStore` slices.
 *
 * Project standard: please keep files under 700 lines (and never go beyond 800 lines).
 * If this file starts getting close, split new helpers into a clean sibling module.
 */

import {
  type WorkspacePaneId,
  type SplitOrientation,
  type SplitPosition,
  type PaneState,
  type SplitTreeNode,
  collectLeafPaneIds,
  removeLeafFromTree
} from './splitTree'

export type { WorkspacePaneId, SplitOrientation, SplitPosition, PaneState, SplitTreeNode }

export const GRAPH_TAB_ID = '__graph__'
export const LUMINA_TAB_ID = '__lumina__'
export const BROWSER_TAB_ID = '__lumina_browser__'
export const RELEASE_NOTES_TAB_ID = 'release-notes'

/** Returns true for built-in non-note tabs (Graph, Lumina, Browser, Release Notes). */
export const isVirtualTabId = (id: string | null | undefined): boolean =>
  id === GRAPH_TAB_ID ||
  id === LUMINA_TAB_ID ||
  id === BROWSER_TAB_ID ||
  id === RELEASE_NOTES_TAB_ID

/**
 * Deduplicates tab IDs and strips any legacy LUMINA_TAB_ID entries so Lumina AI
 * lives exclusively in the isolated right/left side dock rather than a workspace tab.
 */
export const ensureLuminaTab = (tabs: string[]): string[] => {
  return Array.from(new Set(tabs)).filter((id) => id !== LUMINA_TAB_ID)
}

/** Builds a normalized lowercase relative path key for deduplicating and remapping notes. */
export const normalizeNotePathKey = (n: Partial<WorkspaceNote> | null | undefined): string => {
  if (!n) return ''
  const raw =
    n.relativePath ||
    (n.folderId && n.fileName ? `${n.folderId}/${n.fileName}` : n.fileName) ||
    ''
  return String(raw).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').toLowerCase()
}

export type SplitDirection = 'none' | 'vertical' | 'horizontal'

export interface WorkspaceNote {
  id: string
  title?: string
  code?: string
  folderId?: string
  fileName?: string
  color?: string | null
  tags?: string
  language?: string
  isPinned?: boolean
  isLearned?: boolean
  timestamp?: number
  createdAt?: string
  customIcon?: string | null
  selection?: any
  type?: string
  size?: number
  isOversized?: boolean
  isPartial?: boolean
  [key: string]: any
}

export interface WorkspaceStoreState {
  notes: WorkspaceNote[]
  folders: string[]
  folderColors: Record<string, string>
  selectedNote: WorkspaceNote | null
  selectedFolder: string | null
  isLoading: boolean
  searchQuery: string
  dirtyNoteIds: string[]
  drafts: Record<string, string>
  openTabs: string[]
  activeTabId: string | null
  pinnedTabIds: string[]
  splitDirection: SplitDirection
  splitRatio: number
  secondaryTabs: string[]
  secondaryActiveTabId: string | null
  panes: Record<WorkspacePaneId, PaneState>
  splitTree: SplitTreeNode
  focusedPane: WorkspacePaneId
  clipboard: any

  setNotes: (notes: WorkspaceNote[]) => void
  setSelectedFolder: (selectedFolder: string | null) => void
  setClipboard: (clipboard: any) => void
  restoreSession: (
    tabs: string[],
    activeId: string | null,
    pinnedIds?: string[],
    splitLayout?: any
  ) => void
  setSelectedNote: (note: WorkspaceNote | null) => void
  setActiveTabId: (id: string | null) => void
  closeTab: (id: string) => void
  reorderTabs: (newTabs: string[]) => void
  closeOtherTabs: (keepId: string) => void
  closeTabsToRight: (id: string) => void
  closeAllTabs: () => void
  togglePinTab: (id: string) => void
  openGraphTab: () => void
  openBrowserTab: () => void
  openLuminaTab: () => void
  openReleaseNotesTab: () => void
  setPinnedTabs: (pinnedTabIds: string[]) => void
  setFocusedPane: (pane: WorkspacePaneId) => void
  setSplitRatio: (ratio: number, splitId?: string) => void
  splitPane: (
    direction: 'vertical' | 'horizontal',
    tabId?: string,
    targetPaneId?: WorkspacePaneId,
    position?: SplitPosition
  ) => void
  closePane: (paneId: WorkspacePaneId) => void
  closeSplit: () => void
  toggleSplitDirection: (paneId?: WorkspacePaneId) => void
  setPaneActiveTabId: (pane: WorkspacePaneId, id: string | null) => void
  closePaneTab: (pane: WorkspacePaneId, id: string) => void
  reorderPaneTabs: (pane: WorkspacePaneId, newTabs: string[]) => void
  closeOtherPaneTabs: (pane: WorkspacePaneId, keepId: string) => void
  closePaneTabsToRight: (pane: WorkspacePaneId, id: string) => void
  closeAllPaneTabs: (pane: WorkspacePaneId) => void
  moveTabToPane: (
    id: string,
    targetPane: WorkspacePaneId,
    splitOptions?:
      | SplitOrientation
      | { direction: SplitOrientation; position?: SplitPosition; sourcePane?: WorkspacePaneId }
  ) => void
  setLoading: (isLoading: boolean) => void
  setSearchQuery: (query: string) => void
  setDraft: (id: string, code: string) => void
  addFolder: (folderPath: string) => void
  setDirty: (id: string, isDirty: boolean) => void
  loadWorkspace: () => Promise<void>
  loadVault: () => Promise<void>
  saveNote: (note: Partial<WorkspaceNote> & { id: string }) => Promise<any>
  deleteNote: (id: string, skipConfirm?: boolean) => Promise<void>
  setFolderColor: (folderId: string, color: string | null) => Promise<void>
  migrateFolderColor: (oldFolderId: string, newFolderId: string) => Promise<void>
  updateNoteSelection: (id: string, selection: any) => void

  // Backward compatibility properties & methods
  snippets?: WorkspaceNote[]
  selectedSnippet?: WorkspaceNote | null
  setSelectedSnippet?: (note: WorkspaceNote | null) => void
  saveSnippet?: (note: Partial<WorkspaceNote> & { id: string }) => Promise<any>
  deleteSnippet?: (id: string, skipConfirm?: boolean) => Promise<void>
}

export type WorkspaceStoreSet = (
  partial:
    | WorkspaceStoreState
    | Partial<WorkspaceStoreState>
    | ((state: WorkspaceStoreState) => WorkspaceStoreState | Partial<WorkspaceStoreState>),
  replace?: false | undefined
) => void

export type WorkspaceStoreGet = () => WorkspaceStoreState

/**
 * Shared mutable runtime flags coordinated between `workspaceStoreNotes` and
 * `workspaceStorePersistence` (kept outside Zustand state to avoid re-renders).
 */
export const workspaceRuntime = {
  hasLoadedWorkspaceOnce: false,
  loadWorkspaceSeq: 0,
  recentlyDeletedIds: new Set<string>(),
  paneIdCounter: 1
}

/** Returns the blank initial workspace state before the first async vault scan finishes. */
export const getInitialWorkspaceSession = () => ({
  notes: [] as WorkspaceNote[],
  folders: [] as string[],
  openTabs: [] as string[],
  pinnedTabIds: [] as string[],
  activeTabId: null as string | null,
  selectedNote: null as WorkspaceNote | null,
  isLoading: true
})

/** Finds a real workspace note by ID, returning null for missing or virtual tab IDs. */
export const resolveNoteById = (
  notes: WorkspaceNote[],
  id: string | null
): WorkspaceNote | null => {
  if (!id || isVirtualTabId(id)) return null
  return notes.find((n) => n.id === id) || null
}

/** Removes a closed tab ID and picks the best neighboring tab to become active next. */
export const computeTabsAfterClose = (
  tabs: string[],
  currentActiveId: string | null,
  closedId: string
): { nextTabs: string[]; nextActiveId: string | null } => {
  const nextTabs = tabs.filter((tid) => tid !== closedId)
  let nextActiveId = currentActiveId
  if (currentActiveId === closedId || !nextTabs.includes(nextActiveId || '')) {
    const idx = tabs.indexOf(closedId)
    nextActiveId = idx === -1 ? nextTabs[0] || null : nextTabs[idx] || nextTabs[idx - 1] || null
  }
  if (!nextActiveId && nextTabs.length > 0) {
    nextActiveId = nextTabs[0]
  }
  return { nextTabs, nextActiveId }
}

/** Allocates the next unique pane ID (`'secondary'`, then `'pane-2'`, `'pane-3'`, ...). */
export const nextGeneratedPaneId = (
  panes: Record<WorkspacePaneId, PaneState>
): WorkspacePaneId => {
  if (!panes.secondary) return 'secondary'
  workspaceRuntime.paneIdCounter += 1
  return `pane-${workspaceRuntime.paneIdCounter}`
}

/**
 * Derives legacy root tab/split fields (`openTabs`, `activeTabId`, `secondaryTabs`,
 * `selectedNote`, etc.) from the canonical `panes` + `splitTree` state so all consumers stay in sync.
 */
export const buildSyncedPaneFields = (
  panes: Record<WorkspacePaneId, PaneState>,
  splitTree: SplitTreeNode,
  focusedPane: WorkspacePaneId,
  notes: WorkspaceNote[]
) => {
  const leaves = collectLeafPaneIds(splitTree)
  const primaryId = leaves.includes('primary') ? 'primary' : leaves[0] || 'primary'
  const primaryPane = panes[primaryId] || { id: primaryId, tabs: [], activeTabId: null }
  const nonPrimaryId = leaves.find((id) => id !== primaryId)
  const secondaryPane = nonPrimaryId ? panes[nonPrimaryId] : undefined
  const activeFocusedPane = panes[focusedPane] ? focusedPane : primaryId
  const focusedNote = resolveNoteById(notes, panes[activeFocusedPane]?.activeTabId ?? null)

  return {
    panes,
    splitTree,
    focusedPane: activeFocusedPane,
    openTabs: primaryPane.tabs,
    activeTabId: primaryPane.activeTabId,
    splitDirection: (splitTree.kind === 'split' ? splitTree.direction : 'none') as SplitDirection,
    splitRatio: splitTree.kind === 'split' ? splitTree.ratio : 0.5,
    secondaryTabs: secondaryPane ? secondaryPane.tabs : [],
    secondaryActiveTabId: secondaryPane ? secondaryPane.activeTabId : null,
    selectedNote: focusedNote,
    selectedSnippet: focusedNote
  }
}

/**
 * Validates a persisted split layout against the current vault's note IDs,
 * dropping missing tabs/empty non-primary panes and falling back to single-pane mode if invalid.
 */
export const sanitizeRestoredSplitLayout = (
  rawLayout: any,
  noteIdSet: Set<string>,
  fallbackTabs: string[],
  fallbackActiveId: string | null,
  notes: WorkspaceNote[]
) => {
  const isValidTab = (id: string) => isVirtualTabId(id) || noteIdSet.has(id)

  if (
    !rawLayout ||
    typeof rawLayout !== 'object' ||
    !rawLayout.splitTree ||
    rawLayout.splitTree.kind !== 'split' ||
    !rawLayout.panes ||
    typeof rawLayout.panes !== 'object'
  ) {
    const primaryPane: PaneState = {
      id: 'primary',
      tabs: fallbackTabs,
      activeTabId: fallbackActiveId
    }
    return buildSyncedPaneFields(
      { primary: primaryPane },
      { kind: 'leaf', paneId: 'primary' },
      'primary',
      notes
    )
  }

  let nextTree: SplitTreeNode = rawLayout.splitTree
  const leafIds = collectLeafPaneIds(nextTree)
  const nextPanes: Record<WorkspacePaneId, PaneState> = {}

  for (const pid of leafIds) {
    const rawPane = rawLayout.panes[pid]
    const rawTabs = Array.isArray(rawPane?.tabs)
      ? rawPane.tabs
      : pid === 'primary'
        ? fallbackTabs
        : []
    const validPaneTabs = rawTabs.filter((id: any) => typeof id === 'string' && isValidTab(id))
    if (validPaneTabs.length === 0 && pid !== 'primary') {
      const reduced = removeLeafFromTree(nextTree, pid)
      if (reduced) {
        nextTree = reduced
        continue
      }
    }
    const rawActive = rawPane?.activeTabId
    const validActive =
      typeof rawActive === 'string' && validPaneTabs.includes(rawActive)
        ? rawActive
        : validPaneTabs[0] || null
    nextPanes[pid] = { id: pid, tabs: validPaneTabs, activeTabId: validActive }
  }

  if (!nextPanes.primary) {
    nextPanes.primary = { id: 'primary', tabs: fallbackTabs, activeTabId: fallbackActiveId }
  }
  const focusCandidate =
    typeof rawLayout.focusedPane === 'string' && nextPanes[rawLayout.focusedPane]
      ? rawLayout.focusedPane
      : 'primary'

  return buildSyncedPaneFields(nextPanes, nextTree, focusCandidate, notes)
}
