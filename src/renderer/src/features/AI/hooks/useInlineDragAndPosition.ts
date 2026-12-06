import { useState, useLayoutEffect, useRef, useCallback, useMemo, RefObject, CSSProperties, MouseEvent } from 'react'

export interface InlineAnchorRect {
  top: number
  bottom: number
  left: number
  right: number
  width: number
  height: number
}

export interface ModalPosition {
  top: string | number
  left: string | number
  transform?: string
}

export interface UseInlineDragAndPositionProps {
  editorView: any
  isOpen: boolean
  cursorPosition?: number | null
  anchorRect?: InlineAnchorRect | null
}

export interface UseInlineDragAndPositionReturn {
  modalRef: RefObject<HTMLDivElement | null>
  modalPosition: ModalPosition
  isDragging: boolean
  handleDragStart: (e: MouseEvent<HTMLDivElement>) => void
  modalStyle: CSSProperties
}

function placeBelowRect(
  rect: { top: number; bottom: number; left: number; right?: number },
  alignRightEdge = false
): ModalPosition {
  const modalWidth = Math.min(440, Math.max(260, window.innerWidth - 24))
  const estimatedHeight = 96
  const margin = 12

  let top = rect.bottom + 8
  if (top + estimatedHeight > window.innerHeight - margin) {
    top = Math.max(margin, rect.top - estimatedHeight - 8)
  }
  top = Math.max(margin, Math.min(window.innerHeight - estimatedHeight - margin, top))

  let left =
    alignRightEdge && typeof rect.right === 'number' ? rect.right - modalWidth : rect.left
  if (left + modalWidth > window.innerWidth - margin) {
    left = window.innerWidth - modalWidth - margin
  }
  if (left < margin) left = margin

  return {
    top: `${Math.round(top)}px`,
    left: `${Math.round(left)}px`,
    transform: 'none'
  }
}

/**
 * Custom hook for silky-smooth dragging and viewport-aware positioning of InlineLumina modal.
 * - Button trigger (`anchorRect`): opens directly underneath the clicked button.
 * - Keyboard trigger (`Ctrl+K` / slash): opens directly underneath the active editor cursor.
 */
export const useInlineDragAndPosition = ({
  editorView,
  isOpen,
  cursorPosition,
  anchorRect
}: UseInlineDragAndPositionProps): UseInlineDragAndPositionReturn => {
  const modalRef = useRef<HTMLDivElement | null>(null)
  const [isDragging, setIsDragging] = useState<boolean>(false)

  const getInitialPosition = useCallback((): ModalPosition => {
    // 1. Opened via clicking an icon/button -> open directly under that button
    if (anchorRect && (anchorRect.width > 0 || anchorRect.height > 0)) {
      const preferRightAlign = anchorRect.left > window.innerWidth * 0.55
      return placeBelowRect(anchorRect, preferRightAlign)
    }

    // 2. Opened via Ctrl+K / editor shortcut -> open directly under the editor cursor
    //    (do NOT require editorView.hasFocus, which can already be false when a toolbar/menu triggered it)
    if (editorView?.state?.selection?.main) {
      try {
        const docLen = editorView.state.doc?.length ?? 0
        const sel = editorView.state.selection.main
        const rawPos = typeof cursorPosition === 'number' ? cursorPosition : sel.head ?? sel.from
        const safePos = Math.max(0, Math.min(rawPos, docLen))
        const coords = editorView.coordsAtPos(safePos)
        if (coords && Number.isFinite(coords.bottom) && Number.isFinite(coords.left)) {
          return placeBelowRect(coords, false)
        }
      } catch {
        // Fall through to DOM selection / center fallback
      }
    }

    // 3. Fallback to native DOM selection rect if available
    if (typeof window !== 'undefined' && window.getSelection) {
      try {
        const domSel = window.getSelection()
        if (domSel && domSel.rangeCount > 0) {
          const domRect = domSel.getRangeAt(0).getBoundingClientRect()
          if (domRect && (domRect.top > 0 || domRect.left > 0)) {
            return placeBelowRect(domRect, false)
          }
        }
      } catch {
        // Fall through
      }
    }

    // 4. Last-resort upper-center fallback
    const modalWidth = Math.min(440, Math.max(260, window.innerWidth - 24))
    return {
      top: '120px',
      left: `${Math.max(12, Math.round((window.innerWidth - modalWidth) / 2))}px`,
      transform: 'none'
    }
  }, [editorView, cursorPosition, anchorRect])

  const [modalPosition, setModalPosition] = useState<ModalPosition>(getInitialPosition)

  // Recompute synchronously before paint whenever opened or anchor changes (zero top-jump flash)
  useLayoutEffect(() => {
    if (isOpen && !isDragging) {
      setModalPosition(getInitialPosition())
    }
  }, [isOpen, isDragging, getInitialPosition])

  // Drag handler
  const handleDragStart = useCallback((e: MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()

    if (!modalRef.current) return
    const rect = modalRef.current.getBoundingClientRect()

    const startX = e.clientX
    const startY = e.clientY
    const initialLeft = rect.left
    const initialTop = rect.top

    setModalPosition({
      top: `${Math.round(initialTop)}px`,
      left: `${Math.round(initialLeft)}px`,
      transform: 'none'
    })
    setIsDragging(true)

    let rafId: number | null = null

    const onPointerMove = (moveEvent: PointerEvent) => {
      if (rafId) cancelAnimationFrame(rafId)
      rafId = requestAnimationFrame(() => {
        const deltaX = moveEvent.clientX - startX
        const deltaY = moveEvent.clientY - startY

        const modalWidth = rect.width
        const modalHeight = rect.height
        const maxLeft = window.innerWidth - modalWidth - 10
        const maxTop = window.innerHeight - modalHeight - 10

        const newLeft = Math.max(10, Math.min(maxLeft, initialLeft + deltaX))
        const newTop = Math.max(10, Math.min(maxTop, initialTop + deltaY))

        setModalPosition({
          top: `${Math.round(newTop)}px`,
          left: `${Math.round(newLeft)}px`,
          transform: 'none'
        })
      })
    }

    const onPointerUp = () => {
      if (rafId) cancelAnimationFrame(rafId)
      setIsDragging(false)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
    }

    window.addEventListener('pointermove', onPointerMove, { passive: true })
    window.addEventListener('pointerup', onPointerUp, { once: true })
  }, [])

  const modalStyle = useMemo<CSSProperties>(() => {
    const style: CSSProperties = {
      top: typeof modalPosition.top === 'number' ? `${modalPosition.top}px` : modalPosition.top,
      left: typeof modalPosition.left === 'number' ? `${modalPosition.left}px` : modalPosition.left
    }
    if (modalPosition.transform) {
      style.transform = modalPosition.transform
    }
    return style
  }, [modalPosition])

  return {
    modalRef,
    modalPosition,
    isDragging,
    handleDragStart,
    modalStyle
  }
}
