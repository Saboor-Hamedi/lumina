import { useCallback, useEffect, useRef, useState } from 'react'
import type React from 'react'

interface UseMetadataDragParams {
  noteId: string | null
  listRef: React.RefObject<HTMLDivElement | null>
  onReorder: (sourceKey: string, targetKey: string) => void
}

export interface UseMetadataDragResult {
  draggedKey: string | null
  dropTargetKey: string | null
  ghostRef: React.RefObject<HTMLDivElement | null>
  ghostPosRef: React.MutableRefObject<{ x: number; y: number }>
  handleRowPointerDown: (e: React.PointerEvent<HTMLDivElement>, sourceKey: string) => void
}

const GHOST_OFFSET_X = 12
const GHOST_OFFSET_Y = -12

/**
 * Lightweight pointer-drag reordering hook for metadata property rows.
 * Renders a cursor-tip floating portal pill with zero per-frame layout reflows.
 */
export function useMetadataDrag({
  noteId,
  listRef,
  onReorder
}: UseMetadataDragParams): UseMetadataDragResult {
  const [draggedKey, setDraggedKey] = useState<string | null>(null)
  const [dropTargetKey, setDropTargetKey] = useState<string | null>(null)
  const ghostRef = useRef<HTMLDivElement | null>(null)
  const ghostPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 })
  const dragCleanupRef = useRef<(() => void) | null>(null)
  const onReorderRef = useRef(onReorder)
  onReorderRef.current = onReorder

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.()
    }
  }, [])

  const handleRowPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>, sourceKey: string) => {
      if (e.button !== 0 || !noteId) return
      const target = e.target as HTMLElement | null
      if (target?.closest('input, label, textarea, button, a, [role="listbox"], [role="dialog"]')) {
        return
      }

      const startX = e.clientX
      const startY = e.clientY
      let active = false
      let currentTargetKey: string | null = null
      let prevCursor = ''
      let prevUserSelect = ''
      let rafId: number | null = null
      let cachedRows: Array<{ key: string; rect: DOMRect }> = []

      const positionGhost = (clientX: number, clientY: number) => {
        const x = clientX + GHOST_OFFSET_X
        const y = clientY + GHOST_OFFSET_Y
        ghostPosRef.current = { x, y }
        if (ghostRef.current) {
          ghostRef.current.style.transform = `translate3d(${x}px, ${y}px, 0)`
        }
      }

      const snapshotRowRects = () => {
        cachedRows = []
        const container = listRef.current
        if (!container) return
        const rowEls = container.querySelectorAll<HTMLElement>('[data-prop-key]')
        for (const el of rowEls) {
          const key = el.getAttribute('data-prop-key')
          if (key) cachedRows.push({ key, rect: el.getBoundingClientRect() })
        }
      }

      const cleanup = () => {
        window.removeEventListener('pointermove', onPointerMove)
        window.removeEventListener('pointerup', onPointerUp)
        window.removeEventListener('pointercancel', onPointerCancel)
        window.removeEventListener('keydown', onKeyDown)
        if (rafId !== null) {
          cancelAnimationFrame(rafId)
          rafId = null
        }
        if (active) {
          document.body.style.cursor = prevCursor
          document.body.style.userSelect = prevUserSelect
        }
        dragCleanupRef.current = null
      }

      const onPointerCancel = () => {
        cleanup()
        if (active) {
          setDraggedKey(null)
          setDropTargetKey(null)
        }
      }

      const onKeyDown = (ev: KeyboardEvent) => {
        if (ev.key === 'Escape') {
          onPointerCancel()
        }
      }

      const onPointerMove = (ev: PointerEvent) => {
        if (!active) {
          if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 4) return
          active = true
          prevCursor = document.body.style.cursor
          prevUserSelect = document.body.style.userSelect
          document.body.style.cursor = 'grabbing'
          document.body.style.userSelect = 'none'
          snapshotRowRects()
          positionGhost(ev.clientX, ev.clientY)
          setDraggedKey(sourceKey)
        } else {
          if (rafId !== null) cancelAnimationFrame(rafId)
          rafId = requestAnimationFrame(() => {
            positionGhost(ev.clientX, ev.clientY)
            rafId = null
          })
        }

        // O(N) pure coordinate math against cached rects (zero layout reflow per frame)
        let hitKey: string | null = null
        for (let i = 0; i < cachedRows.length; i++) {
          const { key, rect } = cachedRows[i]
          if (
            ev.clientX >= rect.left - 6 &&
            ev.clientX <= rect.right + 6 &&
            ev.clientY >= rect.top - 2 &&
            ev.clientY <= rect.bottom + 2
          ) {
            hitKey = key
            break
          }
        }

        const nextTarget = hitKey && hitKey !== sourceKey ? hitKey : null
        if (nextTarget !== currentTargetKey) {
          currentTargetKey = nextTarget
          setDropTargetKey(nextTarget)
        }
      }

      const onPointerUp = () => {
        cleanup()
        if (active) {
          const finalTarget = currentTargetKey
          setDraggedKey(null)
          setDropTargetKey(null)
          if (finalTarget && finalTarget !== sourceKey) {
            onReorderRef.current(sourceKey, finalTarget)
          }
        }
      }

      dragCleanupRef.current?.()
      dragCleanupRef.current = cleanup
      window.addEventListener('pointermove', onPointerMove)
      window.addEventListener('pointerup', onPointerUp)
      window.addEventListener('pointercancel', onPointerCancel)
      window.addEventListener('keydown', onKeyDown)
    },
    [noteId, listRef]
  )

  return {
    draggedKey,
    dropTargetKey,
    ghostRef,
    ghostPosRef,
    handleRowPointerDown
  }
}
