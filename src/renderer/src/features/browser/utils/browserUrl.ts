/**
 * Lumina Browser URL, Smart Search Bangs & Autocomplete Utilities (`utils/browserUrl.ts`)
 */

export type BrowserSearchEngine = 'google' | 'duckduckgo' | 'bing' | 'perplexity'

export interface BrowserHistoryItem {
  url: string
  title: string
  visitedAt: number
  visits: number
}

export interface BrowserSavedAccount {
  id: string
  domain: string
  label: string
  username: string
  password?: string
  loginUrl?: string
  updatedAt: number
}

export interface OmniboxSuggestion {
  kind: 'bookmark' | 'history' | 'account' | 'search'
  title: string
  subtitle: string
  url: string
}

export const BROWSER_SEARCH_ENGINES: Array<{
  id: BrowserSearchEngine
  label: string
  template: string
}> = [
  { id: 'google', label: 'Google', template: 'https://www.google.com/search?q={q}' },
  { id: 'duckduckgo', label: 'DuckDuckGo', template: 'https://duckduckgo.com/?q={q}' },
  { id: 'bing', label: 'Bing', template: 'https://www.bing.com/search?q={q}' },
  { id: 'perplexity', label: 'Perplexity', template: 'https://www.perplexity.ai/search?q={q}' }
]

/** Quick prefix shortcuts (`@yt lofi`, `@gh tauri`, `@wiki quantum`, `@ddg privacy`) */
export const SEARCH_BANGS: Array<{
  prefix: string
  label: string
  template: string
}> = [
  { prefix: '@g', label: 'Google', template: 'https://www.google.com/search?q={q}' },
  { prefix: '@ddg', label: 'DuckDuckGo', template: 'https://duckduckgo.com/?q={q}' },
  { prefix: '@bing', label: 'Bing', template: 'https://www.bing.com/search?q={q}' },
  { prefix: '@p', label: 'Perplexity', template: 'https://www.perplexity.ai/search?q={q}' },
  { prefix: '@yt', label: 'YouTube', template: 'https://www.youtube.com/results?search_query={q}' },
  { prefix: '@gh', label: 'GitHub', template: 'https://github.com/search?q={q}' },
  { prefix: '@wiki', label: 'Wikipedia', template: 'https://en.wikipedia.org/w/index.php?search={q}' }
]

export const QUICK_BOOKMARKS: Array<{ label: string; url: string; domain: string }> = [
  { label: 'Google', url: 'https://www.google.com', domain: 'google.com' },
  { label: 'YouTube', url: 'https://www.youtube.com', domain: 'youtube.com' },
  { label: 'GitHub', url: 'https://github.com', domain: 'github.com' },
  { label: 'Wikipedia', url: 'https://en.wikipedia.org', domain: 'wikipedia.org' },
  { label: 'MDN Docs', url: 'https://developer.mozilla.org', domain: 'developer.mozilla.org' },
  { label: 'Reddit', url: 'https://www.reddit.com', domain: 'reddit.com' }
]

