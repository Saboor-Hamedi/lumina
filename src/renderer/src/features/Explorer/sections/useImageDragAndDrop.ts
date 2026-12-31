/**
 * useImageDragAndDrop.ts
 *
 * Manages @dnd-kit sensors, collision detection, cross-surface pointer-move drop
 * highlighting (albums, video/image grids, carousels, editor), and drop execution.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  PointerSensor,
  closestCenter,
  pointerWithin,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent
} from '@dnd-kit/core'
import {
  clearEditorDropIndicator,
  updateEditorDropIndicator
} from '../../media/hooks/editorDropIndicator'
import {
  VIDEO_EXT_RE,
  assignImagesToFolder,
  removeImagesFromAllFolders,
  type ImageFolderMap,
  type WorkspaceImageItem
} from '../utils/imageCollections'

export interface UseImageDragAndDropParams {
  items: WorkspaceImageItem[]
  selectedPaths: Set<string>
  folders: ImageFolderMap
  listRef: React.RefObject<HTMLDivElement | null>
  persistFolders: (next: ImageFolderMap) => void
  clearSelection: () => void
  handleInsertGroupIntoEditor: (
    batchItems: WorkspaceImageItem[],
    clientX?: number,
    clientY?: number
  ) => void
  reorderByPaths: (fromRelPath: string, toRelPath: string) => void
}

export function useImageDragAndDrop({
  items,
  selectedPaths,
  folders,
  listRef,
  persistFolders,
  clearSelection,
  handleInsertGroupIntoEditor,
  reorderByPaths
}: UseImageDragAndDropParams) {
  const [activeId, setActiveId] = useState<string | null>(null)
  const [activeCardWidth, setActiveCardWidth] = useState<number | null>(null)
  const pointerPosRef = useRef<{ x: number; y: number } | null>(null)
  const activeGridTargetRef = useRef<HTMLElement | null>(null)
  const activeGroupTargetRef = useRef<HTMLElement | null>(null)
  const activeAlbumTargetRef = useRef<HTMLElement | null>(null)

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))

  const sidebarCollisionDetection = useCallback<CollisionDetection>(
    (args) => {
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
    },
    [listRef]
  )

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

  const handleDragStart = useCallback((event: DragStartEvent) => {
    setActiveId(String(event.active.id))
    const w = event.active.rect.current.initial?.width
    setActiveCardWidth(typeof w === 'number' && w > 20 ? w : null)
  }, [])

  const handleDragCancel = useCallback(() => {
    setActiveId(null)
    setActiveCardWidth(null)
    pointerPosRef.current = null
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

        const albumDrop = hit?.closest('[data-image-album-drop]') as HTMLElement | null
        if (albumDrop) {
          const target = albumDrop.dataset.imageAlbumDrop || ''
          const batch = selectedPaths.has(draggedId) ? Array.from(selectedPaths) : [draggedId]
          if (target === '__root__') {
            persistFolders(removeImagesFromAllFolders(folders, batch))
            clearSelection()
            window.dispatchEvent(
              new CustomEvent('show-toast', {
                detail: {
                  message: `Moved ${batch.length} item${batch.length === 1 ? '' : 's'} out of album`,
                  type: 'success',
                  duration: 1500
                }
              })
            )
          } else if (target) {
            persistFolders(assignImagesToFolder(folders, target, batch))
            clearSelection()
            window.dispatchEvent(
              new CustomEvent('show-toast', {
                detail: {
                  message: `Moved ${batch.length} item${batch.length === 1 ? '' : 's'} to "${target}"`,
                  type: 'success',
                  duration: 1500
                }
              })
            )
          }
          return
        }

        const isDraggingVideo = VIDEO_EXT_RE.test(draggedItem.relPath)
        if (isDraggingVideo) {
          const vGridEl = hit?.closest('.cm-video-grid') as HTMLElement | null
          if (vGridEl) {
            window.dispatchEvent(
              new CustomEvent('lumina-sidebar-video-group-drop', {
                detail: {
                  targetKind: 'grid',
                  targetEl: vGridEl,
                  relPath: draggedItem.relPath,
                  alt: draggedItem.alt
                }
              })
            )
            return
          }
          const vGroup = hit?.closest(
            '.cm-video-card:not(.cm-video-carousel-card), .cm-video-carousel-wrapper'
          ) as HTMLElement | null
          if (vGroup) {
            window.dispatchEvent(
              new CustomEvent('lumina-sidebar-video-group-drop', {
                detail: {
                  targetKind: 'video',
                  targetEl: vGroup,
                  relPath: draggedItem.relPath,
                  alt: draggedItem.alt
                }
              })
            )
            return
          }
        } else {
          const gridEl = hit?.closest('.cm-image-grid') as HTMLElement | null
          if (gridEl) {
            gridEl.dispatchEvent(
              new CustomEvent('lumina-sidebar-image-drop', {
                detail: { relPath: draggedItem.relPath, alt: draggedItem.alt }
              })
            )
            return
          }
          const groupTarget = hit?.closest(
            '.cm-image-card, .cm-image-carousel-wrapper'
          ) as HTMLElement | null
          if (groupTarget) {
            groupTarget.dispatchEvent(
              new CustomEvent('lumina-sidebar-image-group-drop', {
                detail: { relPath: draggedItem.relPath, alt: draggedItem.alt }
              })
            )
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
          if (batchItems.length > 1) clearSelection()
          return
        }
      }

      const { over } = event
      if (over && draggedId !== String(over.id)) {
        reorderByPaths(draggedId, String(over.id))
      }
    },
    [
      items,
      selectedPaths,
      folders,
      persistFolders,
      clearSelection,
      handleInsertGroupIntoEditor,
      reorderByPaths
    ]
  )

  return {
    activeId,
    activeCardWidth,
    sensors,
    sidebarCollisionDetection,
    handleDragStart,
    handleDragEnd,
    handleDragCancel
  }
}
