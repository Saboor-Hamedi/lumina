/**
 * ExplorerDnd.ts
 *
 * Drag-and-drop state and lifecycle hook (`useExplorerDnd`) for Lumina's File Explorer.
 *
 * Responsibilities:
 * - Configures `@dnd-kit/core` pointer/touch sensors and Explorer-scoped auto-scroll.
 * - Tracks single- and multi-selection drags for Notes, Folders, Canvases, and PDFs.
 * - Enforces strict per-section DnD isolation:
 *   - Notes (.md) & Folders can move between folders, vault root, or custom `noteOrder`.
 *   - Canvases (.canvas) and PDFs (.pdf) reorder smoothly within their own flat tabs
 *     via `arrayMove` + persisted `noteOrder` without relocating files on disk.
 * - Supports dropping Explorer items onto the Lumina AI Composer (`@mention`) and TabBar.
 */
import { useState, useCallback, useRef, useEffect, useMemo } from 'react'
import {
  useSensor,
  useSensors,
  PointerSensor,
  TouchSensor,
  type SensorDescriptor,
  type SensorOptions,
  type DragStartEvent,
  type DragEndEvent,
  type DragOverEvent
} from '@dnd-kit/core'
import { arrayMove } from '@dnd-kit/sortable'
import { useSettingsStore } from '../../../core/store/SettingStore'
import { useWorkspaceStore } from '../../../core/store/workspaceStore'
import { useTabDragStore, resolveDropZoneInRect, type TabDropTarget } from '../../Layout/tabDragDrop'
import { getSnippetSection, type ExplorerSectionId } from './FileTree'

type SidebarFocusTarget = 'note' | 'folder' | 'root' | null

interface ExplorerBridgeApi {
  renameFolder?: (oldPath: string, newPath: string) => Promise<unknown>
  moveFiles?: (moves: Array<{ oldRelPath: string; newRelPath: string }>) => Promise<{ success?: boolean } | void>
  moveFile?: (oldRelPath: string, newRelPath: string) => Promise<unknown>
}

interface DndActiveData {
  item?: unknown
  snippet?: Snippet
}

/** Returns the Tauri/desktop Explorer bridge API exposed on `window.api`. */
function getExplorerApi(): ExplorerBridgeApi | undefined {
  return (window as Window & { api?: ExplorerBridgeApi }).api
}

/** Extracts viewport client coordinates (`x`, `y`) from a pointer/mouse activator event. */
function getEventClientCoords(ev: Event | null | undefined): { x: number; y: number } | null {
  if (!ev) return null
  const candidate = ev as Partial<MouseEvent>
  if (typeof candidate.clientX === 'number' && typeof candidate.clientY === 'number') {
    return { x: candidate.clientX, y: candidate.clientY }
  }
  return null
}

/**
 * Re-maps open tabs, pinned tabs, and active selection in `workspaceStore` after
 * image or PDF files are moved to new relative paths on disk.
 */
function patchStoreForMigratedImages(migratedImages: Map<string, string>): void {
  if (migratedImages.size === 0) return
  const freshSnippets = useWorkspaceStore.getState().notes || []
  useWorkspaceStore.setState((state) => {
    let nextTabs = [...state.openTabs]
    let nextActiveId = state.activeTabId
    let nextPinned = [...state.pinnedTabIds]
    let nextSelected = state.selectedNote
    for (const [oldId, newRel] of migratedImages.entries()) {
      const found = freshSnippets.find((sn) => sn.relativePath === newRel)
      if (found) {
        nextTabs = nextTabs.map((tid) => (tid === oldId ? found.id : tid))
        nextPinned = nextPinned.map((pid) => (pid === oldId ? found.id : pid))
        if (nextActiveId === oldId) nextActiveId = found.id
        if (nextSelected?.id === oldId) nextSelected = found
      }
    }
    return {
      openTabs: nextTabs,
      activeTabId: nextActiveId,
      pinnedTabIds: nextPinned,
      selectedNote: nextSelected
    }
  })
}

interface Snippet {
  id: string
  folderId?: string
  type?: string
  fileName?: string
  relativePath?: string
  [key: string]: unknown
}

interface FlatTreeItem {
  type: 'section' | 'file' | 'folder' | 'input' | 'root-drop'
  snippet?: Snippet
  depth?: number
  [key: string]: unknown
}

