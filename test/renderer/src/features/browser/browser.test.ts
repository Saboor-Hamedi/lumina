import { describe, it, expect, beforeEach } from 'vitest'
import {
  resolveBrowserInput,
  extractDisplayHost,
  getFaviconUrl,
  normalizeDomain,
  buildOmniboxSuggestions,
  computeResponsiveBrowserZoom,
  buildGoogleAccountSignInUrl,
  parseCssColorToRgb
} from '../../../../../src/renderer/src/features/browser/utils/browserUrl'
import {
  useBrowserStore,
  MAX_HISTORY_ITEMS
} from '../../../../../src/renderer/src/features/browser/utils/browserStore'
import { openUrlInBrowserTab } from '../../../../../src/renderer/src/features/browser'
import {
  useWorkspaceStore,
  BROWSER_TAB_ID,
  isVirtualTabId
} from '../../../../../src/renderer/src/core/store/workspaceStore'

describe('Lumina Browser URL, search bangs & autocomplete utilities', () => {
  it('passes through valid http/https URLs', () => {
    expect(resolveBrowserInput('https://github.com/tauri-apps/tauri')).toBe(
      'https://github.com/tauri-apps/tauri'
    )
    expect(resolveBrowserInput('http://localhost:5173/test')).toBe('http://localhost:5173/test')
  })

  it('adds https:// to domain-like inputs and http:// to localhost', () => {
    expect(resolveBrowserInput('github.com/lumina')).toBe('https://github.com/lumina')
    expect(resolveBrowserInput('localhost:3000/api')).toBe('http://localhost:3000/api')
  })

  it('routes plain search queries to the selected search engine', () => {
    expect(resolveBrowserInput('tauri webview windows', 'google')).toBe(
      'https://www.google.com/search?q=tauri%20webview%20windows'
    )
    expect(resolveBrowserInput('rust borrow checker', 'duckduckgo')).toBe(
      'https://duckduckgo.com/?q=rust%20borrow%20checker'
    )
    expect(resolveBrowserInput('quantum notes', 'perplexity')).toBe(
      'https://www.perplexity.ai/search?q=quantum%20notes'
    )
  })

  it('supports smart bang shortcuts (@yt, @gh, @wiki, @ddg)', () => {
    expect(resolveBrowserInput('@yt lofi beats')).toBe(
      'https://www.youtube.com/results?search_query=lofi%20beats'
    )
    expect(resolveBrowserInput('@gh tauri add_child')).toBe(
      'https://github.com/search?q=tauri%20add_child'
    )
    expect(resolveBrowserInput('@wiki Alan Turing')).toBe(
      'https://en.wikipedia.org/w/index.php?search=Alan%20Turing'
    )
    expect(resolveBrowserInput('@ddg privacy')).toBe('https://duckduckgo.com/?q=privacy')
  })

  it('extracts clean display hostnames, normalized domains, and favicon URLs', () => {
    expect(extractDisplayHost('https://www.youtube.com/watch?v=abc')).toBe('youtube.com')
    expect(extractDisplayHost('')).toBe('New Tab')
    expect(normalizeDomain('https://www.GitHub.com/login')).toBe('github.com')
    expect(getFaviconUrl('https://github.com')).toContain('domain=github.com')
    expect(getFaviconUrl('http://localhost:3000')).toBeNull()
  })

  it('builds deduplicated omnibox suggestions across accounts, bookmarks, and history', () => {
    const suggestions = buildOmniboxSuggestions(
      'git',
      [{ url: 'https://github.com/tauri-apps/tauri', title: 'Tauri Repo', visitedAt: 100, visits: 3 }],
      [
        {
          id: 'a1',
          domain: 'github.com',
          label: 'Work GitHub',
          username: 'dev@lumina.app',
          updatedAt: 100
        }
      ]
    )
    expect(suggestions.length).toBeGreaterThanOrEqual(2)
    expect(suggestions[0].kind).toBe('account')
    expect(suggestions.some((s) => s.kind === 'history')).toBe(true)
  })
})

