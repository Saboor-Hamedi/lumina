/**
 * sections/ImagesSection.tsx
 *
 * Full-height "Images" gallery tab in the File Explorer sidebar.
 * Lists saved workspace images from `.lumina/assets/` with live thumbnails,
 * silky `@dnd-kit/sortable` grid drag-and-sort with live placeholder & floating
 * `DragOverlay`, drag-and-drop into the editor / ` ```images ` grids,
 * click-to-insert, lightbox preview, copy Markdown, and confirmed permanent delete.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Copy, Eye, Image as ImageIcon, Plus, Trash2 } from 'lucide-react'
import { invoke } from '@tauri-apps/api/core'
import {
  DndContext,
  DragOverlay,
  MeasuringStrategy,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  useSortable
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  getCachedAssetUrl,
  invalidateAssetCache,
  markAssetDeleted,
  reconcileWorkspaceAssets,
  resolveLocalAssetUrl
} from '../../media/hooks/imageExtension'
import { openImageLightbox } from '../../../core/mermaid/imageLightbox'
import { useSettingsStore } from '../../../core/store/SettingStore'
import { requestConfirm } from '../../modals/Confirm'

const IMAGE_EXT_RE = /\.(?:png|jpe?g|webp|gif|svg|avif|bmp)$/i

interface WorkspaceImageItem {
  relPath: string
  name: string
  alt: string
}

function toImageItem(rawPath: string): WorkspaceImageItem | null {
  const norm = rawPath.replace(/\\/g, '/').replace(/^\.\//, '')
  if (!IMAGE_EXT_RE.test(norm)) return null
  if (!norm.startsWith('.lumina/assets/') && !norm.startsWith('assets/')) return null
  const name = norm.split('/').pop() || norm
  const alt = name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() || 'Image'
  return { relPath: norm, name, alt }
}

function applySavedImageOrder(
  rawItems: WorkspaceImageItem[],
  savedOrder: string[] | null | undefined
): WorkspaceImageItem[] {
  const defaultSorted = rawItems.slice().sort((a, b) => b.name.localeCompare(a.name))
  if (!Array.isArray(savedOrder) || savedOrder.length === 0) return defaultSorted
  const orderMap = new Map<string, number>()
  savedOrder.forEach((p, idx) => orderMap.set(p, idx))
  const inOrder: WorkspaceImageItem[] = []
  const fresh: WorkspaceImageItem[] = []
  for (const it of defaultSorted) {
    if (orderMap.has(it.relPath)) inOrder.push(it)
    else fresh.push(it)
  }
  inOrder.sort((a, b) => (orderMap.get(a.relPath) ?? 0) - (orderMap.get(b.relPath) ?? 0))
  return [...fresh, ...inOrder]
}

const ImageThumb: React.FC<{ relPath: string }> = React.memo(({ relPath }) => {
  const [src, setSrc] = useState<string | null>(() => getCachedAssetUrl(relPath) || null)

  useEffect(() => {
    let active = true
    if (src) return
    void resolveLocalAssetUrl(relPath)
      .then((resolved) => {
        if (active && resolved) setSrc(resolved)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [relPath, src])

  if (!src) {
    return (
      <span className="explorer-image-thumb-fallback" aria-hidden="true">
        <ImageIcon size={12} />
      </span>
    )
  }

  return (
    <img
      src={src}
      alt=""
      loading="eager"
      decoding="async"
      draggable={false}
      onDragStart={(e) => e.preventDefault()}
      className="explorer-image-thumb"
    />
  )
})
ImageThumb.displayName = 'ImageThumb'

interface SortableImageCardProps {
  item: WorkspaceImageItem
  index: number
  onInsert: (item: WorkspaceImageItem) => void
  onOpenLightbox: (index: number) => void
  onCopyMarkdown: (e: React.MouseEvent, item: WorkspaceImageItem) => void
  onDeleteAsset: (e: React.MouseEvent, item: WorkspaceImageItem) => void
}

const SortableImageCard: React.FC<SortableImageCardProps> = React.memo(
  ({ item, index, onInsert, onOpenLightbox, onCopyMarkdown, onDeleteAsset }) => {
    const {
      attributes,
      listeners,
      setNodeRef,
      transform,
      transition,
      isDragging
    } = useSortable({ id: item.relPath })

    const wasDraggingRef = useRef(false)
    useEffect(() => {
      if (isDragging) {
        wasDraggingRef.current = true
      }
    }, [isDragging])

    const style: React.CSSProperties = {
      transform: CSS.Transform.toString(transform),
      transition: transition || 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)'
    }

    return (
      <div
        ref={setNodeRef}
        style={style}
        className={`explorer-image-card ${isDragging ? 'is-placeholder' : ''}`}
        data-lumina-tooltip={
          isDragging ? undefined : `${item.name} · Click to insert · Drag to arrange or drop in editor`
        }
        aria-label={item.name}
        {...attributes}
        {...listeners}
        onClick={() => {
          if (wasDraggingRef.current) {
            wasDraggingRef.current = false
            return
          }
          onInsert(item)
        }}
      >
        <div className="explorer-image-card-media">
          <ImageThumb relPath={item.relPath} />
          {!isDragging && (
            <div
              className="explorer-image-card-actions"
              onPointerDown={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                className="explorer-image-card-btn"
                data-lumina-tooltip="Preview image"
                aria-label="Preview image"
                onClick={(e) => {
                  e.stopPropagation()
                  onOpenLightbox(index)
                }}
              >
                <Eye size={10} />
              </button>
              <button
                type="button"
                className="explorer-image-card-btn"
                data-lumina-tooltip="Copy Markdown"
                aria-label="Copy image Markdown"
                onClick={(e) => onCopyMarkdown(e, item)}
              >
                <Copy size={10} />
              </button>
              <button
                type="button"
                className="explorer-image-card-btn is-delete"
                data-lumina-tooltip="Delete from assets"
                aria-label="Delete image from assets"
                onClick={(e) => onDeleteAsset(e, item)}
              >
                <Trash2 size={10} />
              </button>
            </div>
          )}
        </div>
      </div>
    )
  }
)
SortableImageCard.displayName = 'SortableImageCard'

export interface ImagesSectionProps {
  /** When true, renders full-height as the active Explorer tab with a 2-column visual thumbnail grid. */
  fullHeight?: boolean
  onCountChange?: (count: number) => void
}

