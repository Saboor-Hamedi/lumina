import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  Home,
  KeyRound,
  Plus,
  RotateCw,
  Search,
  Sparkles,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
  RotateCcw
} from 'lucide-react'
import ContextMenu from '../modals/ContextMenu'
import { useBrowserStore, MAX_HISTORY_ITEMS } from './utils/browserStore'
import { useSettingsStore } from '../../core/store/SettingStore'
import {
  BROWSER_SEARCH_ENGINES,
  QUICK_BOOKMARKS,
  SEARCH_BANGS,
  buildOmniboxSuggestions,
  computeResponsiveBrowserZoom,
  extractDisplayHost,
  getFaviconUrl,
  normalizeDomain,
  type BrowserSavedAccount
} from './utils/browserUrl'
import './css/browser.css'

export interface LuminaBrowserTabProps {
  /** Whether this browser surface is currently visible (hides native WebView while dragging). */
  isSelected?: boolean
  /** Pointer-down handler on the tabbar to drag the dock between Left & Right sides. */
  onHeaderPointerDown?: (e: React.PointerEvent) => void
  /** Closes the browser dock completely (leaving Lumina AI intact). */
  onCloseDock?: () => void
}

type BrowserPanelMode = 'none' | 'history' | 'accounts'

const OVERLAY_SELECTOR =
  '.modal-overlay, [role="dialog"], [aria-modal="true"], .command-palette-overlay, .native-dropdown-menu, .settings-modal-overlay, .quick-switcher-overlay, .context-menu, .backdrop-popover, .image-lightbox-overlay'

const BACKDROP_WRAPPER_SELECTOR =
  '.command-palette-overlay, .modal-overlay, .settings-modal-overlay, .quick-switcher-overlay, .image-lightbox-overlay'

const DIALOG_INNER_SELECTOR =
  '.command-palette-container, [role="dialog"], [aria-modal="true"]'

function rectsOverlap(a: DOMRect, b: DOMRect): boolean {
  if (a.width <= 0 || a.height <= 0 || b.width <= 0 || b.height <= 0) return false
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
}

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

