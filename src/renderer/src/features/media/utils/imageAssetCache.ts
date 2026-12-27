/**
 * Project Structure Standard: features/media/utils/imageAssetCache.ts
 * Shared asset URL resolution, LRU/negative caching, height measurement cache,
 * and CodeMirror scroll-lock helpers for inline images, carousels, grids, and videos.
 */

import type { EditorView } from '@codemirror/view'
import { assetResponseToUrl, decodeAssetPath } from './assetUrl'

export const MAX_RESOLVED_URL_CACHE = 250
export const MAX_HEIGHT_CACHE = 400
export const FAILED_URL_TTL_MS = 30_000
export const MISSING_IMAGE_HEIGHT = 56
export const ASSET_DELETED_EVENT = 'lumina-asset-deleted'
export const ASSETS_RECONCILE_EVENT = 'lumina-assets-reconcile'

const urlCache = new Map<string, Promise<string | null>>()
const resolvedUrlCache = new Map<string, string>()
const failedUrlCache = new Map<string, number>()
const HEIGHT_CACHE_STORAGE_KEY = 'lumina:img-height-cache:v1'
const measuredHeightCache = new Map<string, number>()
const measuredBodyHeightCache = new Map<string, number>()

// Hydrate exact image heights across page refresh & Vite HMR so frame 0 never shifts or leaves gaps
try {
  if (typeof window !== 'undefined' && window.sessionStorage) {
    const raw = window.sessionStorage.getItem(HEIGHT_CACHE_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, [number, number?]>
      for (const [k, v] of Object.entries(parsed)) {
        if (Array.isArray(v) && typeof v[0] === 'number' && v[0] >= 20) {
          measuredHeightCache.set(k, v[0])
          if (typeof v[1] === 'number' && v[1] >= 20) {
            measuredBodyHeightCache.set(k, v[1])
          }
        }
      }
    }
  }
} catch {
  // Ignore sessionStorage errors in restricted/headless environments
}

let persistHeightTimer: number | null = null
function schedulePersistHeightCache(): void {
  if (typeof window === 'undefined' || !window.sessionStorage) return
  if (persistHeightTimer !== null) return
  persistHeightTimer = window.setTimeout(() => {
    persistHeightTimer = null
    try {
      const obj: Record<string, [number, number?]> = {}
      measuredHeightCache.forEach((h, k) => {
        const bh = measuredBodyHeightCache.get(k)
        obj[k] = bh ? [h, bh] : [h]
      })
      window.sessionStorage.setItem(HEIGHT_CACHE_STORAGE_KEY, JSON.stringify(obj))
    } catch {
      // Ignore quota errors
    }
  }, 250)
}

export function normalizeAssetKey(rawUrl: string): string {
  return decodeAssetPath(rawUrl)
}

export function getHeightCacheKey(url: string, width: string, align: string): string {
  return `${normalizeAssetKey(url)}|${width}|${align}`
}

export function getMeasuredHeight(url: string, width: string, align: string): number | undefined {
  return measuredHeightCache.get(getHeightCacheKey(url, width, align))
}

export function getMeasuredBodyHeight(url: string, width: string, align: string): number | undefined {
  return measuredBodyHeightCache.get(getHeightCacheKey(url, width, align))
}

export function recordMeasuredHeight(
  url: string,
  width: string,
  align: string,
  height: number,
  bodyHeight?: number
): void {
  if (!Number.isFinite(height) || height < 20) return
  const key = getHeightCacheKey(url, width, align)
  if (measuredHeightCache.has(key)) measuredHeightCache.delete(key)
  measuredHeightCache.set(key, Math.round(height))
  if (bodyHeight && Number.isFinite(bodyHeight) && bodyHeight >= 20) {
    if (measuredBodyHeightCache.has(key)) measuredBodyHeightCache.delete(key)
    measuredBodyHeightCache.set(key, Math.round(bodyHeight))
  }
  while (measuredHeightCache.size > MAX_HEIGHT_CACHE) {
    const oldest = measuredHeightCache.keys().next().value
    if (oldest === undefined) break
    measuredHeightCache.delete(oldest)
    measuredBodyHeightCache.delete(oldest)
  }
  schedulePersistHeightCache()
}

export function clearMeasuredHeightForUrl(rawUrl: string): void {
  const norm = normalizeAssetKey(rawUrl)
  for (const key of Array.from(measuredHeightCache.keys())) {
    if (key.startsWith(`${norm}|`)) {
      measuredHeightCache.delete(key)
      measuredBodyHeightCache.delete(key)
    }
  }
}

export function lockScrollDuringMeasure(
  view: EditorView,
  scroller: HTMLElement,
  savedScrollTop: number
): void {
  scroller.scrollTop = savedScrollTop
  view.requestMeasure?.({
    read: () => null,
    write: () => {
      scroller.scrollTop = savedScrollTop
    }
  })
}

export function getEditorScroller(view: EditorView): HTMLElement {
  const outer = view.dom?.closest?.('.editor-scroller') as HTMLElement | null
  return outer || view.scrollDOM
}

export function isAssetKnownMissing(rawUrl: string): boolean {
  const ts = failedUrlCache.get(rawUrl) ?? failedUrlCache.get(normalizeAssetKey(rawUrl))
  if (!ts) return false
  if (Date.now() - ts > FAILED_URL_TTL_MS) {
    failedUrlCache.delete(rawUrl)
    failedUrlCache.delete(normalizeAssetKey(rawUrl))
    return false
  }
  return true
}

