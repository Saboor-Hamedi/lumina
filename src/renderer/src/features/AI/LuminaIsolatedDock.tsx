import React, { useState, useRef, useCallback, useEffect } from 'react'
import { PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen } from 'lucide-react'
import {
  useLuminaDockStore,
  LUMINA_DOCK_MIN_WIDTH,
  LUMINA_DOCK_DEFAULT_WIDTH,
  LUMINA_DOCK_CLOSE_THRESHOLD,
  resolveMaxLuminaDockWidth,
  type LuminaDockSide
} from './store/luminaDockStore'
import { useSettingsStore } from '../../core/store/SettingStore'
import { useAIStore } from './tools/lumina'
import GlobalErrorHandler from '../../components/GlobalErrorHandler'
import ToolTip from '../../components/atoms/ToolTip'
import { PulseLoader } from '../../components/PulseLoader'
import './css/luminaIsolatedDock.css'

const LuminaChatContent = React.lazy(() =>
  import('./components/LuminaChatContent').then((m) => ({
    default: m.LuminaChatContent
  }))
)

const COLLAPSED_RAIL_WIDTH = 0
const NARROW_VIEWPORT_COLLAPSE_PX = 820

export const LuminaIsolatedDock: React.FC = () => {
  const isOpen = useLuminaDockStore((s) => s.isOpen)
  const storeWidth = useLuminaDockStore((s) => s.width)
  const isKeyboardResizing = useLuminaDockStore((s) => s.isKeyboardResizing)
  const setMouseInteracting = useLuminaDockStore((s) => s.setMouseInteracting)
  const open = useLuminaDockStore((s) => s.open)
  const close = useLuminaDockStore((s) => s.close)
  const setSide = useLuminaDockStore((s) => s.setSide)
  const setWidth = useLuminaDockStore((s) => s.setWidth)
  const syncWidthFromSettings = useLuminaDockStore((s) => s.syncWidthFromSettings)

  // Mount LuminaChatContent once on first open and keep it alive while collapsed
  // so opening/closing glides at 60fps with zero React unmount/remount jank.
  const [hasEverOpened, setHasEverOpened] = useState(isOpen)
  useEffect(() => {
    if (isOpen && !hasEverOpened) setHasEverOpened(true)
  }, [isOpen, hasEverOpened])

  const side: LuminaDockSide = useSettingsStore((s) =>
    s.settings.luminaDockSide === 'left' ? 'left' : 'right'
  )
  const persistedSettingWidth = useSettingsStore((s) => s.settings.luminaDockWidth)

  // Hydrate initial width once settings load from disk (ignored while actively resizing)
  useEffect(() => {
    if (typeof persistedSettingWidth === 'number') {
      syncWidthFromSettings(persistedSettingWidth)
    }
  }, [persistedSettingWidth, syncWidthFromSettings])

  // Auto-collapse dock on narrow windows so TitleBar controls & RightActivityBar never get crowded out,
  // and restore automatically if the user widens the window back without manually toggling.
  const autoCollapsedByViewportRef = useRef(false)
  useEffect(() => {
    if (typeof window === 'undefined') return
    let rafId = 0
    const syncDockToViewport = () => {
      const vw = window.innerWidth
      const dockState = useLuminaDockStore.getState()
      if (vw > 0 && vw < NARROW_VIEWPORT_COLLAPSE_PX) {
        if (dockState.isOpen) {
          autoCollapsedByViewportRef.current = true
          dockState.close()
        }
      } else if (vw >= NARROW_VIEWPORT_COLLAPSE_PX && autoCollapsedByViewportRef.current) {
        autoCollapsedByViewportRef.current = false
        if (!dockState.isOpen) {
          dockState.open()
        }
      }
    }
    const handleViewportResize = () => {
      if (rafId) return
      rafId = requestAnimationFrame(() => {
        rafId = 0
        syncDockToViewport()
      })
    }
    syncDockToViewport()
    window.addEventListener('resize', handleViewportResize, { passive: true })
    return () => {
      if (rafId) cancelAnimationFrame(rafId)
      window.removeEventListener('resize', handleViewportResize)
    }
  }, [])

  // Live width during mouse drag; keyboard resize updates `storeWidth` synchronously with zero bounce
  const [liveWidth, setLiveWidth] = useState<number | null>(null)
  const expandedWidth = liveWidth ?? storeWidth
  const currentWidth =
    liveWidth !== null ? liveWidth : isOpen ? expandedWidth : COLLAPSED_RAIL_WIDTH

  // Smooth drag-and-drop between Left and Right edges with a real layout placeholder
  const [isDragging, setIsDragging] = useState(false)
  const [dragTargetSide, setDragTargetSide] = useState<LuminaDockSide>(side)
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
  const resizeStartWidthRef = useRef(expandedWidth)

  const handleDragPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (e.button !== 0) return
      if ((e.target as HTMLElement).closest('button')) return
      const rect = dockRef.current?.getBoundingClientRect()
      if (!rect) return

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
      if (!info.moved && Math.abs(dx) < 8) return
      info.moved = true

      const clampedLeft = Math.max(
        6,
        Math.min(window.innerWidth - info.width - 6, info.startLeft + dx)
      )
      // Prevent dragged Lumina header from ever tucking under the TitleBar
      const minTop = Math.max(0, info.top)
      setDragFloatRect({
        left: clampedLeft,
        top: minTop,
        width: info.width,
        height: Math.min(info.height, window.innerHeight - minTop)
      })

      const nextSide: LuminaDockSide = e.clientX < window.innerWidth / 2 ? 'left' : 'right'
      setDragTargetSide(nextSide)
      window.dispatchEvent(new Event('lumina-browser-bounds-dirty'))
    }

    const onUp = (e: PointerEvent) => {
      const moved = dragStartRef.current.moved
      dragStartRef.current.moved = false
      if (moved) {
        const finalSide: LuminaDockSide = e.clientX < window.innerWidth / 2 ? 'left' : 'right'
        if (finalSide !== side) {
          setSide(finalSide)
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
  }, [isDragging, side, setSide])

  // Resizing inner edge: supports drag-to-resize, drag-to-close, AND drag-to-open from collapsed rail
  const handleResizePointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (e.button !== 0) return
      e.preventDefault()
      e.stopPropagation()
      resizeStartXRef.current = e.clientX
      resizeStartWidthRef.current = isOpen ? expandedWidth : COLLAPSED_RAIL_WIDTH
      setIsResizing(true)
    },
    [isOpen, expandedWidth]
  )

  useEffect(() => {
    if (!isResizing) return
    const startedOpen = isOpen
    let latestRawWidth = resizeStartWidthRef.current

    const onMove = (e: PointerEvent) => {
      const dx = e.clientX - resizeStartXRef.current
      const maxW = resolveMaxLuminaDockWidth()
      const rawNext =
        side === 'right' ? resizeStartWidthRef.current - dx : resizeStartWidthRef.current + dx
      latestRawWidth = rawNext

      // Allow visual curtain collapse all the way down to the rail width while dragging
      const visualWidth = Math.round(
        Math.max(COLLAPSED_RAIL_WIDTH, Math.min(maxW, rawNext))
      )
      setLiveWidth(visualWidth)
      window.dispatchEvent(new Event('lumina-browser-bounds-dirty'))
    }

    const onUp = () => {
      setIsResizing(false)
      setLiveWidth(null)
      const maxW = resolveMaxLuminaDockWidth()

      if (startedOpen) {
        if (latestRawWidth < LUMINA_DOCK_CLOSE_THRESHOLD) {
          close()
        } else {
          const finalW = Math.round(
            Math.max(LUMINA_DOCK_MIN_WIDTH, Math.min(maxW, latestRawWidth))
          )
          setWidth(finalW)
        }
      } else {
        // Dragged outward from collapsed rail -> open smoothly
        if (latestRawWidth >= 110) {
          const finalW = Math.round(
            Math.max(LUMINA_DOCK_MIN_WIDTH, Math.min(maxW, latestRawWidth))
          )
          setWidth(finalW)
          open()
        }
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
  }, [isResizing, isOpen, side, setWidth, close, open])

  // Listen for live voice background search results from standalone Live Voice window
  useEffect(() => {
    const isTauri =
      typeof window !== 'undefined' &&
      Boolean((window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__)
    if (!isTauri) return
    let unlisten: (() => void) | null = null
    void import('@tauri-apps/api/event')
      .then(({ listen }) =>
        listen<{ content?: string }>('lumina-live-chat-result', (event) => {
          const content = event.payload?.content
          if (!content) return
          const ai = useAIStore.getState()
          useAIStore.setState({
            chatMessages: [
              ...(ai.chatMessages || []),
              {
                id: `live-res-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                role: 'assistant',
                content,
                timestamp: Date.now()
              }
            ]
          })
          open()
        })
      )
      .then((fn) => {
        unlisten = fn
      })
      .catch(() => {})
    return () => {
      unlisten?.()
    }
  }, [open])

  const handleOpenDock = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation()
      open()
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('focus-ai-composer'))
      }, 60)
    },
    [open]
  )

  const isMac =
    typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || navigator.userAgent)
  const shortcutLabel = isMac ? '⌘⇧\\' : 'Ctrl+Shift+\\'
  const isActivelyFloating = isDragging && dragFloatRect !== null

  useEffect(() => {
    setMouseInteracting(isResizing || isActivelyFloating)
    return () => setMouseInteracting(false)
  }, [isResizing, isActivelyFloating, setMouseInteracting])

  const collapseAction = (
    <ToolTip text={`Collapse Lumina (${shortcutLabel})`} position="bottom">
      <button
        type="button"
        className="session-header-btn"
        onClick={(e) => {
          e.stopPropagation()
          close()
        }}
        aria-label="Collapse Lumina"
        data-testid="lumina-dock-close-btn"
      >
        {side === 'right' ? <PanelRightClose size={13} /> : <PanelLeftClose size={13} />}
      </button>
    </ToolTip>
  )

  return (
    <>
      {/* Live layout placeholder that directly jumps to Left or Right while dragging */}
      {isActivelyFloating && (
        <div
          className={`lumina-dock-placeholder side-${dragTargetSide}${isOpen ? '' : ' is-collapsed'}`}
          style={{ width: `${currentWidth}px` }}
          aria-hidden="true"
        />
      )}

      {/* Exact sidebar-resizer gap & knob sitting directly between main window and Lumina */}
      {!isActivelyFloating && isOpen && (
        <div
          className={`sidebar-resizer lumina-dock-resizer side-${side} open${isResizing ? ' is-resizing' : ''}`}
          onPointerDown={handleResizePointerDown}
          onDoubleClick={() => isOpen && setWidth(LUMINA_DOCK_DEFAULT_WIDTH)}
          title="Drag to resize • Double-click to reset"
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
        className={`lumina-isolated-dock side-${side}${isOpen ? ' is-open' : ' is-collapsed'}${isActivelyFloating ? ' is-floating-drag' : ''}${isResizing || isKeyboardResizing ? ' is-resizing' : ''}`}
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
                width: `${currentWidth}px`
              }
        }
        data-testid="lumina-isolated-dock"
        data-side={side}
        data-open={String(isOpen)}
        aria-label="Lumina AI Panel"
      >
        <div
          className={`lumina-isolated-rail side-${side}${isOpen ? ' is-hidden' : ''}`}
          onPointerDown={handleDragPointerDown}
          title={`Click to open Lumina (${shortcutLabel}) • Drag to move left/right`}
          aria-hidden={isOpen}
        >
          <ToolTip
            text={`Open Lumina (${shortcutLabel})`}
            position={side === 'right' ? 'left' : 'right'}
          >
            <button
              type="button"
              className="lumina-isolated-rail-btn"
              onClick={handleOpenDock}
              tabIndex={isOpen ? -1 : 0}
              aria-label="Open Lumina AI"
              data-testid="lumina-dock-open-btn"
            >
              {side === 'right' ? <PanelRightOpen size={14} /> : <PanelLeftOpen size={14} />}
            </button>
          </ToolTip>
        </div>

        {hasEverOpened && (
          <div
            className={`lumina-isolated-dock-body${isOpen ? '' : ' is-hidden'}`}
            aria-hidden={!isOpen}
          >
            <GlobalErrorHandler source="Lumina AI">
              <React.Suspense
                fallback={
                  <div className="lumina-isolated-dock-loader">
                    <PulseLoader size="md" />
                  </div>
                }
              >
                <LuminaChatContent
                  isSidebar={false}
                  isModal={false}
                  onHeaderPointerDown={handleDragPointerDown}
                  headerEndAction={collapseAction}
                />
              </React.Suspense>
            </GlobalErrorHandler>
          </div>
        )}
      </aside>
    </>
  )
}

export default LuminaIsolatedDock
