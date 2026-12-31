/**
 * useImageActions.tsx
 *
 * Encapsulates media actions (copy Markdown, delete batch, import, insert into editor,
 * open image/video lightbox) and context menu option generation for ImagesSection.
 */
import React, { useCallback, useMemo } from 'react'
import { Copy, Eye, Folder, FolderPlus, Pencil, Plus, RefreshCw, Trash2, Upload, X } from 'lucide-react'
import {
  getCachedAssetUrl,
  invalidateAssetCache,
  markAssetDeleted,
  resolveLocalAssetUrl
} from '../../media/hooks/imageExtension'
import { openImageLightbox } from '../../../core/mermaid/imageLightbox'
import { openVideoLightbox } from '../../media/videos/videoLightbox'
import { useSettingsStore } from '../../../core/store/SettingStore'
import { requestConfirm } from '../../modals/Confirm'
import type { ContextMenuOption } from '../../modals/ContextMenu'
import {
  IMAGE_EXT_RE,
  VIDEO_EXT_RE,
  assignImagesToFolder,
  deleteImageFolder,
  getFolderForImage,
  removeImagesFromAllFolders,
  type ImageFolderMap,
  type WorkspaceImageItem
} from '../utils/imageCollections'
import type { ImagesContextMenuState } from './imagesSectionTypes'

export interface UseImageActionsParams {
  items: WorkspaceImageItem[]
  setItems: React.Dispatch<React.SetStateAction<WorkspaceImageItem[]>>
  displayedItems: WorkspaceImageItem[]
  folders: ImageFolderMap
  persistFolders: (next: ImageFolderMap) => void
  assetNames: Record<string, string>
  persistAssetName: (relPath: string, rawName: string) => void
  selectedPaths: Set<string>
  setSelectedPaths: React.Dispatch<React.SetStateAction<Set<string>>>
  setMultiSelectActive: React.Dispatch<React.SetStateAction<boolean>>
  activeAlbum: string | null
  setActiveAlbum: React.Dispatch<React.SetStateAction<string | null>>
  albumNames: string[]
  reorderByPaths: (fromRelPath: string, toRelPath: string) => void
  refresh: () => Promise<void>
  contextMenu: ImagesContextMenuState | null
  setRenamingAlbum: React.Dispatch<React.SetStateAction<string | null>>
  setRenamingAssetPath: React.Dispatch<React.SetStateAction<string | null>>
  setIsCreatingAlbum: React.Dispatch<React.SetStateAction<boolean>>
}