interface DragItemData {
  type: 'folder' | 'file'
  id: string | number
  item?: unknown
  snippet?: Snippet
  draggedSnippetIds?: string[]
  draggedSnippetIdSet?: Set<string>
  draggedFolderIds?: string[]
  count?: number
  depth?: number
}

interface UseExplorerDndParams {
  allSnippets: Snippet[]
  flatTree: FlatTreeItem[]
  selectedNoteIds: Set<string>
  setSelectedNoteIds?: (updater: Set<string> | ((prev: Set<string>) => Set<string>)) => void
  selectedFolderIds?: Set<string>
  setSelectedFolderIds?: (updater: Set<string> | ((prev: Set<string>) => Set<string>)) => void
  setSidebarFocus?: (focus: SidebarFocusTarget) => void
  clearSelection?: () => void
  saveSnippet: (snippet: Snippet) => Promise<void>
  loadWorkspace: () => Promise<void>
  setExpandedFolders: (updater: Set<string> | ((prev: Set<string>) => Set<string>)) => void
}

interface ExplorerDndResult {
  sensors: SensorDescriptor<SensorOptions>[]
  autoScrollConfig: { canScroll: (element: Element) => boolean }
  activeListDragItem: DragItemData | null
  setActiveListDragItem: React.Dispatch<React.SetStateAction<DragItemData | null>>
  currentOverId: string | null
  dragOverFolderId: string | null
  handleListDragStart: (event: DragStartEvent) => void
  handleListDragOver: (event: DragOverEvent) => void
  handleListDragCancel: () => void
  handleListDragEnd: (event: DragEndEvent) => Promise<void>
}

/**
 * Main File Explorer drag-and-drop hook.
 * Coordinates sensors, hover highlights, tab/composer drop detection, folder moves,
 * and persisted custom ordering (`noteOrder`) across Notes, Canvases, and PDFs.
 */
