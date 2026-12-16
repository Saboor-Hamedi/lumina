import { create } from 'zustand'
import { useSettingsStore } from '../../../core/store/SettingStore'
import { useLuminaDockStore } from '../../AI/store/luminaDockStore'
import {
  extractDisplayHost,
  normalizeDomain,
  resolveBrowserInput,
  type BrowserHistoryItem,
  type BrowserSavedAccount,
  type BrowserSearchEngine,
  type BrowserZoomMode
} from './browserUrl'
import {
  buildClientCanonicalKey,
  clearAllHistoryEntries,
  deleteHistoryEntry,
  hasNativeHistoryDb,
  isImmediateRedirectBounce,
  recordHistoryVisit,
  searchHistoryEntries,
  updateHistoryEntryTitle
} from './browserHistoryClient'

/** Hard cap so browsing history never bloats `app-config.json` or slows down search. */
export const MAX_HISTORY_ITEMS = 250
/** Hard cap on saved site accounts in `app-config.json`. */
export const MAX_SAVED_ACCOUNTS = 100

export type BrowserDockSide = 'left' | 'between' | 'right'
export const BROWSER_DOCK_MIN_WIDTH = 220
export const BROWSER_DOCK_DEFAULT_WIDTH = 480
export const BROWSER_DOCK_CLOSE_THRESHOLD = 120
const BROWSER_DOCK_RESIZE_STEP = 16
const MIN_EDITOR_BREATHING_WIDTH = 300
let keyboardResizeSettleTimer: ReturnType<typeof setTimeout> | null = null

export function resolveMaxBrowserDockWidth(): number {
  if (typeof window === 'undefined') return 900
  const vw = window.innerWidth
  const luminaState = useLuminaDockStore.getState()
  const luminaReserved = luminaState.isOpen ? luminaState.width + 14 : 48
  const chromeReserved = 84 // Left/Right ActivityBars + outer gaps
  const available = vw - luminaReserved - chromeReserved - MIN_EDITOR_BREATHING_WIDTH
  return Math.max(BROWSER_DOCK_MIN_WIDTH, Math.min(Math.round(vw * 0.56), available))
}

export function resolveBalancedBrowserDockWidth(preferred: number): number {
  if (typeof window === 'undefined') return preferred
  const vw = window.innerWidth
  const maxW = resolveMaxBrowserDockWidth()
  const luminaState = useLuminaDockStore.getState()
  // When both Lumina AI and Editor are open, default to an even 3-pane balance if preferred is too wide
  if (luminaState.isOpen) {
    const evenTarget = Math.round((vw - luminaState.width - 24) * 0.48)
    const bounded = Math.min(preferred, Math.max(BROWSER_DOCK_MIN_WIDTH, evenTarget), maxW)
    return Math.round(Math.max(BROWSER_DOCK_MIN_WIDTH, bounded))
  }
  return Math.round(Math.max(BROWSER_DOCK_MIN_WIDTH, Math.min(maxW, preferred)))
}

export interface BrowserTabItem {
  id: string
  url: string
  title: string
  createdAt: number
  isSuspended?: boolean
}

interface BrowserStoreState {
  isDockOpen: boolean
  dockSide: BrowserDockSide
  dockWidth: number
  isKeyboardResizing: boolean
  tabs: BrowserTabItem[]
  activeTabId: string | null
  searchEngine: BrowserSearchEngine
  zoomMode: BrowserZoomMode
  zoomFactor: number
  history: BrowserHistoryItem[]
  savedAccounts: BrowserSavedAccount[]
  hydrated: boolean

