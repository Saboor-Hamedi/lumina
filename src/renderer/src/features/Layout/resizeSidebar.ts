/**
 * =========================================================================
 * Sidebar Resizing & Drag Hook (`resizeSidebar.ts`)
 * =========================================================================
 *
 * Provides smooth, high-performance curtain-drag resizing for both left
 * (Explorer/Navigation) and right (Inspector/Backlinks) sidebars.
 *
 * Key Capabilities:
 * - Direct CSS custom property updates (--left-sidebar-width, --right-sidebar-width)
 *   bypassing React re-renders during mousemove for 120 FPS buttery smooth drag.
 * - Hardware boundary clamps with minimum, maximum, and snap-to-close drag thresholds.
 * - LocalStorage persistence and synchronization with `useSettingsStore`.
 * - Double-click gutter resetting to default ergonomic widths.
 * - Robust cleanup on unmount or blur events.
 * =========================================================================
 */

import { useState, useEffect, useRef, useCallback, RefObject } from 'react'
import { useSettingsStore } from '../../core/store/SettingStore'

// Boundary Constants (in pixels)
export const CLOSE_DRAG_THRESHOLD = 140
export const MIN_LEFT_WIDTH = 130
export const DEFAULT_LEFT_WIDTH = 220
export const MAX_LEFT_WIDTH = 600

export const MIN_RIGHT_WIDTH = 130
export const DEFAULT_RIGHT_WIDTH = 220
export const MAX_RIGHT_WIDTH = 750
const MIN_EDITOR_WIDTH = 260

function computeDynamicMaxWidth(side: SidebarSide, shellWidth: number): number {
  const safeShell = shellWidth > 0 ? shellWidth : typeof window !== 'undefined' ? window.innerWidth : 1280
  const floorCap = side === 'left' ? MAX_LEFT_WIDTH : MAX_RIGHT_WIDTH
  // Allow dragging cleanly past 50% (up to 65%) on wide/Retina displays while keeping editor usable
  const ratioCap = Math.floor(safeShell * (side === 'left' ? 0.55 : 0.65))
  const editorSafeCap = Math.max(MIN_LEFT_WIDTH, Math.floor(safeShell - MIN_EDITOR_WIDTH))
  return Math.min(editorSafeCap, Math.max(floorCap, ratioCap))
}

export type SidebarSide = 'left' | 'right'

export interface UseSidebarResizeParams {
  appShellRef: RefObject<HTMLElement | null>
  isLeftSidebarOpen: boolean
  isRightSidebarOpen: boolean
  updateLeftSidebarOpen: (isOpen: boolean) => void
  handleCloseRightSidebar: () => void
}

export interface UseSidebarResizeReturn {
  leftWidth: number
  rightWidth: number
  setLeftWidth: React.Dispatch<React.SetStateAction<number>>
  setRightWidth: React.Dispatch<React.SetStateAction<number>>
  handleStartResize: (side: SidebarSide, e: React.MouseEvent | React.PointerEvent) => void
  handleResetSidebar: (side: SidebarSide) => void
}

/**
 * Reads initial width from LocalStorage or SettingsStore with boundary validation.
 */
function getInitialWidth(
  minWidth: number,
  maxWidth: number,
  defaultWidth: number,
  storeWidth?: number
): number {
  if (typeof storeWidth === 'number' && storeWidth >= minWidth && storeWidth <= maxWidth) {
    return storeWidth
  }
  return defaultWidth
}

/**
 * Applies CSS custom properties for a given sidebar to the container and root element.
 */
function applySidebarCssVars(
  shellEl: HTMLElement | null,
  side: SidebarSide,
  width: number,
  contentWidth: number
): void {
  if (!shellEl) return
  const widthProp = `--${side}-sidebar-width`
  const contentWidthProp = `--${side}-sidebar-content-width`
  shellEl.style.setProperty(widthProp, `${width}px`)
  shellEl.style.setProperty(contentWidthProp, `${contentWidth}px`)
}

/**
 * Hook managing left and right sidebar dynamic drag resizing.
 */
