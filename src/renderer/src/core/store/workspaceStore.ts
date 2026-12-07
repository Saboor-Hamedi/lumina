/**
 * workspaceStore.ts
 *
 * Main entry point for the Lumina workspace Zustand store.
 * Composes modular slices while preserving 100% of public exports and state shape:
 *
 * - `workspaceStoreTypes.ts`       — Shared types, virtual tab constants, and pure layout helpers
 * - `workspaceStoreTabs.ts`        — Primary tabs, virtual tabs, and session restore
 * - `workspaceStorePanes.ts`       — Multi-pane split-tree layout and per-pane tab actions
 * - `workspaceStoreNotes.ts`       — Note/folder CRUD, drafts, dirty state, folder colors, and sync
 * - `workspaceStorePersistence.ts` — Debounced settings persistence and `beforeunload` flush
 *
 * Project standard: please keep files under 700 lines (and never go beyond 800 lines).
 * If a slice starts getting close, split new logic into a clean sibling module.
 */

import { create } from 'zustand'
import {
  getInitialWorkspaceSession,
  type WorkspacePaneId,
  type SplitOrientation,
  type SplitPosition,
  type PaneState,
  type SplitTreeNode,
  type SplitDirection,
  type WorkspaceNote,
  type WorkspaceStoreState
} from './workspaceStoreTypes'
import { createWorkspaceTabsSlice } from './workspaceStoreTabs'
import { createWorkspacePanesSlice } from './workspaceStorePanes'
import { createWorkspaceNotesSlice } from './workspaceStoreNotes'
import { attachWorkspacePersistence } from './workspaceStorePersistence'

export {
  GRAPH_TAB_ID,
  LUMINA_TAB_ID,
  BROWSER_TAB_ID,
  RELEASE_NOTES_TAB_ID,
  isVirtualTabId
} from './workspaceStoreTypes'

export type {
  WorkspacePaneId,
  SplitOrientation,
  SplitPosition,
  PaneState,
  SplitTreeNode,
  SplitDirection,
  WorkspaceNote,
  WorkspaceStoreState
}

const initialSession = getInitialWorkspaceSession()

export const useWorkspaceStore = create<WorkspaceStoreState>((set, get) => ({
  // Initial Workspace & Layout State
  notes: initialSession.notes,
  snippets: initialSession.notes,
  folders: initialSession.folders,
  folderColors: {},
  selectedNote: initialSession.selectedNote,
  selectedSnippet: initialSession.selectedNote,
  selectedFolder: null,
  isLoading: initialSession.isLoading,
  searchQuery: '',
  dirtyNoteIds: [],
  drafts: {},
  openTabs: initialSession.openTabs,
  activeTabId: initialSession.activeTabId,
  pinnedTabIds: initialSession.pinnedTabIds,
  splitDirection: 'none' as SplitDirection,
  splitRatio: 0.5,
  secondaryTabs: [] as string[],
  secondaryActiveTabId: null as string | null,
  panes: {
    primary: {
      id: 'primary',
      tabs: initialSession.openTabs,
      activeTabId: initialSession.activeTabId
    }
  } as Record<WorkspacePaneId, PaneState>,
  splitTree: { kind: 'leaf', paneId: 'primary' } as SplitTreeNode,
  focusedPane: 'primary' as WorkspacePaneId,
  clipboard: null,

  // Composed Action Slices
  ...createWorkspaceTabsSlice(set),
  ...createWorkspacePanesSlice(set, get),
  ...createWorkspaceNotesSlice(set, get)
}))

attachWorkspacePersistence(useWorkspaceStore)

export const useVaultStore = useWorkspaceStore
export default useWorkspaceStore