export function useImageActions({
  items,
  setItems,
  displayedItems,
  folders,
  persistFolders,
  assetNames,
  persistAssetName,
  selectedPaths,
  setSelectedPaths,
  setMultiSelectActive,
  activeAlbum,
  setActiveAlbum,
  albumNames,
  reorderByPaths,
  refresh,
  contextMenu,
  setRenamingAlbum,
  setRenamingAssetPath,
  setIsCreatingAlbum
}: UseImageActionsParams) {
  const handleCopyMarkdown = useCallback((e: React.MouseEvent, item: WorkspaceImageItem) => {
    e.stopPropagation()
    void navigator.clipboard?.writeText(`![${item.alt}](${item.relPath})`).then(() => {
      window.dispatchEvent(
        new CustomEvent('show-toast', {
          detail: { message: 'Image Markdown copied', type: 'success', duration: 1500 }
        })
      )
    })
  }, [])

  const deleteAssetsBatch = useCallback(
    async (targets: WorkspaceImageItem[]) => {
      if (targets.length === 0) return
      const api = (window as unknown as { api?: { deleteAsset?: (p: string) => Promise<void> } }).api
      if (!api?.deleteAsset) return
      const label =
        targets.length === 1 ? `"${targets[0].name}"` : `${targets.length} selected items`
      const confirmed = await requestConfirm({
        title: `Delete ${targets.length === 1 ? 'image' : `${targets.length} images`} permanently?`,
        message: `This will permanently delete ${label} from your workspace assets and remove ${targets.length === 1 ? 'it' : 'them'} from open notes.`,
        confirmText: 'Delete',
        cancelText: 'Cancel',
        danger: true
      })
      if (!confirmed) return
      const deletedPaths: string[] = []
      for (const item of targets) {
        try {
          await api.deleteAsset(item.relPath)
          markAssetDeleted(item.relPath)
          deletedPaths.push(item.relPath)
        } catch {
          // Continue deleting remaining items
        }
      }
      if (deletedPaths.length === 0) return
      const deletedSet = new Set(deletedPaths)
      setItems((prev) => prev.filter((x) => !deletedSet.has(x.relPath)))
      const savedOrder = useSettingsStore.getState().settings?.imageOrder
      if (Array.isArray(savedOrder)) {
        void useSettingsStore
          .getState()
          .updateSettings({ imageOrder: savedOrder.filter((p) => !deletedSet.has(p)) })
      }
      persistFolders(removeImagesFromAllFolders(folders, deletedPaths))
      setSelectedPaths((prev) => {
        const next = new Set(prev)
        deletedPaths.forEach((p) => next.delete(p))
        return next
      })
    },
    [folders, persistFolders, setItems, setSelectedPaths]
  )

  const handleDeleteAsset = useCallback(
    (e: React.MouseEvent, item: WorkspaceImageItem) => {
      e.stopPropagation()
      void deleteAssetsBatch([item])
    },
    [deleteAssetsBatch]
  )

  const handleImportImages = useCallback(
    async (e: React.MouseEvent) => {
      e.stopPropagation()
      const api = (
        window as unknown as {
          api?: {
            pickImportFilesDialog?: () => Promise<string[]>
            saveImageFromPath?: (p: string) => Promise<string>
            importExternalPaths?: (paths: string[], target?: string) => Promise<unknown>
          }
        }
      ).api
      if (!api?.pickImportFilesDialog) return
      try {
        const picked = (await api.pickImportFilesDialog()) || []
        const imgPaths = picked.filter((p) => IMAGE_EXT_RE.test(p))
        if (imgPaths.length === 0) return
        const addedRelPaths: string[] = []
        if (api.saveImageFromPath) {
          for (const p of imgPaths) {
            try {
              const rel = await api.saveImageFromPath(p)
              if (rel) {
                invalidateAssetCache(rel)
                addedRelPaths.push(rel)
              }
            } catch {
              // Skip unreadable file
            }
          }
        } else if (api.importExternalPaths) {
          await api.importExternalPaths(imgPaths, '')
        }
        if (addedRelPaths.length > 0 && activeAlbum) {
          persistFolders(assignImagesToFolder(folders, activeAlbum, addedRelPaths))
        }
        if (addedRelPaths.length > 0) {
          window.dispatchEvent(new CustomEvent('lumina-assets-updated'))
          window.dispatchEvent(
            new CustomEvent('show-toast', {
              detail: {
                message: `Imported ${addedRelPaths.length} item${addedRelPaths.length === 1 ? '' : 's'}`,
                type: 'success',
                duration: 1800
              }
            })
          )
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err || 'Failed to import image')
        window.dispatchEvent(
          new CustomEvent('show-toast', { detail: { message: msg, type: 'error', duration: 2600 } })
        )
      }
    },
    [activeAlbum, folders, persistFolders]
  )

  const handleInsertIntoEditor = useCallback(
    (item: WorkspaceImageItem, clientX?: number, clientY?: number) => {
      const customName = assetNames[item.relPath]
      window.dispatchEvent(
        new CustomEvent('lumina-insert-image', {
          detail: {
            relPath: item.relPath,
            alt: customName || item.alt,
            ...(typeof clientX === 'number' && typeof clientY === 'number'
              ? { clientX, clientY }
              : {})
          }
        })
      )
    },
    [assetNames]
  )

  const handleInsertGroupIntoEditor = useCallback(
    (batchItems: WorkspaceImageItem[], clientX?: number, clientY?: number) => {
      if (batchItems.length === 0) return
      if (batchItems.length === 1) {
        handleInsertIntoEditor(batchItems[0], clientX, clientY)
        return
      }
      window.dispatchEvent(
        new CustomEvent('lumina-insert-image-group', {
          detail: {
            items: batchItems.map((it) => ({
              relPath: it.relPath,
              alt: assetNames[it.relPath] || it.alt
            })),
            ...(typeof clientX === 'number' && typeof clientY === 'number'
              ? { clientX, clientY }
              : {})
          }
        })
      )
    },
    [assetNames, handleInsertIntoEditor]
  )

  const handleOpenLightbox = useCallback(
    (index: number) => {
      const snapshot = displayedItems.slice()
      const target = snapshot[index]
      if (!target) return

      if (VIDEO_EXT_RE.test(target.relPath)) {
        const title = assetNames[target.relPath] || target.alt || target.name
        const opts = {
          title,
          onRename: (nextTitle: string) => persistAssetName(target.relPath, nextTitle)
        }
        const cached = getCachedAssetUrl(target.relPath)
        if (cached) {
          openVideoLightbox(cached, opts)
        } else {
          void resolveLocalAssetUrl(target.relPath).then((resolved) => {
            if (resolved) openVideoLightbox(resolved, opts)
          })
        }
        return
      }

      const imageSnapshot = snapshot.filter((it) => !VIDEO_EXT_RE.test(it.relPath))
      const imgIndex = imageSnapshot.findIndex((it) => it.relPath === target.relPath)
      if (imgIndex === -1) return
      const initialSrc = getCachedAssetUrl(target.relPath) || ''
      const lightboxItems = imageSnapshot.map((it) => ({
        src: getCachedAssetUrl(it.relPath) || '',
        title: assetNames[it.relPath] || it.alt || it.name,
        onRename: (nextTitle: string) => persistAssetName(it.relPath, nextTitle),
        resolveSrc: () => resolveLocalAssetUrl(it.relPath)
      }))
      openImageLightbox(initialSrc, {
        title: assetNames[target.relPath] || target.alt || target.name,
        items: lightboxItems,
        initialIndex: imgIndex,
        onReorder: (fromIdx, toIdx) => {
          const fromItem = imageSnapshot[fromIdx]
          const toItem = imageSnapshot[toIdx]
          if (!fromItem || !toItem) return
          const [moved] = imageSnapshot.splice(fromIdx, 1)
          imageSnapshot.splice(toIdx, 0, moved)
          reorderByPaths(fromItem.relPath, toItem.relPath)
        }
      })
    },
    [assetNames, displayedItems, persistAssetName, reorderByPaths]
  )

  const contextMenuOptions = useMemo<ContextMenuOption[]>(() => {
    if (!contextMenu) return []
    if (contextMenu.albumName) {
      const aName = contextMenu.albumName
      const albumImgs = items.filter((it) => (folders[aName] || []).includes(it.relPath))
      return [
        {
          id: 'album-rename',
          label: 'Rename Album',
          icon: <Pencil size={13} />,
          onClick: () => setRenamingAlbum(aName)
        },
        ...(albumImgs.length > 0
          ? [
              {
                id: 'album-insert-all',
                label:
                  albumImgs.length >= 2
                    ? `Insert as Carousel (${albumImgs.length})`
                    : 'Insert into Note',
                icon: <Plus size={14} />,
                onClick: () => handleInsertGroupIntoEditor(albumImgs)
              }
            ]
          : []),
        { id: 'album-div', type: 'divider' },
        {
          id: 'album-delete',
          label: 'Delete Album (keeps images)',
          icon: <Trash2 size={14} />,
          danger: true,
          onClick: () => {
            persistFolders(deleteImageFolder(folders, aName))
            if (activeAlbum === aName) setActiveAlbum(null)
          }
        }
      ]
    }
    if (contextMenu.item) {
      const targetItem = contextMenu.item
      const targetIndex = contextMenu.index ?? 0
      const isBulkTarget = selectedPaths.has(targetItem.relPath) && selectedPaths.size > 1
      const batchItems = isBulkTarget
        ? items.filter((it) => selectedPaths.has(it.relPath))
        : [targetItem]
      const batchPaths = batchItems.map((it) => it.relPath)
      const countTag = isBulkTarget ? ` (${batchItems.length})` : ''
      const currentAlbum = !isBulkTarget
        ? getFolderForImage(folders, targetItem.relPath)
        : activeAlbum
      const moveOpts: ContextMenuOption[] = albumNames.map((an) => ({
        id: `move-${an}`,
        label:
          !isBulkTarget && currentAlbum === an ? `In "${an}" ✓` : `Move${countTag} to "${an}"`,
        icon: <Folder size={13} />,
        onClick: () => {
          persistFolders(assignImagesToFolder(folders, an, batchPaths))
          if (isBulkTarget) {
            setSelectedPaths(new Set())
            setMultiSelectActive(false)
          }
        }
      }))
      return [
        {
          id: 'img-insert',
          label: isBulkTarget ? `Insert as Carousel (${batchItems.length})` : 'Insert into Note',
          icon: <Plus size={14} />,
          onClick: () => {
            handleInsertGroupIntoEditor(batchItems)
            if (isBulkTarget) {
              setSelectedPaths(new Set())
              setMultiSelectActive(false)
            }
          }
        },
        ...(!isBulkTarget
          ? [
              {
                id: 'img-preview',
                label: VIDEO_EXT_RE.test(targetItem.relPath) ? 'Play Video' : 'Quick Preview',
                icon: <Eye size={14} />,
                onClick: () => handleOpenLightbox(targetIndex)
              },
              {
                id: 'img-rename',
                label: 'Rename',
                icon: <Pencil size={13} />,
                onClick: () => setRenamingAssetPath(targetItem.relPath)
              },
              {
                id: 'img-copy-md',
                label: 'Copy Markdown',
                icon: <Copy size={14} />,
                onClick: () =>
                  handleCopyMarkdown({ stopPropagation: () => {} } as React.MouseEvent, targetItem)
              }
            ]
          : []),
        ...(moveOpts.length > 0 ? [{ id: 'img-div-m', type: 'divider' as const }, ...moveOpts] : []),
        ...(currentAlbum
          ? [
              {
                id: 'img-unfile',
                label: `Remove${countTag} from "${currentAlbum}"`,
                icon: <X size={13} />,
                onClick: () => {
                  persistFolders(removeImagesFromAllFolders(folders, batchPaths))
                  if (isBulkTarget) {
                    setSelectedPaths(new Set())
                    setMultiSelectActive(false)
                  }
                }
              }
            ]
          : []),
        { id: 'img-div', type: 'divider' },
        {
          id: 'img-delete',
          label: `Delete${countTag} Permanently`,
          icon: <Trash2 size={14} />,
          danger: true,
          onClick: () => void deleteAssetsBatch(batchItems)
        }
      ]
    }
    return [
      {
        id: 'img-new-album',
        label: 'New Album…',
        icon: <FolderPlus size={14} />,
        onClick: () => {
          setActiveAlbum(null)
          setIsCreatingAlbum(true)
        }
      },
      {
        id: 'img-import',
        label: 'Import Images…',
        icon: <Upload size={14} />,
        onClick: () => void handleImportImages({ stopPropagation: () => {} } as React.MouseEvent)
      },
      {
        id: 'img-refresh',
        label: 'Refresh',
        icon: <RefreshCw size={14} />,
        onClick: () => void refresh()
      }
    ]
  }, [
    contextMenu,
    items,
    folders,
    albumNames,
    activeAlbum,
    selectedPaths,
    persistFolders,
    setSelectedPaths,
    setMultiSelectActive,
    setActiveAlbum,
    setRenamingAlbum,
    setRenamingAssetPath,
    setIsCreatingAlbum,
    handleInsertGroupIntoEditor,
    handleOpenLightbox,
    handleCopyMarkdown,
    deleteAssetsBatch,
    handleImportImages,
    refresh
  ])

  return {
    handleCopyMarkdown,
    deleteAssetsBatch,
    handleDeleteAsset,
    handleImportImages,
    handleInsertIntoEditor,
    handleInsertGroupIntoEditor,
    handleOpenLightbox,
    contextMenuOptions
  }
}
