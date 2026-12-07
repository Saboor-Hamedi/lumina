import React, { useCallback, useMemo } from 'react'
import {
  ExternalLink,
  Edit2,
  Copy,
  Scissors,
  Clipboard,
  Star,
  Trash2,
  FilePlus,
  FolderPlus,
  FolderOpen,
  Palette,
  X,
  Sparkles,
  CloudUpload,
  Download,
  Upload,
  ArrowUpDown,
  Clock,
  History,
  CalendarPlus,
  ArrowDownAZ,
  ArrowUpAZ
} from 'lucide-react'
import { useWorkspaceStore } from '../../../core/store/workspaceStore'
import { useSettingsStore } from '../../../core/store/SettingStore'
import { useShallow } from 'zustand/react/shallow'
import { summarizeNotes } from '../../AI/services/summarizeNotes'

export interface ContextMenuCallbacks {
  onOpen?: () => void
  onRename?: () => void
  onChangeIcon?: () => void
  onTogglePin?: () => void
  onDelete?: () => void
  onCloseNote?: () => void
  onCreateNote?: () => void
  onCreateFolder?: () => void
  onExport?: () => void
  onImport?: () => void
  onSummary?: () => void
  onClose?: () => void
  isFolderPinned?: boolean
  /** Overrides the Delete item label (e.g. "Delete 3 Items" for multi-selection). */
  deleteLabel?: string
}

export interface UseContextMenuProps {
  item: any
  type: 'file' | 'folder' | 'body'
  callbacks: ContextMenuCallbacks
}

