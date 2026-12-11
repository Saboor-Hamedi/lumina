import React, { useState, useRef, useCallback, useEffect } from 'react'
import {
  useBrowserStore,
  BROWSER_DOCK_MIN_WIDTH,
  BROWSER_DOCK_DEFAULT_WIDTH,
  BROWSER_DOCK_CLOSE_THRESHOLD,
  resolveMaxBrowserDockWidth,
  resolveBalancedBrowserDockWidth,
  type BrowserDockSide
} from './utils/browserStore'
import { useLuminaDockStore } from '../AI/store/luminaDockStore'
import { useSettingsStore } from '../../core/store/SettingStore'
import GlobalErrorHandler from '../../components/GlobalErrorHandler'
import { PulseLoader } from '../../components/PulseLoader'
import './css/browserDock.css'

const LuminaBrowserTab = React.lazy(() => import('./LuminaBrowserTab'))

/**
 * Resolves exact flex `order` values and resize growth direction for the 3 drop slots
 * (`left`, `between`, `right`) relative to Editor (`order: 10`) and Lumina AI (`2` or `18`).
 */
function resolveSlotLayout(
  slot: BrowserDockSide,
  luminaSide: 'left' | 'right'
): { dockOrder: number; resizerOrder: number; growsRight: boolean; visualEdge: 'left' | 'right' | 'between' } {
  if (luminaSide === 'right') {
    // Editor = 10, Lumina resizer = 17, Lumina dock = 18
    if (slot === 'left') {
      return { dockOrder: 4, resizerOrder: 5, growsRight: true, visualEdge: 'left' }
    }
    if (slot === 'between') {
      // [Editor (10)] | [resizer (12)] [Browser (13)] | [Lumina resizer (17)] [Lumina (18)]
      return { dockOrder: 13, resizerOrder: 12, growsRight: false, visualEdge: 'between' }
    }
    // [Editor (10)] | [Lumina (18)] | [resizer (21)] [Browser (22)]
    return { dockOrder: 22, resizerOrder: 21, growsRight: false, visualEdge: 'right' }
  }

  // Lumina dock = 2, Lumina resizer = 3, Editor = 10
  if (slot === 'left') {
    // [Browser (0)] [resizer (1)] | [Lumina (2)] | [Editor (10)]
    return { dockOrder: 0, resizerOrder: 1, growsRight: true, visualEdge: 'left' }
  }
  if (slot === 'between') {
    // [Lumina (2)] [Lumina resizer (3)] | [Browser (6)] [resizer (7)] | [Editor (10)]
    return { dockOrder: 6, resizerOrder: 7, growsRight: true, visualEdge: 'between' }
  }
  // [Lumina (2)] | [Editor (10)] | [resizer (14)] [Browser (15)]
  return { dockOrder: 15, resizerOrder: 14, growsRight: false, visualEdge: 'right' }
}

function resolveDragTargetSlot(clientX: number, windowWidth: number): BrowserDockSide {
  const ratio = windowWidth > 0 ? clientX / windowWidth : 0.5
  if (ratio < 0.33) return 'left'
  if (ratio > 0.67) return 'right'
  return 'between'
}

/**
 * Isolated Lumina Browser Side Dock (`LuminaBrowserDock.tsx`)
 *
 * Sits beside the main Editor frame on the App Backdrop (matching `LuminaIsolatedDock`
 * in surface, border, radius, resizer knob, and smooth drag-to-left/between/right movement).
 */