  openDock: () => void
  closeDock: () => void
  toggleDock: () => void
  setDockSide: (side: BrowserDockSide) => void
  setDockWidth: (width: number) => void
  setKeyboardResizing: (active: boolean) => void
  settleKeyboardResize: () => void
  nudgeDockWidth: (direction: 'left' | 'right', stepPx?: number) => boolean
  hydrateFromSettings: () => void
  openTab: (url: string, title?: string) => string
  createBlankTab: () => string
  closeTab: (id: string) => void
  setActiveTab: (id: string) => void
  navigateTab: (id: string, rawInput: string) => string
  updateTabMeta: (
    id: string,
    patch: Partial<Pick<BrowserTabItem, 'url' | 'title' | 'isSuspended'>>
  ) => void
  markTabSuspended: (id: string) => void
  suspendInactiveTabs: () => Promise<number>
  setSearchEngine: (engine: BrowserSearchEngine) => void
  setZoomFactor: (zoom: number) => void
  resetAutoZoom: () => void
  recordHistory: (
    url: string,
    title?: string,
    searchQuery?: string,
    fromInPageNav?: boolean
  ) => void
  searchHistory: (query: string, limit?: number) => Promise<BrowserHistoryItem[]>
  removeHistoryItem: (url: string, id?: number) => void
  clearHistory: () => void
  saveAccount: (
    account: Omit<BrowserSavedAccount, 'id' | 'updatedAt'> & { id?: string }
  ) => BrowserSavedAccount
  deleteAccount: (id: string) => void
}

let tabCounter = 1
function nextBrowserTabId(): string {
  tabCounter += 1
  return `btab-${Date.now().toString(36)}-${tabCounter}`
}

let historyPersistTimer: ReturnType<typeof setTimeout> | null = null

function persistBrowserConfig(
  state: Pick<
    BrowserStoreState,
    'isDockOpen' | 'searchEngine' | 'zoomMode' | 'zoomFactor' | 'dockSide' | 'dockWidth' | 'history' | 'savedAccounts'
  >,
  immediate = false
): void {
  const write = () => {
    const settingsStore = useSettingsStore.getState()
    if (typeof settingsStore.updateSetting === 'function') {
      settingsStore
        .updateSetting('browser', {
          searchEngine: state.searchEngine,
          zoomMode: state.zoomMode,
          zoomFactor: state.zoomFactor,
          dockOpen: state.isDockOpen,
          dockSide: state.dockSide,
          dockWidth: state.dockWidth,
          // Keep SQLite (`lumina-browser-history.db`) as the single source of truth for history
          history: hasNativeHistoryDb() ? [] : state.history.slice(0, MAX_HISTORY_ITEMS),
          savedAccounts: state.savedAccounts.slice(0, MAX_SAVED_ACCOUNTS)
        })
        .catch(() => {})
    }
  }

  if (historyPersistTimer) {
    clearTimeout(historyPersistTimer)
    historyPersistTimer = null
  }
  if (immediate) {
    write()
  } else {
    historyPersistTimer = setTimeout(write, 800)
  }
}

const initialTab: BrowserTabItem = {
  id: 'btab-home',
  url: '',
  title: 'New Tab',
  createdAt: Date.now()
}