function getNativeBrowserApi() {
  if (typeof window === 'undefined') return null
  const api = (window as any).api
  if (!api || typeof api.browserSyncTab !== 'function') return null
  return api as {
    browserSyncTab: (
      tabId: string,
      url: string,
      bounds: {
        x: number
        y: number
        width: number
        height: number
        viewportWidth?: number
        viewportHeight?: number
        bottomRadius?: number
      },
      visible: boolean,
      zoom?: number
    ) => Promise<void>
    browserSetBounds: (
      tabId: string,
      bounds: {
        x: number
        y: number
        width: number
        height: number
        viewportWidth?: number
        viewportHeight?: number
        bottomRadius?: number
      },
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
}

export const LuminaBrowserTab: React.FC<LuminaBrowserTabProps> = ({
  isSelected = true,
  onHeaderPointerDown,
  onCloseDock
}) => {
  const tabs = useBrowserStore((s) => s.tabs)
  const activeTabId = useBrowserStore((s) => s.activeTabId)
  const searchEngine = useBrowserStore((s) => s.searchEngine)
  const zoomMode = useBrowserStore((s) => s.zoomMode)
  const zoomFactor = useBrowserStore((s) => s.zoomFactor)
  const history = useBrowserStore((s) => s.history)
  const savedAccounts = useBrowserStore((s) => s.savedAccounts)
  const hydrated = useBrowserStore((s) => s.hydrated)
  const hydrateFromSettings = useBrowserStore((s) => s.hydrateFromSettings)
  const setActiveTab = useBrowserStore((s) => s.setActiveTab)
  const createBlankTab = useBrowserStore((s) => s.createBlankTab)
  const closeTab = useBrowserStore((s) => s.closeTab)
  const navigateTab = useBrowserStore((s) => s.navigateTab)
  const updateTabMeta = useBrowserStore((s) => s.updateTabMeta)
  const setSearchEngine = useBrowserStore((s) => s.setSearchEngine)
  const setZoomFactor = useBrowserStore((s) => s.setZoomFactor)
  const resetAutoZoom = useBrowserStore((s) => s.resetAutoZoom)
  const removeHistoryItem = useBrowserStore((s) => s.removeHistoryItem)
  const clearHistory = useBrowserStore((s) => s.clearHistory)
  const searchHistory = useBrowserStore((s) => s.searchHistory)
  const saveAccount = useBrowserStore((s) => s.saveAccount)
  const deleteAccount = useBrowserStore((s) => s.deleteAccount)

  const [effectiveZoom, setEffectiveZoom] = useState<number>(zoomFactor)
  const [isPageLoading, setIsPageLoading] = useState<boolean>(false)
  const loadingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const beginPageLoad = useCallback(() => {
    setIsPageLoading(true)
    if (loadingTimeoutRef.current) clearTimeout(loadingTimeoutRef.current)
    loadingTimeoutRef.current = setTimeout(() => {
      loadingTimeoutRef.current = null
      setIsPageLoading(false)
    }, 10000)
  }, [])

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

  // Re-hydrate once settings finish loading from app-config.json
  const persistedBrowserCfg = useSettingsStore((s) => s.settings?.browser)
  useEffect(() => {
    if (!hydrated || persistedBrowserCfg) {
      hydrateFromSettings()
    }
  }, [hydrated, persistedBrowserCfg, hydrateFromSettings])

  const activeTab = tabs.find((t) => t.id === activeTabId) || tabs[0]
  const [addressInput, setAddressInput] = useState(activeTab?.url || '')
  const [homeQuery, setHomeQuery] = useState('')
  const [selectedSuggestionIdx, setSelectedSuggestionIdx] = useState(-1)
  const [overlayOpen, setOverlayOpen] = useState(false)
  const [activePanel, setActivePanel] = useState<BrowserPanelMode>('none')
  const [historyFilter, setHistoryFilter] = useState('')
  const [ftsHistoryResults, setFtsHistoryResults] = useState<typeof history | null>(null)
  const [statusNotice, setStatusNotice] = useState<string | null>(null)
  const [toolbarMenu, setToolbarMenu] = useState<{ x: number; y: number } | null>(null)

  // Account form state (saved directly into app-config.json)
  const [accDomain, setAccDomain] = useState('')
  const [accLabel, setAccLabel] = useState('')
  const [accUsername, setAccUsername] = useState('')
  const [accPassword, setAccPassword] = useState('')
  const [showAccPassword, setShowAccPassword] = useState(false)
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({})

  const viewportRef = useRef<HTMLDivElement | null>(null)
  const omniboxRef = useRef<HTMLInputElement | null>(null)
  // Tracks the latest URL already loaded inside each native child WebView so in-page
  // navigations/redirects from YouTube/Google don't bounce redundant browserSyncTab IPCs back to Rust.
  const nativeUrlByTabRef = useRef<Record<string, string>>({})
  const lastBoundsKeyRef = useRef<string>('')
  // Strict single-in-flight IPC backpressure so rapid drag/resize frames during heavy
  // navigations (e.g. YouTube) coalesce cleanly instead of flooding the Win32 UI thread.
  const ipcInFlightRef = useRef<boolean>(false)
  const pendingBoundsRef = useRef<{
    tabId: string
    bounds: {
      x: number
      y: number
      width: number
      height: number
      viewportWidth?: number
      viewportHeight?: number
      bottomRadius?: number
    }
    zoom: number
  } | null>(null)
  const activeTabCurrentId = activeTab?.id || ''
  const activeTabCurrentUrl = activeTab?.url || ''

  const nativeApi = getNativeBrowserApi()
  const activeEngineLabel =
    BROWSER_SEARCH_ENGINES.find((e) => e.id === searchEngine)?.label || 'Google'

  const activeDomain = useMemo(
    () => (activeTab?.url ? normalizeDomain(activeTab.url) : ''),
    [activeTab?.url]
  )

  const matchingAccounts = useMemo(() => {
    if (!activeDomain) return []
    return savedAccounts.filter(
      (a) =>
        a.domain === activeDomain ||
        activeDomain.endsWith(`.${a.domain}`) ||
        a.domain.endsWith(`.${activeDomain}`)
    )
  }, [activeDomain, savedAccounts])

  const homeSuggestions = useMemo(
    () => buildOmniboxSuggestions(homeQuery, history, savedAccounts, 6),
    [homeQuery, history, savedAccounts]
  )

  // Blazing-fast SQLite FTS5 search whenever the History panel is open and query changes
  useEffect(() => {
    if (activePanel !== 'history') {
      setFtsHistoryResults(null)
      return
    }
    const q = historyFilter.trim()
    if (!q) {
      setFtsHistoryResults(null)
      return
    }
    let cancelled = false
    searchHistory(q, 150).then((rows) => {
      if (!cancelled) setFtsHistoryResults(rows)
    })
    return () => {
      cancelled = true
    }
  }, [activePanel, historyFilter, history, searchHistory])

  const filteredHistory = useMemo(() => {
    const q = historyFilter.trim()
    if (!q) return history
    if (ftsHistoryResults !== null) return ftsHistoryResults
    const ql = q.toLowerCase()
    return history.filter(
      (h) =>
        h.title.toLowerCase().includes(ql) ||
        h.url.toLowerCase().includes(ql) ||
        (h.searchQuery && h.searchQuery.toLowerCase().includes(ql))
    )
  }, [history, historyFilter, ftsHistoryResults])

  const flashNotice = useCallback((msg: string) => {
    setStatusNotice(msg)
    setTimeout(() => {
      setStatusNotice((prev) => (prev === msg ? null : prev))
    }, 2400)
  }, [])

  // Sync omnibox text when switching tabs or when the active tab navigates
  useEffect(() => {
    setAddressInput(activeTab?.url || '')
  }, [activeTab?.id, activeTab?.url])

  // Pre-fill account domain when opening Accounts panel on an active site
  useEffect(() => {
    if (activePanel === 'accounts' && activeDomain && !accDomain) {
      setAccDomain(activeDomain)
      setAccLabel(activeTab?.title || activeDomain)
    }
  }, [activePanel, activeDomain, accDomain, activeTab?.title])

  // Listen for live URL, document title, new-tab, and memory-suspension events from Rust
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
  }, [])

  // Detect modal / command palette / dropdown overlays ONLY while a live native WebView is active,
  // watching childList only (zero attribute-mutation thrashing or layout reflows).
  const needsOverlayWatch = Boolean(
    nativeApi && isSelected && activePanel === 'none' && activeTabCurrentUrl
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
  }, [needsOverlayWatch])

  const measureViewportBounds = useCallback(() => {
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
  }, [])

  const shouldShowWebview = Boolean(
    isSelected && !overlayOpen && activePanel === 'none' && activeTabCurrentId && activeTabCurrentUrl
  )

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

  // Sync whenever active tab ID, URL, zoom, panel, selection, or overlay state changes
  // (primitive deps ensure document title updates never re-sync or recreate observers).
  useEffect(() => {
    const api = getNativeBrowserApi()
    if (!api) return

    if (!shouldShowWebview || !activeTabCurrentId || !activeTabCurrentUrl) {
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
    const boundsKey = `${activeTabCurrentId}:${bounds.x},${bounds.y},${bounds.width},${bounds.height},${bounds.viewportWidth},${bounds.viewportHeight},${bounds.bottomRadius}@${nextZoom}`
    // If this URL change came from an in-page WebView navigation (link click / redirect),
    // never bounce `browserSyncTab` back to Rust (which could abort in-flight redirects);
    // only update bounds if the viewport moved/resized.
    if (nativeUrlByTabRef.current[activeTabCurrentId] === activeTabCurrentUrl) {
      if (lastBoundsKeyRef.current !== boundsKey) {
        sendBoundsIfChanged(activeTabCurrentId, false)
      }
      return
    }

    lastBoundsKeyRef.current = boundsKey
    nativeUrlByTabRef.current[activeTabCurrentId] = activeTabCurrentUrl
    pendingBoundsRef.current = null
    ipcInFlightRef.current = true
    api
      .browserSyncTab(activeTabCurrentId, activeTabCurrentUrl, bounds, true, nextZoom)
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
      sendBoundsIfChanged(activeTabCurrentId, false)
    })
    return () => cancelAnimationFrame(rafId)
    // Intentionally omit zoomMode/zoomFactor here: zoom changes call browserSetZoom directly
    // for instant, stutter-free scaling without re-running browserSyncTab.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shouldShowWebview, activeTabCurrentId, activeTabCurrentUrl, measureViewportBounds])

  // Track viewport geometry changes ONLY while the embedded WebView is visible,
  // throttled to ~30fps with a trailing snap so IPC never floods the Win32 UI thread.
  useEffect(() => {
    if (!nativeApi || !shouldShowWebview || !activeTabCurrentId) return
    const el = viewportRef.current
    if (!el) return

    let rafId = 0
    let trailingTimer: ReturnType<typeof setTimeout> | null = null
    let lastSentTs = 0
    const THROTTLE_MS = 32

    const flush = () => {
      rafId = 0
      lastSentTs = performance.now()
      sendBoundsIfChanged(activeTabCurrentId, false)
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
  }, [activeTabCurrentId, nativeApi, sendBoundsIfChanged, shouldShowWebview])

  // Ensure embedded WebViews are hidden when this workspace tab unmounts
  useEffect(() => {
    return () => {
      lastBoundsKeyRef.current = ''
      const api = getNativeBrowserApi()
      if (api) api.browserHideAll().catch(() => {})
    }
  }, [])

  const handleNavigate = useCallback(
    (raw: string) => {
      if (!activeTab) return
      const resolved = navigateTab(activeTab.id, raw)
      if (!resolved) return
      setActivePanel('none')
      beginPageLoad()
      setAddressInput(resolved)
    },
    [activeTab, beginPageLoad, navigateTab]
  )

  const handleOmniboxSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    handleNavigate(addressInput)
  }

  const handleHomeSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (selectedSuggestionIdx >= 0 && homeSuggestions[selectedSuggestionIdx]) {
      handleNavigate(homeSuggestions[selectedSuggestionIdx].url)
      setHomeQuery('')
      setSelectedSuggestionIdx(-1)
      return
    }
    if (!homeQuery.trim()) return
    handleNavigate(homeQuery)
    setHomeQuery('')
    setSelectedSuggestionIdx(-1)
  }

  const handleHomeInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!homeSuggestions.length) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setSelectedSuggestionIdx((prev) => (prev + 1) % homeSuggestions.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setSelectedSuggestionIdx((prev) =>
        prev <= 0 ? homeSuggestions.length - 1 : prev - 1
      )
    } else if (e.key === 'Escape') {
      setSelectedSuggestionIdx(-1)
    }
  }

  const handleHistoryNav = (action: 'back' | 'forward' | 'reload') => {
    if (!activeTab?.url) return
    setActivePanel('none')
    beginPageLoad()
    const api = getNativeBrowserApi()
    if (api) {
      api.browserHistoryNav(activeTab.id, action).catch(() => finishPageLoad())
    }
  }

  const handleGoHome = () => {
    if (!activeTab) return
    setActivePanel('none')
    finishPageLoad()
    delete nativeUrlByTabRef.current[activeTab.id]
    lastBoundsKeyRef.current = ''
    const api = getNativeBrowserApi()
    if (api) {
      api.browserHideAll().catch(() => {})
    }
    updateTabMeta(activeTab.id, { url: '', title: 'New Tab' })
    setAddressInput('')
  }

  const handleOpenExternal = () => {
    if (!activeTab?.url) return
    const api = getNativeBrowserApi()
    if (api?.openExternal) {
      api.openExternal(activeTab.url).catch(() => {})
    } else if (typeof window !== 'undefined') {
      window.open(activeTab.url, '_blank', 'noopener,noreferrer')
    }
  }

  const handleSaveAccount = (e: React.FormEvent) => {
    e.preventDefault()
    if (!accDomain.trim() || !accUsername.trim()) return
    saveAccount({
      domain: accDomain.trim(),
      label: accLabel.trim() || accDomain.trim(),
      username: accUsername.trim(),
      password: accPassword,
      loginUrl: activeTab?.url || `https://${normalizeDomain(accDomain)}`
    })
    setAccUsername('')
    setAccPassword('')
    flashNotice('Login details saved to app-config.json')
  }

  const handleAutofillAccount = async (account: BrowserSavedAccount) => {
    if (!activeTab) return
    setActivePanel('none')
    const api = getNativeBrowserApi()
    if (!activeTab.url && account.loginUrl) {
      handleNavigate(account.loginUrl)
      flashNotice(`Opened ${account.domain} — click Key again to autofill`)
      return
    }
    if (api?.browserAutofillLogin) {
      try {
        await api.browserAutofillLogin(activeTab.id, account.username, account.password || '')
        flashNotice(`Filled login for ${account.domain}`)
      } catch {
        flashNotice('Open the site login page first to autofill')
      }
    }
  }

  const handleCopyText = (text: string, label: string) => {
    if (!text || typeof navigator === 'undefined' || !navigator.clipboard) return
    navigator.clipboard.writeText(text).catch(() => {})
    flashNotice(`Copied ${label}`)
  }

  const applyManualZoom = useCallback(
    (next: number) => {
      const clamped = Math.round(Math.max(0.5, Math.min(1.5, next)) * 100) / 100
      setEffectiveZoom(clamped)
      setZoomFactor(clamped)
      if (activeTabCurrentId) {
        getNativeBrowserApi()?.browserSetZoom?.(activeTabCurrentId, clamped).catch(() => {})
      }
      flashNotice(`Zoom ${Math.round(clamped * 100)}%`)
    },
    [activeTabCurrentId, flashNotice, setZoomFactor]
  )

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

  const handleResetAutoZoom = useCallback(() => {
    resetAutoZoom()
    const bounds = measureViewportBounds()
    const nextAuto = computeResponsiveBrowserZoom(bounds?.width ?? 0, 'auto', 0.88)
    setEffectiveZoom(nextAuto)
    if (activeTabCurrentId) {
      getNativeBrowserApi()?.browserSetZoom?.(activeTabCurrentId, nextAuto).catch(() => {})
    }
    flashNotice(`Responsive Auto Zoom (${Math.round(nextAuto * 100)}%)`)
  }, [activeTabCurrentId, flashNotice, measureViewportBounds, resetAutoZoom])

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

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
      e.preventDefault()
      omniboxRef.current?.focus()
      omniboxRef.current?.select()
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 't') {
      e.preventDefault()
      setActivePanel('none')
      createBlankTab()
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'h') {
      e.preventDefault()
      setActivePanel((p) => (p === 'history' ? 'none' : 'history'))
    } else if ((e.ctrlKey || e.metaKey) && (e.key === '-' || e.key === '_')) {
      e.preventDefault()
      handleStepZoom(-1)
    } else if ((e.ctrlKey || e.metaKey) && (e.key === '=' || e.key === '+')) {
      e.preventDefault()
      handleStepZoom(1)
    } else if ((e.ctrlKey || e.metaKey) && e.key === '0') {
      e.preventDefault()
      applyManualZoom(1.0)
    }
  }

  return (
    <div className="lumina-browser-root" onKeyDown={handleKeyDown}>
      {/* Borderless internal browser tab strip (drag empty area to move dock Left/Right) */}
      <div
        className={`lumina-browser-tabbar${onHeaderPointerDown ? ' is-draggable' : ''}`}
        role="tablist"
        aria-label="Lumina Browser Tabs"
        onPointerDown={onHeaderPointerDown}
        title={onHeaderPointerDown ? 'Drag to move browser to left, between, or right' : undefined}
      >
        <div className="lumina-browser-tabs-scroll">
          {tabs.map((tab) => {
            const isActive = tab.id === activeTab?.id
            const favicon = getFaviconUrl(tab.url)
            return (
              <div
                key={tab.id}
                role="tab"
                aria-selected={isActive}
                className={`lumina-browser-tab${isActive ? ' is-active' : ''}`}
                title={tab.url ? `${tab.title} — ${tab.url}` : 'New Tab'}
                onClick={() => {
                  setActivePanel('none')
                  setActiveTab(tab.id)
                }}
                onMouseDown={(e) => {
                  if (e.button === 1) {
                    e.preventDefault()
                    closeTab(tab.id)
                  }
                }}
              >
                {favicon ? (
                  <img
                    src={favicon}
                    alt=""
                    className="lumina-browser-tab-favicon"
                    onError={(e) => {
                      ;(e.currentTarget as HTMLImageElement).style.display = 'none'
                    }}
                  />
                ) : (
                  <Globe size={12} className="lumina-browser-tab-icon" />
                )}
                <span className="lumina-browser-tab-title">
                  {tab.title || extractDisplayHost(tab.url)}
                </span>
                <button
                  type="button"
                  className="lumina-browser-tab-close"
                  aria-label={`Close ${tab.title || 'tab'}`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation()
                    closeTab(tab.id)
                  }}
                >
                  <X size={11} />
                </button>
              </div>
            )
          })}
        </div>

        <div className="lumina-browser-tabbar-actions">
          <button
            type="button"
            className="lumina-browser-new-tab-btn"
            title="New browser tab (Ctrl+T)"
            aria-label="New browser tab"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => {
              setActivePanel('none')
              createBlankTab()
            }}
          >
            <Plus size={14} />
          </button>

          {onCloseDock && (
            <button
              type="button"
              className="lumina-browser-dock-close-btn"
              title="Close Lumina Browser"
              aria-label="Close Lumina Browser"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation()
                onCloseDock()
              }}
            >
              <X size={13} />
            </button>
          )}
        </div>
      </div>

      {/* Navigation controls & Omnibox (right-click for native Lumina zoom menu) */}
      <div
        className="lumina-browser-toolbar"
        onContextMenu={(e) => {
          if ((e.target as HTMLElement).closest('input')) return
          e.preventDefault()
          e.stopPropagation()
          setToolbarMenu({ x: e.clientX, y: e.clientY })
        }}
      >
        <div className="lumina-browser-nav-group">
          <button
            type="button"
            className="lumina-browser-icon-btn"
            title="Back"
            aria-label="Back"
            disabled={!activeTab?.url}
            onClick={() => handleHistoryNav('back')}
          >
            <ArrowLeft size={14} />
          </button>
          <button
            type="button"
            className="lumina-browser-icon-btn"
            title="Forward"
            aria-label="Forward"
            disabled={!activeTab?.url}
            onClick={() => handleHistoryNav('forward')}
          >
            <ArrowRight size={14} />
          </button>
          <button
            type="button"
            className="lumina-browser-icon-btn"
            title={isPageLoading ? 'Loading…' : 'Reload'}
            aria-label="Reload"
            disabled={!activeTab?.url}
            onClick={() => handleHistoryNav('reload')}
          >
            <RotateCw size={13} className={isPageLoading ? 'lumina-browser-spin' : undefined} />
          </button>
          <button
            type="button"
            className="lumina-browser-icon-btn"
            title="Start Page"
            aria-label="Start Page"
            onClick={handleGoHome}
          >
            <Home size={13} />
          </button>
        </div>

        <form className="lumina-browser-omnibox" onSubmit={handleOmniboxSubmit}>
          {activeTab?.url ? (
            <Globe size={13} className="lumina-browser-omnibox-icon" />
          ) : (
            <Search size={13} className="lumina-browser-omnibox-icon" />
          )}
          <input
            ref={omniboxRef}
            type="text"
            className="lumina-browser-omnibox-input"
            value={addressInput}
            onChange={(e) => setAddressInput(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            placeholder={`Search ${activeEngineLabel}, enter URL, or use @yt @gh @wiki...`}
            aria-label="Browser address or search"
            spellCheck={false}
          />
        </form>

        <div className="lumina-browser-nav-group">
          <button
            type="button"
            className={`lumina-browser-icon-btn${activePanel === 'accounts' ? ' is-active' : ''}`}
            title={
              matchingAccounts.length > 0
                ? `Saved Logins (${matchingAccounts.length} for ${activeDomain})`
                : 'Saved Logins (stored in app-config.json)'
            }
            aria-label="Saved Logins"
            onClick={() => setActivePanel((p) => (p === 'accounts' ? 'none' : 'accounts'))}
          >
            <KeyRound size={13} />
            {matchingAccounts.length > 0 && (
              <span className="lumina-browser-badge">{matchingAccounts.length}</span>
            )}
          </button>

          <button
            type="button"
            className={`lumina-browser-icon-btn${activePanel === 'history' ? ' is-active' : ''}`}
            title={`History (${history.length}/${MAX_HISTORY_ITEMS}) — Ctrl+H`}
            aria-label="Browsing History"
            onClick={() => setActivePanel((p) => (p === 'history' ? 'none' : 'history'))}
          >
            <Clock size={13} />
          </button>

          <button
            type="button"
            className="lumina-browser-icon-btn"
            title="Open in external browser"
            aria-label="Open in external browser"
            disabled={!activeTab?.url}
            onClick={handleOpenExternal}
          >
            <ExternalLink size={13} />
          </button>
        </div>
      </div>

      {statusNotice && <div className="lumina-browser-notice">{statusNotice}</div>}

      {/* Thin 2px animated loading bar directly above the WebView */}
      <div
        className={`lumina-browser-load-track${isPageLoading ? ' is-loading' : ''}`}
        aria-hidden={!isPageLoading}
      >
        <div className="lumina-browser-load-bar" />
      </div>

      {/* Viewport host */}
      <div
        ref={viewportRef}
        className={`lumina-browser-viewport${activeTab?.url && activePanel === 'none' ? ' is-web-active' : ''}`}
      >
        {activePanel === 'history' ? (
          <div className="lumina-browser-panel">
            <div className="lumina-browser-panel-header">
              <div className="lumina-browser-panel-title">
                <Clock size={15} />
                <span>Browsing History</span>
                <span className="lumina-browser-panel-meta">
                  {history.length} {history.length === 1 ? 'item' : 'items'}
                </span>
              </div>
              <div className="lumina-browser-panel-actions">
                {history.length > 0 && (
                  <button
                    type="button"
                    className="lumina-browser-text-btn is-danger"
                    onClick={clearHistory}
                  >
                    <Trash2 size={12} /> Clear All
                  </button>
                )}
                <button
                  type="button"
                  className="lumina-browser-icon-btn"
                  aria-label="Close history"
                  onClick={() => setActivePanel('none')}
                >
                  <X size={14} />
                </button>
              </div>
            </div>

            <div className="lumina-browser-panel-search">
              <Search size={13} />
              <input
                type="text"
                value={historyFilter}
                onChange={(e) => setHistoryFilter(e.target.value)}
                placeholder="Filter history by title or URL..."
                autoFocus
              />
            </div>

            <div className="lumina-browser-panel-list">
              {filteredHistory.length === 0 ? (
                <div className="lumina-browser-panel-empty">
                  {history.length === 0 ? 'No browsing history yet.' : 'No matching history entries.'}
                </div>
              ) : (
                filteredHistory.map((item) => {
                  const fav = getFaviconUrl(item.url)
                  return (
                    <div key={item.id ?? item.url} className="lumina-browser-list-row">
                      <button
                        type="button"
                        className="lumina-browser-list-main"
                        onClick={() => handleNavigate(item.url)}
                      >
                        {fav ? (
                          <img src={fav} alt="" className="lumina-browser-tab-favicon" />
                        ) : (
                          <Globe size={13} className="lumina-browser-tab-icon" />
                        )}
                        <div className="lumina-browser-list-text">
                          <span className="lumina-browser-list-title">{item.title}</span>
                          <span className="lumina-browser-list-sub">{item.url}</span>
                        </div>
                      </button>
                      <span
                        className={`lumina-browser-visit-badge${item.visits > 1 ? ' is-repeat' : ''}`}
                        title={`Visited ${item.visits} ${item.visits === 1 ? 'time' : 'times'}`}
                      >
                        {item.visits}×
                      </span>
                      <button
                        type="button"
                        className="lumina-browser-icon-btn"
                        aria-label="Remove history item"
                        onClick={() => {
                          removeHistoryItem(item.url, item.id)
                          setFtsHistoryResults((prev) =>
                            prev
                              ? prev.filter(
                                  (h) =>
                                    (item.id !== undefined ? h.id !== item.id : true) &&
                                    h.url !== item.url
                                )
                              : null
                          )
                        }}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  )
                })
              )}
            </div>
          </div>
        ) : activePanel === 'accounts' ? (
          <div className="lumina-browser-panel">
            <div className="lumina-browser-panel-header">
              <div className="lumina-browser-panel-title">
                <KeyRound size={15} />
                <span>Saved Site Logins</span>
                <span className="lumina-browser-panel-meta">Stored in app-config.json</span>
              </div>
              <button
                type="button"
                className="lumina-browser-icon-btn"
                aria-label="Close saved logins"
                onClick={() => setActivePanel('none')}
              >
                <X size={14} />
              </button>
            </div>

            <form className="lumina-browser-account-form" onSubmit={handleSaveAccount}>
              <input
                type="text"
                placeholder="Site domain (e.g. github.com)"
                value={accDomain}
                onChange={(e) => setAccDomain(e.target.value)}
                required
              />
              <input
                type="text"
                placeholder="Label (optional, e.g. Work GitHub)"
                value={accLabel}
                onChange={(e) => setAccLabel(e.target.value)}
              />
              <input
                type="text"
                placeholder="Email or username"
                value={accUsername}
                onChange={(e) => setAccUsername(e.target.value)}
                required
              />
              <div className="lumina-browser-password-field">
                <input
                  type={showAccPassword ? 'text' : 'password'}
                  placeholder="Password (optional)"
                  value={accPassword}
                  onChange={(e) => setAccPassword(e.target.value)}
                />
                <button
                  type="button"
                  className="lumina-browser-icon-btn"
                  aria-label={showAccPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowAccPassword((v) => !v)}
                >
                  {showAccPassword ? <EyeOff size={13} /> : <Eye size={13} />}
                </button>
              </div>
              <button type="submit" className="lumina-browser-primary-btn">
                Save Login
              </button>
            </form>

            <div className="lumina-browser-panel-list">
              {savedAccounts.length === 0 ? (
                <div className="lumina-browser-panel-empty">
                  No saved logins yet. Add a site above to save details to app-config.json and
                  enable one-click autofill.
                </div>
              ) : (
                savedAccounts.map((acc) => {
                  const isRevealed = Boolean(revealedIds[acc.id])
                  return (
                    <div key={acc.id} className="lumina-browser-account-row">
                      <div className="lumina-browser-list-text">
                        <span className="lumina-browser-list-title">
                          {acc.label} <small>({acc.domain})</small>
                        </span>
                        <span className="lumina-browser-list-sub">
                          {acc.username}
                          {acc.password
                            ? ` · ${isRevealed ? acc.password : '••••••••'}`
                            : ''}
                        </span>
                      </div>
                      <div className="lumina-browser-account-actions">
                        <button
                          type="button"
                          className="lumina-browser-text-btn"
                          title="Fill into current page"
                          onClick={() => handleAutofillAccount(acc)}
                        >
                          <Sparkles size={12} /> Fill
                        </button>
                        <button
                          type="button"
                          className="lumina-browser-icon-btn"
                          title="Copy username"
                          onClick={() => handleCopyText(acc.username, 'username')}
                        >
                          <Copy size={12} />
                        </button>
                        {acc.password && (
                          <button
                            type="button"
                            className="lumina-browser-icon-btn"
                            title={isRevealed ? 'Hide password' : 'Reveal password'}
                            onClick={() =>
                              setRevealedIds((prev) => ({ ...prev, [acc.id]: !prev[acc.id] }))
                            }
                          >
                            {isRevealed ? <EyeOff size={12} /> : <Eye size={12} />}
                          </button>
                        )}
                        <button
                          type="button"
                          className="lumina-browser-icon-btn"
                          title="Delete saved login"
                          onClick={() => deleteAccount(acc.id)}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </div>
        ) : !activeTab?.url ? (
          <div className="lumina-browser-home">
            <div className="lumina-browser-home-brand">
              <Globe size={24} />
              <span>Lumina Browser</span>
            </div>

            <div className="lumina-browser-home-search-wrap">
              <form className="lumina-browser-home-search" onSubmit={handleHomeSearchSubmit}>
                <Search size={16} className="lumina-browser-omnibox-icon" />
                <input
                  type="text"
                  value={homeQuery}
                  onChange={(e) => {
                    setHomeQuery(e.target.value)
                    setSelectedSuggestionIdx(-1)
                  }}
                  onKeyDown={handleHomeInputKeyDown}
                  placeholder={`Search with ${activeEngineLabel} or type @yt, @gh, @wiki...`}
                  aria-label="Search the web"
                  autoFocus
                />
              </form>

              {homeSuggestions.length > 0 && (
                <div className="lumina-browser-suggestions" role="listbox">
                  {homeSuggestions.map((item, idx) => (
                    <button
                      key={item.url}
                      type="button"
                      role="option"
                      aria-selected={idx === selectedSuggestionIdx}
                      className={`lumina-browser-suggestion-item${idx === selectedSuggestionIdx ? ' is-selected' : ''}`}
                      onClick={() => {
                        handleNavigate(item.url)
                        setHomeQuery('')
                      }}
                    >
                      <span className="lumina-browser-suggestion-title">{item.title}</span>
                      <span className="lumina-browser-suggestion-sub">{item.subtitle}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="lumina-browser-engine-pills" role="group" aria-label="Search Engine">
              {BROWSER_SEARCH_ENGINES.map((eng) => (
                <button
                  key={eng.id}
                  type="button"
                  className={`lumina-browser-engine-pill${searchEngine === eng.id ? ' is-active' : ''}`}
                  onClick={() => setSearchEngine(eng.id)}
                >
                  {eng.label}
                </button>
              ))}
            </div>

            <div className="lumina-browser-bookmarks">
              {QUICK_BOOKMARKS.map((bm) => (
                <button
                  key={bm.url}
                  type="button"
                  className="lumina-browser-bookmark-card"
                  onClick={() => handleNavigate(bm.url)}
                >
                  <img
                    src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(bm.domain)}&sz=32`}
                    alt=""
                  />
                  <span>{bm.label}</span>
                </button>
              ))}
            </div>

            <div className="lumina-browser-bang-hint">
              Quick search:{' '}
              {SEARCH_BANGS.slice(4).map((b) => (
                <code key={b.prefix}>{b.prefix}</code>
              ))}
            </div>
          </div>
        ) : !nativeApi ? (
          <iframe
            key={activeTab.id}
            src={activeTab.url}
            title={activeTab.title || 'Lumina Browser'}
            className="lumina-browser-fallback-iframe"
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
          />
        ) : null}
      </div>

      {/* Browser Dock Status Bar — exact 28px height & --bg-shell chrome matching Main App & Lumina AI */}
      <div
        className="lumina-browser-statusbar"
        role="status"
        aria-label="Browser Status Bar"
        onContextMenu={(e) => {
          e.preventDefault()
          setToolbarMenu({ x: e.clientX, y: e.clientY })
        }}
      >
        <div className="lumina-browser-statusbar-left">
          <span className="lumina-browser-statusbar-host">
            <Globe size={11} />
            <span>{activeTab.url ? extractDisplayHost(activeTab.url) : 'New Tab'}</span>
          </span>
          {isPageLoading && <span className="lumina-browser-statusbar-loading">Loading…</span>}
        </div>

        <div className="lumina-browser-statusbar-right">
          <button
            type="button"
            className="status-bar-btn"
            onClick={() => (zoomMode === 'manual' ? handleResetAutoZoom() : applyManualZoom(1.0))}
            title={
              zoomMode === 'manual'
                ? 'Click to restore Auto Responsive Zoom'
                : 'Auto Responsive Zoom (click for 100%)'
            }
          >
            <span>{Math.round(effectiveZoom * 100)}%</span>
          </button>
          {activeTab.url && (
            <button
              type="button"
              className="status-bar-btn"
              onClick={handleOpenExternal}
              title="Open in default browser"
              aria-label="Open in default browser"
            >
              <ExternalLink size={11} />
            </button>
          )}
        </div>
      </div>

      {toolbarMenu && (
        <ContextMenu
          x={toolbarMenu.x}
          y={toolbarMenu.y}
          onClose={() => setToolbarMenu(null)}
          options={[
            {
              id: '__browser-zoom-header',
              type: 'custom',
              render: () => (
                <div className="status-bar-menu-header">
                  <span className="status-bar-menu-title">Browser Zoom</span>
                  <span className="status-bar-menu-hint">{Math.round(effectiveZoom * 100)}%</span>
                </div>
              )
            },
            {
              id: 'zoom-in',
              label: 'Zoom In',
              icon: <ZoomIn size={14} />,
              shortcut: 'Ctrl++',
              keepOpen: true,
              onClick: () => handleStepZoom(1)
            },
            {
              id: 'zoom-out',
              label: 'Zoom Out',
              icon: <ZoomOut size={14} />,
              shortcut: 'Ctrl+-',
              keepOpen: true,
              onClick: () => handleStepZoom(-1)
            },
            {
              id: 'zoom-reset',
              label: 'Actual Size (100%)',
              icon: <RotateCcw size={14} />,
              shortcut: 'Ctrl+0',
              onClick: () => applyManualZoom(1.0)
            },
            { id: '__zoom-div', type: 'divider' },
            {
              id: 'zoom-auto',
              label: 'Auto Responsive Zoom',
              icon: <Sparkles size={14} />,
              onClick: () => handleResetAutoZoom()
            }
          ]}
        />
      )}
    </div>
  )
}

export default LuminaBrowserTab