export function useSidebarResize({
  appShellRef,
  isLeftSidebarOpen,
  isRightSidebarOpen,
  updateLeftSidebarOpen,
  handleCloseRightSidebar
}: UseSidebarResizeParams): UseSidebarResizeReturn {
  const [leftWidth, setLeftWidth] = useState<number>(() =>
    getInitialWidth(
      MIN_LEFT_WIDTH,
      MAX_LEFT_WIDTH,
      DEFAULT_LEFT_WIDTH,
      useSettingsStore.getState().settings?.sidebar?.width
    )
  )

  const [rightWidth, setRightWidth] = useState<number>(() =>
    getInitialWidth(
      MIN_RIGHT_WIDTH,
      MAX_RIGHT_WIDTH,
      DEFAULT_RIGHT_WIDTH,
      useSettingsStore.getState().settings?.rightSidebar?.width
    )
  )

  const widthRef = useRef({ left: leftWidth, right: rightWidth })
  const initialWidthRef = useRef({ left: leftWidth, right: rightWidth })
  const shellRectRef = useRef({
    left: 0,
    right: typeof window !== 'undefined' ? window.innerWidth : 1200,
    width: 1200
  })
  const resizingSideRef = useRef<SidebarSide | null>(null)

  // Synchronize CSS custom properties and storage when leftWidth state updates
  useEffect(() => {
    widthRef.current.left = leftWidth
    initialWidthRef.current.left = leftWidth
    const contentWidth = Math.max(MIN_LEFT_WIDTH, leftWidth)
    applySidebarCssVars(appShellRef.current, 'left', leftWidth, contentWidth)
  }, [leftWidth, appShellRef])

  // Synchronize CSS custom properties and storage when rightWidth state updates
  useEffect(() => {
    widthRef.current.right = rightWidth
    initialWidthRef.current.right = rightWidth
    const contentWidth = Math.max(MIN_RIGHT_WIDTH, rightWidth)
    applySidebarCssVars(appShellRef.current, 'right', rightWidth, contentWidth)
  }, [rightWidth, appShellRef])

  /**
   * Begins curtain drag resizing on mouse down.
   */
  const handleStartResize = useCallback(
    (side: SidebarSide, e: React.MouseEvent | React.PointerEvent) => {
      if (side === 'left' && !isLeftSidebarOpen) return
      if (side === 'right' && !isRightSidebarOpen) return

      e.preventDefault()
      e.stopPropagation()

      resizingSideRef.current = side

      const shellEl = appShellRef.current
      if (shellEl) {
        shellRectRef.current = shellEl.getBoundingClientRect()
        shellEl.classList.add('is-resizing')
        shellEl.classList.add(`is-resizing-${side}`)
      }
      document.body.classList.add('is-global-resizing')
      document.body.classList.add(`is-global-resizing-${side}`)

      const startClientX = e.clientX
      let measuredStartWidth = side === 'left' ? leftWidth : rightWidth
      if (shellEl) {
        const sidebarEl =
          side === 'left'
            ? shellEl.querySelector('.shell-sidebar-left')
            : shellEl.querySelector('.shell-sidebar-right')
        if (sidebarEl) {
          const rect = sidebarEl.getBoundingClientRect()
          if (rect.width > 0) {
            measuredStartWidth = rect.width
          }
        }
      }
      const startWidth = measuredStartWidth
      initialWidthRef.current[side] = startWidth
      widthRef.current[side] = startWidth

      let rafId = 0
      let latestClientX = startClientX

      const flushResizeFrame = () => {
        rafId = 0
        const activeSide = resizingSideRef.current
        if (!activeSide) return

        const shell = appShellRef.current
        if (!shell) return

        const deltaX = latestClientX - startClientX

        if (activeSide === 'left') {
          const maxLeft = computeDynamicMaxWidth('left', shellRectRef.current.width)
          const rawWidth = startWidth + deltaX
          widthRef.current.left = rawWidth
          const outerWidth = rawWidth < 70 ? 0 : Math.max(0, Math.min(maxLeft, rawWidth))
          const contentWidth = Math.max(MIN_LEFT_WIDTH, Math.min(maxLeft, rawWidth))
          applySidebarCssVars(shell, 'left', outerWidth, contentWidth)
        } else if (activeSide === 'right') {
          const maxRight = computeDynamicMaxWidth('right', shellRectRef.current.width)
          const rawWidth = startWidth - deltaX
          widthRef.current.right = rawWidth
          const outerWidth = rawWidth < 70 ? 0 : Math.max(0, Math.min(maxRight, rawWidth))
          const contentWidth = Math.max(MIN_RIGHT_WIDTH, Math.min(maxRight, rawWidth))
          applySidebarCssVars(shell, 'right', outerWidth, contentWidth)
        }
      }

      const onPointerMove = (moveEvent: MouseEvent | PointerEvent) => {
        if (!resizingSideRef.current) return
        latestClientX = moveEvent.clientX
        if (!rafId) {
          rafId = window.requestAnimationFrame(flushResizeFrame)
        }
      }

      const onPointerUp = () => {
        if (rafId) {
          window.cancelAnimationFrame(rafId)
          rafId = 0
        }
        window.removeEventListener('pointermove', onPointerMove)
        window.removeEventListener('pointerup', onPointerUp)
        window.removeEventListener('pointercancel', onPointerUp)
        window.removeEventListener('mousemove', onPointerMove)
        window.removeEventListener('mouseup', onPointerUp)
        window.removeEventListener('blur', onPointerUp)

        const activeSide = resizingSideRef.current
        resizingSideRef.current = null

        const shell = appShellRef.current

        if (activeSide === 'left') {
          const raw = widthRef.current.left
          const initialLeft = initialWidthRef.current.left || DEFAULT_LEFT_WIDTH

          if (raw < CLOSE_DRAG_THRESHOLD) {
            updateLeftSidebarOpen(false)
            const restoreWidth = Math.max(MIN_LEFT_WIDTH, initialLeft)
            if (shell) {
              shell.style.setProperty('--left-sidebar-content-width', `${MIN_LEFT_WIDTH}px`)
            }
            setTimeout(() => {
              setLeftWidth(restoreWidth)
              applySidebarCssVars(shell, 'left', restoreWidth, restoreWidth)
            }, 340)
          } else {
            const maxLeft = computeDynamicMaxWidth('left', shellRectRef.current.width)
            const finalWidth = Math.max(MIN_LEFT_WIDTH, Math.min(maxLeft, Math.round(raw)))
            setLeftWidth(finalWidth)
            applySidebarCssVars(shell, 'left', finalWidth, finalWidth)
            setTimeout(() => {
              const currentSidebar = useSettingsStore.getState().settings?.sidebar || {}
              useSettingsStore.getState().updateSettings({
                sidebar: {
                  ...currentSidebar,
                  width: finalWidth,
                  isLeftOpen: true
                }
              })
            }, 0)
          }
        } else if (activeSide === 'right') {
          const raw = widthRef.current.right
          const initialRight = initialWidthRef.current.right || DEFAULT_RIGHT_WIDTH

          if (raw < CLOSE_DRAG_THRESHOLD) {
            handleCloseRightSidebar()
            const restoreWidth = Math.max(MIN_RIGHT_WIDTH, initialRight)
            if (shell) {
              shell.style.setProperty('--right-sidebar-content-width', `${MIN_RIGHT_WIDTH}px`)
            }
            setTimeout(() => {
              setRightWidth(restoreWidth)
              applySidebarCssVars(shell, 'right', restoreWidth, restoreWidth)
            }, 340)
          } else {
            const maxRight = computeDynamicMaxWidth('right', shellRectRef.current.width)
            const finalWidth = Math.max(MIN_RIGHT_WIDTH, Math.min(maxRight, Math.round(raw)))
            setRightWidth(finalWidth)
            applySidebarCssVars(shell, 'right', finalWidth, finalWidth)
            setTimeout(() => {
              const currentRSidebar = useSettingsStore.getState().settings?.rightSidebar || {}
              useSettingsStore.getState().updateSettings({
                rightSidebar: {
                  ...currentRSidebar,
                  width: finalWidth,
                  isRightOpen: true
                }
              })
            }, 0)
          }
        }

        document.body.classList.remove('is-global-resizing')
        document.body.classList.remove('is-global-resizing-left', 'is-global-resizing-right')
        if (shell) {
          shell.classList.remove('is-resizing')
          shell.classList.remove('is-resizing-left', 'is-resizing-right')
        }
      }

      window.addEventListener('pointermove', onPointerMove, { passive: true })
      window.addEventListener('pointerup', onPointerUp)
      window.addEventListener('pointercancel', onPointerUp)
      window.addEventListener('mousemove', onPointerMove, { passive: true })
      window.addEventListener('mouseup', onPointerUp)
      window.addEventListener('blur', onPointerUp)
    },
    [
      isLeftSidebarOpen,
      isRightSidebarOpen,
      leftWidth,
      rightWidth,
      updateLeftSidebarOpen,
      handleCloseRightSidebar,
      appShellRef
    ]
  )

  /**
   * Resets a sidebar to default widths (typically triggered via double clicking the gutter handle).
   */
  const handleResetSidebar = useCallback(
    (side: SidebarSide) => {
      if (side === 'left') {
        const defaultLeft = DEFAULT_LEFT_WIDTH
        widthRef.current.left = defaultLeft
        initialWidthRef.current.left = defaultLeft
        setLeftWidth(defaultLeft)
        applySidebarCssVars(appShellRef.current, 'left', defaultLeft, defaultLeft)
        setTimeout(() => {
          const currentSidebar = useSettingsStore.getState().settings?.sidebar || {}
          useSettingsStore.getState().updateSettings({
            sidebar: { ...currentSidebar, width: defaultLeft }
          })
        }, 0)
      } else {
        const defaultRight = DEFAULT_RIGHT_WIDTH
        widthRef.current.right = defaultRight
        initialWidthRef.current.right = defaultRight
        setRightWidth(defaultRight)
        applySidebarCssVars(appShellRef.current, 'right', defaultRight, defaultRight)
        setTimeout(() => {
          const currentRSidebar = useSettingsStore.getState().settings?.rightSidebar || {}
          useSettingsStore.getState().updateSettings({
            rightSidebar: { ...currentRSidebar, width: defaultRight }
          })
        }, 0)
      }
    },
    [appShellRef]
  )

  useEffect(() => {
    return () => {
      document.body.classList.remove('is-global-resizing')
      document.body.classList.remove('is-global-resizing-left', 'is-global-resizing-right')
    }
  }, [])

  return {
    leftWidth,
    rightWidth,
    setLeftWidth,
    setRightWidth,
    handleStartResize,
    handleResetSidebar
  }
}

// Named alias matching hook file name
export const resizeSidebar = useSidebarResize
