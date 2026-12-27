import { useRef, useState, useCallback, useEffect, type RefObject } from 'react'
import type { ChatMessage } from '../types/ai.types'

export interface UseChatScrollResult {
  listRef: RefObject<HTMLDivElement | null>
  autoScrollRef: RefObject<boolean>
  isAtBottom: boolean
  setIsAtBottom: (atBottom: boolean) => void
  handleMessageScroll: () => void
}

/**
 * Gesture-aware scroll state hook for virtualized chat.
 *
 * IMPORTANT: Does NOT imperatively slam `el.scrollTop = el.scrollHeight` on every
 * `chatMessages` update — Virtuoso's `followOutput` is the single scroll authority
 * so the viewport never shakes or fights ResizeObserver height corrections.
 */
export const useChatScroll = (
  chatMessages: ChatMessage[] = [],
  _isChatLoading: boolean = false
): UseChatScrollResult => {
  const listRef = useRef<HTMLDivElement | null>(null)
  const autoScrollRef = useRef<boolean>(true)
  const [isAtBottom, setIsAtBottomState] = useState<boolean>(true)

  const checkIfAtBottom = useCallback((el: HTMLElement | null): boolean => {
    if (!el) return true
    const { scrollTop, scrollHeight, clientHeight } = el
    return scrollHeight - scrollTop - clientHeight <= 48
  }, [])

  const setIsAtBottom = useCallback((atBottom: boolean) => {
    autoScrollRef.current = atBottom
    setIsAtBottomState((prev) => (prev === atBottom ? prev : atBottom))
  }, [])

  const handleMessageScroll = useCallback(() => {
    const el = listRef.current
    if (!el) return
    const atBottom = checkIfAtBottom(el)
    autoScrollRef.current = atBottom
    setIsAtBottomState((prev) => (prev === atBottom ? prev : atBottom))
  }, [checkIfAtBottom])

  const hasMessages = (chatMessages?.length || 0) > 0
  useEffect(() => {
    const el = listRef.current
    if (!el) return

    const handleWheel = (e: WheelEvent) => {
      if (e.deltaY < 0) {
        autoScrollRef.current = false
        setIsAtBottomState(false)
      } else if (e.deltaY > 0 && checkIfAtBottom(el)) {
        autoScrollRef.current = true
        setIsAtBottomState(true)
      }
    }

    const handleTouchStart = () => {
      if (!checkIfAtBottom(el)) {
        autoScrollRef.current = false
        setIsAtBottomState(false)
      }
    }

    el.addEventListener('wheel', handleWheel, { passive: true })
    el.addEventListener('touchstart', handleTouchStart, { passive: true })

    return () => {
      el.removeEventListener('wheel', handleWheel)
      el.removeEventListener('touchstart', handleTouchStart)
    }
  }, [checkIfAtBottom, hasMessages])

  return {
    listRef,
    autoScrollRef,
    isAtBottom,
    setIsAtBottom,
    handleMessageScroll
  }
}

export default useChatScroll
