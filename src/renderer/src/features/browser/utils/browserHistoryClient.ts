/**
 * Lumina Browser SQLite + FTS5 History Client (`utils/browserHistoryClient.ts`)
 *
 * Keeps all SQLite FTS5 IPC calls, canonical deduplication keys, and
 * redirect-bounce suppression cleanly isolated inside `features/browser/utils/`.
 */

import type { BrowserHistoryItem } from './browserUrl'

interface NativeHistoryApi {
  browserHistoryRecord?: (
    url: string,
    title?: string,
    searchQuery?: string
  ) => Promise<BrowserHistoryItem>
  browserHistoryUpdateTitle?: (url: string, title: string) => Promise<boolean>
  browserHistorySearch?: (query?: string, limit?: number) => Promise<BrowserHistoryItem[]>
  browserHistoryDelete?: (id?: number | null, url?: string | null) => Promise<boolean>
  browserHistoryClear?: () => Promise<void>
}

function getNativeHistoryApi(): NativeHistoryApi | null {
  if (typeof window === 'undefined') return null
  const api = (window as any).api as NativeHistoryApi | undefined
  if (!api || typeof api.browserHistoryRecord !== 'function') return null
  return api
}

export function hasNativeHistoryDb(): boolean {
  return getNativeHistoryApi() !== null
}

/**
 * Mirrors Rust `build_canonical_key` so optimistic UI updates and redirect-bounce
 * deduplication match the SQLite `UNIQUE(canonical_key)` constraint identically.
 */
export function buildClientCanonicalKey(url: string, explicitQuery?: string): string {
  const trimmed = url.trim()
  try {
    const parsed = new URL(trimmed)
    const domain = parsed.hostname.toLowerCase().replace(/^www\./, '')
    const cleanExplicit = explicitQuery?.trim().replace(/\s+/g, ' ')
    if (cleanExplicit) {
      return `search:${domain}:${cleanExplicit.toLowerCase()}`
    }

    const searchParam =
      domain.includes('youtube.com')
        ? parsed.searchParams.get('search_query') || parsed.searchParams.get('q')
        : domain.includes('google.') ||
            domain.includes('duckduckgo.com') ||
            domain.includes('bing.com') ||
            domain.includes('perplexity.ai') ||
            domain.includes('github.com')
          ? parsed.searchParams.get('q')
          : domain.includes('wikipedia.org')
            ? parsed.searchParams.get('search')
            : null

    const cleanSearch = searchParam?.trim().replace(/\s+/g, ' ')
    if (cleanSearch) {
      return `search:${domain}:${cleanSearch.toLowerCase()}`
    }

    const keptParams: string[] = []
    parsed.searchParams.forEach((v, k) => {
      const kl = k.toLowerCase()
      if (
        !kl.startsWith('utm_') &&
        !['fbclid', 'gclid', 'si', 'ved', 'ei', 'gs_lcrp', 'oq', 'sourceid'].includes(kl)
      ) {
        keptParams.push(`${k}=${v}`)
      }
    })
    keptParams.sort()
    const base = `${parsed.protocol}//${parsed.host}${parsed.pathname}`.replace(/\/+$/, '').toLowerCase()
    return keptParams.length > 0 ? `url:${base}?${keptParams.join('&')}` : `url:${base}`
  } catch {
    return `url:${trimmed.toLowerCase()}`
  }
}

// Prevents immediate search-engine redirects (e.g. Google adding &sca_esv=... 150ms after submit)
// from double-counting a single search as 2 visits.
let lastRecordedKey = ''
let lastRecordedAt = 0
const REDIRECT_BOUNCE_MS = 2500

export function isImmediateRedirectBounce(
  url: string,
  explicitQuery?: string,
  fromInPageNav = false
): boolean {
  const key = buildClientCanonicalKey(url, explicitQuery)
  const now = Date.now()
  if (fromInPageNav && key === lastRecordedKey && now - lastRecordedAt < REDIRECT_BOUNCE_MS) {
    return true
  }
  lastRecordedKey = key
  lastRecordedAt = now
  return false
}

export async function recordHistoryVisit(
  url: string,
  title?: string,
  searchQuery?: string
): Promise<BrowserHistoryItem | null> {
  const api = getNativeHistoryApi()
  if (!api?.browserHistoryRecord) return null
  try {
    return await api.browserHistoryRecord(url, title, searchQuery)
  } catch (err) {
    console.warn('[LuminaBrowser] SQLite history record failed:', err)
    return null
  }
}

export async function updateHistoryEntryTitle(url: string, title: string): Promise<boolean> {
  const api = getNativeHistoryApi()
  if (!api?.browserHistoryUpdateTitle) return false
  try {
    return await api.browserHistoryUpdateTitle(url, title)
  } catch {
    return false
  }
}

export async function searchHistoryEntries(
  query = '',
  limit = 150
): Promise<BrowserHistoryItem[] | null> {
  const api = getNativeHistoryApi()
  if (!api?.browserHistorySearch) return null
  try {
    return await api.browserHistorySearch(query, limit)
  } catch (err) {
    console.warn('[LuminaBrowser] SQLite FTS5 history search failed:', err)
    return null
  }
}

export async function deleteHistoryEntry(id?: number | null, url?: string | null): Promise<boolean> {
  const api = getNativeHistoryApi()
  if (!api?.browserHistoryDelete) return false
  try {
    return await api.browserHistoryDelete(id ?? null, url ?? null)
  } catch {
    return false
  }
}

export async function clearAllHistoryEntries(): Promise<boolean> {
  const api = getNativeHistoryApi()
  if (!api?.browserHistoryClear) return false
  try {
    await api.browserHistoryClear()
    return true
  } catch {
    return false
  }
}
