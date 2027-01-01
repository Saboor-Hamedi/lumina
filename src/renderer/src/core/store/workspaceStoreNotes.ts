/**
 * workspaceStoreNotes.ts
 *
 * Workspace synchronization (`loadWorkspace`), note CRUD (`saveNote`, `deleteNote`),
 * draft/dirty state, folder colors, and backward-compatible aliases for `workspaceStore`.
 *
 * Project standard: please keep files under 700 lines (and never go beyond 800 lines).
 * If this slice starts getting close, split new note/folder logic into a sibling module.
 */

import { useSettingsStore } from './SettingStore'
import { migrateEditorPosition } from '../../features/Editor/atomic/editorScrollPosition'
import { removeLeafFromTree } from './splitTree'
import {
  isVirtualTabId,
  ensureLuminaTab,
  normalizeNotePathKey,
  computeTabsAfterClose,
  buildSyncedPaneFields,
  sanitizeRestoredSplitLayout,
  workspaceRuntime,
  type WorkspaceNote,
  type WorkspacePaneId,
  type PaneState,
  type WorkspaceStoreState,
  type WorkspaceStoreGet,
  type WorkspaceStoreSet
} from './workspaceStoreTypes'

/** Creates the note/folder CRUD, draft/dirty tracking, and vault sync slice for `workspaceStore`. */
export const createWorkspaceNotesSlice = (set: WorkspaceStoreSet, get: WorkspaceStoreGet) => ({
  /** Replaces the in-memory notes list (and legacy `snippets` mirror). */
  setNotes: (notes: WorkspaceNote[]) => set({ notes, snippets: notes }),
  /** Sets the currently selected folder path in the File Explorer. */
  setSelectedFolder: (selectedFolder: string | null) => set({ selectedFolder }),
  /** Stores the active cut/copy item payload for Explorer context menu paste actions. */
  setClipboard: (clipboard: any) => set({ clipboard }),

  // Backward-compatible aliases
  setSelectedSnippet: (note: WorkspaceNote | null) => get().setSelectedNote(note),
  saveSnippet: (note: Partial<WorkspaceNote> & { id: string }) => get().saveNote(note),
  deleteSnippet: (id: string, skipConfirm?: boolean) => get().deleteNote(id, skipConfirm),

  /** Toggles the workspace loading indicator. */
  setLoading: (isLoading: boolean) => set({ isLoading }),
  /** Updates the sidebar/workspace search query string. */
  setSearchQuery: (query: string) => set({ searchQuery: query }),

  /** Caches unsaved live editor text for a note so renames and switches don't lose edits. */
  setDraft: (id: string, code: string) =>
    set((state) => ({
      drafts: { ...state.drafts, [id]: code }
    })),

  /** Registers a folder path and all of its ancestor folders in the store. */
  addFolder: (folderPath: string) => {
    if (!folderPath || typeof folderPath !== 'string') return
    const normalized = folderPath.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
    if (!normalized) return

    set((state) => {
      const currentFolders = Array.isArray(state.folders) ? state.folders : []
      const folderSet = new Set(currentFolders)
      let current = ''
      normalized.split('/').forEach((part) => {
        if (!part) return
        current = current ? `${current}/${part}` : part
        folderSet.add(current)
      })
      return { folders: Array.from(folderSet) }
    })
  },

  /** Marks or clears a note ID in `dirtyNoteIds` to drive unsaved-changes indicators. */
  setDirty: (id: string, isDirty: boolean) =>
    set((state) => {
      const currentDirty = state.dirtyNoteIds || []
      const hasId = currentDirty.includes(id)

      if ((isDirty && hasId) || (!isDirty && !hasId)) {
        return state
      }

      const next = isDirty ? [...currentDirty, id] : currentDirty.filter((dId) => dId !== id)
      return { dirtyNoteIds: next }
    }),

  /**
   * Synchronizes workspace data (notes, folders, tab state) from the backend.
   */
  loadWorkspace: async () => {
    const mySeq = ++workspaceRuntime.loadWorkspaceSeq
    const isInitialLoad = !workspaceRuntime.hasLoadedWorkspaceOnce
    if (isInitialLoad && get().notes.length === 0) {
      set({ isLoading: true })
    }

    try {
      const getItems = (window as any).api?.getNotes || (window as any).api?.getSnippets
      if (getItems) {
        const freshData = await getItems()
        // Discard stale overlapping loadWorkspace responses so rapid saves/deletes never revert open tabs
        if (mySeq !== workspaceRuntime.loadWorkspaceSeq) return
        const rawNotes = freshData?.notes || freshData?.snippets

        if (freshData && rawNotes) {
          workspaceRuntime.hasLoadedWorkspaceOnce = true
          // Filter out notes deleted in the last 5s so a trailing file-watcher event never resurrects them
          // and guarantee every note has a unique ID (deduplicating identical path duplicates and
          // disambiguating colliding IDs across distinct files so Virtuoso keys never collide).
          const seenNoteIds = new Set<string>()
          const seenNotePaths = new Set<string>()
          const filteredRawNotes: WorkspaceNote[] = []
          for (const raw of rawNotes as WorkspaceNote[]) {
            if (!raw || !raw.id || workspaceRuntime.recentlyDeletedIds.has(raw.id)) continue
            const pathKey = normalizeNotePathKey(raw)
            if (pathKey && seenNotePaths.has(pathKey)) continue
            if (pathKey) seenNotePaths.add(pathKey)

            let uniqueId = String(raw.id)
            if (seenNoteIds.has(uniqueId)) {
              const suffix = pathKey || String(filteredRawNotes.length)
              uniqueId = `${uniqueId}::${suffix}`
            }
            seenNoteIds.add(uniqueId)
            filteredRawNotes.push(uniqueId === raw.id ? raw : { ...raw, id: uniqueId })
          }
          let merged: WorkspaceNote[] = filteredRawNotes
          let folderColors: Record<string, string> = {}
          let initialSettings: any = null

          try {
            let allSettings = useSettingsStore.getState().settings as any
            if (!allSettings || Object.keys(allSettings).length === 0) {
              allSettings = (await (window as any).api.getSetting()) || {}
            }
            const freshFolderColors =
              (await (window as any).api?.getSetting?.('folderColors')) || null
            if (mySeq !== workspaceRuntime.loadWorkspaceSeq) return
            const noteColors = allSettings.noteColors || {}
            folderColors =
              freshFolderColors || allSettings.folderColors || get().folderColors || {}
            if (allSettings) {
              allSettings.folderColors = folderColors
            }
            merged = filteredRawNotes.map((n: WorkspaceNote) => ({
              ...n,
              color: n.color || noteColors[n.id] || null
            }))
            if (isInitialLoad) {
              initialSettings = allSettings
            }
          } catch {
            folderColors = {}
          }

          if (mySeq !== workspaceRuntime.loadWorkspaceSeq) return

          // Read LIVE tab/pane state AFTER all awaits so user tab closes/deletes during async I/O are never overwritten
          const liveState = get()
          let persistedOpenTabs = liveState.openTabs
          let persistedPinnedTabs = liveState.pinnedTabIds
          let persistedActiveId = liveState.activeTabId
          let persistedSplitLayout: any =
            liveState.splitTree.kind === 'split'
              ? {
                  splitTree: liveState.splitTree,
                  panes: liveState.panes,
                  focusedPane: liveState.focusedPane
                }
              : null

          if (isInitialLoad && initialSettings) {
            if (Array.isArray(initialSettings.openTabs) && initialSettings.openTabs.length > 0) {
              persistedOpenTabs = initialSettings.openTabs
            }
            if (Array.isArray(initialSettings.pinnedTabIds)) {
              persistedPinnedTabs = initialSettings.pinnedTabIds
            }
            if (initialSettings.lastNoteId) {
              persistedActiveId = initialSettings.lastNoteId
            }
            if (initialSettings.splitLayout) {
              persistedSplitLayout = initialSettings.splitLayout
            }
          }

          const noteIdSet = new Set(merged.map((n) => n.id))
          // Build a fallback path->id map so tabs whose optimistic ID changed after disk scan
          // (e.g. newly created `.canvas` files) remap cleanly instead of closing automatically.
          const prevNotes = liveState.notes || []
          const prevNoteById = new Map(prevNotes.map((n) => [n.id, n]))
          const freshIdByPath = new Map<string, string>()
          merged.forEach((n) => {
            const key = normalizeNotePathKey(n)
            if (key) freshIdByPath.set(key, n.id)
          })
          const remapTabId = (id: string | null): string | null => {
            if (!id) return null
            if (isVirtualTabId(id) || noteIdSet.has(id)) return id
            const prevNote = prevNoteById.get(id)
            const pathKey =
              normalizeNotePathKey(prevNote) ||
              String(id).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').toLowerCase()
            const matchedId = freshIdByPath.get(pathKey)
            return matchedId || null
          }

          const remappedOpenTabs = persistedOpenTabs
            .map((id) => remapTabId(id))
            .filter((id): id is string => Boolean(id))
          const validTabs = ensureLuminaTab(remappedOpenTabs)
          const remappedPinned = persistedPinnedTabs
            .map((id) => remapTabId(id))
            .filter((id): id is string => typeof id === 'string' && validTabs.includes(id))
          const validPinned = remappedPinned.slice(0, 1)
          const remappedActiveId = remapTabId(persistedActiveId)
          const validActiveId =
            remappedActiveId && validTabs.includes(remappedActiveId)
              ? remappedActiveId
              : validTabs[0] || null
          if (persistedSplitLayout && persistedSplitLayout.panes) {
            const remappedPanes: Record<string, any> = {}
            Object.entries(persistedSplitLayout.panes).forEach(([pid, pane]: [string, any]) => {
              const pTabs: string[] = Array.isArray(pane?.tabs)
                ? Array.from(
                    new Set<string>(
                      pane.tabs
                        .map((tid: string) => remapTabId(tid))
                        .filter((tid: string | null): tid is string => typeof tid === 'string')
                    )
                  )
                : []
              const finalPTabs = pid === 'primary' ? ensureLuminaTab(pTabs) : pTabs
              const pActive = remapTabId(pane?.activeTabId ?? null)
              remappedPanes[pid] = {
                ...pane,
                tabs: finalPTabs,
                activeTabId:
                  pActive && finalPTabs.includes(pActive) ? pActive : finalPTabs[0] || null
              }
            })
            persistedSplitLayout = { ...persistedSplitLayout, panes: remappedPanes }
          }
          const activeNote =
            validActiveId && !isVirtualTabId(validActiveId)
              ? merged.find((n) => n.id === validActiveId) || null
              : null

          const rawFolderList: string[] = freshData.folders || []
          const folderSet = new Set<string>()
          const addFolderAndParents = (raw?: string) => {
            const clean = String(raw || '')
              .trim()
              .replace(/\\/g, '/')
              .replace(/^\/+|\/+$/g, '')
            if (!clean || clean === '.' || clean.startsWith('.')) return
            let current = ''
            for (const part of clean.split('/')) {
              if (!part || part === '.' || part.startsWith('.')) return
              current = current ? `${current}/${part}` : part
              folderSet.add(current)
            }
          }
          rawFolderList.forEach((f) => addFolderAndParents(f))
          merged.forEach((n) => {
            if (n.folderId && typeof n.folderId === 'string') {
              addFolderAndParents(n.folderId)
            }
          })
          const allFolders = Array.from(folderSet)

          const syncedLayout = sanitizeRestoredSplitLayout(
            persistedSplitLayout,
            noteIdSet,
            validTabs,
            validActiveId,
            merged
          )

          // Prune stale dirtyNoteIds & drafts for IDs that no longer exist on disk
          // (e.g. deleted notes or notes rewritten externally by OpenCode/git with a new ID)
          const prunedDirtyIds = (liveState.dirtyNoteIds || []).filter((dId) => noteIdSet.has(dId))
          const prunedDrafts: Record<string, string> = {}
          Object.entries(liveState.drafts || {}).forEach(([dId, val]) => {
            if (noteIdSet.has(dId)) prunedDrafts[dId] = val
          })

          set({
            notes: merged,
            snippets: merged,
            folders: allFolders,
            folderColors,
            dirtyNoteIds: prunedDirtyIds,
            drafts: prunedDrafts,
            ...syncedLayout,
            pinnedTabIds: validPinned,
            ...(syncedLayout.splitTree.kind === 'leaf'
              ? { selectedNote: activeNote, selectedSnippet: activeNote }
              : {})
          })
        } else {
          console.warn('[WorkspaceStore] ✗ Received invalid data from sync.')
        }
      }
    } catch (err) {
      console.error('[WorkspaceStore] ✗ Workspace sync failed:', err)
    } finally {
      if (mySeq === workspaceRuntime.loadWorkspaceSeq) {
        set({ isLoading: false })
      }
    }
  },

  /**
   * Deprecated alias for `loadWorkspace`.
   * @deprecated Use `loadWorkspace` instead.
   */
  loadVault: function () {
    return get().loadWorkspace()
  },

  /**
   * Persists a note to disk via IPC, updates wiki-links across other notes on title change,
   * clears its draft/dirty state, and migrates open tabs if the backend returns a canonical ID.
   */
  saveNote: async (note: Partial<WorkspaceNote> & { id: string }) => {
    if (!note) {
      console.error('[WorkspaceStore] Cannot save: note is null or undefined')
      throw new Error('Note is required')
    }

    if (!note.id) {
      console.error('[WorkspaceStore] Cannot save: note ID is missing')
      throw new Error('Note ID is required')
    }

    if (workspaceRuntime.recentlyDeletedIds.has(note.id)) {
      console.warn('[WorkspaceStore] Ignoring save for recently deleted item:', note.id)
      return null
    }

    try {
      const saveApi = (window as any).api?.saveNote || (window as any).api?.saveSnippet
      if (!saveApi) {
        throw new Error('Save API is not available. Please restart the application.')
      }

      const current = get().notes || []
      const existing = current.find((n) => n.id === note.id)
      const preservedCreatedAt =
        existing?.createdAt || note.createdAt || new Date().toISOString()
      const noteToSave = { ...note, createdAt: preservedCreatedAt }

      const returnedNote = await saveApi(noteToSave)
      const updatedNote: WorkspaceNote =
        returnedNote && typeof returnedNote === 'object'
          ? {
              ...returnedNote,
              createdAt: existing?.createdAt || returnedNote.createdAt || preservedCreatedAt
            }
          : ({ ...(existing || {}), ...noteToSave } as WorkspaceNote)

      if (note.color && (!existing || existing.color !== note.color)) {
        const currentColors = (await (window as any).api.getSetting('noteColors')) || {}
        await (window as any).api.saveSetting('noteColors', {
          ...currentColors,
          [note.id]: note.color
        })
      }

      set((state) => {
        const currentNotes = state.notes || []
        let nextNotes = currentNotes.map((n) =>
          n.id === note.id ? { ...updatedNote, color: note.color } : n
        )
        const isNew = !currentNotes.some((n) => n.id === note.id)
        if (isNew) {
          nextNotes.push({ ...updatedNote, color: note.color })
        }

        const nextDrafts = { ...state.drafts }
        delete nextDrafts[note.id]

        if (
          existing &&
          existing.title &&
          updatedNote?.title &&
          existing.title !== updatedNote.title
        ) {
          const oldTitle = existing.title
          const newTitle = updatedNote.title
          const escapeRegExp = (string: string) =>
            string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
          const linkRegex = new RegExp('\\[\\[' + escapeRegExp(oldTitle) + '([\\|#\\]])', 'gi')

          const updates: WorkspaceNote[] = []
          nextNotes = nextNotes.map((n) => {
            if (n.id !== note.id && n.code && linkRegex.test(n.code)) {
              const newCode = n.code.replace(linkRegex, '[[' + newTitle + '$1')
              const updatedLinkNote = { ...n, code: newCode }
              updates.push(updatedLinkNote)
              return updatedLinkNote
            }
            return n
          })

          updates.forEach((u) => {
            const apiSave = (window as any).api?.saveNote || (window as any).api?.saveSnippet
            if (apiSave) apiSave(u).catch(console.error)
          })
        }

        let nextFolders = state.folders || []
        const rawFolderId = updatedNote.folderId || note.folderId
        if (rawFolderId && typeof rawFolderId === 'string') {
          const normalizedFolder = rawFolderId.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
          if (normalizedFolder) {
            const folderSet = new Set(nextFolders)
            let curr = ''
            normalizedFolder.split('/').forEach((part) => {
              if (!part) return
              curr = curr ? `${curr}/${part}` : part
              folderSet.add(curr)
            })
            nextFolders = Array.from(folderSet)
          }
        }

        const dirtyNotes = (state.dirtyNoteIds || []).filter(
          (dId) => dId !== note.id && dId !== updatedNote.id
        )

        // If the backend returned a canonical ID (e.g. `.canvas` hash ID), migrate open tabs & panes in-place
        const idChanged = Boolean(updatedNote.id && updatedNote.id !== note.id)
        const migrateId = (tid: string | null): string | null =>
          idChanged && tid === note.id ? updatedNote.id : tid
        const migrateList = (list: string[]): string[] =>
          idChanged
            ? Array.from(new Set(list.map((tid) => (tid === note.id ? updatedNote.id : tid))))
            : list

        let migratedFields: Partial<WorkspaceStoreState> = {}
        if (idChanged) {
          migrateEditorPosition(note.id, updatedNote.id, true)
          const nextPanes: Record<WorkspacePaneId, PaneState> = {}
          Object.entries(state.panes).forEach(([pid, pane]) => {
            nextPanes[pid] = {
              ...pane,
              tabs: migrateList(pane.tabs),
              activeTabId: migrateId(pane.activeTabId)
            }
          })
          migratedFields = {
            ...buildSyncedPaneFields(nextPanes, state.splitTree, state.focusedPane, nextNotes),
            pinnedTabIds: migrateList(state.pinnedTabIds)
          }
        }

        return {
          notes: nextNotes,
          snippets: nextNotes,
          folders: nextFolders,
          drafts: nextDrafts,
          dirtyNoteIds: dirtyNotes,
          ...migratedFields
        }
      })

      if (get().selectedNote?.id === note.id || get().selectedNote?.id === updatedNote.id) {
        set({ selectedNote: updatedNote, selectedSnippet: updatedNote })
      }

      return updatedNote
    } catch (err) {
      console.error('[WorkspaceStore] Save failed:', err)
      throw err
    }
  },

  /**
   * Optimistically removes a note from store, tabs, drafts, and split panes, then deletes
   * it on disk (reloading the workspace if the backend delete fails).
   */
  deleteNote: async (id: string, skipConfirm: boolean = false) => {
    if (!id) {
      console.error('[WorkspaceStore] Cannot delete: ID is missing')
      throw new Error('Note ID is required')
    }

    workspaceRuntime.recentlyDeletedIds.add(id)
    setTimeout(() => workspaceRuntime.recentlyDeletedIds.delete(id), 5000)

    const deleteApi = (window as any).api?.deleteNote || (window as any).api?.deleteSnippet
    if (!deleteApi) {
      throw new Error('Delete API is not available. Please restart the application.')
    }

    if (!skipConfirm) {
      const confirmed = await (window as any).api.confirmDelete('Permanently delete this note?')
      if (!confirmed) return
    }

    set((state) => {
      const allNotes = state.notes || []
      const next = allNotes.filter((s) => s.id !== id)
      const nextTabs = state.openTabs.filter((tid) => tid !== id)

      let nextActiveId = state.activeTabId
      if (
        state.activeTabId === id ||
        state.selectedNote?.id === id ||
        !nextTabs.includes(nextActiveId || '')
      ) {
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

      const nextSelectedNote =
        nextActiveId && !isVirtualTabId(nextActiveId)
          ? next.find((n) => n.id === nextActiveId) || null
          : null

      const nextDrafts = { ...state.drafts }
      delete nextDrafts[id]

      const dirtyNotes = (state.dirtyNoteIds || []).filter((dId) => dId !== id)

      let nextTree = state.splitTree
      const nextPanes: Record<WorkspacePaneId, PaneState> = {}
      Object.entries(state.panes).forEach(([pid, pane]) => {
        const cleaned = computeTabsAfterClose(pane.tabs, pane.activeTabId, id)
        if (cleaned.nextTabs.length === 0 && pid !== 'primary' && nextTree.kind === 'split') {
          const reduced = removeLeafFromTree(nextTree, pid)
          if (reduced) {
            nextTree = reduced
            return
          }
        }
        nextPanes[pid] = {
          ...pane,
          tabs: pid === 'primary' ? nextTabs : cleaned.nextTabs,
          activeTabId: pid === 'primary' ? nextActiveId : cleaned.nextActiveId
        }
      })
      if (!nextPanes.primary) {
        nextPanes.primary = { id: 'primary', tabs: nextTabs, activeTabId: nextActiveId }
      }
      const nextFocus = nextPanes[state.focusedPane] ? state.focusedPane : 'primary'

      return {
        notes: next,
        snippets: next,
        drafts: nextDrafts,
        dirtyNoteIds: dirtyNotes,
        ...buildSyncedPaneFields(nextPanes, nextTree, nextFocus, next),
        selectedNote: nextSelectedNote,
        selectedSnippet: nextSelectedNote
      }
    })

    try {
      await deleteApi(id)
    } catch (err) {
      console.error('[WorkspaceStore] ✗ Delete failed:', err)
      get().loadWorkspace()
      throw err
    }
  },

  /** Persists a custom accent color (or resets it when null) for a folder in settings. */
  setFolderColor: async (folderId: string, color: string | null) => {
    try {
      const persistedColors = (await (window as any).api?.getSetting?.('folderColors')) || {}
      const currentColors = { ...persistedColors, ...(get().folderColors || {}) }
      const newColors = { ...currentColors }
      if (color) {
        newColors[folderId] = color
      } else {
        delete newColors[folderId]
      }
      const settingsObj = useSettingsStore.getState().settings as any
      if (settingsObj) {
        settingsObj.folderColors = newColors
      }
      await (window as any).api.saveSetting('folderColors', newColors)
      set({ folderColors: newColors })
    } catch (err) {
      console.error('[WorkspaceStore] Failed to save folder color', err)
    }
  },

  /** Migrates saved folder colors for a renamed folder and any nested subfolders. */
  migrateFolderColor: async (oldFolderId: string, newFolderId: string) => {
    if (!oldFolderId || !newFolderId || oldFolderId === newFolderId) return
    try {
      const persistedColors = (await (window as any).api?.getSetting?.('folderColors')) || {}
      const currentColors = { ...persistedColors, ...(get().folderColors || {}) }
      const newColors: Record<string, string> = { ...currentColors }
      let changed = false

      Object.keys(currentColors).forEach((key) => {
        if (key === oldFolderId) {
          newColors[newFolderId] = currentColors[key]
          delete newColors[key]
          changed = true
        } else if (key.startsWith(`${oldFolderId}/`)) {
          const suffix = key.slice(oldFolderId.length)
          newColors[`${newFolderId}${suffix}`] = currentColors[key]
          delete newColors[key]
          changed = true
        }
      })

      if (changed) {
        const settingsObj = useSettingsStore.getState().settings as any
        if (settingsObj) {
          settingsObj.folderColors = newColors
        }
        await (window as any).api?.saveSetting?.('folderColors', newColors)
        set({ folderColors: newColors })
      }
    } catch (err) {
      console.error('[WorkspaceStore] Failed to migrate folder color', err)
    }
  },

  /** Updates the cached cursor/text selection state for a note in memory. */
  updateNoteSelection: (id: string, selection: any) => {
    set((state: WorkspaceStoreState): any => {
      const allNotes = state.notes || []
      const nextNotes = allNotes.map((n) => (n.id === id ? { ...n, selection } : n))
      const isSelected = state.selectedNote?.id === id
      const nextSelected = isSelected
        ? ({ ...state.selectedNote, selection } as any)
        : state.selectedNote

      return {
        notes: nextNotes,
        selectedNote: nextSelected
      }
    })
  }
})
