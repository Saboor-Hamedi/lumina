/**
 * Lumina Browser URL, Smart Search Bangs & Autocomplete Utilities (`utils/browserUrl.ts`)
 */

export type BrowserSearchEngine = 'google' | 'duckduckgo' | 'bing' | 'perplexity'

export interface BrowserHistoryItem {
  id?: number
  url: string
  title: string
  domain?: string
  searchQuery?: string | null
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

const LOCAL_DEMO_SITE_RE =
  /^http:\/\/(?:127\.0\.0\.1|localhost):(\d+)\/([a-z0-9][a-z0-9-]{0,63})(?:\/(.*))?$/i

const LUMINA_SITE_DISPLAY_RE = /^lumina:\/\/site\/([a-z0-9][a-z0-9-]{0,63})(?:\/(.*))?$/i

/**
 * Parses a local Lumina demo-site preview URL (`http://127.0.0.1:<port>/<slug>/index.html`)
 * into its site slug and optional sub-path. Returns null for non-site URLs (e.g. OAuth callbacks).
 */
export function parseLocalSitePreviewUrl(url: string): { slug: string; path: string } | null {
  if (!url) return null
  const trimmed = url.trim()
  const match = trimmed.match(LOCAL_DEMO_SITE_RE)
  if (!match) return null
  const slug = match[2]
  if (!slug || slug.toLowerCase() === 'callback' || slug.toLowerCase() === 'oauth2callback') {
    return null
  }
  const rawPath = (match[3] || '').split('?')[0].split('#')[0]
  const cleanPath = rawPath === 'index.html' ? '' : rawPath
  return { slug, path: cleanPath }
}

/**
 * Parses a display-only `lumina://site/<slug>` omnibox input into its slug and optional path.
 */
export function parseLuminaSiteDisplayUrl(input: string): { slug: string; path: string } | null {
  if (!input) return null
  const match = input.trim().match(LUMINA_SITE_DISPLAY_RE)
  if (!match) return null
  return { slug: match[1], path: (match[2] || '').replace(/^\/+/, '') }
}

/**
 * Formats a browser URL for display in the omnibox: replaces raw local loopback demo-site
 * preview URLs (`http://127.0.0.1:55796/my-site/index.html`) with `lumina://site/my-site`.
 */
export function formatBrowserDisplayUrl(url: string): string {
  if (!url) return ''
  const localSite = parseLocalSitePreviewUrl(url)
  if (localSite) {
    return localSite.path
      ? `lumina://site/${localSite.slug}/${localSite.path}`
      : `lumina://site/${localSite.slug}`
  }
  return url
}

export function extractDisplayHost(url: string): string {
  if (!url) return 'New Tab'
  const localSite = parseLocalSitePreviewUrl(url)
  if (localSite) {
    return `lumina://site/${localSite.slug}`
  }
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
    if (!host || host === 'localhost' || host === '127.0.0.1') return null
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

export type BrowserZoomMode = 'auto' | 'manual'

export interface BrowserThemeSyncPayload {
  isDark: boolean
  bgR: number
  bgG: number
  bgB: number
}

/**
 * Computes a comfortable, responsive WebView zoom factor based on the live pane width.
 * Keeps Google, YouTube, and web apps crisp and un-cramped even when sidebars or the AI Agent dock are open.
 */
export function computeResponsiveBrowserZoom(
  viewportWidth: number,
  zoomMode: BrowserZoomMode = 'auto',
  manualZoom = 0.88
): number {
  const clamp = (z: number) => Math.round(Math.max(0.5, Math.min(1.5, z)) * 100) / 100
  if (zoomMode === 'manual') return clamp(manualZoom)
  if (!Number.isFinite(viewportWidth) || viewportWidth <= 0) return 0.88
  if (viewportWidth >= 1220) return 0.9
  if (viewportWidth >= 980) return 0.85
  if (viewportWidth >= 780) return 0.8
  if (viewportWidth >= 600) return 0.74
  return 0.68
}

/**
 * Builds a Google AccountChooser URL pre-filled with Lumina's connected Google Auth email
 * so the user can link their persistent Lumina Browser session in one click.
 */
export function buildGoogleAccountSignInUrl(email: string, continueUrl?: string): string {
  const cleanEmail = email.trim()
  const target =
    continueUrl && /^https?:\/\//i.test(continueUrl) ? continueUrl : 'https://www.google.com/'
  const params = new URLSearchParams()
  if (cleanEmail) params.set('Email', cleanEmail)
  params.set('continue', target)
  return `https://accounts.google.com/AccountChooser?${params.toString()}`
}

/**
 * Parses a hex (`#121218`, `#fff`) or `rgb(...)` / `rgba(...)` CSS color string into RGB bytes.
 */
export function parseCssColorToRgb(raw: string): { r: number; g: number; b: number } | null {
  const s = (raw || '').trim()
  if (!s) return null
  const hex = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)
  if (hex) {
    const h = hex[1]
    if (h.length === 3) {
      return {
        r: parseInt(h[0] + h[0], 16),
        g: parseInt(h[1] + h[1], 16),
        b: parseInt(h[2] + h[2], 16)
      }
    }
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16)
    }
  }
  const rgb = s.match(/^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)/i)
  if (rgb) {
    return {
      r: Math.max(0, Math.min(255, Math.round(Number(rgb[1])))),
      g: Math.max(0, Math.min(255, Math.round(Number(rgb[2])))),
      b: Math.max(0, Math.min(255, Math.round(Number(rgb[3]))))
    }
  }
  return null
}

/**
 * Reads Lumina's live theme surface color & dark/light polarity from the DOM so embedded WebViews
 * match Lumina's active theme (`prefers-color-scheme` + background color).
 */
export function readLuminaThemeConfig(): BrowserThemeSyncPayload {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return { isDark: true, bgR: 18, bgG: 18, bgB: 24 }
  }
  const root = document.documentElement
  const cs = window.getComputedStyle(root)
  const rawBg =
    cs.getPropertyValue('--bg-editor').trim() ||
    cs.getPropertyValue('--bg-surface').trim() ||
    cs.getPropertyValue('--bg-app').trim() ||
    cs.backgroundColor
  const parsed = parseCssColorToRgb(rawBg)
  const dataTheme = (root.getAttribute('data-theme') || '').toLowerCase()
  const isLightAttr = dataTheme.includes('light') || dataTheme === 'daylight' || dataTheme === 'paper'
  if (parsed) {
    const lum = (0.299 * parsed.r + 0.587 * parsed.g + 0.114 * parsed.b) / 255
    return {
      isDark: lum < 0.52,
      bgR: parsed.r,
      bgG: parsed.g,
      bgB: parsed.b
    }
  }
  return isLightAttr
    ? { isDark: false, bgR: 255, bgG: 255, bgB: 255 }
    : { isDark: true, bgR: 18, bgG: 18, bgB: 24 }
}