describe('Lumina Browser store, bounded history, memory suspension & saved logins', () => {
  beforeEach(() => {
    useBrowserStore.setState({
      tabs: [{ id: 'btab-home', url: '', title: 'New Tab', createdAt: 1 }],
      activeTabId: 'btab-home',
      searchEngine: 'google',
      history: [],
      savedAccounts: [],
      hydrated: true
    })
    useWorkspaceStore.setState({
      openTabs: [],
      activeTabId: null
    })
  })

  it('recognizes BROWSER_TAB_ID as a virtual workspace tab', () => {
    expect(isVirtualTabId(BROWSER_TAB_ID)).toBe(true)
  })

  it('loads the first URL into the initial blank tab and opens subsequent URLs in new tabs', () => {
    const firstId = useBrowserStore.getState().openTab('https://github.com', 'GitHub')
    expect(firstId).toBe('btab-home')
    expect(useBrowserStore.getState().tabs).toHaveLength(1)
    expect(useBrowserStore.getState().tabs[0].url).toBe('https://github.com/')

    const secondId = useBrowserStore.getState().openTab('https://www.youtube.com', 'YouTube')
    expect(secondId).not.toBe(firstId)
    expect(useBrowserStore.getState().tabs).toHaveLength(2)
    expect(useBrowserStore.getState().activeTabId).toBe(secondId)

    // Reuses existing tab when opening the same URL again
    const reusedId = useBrowserStore.getState().openTab('https://github.com')
    expect(reusedId).toBe(firstId)
    expect(useBrowserStore.getState().tabs).toHaveLength(2)
    expect(useBrowserStore.getState().activeTabId).toBe(firstId)
  })

  it('creates a fresh blank tab when closing the last remaining tab', () => {
    useBrowserStore.getState().closeTab('btab-home')
    const state = useBrowserStore.getState()
    expect(state.tabs).toHaveLength(1)
    expect(state.tabs[0].url).toBe('')
    expect(state.tabs[0].title).toBe('New Tab')
  })

  it('caps browsing history at MAX_HISTORY_ITEMS and deduplicates repeat visits', () => {
    const store = useBrowserStore.getState()
    for (let i = 0; i < MAX_HISTORY_ITEMS + 40; i++) {
      store.recordHistory(`https://example.com/page-${i}`, `Page ${i}`)
    }
    expect(useBrowserStore.getState().history).toHaveLength(MAX_HISTORY_ITEMS)

    // Re-visiting an existing URL moves it to the top and increments visits without growing length
    store.recordHistory(`https://example.com/page-${MAX_HISTORY_ITEMS + 39}`, 'Updated Title')
    const h = useBrowserStore.getState().history
    expect(h).toHaveLength(MAX_HISTORY_ITEMS)
    expect(h[0].visits).toBe(2)
    expect(h[0].title).toBe('Updated Title')
  })

  it('tracks tab suspension and wakes tabs on activation', () => {
    const id = useBrowserStore.getState().openTab('https://example.com', 'Example')
    useBrowserStore.getState().markTabSuspended(id)
    expect(useBrowserStore.getState().tabs[0].isSuspended).toBe(true)

    useBrowserStore.getState().setActiveTab(id)
    expect(useBrowserStore.getState().tabs[0].isSuspended).toBe(false)
  })

  it('saves and deletes site login accounts cleanly', () => {
    const saved = useBrowserStore.getState().saveAccount({
      domain: 'https://www.github.com/login',
      label: 'GitHub',
      username: 'saboor@example.com',
      password: 'secret'
    })
    expect(saved.domain).toBe('github.com')
    expect(useBrowserStore.getState().savedAccounts).toHaveLength(1)

    useBrowserStore.getState().deleteAccount(saved.id)
    expect(useBrowserStore.getState().savedAccounts).toHaveLength(0)
  })

  it('openUrlInBrowserTab opens the side-docked browser on the backdrop without adding an editor tab', () => {
    useBrowserStore.setState({ isDockOpen: false })
    openUrlInBrowserTab('https://developer.mozilla.org', 'MDN')
    const ws = useWorkspaceStore.getState()
    const br = useBrowserStore.getState()
    expect(ws.openTabs).not.toContain(BROWSER_TAB_ID)
    expect(br.isDockOpen).toBe(true)
    expect(br.tabs[0].url).toBe('https://developer.mozilla.org/')
    expect(br.tabs[0].title).toBe('MDN')
  })

  it('computes responsive zoom for narrow/wide panes and respects manual zoom overrides', () => {
    expect(computeResponsiveBrowserZoom(1300, 'auto')).toBe(0.9)
    expect(computeResponsiveBrowserZoom(1000, 'auto')).toBe(0.85)
    expect(computeResponsiveBrowserZoom(800, 'auto')).toBe(0.8)
    expect(computeResponsiveBrowserZoom(650, 'auto')).toBe(0.74)
    expect(computeResponsiveBrowserZoom(500, 'auto')).toBe(0.68)
    expect(computeResponsiveBrowserZoom(500, 'manual', 1.1)).toBe(1.1)
    expect(computeResponsiveBrowserZoom(500, 'manual', 3.0)).toBe(1.5)
  })

  it('builds Google AccountChooser URLs and parses hex/rgb theme colors', () => {
    const signIn = buildGoogleAccountSignInUrl('saboor@gmail.com', 'https://www.youtube.com/')
    expect(signIn).toContain('accounts.google.com/AccountChooser')
    expect(signIn).toContain('Email=saboor%40gmail.com')
    expect(signIn).toContain('continue=https%3A%2F%2Fwww.youtube.com%2F')

    expect(parseCssColorToRgb('#121218')).toEqual({ r: 18, g: 18, b: 24 })
    expect(parseCssColorToRgb('#fff')).toEqual({ r: 255, g: 255, b: 255 })
    expect(parseCssColorToRgb('rgb(30, 32, 48)')).toEqual({ r: 30, g: 32, b: 48 })
  })
})