export function useExplorerDnd({
  allSnippets,
  flatTree,
  selectedNoteIds,
  setSelectedNoteIds,
  selectedFolderIds,
  setSelectedFolderIds,
  setSidebarFocus,
  clearSelection,
  saveSnippet,
  loadWorkspace,
  setExpandedFolders
}: UseExplorerDndParams): ExplorerDndResult {
  const [activeListDragItem, setActiveListDragItem] = useState<DragItemData | null>(null)
  const [currentOverId, setCurrentOverId] = useState<string | null>(null)
  const [dragOverFolderId, setDragOverFolderId] = useState<string | null>(null)
  const dragOverFolderIdRef = useRef<string | null>(null)
  const autoSelectedOnDragRef = useRef(false)
  const pointerPosRef = useRef({ x: 0, y: 0 })

  // O(1) snippetId -> folderId and snippetId -> section maps so onDragOver / onDragEnd
  // never do linear scans and can enforce strict per-section DnD isolation.
  const { snippetFolderMap, snippetSectionMap } = useMemo(() => {
    const folderMap = new Map<string, string>()
    const sectionMap = new Map<string, ExplorerSectionId>()
    for (let i = 0; i < allSnippets.length; i++) {
      const s = allSnippets[i]
      if (s.folderId) folderMap.set(s.id, s.folderId)
      sectionMap.set(s.id, getSnippetSection(s))
    }
    return { snippetFolderMap: folderMap, snippetSectionMap: sectionMap }
  }, [allSnippets])

  // Only auto-scroll scrollable containers inside the File Explorer while the pointer is inside them.
  // Prevents the Explorer list from scrolling when dragging a file/folder over the Editor or TabBar.
  const autoScrollConfig = useMemo(
    () => ({
      canScroll(element: Element) {
        if (!element.closest('.start-section, .explorer-embedded-container, .unified-sidebar')) {
          return false
        }
        const { x, y } = pointerPosRef.current
        if (x === 0 && y === 0) return false
        const rect = element.getBoundingClientRect()
        return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
      }
    }),
    []
  )

  useEffect(() => {
    if (!activeListDragItem) {
      useTabDragStore.getState().setDropTarget(null)
      return
    }

    let rafId: number | null = null

    // Snapshot composer, canvas & workspace pane rects ONCE at drag start so pointermove
    // runs pure O(1) coordinate math with zero DOM queries or forced layouts per frame.
    const cachedComposerRects: Array<{ el: HTMLElement; rect: DOMRect }> = []
    const cachedCanvasRects: DOMRect[] = []
    const cachedPaneRects: Array<{ targetPane: string; rect: DOMRect }> = []
    let lastHoveredComposerEl: HTMLElement | null = null

    if (activeListDragItem.type === 'file') {
      const composerEls = document.querySelectorAll<HTMLElement>('.composer-card')
      for (let i = 0; i < composerEls.length; i++) {
        const r = composerEls[i].getBoundingClientRect()
        if (r.width > 0 && r.height > 0) {
          cachedComposerRects.push({ el: composerEls[i], rect: r })
        }
      }
      const canvasEls = document.querySelectorAll<HTMLElement>('.lumina-canvas-container')
      for (let i = 0; i < canvasEls.length; i++) {
        const r = canvasEls[i].getBoundingClientRect()
        if (r.width > 0 && r.height > 0) cachedCanvasRects.push(r)
      }
    }

    const paneEls = document.querySelectorAll<HTMLElement>('[data-workspace-pane]')
    for (let i = 0; i < paneEls.length; i++) {
      const targetPane = paneEls[i].getAttribute('data-workspace-pane')
      if (!targetPane) continue
      const r = paneEls[i].getBoundingClientRect()
      if (r.width > 0 && r.height > 0) {
        cachedPaneRects.push({ targetPane, rect: r })
      }
    }

    const onPointerMove = (e: PointerEvent) => {
      pointerPosRef.current.x = e.clientX
      pointerPosRef.current.y = e.clientY

      if (rafId !== null) return
      rafId = requestAnimationFrame(() => {
        rafId = null
        const x = pointerPosRef.current.x
        const y = pointerPosRef.current.y

        if (activeListDragItem.type === 'file') {
          // Priority 1: Lumina AI Composer (@mention drop target) — suppress pane drop overlay
          let hoveredComposerEl: HTMLElement | null = null
          for (let i = 0; i < cachedComposerRects.length; i++) {
            const { el, rect: cr } = cachedComposerRects[i]
            if (x >= cr.left && x <= cr.right && y >= cr.top && y <= cr.bottom) {
              hoveredComposerEl = el
              break
            }
          }
          if (hoveredComposerEl !== lastHoveredComposerEl) {
            lastHoveredComposerEl = hoveredComposerEl
            window.dispatchEvent(
              new CustomEvent('lumina:composer-drag-hover', {
                detail: { isOver: Boolean(hoveredComposerEl), composerEl: hoveredComposerEl }
              })
            )
          }
          if (hoveredComposerEl) {
            useTabDragStore.getState().setDropTarget(null)
            return
          }

          for (let i = 0; i < cachedCanvasRects.length; i++) {
            const cr = cachedCanvasRects[i]
            if (x >= cr.left && x <= cr.right && y >= cr.top && y <= cr.bottom) {
              useTabDragStore.getState().setDropTarget(null)
              return
            }
          }
        }

        let nextTarget: TabDropTarget | null = null
        for (let i = 0; i < cachedPaneRects.length; i++) {
          const { targetPane, rect: r } = cachedPaneRects[i]
          if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
            const zone = resolveDropZoneInRect(r, x, y, true)
            nextTarget = { targetPane, zone }
            break
          }
        }

        if (nextTarget && dragOverFolderIdRef.current !== null) {
          dragOverFolderIdRef.current = null
          setDragOverFolderId(null)
        }

        useTabDragStore.getState().setDropTarget(nextTarget)
      })
    }

    // Prevent embedded iframes (e.g. open PDFViewerTab) from swallowing pointermove during drag
    document.documentElement.classList.add('is-dragging-active')
    window.addEventListener('pointermove', onPointerMove, { passive: true })
    return () => {
      document.documentElement.classList.remove('is-dragging-active')
      if (rafId !== null) cancelAnimationFrame(rafId)
      window.removeEventListener('pointermove', onPointerMove)
      useTabDragStore.getState().setDropTarget(null)
      if (lastHoveredComposerEl) {
        window.dispatchEvent(
          new CustomEvent('lumina:composer-drag-hover', {
            detail: { isOver: false, composerEl: null }
          })
        )
      }
    }
  }, [activeListDragItem])

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 3
      }
    }),
    useSensor(TouchSensor, {
      activationConstraint: {
        delay: 200,
        tolerance: 5
      }
    })
  )

  /** Initializes drag state and resolves single vs. multi-selected items on drag start. */
  const handleListDragStart = useCallback(
    (event: DragStartEvent) => {
      const { active } = event
      const actCoords = getEventClientCoords(event.activatorEvent)
      if (actCoords) {
        pointerPosRef.current.x = actCoords.x
        pointerPosRef.current.y = actCoords.y
      }
      const activeData = active.data?.current as DndActiveData | undefined
      autoSelectedOnDragRef.current = false
      if (String(active.id).startsWith('drag-folder-')) {
        const folderId = String(active.id).replace('drag-folder-', '')
        const isFolderSelected = selectedFolderIds?.has(folderId)
        if (!isFolderSelected) {
          autoSelectedOnDragRef.current = true
          // Dragging an unselected folder: follow Windows behavior (select this folder, clear others)
          setSelectedFolderIds?.(new Set([folderId]))
          setSelectedNoteIds?.(new Set())
          setSidebarFocus?.('folder')
        }
        const draggedFolderIds =
          isFolderSelected && selectedFolderIds && selectedFolderIds.size > 0
            ? Array.from(selectedFolderIds)
            : [folderId]
        const draggedSnippetIds =
          isFolderSelected && selectedNoteIds.size > 0 ? Array.from(selectedNoteIds) : []
        const folderCount = draggedFolderIds.length + draggedSnippetIds.length
        setActiveListDragItem({
          type: 'folder',
          id: active.id,
          item: activeData?.item,
          draggedFolderIds,
          draggedSnippetIds,
          draggedSnippetIdSet: new Set(draggedSnippetIds),
          count: folderCount
        })
      } else {
        const activeSnippet =
          activeData?.snippet || allSnippets.find((s) => s.id === active.id)
        if (activeSnippet) {
          const fileId = String(active.id)
          const isFileSelected = selectedNoteIds.has(fileId)

          let draggedSnippetIds: string[]
          let draggedFolderIds: string[] = []
          if (isFileSelected) {
            // Dragging an already-selected item: drag entire group (including any bulk-selected folders)
            draggedSnippetIds = selectedNoteIds.size > 1 ? Array.from(selectedNoteIds) : [fileId]
            if (selectedFolderIds && selectedFolderIds.size > 0) {
              draggedFolderIds = Array.from(selectedFolderIds)
            }
          } else {
            autoSelectedOnDragRef.current = true
            // Dragging an unselected item: deselect previous items and select only this item
            setSelectedNoteIds?.(new Set([fileId]))
            setSelectedFolderIds?.(new Set())
            setSidebarFocus?.('note')
            draggedSnippetIds = [fileId]
          }

          setActiveListDragItem({
            type: 'file',
            id: active.id,
            snippet: activeSnippet,
            draggedSnippetIds,
            draggedSnippetIdSet: new Set(draggedSnippetIds),
            draggedFolderIds,
            count: draggedSnippetIds.length + draggedFolderIds.length,
            depth: 0
          })
        }
      }
    },
    [allSnippets, selectedNoteIds, selectedFolderIds, setSelectedNoteIds, setSelectedFolderIds, setSidebarFocus]
  )

  /** Updates hovered folder target during Notes drags (isolated from Canvases/PDFs). */
  const handleListDragOver = useCallback(
    (event: DragOverEvent) => {
      const overId = event.over?.id ? String(event.over.id) : null
      const activeId = event.active?.id ? String(event.active.id) : ''
      const activeSection: ExplorerSectionId = activeId.startsWith('drag-folder-')
        ? 'notes'
        : snippetSectionMap.get(activeId) || 'notes'

      // Canvases and PDFs live in their own flat sections and can never be dropped into Notes folders.
      if (activeSection !== 'notes') {
        if (dragOverFolderIdRef.current !== null) {
          dragOverFolderIdRef.current = null
          setDragOverFolderId(null)
        }
        return
      }

      let candidate: string | null = null

      if (overId && overId.startsWith('folder-')) {
        candidate = overId.slice('folder-'.length)
      } else if (overId && overId.startsWith('drag-folder-')) {
        candidate = overId.slice('drag-folder-'.length)
      } else if (overId && overId !== 'root-drop-zone') {
        // Only highlight a folder when hovering over another item inside the Notes section
        if (snippetSectionMap.get(overId) === 'notes') {
          candidate = snippetFolderMap.get(overId) || null
        }
      }

      let nextFolderId: string | null = null
      if (candidate) {
        if (activeId.startsWith('drag-folder-')) {
          const draggedFolder = activeId.slice('drag-folder-'.length)
          // Never highlight the dragged folder itself or its own descendants as a drop target
          if (candidate !== draggedFolder && !candidate.startsWith(`${draggedFolder}/`)) {
            nextFolderId = candidate
          }
        } else {
          nextFolderId = candidate
        }
      }

      if (dragOverFolderIdRef.current !== nextFolderId) {
        dragOverFolderIdRef.current = nextFolderId
        setDragOverFolderId(nextFolderId)
      }
    },
    [snippetFolderMap, snippetSectionMap]
  )

  /** Resets all transient drag/hover/tab-drop state when a drag is cancelled. */
  const handleListDragCancel = useCallback(() => {
    setCurrentOverId(null)
    dragOverFolderIdRef.current = null
    setDragOverFolderId(null)
    setActiveListDragItem(null)
    useTabDragStore.getState().setDropTarget(null)
    if (autoSelectedOnDragRef.current) {
      autoSelectedOnDragRef.current = false
      clearSelection?.()
    }
  }, [clearSelection])

  /** Commits drop target action: AI Composer @mention, TabBar split, Canvas/PDF sort, or folder move. */
  const handleListDragEnd = useCallback(
    async (event: DragEndEvent) => {
      setCurrentOverId(null)
      dragOverFolderIdRef.current = null
      setDragOverFolderId(null)
      const dragItem = activeListDragItem
      setActiveListDragItem(null)
      useTabDragStore.getState().setDropTarget(null)
      if (autoSelectedOnDragRef.current) {
        autoSelectedOnDragRef.current = false
        clearSelection?.()
      }
      const { active, over, delta } = event
      const activeData = active.data?.current as DndActiveData | undefined
      const activatorCoords = getEventClientCoords(event.activatorEvent)

      const dropX =
        pointerPosRef.current.x ||
        (activatorCoords ? activatorCoords.x + (delta?.x || 0) : 0)
      const dropY =
        pointerPosRef.current.y ||
        (activatorCoords ? activatorCoords.y + (delta?.y || 0) : 0)

      // Priority 1: Check if dropped onto a Lumina AI Composer card to insert as @mention
      if (dragItem?.type === 'file' && dropX > 0 && dropY > 0) {
        let targetComposer: HTMLElement | null = null
        const composerEls = document.querySelectorAll<HTMLElement>('.composer-card')
        for (let i = 0; i < composerEls.length; i++) {
          const r = composerEls[i].getBoundingClientRect()
          if (r.width > 0 && r.height > 0 && dropX >= r.left && dropX <= r.right && dropY >= r.top && dropY <= r.bottom) {
            targetComposer = composerEls[i]
            break
          }
        }
        if (!targetComposer) {
          const el = document.elementFromPoint(dropX, dropY)
          targetComposer = (el?.closest('.composer-card') as HTMLElement | null) ?? null
        }

        if (targetComposer) {
          useTabDragStore.getState().setDropTarget(null)
          window.dispatchEvent(
            new CustomEvent('lumina:composer-drag-hover', {
              detail: { isOver: false, composerEl: null }
            })
          )
          const idsToMention = dragItem?.draggedSnippetIds?.length
            ? dragItem.draggedSnippetIds
            : [String(active.id)]
          let snippetsToMention = (allSnippets || []).filter((s) => idsToMention.includes(s.id))
          if (snippetsToMention.length === 0) {
            const directSnippet = dragItem?.snippet || activeData?.snippet
            if (directSnippet) snippetsToMention = [directSnippet]
          }
          if (snippetsToMention.length > 0) {
            window.dispatchEvent(
              new CustomEvent('lumina:composer-drop-note', {
                detail: {
                  notes: snippetsToMention,
                  composerEl: targetComposer
                }
              })
            )
            return
          }
        }
      }

      let targetCanvas: Element | null = null
      const canvasContainers = document.querySelectorAll('.lumina-draw-root, .lumina-canvas-container')
      for (const canvas of canvasContainers) {
        const r = canvas.getBoundingClientRect()
        if (dropX >= r.left && dropX <= r.right && dropY >= r.top && dropY <= r.bottom) {
          targetCanvas = canvas
          break
        }
      }

      if (!targetCanvas && dropX > 0 && dropY > 0) {
        const el = document.elementFromPoint(dropX, dropY)
        targetCanvas = el?.closest('.lumina-draw-root, .lumina-canvas-container') ?? null
      }

      if (!targetCanvas && !over) {
        for (const canvas of canvasContainers) {
          const r = canvas.getBoundingClientRect()
          if (r.width > 50 && r.height > 50 && dropX >= r.left - 50) {
            targetCanvas = canvas
            break
          }
        }
      }

      if (targetCanvas) {
        const idsToDrop = dragItem?.draggedSnippetIds?.length
          ? dragItem.draggedSnippetIds
          : [String(active.id)]
        let snippetsToDrop = (allSnippets || []).filter((s) => idsToDrop.includes(s.id))

        if (snippetsToDrop.length === 0) {
          const directSnippet = dragItem?.snippet || activeData?.snippet
          if (directSnippet) {
            snippetsToDrop = [directSnippet]
          }
        }

        if (snippetsToDrop.length > 0) {
          window.dispatchEvent(
            new CustomEvent('lumina:canvas-drop-item', {
              detail: {
                snippets: snippetsToDrop,
                clientX: dropX,
                clientY: dropY
              }
            })
          )
          return
        }
      }

      // Check if dropped onto workspace / editor pane or TabBar (and not a canvas) to open all dragged files/folders as tabs
      if (!targetCanvas && (dragItem?.type === 'file' || dragItem?.type === 'folder')) {
        const workspaceEl = document.querySelector('.shell-center-workspace')
        if (workspaceEl) {
          const r = workspaceEl.getBoundingClientRect()
          const isOverWorkspace =
            dropX >= r.left && dropX <= r.right && dropY >= r.top && dropY <= r.bottom
          if (isOverWorkspace) {
            useTabDragStore.getState().setDropTarget(null)
            const explicitIds = new Set<string>(
              dragItem.draggedSnippetIds?.length
                ? dragItem.draggedSnippetIds
                : dragItem.type === 'file'
                  ? [String(active.id)]
                  : []
            )
            const normFolders = (
              dragItem.draggedFolderIds?.length
                ? dragItem.draggedFolderIds
                : dragItem.type === 'folder'
                  ? [String(active.id).replace('drag-folder-', '')]
                  : []
            ).map((f) => f.replace(/\\/g, '/').replace(/^\/+|\/+$/g, ''))

            const seenIds = new Set<string>()
            const snippetsToOpen: Snippet[] = []
            for (const s of allSnippets || []) {
              if (seenIds.has(s.id)) continue
              let include = explicitIds.has(s.id)
              if (!include && normFolders.length > 0 && s.folderId) {
                const sf = s.folderId.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
                for (let i = 0; i < normFolders.length; i++) {
                  const nf = normFolders[i]
                  if (sf === nf || sf.startsWith(`${nf}/`)) {
                    include = true
                    break
                  }
                }
              }
              if (include) {
                seenIds.add(s.id)
                snippetsToOpen.push(s)
              }
            }
            if (snippetsToOpen.length === 0 && dragItem?.snippet) {
              snippetsToOpen.push(dragItem.snippet)
            }

            if (snippetsToOpen.length > 0) {
              const paneEls = document.querySelectorAll<HTMLElement>('[data-workspace-pane]')
              let targetPaneId = useWorkspaceStore.getState().focusedPane || 'primary'
              let dropZone: 'left' | 'right' | 'top' | 'bottom' | 'center' | 'tabbar' = 'center'
              for (let i = 0; i < paneEls.length; i++) {
                const pr = paneEls[i].getBoundingClientRect()
                if (dropX >= pr.left && dropX <= pr.right && dropY >= pr.top && dropY <= pr.bottom) {
                  targetPaneId = paneEls[i].getAttribute('data-workspace-pane') || targetPaneId
                  dropZone = resolveDropZoneInRect(pr, dropX, dropY, true)
                  break
                }
              }

              const store = useWorkspaceStore.getState()
              if (
                dropZone === 'left' ||
                dropZone === 'right' ||
                dropZone === 'top' ||
                dropZone === 'bottom'
              ) {
                const direction = dropZone === 'top' || dropZone === 'bottom' ? 'horizontal' : 'vertical'
                const position = dropZone === 'left' || dropZone === 'top' ? 'before' : 'after'
                store.splitPane(direction, snippetsToOpen[0].id, targetPaneId, position)
                const newPaneId = useWorkspaceStore.getState().focusedPane
                for (let i = 1; i < snippetsToOpen.length; i++) {
                  useWorkspaceStore.getState().setPaneActiveTabId(newPaneId, snippetsToOpen[i].id)
                }
              } else {
                for (const s of snippetsToOpen) {
                  store.setPaneActiveTabId(targetPaneId, s.id)
                }
              }
              clearSelection?.()
              return
            }
          }
        }
      }

      if (!over || active.id === over.id) return

      // --- 1. Dropping a folder (Notes section only) ---
      if (String(active.id).startsWith('drag-folder-')) {
        const sourceFolderId = String(active.id).replace('drag-folder-', '')
        let targetFolderId: string | null = null

        if (over.id === 'root-drop-zone') {
          targetFolderId = ''
        } else if (String(over.id).startsWith('folder-') || String(over.id).startsWith('drag-folder-')) {
          targetFolderId = String(over.id).replace('folder-', '').replace('drag-folder-', '')
        } else {
          const overSnippet = allSnippets.find((s) => s.id === String(over.id))
          // Reject dropping a Notes folder onto a Canvas or PDF item
          if (overSnippet && getSnippetSection(overSnippet) === 'notes') {
            targetFolderId = overSnippet.folderId || ''
          }
        }

        if (targetFolderId !== null) {
          if (sourceFolderId !== targetFolderId && !targetFolderId.startsWith(sourceFolderId + '/')) {
            const folderName = sourceFolderId.split('/').pop()!
            const newPath = targetFolderId ? `${targetFolderId}/${folderName}` : folderName
            if (newPath !== sourceFolderId) {
              try {
                await getExplorerApi()?.renameFolder?.(sourceFolderId, newPath)
                if (targetFolderId) {
                  setExpandedFolders((prev: Set<string>) => new Set(prev).add(targetFolderId!))
                }
                await loadWorkspace()
                setSelectedFolderIds?.((prev) => {
                  const next = new Set(prev)
                  next.delete(sourceFolderId)
                  return next
                })
                clearSelection?.()
              } catch (e) {
                console.error('Failed to move folder into target folder:', e)
              }
            }
          }
        }
        return
      }

      // --- 2. Dropping file(s) (single or bulk multi-selection) ---
      const idsToMove = dragItem?.draggedSnippetIds?.length
        ? dragItem.draggedSnippetIds
        : [String(active.id)]

      // If user dropped inside their own multi-selection and didn't drop on folder/root, nothing to move
      if (
        idsToMove.includes(String(over.id)) &&
        !String(over.id).startsWith('folder-') &&
        !String(over.id).startsWith('drag-folder-') &&
        over.id !== 'root-drop-zone'
      ) {
        return
      }

      const snippetsToMove = allSnippets.filter((s) => idsToMove.includes(s.id))
      if (snippetsToMove.length === 0) return

      // Enforce strict per-section DnD isolation:
      // - Notes (.md) can only be dropped onto Notes folders/files or vault root.
      // - Canvases (.canvas) can only be reordered within the Canvases section.
      // - PDFs (.pdf) can only be reordered within the PDFs section.
      const activeSection = getSnippetSection(snippetsToMove[0])
      const isMixedSectionSelection = snippetsToMove.some(
        (s) => getSnippetSection(s) !== activeSection
      )
      if (isMixedSectionSelection) return

      let targetFolderId: string | null = null
      let overSnippet: Snippet | null = null

      if (over.id === 'root-drop-zone') {
        if (activeSection !== 'notes') return
        targetFolderId = ''
      } else if (String(over.id).startsWith('folder-') || String(over.id).startsWith('drag-folder-')) {
        if (activeSection !== 'notes') return
        targetFolderId = String(over.id).replace('folder-', '').replace('drag-folder-', '')
      } else {
        const found = allSnippets.find((s) => s.id === String(over.id))
        if (!found) return
        if (getSnippetSection(found) !== activeSection) return
        overSnippet = found
        // For Canvases and PDFs (flat sections), only reorder visually via noteOrder;
        // never relocate them across disk folders when reordering in the sidebar.
        targetFolderId = activeSection === 'notes' ? found.folderId || '' : null
      }

      if (activeSection !== 'notes') {
        if (overSnippet) {
          const currentListIds = allSnippets.map((s) => s.id)
          const overIdStr = String(over.id)
          let newOrder: string[]
          if (idsToMove.length === 1) {
            const oldIdx = currentListIds.indexOf(idsToMove[0])
            const newIdx = currentListIds.indexOf(overIdStr)
            newOrder =
              oldIdx !== -1 && newIdx !== -1
                ? arrayMove(currentListIds, oldIdx, newIdx)
                : currentListIds
          } else {
            const remaining = currentListIds.filter((id) => !idsToMove.includes(id))
            const overIdx = remaining.indexOf(overIdStr)
            const insertIdx = overIdx === -1 ? remaining.length : overIdx
            newOrder = [
              ...remaining.slice(0, insertIdx),
              ...idsToMove,
              ...remaining.slice(insertIdx)
            ]
          }
          useSettingsStore.getState().updateSettings({
            noteOrder: newOrder,
            sortBy: 'custom'
          })
        }
        return
      }

      if (targetFolderId !== null) {
        const migratedImages = new Map<string, string>()
        let hasFolderChanged = false
        const moves: Array<{ oldRelPath: string; newRelPath: string }> = []
        const fallbackMoves: Array<{ snippet: Snippet; targetFolder: string; oldRel: string; newRel: string }> = []

        for (const s of snippetsToMove) {
          const normSource = (s.folderId || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
          const normTarget = (targetFolderId || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')

          if (normSource !== normTarget) {
            hasFolderChanged = true
            const fileName =
              s.fileName || (s.relativePath ? s.relativePath.split('/').pop() : `${s.title}.md`)
            const oldRel = s.relativePath || (normSource ? `${normSource}/${fileName}` : fileName)
            const newRel = normTarget ? `${normTarget}/${fileName}` : fileName

            if (oldRel && newRel && oldRel !== newRel) {
              moves.push({ oldRelPath: oldRel, newRelPath: newRel })
              fallbackMoves.push({ snippet: s, targetFolder: normTarget, oldRel, newRel })
              if (s.type === 'image' || s.type === 'pdf') {
                migratedImages.set(s.id, newRel)
              }
            }
          }
        }

        if (moves.length > 0) {
          const explorerApi = getExplorerApi()
          let batchSuccess = false
          if (explorerApi?.moveFiles) {
            try {
              const res = await explorerApi.moveFiles(moves)
              batchSuccess = res?.success ?? true
            } catch (err) {
              console.warn('[ExplorerDnd] api.moveFiles failed, falling back to sequential move:', err)
            }
          }

          if (!batchSuccess) {
            for (const fb of fallbackMoves) {
              let moved = false
              if (explorerApi?.moveFile) {
                try {
                  await explorerApi.moveFile(fb.oldRel, fb.newRel)
                  moved = true
                } catch (e) {
                  console.warn('[ExplorerDnd] api.moveFile fallback failed:', e)
                }
              }
              if (!moved) {
                await saveSnippet({ ...fb.snippet, folderId: fb.targetFolder })
              }
            }
          }
        }

        if (targetFolderId) {
          setExpandedFolders((prev: Set<string>) => new Set(prev).add(targetFolderId!))
        }

        // If dropped onto a specific note row, reorder the entire block of dragged snippets next to that note
        if (overSnippet) {
          const currentListIds = allSnippets.map((s) => s.id)
          const remaining = currentListIds.filter((id) => !idsToMove.includes(id))
          const overIdx = remaining.indexOf(String(over.id))
          const insertIdx = overIdx === -1 ? remaining.length : overIdx
          const newOrder = [
            ...remaining.slice(0, insertIdx),
            ...idsToMove,
            ...remaining.slice(insertIdx)
          ]
          useSettingsStore.getState().updateSettings({
            noteOrder: newOrder,
            sortBy: 'custom'
          })
        }

        if (hasFolderChanged) {
          await loadWorkspace()
          if (migratedImages.size > 0) {
            patchStoreForMigratedImages(migratedImages)
          }
        }

        if (setSelectedNoteIds) {
          setSelectedNoteIds((prev) => {
            const next = new Set(prev)
            idsToMove.forEach((id) => next.delete(id))
            return next
          })
        }
        if (clearSelection) {
          clearSelection()
        }
      }
    },
    [activeListDragItem, allSnippets, saveSnippet, loadWorkspace, setExpandedFolders, setSelectedNoteIds, setSelectedFolderIds, clearSelection]
  )

  return {
    sensors,
    autoScrollConfig,
    activeListDragItem,
    setActiveListDragItem,
    currentOverId,
    dragOverFolderId,
    handleListDragStart,
    handleListDragOver,
    handleListDragCancel,
    handleListDragEnd
  }
}