export function useContextMenu({ item, type, callbacks }: UseContextMenuProps) {
  const effectiveType = type === 'folder' && !item ? 'body' : type
  const {
    saveSnippet,
    clipboard,
    setClipboard,
    snippets,
    folderColors,
    setFolderColor,
    loadWorkspace
  } = useWorkspaceStore(
    useShallow((state: any) => ({
      saveSnippet: state.saveNote || state.saveSnippet,
      clipboard: state.clipboard,
      setClipboard: state.setClipboard,
      snippets: state.notes || state.snippets || [],
      folderColors: state.folderColors || {},
      setFolderColor: state.setFolderColor,
      loadWorkspace: state.loadWorkspace
    }))
  )

  const { togglePinnedFolder, googleUser, sortBy, sortDirection, updateSettings } =
    useSettingsStore(
      useShallow((state: any) => ({
        togglePinnedFolder: state.togglePinnedFolder,
        googleUser: state.settings?.googleUser,
        sortBy: state.settings?.sortBy || 'name',
        sortDirection: state.settings?.sortDirection || 'asc',
        updateSettings: state.updateSettings
      }))
    )

  const handleCopy = useCallback(
    (e?: React.MouseEvent) => {
      e?.stopPropagation()
      if (effectiveType === 'file' && item) {
        setClipboard({ action: 'copy', item })
        callbacks.onClose?.()
      } else if (effectiveType === 'folder' && item) {
        setClipboard({ action: 'copy', item: { itemType: 'folder', folderId: item } })
        callbacks.onClose?.()
      }
    },
    [effectiveType, item, setClipboard, callbacks]
  )

  const handleCut = useCallback(
    (e?: React.MouseEvent) => {
      e?.stopPropagation()
      if (effectiveType === 'file' && item) {
        setClipboard({ action: 'cut', item })
        callbacks.onClose?.()
      }
    },
    [effectiveType, item, setClipboard, callbacks]
  )

  const handlePaste = useCallback(
    async (e?: React.MouseEvent) => {
      e?.stopPropagation()
      if (!clipboard?.item) return

      const normalizeFolder = (f?: string | null): string =>
        String(f || '')
          .replace(/\\/g, '/')
          .replace(/^\/+|\/+$/g, '')

      const showErrorToast = (message: string) => {
        window.dispatchEvent(
          new CustomEvent('show-toast', { detail: { message, type: 'error' } })
        )
      }

      try {
        const targetFolderId = normalizeFolder(
          effectiveType === 'folder' ? item : effectiveType === 'file' ? item?.folderId : ''
        )
        const api = (window as any).api
        const wsState = useWorkspaceStore.getState()

        // 1. Folder Copy / Paste
        if (clipboard.item.itemType === 'folder') {
          const srcFolder = normalizeFolder(clipboard.item.folderId)
          if (!srcFolder) return

          if (
            targetFolderId.toLowerCase() === srcFolder.toLowerCase() ||
            targetFolderId.toLowerCase().startsWith(`${srcFolder.toLowerCase()}/`)
          ) {
            showErrorToast('Cannot paste a folder inside itself.')
            callbacks.onClose?.()
            return
          }

          const existingFolders = new Set(
            (wsState.folders || []).map((f: string) => normalizeFolder(f).toLowerCase())
          )
          const srcBase = srcFolder.split('/').pop() || 'Folder'
          let candidateName = `${srcBase} (Copy)`
          let dstFolder = targetFolderId ? `${targetFolderId}/${candidateName}` : candidateName
          let counter = 2
          while (existingFolders.has(dstFolder.toLowerCase())) {
            candidateName = `${srcBase} (Copy ${counter++})`
            dstFolder = targetFolderId ? `${targetFolderId}/${candidateName}` : candidateName
          }

          if (clipboard.action === 'copy') {
            if (!api?.copyFolder) {
              showErrorToast('Folder copy is unavailable in this environment.')
            } else {
              await api.copyFolder(srcFolder, dstFolder)
              await loadWorkspace?.()
            }
          }
          callbacks.onClose?.()
          return
        }

        // 2. Binary Media (PDF / Image) Copy & Cut / Paste
        if (clipboard.item.type === 'pdf' || clipboard.item.type === 'image') {
          const srcFolder = normalizeFolder(clipboard.item.folderId)
          const fileName = clipboard.item.fileName || ''
          const oldRel =
            clipboard.item.relativePath || (srcFolder ? `${srcFolder}/${fileName}` : fileName)
          if (!oldRel || !fileName) {
            callbacks.onClose?.()
            return
          }

          const dotIdx = fileName.lastIndexOf('.')
          const stem = dotIdx > 0 ? fileName.slice(0, dotIdx) : fileName
          const ext = dotIdx > 0 ? fileName.slice(dotIdx) : ''
          const existingFiles = new Set(
            snippets
              .filter((s: any) => normalizeFolder(s.folderId).toLowerCase() === targetFolderId.toLowerCase())
              .map((s: any) => String(s.fileName || '').toLowerCase())
          )

          if (clipboard.action === 'copy') {
            let nextFileName = `${stem} (Copy)${ext}`
            let counter = 2
            while (existingFiles.has(nextFileName.toLowerCase())) {
              nextFileName = `${stem} (Copy ${counter++})${ext}`
            }
            const newRel = targetFolderId ? `${targetFolderId}/${nextFileName}` : nextFileName
            await api?.copyFile?.(oldRel, newRel)
            await loadWorkspace?.()
          } else if (clipboard.action === 'cut') {
            if (srcFolder.toLowerCase() !== targetFolderId.toLowerCase()) {
              const newRel = targetFolderId ? `${targetFolderId}/${fileName}` : fileName
              await api?.moveFile?.(oldRel, newRel)
              await loadWorkspace?.()
            }
            setClipboard(null)
          }
          callbacks.onClose?.()
          return
        }

        // 3. Standard Note & Canvas Copy / Cut / Paste
        const liveDraft = wsState.drafts?.[clipboard.item.id]
        const liveCode = liveDraft !== undefined ? liveDraft : clipboard.item.code

        if (clipboard.action === 'copy') {
          const generateId = () => {
            if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID()
            return Math.random().toString(36).substring(2, 15)
          }

          const baseTitle = (clipboard.item.title || 'Note').trim()
          let newTitle = `${baseTitle} (Copy)`
          let counter = 2
          const hasTitleCollision = (candidate: string) =>
            snippets.some(
              (s: any) =>
                normalizeFolder(s.folderId).toLowerCase() === targetFolderId.toLowerCase() &&
                String(s.title || '').toLowerCase() === candidate.toLowerCase()
            )
          while (hasTitleCollision(newTitle)) {
            newTitle = `${baseTitle} (Copy ${counter++})`
          }

          // Strip original file path metadata so backend `save_snippet` creates a new file
          // instead of treating the copy as a rename and deleting the source note.
          const {
            relativePath: _oldRel,
            fileName: _oldFileName,
            filePath: _oldFilePath,
            ...restItem
          } = clipboard.item

          const newSnippet = {
            ...restItem,
            id: generateId(),
            title: newTitle,
            code: liveCode,
            folderId: targetFolderId,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
          }
          await saveSnippet(newSnippet)
        } else if (clipboard.action === 'cut') {
          const srcFolder = normalizeFolder(clipboard.item.folderId)
          if (srcFolder.toLowerCase() !== targetFolderId.toLowerCase()) {
            await saveSnippet({
              ...clipboard.item,
              code: liveCode,
              folderId: targetFolderId
            })
          }
          setClipboard(null)
        }
      } catch (err: any) {
        console.error('Failed to paste item:', err)
        showErrorToast(err?.message || 'Failed to paste item.')
      }
      callbacks.onClose?.()
    },
    [clipboard, effectiveType, item, snippets, saveSnippet, setClipboard, loadWorkspace, callbacks]
  )

  const handleDefaultImport = useCallback(async () => {
    const targetFolderId =
      effectiveType === 'folder' ? item : effectiveType === 'file' ? item?.folderId : null
    callbacks.onClose?.()

    const api = (window as any).api
    // Fast native path: multi-select OS dialog + zero-copy Rust fs::copy for .md, .pdf, and images
    if (api?.pickImportFilesDialog && api?.importExternalPaths) {
      try {
        const pickedPaths: string[] = (await api.pickImportFilesDialog()) || []
        if (!Array.isArray(pickedPaths) || pickedPaths.length === 0) return

        await api.importExternalPaths(pickedPaths, targetFolderId || '')
        await loadWorkspace?.()
      } catch (err) {
        console.error('Import failed:', err)
      }
      return
    }

    // Browser / non-Tauri fallback
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = true
    input.accept = '.md,.markdown,.txt,.canvas,.pdf,image/*'
    input.style.display = 'none'
    input.onchange = async (e: any) => {
      const files: File[] = Array.from(e.target?.files || [])
      input.remove()
      if (files.length === 0) return
      try {
        const paths = files
          .map((f: any) => api?.getPathForFile?.(f) || (f as any).path)
          .filter(Boolean)
        if (paths.length > 0 && api?.importExternalPaths) {
          await api.importExternalPaths(paths, targetFolderId || '')
        } else {
          for (const file of files) {
            const isBinary =
              file.type.startsWith('image/') ||
              file.type === 'application/pdf' ||
              /\.(?:png|jpe?g|gif|webp|bmp|avif|svg|pdf)$/i.test(file.name)
            if (isBinary) continue
            const text = await file.text()
            const title = file.name.replace(/\.[^/.]+$/, '')
            await saveSnippet({
              id:
                typeof crypto !== 'undefined' && crypto.randomUUID
                  ? crypto.randomUUID()
                  : Math.random().toString(36).slice(2),
              title,
              code: text,
              folderId: targetFolderId || null,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString()
            })
          }
        }
        await loadWorkspace?.()
      } catch (err) {
        console.error('Import failed:', err)
      }
    }
    document.body.appendChild(input)
    input.click()
  }, [effectiveType, item, saveSnippet, loadWorkspace, callbacks])

  const colorPickerOption = useMemo(() => {
    let currentCol: string | null = null
    if (effectiveType === 'file' && item) {
      currentCol = item.color || null
    } else if (effectiveType === 'folder' && item) {
      currentCol = folderColors[item] || null
    }

    const colors = [
      {
        id: null,
        bg: 'var(--bg-panel)',
        border: '1px dashed var(--border-main)',
        title: 'Default (Reset)'
      },
      { id: '#60a5fa', bg: '#60a5fa', title: 'Blue' },
      { id: '#c084fc', bg: '#c084fc', title: 'Purple' },
      { id: '#f87171', bg: '#f87171', title: 'Red' },
      { id: '#4ade80', bg: '#4ade80', title: 'Green' },
      { id: '#fb923c', bg: '#fb923c', title: 'Orange' }
    ]

    return {
      label: 'Background',
      icon: <Palette size={14} />,
      children: colors.map((c) => ({
        id: c.id || 'default',
        label: c.title,
        icon: (
          <div
            style={{
              width: '10px',
              height: '10px',
              borderRadius: '50%',
              background: c.bg,
              border: c.border || '1px solid rgba(255, 255, 255, 0.1)'
            }}
          />
        ),
        isActive: () => currentCol === c.id,
        onClick: async () => {
          if (effectiveType === 'file' && item) {
            await saveSnippet({ ...item, color: c.id })
          } else if (effectiveType === 'folder' && item) {
            setFolderColor(item, c.id)
          }
          callbacks.onClose?.()
        }
      }))
    }
  }, [effectiveType, item, folderColors, saveSnippet, setFolderColor, callbacks])

  // Sort sub-menu shared by the folder and root/background context menus.
  // Sorting applies to the whole explorer (the order notes render in FileExplorer).
  const sortSubmenuOption = useMemo(() => {
    const apply = (nextSortBy: string, nextDirection: string) => {
      const patch: any = { sortBy: nextSortBy, sortDirection: nextDirection }
      // Leaving custom order clears any stale manual ordering.
      if (nextSortBy !== 'custom') patch.noteOrder = null
      updateSettings?.(patch)
      callbacks.onClose?.()
    }
    const isCurrent = (b: string, d: string) => sortBy === b && sortDirection === d

    return {
      label: 'Sort',
      icon: <ArrowUpDown size={14} />,
      children: [
        {
          id: 'recent',
          label: 'Recent',
          icon: <Clock size={14} />,
          isActive: () => isCurrent('modified', 'desc'),
          onClick: () => apply('modified', 'desc')
        },
        {
          id: 'new',
          label: 'New',
          icon: <CalendarPlus size={14} />,
          isActive: () => isCurrent('created', 'desc'),
          onClick: () => apply('created', 'desc')
        },
        {
          id: 'old',
          label: 'Old',
          icon: <History size={14} />,
          isActive: () => isCurrent('created', 'asc'),
          onClick: () => apply('created', 'asc')
        },
        { type: 'divider' },
        {
          id: 'name-asc',
          label: 'Name (A–Z)',
          icon: <ArrowDownAZ size={14} />,
          isActive: () => isCurrent('name', 'asc'),
          onClick: () => apply('name', 'asc')
        },
        {
          id: 'name-desc',
          label: 'Name (Z–A)',
          icon: <ArrowUpAZ size={14} />,
          isActive: () => isCurrent('name', 'desc'),
          onClick: () => apply('name', 'desc')
        },
        { type: 'divider' },
        {
          id: 'custom',
          label: 'Custom (drag order)',
          isActive: () => sortBy === 'custom',
          onClick: () => apply('custom', 'asc')
        }
      ]
    }
  }, [sortBy, sortDirection, updateSettings, callbacks])

  const options = useMemo(() => {
    // ── File / Note Menu ────────────────────────────────────────────────────
    if (effectiveType === 'file') {
      return [
        {
          label: 'Open',
          shortcut: 'Enter',
          icon: <ExternalLink size={14} />,
          onClick: () => {
            if (callbacks.onOpen) {
              callbacks.onOpen()
            } else {
              const api = (window as any).api
              const filePath = (item?.folderId ? `${item.folderId}/` : '') + (item?.fileName || '')
              api?.openFile?.(filePath)
            }
            callbacks.onClose?.()
          }
        },
        {
          label: 'Summary',
          icon: <Sparkles size={14} className="text-primary" />,
          onClick: () => {
            callbacks.onClose?.()
            if (callbacks.onSummary) {
              callbacks.onSummary()
            } else {
              summarizeNotes(item)
            }
          }
        },
        { type: 'divider' },
        {
          label: 'Rename',
          shortcut: 'Ctrl+R',
          icon: <Edit2 size={14} />,
          onClick: () => {
            callbacks.onRename?.()
            callbacks.onClose?.()
          }
        },
        {
          label: 'Copy',
          shortcut: 'Ctrl+C',
          icon: <Copy size={14} />,
          onClick: handleCopy
        },
        {
          label: 'Cut',
          shortcut: 'Ctrl+X',
          icon: <Scissors size={14} />,
          onClick: handleCut
        },
        {
          label: 'Paste',
          shortcut: 'Ctrl+V',
          icon: <Clipboard size={14} />,
          disabled: !clipboard,
          onClick: handlePaste
        },
        { type: 'divider' },
        {
          label: 'Reveal in File Explorer',
          shortcut: 'Ctrl+Shift+E',
          icon: <FolderOpen size={14} />,
          onClick: () => {
            const api = (window as any).api
            if (api?.openVaultFolder) {
              const relativePath =
                (item?.folderId ? item.folderId + '/' : '') + (item?.fileName || '')
              api.openVaultFolder(relativePath)
            }
            callbacks.onClose?.()
          }
        },
        { type: 'divider' },
        colorPickerOption,
        {
          label: 'Export',
          icon: <Download size={14} />,
          onClick: () => {
            callbacks.onExport?.()
            callbacks.onClose?.()
          }
        },
        ...(googleUser
          ? [
              {
                label: 'Push to Google Drive',
                icon: <CloudUpload size={14} />,
                onClick: async () => {
                  callbacks.onClose?.()
                  const noteName = item?.title || item?.fileName || 'note'
                  try {
                    window.dispatchEvent(
                      new CustomEvent('show-toast', {
                        detail: {
                          message: `Pushing "${noteName}" to Google Drive...`,
                          type: 'info'
                        }
                      })
                    )
                    const api = (window as any).api
                    const res = await api?.backupFile(item)
                    if (res?.success) {
                      window.dispatchEvent(
                        new CustomEvent('show-toast', {
                          detail: { message: 'Successfully backed up', type: 'success' }
                        })
                      )
                    } else {
                      window.dispatchEvent(
                        new CustomEvent('show-toast', {
                          detail: { message: `❌ ${res?.error || 'Push failed'}`, type: 'error' }
                        })
                      )
                    }
                  } catch (err: any) {
                    window.dispatchEvent(
                      new CustomEvent('show-toast', {
                        detail: { message: `❌ ${err?.message || 'Push failed'}`, type: 'error' }
                      })
                    )
                  }
                }
              }
            ]
          : []),
        { type: 'divider' },
        {
          label: callbacks.deleteLabel || 'Delete',
          shortcut: 'Ctrl+Shift+D',
          icon: <Trash2 size={14} />,
          danger: true,
          onClick: () => {
            callbacks.onDelete?.()
            callbacks.onClose?.()
          }
        },
        {
          label: 'Close',
          icon: <X size={14} />,
          onClick: () => {
            callbacks.onCloseNote?.()
            callbacks.onClose?.()
          }
        }
      ]
    }

    // ── Folder Menu ─────────────────────────────────────────────────────────
    if (effectiveType === 'folder') {
      return [
        {
          label: 'New Note',
          shortcut: 'Ctrl+N',
          icon: <FilePlus size={14} />,
          onClick: () => {
            callbacks.onCreateNote?.()
            callbacks.onClose?.()
          }
        },
        {
          label: 'New Folder',
          icon: <FolderPlus size={14} />,
          onClick: () => {
            callbacks.onCreateFolder?.()
            callbacks.onClose?.()
          }
        },
        { type: 'divider' },
        sortSubmenuOption,
        { type: 'divider' },
        {
          label: 'Rename',
          shortcut: 'Ctrl+R',
          icon: <Edit2 size={14} />,
          onClick: () => {
            callbacks.onRename?.()
            callbacks.onClose?.()
          }
        },
        {
          label: 'Copy',
          shortcut: 'Ctrl+C',
          icon: <Copy size={14} />,
          onClick: handleCopy
        },
        {
          label: 'Paste',
          shortcut: 'Ctrl+V',
          icon: <Clipboard size={14} />,
          disabled: !clipboard,
          onClick: handlePaste
        },
        { type: 'divider' },
        {
          label: 'Reveal in File Explorer',
          shortcut: 'Ctrl+Shift+E',
          icon: <FolderOpen size={14} />,
          onClick: () => {
            const api = (window as any).api
            if (api?.openVaultFolder) {
              api.openVaultFolder(item)
            }
            callbacks.onClose?.()
          }
        },
        {
          label: 'Summary',
          icon: <Sparkles size={14} className="text-primary" />,
          onClick: () => {
            callbacks.onSummary?.()
            callbacks.onClose?.()
          }
        },
        { type: 'divider' },
        colorPickerOption,
        {
          label: 'Export',
          icon: <Download size={14} />,
          onClick: () => {
            callbacks.onExport?.()
            callbacks.onClose?.()
          }
        },
        {
          label: 'Import',
          icon: <Upload size={14} />,
          onClick: () => {
            if (callbacks.onImport) {
              callbacks.onImport()
            } else {
              handleDefaultImport()
            }
          }
        },
        { type: 'divider' },
        {
          label: callbacks.deleteLabel || 'Delete',
          shortcut: 'Ctrl+Shift+D',
          icon: <Trash2 size={14} />,
          danger: true,
          onClick: () => {
            callbacks.onDelete?.()
            callbacks.onClose?.()
          }
        }
      ]
    }

    // ── Body / Root Background Menu ─────────────────────────────────────────
    if (effectiveType === 'body') {
      return [
        {
          label: 'New Note',
          shortcut: 'Ctrl+N',
          icon: <FilePlus size={14} />,
          onClick: () => {
            callbacks.onCreateNote?.()
            callbacks.onClose?.()
          }
        },
        {
          label: 'New Folder',
          icon: <FolderPlus size={14} />,
          onClick: () => {
            callbacks.onCreateFolder?.()
            callbacks.onClose?.()
          }
        },
        { type: 'divider' },
        sortSubmenuOption,
        { type: 'divider' },
        {
          label: 'Paste',
          shortcut: 'Ctrl+V',
          icon: <Clipboard size={14} />,
          disabled: !clipboard,
          onClick: handlePaste
        },
        { type: 'divider' },
        {
          label: 'Reveal in File Explorer',
          shortcut: 'Ctrl+Shift+E',
          icon: <FolderOpen size={14} />,
          onClick: () => {
            const api = (window as any).api
            if (api?.openVaultFolder) {
              api.openVaultFolder(undefined)
            }
            callbacks.onClose?.()
          }
        },
        { type: 'divider' },
        {
          label: 'Import',
          icon: <Upload size={14} />,
          onClick: () => {
            if (callbacks.onImport) {
              callbacks.onImport()
            } else {
              handleDefaultImport()
            }
          }
        }
      ]
    }

    return []
  }, [
    effectiveType,
    item,
    clipboard,
    handleCopy,
    handleCut,
    handlePaste,
    handleDefaultImport,
    callbacks,
    colorPickerOption,
    sortSubmenuOption,
    googleUser
  ])

  return options
}

export default useContextMenu
