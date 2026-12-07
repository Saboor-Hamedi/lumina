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

const OVERLAY_SELECTOR =
  '.modal-overlay, [role="dialog"], [aria-modal="true"], .command-palette-overlay, .native-dropdown-menu, .settings-modal-overlay, .quick-switcher-overlay, .context-menu, .backdrop-popover, .image-lightbox-overlay'

const BACKDROP_WRAPPER_SELECTOR =
  '.command-palette-overlay, .modal-overlay, .settings-modal-overlay, .quick-switcher-overlay, .image-lightbox-overlay'

const DIALOG_INNER_SELECTOR =
  '.command-palette-container, [role="dialog"], [aria-modal="true"]'

/** Returns true when two DOM rects intersect with non-zero area. */
function rectsOverlap(a: DOMRect, b: DOMRect): boolean {
  if (a.width <= 0 || a.height <= 0 || b.width <= 0 || b.height <= 0) return false
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
}

/**
 * Checks whether any modal, menu, or popover currently overlaps the browser viewport
 * so we know when to temporarily hide the native OS WebView underneath it.
 */
function hasBlockingOverlayInDom(viewportEl: HTMLElement | null): boolean {
  if (typeof document === 'undefined') return false
  const matches = document.querySelectorAll(OVERLAY_SELECTOR)
  if (matches.length === 0) return false
  const vpRect = viewportEl?.getBoundingClientRect()
  if (!vpRect || vpRect.width < 10 || vpRect.height < 10) return true

  for (let i = 0; i < matches.length; i++) {
    const el = matches[i] as HTMLElement
    // For full-screen backdrop overlays (like Command Palette), only hide the WebView
    // when the actual dialog box overlaps the browser viewport — otherwise keep the
    // webpage live without putting a blank layer over the browser.
    const target = el.matches(BACKDROP_WRAPPER_SELECTOR)
      ? ((el.querySelector(DIALOG_INNER_SELECTOR) || el.firstElementChild || el) as HTMLElement)
      : el
    if (rectsOverlap(target.getBoundingClientRect(), vpRect)) {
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
    // Observe direct portal children on document.body only (zero subtree scanning overhead)
    observer.observe(document.body, { childList: true, subtree: false })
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
    const maxW = typeof window !== 'undefined' ? window.innerWidth : rect.right
    const maxH = typeof window !== 'undefined' ? window.innerHeight : rect.bottom

    // Intersect viewport rect with its clipping `.lumina-browser-dock` container (inset by 1px border)
    // so `.lumina-browser-dock-inner`'s min-width: 320px can NEVER let the native WebView spill out
    // over the ActivityBar or Editor while resizing inward.
    const clippedLeft = dockRect ? Math.max(rect.left, dockRect.left + 1) : rect.left
    const clippedTop = dockRect ? Math.max(rect.top, dockRect.top + 1) : rect.top
    const clippedRight = dockRect ? Math.min(rect.right, dockRect.right - 1) : rect.right
    const clippedBottom = dockRect ? Math.min(rect.bottom, dockRect.bottom - 1) : rect.bottom

    const x = Math.max(0, Math.ceil(clippedLeft))
    const y = Math.max(0, Math.ceil(clippedTop))
    const right = Math.floor(Math.min(clippedRight, maxW))
    const bottom = Math.floor(Math.min(clippedBottom, maxH))
    const width = right - x
    const height = bottom - y
    if (width < 24 || height < 24) return null

    // The 28px `.lumina-browser-statusbar` owns the dock's rounded bottom corners,
    // so the native WebView sits cleanly above it with zero corner clipping overhead.
    return { x, y, width, height, viewportWidth: maxW, viewportHeight: maxH, bottomRadius: 0 }
  }, [viewportRef])

  const shouldShowWebview = Boolean(
    isSelected && !overlayOpen && activePanel === 'none' && activeTabId && activeTabUrl
  )

  /** Drains the latest queued bounds update one IPC call at a time to avoid flooding the UI thread. */
  const flushPendingBounds = useCallback(() => {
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
        if (pendingBoundsRef.current) {
          flushPendingBounds()
        }
      })
  }, [])

  /** Measures the viewport and queues a bounds/zoom IPC update only when geometry actually changed. */
  const sendBoundsIfChanged = useCallback(
    (tabId: string, force = false) => {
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
        api.browserHideAll().catch(() => {})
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

  // Track viewport geometry changes ONLY while the embedded WebView is visible (~30fps throttle)
  useEffect(() => {
    if (!nativeApi || !shouldShowWebview || !activeTabId) return
    const el = viewportRef.current
    if (!el) return

    let rafId = 0
    let trailingTimer: ReturnType<typeof setTimeout> | null = null
    let lastSentTs = 0
    const THROTTLE_MS = 32

    const flush = () => {
      rafId = 0
      lastSentTs = performance.now()
      sendBoundsIfChanged(activeTabId, false)
    }

    const scheduleSync = () => {
      const now = performance.now()
      if (now - lastSentTs >= THROTTLE_MS) {
        if (trailingTimer) {
          clearTimeout(trailingTimer)
          trailingTimer = null
        }
        if (!rafId) {
          rafId = requestAnimationFrame(flush)
        }
      } else if (!trailingTimer) {
        trailingTimer = setTimeout(() => {
          trailingTimer = null
          if (!rafId) {
            rafId = requestAnimationFrame(flush)
          }
        }, THROTTLE_MS - (now - lastSentTs))
      }
    }

    let maximizeSettleTimer: ReturnType<typeof setTimeout> | null = null
    const handleWindowResize = () => {
      scheduleSync()
      if (maximizeSettleTimer) clearTimeout(maximizeSettleTimer)
      // Catch delayed `data-window-maximized` attribute updates so bottomRadius clips cleanly
      maximizeSettleTimer = setTimeout(() => {
        maximizeSettleTimer = null
        scheduleSync()
      }, 120)
    }

    const flushImmediate = () => {
      if (trailingTimer) {
        clearTimeout(trailingTimer)
        trailingTimer = null
      }
      if (!rafId) {
        rafId = requestAnimationFrame(flush)
      }
    }

    const ro = new ResizeObserver(flushImmediate)
    ro.observe(el)

    window.addEventListener('resize', handleWindowResize)
    window.addEventListener('focus', scheduleSync)
    window.addEventListener('lumina-browser-bounds-dirty', flushImmediate)
    return () => {
      if (rafId) cancelAnimationFrame(rafId)
      if (trailingTimer) clearTimeout(trailingTimer)
      if (maximizeSettleTimer) clearTimeout(maximizeSettleTimer)
      ro.disconnect()
      window.removeEventListener('resize', handleWindowResize)
      window.removeEventListener('focus', scheduleSync)
      window.removeEventListener('lumina-browser-bounds-dirty', flushImmediate)
    }
  }, [activeTabId, nativeApi, sendBoundsIfChanged, shouldShowWebview, viewportRef])

  // Ensure embedded WebViews are hidden when this workspace tab unmounts
  useEffect(() => {
    return () => {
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