export function getCachedAssetUrl(rawUrl: string): string | null {
  const hit = resolvedUrlCache.get(rawUrl)
  if (!hit) return null
  // Refresh LRU recency
  resolvedUrlCache.delete(rawUrl)
  resolvedUrlCache.set(rawUrl, hit)
  return hit
}

export function invalidateAssetCache(
  rawUrl: string,
  options?: { markMissing?: boolean }
): void {
  const normalized = normalizeAssetKey(rawUrl)
  const encoded = normalized.split('/').map(encodeURIComponent).join('/')
  const variants = Array.from(
    new Set([
      rawUrl,
      normalized,
      `/${normalized}`,
      `./${normalized}`,
      encoded,
      `/${encoded}`,
      `./${encoded}`
    ])
  )
  const now = Date.now()
  for (const key of variants) {
    const cached = resolvedUrlCache.get(key)
    resolvedUrlCache.delete(key)
    urlCache.delete(key)
    if (options?.markMissing) {
      failedUrlCache.set(key, now)
    } else {
      failedUrlCache.delete(key)
    }
    if (cached && cached.startsWith('blob:') && typeof URL?.revokeObjectURL === 'function') {
      try {
        URL.revokeObjectURL(cached)
      } catch {
        // Ignore revoke errors
      }
    }
  }
  clearMeasuredHeightForUrl(rawUrl)
  if (options?.markMissing && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(ASSET_DELETED_EVENT, { detail: { path: normalized } }))
  }
}

export function markAssetDeleted(rawUrl: string): void {
  invalidateAssetCache(rawUrl, { markMissing: true })
}

export function isManagedWorkspaceAsset(rawUrl: string): boolean {
  const norm = normalizeAssetKey(rawUrl)
  return norm.startsWith('.lumina/assets/') || norm.startsWith('assets/')
}

/**
 * Reconciles in-memory image caches and open editors against the live list of
 * files currently present in `.lumina/assets/`. Any cached or referenced
 * `.lumina/assets/*` image that no longer exists on disk (e.g. deleted from
 * Windows Explorer / Finder) is immediately purged and removed from editors.
 */
export function reconcileWorkspaceAssets(existingPaths: string[]): void {
  const existingSet = new Set(existingPaths.map((p) => normalizeAssetKey(p)))

  for (const key of Array.from(resolvedUrlCache.keys())) {
    if (!isManagedWorkspaceAsset(key)) continue
    const norm = normalizeAssetKey(key)
    if (!existingSet.has(norm)) {
      invalidateAssetCache(norm, { markMissing: true })
    }
  }

  for (const key of Array.from(failedUrlCache.keys())) {
    if (!isManagedWorkspaceAsset(key)) continue
    const norm = normalizeAssetKey(key)
    if (existingSet.has(norm)) {
      failedUrlCache.delete(key)
    }
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(ASSETS_RECONCILE_EVENT, {
        detail: { existingAssets: Array.from(existingSet) }
      })
    )
  }
}

function setCachedAssetUrl(rawUrl: string, url: string): void {
  if (resolvedUrlCache.has(rawUrl)) {
    resolvedUrlCache.delete(rawUrl)
  }
  resolvedUrlCache.set(rawUrl, url)
  while (resolvedUrlCache.size > MAX_RESOLVED_URL_CACHE) {
    const oldestKey = resolvedUrlCache.keys().next().value
    if (oldestKey === undefined) break
    const oldestUrl = resolvedUrlCache.get(oldestKey)
    resolvedUrlCache.delete(oldestKey)
    urlCache.delete(oldestKey)
    if (oldestUrl && oldestUrl.startsWith('blob:') && typeof URL?.revokeObjectURL === 'function') {
      try {
        URL.revokeObjectURL(oldestUrl)
      } catch {
        // Ignore revoke errors
      }
    }
  }
}

export function isDirectImageUrl(url: string): boolean {
  return /^(https?:|data:|blob:|asset:)/i.test(url)
}

export function resolveLocalAssetUrl(rawUrl: string): Promise<string | null> {
  if (isAssetKnownMissing(rawUrl)) {
    return Promise.resolve(null)
  }
  if (urlCache.has(rawUrl)) {
    return urlCache.get(rawUrl)!
  }

  const cleanUrl = decodeAssetPath(rawUrl)

  const fetchWithRetry = async (retries = 2, delay = 60): Promise<string | null> => {
    const readAsset = (window as any).api?.readAsset
    if (!readAsset) return null

    for (let i = 0; i < retries; i++) {
      try {
        const res = await readAsset(cleanUrl)
        const resolved = assetResponseToUrl(res, cleanUrl)
        if (resolved) return resolved.url
      } catch {
        // Retry transiently
      }
      if (i < retries - 1) {
        await new Promise((resolve) => setTimeout(resolve, delay))
      }
    }
    return null
  }

  const promise = fetchWithRetry().then((url) => {
    // Negative-cache missing assets for 30s to prevent infinite spinner/blink loops
    if (!url) {
      urlCache.delete(rawUrl)
      failedUrlCache.set(rawUrl, Date.now())
    } else {
      failedUrlCache.delete(rawUrl)
      setCachedAssetUrl(rawUrl, url)
    }
    return url
  })
  urlCache.set(rawUrl, promise)
  return promise
}
