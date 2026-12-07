/**
 * renameNote.ts
 *
 * Single source of truth for renaming notes, folders, PDFs, and image assets.
 *
 * Guarantees:
 * - Sanitizes illegal filesystem characters across platforms.
 * - Guards against filename/folder collisions (while permitting case-only renames).
 * - Preserves unsaved editor drafts (`workspaceStore.drafts`) during note rename.
 * - Migrates tab IDs across all split panes (`state.panes`) and pinned tabs for media renames.
 * - Migrates nested expanded folders, pinned folders, folder colors, and selection on folder rename.
 */

import { useWorkspaceStore } from '../store/workspaceStore'
import { useSettingsStore } from '../store/SettingStore'

export interface RenameModalData {
  isOpen: boolean
  item: any
  newName?: string
}

export interface RenameNoteParams {
  renameModal: RenameModalData
  saveNote?: (snippet: any) => Promise<any> | void
  saveSnippet?: (snippet: any) => Promise<any> | void
  setSelectedNote?: (snippet: any) => void
  setSelectedSnippet?: (snippet: any) => void
  setRenameModal?: (modal: { isOpen: boolean; item: any; newName?: string }) => void
  setIsCreatingSnippet?: (isCreating: boolean) => void
  showToast?: (message: string, type?: 'info' | 'error' | 'success') => void
}

export interface RenameFolderParams {
  folderId: string
  newName: string
  showToast?: (message: string, type?: 'info' | 'error' | 'success') => void
  onMigrateExpandedFolders?: (oldPath: string, newPath: string) => void
}

