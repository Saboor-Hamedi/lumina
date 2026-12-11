/**
 * LuminaBrowserNativeBridge.ts
 *
 * Native Tauri WebView IPC bridge, overlay visibility watcher, responsive zoom,
 * and geometry synchronization hook for `LuminaBrowserTab`.
 *
 * Project standard: please keep files under 700 lines (and never go beyond 800 lines).
 * If this file starts getting close, split new logic into a clean sibling module
 * instead of letting it grow into a monolith.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { useBrowserStore } from './utils/browserStore'
import { computeResponsiveBrowserZoom } from './utils/browserUrl'

export type BrowserPanelMode = 'none' | 'history' | 'accounts'

export interface BrowserBounds {
  x: number
  y: number
  width: number
  height: number
  viewportWidth?: number
  viewportHeight?: number
  bottomRadius?: number
}

export interface NativeBrowserApi {
  browserSyncTab: (
    tabId: string,
    url: string,
    bounds: BrowserBounds,
    visible: boolean,
    zoom?: number
  ) => Promise<void>
  browserSetBounds: (
    tabId: string,
    bounds: BrowserBounds,
    visible: boolean,
    zoom?: number
  ) => Promise<void>
  browserSetZoom?: (tabId: string, zoom: number) => Promise<void>
  browserNavigate: (tabId: string, url: string) => Promise<void>
  browserHistoryNav: (tabId: string, action: 'back' | 'forward' | 'reload') => Promise<void>
  browserHideAll: () => Promise<void>
  browserCloseTab: (tabId: string) => Promise<void>
  browserSuspendInactive?: (keepTabId?: string | null) => Promise<number>
  browserAutofillLogin?: (tabId: string, username: string, password: string) => Promise<void>
  openExternal?: (url: string) => Promise<void>
}

// Full modals / dialogs / drawers / lightboxes: always hide the native OS WebView while open
// so modals and their dimmed backdrops never render underneath the child WebView2 HWND.
const FULL_MODAL_SELECTOR = [
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[aria-modal="true"]',
  '.modal-overlay',
  '.modal-container',
  '.nexus-overlay',
  '.settings-overlay',
  '.settings-modal-overlay',
  '.guide-modal-overlay',
  '.lumina-side-drawer-overlay',
  '.export-overlay',
  '.email-compose-overlay',
  '.explorer-modal-overlay',
  '.calender-center-alert-overlay',
  '.external-drop-overlay',
  '.shortcut-modal-overlay',
  '.icon-modal-overlay',
  '.command-palette-overlay',
  '.quick-switcher-overlay',
  '.inline-lumina-overlay',
  '.inline-lumina-modal',
  '.image-lightbox-overlay',
  '.mermaid-lightbox-overlay',
  '.mermaid-lightbox-card'
].join(', ')

// Non-modal menus & floating popovers: hide the native OS WebView only when their rect
// actually intersects the browser viewport.
const FLOATING_OVERLAP_SELECTOR = [
  '.context-menu',
  '.native-dropdown-menu',
  '.setting-dropdown-menu',
  '.calender-dropdown-menu',
  '.bc-dropdown-card',
  '.bc-outline-dropdown-card',
  '.lumina-backdrop-popover',
  '.lumina-analytics-dropdown',
  '.lumina-session-menu',
  '.studio-dropdown-menu',
  '.lumina-term-profile-dropdown',
  '.vault-stats-popover',
  '.email-dropdown-container',
  '.accent-dropdown-menu',
  '.lumina-recorder-panel',
  '.lumina-recorder-preview',
  '.lumina-recorder-countdown',
  '[role="menu"]'
].join(', ')

/** Returns true when two DOM rects intersect with non-zero area. */
function rectsOverlap(a: DOMRect, b: DOMRect): boolean {
  if (a.width <= 0 || a.height <= 0 || b.width <= 0 || b.height <= 0) return false
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
}

function isVisibleOverlayElement(el: HTMLElement): boolean {
  if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true') return false
  if (el.closest('[hidden], [aria-hidden="true"]')) return false
  const style = window.getComputedStyle(el)
  // Do NOT reject `opacity: 0` here: modals and Mermaid/Image lightboxes start at opacity 0
  // on mount and fade in via CSS transition without triggering another MutationObserver event.
  if (style.display === 'none' || style.visibility === 'hidden') {
    return false
  }
  const rect = el.getBoundingClientRect()
  return rect.width > 0 && rect.height > 0
}

