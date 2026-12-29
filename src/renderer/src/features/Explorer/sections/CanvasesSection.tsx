/**
 * Project Structure Standard: features/Explorer/sections/CanvasesSection.tsx
 * Option A — Visual Canvas Folder Cards + Drill-In Sidebar Gallery with live vector drawing
 * thumbnails, Search, 2/3-col density toggle, multi-select (corner check, Ctrl/Cmd, Shift),
 * stacked multi-drag, and floating Bulk Move-to-Folder popover.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowLeft,
  Folder,
  FolderPlus,
  Grid2x2,
  Grid3x3,
  Pencil,
  Plus,
  Search,
  Trash2,
  X
} from 'lucide-react'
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
import type { Snippet } from '../../../core/editor/types'
import { useI18n } from '../../../core/i18n'
import { useSettingsStore } from '../../../core/store/SettingStore'
import { requestConfirm } from '../../modals/Confirm'
import ContextMenu, { type ContextMenuOption } from '../../modals/ContextMenu'
import { NewAlbumCard } from './AlbumCard'
import { ImagesBulkBar } from './ImagesBulkBar'
import {
  CanvasAlbumCard,
  CanvasThumb,
  SortableCanvasCard,
  getCanvasRawContent,
  getCanvasRelPath
} from './CanvasCard'
import {
  assignImagesToFolder,
  createImageFolder,
  deleteImageFolder,
  getFiledPathSet,
  getFolderForImage,
  normalizeImageFolders,
  removeImagesFromAllFolders,
  renameImageFolder,
  type ImageFolderMap
} from '../utils/imageCollections'
import '../css/imagesSection.css'
import '../css/canvasesSection.css'

const PAGE_SIZE = 48
const DND_MEASURING_CONFIG = { droppable: { strategy: MeasuringStrategy.Always } }

export interface CanvasesSectionProps {
  canvasSnippets: Snippet[]
  selectedSnippetId?: string | null
  onSelectCanvas: (snippet: Snippet) => void
  onDeleteCanvas: (snippet: Snippet) => Promise<void> | void
  onNewCanvas: () => void
  onClearRootFocus?: () => void
}

function applySavedCanvasOrder(
  snippets: Snippet[],
  savedOrder: string[] | null | undefined
): Array<{ snippet: Snippet; relPath: string }> {
  const mapped = snippets.map((snippet) => ({ snippet, relPath: getCanvasRelPath(snippet) }))
  if (!Array.isArray(savedOrder) || savedOrder.length === 0) return mapped
  const orderMap = new Map<string, number>()
  savedOrder.forEach((p, idx) => orderMap.set(p, idx))
  const inOrder: Array<{ snippet: Snippet; relPath: string }> = []
  const fresh: Array<{ snippet: Snippet; relPath: string }> = []
  for (const entry of mapped) {
    if (orderMap.has(entry.relPath)) inOrder.push(entry)
    else fresh.push(entry)
  }
  inOrder.sort((a, b) => (orderMap.get(a.relPath) ?? 0) - (orderMap.get(b.relPath) ?? 0))
  return [...fresh, ...inOrder]
}

export const CanvasesSection: React.FC<CanvasesSectionProps> = React.memo(
  ({
    canvasSnippets,
    selectedSnippetId,
    onSelectCanvas,
    onDeleteCanvas,
    onNewCanvas,
    onClearRootFocus
  }) => {
    const { t } = useI18n()
    const [savedOrder, setSavedOrder] = useState<string[] | null>(
      () => useSettingsStore.getState().settings?.canvasOrder ?? null
    )
    const [folders, setFolders] = useState<ImageFolderMap>(() =>
      normalizeImageFolders(useSettingsStore.getState().settings?.canvasFolders)
    )
    const [gridCols, setGridCols] = useState<2 | 3>(() =>
      useSettingsStore.getState().settings?.canvasGridColumns === 3 ? 3 : 2
    )
    const [selectedPaths, setSelectedPaths] = useState<Set<string>>(() => new Set())
    const [multiSelectActive, setMultiSelectActive] = useState(false)
    const lastSelectedIdxRef = useRef<number | null>(null)
    const [activeAlbum, setActiveAlbum] = useState<string | null>(null)
    const [searchOpen, setSearchOpen] = useState(false)
    const [searchQuery, setSearchQuery] = useState('')
    const [isCreatingAlbum, setIsCreatingAlbum] = useState(false)
    const [renamingAlbum, setRenamingAlbum] = useState<string | null>(null)
    const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE)
    const [activeId, setActiveId] = useState<string | null>(null)
    const [activeCardWidth, setActiveCardWidth] = useState<number | null>(null)
    const [contextMenu, setContextMenu] = useState<{
      x: number
      y: number
      snippet?: Snippet
      relPath?: string
      albumName?: string
    } | null>(null)

    const pointerPosRef = useRef<{ x: number; y: number } | null>(null)
    const listRef = useRef<HTMLDivElement | null>(null)
    const sentinelRef = useRef<HTMLDivElement | null>(null)
    const activeAlbumTargetRef = useRef<HTMLElement | null>(null)

    const persistFolders = useCallback((next: ImageFolderMap) => {
      setFolders(next)
      void useSettingsStore.getState().updateSettings({ canvasFolders: next })
    }, [])

    const persistOrder = useCallback((order: string[]) => {
      setSavedOrder(order)
      void useSettingsStore.getState().updateSettings({ canvasOrder: order })
    }, [])

    useEffect(() => {
      return useSettingsStore.subscribe((state) => {
        const nextFolders = normalizeImageFolders(state.settings?.canvasFolders)
        setFolders((prev) =>
          JSON.stringify(prev) === JSON.stringify(nextFolders) ? prev : nextFolders
        )
      })
    }, [])

    const orderedEntries = useMemo(
      () => applySavedCanvasOrder(canvasSnippets, savedOrder),
      [canvasSnippets, savedOrder]
    )

    const existingSet = useMemo(
      () => new Set(orderedEntries.map((e) => e.relPath)),
      [orderedEntries]
    )
    const albumNames = useMemo(() => Object.keys(folders), [folders])

    const albumEntries = useMemo(() => {
      return albumNames.map((name) => {
        const validSet = new Set((folders[name] || []).filter((p) => existingSet.has(p)))
        const previews = orderedEntries
          .filter((e) => validSet.has(e.relPath))
          .map((e) => ({ relPath: e.relPath, canvasId: e.snippet.id, content: getCanvasRawContent(e.snippet) }))
        return { name, previews, count: previews.length }
      })
    }, [albumNames, folders, existingSet, orderedEntries])

    const displayedEntries = useMemo(() => {
      const q = searchQuery.trim().toLowerCase()
      if (q) {
        return orderedEntries.filter(({ snippet, relPath }) => {
          const title = (snippet.title || snippet.fileName || '').toLowerCase()
          return title.includes(q) || relPath.toLowerCase().includes(q)
        })
      }
      if (activeAlbum) {
        const set = new Set(folders[activeAlbum] || [])
        return orderedEntries.filter((e) => set.has(e.relPath))
      }
      const filed = getFiledPathSet(folders)
      return orderedEntries.filter((e) => !filed.has(e.relPath))
    }, [orderedEntries, activeAlbum, folders, searchQuery])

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

    const visibleEntries = useMemo(
      () => displayedEntries.slice(0, visibleLimit),
      [displayedEntries, visibleLimit]
    )
    const hasMore = visibleLimit < displayedEntries.length

    useEffect(() => {
      if (!hasMore || !sentinelRef.current || typeof IntersectionObserver === 'undefined') return
      const obs = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            setVisibleLimit((prev) => Math.min(displayedEntries.length, prev + PAGE_SIZE))
          }
        },
        { root: listRef.current, rootMargin: '200px' }
      )
      obs.observe(sentinelRef.current)
      return () => obs.disconnect()
    }, [hasMore, displayedEntries.length])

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
      if (!activeId) return
      const clearTarget = () => {
        activeAlbumTargetRef.current?.classList.remove('is-album-drop-target')
        activeAlbumTargetRef.current = null
      }
      const onMove = (ev: PointerEvent) => {
        pointerPosRef.current = { x: ev.clientX, y: ev.clientY }
        clearTarget()
        const hit = document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null
        const albumDrop = hit?.closest('[data-canvas-album-drop]') as HTMLElement | null
        if (albumDrop) {
          activeAlbumTargetRef.current = albumDrop
          albumDrop.classList.add('is-album-drop-target')
        }
      }
      window.addEventListener('pointermove', onMove, { passive: true })
      return () => {
        window.removeEventListener('pointermove', onMove)
        clearTarget()
      }
    }, [activeId])

    const applySelectionToggle = useCallback(
      (e: React.MouseEvent, relPath: string, index: number) => {
        onClearRootFocus?.()
        if (e.shiftKey && lastSelectedIdxRef.current !== null) {
          const start = Math.min(lastSelectedIdxRef.current, index)
          const end = Math.max(lastSelectedIdxRef.current, index)
          const rangePaths = displayedEntries.slice(start, end + 1).map((x) => x.relPath)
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
          if (next.has(relPath)) next.delete(relPath)
          else next.add(relPath)
          setMultiSelectActive(next.size > 0)
          return next
        })
      },
      [displayedEntries, onClearRootFocus]
    )

    const handleCardClick = useCallback(
      (e: React.MouseEvent, snippet: Snippet, relPath: string, index: number) => {
        onClearRootFocus?.()
        if (e.ctrlKey || e.metaKey || e.shiftKey || multiSelectActive) {
          applySelectionToggle(e, relPath, index)
          return
        }
        lastSelectedIdxRef.current = index
        onSelectCanvas(snippet)
      },
      [applySelectionToggle, multiSelectActive, onClearRootFocus, onSelectCanvas]
    )

    const deleteCanvasesBatch = useCallback(
      async (targets: Array<{ snippet: Snippet; relPath: string }>) => {
        if (targets.length === 0) return
        const label =
          targets.length === 1
            ? `"${targets[0].snippet.title || targets[0].snippet.fileName}"`
            : `${targets.length} selected canvases`
        const confirmed = await requestConfirm({
          title: `Delete ${targets.length === 1 ? 'canvas' : `${targets.length} canvases`} permanently?`,
          message: `This will permanently delete ${label} from your workspace.`,
          confirmText: 'Delete',
          cancelText: 'Cancel',
          danger: true
        })
        if (!confirmed) return
        for (const t of targets) {
          await onDeleteCanvas(t.snippet)
        }
        persistFolders(removeImagesFromAllFolders(folders, targets.map((t) => t.relPath)))
        setSelectedPaths(new Set())
        setMultiSelectActive(false)
      },
      [folders, onDeleteCanvas, persistFolders]
    )

    const handleDragStart = useCallback((event: DragStartEvent) => {
      setActiveId(String(event.active.id))
      const w = event.active.rect.current.initial?.width
      setActiveCardWidth(typeof w === 'number' && w > 20 ? w : null)
    }, [])

    const handleDragEnd = useCallback(
      (event: DragEndEvent) => {
        const draggedId = String(event.active.id)
        const lastPos = pointerPosRef.current
        setActiveId(null)
        setActiveCardWidth(null)
        pointerPosRef.current = null

        if (lastPos) {
          const hit = document.elementFromPoint(lastPos.x, lastPos.y) as HTMLElement | null
          const albumDrop = hit?.closest('[data-canvas-album-drop]') as HTMLElement | null
          if (albumDrop) {
            const target = albumDrop.dataset.canvasAlbumDrop || ''
            const batch = selectedPaths.has(draggedId) ? Array.from(selectedPaths) : [draggedId]
            if (target === '__root__') {
              persistFolders(removeImagesFromAllFolders(folders, batch))
              setSelectedPaths(new Set())
              setMultiSelectActive(false)
            } else if (target) {
              persistFolders(assignImagesToFolder(folders, target, batch))
              setSelectedPaths(new Set())
              setMultiSelectActive(false)
              window.dispatchEvent(
                new CustomEvent('show-toast', {
                  detail: {
                    message: `Moved ${batch.length} canvas${batch.length === 1 ? '' : 'es'} to "${target}"`,
                    type: 'success',
                    duration: 1500
                  }
                })
              )
            }
            return
          }
        }

        const { over } = event
        if (over && draggedId !== String(over.id)) {
          const allPaths = orderedEntries.map((e) => e.relPath)
          const fromIdx = allPaths.indexOf(draggedId)
          const toIdx = allPaths.indexOf(String(over.id))
          if (fromIdx !== -1 && toIdx !== -1 && fromIdx !== toIdx) {
            const next = allPaths.slice()
            const [moved] = next.splice(fromIdx, 1)
            next.splice(toIdx, 0, moved)
            persistOrder(next)
          }
        }
      },
      [folders, orderedEntries, persistFolders, persistOrder, selectedPaths]
    )

    const toggleGridCols = useCallback(() => {
      setGridCols((prev) => {
        const next = prev === 2 ? 3 : 2
        void useSettingsStore.getState().updateSettings({ canvasGridColumns: next })
        return next
      })
    }, [])

    const contextMenuOptions = useMemo<ContextMenuOption[]>(() => {
      if (!contextMenu) return []
      if (contextMenu.albumName) {
        const aName = contextMenu.albumName
        return [
          {
            id: 'canvas-album-rename',
            label: 'Rename Folder',
            icon: <Pencil size={13} />,
            onClick: () => setRenamingAlbum(aName)
          },
          { id: 'canvas-album-div', type: 'divider' },
          {
            id: 'canvas-album-delete',
            label: 'Delete Folder (keeps canvases)',
            icon: <Trash2 size={14} />,
            danger: true,
            onClick: () => {
              persistFolders(deleteImageFolder(folders, aName))
              if (activeAlbum === aName) setActiveAlbum(null)
            }
          }
        ]
      }
      if (contextMenu.snippet && contextMenu.relPath) {
        const targetSnippet = contextMenu.snippet
        const targetPath = contextMenu.relPath
        const isBulk = selectedPaths.has(targetPath) && selectedPaths.size > 1
        const batch = isBulk
          ? orderedEntries.filter((e) => selectedPaths.has(e.relPath))
          : [{ snippet: targetSnippet, relPath: targetPath }]
        const batchPaths = batch.map((b) => b.relPath)
        const countTag = isBulk ? ` (${batch.length})` : ''
        const currentAlbum = !isBulk ? getFolderForImage(folders, targetPath) : activeAlbum
        const moveOpts: ContextMenuOption[] = albumNames.map((an) => ({
          id: `canvas-move-${an}`,
          label: !isBulk && currentAlbum === an ? `In "${an}" ✓` : `Move${countTag} to "${an}"`,
          icon: <Folder size={13} />,
          onClick: () => {
            persistFolders(assignImagesToFolder(folders, an, batchPaths))
            if (isBulk) {
              setSelectedPaths(new Set())
              setMultiSelectActive(false)
            }
          }
        }))
        return [
          ...(!isBulk
            ? [{ id: 'canvas-open', label: 'Open Canvas', icon: <Plus size={14} />, onClick: () => onSelectCanvas(targetSnippet) }]
            : []),
          ...(moveOpts.length > 0 ? [{ id: 'canvas-div-m', type: 'divider' as const }, ...moveOpts] : []),
          ...(currentAlbum
            ? [
                {
                  id: 'canvas-unfile',
                  label: `Remove${countTag} from "${currentAlbum}"`,
                  icon: <X size={13} />,
                  onClick: () => {
                    persistFolders(removeImagesFromAllFolders(folders, batchPaths))
                    if (isBulk) {
                      setSelectedPaths(new Set())
                      setMultiSelectActive(false)
                    }
                  }
                }
              ]
            : []),
          { id: 'canvas-div', type: 'divider' },
          {
            id: 'canvas-delete',
            label: `Delete${countTag} Permanently`,
            icon: <Trash2 size={14} />,
            danger: true,
            onClick: () => void deleteCanvasesBatch(batch)
          }
        ]
      }
      return [
        {
          id: 'canvas-new',
          label: 'New Canvas',
          icon: <Plus size={14} />,
          onClick: () => onNewCanvas()
        },
        {
          id: 'canvas-new-album',
          label: 'New Canvas Folder…',
          icon: <FolderPlus size={14} />,
          onClick: () => {
            setActiveAlbum(null)
            setIsCreatingAlbum(true)
          }
        }
      ]
    }, [
      contextMenu,
      folders,
      albumNames,
      activeAlbum,
      selectedPaths,
      orderedEntries,
      persistFolders,
      onSelectCanvas,
      deleteCanvasesBatch,
      onNewCanvas
    ])

    const visibleIds = useMemo(() => visibleEntries.map((e) => e.relPath), [visibleEntries])
    const activeEntry = useMemo(
      () => (activeId ? orderedEntries.find((e) => e.relPath === activeId) || null : null),
      [activeId, orderedEntries]
    )
    const selectedEntries = useMemo(
      () => orderedEntries.filter((e) => selectedPaths.has(e.relPath)),
      [orderedEntries, selectedPaths]
    )
    const showAlbumsAtRoot =
      !activeAlbum && !searchQuery.trim() && (albumEntries.length > 0 || isCreatingAlbum)

    return (
      <div
        className="explorer-images-section is-full-height"
        onContextMenu={(e) => {
          if ((e.target as HTMLElement | null)?.closest('.explorer-canvas-card, .explorer-album-card')) return
          e.preventDefault()
          e.stopPropagation()
          setContextMenu({ x: e.clientX, y: e.clientY })
        }}
        onClick={(e) => {
          if (!(e.target as HTMLElement | null)?.closest('.explorer-canvas-card, .explorer-images-bulk-bar')) {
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
              data-canvas-album-drop="__root__"
              data-lumina-tooltip={t('explorer.backToCanvases')}
              onClick={() => setActiveAlbum(null)}
            >
              <ArrowLeft size={12} strokeWidth={2.2} />
              <span className="explorer-album-back-title">{activeAlbum}</span>
              <span className="explorer-album-back-count">{displayedEntries.length}</span>
            </button>
          ) : (
            <span className="explorer-images-topbar-count">
              {orderedEntries.length === 1
                ? t('explorer.canvasCountSingle', { count: orderedEntries.length })
                : t('explorer.canvasCountPlural', { count: orderedEntries.length })}
            </span>
          )}
          <div className="explorer-images-topbar-actions">
            <button
              type="button"
              className={`explorer-images-icon-btn ${searchOpen || searchQuery ? 'is-active' : ''}`}
              data-lumina-tooltip={t('explorer.searchAllCanvases')}
              aria-label={t('explorer.searchAllCanvases')}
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
                data-lumina-tooltip={t('explorer.newCanvasFolder')}
                aria-label={t('explorer.newCanvasFolder')}
                onClick={() => setIsCreatingAlbum(true)}
              >
                <FolderPlus size={12} />
              </button>
            )}
            <button
              type="button"
              className="explorer-images-import-btn"
              data-lumina-tooltip={t('explorer.createNewCanvas')}
              aria-label={t('explorer.createNewCanvas')}
              onClick={(e) => {
                e.stopPropagation()
                onNewCanvas()
              }}
            >
              <Plus size={11} strokeWidth={2.2} />
              <span>{t('explorer.new')}</span>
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
                placeholder={t('explorer.searchAllCanvases')}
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
                    <CanvasAlbumCard
                      key={album.name}
                      name={album.name}
                      previewContents={album.previews}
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
                {displayedEntries.length > 0 && <div className="explorer-albums-divider" />}
              </>
            )}

            {displayedEntries.length === 0 ? (
              !showAlbumsAtRoot && (
                <div className="explorer-section-empty">
                  {activeAlbum
                    ? t('explorer.emptyCanvasFolder')
                    : searchQuery.trim()
                      ? t('explorer.noMatchingCanvases')
                      : t('explorer.noCanvasesYet')}
                </div>
              )
            ) : (
              <SortableContext items={visibleIds} strategy={rectSortingStrategy}>
                <div className={`explorer-canvases-grid ${gridCols === 3 ? 'cols-3' : ''}`}>
                  {visibleEntries.map(({ snippet, relPath }, idx) => (
                    <SortableCanvasCard
                      key={relPath}
                      snippet={snippet}
                      relPath={relPath}
                      index={idx}
                      isActiveOpen={selectedSnippetId === snippet.id}
                      isSelected={selectedPaths.has(relPath)}
                      isMultiSelectActive={multiSelectActive}
                      onCardClick={handleCardClick}
                      onToggleSelect={applySelectionToggle}
                      onDelete={(e, s) => {
                        e.stopPropagation()
                        void deleteCanvasesBatch([{ snippet: s, relPath }])
                      }}
                      onContextMenu={(e, s, rp) =>
                        setContextMenu({ x: e.clientX, y: e.clientY, snippet: s, relPath: rp })
                      }
                    />
                  ))}
                  {hasMore && (
                    <div ref={sentinelRef} className="explorer-images-load-more">
                      Showing {visibleEntries.length} of {displayedEntries.length}…
                    </div>
                  )}
                </div>
              </SortableContext>
            )}

            {typeof document !== 'undefined' &&
              createPortal(
                <DragOverlay zIndex={9999} dropAnimation={null} style={{ pointerEvents: 'none' }}>
                  {activeEntry ? (
                    <div
                      className={`explorer-canvas-card explorer-image-drag-overlay ${
                        selectedPaths.has(activeEntry.relPath) && selectedPaths.size > 1 ? 'is-multi-drag' : ''
                      }`}
                      style={activeCardWidth ? { width: `${activeCardWidth}px` } : undefined}
                    >
                      <div className="explorer-canvas-card-media">
                        <CanvasThumb canvasId={activeEntry.snippet.id} content={getCanvasRawContent(activeEntry.snippet)} />
                        {selectedPaths.has(activeEntry.relPath) && selectedPaths.size > 1 && (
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

        {(multiSelectActive || selectedEntries.length >= 2) && selectedEntries.length >= 1 && (
          <ImagesBulkBar
            selectedCount={selectedEntries.length}
            totalVisibleCount={displayedEntries.length}
            albumNames={albumNames}
            albumCounts={Object.fromEntries(albumEntries.map((a) => [a.name, a.count]))}
            activeAlbum={activeAlbum}
            insertLabel="Open Canvas"
            onSelectAll={() => {
              setSelectedPaths(new Set(displayedEntries.map((e) => e.relPath)))
              setMultiSelectActive(true)
            }}
            onMoveToAlbum={(albumName) => {
              const paths = selectedEntries.map((e) => e.relPath)
              persistFolders(assignImagesToFolder(folders, albumName, paths))
              setSelectedPaths(new Set())
              setMultiSelectActive(false)
              window.dispatchEvent(
                new CustomEvent('show-toast', {
                  detail: {
                    message: `Moved ${paths.length} canvas${paths.length === 1 ? '' : 'es'} to "${albumName}"`,
                    type: 'success',
                    duration: 1500
                  }
                })
              )
            }}
            onCreateAlbumAndMove={(albumName) => {
              const paths = selectedEntries.map((e) => e.relPath)
              const withFolder = createImageFolder(folders, albumName)
              persistFolders(assignImagesToFolder(withFolder, albumName, paths))
              setSelectedPaths(new Set())
              setMultiSelectActive(false)
              window.dispatchEvent(
                new CustomEvent('show-toast', {
                  detail: {
                    message: `Created "${albumName}" with ${paths.length} canvas${paths.length === 1 ? '' : 'es'}`,
                    type: 'success',
                    duration: 1600
                  }
                })
              )
            }}
            onMoveOutToRoot={() => {
              const paths = selectedEntries.map((e) => e.relPath)
              persistFolders(removeImagesFromAllFolders(folders, paths))
              setSelectedPaths(new Set())
              setMultiSelectActive(false)
            }}
            onInsertAll={() => {
              if (selectedEntries[0]) onSelectCanvas(selectedEntries[0].snippet)
              setSelectedPaths(new Set())
              setMultiSelectActive(false)
            }}
            onDeleteAll={() => void deleteCanvasesBatch(selectedEntries)}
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

CanvasesSection.displayName = 'CanvasesSection'
export default CanvasesSection
