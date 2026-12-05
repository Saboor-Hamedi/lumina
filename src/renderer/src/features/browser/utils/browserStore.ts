import { create } from 'zustand'
import { useSettingsStore } from '../../../core/store/SettingStore'
import {
  extractDisplayHost,
  normalizeDomain,
  resolveBrowserInput,
  type BrowserHistoryItem,
  type BrowserSavedAccount,
  type BrowserSearchEngine
} from './browserUrl'

/** Hard cap so browsing history never bloats `app-config.json` or slows down search. */
export const MAX_HISTORY_ITEMS = 250
/** Hard cap on saved site accounts in `app-config.json`. */
export const MAX_SAVED_ACCOUNTS = 100

export interface BrowserTabItem {
  id: string
  url: string
  title: string
  createdAt: number
  isSuspended?: boolean
}

interface BrowserStoreState {
  tabs: BrowserTabItem[]
  activeTabId: string | null
  searchEngine: BrowserSearchEngine
  history: BrowserHistoryItem[]
  savedAccounts: BrowserSavedAccount[]
  hydrated: boolean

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
  recordHistory: (url: string, title?: string) => void
  removeHistoryItem: (url: string) => void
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
  state: Pick<BrowserStoreState, 'searchEngine' | 'history' | 'savedAccounts'>,
  immediate = false
): void {
  const write = () => {
    const settingsStore = useSettingsStore.getState()
    if (typeof settingsStore.updateSetting === 'function') {
      settingsStore
        .updateSetting('browser', {
          searchEngine: state.searchEngine,
          history: state.history.slice(0, MAX_HISTORY_ITEMS),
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
  tabs: [initialTab],
  activeTabId: initialTab.id,
  searchEngine: 'google',
  history: [],
  savedAccounts: [],
  hydrated: false,

  hydrateFromSettings: () => {
    const cfg = useSettingsStore.getState().settings?.browser
    if (!cfg) {
      set({ hydrated: true })
      return
    }
    set({
      searchEngine: cfg.searchEngine || get().searchEngine,
      history: Array.isArray(cfg.history) ? cfg.history.slice(0, MAX_HISTORY_ITEMS) : [],
      savedAccounts: Array.isArray(cfg.savedAccounts)
        ? cfg.savedAccounts.slice(0, MAX_SAVED_ACCOUNTS)
        : [],
      hydrated: true
    })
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
    set((state) => {
      const idx = state.tabs.findIndex((t) => t.id === id)
      const remaining = state.tabs.filter((t) => t.id !== id)
      if (remaining.length === 0) {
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
    const nextTitle = extractDisplayHost(resolved)
    set((state) => ({
      tabs: state.tabs.map((t) =>
        t.id === id ? { ...t, url: resolved, title: nextTitle, isSuspended: false } : t
      )
    }))
    get().recordHistory(resolved, nextTitle)
    return resolved
  },

  updateTabMeta: (id, patch) => {
    set((state) => ({
      tabs: state.tabs.map((t) => (t.id === id ? { ...t, ...patch } : t))
    }))
    if (patch.url && /^https?:\/\//i.test(patch.url)) {
      get().recordHistory(patch.url, patch.title)
    } else if (patch.title) {
      const tab = get().tabs.find((t) => t.id === id)
      if (tab?.url) {
        set((state) => ({
          history: state.history.map((h) =>
            h.url === tab.url ? { ...h, title: patch.title! } : h
          )
        }))
        persistBrowserConfig(get(), false)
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

  recordHistory: (url, title) => {
    const trimmed = url.trim()
    if (!/^https?:\/\//i.test(trimmed)) return
    const now = Date.now()
    const cleanTitle = (title || '').trim() || extractDisplayHost(trimmed)

    set((state) => {
      const existing = state.history.find((h) => h.url === trimmed)
      const filtered = state.history.filter((h) => h.url !== trimmed)
      const entry: BrowserHistoryItem = {
        url: trimmed,
        title: cleanTitle || existing?.title || extractDisplayHost(trimmed),
        visitedAt: now,
        visits: (existing?.visits || 0) + 1
      }
      const nextHistory = [entry, ...filtered].slice(0, MAX_HISTORY_ITEMS)
      return { history: nextHistory }
    })
    persistBrowserConfig(get(), false)
  },

  removeHistoryItem: (url) => {
    set((state) => ({
      history: state.history.filter((h) => h.url !== url)
    }))
    persistBrowserConfig(get(), true)
  },

  clearHistory: () => {
    set({ history: [] })
    persistBrowserConfig(get(), true)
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