/**
 * Checks whether any modal, dialog, menu, or popover currently needs to render above
 * the native OS WebView so we temporarily hide the child WebView2 HWND underneath it.
 */
function hasBlockingOverlayInDom(viewportEl: HTMLElement | null): boolean {
  if (typeof document === 'undefined') return false

  // 1. Any visible modal dialog / lightbox hides the native WebView immediately.
  const modals = document.querySelectorAll(FULL_MODAL_SELECTOR)
  for (let i = 0; i < modals.length; i++) {
    const el = modals[i] as HTMLElement
    if (el.closest('.lumina-browser-dock') && !el.matches('.context-menu')) continue
    if (isVisibleOverlayElement(el)) {
      return true
    }
  }

  // 2. Non-modal dropdowns/popovers hide the native WebView when overlapping its rect.
  const floating = document.querySelectorAll(FLOATING_OVERLAP_SELECTOR)
  if (floating.length === 0) return false
  const vpRect = viewportEl?.getBoundingClientRect()
  if (!vpRect || vpRect.width < 10 || vpRect.height < 10) return true

  for (let i = 0; i < floating.length; i++) {
    const el = floating[i] as HTMLElement
    if (!isVisibleOverlayElement(el)) continue
    if (rectsOverlap(el.getBoundingClientRect(), vpRect)) {
      return true
    }
  }
  return false
}

/** Returns the typed Tauri native browser IPC bridge when running inside the desktop app. */
export function getNativeBrowserApi(): NativeBrowserApi | null {
  if (typeof window === 'undefined') return null
  const api = (window as any).api
  if (!api || typeof api.browserSyncTab !== 'function') return null
  return api as NativeBrowserApi
}

export interface UseBrowserNativeWebviewParams {
  viewportRef: React.RefObject<HTMLDivElement | null>
  isSelected: boolean
  activePanel: BrowserPanelMode
  activeTabId: string
  activeTabUrl: string
  zoomMode: 'auto' | 'manual'
  zoomFactor: number
  setZoomFactor: (z: number) => void
  resetAutoZoom: () => void
  flashNotice: (msg: string) => void
}

/**
 * Manages the native child WebView lifecycle: Tauri navigation/title/shortcut events,
 * overlay visibility detection, throttled viewport bounds syncing, and manual/auto zoom.
 */