export const LuminaBrowserDock: React.FC = () => {
  const isOpen = useBrowserStore((s) => s.isDockOpen)
  const side = useBrowserStore((s) => s.dockSide)
  const storeWidth = useBrowserStore((s) => s.dockWidth)
  const isKeyboardResizing = useBrowserStore((s) => s.isKeyboardResizing)
  const hydrated = useBrowserStore((s) => s.hydrated)
  const hydrateFromSettings = useBrowserStore((s) => s.hydrateFromSettings)
  const closeDock = useBrowserStore((s) => s.closeDock)
  const setDockSide = useBrowserStore((s) => s.setDockSide)
  const setDockWidth = useBrowserStore((s) => s.setDockWidth)

  // Hydrate saved dockSide & dockWidth ONCE when app-config.json loads (before first open)
  // so subsequent live resizes never get overwritten or bounced back by settings broadcasts.
  const persistedBrowserCfg = useSettingsStore((s) => s.settings?.browser)
  useEffect(() => {
    if (!hydrated && persistedBrowserCfg) {
      hydrateFromSettings()
    }
  }, [hydrated, persistedBrowserCfg, hydrateFromSettings])

  const luminaSide: 'left' | 'right' = useSettingsStore((s) =>
    s.settings.luminaDockSide === 'left' ? 'left' : 'right'
  )

  // Re-balance smoothly & keep native WebView x-position synced when Lumina AI opens/resizes/moves
  const luminaOpen = useLuminaDockStore((s) => s.isOpen)
  const luminaWidth = useLuminaDockStore((s) => s.width)
  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return
    const rebalance = () => {
      const current = useBrowserStore.getState().dockWidth
      const maxW = resolveMaxBrowserDockWidth()
      if (current > maxW) {
        setDockWidth(resolveBalancedBrowserDockWidth(current))
      }
      window.dispatchEvent(new Event('lumina-browser-bounds-dirty'))
    }
    rebalance()
    const rafId = requestAnimationFrame(() =>
      window.dispatchEvent(new Event('lumina-browser-bounds-dirty'))
    )
    const settleTimer = window.setTimeout(
      () => window.dispatchEvent(new Event('lumina-browser-bounds-dirty')),
      260
    )
    window.addEventListener('resize', rebalance, { passive: true })
    return () => {
      cancelAnimationFrame(rafId)
      window.clearTimeout(settleTimer)
      window.removeEventListener('resize', rebalance)
    }
  }, [isOpen, side, luminaOpen, luminaWidth, luminaSide, setDockWidth])

  // Live width during mouse resize
  const [liveWidth, setLiveWidth] = useState<number | null>(null)
  const currentWidth = liveWidth ?? storeWidth

  // Smooth drag-and-drop between Left, Between, and Right slots on the backdrop
  const [isDragging, setIsDragging] = useState(false)
  const [dragTargetSide, setDragTargetSide] = useState<BrowserDockSide>(side)
  const [dragFloatRect, setDragFloatRect] = useState<{
    left: number
    top: number
    width: number
    height: number
  } | null>(null)

  const dockRef = useRef<HTMLElement | null>(null)
  const dragStartRef = useRef<{
    pointerX: number
    startLeft: number
    top: number
    width: number
    height: number
    moved: boolean
  }>({ pointerX: 0, startLeft: 0, top: 0, width: 0, height: 0, moved: false })

  // Resize state
  const [isResizing, setIsResizing] = useState(false)
  const resizeStartXRef = useRef(0)
  const resizeStartWidthRef = useRef(currentWidth)

  const layout = resolveSlotLayout(side, luminaSide)
  const placeholderLayout = resolveSlotLayout(dragTargetSide, luminaSide)

  const handleDragPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (e.button !== 0) return
      if ((e.target as HTMLElement).closest('button, input, [role="tab"]')) return
      const rect = dockRef.current?.getBoundingClientRect()
      if (!rect) return

      e.preventDefault()
      try {
        ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
      } catch {
        // ignore if unsupported
      }
      dragStartRef.current = {
        pointerX: e.clientX,
        startLeft: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
        moved: false
      }
      setDragTargetSide(side)
      setIsDragging(true)
    },
    [side]
  )

  useEffect(() => {
    if (!isDragging) return

    const onMove = (e: PointerEvent) => {
      const info = dragStartRef.current
      const dx = e.clientX - info.pointerX
      if (!info.moved && Math.abs(dx) < 6) return
      info.moved = true

      const clampedLeft = Math.max(
        6,
        Math.min(window.innerWidth - info.width - 6, info.startLeft + dx)
      )
      const minTop = Math.max(0, info.top)
      setDragFloatRect({
        left: clampedLeft,
        top: minTop,
        width: info.width,
        height: Math.min(info.height, window.innerHeight - minTop)
      })
      window.dispatchEvent(new Event('lumina-browser-bounds-dirty'))

      setDragTargetSide(resolveDragTargetSlot(e.clientX, window.innerWidth))
    }

    const onUp = (e: PointerEvent) => {
      const moved = dragStartRef.current.moved
      dragStartRef.current.moved = false
      if (moved) {
        const finalSlot = resolveDragTargetSlot(e.clientX, window.innerWidth)
        if (finalSlot !== side) {
          setDockSide(finalSlot)
        }
      }
      setIsDragging(false)
      setDragFloatRect(null)
      requestAnimationFrame(() => window.dispatchEvent(new Event('lumina-browser-bounds-dirty')))
    }

    document.body.style.cursor = 'grabbing'
    document.body.style.userSelect = 'none'
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    return () => {
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
  }, [isDragging, side, setDockSide])

  const handleResizePointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (e.button !== 0) return
      e.preventDefault()
      e.stopPropagation()
      try {
        ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
      } catch {
        // ignore if unsupported
      }
      const actualWidth = dockRef.current?.getBoundingClientRect().width || currentWidth
      resizeStartXRef.current = e.clientX
      resizeStartWidthRef.current = actualWidth
      setLiveWidth(Math.round(actualWidth))
      setIsResizing(true)
    },
    [currentWidth]
  )

  useEffect(() => {
    if (!isResizing) return
    let latestRawWidth = resizeStartWidthRef.current

    const onMove = (e: PointerEvent) => {
      const dx = e.clientX - resizeStartXRef.current
      const maxW = resolveMaxBrowserDockWidth()
      const rawNext = layout.growsRight
        ? resizeStartWidthRef.current + dx
        : resizeStartWidthRef.current - dx
      latestRawWidth = rawNext
      const visualWidth = Math.round(Math.max(60, Math.min(maxW, rawNext)))
      setLiveWidth(visualWidth)
      window.dispatchEvent(new Event('lumina-browser-bounds-dirty'))
    }

    const onUp = () => {
      setIsResizing(false)
      setLiveWidth(null)
      const maxW = resolveMaxBrowserDockWidth()
      if (latestRawWidth < BROWSER_DOCK_CLOSE_THRESHOLD) {
        closeDock()
      } else {
        setDockWidth(Math.round(Math.max(BROWSER_DOCK_MIN_WIDTH, Math.min(maxW, latestRawWidth))))
      }
    }

    document.body.style.cursor = 'ew-resize'
    document.body.style.userSelect = 'none'
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    return () => {
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
  }, [isResizing, layout.growsRight, setDockWidth, closeDock])

  if (!isOpen) return null

  const isActivelyFloating = isDragging && dragFloatRect !== null

  return (
    <>
      {/* Live layout placeholder that jumps to Left, Between, or Right while dragging */}
      {isActivelyFloating && (
        <div
          className={`lumina-browser-dock-placeholder side-${dragTargetSide}`}
          style={{ width: `${currentWidth}px`, order: placeholderLayout.dockOrder }}
          aria-hidden="true"
        />
      )}

      {/* Exact sidebar-resizer border & 3-dot knob matching Editor and Lumina AI */}
      {!isActivelyFloating && (
        <div
          className={`sidebar-resizer lumina-dock-resizer lumina-browser-dock-resizer side-${layout.visualEdge} open${isResizing ? ' is-resizing' : ''}`}
          style={{ order: layout.resizerOrder }}
          onPointerDown={handleResizePointerDown}
          onDoubleClick={() => setDockWidth(resolveBalancedBrowserDockWidth(BROWSER_DOCK_DEFAULT_WIDTH))}
          title="Drag to resize • Drag inward to close • Double-click to reset"
          aria-hidden="true"
        >
          <div className="resizer-knob">
            <span className="knob-dot" />
            <span className="knob-dot" />
            <span className="knob-dot" />
          </div>
        </div>
      )}

      <aside
        ref={dockRef}
        className={`lumina-browser-dock side-${layout.visualEdge}${isActivelyFloating ? ' is-floating-drag' : ''}${isResizing || isKeyboardResizing ? ' is-resizing' : ''}`}
        onTransitionEnd={(e) => {
          if (e.target === e.currentTarget && e.propertyName === 'width') {
            window.dispatchEvent(new Event('lumina-browser-bounds-dirty'))
          }
        }}
        style={
          isActivelyFloating && dragFloatRect
            ? {
                position: 'fixed',
                left: `${dragFloatRect.left}px`,
                top: `${dragFloatRect.top}px`,
                width: `${dragFloatRect.width}px`,
                height: `${dragFloatRect.height}px`
              }
            : {
                width: `${currentWidth}px`,
                order: layout.dockOrder
              }
        }
        data-testid="lumina-browser-dock"
        data-side={side}
        aria-label="Lumina Browser Dock"
      >
        <div className="lumina-browser-dock-inner">
          <GlobalErrorHandler source="Lumina Browser">
            <React.Suspense
              fallback={
                <div className="lumina-browser-dock-loader">
                  <PulseLoader size="md" message="Opening Lumina Browser…" />
                </div>
              }
            >
              {/* Keep native child WebView live during resize; hide only while floating-dragging between slots */}
              <LuminaBrowserTab
                isSelected={!isActivelyFloating}
                onHeaderPointerDown={handleDragPointerDown}
                onCloseDock={closeDock}
              />
            </React.Suspense>
          </GlobalErrorHandler>
        </div>
      </aside>
    </>
  )
}

export default LuminaBrowserDock