const DOMAIN_LIKE_RE = /^(?:localhost(?::\d+)?|(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?)(?:\/[^\s]*)?$/i

/**
 * Resolves omnibox input into a safe `http://` or `https://` URL.
 * - Supports quick search bangs (`@yt`, `@gh`, `@wiki`, `@g`, `@ddg`, `@bing`, `@p`).
 * - Full `http(s)://` URLs pass through.
 * - Domain-like inputs (`github.com/foo`, `localhost:3000`) get `https://` (or `http://` for localhost).
 * - Plain search queries use the configured search engine.
 */
export function resolveBrowserInput(
  rawInput: string,
  engine: BrowserSearchEngine = 'google'
): string {
  const trimmed = rawInput.trim()
  if (!trimmed) return ''

  // Check smart bang shortcuts (e.g. "@yt rust tutorial")
  const spaceIdx = trimmed.indexOf(' ')
  if (trimmed.startsWith('@') && spaceIdx > 1) {
    const prefix = trimmed.slice(0, spaceIdx).toLowerCase()
    const query = trimmed.slice(spaceIdx + 1).trim()
    const bang = SEARCH_BANGS.find((b) => b.prefix === prefix)
    if (bang && query) {
      return bang.template.replace('{q}', encodeURIComponent(query))
    }
  }

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const u = new URL(trimmed)
      if (u.protocol === 'http:' || u.protocol === 'https:') return u.toString()
    } catch {
      // fall through to search
    }
  }

  if (!/\s/.test(trimmed) && DOMAIN_LIKE_RE.test(trimmed)) {
    const scheme = /^localhost(?::\d+)?/i.test(trimmed) ? 'http://' : 'https://'
    try {
      return new URL(`${scheme}${trimmed}`).toString()
    } catch {
      // fall through to search
    }
  }

  const preset = BROWSER_SEARCH_ENGINES.find((e) => e.id === engine) || BROWSER_SEARCH_ENGINES[0]
  return preset.template.replace('{q}', encodeURIComponent(trimmed))
}

export function extractDisplayHost(url: string): string {
  if (!url) return 'New Tab'
  try {
    return new URL(url).hostname.replace(/^www\./i, '') || url
  } catch {
    return url
  }
}

export function normalizeDomain(input: string): string {
  const trimmed = input.trim().toLowerCase()
  if (!trimmed) return ''
  try {
    const parsed = /^https?:\/\//i.test(trimmed) ? new URL(trimmed) : new URL(`https://${trimmed}`)
    return parsed.hostname.replace(/^www\./i, '')
  } catch {
    return trimmed.replace(/^www\./i, '').split('/')[0]
  }
}

export function getFaviconUrl(url: string): string | null {
  if (!url) return null
  try {
    const host = new URL(url).hostname
    if (!host || host === 'localhost') return null
    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=32`
  } catch {
    return null
  }
}

/**
 * Produces fast, ranked omnibox suggestions from saved accounts, bookmarks, and bounded history.
 */
export function buildOmniboxSuggestions(
  query: string,
  history: BrowserHistoryItem[],
  accounts: BrowserSavedAccount[],
  limit = 6
): OmniboxSuggestion[] {
  const q = query.trim().toLowerCase()
  if (!q) return []

  const seen = new Set<string>()
  const out: OmniboxSuggestion[] = []

  const pushUnique = (item: OmniboxSuggestion) => {
    const key = item.url.toLowerCase().replace(/\/+$/, '')
    if (seen.has(key) || out.length >= limit) return
    seen.add(key)
    out.push(item)
  }

  // 1. Saved accounts (quick jump to login portals)
  for (const acc of accounts) {
    if (
      acc.domain.toLowerCase().includes(q) ||
      acc.label.toLowerCase().includes(q) ||
      acc.username.toLowerCase().includes(q)
    ) {
      pushUnique({
        kind: 'account',
        title: acc.label || acc.domain,
        subtitle: `${acc.username} · ${acc.domain}`,
        url: acc.loginUrl || `https://${acc.domain}`
      })
    }
  }

  // 2. Quick bookmarks
  for (const bm of QUICK_BOOKMARKS) {
    if (bm.label.toLowerCase().includes(q) || bm.domain.toLowerCase().includes(q)) {
      pushUnique({
        kind: 'bookmark',
        title: bm.label,
        subtitle: bm.domain,
        url: bm.url
      })
    }
  }

  // 3. Bounded browsing history (ranked by visits + recency)
  const matchingHistory = history
    .filter((h) => h.url.toLowerCase().includes(q) || h.title.toLowerCase().includes(q))
    .sort((a, b) => b.visits - a.visits || b.visitedAt - a.visitedAt)

  for (const h of matchingHistory) {
    pushUnique({
      kind: 'history',
      title: h.title || extractDisplayHost(h.url),
      subtitle: h.url,
      url: h.url
    })
  }

  return out
}
