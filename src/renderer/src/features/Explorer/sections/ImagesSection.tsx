/**
 * Project Structure Standard: features/Explorer/sections/ImagesSection.tsx
 * Option A — Apple Photos / Eagle-inspired Visual Album Cards + Drill-In Sidebar Gallery.
 * Root view shows visual 2x2 collage Album Cards above loose images (zero filter pill clutter).
 * Clicking an album drills into a clean `<- Back  Album` view; dragging images onto an album
 * card files them inside without ever breaking Markdown links.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowLeft,
  Copy,
  Eye,
  Folder,
  FolderPlus,
  Grid2x2,
  Grid3x3,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X
} from 'lucide-react'
import { invoke } from '@tauri-apps/api/core'
import {
  DndContext,
  DragOverlay,
  MeasuringStrategy,
  PointerSensor,
  closestCenter,
  pointerWithin,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent
} from '@dnd-kit/core'
import { SortableContext, rectSortingStrategy } from '@dnd-kit/sortable'
import {
  getCachedAssetUrl,
  invalidateAssetCache,
  markAssetDeleted,
  reconcileWorkspaceAssets,
  resolveLocalAssetUrl
} from '../../media/hooks/imageExtension'
import {
  clearEditorDropIndicator,
  updateEditorDropIndicator
} from '../../media/hooks/editorDropIndicator'
import { openImageLightbox } from '../../../core/mermaid/imageLightbox'
import { openVideoLightbox } from '../../media/videos/videoLightbox'
import { useI18n } from '../../../core/i18n'
import { useSettingsStore } from '../../../core/store/SettingStore'
import { requestConfirm } from '../../modals/Confirm'
import ContextMenu, { type ContextMenuOption } from '../../modals/ContextMenu'
import { ImageThumb, SortableImageCard } from './ImageCard'
import { AlbumCard, NewAlbumCard } from './AlbumCard'
import { ImagesBulkBar } from './ImagesBulkBar'
import {
  IMAGE_EXT_RE,
  VIDEO_EXT_RE,
  applySavedImageOrder,
  assignImagesToFolder,
  createImageFolder,
  deleteImageFolder,
  getFiledPathSet,
  getFolderForImage,
  normalizeImageFolders,
  removeImagesFromAllFolders,
  renameImageFolder,
  reorderByRelPath,
  toImageItem,
  type ImageFolderMap,
  type WorkspaceImageItem
} from '../utils/imageCollections'
import '../css/imagesSection.css'

const PAGE_SIZE = 60
const DND_MEASURING_CONFIG = { droppable: { strategy: MeasuringStrategy.Always } }

export interface ImagesSectionProps {
  fullHeight?: boolean
  onCountChange?: (count: number) => void
  onClearRootFocus?: () => void
}

export const ImagesSection: React.FC<ImagesSectionProps> = React.memo(
  ({ fullHeight = true, onCountChange, onClearRootFocus }) => {
    const { t } = useI18n()
    const [items, setItems] = useState<WorkspaceImageItem[]>([])
    const [selectedPaths, setSelectedPaths] = useState<Set<string>>(() => new Set())
    const [multiSelectActive, setMultiSelectActive] = useState(false)
    const lastSelectedIdxRef = useRef<number | null>(null)
    const [activeAlbum, setActiveAlbum] = useState<string | null>(null)
    const [searchOpen, setSearchOpen] = useState(false)
    const [searchQuery, setSearchQuery] = useState('')
    const [folders, setFolders] = useState<ImageFolderMap>(() =>
      normalizeImageFolders(useSettingsStore.getState().settings?.imageFolders)
    )
    const [assetNames, setAssetNames] = useState<Record<string, string>>(
      () => useSettingsStore.getState().settings?.assetNames || {}
    )
    const [renamingAssetPath, setRenamingAssetPath] = useState<string | null>(null)
    const [gridCols, setGridCols] = useState<2 | 3>(() =>
      useSettingsStore.getState().settings?.imageGridColumns === 3 ? 3 : 2
    )
    const [isCreatingAlbum, setIsCreatingAlbum] = useState(false)
    const [renamingAlbum, setRenamingAlbum] = useState<string | null>(null)
    const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE)
    const [activeId, setActiveId] = useState<string | null>(null)
    const [activeCardWidth, setActiveCardWidth] = useState<number | null>(null)
    const [contextMenu, setContextMenu] = useState<{
      x: number
      y: number
      item?: WorkspaceImageItem
      index?: number
      albumName?: string
    } | null>(null)

    const pointerPosRef = useRef<{ x: number; y: number } | null>(null)
    const listRef = useRef<HTMLDivElement | null>(null)
    const sentinelRef = useRef<HTMLDivElement | null>(null)
    const activeGridTargetRef = useRef<HTMLElement | null>(null)
    const activeGroupTargetRef = useRef<HTMLElement | null>(null)
    const activeAlbumTargetRef = useRef<HTMLElement | null>(null)

    const persistFolders = useCallback((next: ImageFolderMap) => {
      setFolders(next)
      void useSettingsStore.getState().updateSettings({ imageFolders: next })
    }, [])

    const persistAssetName = useCallback((relPath: string, rawName: string) => {
      const trimmed = rawName.trim()
      setAssetNames((prev) => {
        const next = { ...prev }
        if (trimmed) next[relPath] = trimmed
        else delete next[relPath]
        void useSettingsStore.getState().updateSettings({ assetNames: next })
        return next
      })
    }, [])

    const persistOrder = useCallback((nextItems: WorkspaceImageItem[]) => {
      void useSettingsStore
        .getState()
        .updateSettings({ imageOrder: nextItems.map((it) => it.relPath) })
    }, [])

    const reorderByPaths = useCallback(
      (fromRelPath: string, toRelPath: string) => {
        setItems((prev) => {
          const next = reorderByRelPath(prev, fromRelPath, toRelPath)
          if (next !== prev) persistOrder(next)
          return next
        })
      },
      [persistOrder]
    )

    const sidebarCollisionDetection = useCallback<CollisionDetection>((args) => {
      const listEl = listRef.current
      const coords = args.pointerCoordinates
      if (listEl && coords) {
        const r = listEl.getBoundingClientRect()
        if (coords.x < r.left || coords.x > r.right || coords.y < r.top || coords.y > r.bottom) {
          return []
        }
      }
      const within = pointerWithin(args)
      return within.length > 0 ? within : closestCenter(args)
    }, [])

    const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))

    useEffect(() => {
      onCountChange?.(items.length)
    }, [items.length, onCountChange])

    const refresh = useCallback(async () => {
      const isTauri = Boolean(
        (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__
      )
      if (!isTauri) return
      try {
        const files = await invoke<string[]>('list_workspace_files')
        const raw = (files || [])
          .map(toImageItem)
          .filter((item): item is WorkspaceImageItem => item !== null)
        const savedOrder = useSettingsStore.getState().settings?.imageOrder
        const next = applySavedImageOrder(raw, savedOrder)
        setItems(next)
        reconcileWorkspaceAssets(next.map((it) => it.relPath))
      } catch {
        // Keep previous list on transient error
      }
    }, [])

    useEffect(() => {
      void refresh()
      const onAssetsUpdated = (e: Event) => {
        const existingAssets = (e as CustomEvent<{ existingAssets?: string[] }>)?.detail?.existingAssets
        if (Array.isArray(existingAssets)) reconcileWorkspaceAssets(existingAssets)
        void refresh()
      }
      const onWindowFocus = () => void refresh()
      window.addEventListener('lumina-assets-updated', onAssetsUpdated)
      window.addEventListener('workspace-switched', onAssetsUpdated)
      window.addEventListener('focus', onWindowFocus)
      return () => {
        window.removeEventListener('lumina-assets-updated', onAssetsUpdated)
        window.removeEventListener('workspace-switched', onAssetsUpdated)
        window.removeEventListener('focus', onWindowFocus)
      }
    }, [refresh])

    useEffect(() => {
      return useSettingsStore.subscribe((state) => {
        const nextFolders = normalizeImageFolders(state.settings?.imageFolders)
        setFolders((prev) =>
          JSON.stringify(prev) === JSON.stringify(nextFolders) ? prev : nextFolders
        )
      })
    }, [])

    const existingSet = useMemo(() => new Set(items.map((it) => it.relPath)), [items])
    const albumNames = useMemo(() => Object.keys(folders), [folders])

    // Live per-album existing paths (preserves user's custom imageOrder)
    const albumEntries = useMemo(() => {
      const byPath = new Map(items.map((it) => [it.relPath, it]))
      return albumNames.map((name) => {
        const validPaths = (folders[name] || []).filter((p) => existingSet.has(p))
        const ordered = items.filter((it) => validPaths.includes(it.relPath)).map((it) => it.relPath)
        const paths = ordered.length > 0 ? ordered : validPaths.filter((p) => byPath.has(p))
        return { name, paths, count: paths.length }
      })
    }, [albumNames, folders, existingSet, items])

    // Images shown in the grid:
    // - Searching: searches across ALL media (including inside albums)
    // - Inside an album: shows only that album's images
    // - At Root: shows loose images not filed inside an album
    const displayedItems = useMemo(() => {
      const q = searchQuery.trim().toLowerCase()
      if (q) {
        return items.filter(
          (it) => it.name.toLowerCase().includes(q) || it.alt.toLowerCase().includes(q)
        )
      }
      if (activeAlbum) {
        const set = new Set(folders[activeAlbum] || [])
        return items.filter((it) => set.has(it.relPath))
      }
      const filed = getFiledPathSet(folders)
      return items.filter((it) => !filed.has(it.relPath))
    }, [items, activeAlbum, folders, searchQuery])

    useEffect(() => {
      setVisibleLimit(PAGE_SIZE)
      setSelectedPaths(new Set())
      setMultiSelectActive(false)
      lastSelectedIdxRef.current = null
    }, [activeAlbum, searchQuery])

    useEffect(() => {
      if (!multiSelectActive && selectedPaths.size === 0) return
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          setSelectedPaths(new Set())
          setMultiSelectActive(false)
          lastSelectedIdxRef.current = null
        }
      }
      window.addEventListener('keydown', onKey)
      return () => window.removeEventListener('keydown', onKey)
    }, [multiSelectActive, selectedPaths.size])

    const visibleItems = useMemo(
      () => displayedItems.slice(0, visibleLimit),
      [displayedItems, visibleLimit]
    )
    const hasMore = visibleLimit < displayedItems.length

    useEffect(() => {
      if (!hasMore || !sentinelRef.current || typeof IntersectionObserver === 'undefined') return
      const obs = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            setVisibleLimit((prev) => Math.min(displayedItems.length, prev + PAGE_SIZE))
          }
        },
        { root: listRef.current, rootMargin: '200px' }
      )
      obs.observe(sentinelRef.current)
      return () => obs.disconnect()
    }, [hasMore, displayedItems.length])

    // Pointer tracking during drag: album card / back button / editor grid / editor carousel / editor text
    useEffect(() => {
      if (!activeId) return

      const clearTargets = () => {
        activeGridTargetRef.current?.classList.remove('is-grid-drop-target')
        activeGridTargetRef.current = null
        activeGroupTargetRef.current?.classList.remove('is-drop-target')
        activeGroupTargetRef.current = null
        activeAlbumTargetRef.current?.classList.remove('is-album-drop-target')
        activeAlbumTargetRef.current = null
        clearEditorDropIndicator()
      }

      const onPointerMove = (ev: PointerEvent) => {
        pointerPosRef.current = { x: ev.clientX, y: ev.clientY }
        clearTargets()
        const hit = document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null

        const albumDrop = hit?.closest('[data-image-album-drop]') as HTMLElement | null
        if (albumDrop) {
          activeAlbumTargetRef.current = albumDrop
          albumDrop.classList.add('is-album-drop-target')
          return
        }

        const isDraggingVideo = VIDEO_EXT_RE.test(activeId)
        if (isDraggingVideo) {
          const vGridEl = hit?.closest('.cm-video-grid') as HTMLElement | null
          if (vGridEl) {
            activeGridTargetRef.current = vGridEl
            vGridEl.classList.add('is-grid-drop-target')
            return
          }
          const vGroup = hit?.closest(
            '.cm-video-card:not(.cm-video-carousel-card), .cm-video-carousel-wrapper'
          ) as HTMLElement | null
          if (vGroup) {
            activeGroupTargetRef.current = vGroup
            vGroup.classList.add('is-drop-target')
            return
          }
        } else {
          const gridEl = hit?.closest('.cm-image-grid') as HTMLElement | null
          if (gridEl) {
            activeGridTargetRef.current = gridEl
            gridEl.classList.add('is-grid-drop-target')
            return
          }
          const groupTarget = hit?.closest(
            '.cm-image-card, .cm-image-carousel-wrapper'
          ) as HTMLElement | null
          if (groupTarget) {
            activeGroupTargetRef.current = groupTarget
            groupTarget.classList.add('is-drop-target')
            return
          }
        }

        const editorEl = hit?.closest('.cm-editor, .editor-scroller') as HTMLElement | null
        if (editorEl) {
          const dropLabel = isDraggingVideo
            ? 'Drop video here'
            : /\.gif$/i.test(activeId)
              ? 'Drop GIF here'
              : 'Drop image here'
          updateEditorDropIndicator(editorEl, ev.clientY, dropLabel)
        }
      }
      window.addEventListener('pointermove', onPointerMove, { passive: true })
      return () => {
        window.removeEventListener('pointermove', onPointerMove)
        clearTargets()
      }
    }, [activeId])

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
        const label = targets.length === 1 ? `"${targets[0].name}"` : `${targets.length} selected items`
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
      [folders, persistFolders]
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
        const api = (window as unknown as {
          api?: {
            pickImportFilesDialog?: () => Promise<string[]>
            saveImageFromPath?: (p: string) => Promise<string>
            importExternalPaths?: (paths: string[], target?: string) => Promise<unknown>
          }
        }).api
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

    const applySelectionToggle = useCallback(
      (e: React.MouseEvent, item: WorkspaceImageItem, index: number) => {
        onClearRootFocus?.()
        if (e.shiftKey && lastSelectedIdxRef.current !== null) {
          const start = Math.min(lastSelectedIdxRef.current, index)
          const end = Math.max(lastSelectedIdxRef.current, index)
          const rangePaths = displayedItems.slice(start, end + 1).map((it) => it.relPath)
          setSelectedPaths((prev) => {
            const next = new Set(prev)
            rangePaths.forEach((p) => next.add(p))
            return next
          })
          setMultiSelectActive(true)
          return
        }
        lastSelectedIdxRef.current = index
        setSelectedPaths((prev) => {
          const next = new Set(prev)
          if (next.has(item.relPath)) next.delete(item.relPath)
          else next.add(item.relPath)
          setMultiSelectActive(next.size > 0)
          return next
        })
      },
      [displayedItems, onClearRootFocus]
    )

    const handleCardClick = useCallback(
      (e: React.MouseEvent, item: WorkspaceImageItem, index: number) => {
        onClearRootFocus?.()
        if (e.ctrlKey || e.metaKey || e.shiftKey || multiSelectActive) {
          applySelectionToggle(e, item, index)
          return
        }
        lastSelectedIdxRef.current = index
        setSelectedPaths(new Set([item.relPath]))
        handleInsertIntoEditor(item)
      },
      [applySelectionToggle, handleInsertIntoEditor, multiSelectActive, onClearRootFocus]
    )

    const handleDragStart = useCallback((event: DragStartEvent) => {
      setActiveId(String(event.active.id))
      const w = event.active.rect.current.initial?.width
      setActiveCardWidth(typeof w === 'number' && w > 20 ? w : null)
    }, [])

    const handleDragEnd = useCallback(
      (event: DragEndEvent) => {
        const draggedId = String(event.active.id)
        const draggedItem = items.find((it) => it.relPath === draggedId)
        const lastPos = pointerPosRef.current
        setActiveId(null)
        setActiveCardWidth(null)
        pointerPosRef.current = null

        if (draggedItem && lastPos) {
          const hit = document.elementFromPoint(lastPos.x, lastPos.y) as HTMLElement | null

          // 1. Dropped onto an Album Card or `<- Back` button
          const albumDrop = hit?.closest('[data-image-album-drop]') as HTMLElement | null
          if (albumDrop) {
            const target = albumDrop.dataset.imageAlbumDrop || ''
            const batch = selectedPaths.has(draggedId) ? Array.from(selectedPaths) : [draggedId]
            if (target === '__root__') {
              persistFolders(removeImagesFromAllFolders(folders, batch))
              setSelectedPaths(new Set())
              setMultiSelectActive(false)
              window.dispatchEvent(
                new CustomEvent('show-toast', {
                  detail: { message: `Moved ${batch.length} item${batch.length === 1 ? '' : 's'} out of album`, type: 'success', duration: 1500 }
                })
              )
            } else if (target) {
              persistFolders(assignImagesToFolder(folders, target, batch))
              setSelectedPaths(new Set())
              setMultiSelectActive(false)
              window.dispatchEvent(
                new CustomEvent('show-toast', {
                  detail: { message: `Moved ${batch.length} item${batch.length === 1 ? '' : 's'} to "${target}"`, type: 'success', duration: 1500 }
                })
              )
            }
            return
          }

          // 2. Dropped into editor grid / carousel / card / text
          const isDraggingVideo = VIDEO_EXT_RE.test(draggedItem.relPath)
          if (isDraggingVideo) {
            const vGridEl = hit?.closest('.cm-video-grid') as HTMLElement | null
            if (vGridEl) {
              window.dispatchEvent(
                new CustomEvent('lumina-sidebar-video-group-drop', {
                  detail: { targetKind: 'grid', targetEl: vGridEl, relPath: draggedItem.relPath, alt: draggedItem.alt }
                })
              )
              return
            }
            const vGroup = hit?.closest('.cm-video-card:not(.cm-video-carousel-card), .cm-video-carousel-wrapper') as HTMLElement | null
            if (vGroup) {
              window.dispatchEvent(
                new CustomEvent('lumina-sidebar-video-group-drop', {
                  detail: { targetKind: 'video', targetEl: vGroup, relPath: draggedItem.relPath, alt: draggedItem.alt }
                })
              )
              return
            }
          } else {
            const gridEl = hit?.closest('.cm-image-grid') as HTMLElement | null
            if (gridEl) {
              gridEl.dispatchEvent(new CustomEvent('lumina-sidebar-image-drop', { detail: { relPath: draggedItem.relPath, alt: draggedItem.alt } }))
              return
            }
            const groupTarget = hit?.closest('.cm-image-card, .cm-image-carousel-wrapper') as HTMLElement | null
            if (groupTarget) {
              groupTarget.dispatchEvent(new CustomEvent('lumina-sidebar-image-group-drop', { detail: { relPath: draggedItem.relPath, alt: draggedItem.alt } }))
              return
            }
          }

          const editorHit = hit?.closest('.cm-editor, .editor-scroller')
          if (editorHit) {
            const batchItems =
              selectedPaths.has(draggedId) && selectedPaths.size > 1
                ? items.filter((it) => selectedPaths.has(it.relPath))
                : [draggedItem]
            handleInsertGroupIntoEditor(batchItems, lastPos.x, lastPos.y)
            if (batchItems.length > 1) {
              setSelectedPaths(new Set())
              setMultiSelectActive(false)
            }
            return
          }
        }

        // 3. Reorder inside current view using path-based reorder
        const { over } = event
        if (over && draggedId !== String(over.id)) {
          reorderByPaths(draggedId, String(over.id))
        }
      },
      [items, selectedPaths, folders, persistFolders, handleInsertGroupIntoEditor, reorderByPaths]
    )

    const handleOpenLightbox = useCallback(
      (index: number) => {
        const snapshot = displayedItems.slice()
        const target = snapshot[index]
        if (!target) return

        // Videos open in the borderless interactive Video Lightbox player with inline rename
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

        // Images open in the multi-image Lightbox (excluding videos so <img> never breaks on .mp4)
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

    const toggleGridCols = useCallback(() => {
      setGridCols((prev) => {
        const next = prev === 2 ? 3 : 2
        void useSettingsStore.getState().updateSettings({ imageGridColumns: next })
        return next
      })
    }, [])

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
        const currentAlbum = !isBulkTarget ? getFolderForImage(folders, targetItem.relPath) : activeAlbum
        const moveOpts: ContextMenuOption[] = albumNames.map((an) => ({
          id: `move-${an}`,
          label: !isBulkTarget && currentAlbum === an ? `In "${an}" ✓` : `Move${countTag} to "${an}"`,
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
                { id: 'img-copy-md', label: 'Copy Markdown', icon: <Copy size={14} />, onClick: () => handleCopyMarkdown({ stopPropagation: () => {} } as React.MouseEvent, targetItem) }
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
        { id: 'img-import', label: 'Import Images…', icon: <Upload size={14} />, onClick: () => void handleImportImages({ stopPropagation: () => {} } as React.MouseEvent) },
        { id: 'img-refresh', label: 'Refresh', icon: <RefreshCw size={14} />, onClick: () => void refresh() }
      ]
    }, [
      contextMenu,
      items,
      folders,
      albumNames,
      activeAlbum,
      selectedPaths,
      persistFolders,
      handleInsertGroupIntoEditor,
      handleOpenLightbox,
      handleCopyMarkdown,
      deleteAssetsBatch,
      handleImportImages,
      refresh
    ])

    const visibleIds = useMemo(() => visibleItems.map((it) => it.relPath), [visibleItems])
    const activeItem = useMemo(
      () => (activeId ? items.find((it) => it.relPath === activeId) || null : null),
      [activeId, items]
    )
    const selectedItems = useMemo(
      () => items.filter((it) => selectedPaths.has(it.relPath)),
      [items, selectedPaths]
    )
    const showAlbumsAtRoot = !activeAlbum && !searchQuery.trim() && (albumEntries.length > 0 || isCreatingAlbum)

    return (
      <div
        className={`explorer-images-section ${fullHeight ? 'is-full-height' : ''}`}
        onContextMenu={(e) => {
          if ((e.target as HTMLElement | null)?.closest('.explorer-image-card, .explorer-album-card')) return
          e.preventDefault()
          e.stopPropagation()
          setContextMenu({ x: e.clientX, y: e.clientY })
        }}
        onClick={(e) => {
          if (!(e.target as HTMLElement | null)?.closest('.explorer-image-card, .explorer-images-bulk-bar')) {
            setSelectedPaths(new Set())
            setMultiSelectActive(false)
          }
        }}
      >
        <div className="explorer-images-topbar">
          {activeAlbum ? (
            <button
              type="button"
              className="explorer-album-back-btn"
              data-image-album-drop="__root__"
              data-lumina-tooltip={t('explorer.backToAlbums')}
              onClick={() => setActiveAlbum(null)}
            >
              <ArrowLeft size={12} strokeWidth={2.2} />
              <span className="explorer-album-back-title">{activeAlbum}</span>
              <span className="explorer-album-back-count">{displayedItems.length}</span>
            </button>
          ) : (
            <span className="explorer-images-topbar-count">
              {items.length === 1
                ? t('explorer.itemCountSingle', { count: items.length })
                : t('explorer.itemCountPlural', { count: items.length })}
            </span>
          )}
          <div className="explorer-images-topbar-actions">
            <button
              type="button"
              className={`explorer-images-icon-btn ${searchOpen || searchQuery ? 'is-active' : ''}`}
              data-lumina-tooltip={t('explorer.searchAllMedia')}
              aria-label={t('explorer.searchAllMedia')}
              onClick={() => {
                setSearchOpen((v) => {
                  if (v) setSearchQuery('')
                  return !v
                })
              }}
            >
              <Search size={12} />
            </button>
            <button
              type="button"
              className="explorer-images-icon-btn"
              data-lumina-tooltip={gridCols === 2 ? t('explorer.compactGrid') : t('explorer.comfortableGrid')}
              aria-label={gridCols === 2 ? t('explorer.compactGrid') : t('explorer.comfortableGrid')}
              onClick={toggleGridCols}
            >
              {gridCols === 2 ? <Grid3x3 size={12} /> : <Grid2x2 size={12} />}
            </button>
            {!activeAlbum && (
              <button
                type="button"
                className="explorer-images-icon-btn"
                data-lumina-tooltip={t('explorer.newAlbum')}
                aria-label={t('explorer.newAlbum')}
                onClick={() => setIsCreatingAlbum(true)}
              >
                <FolderPlus size={12} />
              </button>
            )}
            <button
              type="button"
              className="explorer-images-import-btn"
              data-lumina-tooltip={
                activeAlbum ? t('explorer.importIntoAlbum', { album: activeAlbum }) : t('explorer.importImages')
              }
              aria-label={t('explorer.importImages')}
              onClick={(e) => void handleImportImages(e)}
            >
              <Plus size={11} strokeWidth={2.2} />
              <span>{t('explorer.import')}</span>
            </button>
          </div>
        </div>

        {(searchOpen || searchQuery) && (
          <div className="explorer-images-search-row">
            <div className="explorer-images-search-wrap">
              <Search size={11} className="explorer-images-search-icon" />
              <input
                type="text"
                autoFocus
                className="explorer-images-search-input"
                placeholder={t('explorer.searchAllMedia')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setSearchQuery('')
                    setSearchOpen(false)
                  }
                }}
              />
              {searchQuery && (
                <button
                  type="button"
                  className="explorer-images-search-clear"
                  aria-label="Clear search"
                  onClick={() => setSearchQuery('')}
                >
                  <X size={10} />
                </button>
              )}
            </div>
          </div>
        )}

        <div className="explorer-images-list" ref={listRef}>
          <DndContext
            sensors={sensors}
            measuring={DND_MEASURING_CONFIG}
            collisionDetection={sidebarCollisionDetection}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
            onDragCancel={() => {
              setActiveId(null)
              setActiveCardWidth(null)
              pointerPosRef.current = null
            }}
          >
            {showAlbumsAtRoot && (
              <>
                <div className="explorer-albums-grid">
                  {albumEntries.map((album) => (
                    <AlbumCard
                      key={album.name}
                      name={album.name}
                      previewPaths={album.paths}
                      count={album.count}
                      isRenaming={renamingAlbum === album.name}
                      onOpen={(name) => setActiveAlbum(name)}
                      onCommitRename={(oldName, newName) => {
                        persistFolders(renameImageFolder(folders, oldName, newName))
                        setRenamingAlbum(null)
                      }}
                      onCancelRename={() => setRenamingAlbum(null)}
                      onContextMenu={(e, name) => setContextMenu({ x: e.clientX, y: e.clientY, albumName: name })}
                    />
                  ))}
                  {isCreatingAlbum && (
                    <NewAlbumCard
                      onCreate={(name) => {
                        persistFolders(createImageFolder(folders, name))
                        setIsCreatingAlbum(false)
                      }}
                      onCancel={() => setIsCreatingAlbum(false)}
                    />
                  )}
                </div>
                {displayedItems.length > 0 && <div className="explorer-albums-divider" />}
              </>
            )}

            {displayedItems.length === 0 ? (
              !showAlbumsAtRoot && (
                <div className="explorer-section-empty">
                  {activeAlbum
                    ? 'Empty album · Drag images here or click Import'
                    : searchQuery.trim()
                      ? 'No matching media'
                      : 'No saved images yet'}
                </div>
              )
            ) : (
              <SortableContext items={visibleIds} strategy={rectSortingStrategy}>
                <div className={`explorer-images-grid ${gridCols === 3 ? 'cols-3' : ''}`}>
                  {visibleItems.map((item, idx) => (
                    <SortableImageCard
                      key={item.relPath}
                      item={item}
                      displayName={assetNames[item.relPath]}
                      index={idx}
                      isSelected={selectedPaths.has(item.relPath)}
                      isMultiSelectActive={multiSelectActive}
                      isRenaming={renamingAssetPath === item.relPath}
                      onCardClick={handleCardClick}
                      onToggleSelect={applySelectionToggle}
                      onOpenLightbox={handleOpenLightbox}
                      onCommitRename={(relPath, nextName) => {
                        persistAssetName(relPath, nextName)
                        setRenamingAssetPath(null)
                      }}
                      onCancelRename={() => setRenamingAssetPath(null)}
                      onCopyMarkdown={handleCopyMarkdown}
                      onDeleteAsset={handleDeleteAsset}
                      onContextMenu={(e, it, i) => setContextMenu({ x: e.clientX, y: e.clientY, item: it, index: i })}
                    />
                  ))}
                  {hasMore && (
                    <div ref={sentinelRef} className="explorer-images-load-more">
                      Showing {visibleItems.length} of {displayedItems.length}…
                    </div>
                  )}
                </div>
              </SortableContext>
            )}

            {typeof document !== 'undefined' &&
              createPortal(
                <DragOverlay zIndex={9999} dropAnimation={null} style={{ pointerEvents: 'none' }}>
                  {activeItem ? (
                    <div
                      className={`explorer-image-card explorer-image-drag-overlay ${
                        selectedPaths.has(activeItem.relPath) && selectedPaths.size > 1 ? 'is-multi-drag' : ''
                      }`}
                      style={activeCardWidth ? { width: `${activeCardWidth}px` } : undefined}
                    >
                      <div className="explorer-image-card-media">
                        <ImageThumb relPath={activeItem.relPath} />
                        {selectedPaths.has(activeItem.relPath) && selectedPaths.size > 1 && (
                          <span className="explorer-image-drag-count">{selectedPaths.size}</span>
                        )}
                      </div>
                    </div>
                  ) : null}
                </DragOverlay>,
                document.body
              )}
          </DndContext>
        </div>

        {(multiSelectActive || selectedItems.length >= 2) && selectedItems.length >= 1 && (
          <ImagesBulkBar
            selectedCount={selectedItems.length}
            totalVisibleCount={displayedItems.length}
            albumNames={albumNames}
            albumCounts={Object.fromEntries(albumEntries.map((a) => [a.name, a.count]))}
            activeAlbum={activeAlbum}
            insertLabel={selectedItems.length >= 2 ? 'Insert as Carousel' : 'Insert into Note'}
            onSelectAll={() => {
              setSelectedPaths(new Set(displayedItems.map((it) => it.relPath)))
              setMultiSelectActive(true)
            }}
            onMoveToAlbum={(albumName) => {
              const paths = selectedItems.map((it) => it.relPath)
              persistFolders(assignImagesToFolder(folders, albumName, paths))
              setSelectedPaths(new Set())
              setMultiSelectActive(false)
              window.dispatchEvent(
                new CustomEvent('show-toast', {
                  detail: { message: `Moved ${paths.length} item${paths.length === 1 ? '' : 's'} to "${albumName}"`, type: 'success', duration: 1500 }
                })
              )
            }}
            onCreateAlbumAndMove={(albumName) => {
              const paths = selectedItems.map((it) => it.relPath)
              const withFolder = createImageFolder(folders, albumName)
              persistFolders(assignImagesToFolder(withFolder, albumName, paths))
              setSelectedPaths(new Set())
              setMultiSelectActive(false)
              window.dispatchEvent(
                new CustomEvent('show-toast', {
                  detail: { message: `Created "${albumName}" with ${paths.length} item${paths.length === 1 ? '' : 's'}`, type: 'success', duration: 1600 }
                })
              )
            }}
            onMoveOutToRoot={() => {
              const paths = selectedItems.map((it) => it.relPath)
              persistFolders(removeImagesFromAllFolders(folders, paths))
              setSelectedPaths(new Set())
              setMultiSelectActive(false)
            }}
            onInsertAll={() => {
              handleInsertGroupIntoEditor(selectedItems)
              setSelectedPaths(new Set())
              setMultiSelectActive(false)
            }}
            onDeleteAll={() => void deleteAssetsBatch(selectedItems)}
            onClear={() => {
              setSelectedPaths(new Set())
              setMultiSelectActive(false)
            }}
          />
        )}

        {contextMenu && (
          <ContextMenu
            x={contextMenu.x}
            y={contextMenu.y}
            options={contextMenuOptions}
            onClose={() => setContextMenu(null)}
          />
        )}
      </div>
    )
  }
)

ImagesSection.displayName = 'ImagesSection'
export default ImagesSection
