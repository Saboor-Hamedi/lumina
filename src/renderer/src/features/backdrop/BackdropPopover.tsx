import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Frame, X } from 'lucide-react'
import { useEscapeKeyHandler } from '../../core/shortcuts/useKeyboardShortcuts'
import { BackdropControls } from './BackdropControls'
import './css/backdrop.css'

export interface BackdropPopoverProps {
  isOpen: boolean
  onClose: () => void
  anchorRef?: React.RefObject<HTMLElement | null>
}

/**
 * Floating App Backdrop studio dropdown portaled to document.body and anchored
 * parallel to the ActivityBar Backdrop button (never clipped by ActivityBar overflow/contain).
 * Handles LIFO Escape (never exits Zen Mode when closing) and outside-click dismissal.
 */
export const BackdropPopover: React.FC<BackdropPopoverProps> = ({
  isOpen,
  onClose,
  anchorRef
}) => {
  const popoverRef = useRef<HTMLDivElement | null>(null)
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 140, left: 48 })

  useEscapeKeyHandler(() => {
    if (!isOpen) return false
    onClose()
    return true
  }, isOpen)

  useLayoutEffect(() => {
    if (!isOpen) return
    const updatePosition = () => {
      const anchor = anchorRef?.current
      if (!anchor) return
      const rect = anchor.getBoundingClientRect()
      const popoverHeight = popoverRef.current?.offsetHeight || 340
      const popoverWidth = popoverRef.current?.offsetWidth || 344
      const maxTop = Math.max(12, window.innerHeight - popoverHeight - 12)
      const fitsRight = rect.right + 8 + popoverWidth <= window.innerWidth - 12
      const left = fitsRight
        ? Math.round(rect.right + 8)
        : Math.round(Math.max(12, rect.left - popoverWidth - 8))
      setCoords({
        left,
        top: Math.round(Math.max(12, Math.min(rect.top, maxTop)))
      })
    }
    updatePosition()
    window.addEventListener('resize', updatePosition)
    return () => window.removeEventListener('resize', updatePosition)
  }, [isOpen, anchorRef])

  useEffect(() => {
    if (!isOpen) return undefined
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null
      if (!target) return
      if (popoverRef.current?.contains(target)) return
      if (target.closest('[data-testid="activity-bar-backdrop-btn"]')) return
      onClose()
    }
    document.addEventListener('mousedown', handlePointerDown)
    return () => document.removeEventListener('mousedown', handlePointerDown)
  }, [isOpen, onClose])

  if (!isOpen || typeof document === 'undefined') return null

  return createPortal(
    <div
      ref={popoverRef}
      className="lumina-backdrop-popover"
      style={{ top: `${coords.top}px`, left: `${coords.left}px` }}
      role="dialog"
      aria-label="App Backdrop Controls"
      data-testid="app-backdrop-popover"
    >
      <div className="lumina-backdrop-popover-header">
        <div className="lumina-backdrop-popover-title">
          <Frame size={14} />
          <span>App Backdrop</span>
        </div>
        <button
          type="button"
          className="lumina-backdrop-popover-close"
          onClick={onClose}
          aria-label="Close backdrop panel"
        >
          <X size={14} />
        </button>
      </div>

      <BackdropControls compact />
    </div>,
    document.body
  )
}

export default BackdropPopover