const INVALID_FS_CHARS = /[<>:"/\\|?*]/g

const EXT_TO_LANGUAGE: Record<string, string> = {
  js: 'javascript',
  jsx: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  py: 'python',
  html: 'html',
  css: 'css',
  json: 'json',
  md: 'markdown'
}

const normalizeFolderPath = (folder?: string | null): string =>
  String(folder || '')
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')

const sanitizeFileName = (raw: string): string => raw.trim().replace(INVALID_FS_CHARS, '').trim()

/**
 * Replaces an old tab ID with `newSnippet.id` across every split pane,
 * root tab mirrors, pinned tabs, and active selection.
 */
function migrateTabIdAcrossPanes(oldId: string, newSnippet: any): void {
  useWorkspaceStore.setState((state: any) => {
    const mapId = (tid: string): string => (tid === oldId ? newSnippet.id : tid)
    const nextPanes: Record<string, any> = {}
    if (state.panes && typeof state.panes === 'object') {
      for (const [paneId, pane] of Object.entries<any>(state.panes)) {
        nextPanes[paneId] = {
          ...pane,
          tabs: Array.isArray(pane.tabs) ? Array.from(new Set<string>(pane.tabs.map(mapId))) : [],
          activeTabId: pane.activeTabId === oldId ? newSnippet.id : pane.activeTabId
        }
      }
    }

    const nextTabs: string[] = Array.isArray(state.openTabs)
      ? Array.from(new Set<string>(state.openTabs.map(mapId)))
      : []
    const nextActiveId: string | null =
      state.activeTabId === oldId ? newSnippet.id : state.activeTabId
    const nextPinned: string[] = Array.isArray(state.pinnedTabIds)
      ? Array.from(new Set<string>(state.pinnedTabIds.map(mapId)))
      : []
    const nextSelected = state.selectedNote?.id === oldId ? newSnippet : state.selectedNote

    return {
      ...(Object.keys(nextPanes).length > 0 ? { panes: nextPanes } : {}),
      openTabs: nextTabs,
      activeTabId: nextActiveId,
      pinnedTabIds: nextPinned,
      selectedNote: nextSelected,
      selectedSnippet: nextSelected
    }
  })
}

/**
 * Shared in-place rename handler for binary workspace assets (PDFs and images).
 */
async function renameBinaryMediaAsset(
  item: any,
  sanitizedBase: string,
  showToast?: (message: string, type?: 'info' | 'error' | 'success') => void
): Promise<void> {
  const isPdf = item.type === 'pdf'
  let targetFileName: string
  if (isPdf) {
    const stem = sanitizedBase.replace(/\.[^/.]+$/, '').trim() || 'Untitled'
    targetFileName = `${stem}.pdf`
  } else {
    const ext = item.ext || (item.fileName ? `.${item.fileName.split('.').pop()}` : '')
    targetFileName = sanitizedBase
    if (ext && !targetFileName.toLowerCase().endsWith(ext.toLowerCase())) {
      targetFileName = `${targetFileName}${ext}`
    }
  }

  const normFolder = normalizeFolderPath(item.folderId)
  const oldRel = item.relativePath || (normFolder ? `${normFolder}/${item.fileName}` : item.fileName)
  const newRel = normFolder ? `${normFolder}/${targetFileName}` : targetFileName

  if (!oldRel || oldRel === newRel) return

  // Prevent overwriting a different file in the same folder (case-only renames are allowed)
  const existingNotes = useWorkspaceStore.getState().notes || []
  const isCaseOnlyRename = oldRel.toLowerCase() === newRel.toLowerCase()
  if (!isCaseOnlyRename) {
    const collision = existingNotes.some(
      (n: any) =>
        n.id !== item.id &&
        normalizeFolderPath(n.folderId).toLowerCase() === normFolder.toLowerCase() &&
        String(n.fileName || '').toLowerCase() === targetFileName.toLowerCase()
    )
    if (collision) {
      showToast?.(`A file named "${targetFileName}" already exists in this folder.`, 'error')
      return
    }
  }

  const api = (window as any).api
  await api?.moveFile?.(oldRel, newRel)
  await useWorkspaceStore.getState().loadWorkspace?.()

  const freshSnippets = useWorkspaceStore.getState().notes || []
  const newSnippet = freshSnippets.find(
    (s: any) =>
      s.relativePath === newRel ||
      (s.fileName === targetFileName && normalizeFolderPath(s.folderId) === normFolder)
  )

  if (newSnippet) {
    migrateTabIdAcrossPanes(item.id, newSnippet)
  }
}

/**
 * Renames a folder in-place and migrates folder colors, pinned folders,
 * active folder selection, and nested expanded folder paths.
 */
export async function renameFolderItem({
  folderId,
  newName,
  showToast,
  onMigrateExpandedFolders
}: RenameFolderParams): Promise<boolean> {
  const normOld = normalizeFolderPath(folderId)
  const sanitized = sanitizeFileName(newName)
  if (!normOld || !sanitized) return false

  const parts = normOld.split('/')
  parts[parts.length - 1] = sanitized
  const newPath = parts.join('/')

  if (newPath === normOld) return false

  const wsState = useWorkspaceStore.getState()
  const isCaseOnlyRename = normOld.toLowerCase() === newPath.toLowerCase()
  if (!isCaseOnlyRename) {
    const duplicate = (wsState.folders || []).some(
      (f: string) => normalizeFolderPath(f).toLowerCase() === newPath.toLowerCase()
    )
    if (duplicate) {
      showToast?.(`A folder named "${sanitized}" already exists.`, 'error')
      return false
    }
  }

  try {
    await (window as any).api.renameFolder(normOld, newPath)
    await wsState.migrateFolderColor?.(normOld, newPath)

    // Migrate active folder selection if it matches or sits inside the renamed folder
    const currentSelected = normalizeFolderPath(wsState.selectedFolder)
    if (currentSelected === normOld) {
      wsState.setSelectedFolder?.(newPath)
    } else if (currentSelected.startsWith(`${normOld}/`)) {
      wsState.setSelectedFolder?.(`${newPath}${currentSelected.slice(normOld.length)}`)
    }

    // Migrate pinned folders in settings (including nested subfolders)
    const settingsState = useSettingsStore.getState()
    const pinnedFolders: string[] = (settingsState.settings as any)?.pinnedFolders || []
    if (pinnedFolders.length > 0) {
      let pinnedChanged = false
      const nextPinned = pinnedFolders.map((pf) => {
        const normPf = normalizeFolderPath(pf)
        if (normPf === normOld) {
          pinnedChanged = true
          return newPath
        }
        if (normPf.startsWith(`${normOld}/`)) {
          pinnedChanged = true
          return `${newPath}${normPf.slice(normOld.length)}`
        }
        return pf
      })
      if (pinnedChanged) {
        settingsState.updateSettings?.({ pinnedFolders: nextPinned })
      }
    }

    onMigrateExpandedFolders?.(normOld, newPath)
    await wsState.loadWorkspace?.()
    return true
  } catch (err: any) {
    console.error('[renameFolderItem] Failed to rename folder:', err)
    showToast?.(err?.message || '❌ Failed to rename folder.', 'error')
    return false
  }
}

export const renameNote = async ({
  renameModal,
  saveNote,
  saveSnippet,
  setSelectedNote,
  setSelectedSnippet,
  setRenameModal,
  setIsCreatingSnippet,
  showToast
}: RenameNoteParams): Promise<void> => {
  if (!renameModal.item) {
    if (showToast) showToast('❌ Cannot rename: No note selected.', 'error')
    setRenameModal?.({ isOpen: false, item: null })
    return
  }

  const item = renameModal.item
  const rawName = (renameModal.newName ?? item.title ?? '').trim()
  const baseName = sanitizeFileName(rawName) || 'Untitled'

  // If nothing changed, skip saving and close modal
  if (item.title === baseName) {
    if (showToast) showToast('No changes', 'info')
    setRenameModal?.({ isOpen: false, item: null })
    if (setIsCreatingSnippet) setIsCreatingSnippet(false)
    return
  }

  // --- Binary Media Rename (PDF & Image) ---
  if (item.type === 'pdf' || item.type === 'image') {
    try {
      await renameBinaryMediaAsset(item, baseName, showToast)
    } catch (err: any) {
      const label = item.type === 'pdf' ? 'PDF' : 'image'
      console.error(`Failed to rename ${label}:`, err)
      if (showToast) showToast(err?.message || `❌ Failed to rename ${label}.`, 'error')
    } finally {
      setRenameModal?.({ isOpen: false, item: null })
      if (setIsCreatingSnippet) setIsCreatingSnippet(false)
    }
    return
  }

  // --- Standard Note / Canvas Rename ---
  const storeState = useWorkspaceStore.getState()
  const normFolder = normalizeFolderPath(item.folderId)
  const isCaseOnlyRename = String(item.title || '').toLowerCase() === baseName.toLowerCase()

  if (!isCaseOnlyRename) {
    const ext = item.type === 'canvas' || item.language === 'canvas' ? '.canvas' : '.md'
    const targetFileName = baseName.toLowerCase().endsWith(ext)
      ? baseName.toLowerCase()
      : `${baseName.toLowerCase()}${ext}`
    const collision = (storeState.notes || []).some(
      (n: any) =>
        n.id !== item.id &&
        normalizeFolderPath(n.folderId).toLowerCase() === normFolder.toLowerCase() &&
        (String(n.title || '').toLowerCase() === baseName.toLowerCase() ||
          String(n.fileName || '').toLowerCase() === targetFileName)
    )
    if (collision) {
      if (showToast) showToast(`A note named "${baseName}" already exists in this folder.`, 'error')
      setRenameModal?.({ isOpen: false, item: null })
      if (setIsCreatingSnippet) setIsCreatingSnippet(false)
      return
    }
  }

  let lang = item.language || 'markdown'
  const match = baseName.match(/\.([a-zA-Z0-9]+)$/)
  if (match) {
    const ext = match[1].toLowerCase()
    if (EXT_TO_LANGUAGE[ext]) {
      lang = EXT_TO_LANGUAGE[ext]
    }
  }

  const liveNote = storeState.notes?.find((n: any) => n.id === item.id) || item
  const liveDraft = storeState.drafts?.[item.id]
  const preservedCode =
    liveDraft !== undefined
      ? liveDraft
      : liveNote.code !== undefined && liveNote.code !== ''
        ? liveNote.code
        : (item.code ?? '')

  const updatedItem = {
    ...item,
    ...liveNote,
    code: preservedCode,
    title: baseName,
    language: lang
  }

  const setSelectionAction =
    setSelectedNote || setSelectedSnippet || storeState.setSelectedNote
  const saveAction = saveNote || saveSnippet || storeState.saveNote

  if (setSelectionAction) {
    setSelectionAction(updatedItem)
  }

  try {
    if (saveAction) await saveAction(updatedItem)
    storeState.setDirty?.(item.id, false)
  } catch (error: any) {
    console.error('Failed to save item after rename:', error)
    if (showToast) showToast(error?.message || '❌ Failed to rename note.', 'error')
    if (setSelectionAction) {
      setSelectionAction(item)
    }
  } finally {
    setRenameModal?.({ isOpen: false, item: null })
    if (setIsCreatingSnippet) setIsCreatingSnippet(false)
  }
}

// Backwards-compatibility alias
export const handleRenameSnippet = renameNote
export default renameNote