export function useBrowserNativeWebview({
  viewportRef,
  isSelected,
  activePanel,
  activeTabId,
  activeTabUrl,
  zoomMode,
  zoomFactor,
  setZoomFactor,
  resetAutoZoom,
  flashNotice
}: UseBrowserNativeWebviewParams) {
  const [effectiveZoom, setEffectiveZoom] = useState<number>(zoomFactor)
  const [isPageLoading, setIsPageLoading] = useState<boolean>(false)
  const [overlayOpen, setOverlayOpen] = useState<boolean>(false)

  const loadingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Tracks the latest URL already loaded inside each native child WebView so in-page
  // navigations/redirects from YouTube/Google don't bounce redundant browserSyncTab IPCs back to Rust.
  const nativeUrlByTabRef = useRef<Record<string, string>>({})
  const lastBoundsKeyRef = useRef<string>('')
  // Strict single-in-flight IPC backpressure so rapid drag/resize frames during heavy
  // navigations (e.g. YouTube) coalesce cleanly instead of flooding the Win32 UI thread.
  const mountedRef = useRef<boolean>(true)
  const ipcInFlightRef = useRef<boolean>(false)
  const pendingBoundsRef = useRef<{
    tabId: string
    bounds: BrowserBounds
    zoom: number
  } | null>(null)

  const nativeApi = getNativeBrowserApi()

  /** Starts the top loading bar with a 10s safety timeout in case a page stalls. */
  const beginPageLoad = useCallback(() => {
    setIsPageLoading(true)
    if (loadingTimeoutRef.current) clearTimeout(loadingTimeoutRef.current)
    loadingTimeoutRef.current = setTimeout(() => {
      loadingTimeoutRef.current = null
      setIsPageLoading(false)
    }, 10000)
  }, [])

  /** Stops the top loading bar and clears any pending safety timeout. */
  const finishPageLoad = useCallback(() => {
    if (loadingTimeoutRef.current) {
      clearTimeout(loadingTimeoutRef.current)
      loadingTimeoutRef.current = null
    }
    setIsPageLoading(false)
  }, [])

  useEffect(() => {
    return () => {
      if (loadingTimeoutRef.current) clearTimeout(loadingTimeoutRef.current)
    }
  }, [])

  /** Resets cached URL/bounds state for a tab when returning to the Start Page. */
  const clearNativeTabState = useCallback((tabId: string) => {
    delete nativeUrlByTabRef.current[tabId]
    lastBoundsKeyRef.current = ''
  }, [])

  // Listen for live URL, document title, and new-tab events from Rust
  useEffect(() => {
    if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) return
    let disposed = false
    const unlisteners: Array<() => void> = []

    import('@tauri-apps/api/event')
      .then(async ({ listen }) => {
        if (disposed) return
        const unNav = await listen<{ tabId: string; url: string }>(
          'lumina-browser:tab-navigated',
          (ev) => {
            const { tabId, url } = ev.payload || {}
            if (!tabId || !url) return
            nativeUrlByTabRef.current[tabId] = url
            beginPageLoad()
            const state = useBrowserStore.getState()
            const tab = state.tabs.find((t) => t.id === tabId)
            if (tab && tab.url !== url) {
              state.updateTabMeta(tabId, { url })
            }
          }
        )
        const unLoad = await listen<{ tabId: string; loading: boolean; url?: string }>(
          'lumina-browser:page-load',
          (ev) => {
            const { tabId, loading, url } = ev.payload || {}
            if (!tabId) return
            const state = useBrowserStore.getState()
            if (state.activeTabId === tabId) {
              if (loading) beginPageLoad()
              else finishPageLoad()
            }
            if (url) {
              nativeUrlByTabRef.current[tabId] = url
              const tab = state.tabs.find((t) => t.id === tabId)
              if (tab && tab.url !== url) {
                state.updateTabMeta(tabId, { url })
              }
            }
          }
        )
        const unTitle = await listen<{ tabId: string; title: string }>(
          'lumina-browser:tab-title',
          (ev) => {
            const { tabId, title } = ev.payload || {}
            if (!tabId || !title) return
            useBrowserStore.getState().updateTabMeta(tabId, { title })
          }
        )
        const unOpenTab = await listen<{ url: string }>('lumina-browser:open-tab', (ev) => {
          const url = ev.payload?.url
          if (!url) return
          useBrowserStore.getState().openTab(url)
        })
        if (disposed) {
          unNav()
          unLoad()
          unTitle()
          unOpenTab()
        } else {
          unlisteners.push(unNav, unLoad, unTitle, unOpenTab)
        }
      })
      .catch(() => {})

    return () => {
      disposed = true
      for (const fn of unlisteners) fn()
    }
  }, [beginPageLoad, finishPageLoad])

  // Detect modal / command palette / dropdown overlays ONLY while a live native WebView is active
  const needsOverlayWatch = Boolean(
    nativeApi && isSelected && activePanel === 'none' && activeTabUrl
  )
  useEffect(() => {
    if (typeof document === 'undefined' || !needsOverlayWatch) {
      setOverlayOpen(false)
      return
    }
    let rafId = 0
    const check = () => {
      const next = hasBlockingOverlayInDom(viewportRef.current)
      setOverlayOpen((prev) => (prev === next ? prev : next))
    }
    const scheduleCheck = () => {
      if (rafId) return
      rafId = requestAnimationFrame(() => {
        rafId = 0
        check()
      })
    }
    check()
    const observer = new MutationObserver(scheduleCheck)
    // Observe the full DOM subtree (rAF-coalesced) so modals/popovers rendered inside `#root`
    // as well as portals on `document.body` and class-toggled lightboxes are all caught immediately.
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden', 'aria-hidden']
    })
    return () => {
      if (rafId) cancelAnimationFrame(rafId)
      observer.disconnect()
    }
  }, [needsOverlayWatch, viewportRef])

  /** Computes the clipped screen-space rect for the native WebView inside the browser dock. */
  const measureViewportBounds = useCallback((): BrowserBounds | null => {
    const el = viewportRef.current
    if (!el) return null
    const rect = el.getBoundingClientRect()
    const dockEl = el.closest('.lumina-browser-dock') as HTMLElement | null
    const dockRect = dockEl?.getBoundingClientRect()
    const islandEl = el.closest('.lumina-browser-body-island') as HTMLElement | null
    const islandRect = islandEl?.getBoundingClientRect()
    const maxW = typeof window !== 'undefined' ? window.innerWidth : rect.right
    const maxH = typeof window !== 'undefined' ? window.innerHeight : rect.bottom

    // Intersect viewport rect with both `.lumina-browser-dock` (inset 1px) and
    // `.lumina-browser-body-island` (inset by its border width) so the native WebView
    // can NEVER spill past the browser card border or over adjacent docks/editor.
    let clippedLeft = rect.left
    let clippedTop = rect.top
    let clippedRight = rect.right
    let clippedBottom = rect.bottom

    if (dockRect) {
      clippedLeft = Math.max(clippedLeft, dockRect.left + 1)
      clippedTop = Math.max(clippedTop, dockRect.top + 1)
      clippedRight = Math.min(clippedRight, dockRect.right - 1)
      clippedBottom = Math.min(clippedBottom, dockRect.bottom - 1)
    }

    if (islandEl && islandRect) {
      const style = window.getComputedStyle(islandEl)
      const bl = parseFloat(style.borderLeftWidth) || 0
      const bt = parseFloat(style.borderTopWidth) || 0
      const br = parseFloat(style.borderRightWidth) || 0
      const bb = parseFloat(style.borderBottomWidth) || 0
      clippedLeft = Math.max(clippedLeft, islandRect.left + bl)
      clippedTop = Math.max(clippedTop, islandRect.top + bt)
      clippedRight = Math.min(clippedRight, islandRect.right - br)
      clippedBottom = Math.min(clippedBottom, islandRect.bottom - bb)
    }

    const x = Math.max(0, Math.ceil(clippedLeft))
    const y = Math.max(0, Math.ceil(clippedTop))
    const right = Math.floor(Math.min(clippedRight, maxW))
    const bottom = Math.floor(Math.min(clippedBottom, maxH))
    const width = right - x
    const height = bottom - y
    if (width < 24 || height < 24) return null

    return { x, y, width, height, viewportWidth: maxW, viewportHeight: maxH, bottomRadius: 0 }
  }, [viewportRef])

  const shouldShowWebview = Boolean(
    isSelected && !overlayOpen && activePanel === 'none' && activeTabId && activeTabUrl
  )

  /** Drains the latest queued bounds update one IPC call at a time to avoid flooding the UI thread. */
  const flushPendingBounds = useCallback(() => {
    if (!mountedRef.current || !useBrowserStore.getState().isDockOpen) {
      pendingBoundsRef.current = null
      return
    }
    if (ipcInFlightRef.current) return
    const next = pendingBoundsRef.current
    if (!next) return
    const api = getNativeBrowserApi()
    if (!api) {
      pendingBoundsRef.current = null
      return
    }
    pendingBoundsRef.current = null
    ipcInFlightRef.current = true
    api
      .browserSetBounds(next.tabId, next.bounds, true, next.zoom)
      .catch(() => {})
      .finally(() => {
        ipcInFlightRef.current = false
        if (!mountedRef.current || !useBrowserStore.getState().isDockOpen) {
          pendingBoundsRef.current = null
          api.browserHideAll().catch(() => {})
          return
        }
        if (pendingBoundsRef.current) {
          flushPendingBounds()
        }
      })
  }, [])

  /** Measures the viewport and queues a bounds/zoom IPC update only when geometry actually changed. */
  const sendBoundsIfChanged = useCallback(
    (tabId: string, force = false) => {
      if (!mountedRef.current || !useBrowserStore.getState().isDockOpen) {
        pendingBoundsRef.current = null
        return
      }
      const api = getNativeBrowserApi()
      if (!api) return
      const bounds = measureViewportBounds()
      if (!bounds) {
        pendingBoundsRef.current = null
        if (lastBoundsKeyRef.current !== '') {
          lastBoundsKeyRef.current = ''
          api.browserHideAll().catch(() => {})
        }
        return
      }
      const nextZoom = computeResponsiveBrowserZoom(bounds.width, zoomMode, zoomFactor)
      setEffectiveZoom((prev) => (Math.abs(prev - nextZoom) < 0.005 ? prev : nextZoom))
      const key = `${tabId}:${bounds.x},${bounds.y},${bounds.width},${bounds.height},${bounds.viewportWidth},${bounds.viewportHeight},${bounds.bottomRadius}@${nextZoom}`
      if (!force && lastBoundsKeyRef.current === key) return
      lastBoundsKeyRef.current = key
      pendingBoundsRef.current = { tabId, bounds, zoom: nextZoom }
      flushPendingBounds()
    },
    [measureViewportBounds, zoomMode, zoomFactor, flushPendingBounds]
  )

  // Sync whenever active tab ID, URL, panel, selection, or overlay state changes
  useEffect(() => {
    const api = getNativeBrowserApi()
    if (!api) return

    if (!shouldShowWebview || !activeTabId || !activeTabUrl) {
      pendingBoundsRef.current = null
      if (lastBoundsKeyRef.current !== '') {
        lastBoundsKeyRef.current = ''
        ipcInFlightRef.current = true
        api
          .browserHideAll()
          .catch(() => {})
          .finally(() => {
            ipcInFlightRef.current = false
            if (pendingBoundsRef.current) {
              flushPendingBounds()
            }
          })
      }
      return
    }

    const bounds = measureViewportBounds()
    if (!bounds) {
      pendingBoundsRef.current = null
      lastBoundsKeyRef.current = ''
      api.browserHideAll().catch(() => {})
      return
    }

    const nextZoom = computeResponsiveBrowserZoom(bounds.width, zoomMode, zoomFactor)
    setEffectiveZoom((prev) => (Math.abs(prev - nextZoom) < 0.005 ? prev : nextZoom))
    const boundsKey = `${activeTabId}:${bounds.x},${bounds.y},${bounds.width},${bounds.height},${bounds.viewportWidth},${bounds.viewportHeight},${bounds.bottomRadius}@${nextZoom}`
    // If this URL change came from an in-page WebView navigation (link click / redirect),
    // never bounce `browserSyncTab` back to Rust (which could abort in-flight redirects);
    // only update bounds if the viewport moved/resized.
    if (nativeUrlByTabRef.current[activeTabId] === activeTabUrl) {
      if (lastBoundsKeyRef.current !== boundsKey) {
        sendBoundsIfChanged(activeTabId, false)
      }
      return
    }

    lastBoundsKeyRef.current = boundsKey
    nativeUrlByTabRef.current[activeTabId] = activeTabUrl
    pendingBoundsRef.current = null
    ipcInFlightRef.current = true
    api
      .browserSyncTab(activeTabId, activeTabUrl, bounds, true, nextZoom)
      .catch((err) => {
        console.warn('[LuminaBrowser] browserSyncTab failed:', err)
      })
      .finally(() => {
        ipcInFlightRef.current = false
        if (pendingBoundsRef.current) {
          flushPendingBounds()
        }
      })

    const rafId = requestAnimationFrame(() => {
      sendBoundsIfChanged(activeTabId, false)
    })
    return () => cancelAnimationFrame(rafId)
    // Intentionally omit zoomMode/zoomFactor here: zoom changes call browserSetZoom directly
    // for instant, stutter-free scaling without re-running browserSyncTab.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shouldShowWebview, activeTabId, activeTabUrl, measureViewportBounds])

  // Track viewport geometry changes at locked 60fps while the embedded WebView is visible
  // (single-in-flight IPC coalescing in `flushPendingBounds` prevents flooding the UI thread)
  useEffect(() => {
    if (!nativeApi || !shouldShowWebview || !activeTabId) return
    const el = viewportRef.current
    if (!el) return

    let rafId = 0
    let transitionRafId = 0
    let transitionStopTs = 0
    let settleTimer1: ReturnType<typeof setTimeout> | null = null
    let settleTimer2: ReturnType<typeof setTimeout> | null = null

    const flush = () => {
      rafId = 0
      sendBoundsIfChanged(activeTabId, false)
    }

    const flushImmediate = () => {
      if (!rafId) {
        rafId = requestAnimationFrame(flush)
      }
    }

    const scheduleSettleChecks = () => {
      if (settleTimer1) clearTimeout(settleTimer1)
      if (settleTimer2) clearTimeout(settleTimer2)
      settleTimer1 = setTimeout(() => {
        settleTimer1 = null
        sendBoundsIfChanged(activeTabId, false)
      }, 90)
      settleTimer2 = setTimeout(() => {
        settleTimer2 = null
        sendBoundsIfChanged(activeTabId, false)
      }, 260)
    }

    // Track every frame during CSS layout transitions (e.g. Lumina AI or Browser dock width
    // transitions) so the native WebView stays welded inside the dock with zero detach/lag.
    const runTransitionLoop = (now: number) => {
      transitionRafId = 0
      sendBoundsIfChanged(activeTabId, false)
      if (now < transitionStopTs) {
        transitionRafId = requestAnimationFrame(runTransitionLoop)
      }
    }

    const trackTransitionFrames = (durationMs = 300) => {
      const targetStop = performance.now() + durationMs
      if (targetStop > transitionStopTs) {
        transitionStopTs = targetStop
      }
      if (!transitionRafId) {
        transitionRafId = requestAnimationFrame(runTransitionLoop)
      }
    }

    const handleWindowResize = () => {
      // Measure & dispatch immediately on the resize event frame (no 32ms lag)
      sendBoundsIfChanged(activeTabId, false)
      flushImmediate()
      // Catch delayed Windows Snap / maximize / restore settle frames
      scheduleSettleChecks()
    }

    const handleTransitionEvent = (e: TransitionEvent) => {
      if (
        e.propertyName === 'width' ||
        e.propertyName === 'margin-left' ||
        e.propertyName === 'margin-right' ||
        e.propertyName === 'padding' ||
        e.propertyName === 'transform'
      ) {
        trackTransitionFrames(320)
      }
    }

    const handleTransitionEnd = (e: TransitionEvent) => {
      if (
        e.propertyName === 'width' ||
        e.propertyName === 'margin-left' ||
        e.propertyName === 'margin-right' ||
        e.propertyName === 'padding' ||
        e.propertyName === 'transform'
      ) {
        flushImmediate()
      }
    }

    // Observe the viewport, its dock, the backdrop stage, and sibling panels so any
    // x/y shift caused by Lumina AI or Editor resizing immediately re-locks WebView bounds
    // on the same frame (no extra rAF frame delay).
    const ro = new ResizeObserver(() => {
      sendBoundsIfChanged(activeTabId, false)
    })
    ro.observe(el)
    const dockEl = el.closest('.lumina-browser-dock')
    const stageEl = el.closest('.lumina-backdrop-stage')
    const luminaEl = stageEl?.querySelector('.lumina-isolated-dock')
    const frameEl = stageEl?.querySelector('.lumina-backdrop-frame')
    if (dockEl) ro.observe(dockEl)
    if (stageEl) ro.observe(stageEl)
    if (luminaEl) ro.observe(luminaEl)
    if (frameEl) ro.observe(frameEl)

    // Watch attribute changes that shift dock geometry without triggering ResizeObserver
    // (e.g. flex `order` slot jumps, Island UI toggle, Backdrop toggle, maximize state).
    const attrObserver = new MutationObserver(() => {
      flushImmediate()
      scheduleSettleChecks()
    })
    if (dockEl) {
      attrObserver.observe(dockEl, { attributes: true, attributeFilter: ['style', 'class', 'data-side'] })
    }
    if (typeof document !== 'undefined' && document.documentElement) {
      attrObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-modern-ui', 'data-window-maximized', 'data-app-backdrop']
      })
    }

    stageEl?.addEventListener('transitionrun', handleTransitionEvent as EventListener, true)
    stageEl?.addEventListener('transitionstart', handleTransitionEvent as EventListener, true)
    stageEl?.addEventListener('transitionend', handleTransitionEnd as EventListener, true)

    const handleBoundsDirty = () => {
      sendBoundsIfChanged(activeTabId, false)
      flushImmediate()
    }

    window.addEventListener('resize', handleWindowResize)
    window.addEventListener('focus', flushImmediate)
    window.addEventListener('lumina-browser-bounds-dirty', handleBoundsDirty)
    return () => {
      if (rafId) cancelAnimationFrame(rafId)
      if (transitionRafId) cancelAnimationFrame(transitionRafId)
      if (settleTimer1) clearTimeout(settleTimer1)
      if (settleTimer2) clearTimeout(settleTimer2)
      ro.disconnect()
      attrObserver.disconnect()
      stageEl?.removeEventListener('transitionrun', handleTransitionEvent as EventListener, true)
      stageEl?.removeEventListener('transitionstart', handleTransitionEvent as EventListener, true)
      stageEl?.removeEventListener('transitionend', handleTransitionEnd as EventListener, true)
      window.removeEventListener('resize', handleWindowResize)
      window.removeEventListener('focus', flushImmediate)
      window.removeEventListener('lumina-browser-bounds-dirty', handleBoundsDirty)
    }
  }, [activeTabId, nativeApi, sendBoundsIfChanged, shouldShowWebview, viewportRef])

  // Ensure embedded WebViews are hidden when this workspace tab unmounts
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      pendingBoundsRef.current = null
      lastBoundsKeyRef.current = ''
      const api = getNativeBrowserApi()
      if (api) api.browserHideAll().catch(() => {})
    }
  }, [])

  /** Clamps and applies a manual zoom factor (50%–150%) and pushes it to the native WebView. */
  const applyManualZoom = useCallback(
    (next: number) => {
      const clamped = Math.round(Math.max(0.5, Math.min(1.5, next)) * 100) / 100
      setEffectiveZoom(clamped)
      setZoomFactor(clamped)
      if (activeTabId) {
        getNativeBrowserApi()?.browserSetZoom?.(activeTabId, clamped).catch(() => {})
      }
      flashNotice(`Zoom ${Math.round(clamped * 100)}%`)
    },
    [activeTabId, flashNotice, setZoomFactor]
  )

  /** Steps zoom up or down to the next clean 10% increment. */
  const handleStepZoom = useCallback(
    (direction: -1 | 1) => {
      const base = zoomMode === 'auto' ? effectiveZoom : zoomFactor
      // Step cleanly to the next 10% boundary so 100%, 90%, 80%, 110% are always reachable
      const next =
        direction > 0
          ? Math.floor((base + 0.001) * 10 + 1) / 10
          : Math.ceil((base - 0.001) * 10 - 1) / 10
      applyManualZoom(next)
    },
    [applyManualZoom, effectiveZoom, zoomFactor, zoomMode]
  )

  /** Restores width-based responsive auto-zoom and syncs the native WebView immediately. */
  const handleResetAutoZoom = useCallback(() => {
    resetAutoZoom()
    const bounds = measureViewportBounds()
    const nextAuto = computeResponsiveBrowserZoom(bounds?.width ?? 0, 'auto', 0.88)
    setEffectiveZoom(nextAuto)
    if (activeTabId) {
      getNativeBrowserApi()?.browserSetZoom?.(activeTabId, nextAuto).catch(() => {})
    }
    flashNotice(`Responsive Auto Zoom (${Math.round(nextAuto * 100)}%)`)
  }, [activeTabId, flashNotice, measureViewportBounds, resetAutoZoom])

  // Forward Ctrl/Cmd + (+ / - / 0) from inside external webpages (WebView2 / WKWebView)
  const zoomHandlersRef = useRef({ handleStepZoom, applyManualZoom })
  zoomHandlersRef.current = { handleStepZoom, applyManualZoom }
  useEffect(() => {
    if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) return
    let disposed = false
    let unlisten: (() => void) | null = null
    import('@tauri-apps/api/event')
      .then(async ({ listen }) => {
        if (disposed) return
        const un = await listen<{ action?: string }>('lumina-browser:shortcut', (ev) => {
          const action = ev.payload?.action
          if (action === 'zoom-in') zoomHandlersRef.current.handleStepZoom(1)
          else if (action === 'zoom-out') zoomHandlersRef.current.handleStepZoom(-1)
          else if (action === 'zoom-reset') zoomHandlersRef.current.applyManualZoom(1.0)
        })
        if (disposed) un()
        else unlisten = un
      })
      .catch(() => {})
    return () => {
      disposed = true
      unlisten?.()
    }
  }, [])

  return {
    nativeApi,
    effectiveZoom,
    isPageLoading,
    beginPageLoad,
    finishPageLoad,
    clearNativeTabState,
    applyManualZoom,
    handleStepZoom,
    handleResetAutoZoom
  }
}