export const useBrowserStore = create<BrowserStoreState>((set, get) => ({
  isDockOpen: false,
  dockSide: 'right',
  dockWidth: BROWSER_DOCK_DEFAULT_WIDTH,
  isKeyboardResizing: false,
  tabs: [initialTab],
  activeTabId: initialTab.id,
  searchEngine: 'google',
  zoomMode: 'auto',
  zoomFactor: 0.88,
  history: [],
  savedAccounts: [],
  hydrated: false,

  openDock: () => {
    set((state) => {
      const cfg = useSettingsStore.getState().settings?.browser
      const savedSide: BrowserDockSide =
        !state.hydrated &&
        (cfg?.dockSide === 'left' || cfg?.dockSide === 'between' || cfg?.dockSide === 'right')
          ? cfg.dockSide
          : state.dockSide
      const savedWidth =
        !state.hydrated && typeof cfg?.dockWidth === 'number' && Number.isFinite(cfg.dockWidth)
          ? cfg.dockWidth
          : state.dockWidth
      return {
        isDockOpen: true,
        dockSide: savedSide,
        dockWidth: resolveBalancedBrowserDockWidth(savedWidth)
      }
    })
    persistBrowserConfig(get(), true)
  },

  closeDock: () => {
    if (keyboardResizeSettleTimer) {
      clearTimeout(keyboardResizeSettleTimer)
      keyboardResizeSettleTimer = null
    }
    set({ isDockOpen: false, isKeyboardResizing: false })
    persistBrowserConfig(get(), true)
    // Hide (and put WebView2 into low-memory mode) instead of destroying the process,
    // so reopening Lumina Browser is instant with zero cold-start freeze.
    const api = typeof window !== 'undefined' ? (window as any).api : null
    if (api?.browserHideAll) {
      Promise.resolve(api.browserHideAll()).catch(() => {})
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => {
          if (!get().isDockOpen) {
            Promise.resolve(api.browserHideAll()).catch(() => {})
          }
        })
      }
    }
  },

  toggleDock: () => {
    if (get().isDockOpen) {
      get().closeDock()
    } else {
      get().openDock()
    }
  },

  setDockSide: (side) => {
    set({ dockSide: side })
    persistBrowserConfig(get(), true)
  },

  setDockWidth: (width) => {
    const clamped = Math.round(
      Math.max(BROWSER_DOCK_MIN_WIDTH, Math.min(resolveMaxBrowserDockWidth(), width))
    )
    set({ dockWidth: clamped })
    persistBrowserConfig(get(), false)
  },

  setKeyboardResizing: (active) => {
    if (get().isKeyboardResizing !== active) {
      set({ isKeyboardResizing: active })
    }
  },

  settleKeyboardResize: () => {
    if (keyboardResizeSettleTimer) {
      clearTimeout(keyboardResizeSettleTimer)
      keyboardResizeSettleTimer = null
    }
    const { isDockOpen, dockWidth, isKeyboardResizing } = get()
    if (isKeyboardResizing) {
      set({ isKeyboardResizing: false })
    }
    if (isDockOpen && dockWidth <= BROWSER_DOCK_CLOSE_THRESHOLD) {
      get().closeDock()
      set({ dockWidth: BROWSER_DOCK_MIN_WIDTH })
      return
    }
    if (isDockOpen && dockWidth >= BROWSER_DOCK_MIN_WIDTH) {
      persistBrowserConfig(get(), true)
    }
  },

  nudgeDockWidth: (direction, stepPx = BROWSER_DOCK_RESIZE_STEP) => {
    if (!get().isDockOpen) return false
    const luminaSide =
      useSettingsStore.getState().settings?.luminaDockSide === 'left' ? 'left' : 'right'
    const slot = get().dockSide
    const growsRight = slot === 'left' || (slot === 'between' && luminaSide === 'left')
    const isExpanding = (growsRight && direction === 'right') || (!growsRight && direction === 'left')

    const maxW = resolveMaxBrowserDockWidth()
    const current = Math.round(Math.max(BROWSER_DOCK_CLOSE_THRESHOLD, Math.min(maxW, get().dockWidth)))

    const notifyBoundsAndSettle = () => {
      if (keyboardResizeSettleTimer) clearTimeout(keyboardResizeSettleTimer)
      keyboardResizeSettleTimer = setTimeout(() => {
        keyboardResizeSettleTimer = null
        get().settleKeyboardResize()
      }, 220)
    }

    if (isExpanding) {
      const next = Math.min(maxW, Math.round(current + stepPx))
      if (next !== current) {
        set({ dockWidth: next, isKeyboardResizing: true })
        notifyBoundsAndSettle()
      }
      return true
    }

    // Glide smoothly all the way down to close threshold (~120px) and close cleanly,
    // matching Lumina AI's Shift+Alt+Arrow collapse behavior.
    const nextRaw = Math.round(current - stepPx)
    if (nextRaw <= BROWSER_DOCK_CLOSE_THRESHOLD) {
      if (keyboardResizeSettleTimer) {
        clearTimeout(keyboardResizeSettleTimer)
        keyboardResizeSettleTimer = null
      }
      get().closeDock()
      set({ dockWidth: BROWSER_DOCK_MIN_WIDTH, isKeyboardResizing: false })
      const api = typeof window !== 'undefined' ? (window as any).api : null
      if (api?.browserFocusMain) {
        Promise.resolve(api.browserFocusMain()).catch(() => {})
      }
      return true
    }

    if (nextRaw !== current) {
      set({ dockWidth: nextRaw, isKeyboardResizing: true })
      notifyBoundsAndSettle()
    }
    return true
  },

  hydrateFromSettings: () => {
    const cfg = useSettingsStore.getState().settings?.browser
    if (!cfg) {
      set({ hydrated: true })
      return
    }
    const alreadyHydrated = get().hydrated
    const nextOpen =
      !alreadyHydrated && typeof cfg.dockOpen === 'boolean' ? cfg.dockOpen : get().isDockOpen
    const nextSide: BrowserDockSide =
      !alreadyHydrated &&
      (cfg.dockSide === 'left' || cfg.dockSide === 'between' || cfg.dockSide === 'right')
        ? cfg.dockSide
        : get().dockSide
    const nextWidth =
      !alreadyHydrated && typeof cfg.dockWidth === 'number' && Number.isFinite(cfg.dockWidth)
        ? Math.round(
            Math.max(BROWSER_DOCK_MIN_WIDTH, Math.min(resolveMaxBrowserDockWidth(), cfg.dockWidth))
          )
        : get().dockWidth
    set({
      isDockOpen: nextOpen,
      searchEngine: cfg.searchEngine || get().searchEngine,
      zoomMode: cfg.zoomMode === 'manual' ? 'manual' : 'auto',
      zoomFactor:
        typeof cfg.zoomFactor === 'number' && Number.isFinite(cfg.zoomFactor)
          ? Math.max(0.5, Math.min(1.5, cfg.zoomFactor))
          : 0.88,
      dockSide: nextSide,
      dockWidth: nextWidth,
      history: hasNativeHistoryDb()
        ? get().history
        : Array.isArray(cfg.history)
          ? cfg.history.slice(0, MAX_HISTORY_ITEMS)
          : [],
      savedAccounts: Array.isArray(cfg.savedAccounts)
        ? cfg.savedAccounts.slice(0, MAX_SAVED_ACCOUNTS)
        : [],
      hydrated: true
    })

    // Load history from SQLite FTS5 store (and one-time migrate any legacy JSON history entries)
    if (hasNativeHistoryDb()) {
      searchHistoryEntries('', MAX_HISTORY_ITEMS).then(async (rows) => {
        if (!rows) return
        if (rows.length === 0 && Array.isArray(cfg.history) && cfg.history.length > 0) {
          for (const legacy of [...cfg.history].reverse()) {
            if (legacy?.url) {
              await recordHistoryVisit(legacy.url, legacy.title)
            }
          }
          const migrated = await searchHistoryEntries('', MAX_HISTORY_ITEMS)
          if (migrated) set({ history: migrated })
        } else {
          set({ history: rows })
        }
      })
    }
  },

  openTab: (rawUrl: string, title?: string) => {
    const resolved = resolveBrowserInput(rawUrl, get().searchEngine)
    const state = get()

    // Reuse an existing tab with the exact same URL if already open
    if (resolved) {
      const existing = state.tabs.find((t) => t.url === resolved)
      if (existing) {
        set({
          tabs: state.tabs.map((t) =>
            t.id === existing.id ? { ...t, isSuspended: false } : t
          ),
          activeTabId: existing.id
        })
        return existing.id
      }
    }

    // If the currently active tab is a blank New Tab, load into it instead of leaving an empty orphan
    const active = state.tabs.find((t) => t.id === state.activeTabId)
    if (active && !active.url && resolved) {
      const nextTitle = title?.trim() || extractDisplayHost(resolved)
      set({
        tabs: state.tabs.map((t) =>
          t.id === active.id
            ? { ...t, url: resolved, title: nextTitle, isSuspended: false }
            : t
        ),
        activeTabId: active.id
      })
      get().recordHistory(resolved, nextTitle)
      return active.id
    }

    const id = nextBrowserTabId()
    const nextTitle = title?.trim() || (resolved ? extractDisplayHost(resolved) : 'New Tab')
    const newTab: BrowserTabItem = {
      id,
      url: resolved,
      title: nextTitle,
      createdAt: Date.now(),
      isSuspended: false
    }
    set({
      tabs: [...state.tabs, newTab],
      activeTabId: id
    })
    if (resolved) {
      get().recordHistory(resolved, nextTitle)
    }
    return id
  },

  createBlankTab: () => {
    const id = nextBrowserTabId()
    const newTab: BrowserTabItem = {
      id,
      url: '',
      title: 'New Tab',
      createdAt: Date.now(),
      isSuspended: false
    }
    set((state) => ({
      tabs: [...state.tabs, newTab],
      activeTabId: id
    }))
    return id
  },

  closeTab: (id: string) => {
    const api = typeof window !== 'undefined' ? (window as any).api : null
    if (api?.browserCloseTab) {
      Promise.resolve(api.browserCloseTab(id)).catch(() => {})
    }
    let closedLastTab = false
    set((state) => {
      const idx = state.tabs.findIndex((t) => t.id === id)
      const remaining = state.tabs.filter((t) => t.id !== id)
      if (remaining.length === 0) {
        closedLastTab = true
        const fresh: BrowserTabItem = {
          id: nextBrowserTabId(),
          url: '',
          title: 'New Tab',
          createdAt: Date.now(),
          isSuspended: false
        }
        return { tabs: [fresh], activeTabId: fresh.id }
      }
      let nextActive = state.activeTabId
      if (state.activeTabId === id) {
        nextActive = remaining[Math.min(idx, remaining.length - 1)]?.id ?? remaining[0].id
      }
      return { tabs: remaining, activeTabId: nextActive }
    })
    if (closedLastTab) {
      get().closeDock()
    }
  },

  setActiveTab: (id: string) => {
    set((state) =>
      state.tabs.some((t) => t.id === id)
        ? {
            tabs: state.tabs.map((t) => (t.id === id ? { ...t, isSuspended: false } : t)),
            activeTabId: id
          }
        : state
    )
  },

  navigateTab: (id: string, rawInput: string) => {
    const resolved = resolveBrowserInput(rawInput, get().searchEngine)
    if (!resolved) return ''
    const trimmedInput = rawInput.trim()
    const looksLikeSearch =
      trimmedInput.length > 0 &&
      !/^https?:\/\//i.test(trimmedInput) &&
      (!trimmedInput.includes('.') || trimmedInput.includes(' '))
    const nextTitle = looksLikeSearch ? trimmedInput : extractDisplayHost(resolved)
    set((state) => ({
      tabs: state.tabs.map((t) =>
        t.id === id ? { ...t, url: resolved, title: nextTitle, isSuspended: false } : t
      )
    }))
    get().recordHistory(resolved, nextTitle, looksLikeSearch ? trimmedInput : undefined, false)
    return resolved
  },

  updateTabMeta: (id, patch) => {
    set((state) => ({
      tabs: state.tabs.map((t) => (t.id === id ? { ...t, ...patch } : t))
    }))
    if (patch.url && /^https?:\/\//i.test(patch.url)) {
      get().recordHistory(patch.url, patch.title, undefined, true)
    } else if (patch.title) {
      const tab = get().tabs.find((t) => t.id === id)
      if (tab?.url) {
        const key = buildClientCanonicalKey(tab.url)
        set((state) => ({
          history: state.history.map((h) =>
            h.url === tab.url || buildClientCanonicalKey(h.url, h.searchQuery ?? undefined) === key
              ? { ...h, title: patch.title! }
              : h
          )
        }))
        if (hasNativeHistoryDb()) {
          updateHistoryEntryTitle(tab.url, patch.title)
        } else {
          persistBrowserConfig(get(), false)
        }
      }
    }
  },

  markTabSuspended: (id) => {
    set((state) => ({
      tabs: state.tabs.map((t) => (t.id === id ? { ...t, isSuspended: true } : t))
    }))
  },

  suspendInactiveTabs: async () => {
    const activeId = get().activeTabId
    const api = typeof window !== 'undefined' ? (window as any).api : null
    if (api?.browserSuspendInactive) {
      try {
        return await api.browserSuspendInactive(activeId)
      } catch {
        return 0
      }
    }
    return 0
  },

  setSearchEngine: (engine) => {
    set({ searchEngine: engine })
    persistBrowserConfig(get(), true)
  },

  setZoomFactor: (zoom) => {
    const clamped = Math.round(Math.max(0.5, Math.min(1.5, zoom)) * 100) / 100
    set({ zoomMode: 'manual', zoomFactor: clamped })
    // Debounce disk persistence so rapid zoom clicks never stall the UI
    persistBrowserConfig(get(), false)
  },

  resetAutoZoom: () => {
    set({ zoomMode: 'auto', zoomFactor: 0.88 })
    persistBrowserConfig(get(), false)
  },

  recordHistory: (url, title, searchQuery, fromInPageNav = false) => {
    const trimmed = url.trim()
    if (!/^https?:\/\//i.test(trimmed)) return
    if (isImmediateRedirectBounce(trimmed, searchQuery, fromInPageNav)) return

    const now = Date.now()
    const cleanTitle = (title || '').trim() || searchQuery?.trim() || extractDisplayHost(trimmed)
    const canonicalKey = buildClientCanonicalKey(trimmed, searchQuery)

    // Optimistic deduplicated upsert in memory
    set((state) => {
      const existing = state.history.find(
        (h) =>
          h.url === trimmed ||
          buildClientCanonicalKey(h.url, h.searchQuery ?? undefined) === canonicalKey
      )
      const filtered = state.history.filter(
        (h) =>
          h.url !== trimmed &&
          buildClientCanonicalKey(h.url, h.searchQuery ?? undefined) !== canonicalKey
      )
      const entry: BrowserHistoryItem = {
        id: existing?.id,
        url: trimmed,
        title: cleanTitle || existing?.title || extractDisplayHost(trimmed),
        domain: existing?.domain || extractDisplayHost(trimmed),
        searchQuery: searchQuery ?? existing?.searchQuery ?? null,
        visitedAt: now,
        visits: (existing?.visits || 0) + 1
      }
      const nextHistory = [entry, ...filtered].slice(0, MAX_HISTORY_ITEMS)
      return { history: nextHistory }
    })

    if (hasNativeHistoryDb()) {
      recordHistoryVisit(trimmed, cleanTitle, searchQuery).then((saved) => {
        if (!saved) return
        const savedKey = buildClientCanonicalKey(saved.url, saved.searchQuery ?? undefined)
        set((state) => {
          const rest = state.history.filter(
            (h) =>
              h.id !== saved.id &&
              h.url !== saved.url &&
              buildClientCanonicalKey(h.url, h.searchQuery ?? undefined) !== savedKey
          )
          return { history: [saved, ...rest].slice(0, MAX_HISTORY_ITEMS) }
        })
      })
    } else {
      persistBrowserConfig(get(), false)
    }
  },

  searchHistory: async (query, limit = 150) => {
    if (hasNativeHistoryDb()) {
      const rows = await searchHistoryEntries(query, limit)
      if (rows) return rows
    }
    const q = query.trim().toLowerCase()
    const all = get().history
    if (!q) return all.slice(0, limit)
    return all
      .filter(
        (h) =>
          h.title.toLowerCase().includes(q) ||
          h.url.toLowerCase().includes(q) ||
          (h.searchQuery && h.searchQuery.toLowerCase().includes(q))
      )
      .slice(0, limit)
  },

  removeHistoryItem: (url, id) => {
    const key = buildClientCanonicalKey(url)
    set((state) => ({
      history: state.history.filter(
        (h) =>
          (id !== undefined ? h.id !== id : true) &&
          h.url !== url &&
          buildClientCanonicalKey(h.url, h.searchQuery ?? undefined) !== key
      )
    }))
    if (hasNativeHistoryDb()) {
      deleteHistoryEntry(id ?? null, url)
    } else {
      persistBrowserConfig(get(), true)
    }
  },

  clearHistory: () => {
    set({ history: [] })
    if (hasNativeHistoryDb()) {
      clearAllHistoryEntries()
    } else {
      persistBrowserConfig(get(), true)
    }
  },

  saveAccount: (input) => {
    const domain = normalizeDomain(input.domain || input.loginUrl || '')
    const now = Date.now()
    const id = input.id || `acc-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    const account: BrowserSavedAccount = {
      id,
      domain,
      label: input.label.trim() || domain,
      username: input.username.trim(),
      password: input.password ?? '',
      loginUrl: input.loginUrl?.trim() || (domain ? `https://${domain}` : ''),
      updatedAt: now
    }
    set((state) => {
      const exists = state.savedAccounts.some((a) => a.id === id)
      const next = exists
        ? state.savedAccounts.map((a) => (a.id === id ? account : a))
        : [account, ...state.savedAccounts]
      return { savedAccounts: next.slice(0, MAX_SAVED_ACCOUNTS) }
    })
    persistBrowserConfig(get(), true)
    return account
  },

  deleteAccount: (id) => {
    set((state) => ({
      savedAccounts: state.savedAccounts.filter((a) => a.id !== id)
    }))
    persistBrowserConfig(get(), true)
  }
}))