const DND_MEASURING_CONFIG = {
  droppable: {
    strategy: MeasuringStrategy.Always
  }
}

export const ImagesSection: React.FC<ImagesSectionProps> = React.memo(({ fullHeight = true, onCountChange }) => {
  const [items, setItems] = useState<WorkspaceImageItem[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [activeCardWidth, setActiveCardWidth] = useState<number | null>(null)
  const pointerPosRef = useRef<{ x: number; y: number } | null>(null)
  const activeGridTargetRef = useRef<HTMLElement | null>(null)

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 5 }
    })
  )

  const persistOrder = useCallback((nextItems: WorkspaceImageItem[]) => {
    const order = nextItems.map((it) => it.relPath)
    void useSettingsStore.getState().updateSettings({ imageOrder: order })
  }, [])

  const reorderItems = useCallback(
    (fromIdx: number, toIdx: number) => {
      setItems((prev) => {
        if (
          fromIdx < 0 ||
          toIdx < 0 ||
          fromIdx >= prev.length ||
          toIdx >= prev.length ||
          fromIdx === toIdx
        ) {
          return prev
        }
        const next = arrayMove(prev, fromIdx, toIdx)
        persistOrder(next)
        return next
      })
    },
    [persistOrder]
  )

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
      onCountChange?.(next.length)
      reconcileWorkspaceAssets(next.map((it) => it.relPath))
    } catch {
      // Keep previous list on transient error
    }
  }, [onCountChange])

  useEffect(() => {
    void refresh()
    const onAssetsUpdated = (e: Event) => {
      const existingAssets = (e as CustomEvent<{ existingAssets?: string[] }>)?.detail?.existingAssets
      if (Array.isArray(existingAssets)) {
        reconcileWorkspaceAssets(existingAssets)
      }
      void refresh()
    }
    const onWindowFocus = () => {
      void refresh()
    }
    window.addEventListener('lumina-assets-updated', onAssetsUpdated)
    window.addEventListener('workspace-switched', onAssetsUpdated)
    window.addEventListener('focus', onWindowFocus)
    return () => {
      window.removeEventListener('lumina-assets-updated', onAssetsUpdated)
      window.removeEventListener('workspace-switched', onAssetsUpdated)
      window.removeEventListener('focus', onWindowFocus)
    }
  }, [refresh])

  // Track pointer position while dragging so dropping over the editor or a ```images grid works seamlessly
  useEffect(() => {
    if (!activeId) return
    const onPointerMove = (ev: PointerEvent) => {
      pointerPosRef.current = { x: ev.clientX, y: ev.clientY }
      if (activeGridTargetRef.current) {
        activeGridTargetRef.current.classList.remove('is-grid-drop-target')
        activeGridTargetRef.current = null
      }
      const hit = document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null
      const gridEl = hit?.closest('.cm-image-grid') as HTMLElement | null
      if (gridEl) {
        activeGridTargetRef.current = gridEl
        gridEl.classList.add('is-grid-drop-target')
      }
    }
    window.addEventListener('pointermove', onPointerMove, { passive: true })
    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      if (activeGridTargetRef.current) {
        activeGridTargetRef.current.classList.remove('is-grid-drop-target')
        activeGridTargetRef.current = null
      }
    }
  }, [activeId])

  const handleCopyMarkdown = useCallback((e: React.MouseEvent, item: WorkspaceImageItem) => {
    e.stopPropagation()
    const md = `![${item.alt}](${item.relPath})`
    void navigator.clipboard?.writeText(md).then(() => {
      window.dispatchEvent(
        new CustomEvent('show-toast', {
          detail: { message: 'Image Markdown copied', type: 'success', duration: 1500 }
        })
      )
    })
  }, [])

  const handleDeleteAsset = useCallback(
    async (e: React.MouseEvent, item: WorkspaceImageItem) => {
      e.stopPropagation()
      const api = (window as unknown as { api?: { deleteAsset?: (p: string) => Promise<void> } }).api
      if (!api?.deleteAsset) return
      const confirmed = await requestConfirm({
        title: 'Delete image permanently?',
        message: `This will permanently delete "${item.name}" from your workspace assets and remove it from open notes.`,
        confirmText: 'Delete',
        cancelText: 'Cancel',
        danger: true
      })
      if (!confirmed) return
      void api
        .deleteAsset(item.relPath)
        .then(() => {
          markAssetDeleted(item.relPath)
          setItems((prev) => {
            const next = prev.filter((x) => x.relPath !== item.relPath)
            onCountChange?.(next.length)
            return next
          })
        })
        .catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : String(err || 'Failed to delete image')
          window.dispatchEvent(
            new CustomEvent('show-toast', {
              detail: { message: msg, type: 'error', duration: 2800 }
            })
          )
        })
    },
    [onCountChange]
  )

  const handleImportImages = useCallback(async (e: React.MouseEvent) => {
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
      let imported = 0
      if (api.saveImageFromPath) {
        for (const p of imgPaths) {
          try {
            const rel = await api.saveImageFromPath(p)
            if (rel) {
              invalidateAssetCache(rel)
              imported += 1
            }
          } catch {
            // Skip unreadable image
          }
        }
      } else if (api.importExternalPaths) {
        await api.importExternalPaths(imgPaths, '')
        imported = imgPaths.length
      }
      if (imported > 0) {
        window.dispatchEvent(new CustomEvent('lumina-assets-updated'))
        window.dispatchEvent(
          new CustomEvent('show-toast', {
            detail: {
              message: `Imported ${imported} image${imported === 1 ? '' : 's'}`,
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
  }, [])

  const handleInsertIntoEditor = useCallback((item: WorkspaceImageItem, clientX?: number, clientY?: number) => {
    window.dispatchEvent(
      new CustomEvent('lumina-insert-image', {
        detail: {
          relPath: item.relPath,
          alt: item.alt,
          ...(typeof clientX === 'number' && typeof clientY === 'number' ? { clientX, clientY } : {})
        }
      })
    )
  }, [])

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

      // 1. Check if dropped into the editor or a ```images grid
      if (draggedItem && lastPos) {
        const hit = document.elementFromPoint(lastPos.x, lastPos.y) as HTMLElement | null
        const gridEl = hit?.closest('.cm-image-grid') as HTMLElement | null
        if (gridEl) {
          gridEl.dispatchEvent(
            new CustomEvent('lumina-sidebar-image-drop', {
              detail: { relPath: draggedItem.relPath, alt: draggedItem.alt }
            })
          )
          return
        }
        const editorHit = hit?.closest('.cm-editor, .editor-scroller')
        if (editorHit) {
          handleInsertIntoEditor(draggedItem, lastPos.x, lastPos.y)
          return
        }
      }

      // 2. Otherwise smoothly commit the reordered sidebar grid position
      const { over } = event
      if (over && draggedId !== String(over.id)) {
        const oldIndex = items.findIndex((it) => it.relPath === draggedId)
        const newIndex = items.findIndex((it) => it.relPath === String(over.id))
        if (oldIndex !== -1 && newIndex !== -1) {
          reorderItems(oldIndex, newIndex)
        }
      }
    },
    [items, handleInsertIntoEditor, reorderItems]
  )

  const handleDragCancel = useCallback(() => {
    setActiveId(null)
    setActiveCardWidth(null)
    pointerPosRef.current = null
  }, [])

  const handleOpenLightbox = useCallback(
    (index: number) => {
      const target = items[index]
      if (!target) return
      const initialSrc = getCachedAssetUrl(target.relPath) || ''
      const lightboxItems = items.map((it) => ({
        src: getCachedAssetUrl(it.relPath) || '',
        title: it.name,
        resolveSrc: () => resolveLocalAssetUrl(it.relPath)
      }))
      openImageLightbox(initialSrc, {
        title: target.name,
        items: lightboxItems,
        initialIndex: index,
        onReorder: reorderItems
      })
    },
    [items, reorderItems]
  )

  const itemIds = useMemo(() => items.map((it) => it.relPath), [items])
  const activeItem = useMemo(
    () => (activeId ? items.find((it) => it.relPath === activeId) || null : null),
    [activeId, items]
  )

  return (
    <div className={`explorer-images-section ${fullHeight ? 'is-full-height' : ''}`}>
      <div className="explorer-images-topbar">
        <span className="explorer-images-topbar-count">
          {items.length} {items.length === 1 ? 'image' : 'images'}
        </span>
        <button
          type="button"
          className="explorer-images-import-btn"
          data-lumina-tooltip="Import images into workspace"
          aria-label="Import images"
          onClick={(e) => void handleImportImages(e)}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <Plus size={11} strokeWidth={2.2} />
          <span>Import</span>
        </button>
      </div>

      <div className="explorer-images-list">
        {items.length === 0 ? (
          <div className="explorer-section-empty">No saved images yet</div>
        ) : (
          <DndContext
            sensors={sensors}
            measuring={DND_MEASURING_CONFIG}
            collisionDetection={closestCenter}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
            onDragCancel={handleDragCancel}
          >
            <SortableContext items={itemIds} strategy={rectSortingStrategy}>
              <div className="explorer-images-grid">
                {items.map((item, idx) => (
                  <SortableImageCard
                    key={item.relPath}
                    item={item}
                    index={idx}
                    onInsert={handleInsertIntoEditor}
                    onOpenLightbox={handleOpenLightbox}
                    onCopyMarkdown={handleCopyMarkdown}
                    onDeleteAsset={handleDeleteAsset}
                  />
                ))}
              </div>
            </SortableContext>
            {typeof document !== 'undefined' &&
              createPortal(
                <DragOverlay
                  zIndex={9999}
                  dropAnimation={{
                    duration: 180,
                    easing: 'cubic-bezier(0.22, 1, 0.36, 1)'
                  }}
                  style={{ pointerEvents: 'none' }}
                >
                  {activeItem ? (
                    <div
                      className="explorer-image-card explorer-image-drag-overlay"
                      style={activeCardWidth ? { width: `${activeCardWidth}px` } : undefined}
                    >
                      <div className="explorer-image-card-media">
                        <ImageThumb relPath={activeItem.relPath} />
                      </div>
                    </div>
                  ) : null}
                </DragOverlay>,
                document.body
              )}
          </DndContext>
        )}
      </div>
    </div>
  )
})

ImagesSection.displayName = 'ImagesSection'
export default ImagesSection
