/**
 * =========================================================================================
 * Markdown Image Widget Extension (`imageExtension.ts`)
 * =========================================================================================
 *
 * Renders borderless inline/floated live-preview image widgets for markdown
 * `![alt|size|align](url)` tokens, matching CodeWrapper's minimal hover aesthetic:
 * - Hover-reveal floating action toolbar (Wrap Left, Center, Wrap Right, Source, Copy, Delete)
 * - Side-by-side writing and text wrapping when left- or right-aligned or placed inline
 * - Slim hover-reveal edge resize handle with live width readout during drag
 * - High-resolution pan & zoom lightbox modal via `attachLightbox`
 * =========================================================================================
 */

import { WidgetType, EditorView, Decoration, ViewPlugin, keymap, type DecorationSet } from '@codemirror/view'
import { Prec, StateEffect, StateField, type EditorState } from '@codemirror/state'
import '../css/imageExtension.css'
import { attachLightbox } from '../../../core/mermaid'
import { renderPulseLoaderHtml } from '../../../components/PulseLoader'
import { copyImageToClipboard } from './imageClipboard'
import { createCaptionElement } from './imageCaption'
import { assetResponseToUrl, decodeAssetPath, encodeMarkdownImageUrl } from '../utils/assetUrl'
import { ImageCarouselWidget, type CarouselSlide } from './imageCarouselWidget'
import { ImageGridWidget } from './imageGridWidget'
import {
  IMAGE_TOOLBAR_ICONS,
  createImageToolbar,
  createImageToolbarButton,
  createImageToolbarDivider
} from './imageToolbar'
import {
  clearEditorDropIndicator,
  resolveEditorLineDropPos,
  updateEditorDropIndicator
} from './editorDropIndicator'
import {
  ANY_FENCE_OPEN_RE,
  IMAGES_FENCE_CLOSE_RE,
  IMAGES_FENCE_OPEN_RE,
  buildGroupKey,
  buildSlideMarkdown,
  findEmptyClosingFenceLine,
  findEmptyOpeningFenceLine,
  isVideoMediaUrl,
  lineHasImageSyntax,
  parseImageFenceHeader,
  parseImageFenceLine,
  parseImageOnlyLine
} from './imageFenceUtils'
import { useSettingsStore } from '../../../core/store/SettingStore'
import { requestConfirm } from '../../modals/Confirm'

const MAX_RESOLVED_URL_CACHE = 250
const MAX_HEIGHT_CACHE = 400
const FAILED_URL_TTL_MS = 30_000
const MISSING_IMAGE_HEIGHT = 56
const ASSET_DELETED_EVENT = 'lumina-asset-deleted'
const ASSETS_RECONCILE_EVENT = 'lumina-assets-reconcile'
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

function normalizeAssetKey(rawUrl: string): string {
  return decodeAssetPath(rawUrl)
}

function getHeightCacheKey(url: string, width: string, align: string): string {
  return `${normalizeAssetKey(url)}|${width}|${align}`
}

function recordMeasuredHeight(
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

function clearMeasuredHeightForUrl(rawUrl: string): void {
  const norm = normalizeAssetKey(rawUrl)
  for (const key of Array.from(measuredHeightCache.keys())) {
    if (key.startsWith(`${norm}|`)) {
      measuredHeightCache.delete(key)
      measuredBodyHeightCache.delete(key)
    }
  }
}

function lockScrollDuringMeasure(view: EditorView, scroller: HTMLElement, savedScrollTop: number): void {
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

function isManagedWorkspaceAsset(rawUrl: string): boolean {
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

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  avif: 'image/avif',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  m4v: 'video/x-m4v',
  ogv: 'video/ogg'
}

function inferImageMime(url: string): string {
  const clean = url.split('?')[0].split('#')[0]
  const ext = clean.split('.').pop()?.toLowerCase() || ''
  return IMAGE_MIME_BY_EXT[ext] || 'image/png'
}

export function isDirectImageUrl(url: string): boolean {
  return /^(https?:|data:|blob:|asset:)/i.test(url)
}

const createIcon = (svgString: string): Node | null => {
  const template = document.createElement('template')
  template.innerHTML = svgString.trim()
  return template.content.firstChild
}

const icons = {
  left: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="17" y1="12" x2="3" y2="12"></line><polyline points="8 7 3 12 8 17"></polyline><line x1="21" y1="19" x2="21" y2="5"></line></svg>`,
  center: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="21" y1="12" x2="3" y2="12"></line><polyline points="8 7 3 12 8 17"></polyline><polyline points="16 17 21 12 16 7"></polyline></svg>`,
  right: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="7" y1="12" x2="21" y2="12"></line><polyline points="16 7 21 12 16 17"></polyline><line x1="3" y1="19" x2="3" y2="5"></line></svg>`,
  code: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"></path><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path></svg>`,
  copy: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>`,
  check: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>`,
  layers: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="13" height="13" rx="2"/><path d="M8 21h10a3 3 0 0 0 3-3V8"/></svg>`,
  columns: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="7.5" height="16" rx="1.5"/><rect x="13.5" y="4" width="7.5" height="16" rx="1.5"/></svg>`,
  remove: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>`,
  trash: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg>`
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

export class ImageWidget extends WidgetType {
  altText: string
  url: string
  pos: number
  originalLength: number
  onUpdate: ((newText: string) => void) | null
  parts: string[]
  actualAlt: string
  width: string
  align: string
  isStandaloneLine: boolean
  carouselGroupKey: string | null

  constructor(
    altText: string,
    url: string,
    pos: number,
    originalLength: number,
    onUpdate: ((newText: string) => void) | null = null,
    isStandaloneLine: boolean = true,
    carouselGroupKey: string | null = null
  ) {
    super()
    this.altText = altText
    this.url = url
    this.pos = pos
    this.originalLength = originalLength
    this.onUpdate = onUpdate
    this.isStandaloneLine = isStandaloneLine
    this.carouselGroupKey = carouselGroupKey

    const unescapedAltText = (altText || '').replace(/\\\|/g, '|')
    this.parts = unescapedAltText.split('|')
    this.actualAlt = this.parts[0] ? this.parts[0].trim() : ''

    this.width = 'auto'
    this.align = 'center'

    for (let i = 1; i < this.parts.length; i++) {
      const part = this.parts[i].toLowerCase().trim()
      if (['left', 'center', 'right'].includes(part)) {
        this.align = part
      } else {
        const isWxH = /^\d+x\d+$/.test(part)
        const isPercent = /^\d+%$/.test(part)
        const isPx = /^\d+px$/.test(part)
        const isNum = /^\d+$/.test(part)

        if (isWxH) this.width = part.split('x')[0] + 'px'
        else if (isPercent || isPx) this.width = part
        else if (isNum) this.width = part + 'px'
      }
    }
  }

  get estimatedHeight(): number {
    if (this.url && !isDirectImageUrl(this.url) && isAssetKnownMissing(this.url)) {
      return MISSING_IMAGE_HEIGHT
    }
    const cached = measuredHeightCache.get(getHeightCacheKey(this.url, this.width, this.align))
    if (cached) return cached
    const parsedWidth = parseInt(this.width, 10)
    if (!isNaN(parsedWidth) && this.width.includes('px')) {
      return Math.min(380, Math.round(parsedWidth * 0.7))
    }
    return 220
  }

  eq(other: ImageWidget): boolean {
    return (
      other.url === this.url &&
      other.align === this.align &&
      other.width === this.width &&
      other.actualAlt === this.actualAlt &&
      other.isStandaloneLine === this.isStandaloneLine &&
      other.carouselGroupKey === this.carouselGroupKey
    )
  }

  updateDOM(): boolean {
    return false
  }

  toDOM(view: EditorView): HTMLElement {
    const isInline = !this.isStandaloneLine
    const isBlockWidget = this.isStandaloneLine

    const wrap = document.createElement(isBlockWidget ? 'div' : 'span') as HTMLElement & {
      __imageWidget?: ImageWidget
    }
    wrap.className = [
      'cm-image-widget-wrapper',
      `align-${this.align}`,
      isInline ? 'is-inline' : ''
    ]
      .filter(Boolean)
      .join(' ')
    wrap.setAttribute('contenteditable', 'false')
    wrap.__imageWidget = this

    const card = document.createElement('span')
    card.className = 'cm-image-card'
    card.setAttribute('contenteditable', 'false')

    wrap.addEventListener('mousedown', (e) => e.stopPropagation())
    card.addEventListener('mousedown', (e) => e.stopPropagation())

    // Accept bulk carousel, standalone image, or column tile dragged onto this standalone image -> merge into one grouped carousel atomically
    card.addEventListener('lumina-editor-bulk-image-drop', (e: Event) => {
      if (view.state.readOnly || this.onUpdate) return
      const detail = (
        e as CustomEvent<{
          sourceFrom?: number
          sourceTo?: number
          sourceInsert?: string
          sourceGroupKey?: string
          slides?: CarouselSlide[]
        }>
      ).detail
      if (
        typeof detail?.sourceFrom !== 'number' ||
        typeof detail?.sourceTo !== 'number' ||
        !Array.isArray(detail.slides) ||
        detail.slides.length === 0
      ) {
        return
      }
      const found = locateImageMatch()
      if (!found) return
      const doc = view.state.doc
      const targetLine = doc.lineAt(found.from)
      const srcFrom = Math.max(0, Math.min(detail.sourceFrom, doc.length))
      const srcTo = Math.max(srcFrom, Math.min(detail.sourceTo, doc.length))
      const srcInsert = typeof detail.sourceInsert === 'string' ? detail.sourceInsert : ''
      // Ignore overlapping or self-drop
      if (srcFrom <= targetLine.to && srcTo >= targetLine.from) return

      const existingSlides = parseImageOnlyLine(targetLine.from, targetLine.text) || [
        {
          altText: found.altText,
          actualAlt: this.actualAlt,
          url: found.url,
          from: found.from,
          to: found.from + found.len,
          align: this.align,
          width: this.width
        }
      ]
      const existingNorms = new Set(existingSlides.map((s) => normalizeAssetKey(s.url)))
      const uniqueIncoming = detail.slides.filter((s) => {
        const norm = normalizeAssetKey(s.url)
        if (existingNorms.has(norm)) return false
        existingNorms.add(norm)
        return true
      })
      if (uniqueIncoming.length === 0) return

      const targetAlign: 'left' | 'center' | 'right' =
        this.align === 'left' || this.align === 'right' ? this.align : 'center'
      const renderedW = Math.round(img.getBoundingClientRect().width || body.offsetWidth || 0)
      const preservedWidth =
        this.width !== 'auto'
          ? this.width
          : renderedW >= 100
            ? `${renderedW}px`
            : 'auto'

      const formatSlideMd = (alt: string, url: string) => {
        const parts = [alt]
        if (preservedWidth && preservedWidth !== 'auto') parts.push(preservedWidth)
        if (targetAlign !== 'center') parts.push(targetAlign)
        return `![${parts.join('|')}](${url})`
      }

      const mergedSlides = [...existingSlides, ...uniqueIncoming]
      const mergedMd = mergedSlides.map((s) => formatSlideMd(s.actualAlt, s.url)).join('\n')
      const nextGroupKey = buildGroupKey(mergedSlides)
      saveCarouselAlignment(nextGroupKey, targetAlign)

      const changes =
        srcFrom < targetLine.from
          ? [
              { from: srcFrom, to: srcTo, insert: srcInsert },
              { from: targetLine.from, to: targetLine.to, insert: mergedMd }
            ]
          : [
              { from: targetLine.from, to: targetLine.to, insert: mergedMd },
              { from: srcFrom, to: srcTo, insert: srcInsert }
            ]

      const effects: StateEffect<unknown>[] = [ensureGroupedCarouselGroupEffect.of(nextGroupKey)]
      if (detail.sourceGroupKey) {
        effects.unshift(clearGroupedCarouselGroupEffect.of(detail.sourceGroupKey))
      }

      const scroller = getEditorScroller(view)
      const savedScrollTop = scroller.scrollTop
      view.dispatch({
        changes,
        effects,
        scrollIntoView: false
      })
      lockScrollDuringMeasure(view, scroller, savedScrollTop)
    })

    // Accept sidebar image dropped directly on top of this standalone image -> group into a carousel
    // Preserves the target image's exact alignment (left/center/right) and rendered width so it never jumps or grows.
    card.addEventListener('lumina-sidebar-image-group-drop', (e: Event) => {
      if (view.state.readOnly || this.onUpdate) return
      const detail = (e as CustomEvent<{ relPath?: string; alt?: string }>).detail
      if (!detail?.relPath) return
      const found = locateImageMatch()
      if (!found) return
      const doc = view.state.doc
      const targetLine = doc.lineAt(found.from)
      const encodedUrl = encodeMarkdownImageUrl(detail.relPath)
      const newAlt = (detail.alt || 'Image').trim() || 'Image'

      const existingSlides = parseImageOnlyLine(targetLine.from, targetLine.text) || [
        {
          altText: found.altText,
          actualAlt: this.actualAlt,
          url: found.url,
          from: found.from,
          to: found.from + found.len,
          align: this.align,
          width: this.width
        }
      ]

      // Prevent duplicating an image that is already present here
      const normNew = normalizeAssetKey(encodedUrl)
      if (existingSlides.some((s) => normalizeAssetKey(s.url) === normNew)) {
        return
      }

      const targetAlign: 'left' | 'center' | 'right' =
        this.align === 'left' || this.align === 'right' ? this.align : 'center'
      const renderedW = Math.round(img.getBoundingClientRect().width || body.offsetWidth || 0)
      const preservedWidth =
        this.width !== 'auto'
          ? this.width
          : renderedW >= 100
            ? `${renderedW}px`
            : 'auto'

      const formatSlideMd = (alt: string, url: string) => {
        const parts = [alt]
        if (preservedWidth && preservedWidth !== 'auto') parts.push(preservedWidth)
        if (targetAlign !== 'center') parts.push(targetAlign)
        return `![${parts.join('|')}](${url})`
      }

      const updatedExistingMd = existingSlides
        .map((s) => formatSlideMd(s.actualAlt, s.url))
        .join('\n')
      const newMd = formatSlideMd(newAlt, encodedUrl)

      // Isolate from directly adjacent ungrouped images above/below with a blank line
      const prevLineIsImg =
        targetLine.number > 1 && Boolean(parseImageOnlyLine(doc.line(targetLine.number - 1).from, doc.line(targetLine.number - 1).text))
      const nextLineIsImg =
        targetLine.number < doc.lines && Boolean(parseImageOnlyLine(doc.line(targetLine.number + 1).from, doc.line(targetLine.number + 1).text))
      const leadSep = prevLineIsImg ? '\n' : ''
      const trailSep = nextLineIsImg ? '\n' : ''

      const newSlide: CarouselSlide = {
        altText: newAlt,
        actualAlt: newAlt,
        url: encodedUrl,
        from: targetLine.from + leadSep.length + updatedExistingMd.length + 1,
        to: targetLine.from + leadSep.length + updatedExistingMd.length + 1 + newMd.length,
        align: targetAlign,
        width: preservedWidth
      }
      const nextGroupKey = buildGroupKey([...existingSlides, newSlide])
      saveCarouselAlignment(nextGroupKey, targetAlign)

      const scroller = getEditorScroller(view)
      const savedScrollTop = scroller.scrollTop
      view.dispatch({
        changes: {
          from: targetLine.from,
          to: targetLine.to,
          insert: `${leadSep}${updatedExistingMd}\n${newMd}${trailSep}`
        },
        effects: [ensureGroupedCarouselGroupEffect.of(nextGroupKey)],
        scrollIntoView: false
      })
      lockScrollDuringMeasure(view, scroller, savedScrollTop)
    })

    const locateImageMatch = (): { altText: string; url: string; from: number; len: number } | null => {
      let pos: number | null = null
      try {
        pos = view.posAtDOM(wrap)
      } catch {
        pos = null
      }
      if ((pos === null || pos === undefined) && wrap.__imageWidget) {
        pos = wrap.__imageWidget.pos
      }
      if (pos === null || pos === undefined) return null

      const docStr = view.state.doc.toString()
      const searchStart = Math.max(0, pos - 500)
      const searchEnd = Math.min(docStr.length, pos + 2000)
      const windowStr = docStr.slice(searchStart, searchEnd)

      const regex = /!\[([^\]]*)\]\(([^)]+)\)/g
      let match: RegExpExecArray | null = null
      let closestMatch: { match: RegExpExecArray; pos: number } | null = null
      let minDistance = Infinity

      while ((match = regex.exec(windowStr)) !== null) {
        if (match[2] === wrap.__imageWidget?.url) {
          const matchPos = searchStart + match.index
          const distance = Math.abs(matchPos - pos)
          if (distance < minDistance) {
            minDistance = distance
            closestMatch = { match, pos: matchPos }
          }
        }
      }

      if (!closestMatch) return null
      return {
        altText: closestMatch.match[1],
        url: closestMatch.match[2],
        from: closestMatch.pos,
        len: closestMatch.match[0].length
      }
    }

    const updateImage = (
      newWidth?: string,
      newAlign?: string,
      newAltText?: string,
      newUrl?: string
    ) => {
      let currentAltText = ''
      let currentUrl = ''
      let actualPos = 0
      let currentLen = 0

      if (this.onUpdate) {
        currentAltText = this.altText
        currentUrl = this.url
      } else {
        const found = locateImageMatch()
        if (!found) return
        currentAltText = found.altText
        currentUrl = found.url
        currentLen = found.len
        actualPos = found.from
      }

      const parts = currentAltText.split('|')
      const actualAlt = newAltText !== undefined ? newAltText : parts[0] ? parts[0].trim() : ''
      const finalUrl = newUrl !== undefined ? newUrl : currentUrl

      let currentWidth = 'auto'
      let currentAlign = 'center'
      for (let i = 1; i < parts.length; i++) {
        const p = parts[i].toLowerCase().trim()
        if (['left', 'center', 'right'].includes(p)) {
          currentAlign = p
        } else {
          const isWxH = /^\d+x\d+$/.test(p)
          const isPercent = /^\d+%$/.test(p)
          const isPx = /^\d+px$/.test(p)
          const isNum = /^\d+$/.test(p)
          if (isWxH) currentWidth = p.split('x')[0] + 'px'
          else if (isPercent || isPx) currentWidth = p
          else if (isNum) currentWidth = p + 'px'
        }
      }

      const finalWidth = newWidth !== undefined ? newWidth : currentWidth
      const finalAlign = newAlign !== undefined ? newAlign : currentAlign

      const newParts = [actualAlt]
      if (finalWidth && finalWidth !== 'auto') newParts.push(finalWidth)
      if (finalAlign && finalAlign !== 'center') newParts.push(finalAlign)

      const newAlt = newParts.join('|')
      const newText = `![${newAlt}](${finalUrl})`

      if (this.onUpdate) {
        this.onUpdate(newText)
        this.altText = newAlt
        this.width = finalWidth !== 'auto' ? finalWidth : 'auto'
        this.align = finalAlign
        return
      }

      const line = view.state.doc.lineAt(actualPos)
      const hasTextBefore =
        actualPos > line.from &&
        view.state.doc.sliceString(line.from, actualPos).trim().length > 0
      const hasTextAfter =
        line.to > actualPos + currentLen &&
        view.state.doc.sliceString(actualPos + currentLen, line.to).trim().length > 0
      const replaceFrom = !hasTextBefore ? line.from : actualPos
      const replaceTo = !hasTextAfter ? line.to : actualPos + currentLen

      const scroller = getEditorScroller(view)
      const savedScrollTop = scroller.scrollTop
      view.dispatch({
        changes: { from: replaceFrom, to: replaceTo, insert: newText },
        scrollIntoView: false
      })
      lockScrollDuringMeasure(view, scroller, savedScrollTop)
    }

    // Floating Image Action Panel (shared module: ./imageToolbar.ts)
    const toolbar = createImageToolbar()
    if (/\.gif(?:[?#].*)?$/i.test(this.url)) {
      const gifBadge = document.createElement('span')
      gifBadge.className = 'cm-image-gif-badge'
      gifBadge.textContent = 'GIF'
      card.appendChild(gifBadge)
    }

    const btnLeft = createImageToolbarButton({
      icon: IMAGE_TOOLBAR_ICONS.alignLeft,
      label: 'Align left',
      active: this.align === 'left',
      onClick: () => updateImage(undefined, 'left')
    })

    const btnCenter = createImageToolbarButton({
      icon: IMAGE_TOOLBAR_ICONS.alignCenter,
      label: 'Center',
      active: this.align === 'center',
      onClick: () => updateImage(undefined, 'center')
    })

    const btnRight = createImageToolbarButton({
      icon: IMAGE_TOOLBAR_ICONS.alignRight,
      label: 'Align right',
      active: this.align === 'right',
      onClick: () => updateImage(undefined, 'right')
    })

    const divider = createImageToolbarDivider()

    let isSourceMode = false
    const btnSource = createImageToolbarButton({
      icon: IMAGE_TOOLBAR_ICONS.edit,
      label: 'Edit name / link'
    })

    const btnCopy = createImageToolbarButton({
      icon: IMAGE_TOOLBAR_ICONS.copy,
      label: 'Copy image',
      onClick: (_e, btn) => {
        const origHtml = btn.innerHTML
        copyImageToClipboard(this.url, () => {
          btn.innerHTML = IMAGE_TOOLBAR_ICONS.check
          btn.style.color = '#4ade80'
          setTimeout(() => {
            btn.innerHTML = origHtml
            btn.style.color = ''
          }, 2000)
        })
      }
    })

    const removeImageFromNote = () => {
      if (view.state.readOnly) return
      const scroller = getEditorScroller(view)
      const savedScrollTop = scroller.scrollTop

      if (this.onUpdate) {
        this.onUpdate('')
        scroller.scrollTop = savedScrollTop
        requestAnimationFrame(() => {
          scroller.scrollTop = savedScrollTop
        })
        return
      }

      const found = locateImageMatch()
      if (found) {
        const line = view.state.doc.lineAt(found.from)
        const isStandalone =
          line.text.trim() === view.state.doc.sliceString(found.from, found.from + found.len).trim()
        const rawRange = isStandalone
          ? { from: line.from, to: line.to, isStandalone: true }
          : { from: found.from, to: found.from + found.len, isStandalone: false }
        const oldKey = wrap.__imageWidget?.carouselGroupKey || this.carouselGroupKey
        const effects = buildPreserveSeparatedEffects(
          view.state,
          rawRange.from,
          rawRange.to,
          oldKey
        )
        const spec = buildSafeImageDeletionSpec(view.state, [rawRange], effects)
        view.dispatch(spec)
        lockScrollDuringMeasure(view, scroller, savedScrollTop)
      }
    }

    const btnRemove = createImageToolbarButton({
      icon: IMAGE_TOOLBAR_ICONS.remove,
      label: 'Remove from note (keeps file)',
      onClick: () => removeImageFromNote()
    })

    const isLocalAsset = Boolean(this.url && !isDirectImageUrl(this.url))
    const btnDelete = isLocalAsset
      ? createImageToolbarButton({
          icon: IMAGE_TOOLBAR_ICONS.trash,
          label: 'Delete image permanently',
          danger: true,
          onClick: async () => {
            if (view.state.readOnly) return
            const label = this.actualAlt || decodeAssetPath(this.url).split('/').pop() || 'this image'
            const confirmed = await requestConfirm({
              title: 'Delete image permanently?',
              message: `This will permanently delete "${label}" from your workspace assets and remove it from this note.`,
              confirmText: 'Delete',
              cancelText: 'Cancel',
              danger: true
            })
            if (!confirmed) return
            const cleanUrl = decodeAssetPath(this.url)
            if ((window as any).api?.deleteAsset) {
              ;(window as any).api
                .deleteAsset(cleanUrl)
                .then(() => {
                  markAssetDeleted(cleanUrl)
                  window.dispatchEvent(new CustomEvent('lumina-assets-updated'))
                })
                .catch((err: any) => {
                  if (!err?.message?.includes('ENOENT')) {
                    console.error('Failed to delete asset:', err)
                  }
                })
            }
            removeImageFromNote()
          }
        })
      : null

    toolbar.appendChild(btnLeft)
    toolbar.appendChild(btnCenter)
    toolbar.appendChild(btnRight)
    toolbar.appendChild(divider)
    if (this.carouselGroupKey) {
      const collectAdjacentRun = () => {
        const doc = view.state.doc
        const found = locateImageMatch()
        const anchorPos = Math.min(Math.max(0, found ? found.from : this.pos), doc.length)
        const currentLine = doc.lineAt(anchorPos)
        let startLineNo = currentLine.number
        while (startLineNo > 1) {
          const prevLine = doc.line(startLineNo - 1)
          if (prevLine.text.trim() === '' || parseImageOnlyLine(prevLine.from, prevLine.text)) {
            startLineNo--
          } else {
            break
          }
        }
        let endLineNo = currentLine.number
        while (endLineNo < doc.lines) {
          const nextLine = doc.line(endLineNo + 1)
          if (nextLine.text.trim() === '' || parseImageOnlyLine(nextLine.from, nextLine.text)) {
            endLineNo++
          } else {
            break
          }
        }
        const slides: CarouselSlide[] = []
        for (let ln = startLineNo; ln <= endLineNo; ln++) {
          const lObj = doc.line(ln)
          const parsed = parseImageOnlyLine(lObj.from, lObj.text)
          if (parsed) slides.push(...parsed)
        }
        return {
          slides,
          groupFrom: doc.line(startLineNo).from,
          groupTo: doc.line(endLineNo).to
        }
      }

      const btnStack = this.createBtn(icons.layers, 'Group as carousel', () => {
        const doc = view.state.doc
        const liveKey = wrap.__imageWidget?.carouselGroupKey || this.carouselGroupKey
        if (!liveKey) return
        const { groupFrom, groupTo } = collectAdjacentRun()
        const sel = view.state.selection.main
        const selInsideGroup = sel.from <= groupTo && sel.to >= groupFrom
        const safeOutside =
          groupTo < doc.length ? groupTo : groupFrom > 0 ? groupFrom - 1 : 0

        view.dispatch({
          effects: [ensureGroupedCarouselGroupEffect.of(liveKey)],
          ...(selInsideGroup ? { selection: { anchor: safeOutside } } : {})
        })
        if (view.requestMeasure) view.requestMeasure()
      })
      const btnCols = this.createBtn(icons.columns, 'Side-by-side columns', () => {
        const { slides } = collectAdjacentRun()
        if (slides.length >= 2) {
          switchGroupToColumns(view, slides)
        }
      })
      toolbar.appendChild(btnStack)
      toolbar.appendChild(btnCols)
    }
    toolbar.appendChild(btnSource)
    toolbar.appendChild(btnCopy)
    toolbar.appendChild(createImageToolbarDivider())
    toolbar.appendChild(btnRemove)
    if (btnDelete) toolbar.appendChild(btnDelete)
    card.appendChild(toolbar)

    // Inline Markdown Source Editor
    const sourceContainer = document.createElement('span')
    sourceContainer.className = 'image-widget-source-container'
    sourceContainer.setAttribute('contenteditable', 'false')

    const sourceTextarea = document.createElement('textarea')
    sourceTextarea.className = 'image-widget-source-textarea'
    sourceTextarea.spellcheck = false
    sourceTextarea.value = `![${this.altText}](${this.url})`

    const adjustHeight = () => {
      sourceTextarea.style.height = 'auto'
      sourceTextarea.style.height = `${sourceTextarea.scrollHeight}px`
    }

    const stopPropagation = (e: Event) => e.stopPropagation()
    sourceTextarea.addEventListener('keyup', stopPropagation)
    sourceTextarea.addEventListener('keypress', stopPropagation)
    sourceTextarea.addEventListener('input', (e) => {
      e.stopPropagation()
      adjustHeight()
    })
    sourceTextarea.addEventListener('beforeinput', stopPropagation)
    sourceTextarea.addEventListener('paste', stopPropagation)
    sourceTextarea.addEventListener('copy', stopPropagation)
    sourceTextarea.addEventListener('cut', stopPropagation)
    sourceTextarea.addEventListener('mousedown', stopPropagation)
    sourceTextarea.addEventListener('mouseup', stopPropagation)
    sourceTextarea.addEventListener('pointerdown', stopPropagation)
    sourceTextarea.addEventListener('pointerup', stopPropagation)
    sourceTextarea.addEventListener('click', stopPropagation)
    sourceTextarea.addEventListener('focus', stopPropagation)
    sourceTextarea.addEventListener('blur', (e) => {
      e.stopPropagation()
      if (!isSourceMode) return
      // Defer slightly so clicking the toolbar `<>` button itself doesn't double-toggle
      window.setTimeout(() => {
        if (isSourceMode && document.activeElement !== sourceTextarea) {
          toggleSourceMode(true)
        }
      }, 120)
    })

    sourceContainer.addEventListener('mousedown', stopPropagation)
    sourceContainer.addEventListener('pointerdown', stopPropagation)
    sourceContainer.addEventListener('click', stopPropagation)
    sourceContainer.appendChild(sourceTextarea)
    card.appendChild(sourceContainer)

    // Body & Image
    const body = document.createElement('span')
    body.className = 'image-widget-body'

    const caption = createCaptionElement(this.actualAlt)

    const toggleSourceMode = (commit: boolean) => {
      if (!isSourceMode) {
        isSourceMode = true
        btnSource.classList.add('active')
        wrap.classList.add('is-source-mode')
        const currentW = card.offsetWidth || body.offsetWidth
        if (currentW > 0) {
          card.style.width = `${Math.max(240, currentW)}px`
        }
        sourceTextarea.value = `![${this.altText}](${this.url})`
        body.style.display = 'none'
        sourceContainer.style.display = 'block'
        if (caption) caption.style.display = 'none'
        adjustHeight()
        sourceTextarea.focus()
        if (view?.requestMeasure) view.requestMeasure()
      } else {
        isSourceMode = false
        btnSource.classList.remove('active')
        wrap.classList.remove('is-source-mode')
        if (commit) {
          const rawText = sourceTextarea.value.trim()
          const allMatches = Array.from(rawText.matchAll(/!\[([^\]]*)\]\(([^)]+)\)/g))
          if (allMatches.length >= 2) {
            sourceContainer.style.display = 'none'
            body.style.display = 'flex'
            if (caption) caption.style.display = 'block'
            // Preserve all pasted images so they automatically group into a single carousel album
            if (this.onUpdate) {
              this.onUpdate(rawText)
            } else {
              const found = locateImageMatch()
              if (found) {
                view.dispatch({
                  changes: { from: found.from, to: found.from + found.len, insert: rawText },
                  selection: { anchor: found.from + rawText.length < view.state.doc.length ? found.from + rawText.length + 1 : found.from + rawText.length }
                })
              }
            }
            if (view?.requestMeasure) view.requestMeasure()
            return
          } else if (allMatches.length === 1) {
            const m = allMatches[0]
            const parts = m[1].split('|')
            const newAltText = parts[0] ? parts[0].trim() : ''
            let newWidth: string | undefined = undefined
            let newAlign: string | undefined = undefined
            for (let i = 1; i < parts.length; i++) {
              const p = parts[i].toLowerCase().trim()
              if (['left', 'center', 'right'].includes(p)) newAlign = p
              else newWidth = p
            }
            updateImage(newWidth, newAlign, newAltText, m[2])
          }
        }
        sourceContainer.style.display = 'none'
        body.style.display = 'flex'
        if (caption) caption.style.display = 'block'
        if (this.width !== 'auto') {
          wrap.classList.add('has-custom-width')
          card.style.width = this.width
          body.style.width = this.width
          img.style.maxHeight = 'none'
          img.style.height = 'auto'
        } else {
          wrap.classList.remove('has-custom-width')
          card.style.width = 'fit-content'
          body.style.width = 'auto'
          img.style.maxHeight = ''
          img.style.height = ''
        }
        if (view?.requestMeasure) view.requestMeasure()
      }
    }

    sourceTextarea.addEventListener('keydown', (e) => {
      e.stopPropagation()
      if (e.key === 'Escape') {
        e.preventDefault()
        toggleSourceMode(false)
      } else if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault()
        toggleSourceMode(true)
      }
    })

    btnSource.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      toggleSourceMode(isSourceMode)
    })

    const img = document.createElement('img')
    img.alt = this.actualAlt
    img.decoding = 'async'
    img.loading = 'eager'
    img.draggable = false

    // Pointer-based drag from a standalone image into any ```images grid OR onto another standalone image
    // (works natively inside Tauri WebView2 without HTML5 DnD interception; normal click still opens Lightbox)
    let standaloneDragged = false
    img.addEventListener('pointerdown', (e: PointerEvent) => {
      if (e.button !== 0 || view.state.readOnly || this.onUpdate) return
      const startX = e.clientX
      const startY = e.clientY
      let started = false
      let ghost: HTMLElement | null = null
      let hoveredGrid: HTMLElement | null = null
      let hoveredCard: HTMLElement | null = null
      let hoveredCarousel: HTMLElement | null = null
      let overEditorText = false

      const clearHighlights = () => {
        if (hoveredGrid) {
          hoveredGrid.classList.remove('is-grid-drop-target')
          hoveredGrid = null
        }
        if (hoveredCard) {
          hoveredCard.classList.remove('is-drop-target')
          hoveredCard = null
        }
        if (hoveredCarousel) {
          hoveredCarousel.classList.remove('is-drop-target')
          hoveredCarousel = null
        }
        clearEditorDropIndicator()
      }

      const onMove = (ev: PointerEvent) => {
        if (!started && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 8) return
        if (!started) {
          started = true
          standaloneDragged = true
          document.body.style.cursor = 'grabbing'
          const rect = img.getBoundingClientRect()
          ghost = img.cloneNode(true) as HTMLElement
          ghost.style.cssText = `position:fixed;left:${rect.left}px;top:${rect.top}px;width:${Math.min(rect.width, 180)}px;height:auto;max-height:140px;object-fit:contain;pointer-events:none;z-index:999999;opacity:0.86;border-radius:7px;box-shadow:0 12px 32px rgba(0,0,0,0.4);transition:none;`
          document.body.appendChild(ghost)
        }
        if (ghost) {
          ghost.style.left = `${ev.clientX - ghost.offsetWidth / 2}px`
          ghost.style.top = `${ev.clientY - ghost.offsetHeight / 2}px`
        }
        clearHighlights()
        overEditorText = false
        const hit = document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null
        const targetGrid = hit?.closest('.cm-image-grid') as HTMLElement | null
        if (targetGrid && view.dom.contains(targetGrid)) {
          hoveredGrid = targetGrid
          targetGrid.classList.add('is-grid-drop-target')
          return
        }
        const targetCarousel = hit?.closest('.cm-image-carousel-wrapper') as HTMLElement | null
        if (targetCarousel && view.dom.contains(targetCarousel)) {
          hoveredCarousel = targetCarousel
          targetCarousel.classList.add('is-drop-target')
          return
        }
        const targetCard = hit?.closest('.cm-image-card') as HTMLElement | null
        if (targetCard && targetCard !== card && view.dom.contains(targetCard)) {
          hoveredCard = targetCard
          targetCard.classList.add('is-drop-target')
          return
        }
        if (!hit?.closest('.cm-image-card')) {
          const editorEl = hit?.closest('.cm-editor, .editor-scroller') as HTMLElement | null
          if (editorEl) {
            overEditorText = true
            const isGif = /\.gif(?:[?#].*)?$/i.test(this.url)
            updateEditorDropIndicator(editorEl, ev.clientY, isGif ? 'Drop GIF here' : 'Drop image here')
          }
        }
      }

      const onUp = (ue: PointerEvent) => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onUp)
        const targetGrid = hoveredGrid
        const targetCard = hoveredCard
        const targetCarousel = hoveredCarousel
        const dropInEditor = overEditorText
        clearHighlights()
        document.body.style.cursor = ''
        if (ghost) {
          ghost.remove()
          ghost = null
        }
        if (!started) return
        window.setTimeout(() => {
          standaloneDragged = false
        }, 60)

        const found = locateImageMatch()
        if (!found) return
        const srcFrom = found.from
        const srcTo = found.from + found.len

        if (targetGrid) {
          targetGrid.dispatchEvent(
            new CustomEvent('lumina-editor-image-drop', {
              detail: { from: srcFrom, to: srcTo }
            })
          )
          return
        }

        if (targetCarousel) {
          const doc = view.state.doc
          const srcLine = doc.lineAt(srcFrom)
          const isFullLine = srcLine.text.trim() === doc.sliceString(srcFrom, srcTo).trim()
          let delFrom = isFullLine ? srcLine.from : srcFrom
          let delTo = isFullLine ? srcLine.to : srcTo
          if (isFullLine) {
            if (delTo < doc.length && doc.sliceString(delTo, delTo + 1) === '\n') {
              delTo += 1
            } else if (delFrom > 0 && doc.sliceString(delFrom - 1, delFrom) === '\n') {
              delFrom -= 1
            }
          }
          targetCarousel.dispatchEvent(
            new CustomEvent('lumina-editor-bulk-image-drop', {
              detail: {
                sourceFrom: delFrom,
                sourceTo: delTo,
                slides: [
                  {
                    altText: found.altText,
                    actualAlt: this.actualAlt,
                    url: found.url,
                    from: srcFrom,
                    to: srcTo,
                    align: this.align,
                    width: this.width
                  }
                ]
              }
            })
          )
          return
        }

        if (targetCard) {
          // Dragging an individual image onto another individual image GROUPS them into a carousel
          // (instead of swapping/replacing each other).
          const doc = view.state.doc
          const srcLine = doc.lineAt(srcFrom)
          const isFullLine = srcLine.text.trim() === doc.sliceString(srcFrom, srcTo).trim()
          let delFrom = isFullLine ? srcLine.from : srcFrom
          let delTo = isFullLine ? srcLine.to : srcTo
          if (isFullLine) {
            if (delTo < doc.length && doc.sliceString(delTo, delTo + 1) === '\n') {
              delTo += 1
            } else if (delFrom > 0 && doc.sliceString(delFrom - 1, delFrom) === '\n') {
              delFrom -= 1
            }
          }
          targetCard.dispatchEvent(
            new CustomEvent('lumina-editor-bulk-image-drop', {
              detail: {
                sourceFrom: delFrom,
                sourceTo: delTo,
                slides: [
                  {
                    altText: found.altText,
                    actualAlt: this.actualAlt,
                    url: found.url,
                    from: srcFrom,
                    to: srcTo,
                    align: this.align,
                    width: this.width
                  }
                ]
              }
            })
          )
          return
        }

        if (dropInEditor) {
          const doc = view.state.doc
          const srcLine = doc.lineAt(srcFrom)
          const drop = resolveEditorLineDropPos(view, ue.clientX, ue.clientY)
          if (drop.pos >= srcLine.from && drop.pos <= srcLine.to) return
          const srcText = doc.sliceString(srcFrom, srcTo)
          const isFullLine = srcLine.text.trim() === srcText.trim()
          let delFrom = isFullLine ? srcLine.from : srcFrom
          let delTo = isFullLine ? srcLine.to : srcTo
          if (isFullLine) {
            if (delTo < doc.length && doc.sliceString(delTo, delTo + 1) === '\n') {
              delTo += 1
            } else if (delFrom > 0 && doc.sliceString(delFrom - 1, delFrom) === '\n') {
              delFrom -= 1
            }
          }
          const insertText = drop.beforeLine ? `${srcText}\n\n` : `\n\n${srcText}`
          const changes =
            drop.pos < delFrom
              ? [
                  { from: drop.pos, to: drop.pos, insert: insertText },
                  { from: delFrom, to: delTo, insert: '' }
                ]
              : [
                  { from: delFrom, to: delTo, insert: '' },
                  { from: drop.pos, to: drop.pos, insert: insertText }
                ]
          const scroller = getEditorScroller(view)
          const savedScrollTop = scroller.scrollTop
          view.dispatch({ changes, scrollIntoView: false })
          lockScrollDuringMeasure(view, scroller, savedScrollTop)
        }
      }

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
    })

    // Suppress lightbox click if the user just completed a pointer drag
    img.addEventListener(
      'click',
      (e) => {
        if (standaloneDragged) {
          e.preventDefault()
          e.stopImmediatePropagation()
        }
      },
      true
    )
    attachLightbox(img, {
      getTitle: () => wrap.__imageWidget?.actualAlt ?? this.actualAlt,
      rename: (newAlt: string) => {
        updateImage(undefined, undefined, newAlt)
      },
      getDocRange: () => {
        const found = locateImageMatch()
        if (!found) return null
        return {
          from: found.from,
          to: found.from + found.len,
          text: view.state.doc.sliceString(found.from, found.from + found.len)
        }
      },
      applyChanges: (changes) => {
        view.dispatch({ changes })
      }
    })

    const showImageError = (fromToDOM = false) => {
      if (body.querySelector('.image-widget-error')) return
      body.style.minHeight = ''
      const widget = wrap.__imageWidget
      const errorDiv = document.createElement('div')
      errorDiv.className = 'image-widget-error'
      errorDiv.style.display = 'inline-flex'
      errorDiv.style.alignItems = 'center'
      errorDiv.style.gap = '10px'
      errorDiv.style.flexWrap = 'wrap'

      const codeEl = document.createElement('code')
      codeEl.textContent = widget?.actualAlt || widget?.url || 'image'
      const msg = document.createElement('span')
      msg.textContent = 'Image missing: '
      msg.appendChild(codeEl)
      errorDiv.appendChild(msg)

      const removeBtn = document.createElement('button')
      removeBtn.type = 'button'
      removeBtn.className = 'image-error-remove-btn'
      removeBtn.textContent = 'Remove'
      removeBtn.setAttribute('data-lumina-tooltip', 'Remove broken image from note')
      removeBtn.setAttribute('aria-label', 'Remove broken image from note')
      removeBtn.style.cssText =
        'padding:2px 8px;border-radius:5px;border:1px solid rgba(239,68,68,0.4);background:rgba(239,68,68,0.12);color:#f87171;font-size:11.5px;font-weight:500;cursor:pointer;'
      removeBtn.addEventListener('mousedown', (e) => {
        e.preventDefault()
        e.stopPropagation()
      })
      removeBtn.addEventListener('click', (e) => {
        e.preventDefault()
        e.stopPropagation()
        if (view.state.readOnly) return
        const scroller = getEditorScroller(view)
        const savedScrollTop = scroller.scrollTop
        const found = locateImageMatch()
        const oldKey = widget?.carouselGroupKey || this.carouselGroupKey
        if (found) {
          const line = view.state.doc.lineAt(found.from)
          const isStandalone =
            line.text.trim() === view.state.doc.sliceString(found.from, found.from + found.len).trim()
          const rawRange = isStandalone
            ? { from: line.from, to: line.to, isStandalone: true }
            : { from: found.from, to: found.from + found.len, isStandalone: false }
          const effects = buildPreserveSeparatedEffects(
            view.state,
            rawRange.from,
            rawRange.to,
            oldKey
          )
          const spec = buildSafeImageDeletionSpec(view.state, [rawRange], effects)
          view.dispatch(spec)
          lockScrollDuringMeasure(view, scroller, savedScrollTop)
          return
        }
        if (widget?.onUpdate) {
          widget.onUpdate('')
          scroller.scrollTop = savedScrollTop
          requestAnimationFrame(() => {
            scroller.scrollTop = savedScrollTop
          })
        }
      })
      errorDiv.appendChild(removeBtn)

      loadingEl?.remove()
      if (img.parentNode) {
        body.replaceChild(errorDiv, img)
      } else {
        body.appendChild(errorDiv)
      }
      recordMeasuredHeight(this.url, this.width, this.align, MISSING_IMAGE_HEIGHT)
      if (!fromToDOM && view?.requestMeasure) view.requestMeasure()
    }

    ;(wrap as HTMLElement & { __markImageMissing?: () => void }).__markImageMissing = () =>
      showImageError(false)
    wrap.dataset.assetKey = normalizeAssetKey(this.url)

    let loadingEl: HTMLElement | null = null

    // Reserve ONLY known measured height synchronously inside toDOM() so CodeMirror's
    // measure() loop stays locked on frame 0 without ever inflating uncached images into giant blank gaps.
    const initialEstimated = this.estimatedHeight
    const reserveHeightBeforeLoad = () => {
      const cachedBodyH = measuredBodyHeightCache.get(
        getHeightCacheKey(this.url, this.width, this.align)
      )
      if (cachedBodyH && cachedBodyH >= 44) {
        body.style.minHeight = `${cachedBodyH}px`
      }
    }

    img.onload = () => {
      const prevHeight = wrap.offsetHeight
      const scroller = getEditorScroller(view)
      const wasAboveViewport =
        wrap.isConnected &&
        wrap.getBoundingClientRect().bottom <= scroller.getBoundingClientRect().top + 4

      loadingEl?.remove()
      loadingEl = null
      img.style.display = 'block'
      body.style.minHeight = ''
      const h = wrap.offsetHeight || img.offsetHeight
      const bodyH = body.offsetHeight || img.offsetHeight
      if (h > 0) {
        recordMeasuredHeight(this.url, this.width, this.align, h, bodyH)
      }
      const deltaH = prevHeight > 0 && h > 0 ? h - prevHeight : 0
      if (wasAboveViewport && Math.abs(deltaH) > 2) {
        scroller.scrollTop = Math.max(0, scroller.scrollTop + deltaH)
      }
      // Only trigger a re-measure when the actual rendered height differs materially
      // from what CodeMirror already measured on mount.
      if (h > 0 && Math.abs(h - initialEstimated) > 4 && view?.requestMeasure) {
        view.requestMeasure()
      }
    }

    img.onerror = () => {
      showImageError(false)
    }

    if (this.url && !isDirectImageUrl(this.url)) {
      const cachedUrl = getCachedAssetUrl(this.url)
      if (cachedUrl) {
        // Synchronous cache hit — reserve cached height so CM6 measure() is stable on frame 0
        reserveHeightBeforeLoad()
        img.decoding = 'sync'
        img.src = cachedUrl
        img.style.display = 'block'
        body.appendChild(img)
      } else if (isAssetKnownMissing(this.url)) {
        // Synchronous negative-cache hit — show Remove button immediately with zero blink/spinner!
        showImageError(true)
      } else {
        reserveHeightBeforeLoad()
        loadingEl = document.createElement('span')
        loadingEl.className = 'image-widget-loading'
        loadingEl.innerHTML = renderPulseLoaderHtml('', 'xs', true)
        img.style.display = 'none'
        body.appendChild(loadingEl)
        body.appendChild(img)

        resolveLocalAssetUrl(this.url)
          .then((objectUrl) => {
            if (objectUrl) {
              img.src = objectUrl
            } else {
              showImageError(false)
            }
          })
          .catch(() => {
            showImageError(false)
          })
      }
    } else {
      reserveHeightBeforeLoad()
      img.src = this.url
      body.appendChild(img)
    }

    if (this.width !== 'auto') {
      wrap.classList.add('has-custom-width')
      body.style.width = this.width
      card.style.width = this.width
      img.style.maxHeight = 'none'
      img.style.height = 'auto'
    }

    // Slim Edge Resize Handle + Live Width Badge
    const sizeBadge = document.createElement('span')
    sizeBadge.className = 'image-widget-size-badge'

    const handle = document.createElement('span')
    handle.className = 'image-widget-resize-handle'
    handle.setAttribute('data-lumina-tooltip', 'Drag to resize · Double-click to reset')
    handle.setAttribute('aria-label', 'Resize image')

    handle.ondblclick = (e: MouseEvent) => {
      if (view.state.readOnly) return
      e.preventDefault()
      e.stopPropagation()
      const widget = wrap.__imageWidget
      if (widget) {
        updateImage('auto', widget.align)
      }
    }

    handle.onmousedown = (e: MouseEvent) => {
      if (view.state.readOnly) return
      e.preventDefault()
      e.stopPropagation()

      const startX = e.clientX
      const renderedWidth = img.getBoundingClientRect().width || body.offsetWidth || img.naturalWidth || 240
      const startWidth = Math.round(renderedWidth)
      const maxWidth = Math.max(180, (view.contentDOM?.clientWidth || 720) - 28)
      const hadCustomWidth = wrap.classList.contains('has-custom-width')
      const prevBodyWidth = body.style.width
      const prevCardWidth = card.style.width
      const prevImgMaxHeight = img.style.maxHeight
      const prevImgHeight = img.style.height

      // Lock exact current rendered width BEFORE adding `.resizing` so removing
      // max-width/max-height never causes the image to jump bigger on grab.
      body.style.width = `${startWidth}px`
      card.style.width = `${startWidth}px`
      wrap.classList.add('resizing')
      document.body.style.cursor = 'ew-resize'

      const align = wrap.__imageWidget?.align || 'center'
      sizeBadge.textContent = `${startWidth}`
      let animationFrame: number | null = null
      let hasMoved = false
      let currentWidth = startWidth

      const onMouseMove = (moveEvent: MouseEvent) => {
        if (!hasMoved && Math.abs(moveEvent.clientX - startX) < 2) return
        hasMoved = true
        if (animationFrame) cancelAnimationFrame(animationFrame)
        animationFrame = requestAnimationFrame(() => {
          let deltaX = moveEvent.clientX - startX
          if (align === 'center') {
            deltaX *= 2
          } else if (align === 'right') {
            deltaX = -deltaX
          }

          const newWidth = Math.max(100, Math.min(maxWidth, Math.round(startWidth + deltaX)))
          currentWidth = newWidth
          wrap.classList.add('has-custom-width')
          body.style.width = `${newWidth}px`
          card.style.width = `${newWidth}px`
          img.style.maxHeight = 'none'
          img.style.height = 'auto'
          sizeBadge.textContent = `${newWidth}`
          if (view?.requestMeasure) view.requestMeasure()
        })
      }

      const cleanup = () => {
        if (animationFrame) cancelAnimationFrame(animationFrame)
        window.removeEventListener('mousemove', onMouseMove)
        window.removeEventListener('mouseup', onMouseUp)
        window.removeEventListener('blur', onMouseUp)
        wrap.classList.remove('resizing')
        document.body.style.cursor = ''
      }

      const onMouseUp = () => {
        cleanup()
        if (!hasMoved) {
          if (!hadCustomWidth) wrap.classList.remove('has-custom-width')
          body.style.width = prevBodyWidth
          card.style.width = prevCardWidth
          img.style.maxHeight = prevImgMaxHeight
          img.style.height = prevImgHeight
          return
        }
        const finalWidth = Math.max(100, Math.min(maxWidth, Math.round(currentWidth)))
        const widget = wrap.__imageWidget
        if (widget) {
          updateImage(`${finalWidth}px`, widget.align)
        }
      }

      window.addEventListener('mousemove', onMouseMove)
      window.addEventListener('mouseup', onMouseUp)
      window.addEventListener('blur', onMouseUp)
    }

    body.appendChild(sizeBadge)
    card.appendChild(body)
    card.appendChild(handle)
    wrap.appendChild(card)

    if (caption) {
      wrap.appendChild(caption)
    }

    // Subtle click-to-write-below hit zone for standalone images (identical across Left, Center, Right)
    if (this.isStandaloneLine) {
      const belowZone = document.createElement('div')
      belowZone.className = 'image-widget-below-zone'
      belowZone.setAttribute('data-lumina-tooltip', 'Click to write below this image')
      belowZone.addEventListener('mousedown', (e) => {
        e.preventDefault()
        e.stopPropagation()
        if (view.state.readOnly) return
        const found = locateImageMatch()
        if (!found) return
        const doc = view.state.doc
        const imgLine = doc.lineAt(found.from)
        const nextLineNum = imgLine.number + 1
        if (nextLineNum <= doc.lines && doc.line(nextLineNum).text.trim() === '') {
          const nextLine = doc.line(nextLineNum)
          view.dispatch({ selection: { anchor: nextLine.from } })
        } else {
          view.dispatch({
            changes: { from: imgLine.to, to: imgLine.to, insert: '\n' },
            selection: { anchor: imgLine.to + 1 }
          })
        }
        view.focus()
      })
      wrap.appendChild(belowZone)
    }

    return wrap
  }

  createBtn(
    content: string | Node,
    title: string,
    onClick?: (e: MouseEvent) => void
  ): HTMLButtonElement {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'image-widget-btn'
    if (title) {
      btn.setAttribute('data-lumina-tooltip', title)
      btn.setAttribute('aria-label', title)
    }

    if (typeof content === 'string' && !content.startsWith('<')) {
      btn.innerText = content
      btn.style.fontSize = '11px'
      btn.style.fontWeight = '600'
    } else {
      btn.appendChild(typeof content === 'string' ? createIcon(content)! : content)
    }

    btn.onmousedown = (e) => {
      e.preventDefault()
      e.stopPropagation()
    }
    btn.onclick = (e) => {
      e.preventDefault()
      e.stopPropagation()
      if (onClick) onClick(e)
    }

    return btn
  }

  ignoreEvent(): boolean {
    return true
  }
}

function loadGroupedCarouselGroups(): Set<string> {
  try {
    const raw = useSettingsStore.getState().settings.groupedCarouselGroups
    return Array.isArray(raw) ? new Set(raw.filter((k) => typeof k === 'string')) : new Set()
  } catch {
    return new Set()
  }
}

function saveGroupedCarouselGroups(groups: Set<string>): void {
  try {
    const list = Array.from(groups)
    void useSettingsStore.getState().updateSetting('groupedCarouselGroups', list)
  } catch {
    // Ignore persistence errors in headless tests
  }
}

const toggleCarouselGroupEffect = StateEffect.define<string>()
const ensureGroupedCarouselGroupEffect = StateEffect.define<string>()
const clearGroupedCarouselGroupEffect = StateEffect.define<string>()
const syncGroupedCarouselGroupsEffect = StateEffect.define<string[]>()
const openImageSourceEffect = StateEffect.define<{ from: number; to: number }>()
const closeImageSourceEffect = StateEffect.define<null>()

const imageSourceLineDeco = Decoration.line({ class: 'cm-image-source-line' })

class ImageSourceBarWidget extends WidgetType {
  readonly labelText: string

  constructor(labelText = 'Images Source') {
    super()
    this.labelText = labelText
  }

  eq(other: ImageSourceBarWidget): boolean {
    return other.labelText === this.labelText
  }

  toDOM(view: EditorView): HTMLElement {
    const bar = document.createElement('div')
    bar.className = 'cm-image-source-bar'
    bar.setAttribute('contenteditable', 'false')

    const label = document.createElement('span')
    label.className = 'cm-image-source-hint'
    label.textContent = this.labelText
    bar.appendChild(label)

    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'cm-image-source-done-btn'
    btn.textContent = 'Preview'
    btn.setAttribute('data-lumina-tooltip', 'Return to image preview (Esc)')
    btn.setAttribute('aria-label', 'Return to image preview (Esc)')
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault()
      e.stopPropagation()
    })
    btn.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      view.dispatch({ effects: closeImageSourceEffect.of(null) })
    })
    bar.addEventListener('mousedown', (e) => {
      if ((e.target as HTMLElement | null)?.closest('button')) return
      e.preventDefault()
      e.stopPropagation()
      const range = view.state.field(imageSourceRangeField, false)
      if (range) {
        const pos = Math.min(Math.max(0, range.from), view.state.doc.length)
        view.dispatch({ selection: { anchor: pos }, scrollIntoView: false })
        view.focus()
      }
    })
    bar.appendChild(btn)
    return bar
  }

  ignoreEvent(): boolean {
    return true
  }
}

const imageSourceRangeField = StateField.define<{ from: number; to: number } | null>({
  create: () => null,
  update(prev, tr) {
    let next = prev

    if (next && tr.docChanged) {
      const docLen = tr.state.doc.length
      const mappedFrom = Math.max(0, Math.min(docLen, tr.changes.mapPos(next.from, -1)))
      const mappedTo = Math.max(mappedFrom, Math.min(docLen, tr.changes.mapPos(next.to, 1)))
      next = { from: mappedFrom, to: mappedTo }
    }

    for (const effect of tr.effects) {
      if (effect.is(openImageSourceEffect)) {
        next = effect.value
      } else if (effect.is(closeImageSourceEffect)) {
        next = null
      }
    }

    // Stays in explicit Source mode until the user clicks "Preview" (or presses Escape),
    // or until the entire source range is deleted from the document.
    if (next && tr.docChanged && next.from >= tr.state.doc.length && next.to >= tr.state.doc.length) {
      next = null
    }

    return next
  }
})

export function getImageSourceRange(state: EditorState): { from: number; to: number } | null {
  return state.field(imageSourceRangeField, false) ?? null
}

export function isPosInImageSource(state: EditorState, pos: number): boolean {
  const range = state.field(imageSourceRangeField, false)
  return Boolean(range && pos >= range.from && pos <= range.to)
}

function openImageGroupSource(view: EditorView, from: number, to: number): void {
  const doc = view.state.doc
  const safeFrom = Math.min(Math.max(0, from), doc.length)
  const safeTo = Math.min(Math.max(safeFrom, to), doc.length)
  const startLine = doc.lineAt(safeFrom)
  const endLine = doc.lineAt(safeTo)

  // Toggle back to Preview if this exact range is already open in Source mode
  const current = view.state.field(imageSourceRangeField, false)
  if (current && startLine.from <= current.to && endLine.to >= current.from) {
    view.dispatch({ effects: closeImageSourceEffect.of(null), scrollIntoView: false })
    return
  }

  // If the group is currently a cramped same-line row (`![a](u1) ![b](u2) ...`),
  // cleanly format it into a multi-line ```images N block (just like ```links,
  // one image per line with no bullet points) so Source mode is always readable.
  if (startLine.number === endLine.number) {
    const slides = parseImageOnlyLine(startLine.from, startLine.text)
    if (slides && slides.length >= 2) {
      const cols = Math.min(4, Math.max(2, slides.length))
      const formatted = `\`\`\`images ${cols}\n${slides.map((s) => buildSlideMarkdown(s)).join('\n')}\n\`\`\``
      const newTo = startLine.from + formatted.length
      view.dispatch({
        changes: { from: startLine.from, to: startLine.to, insert: formatted },
        effects: openImageSourceEffect.of({ from: startLine.from, to: newTo }),
        selection: { anchor: startLine.from },
        scrollIntoView: false
      })
      view.focus()
      return
    }
  }

  view.dispatch({
    effects: openImageSourceEffect.of({ from: startLine.from, to: endLine.to }),
    selection: { anchor: startLine.from },
    scrollIntoView: false
  })
  view.focus()
}

function buildPreserveSeparatedEffects(
  state: EditorState,
  delFrom: number,
  delTo: number,
  oldKey: string | null | undefined
): StateEffect<string>[] {
  if (!oldKey) return []
  const grouped = state.field(groupedCarouselGroupsField, false)
  if (!grouped?.has(oldKey)) return []

  const doc = state.doc
  const totalLines = doc.lines
  const anchorLine = doc.lineAt(Math.min(Math.max(0, delFrom), doc.length))

  // Expand up/down across consecutive image-only / blank lines
  let start = anchorLine.number
  while (start > 1) {
    const txt = doc.line(start - 1).text
    if (txt.trim() === '' || parseImageOnlyLine(doc.line(start - 1).from, txt)) {
      start -= 1
    } else {
      break
    }
  }
  let end = anchorLine.number
  while (end < totalLines) {
    const txt = doc.line(end + 1).text
    if (txt.trim() === '' || parseImageOnlyLine(doc.line(end + 1).from, txt)) {
      end += 1
    } else {
      break
    }
  }

  const remaining: CarouselSlide[] = []
  for (let n = start; n <= end; n++) {
    const line = doc.line(n)
    const slides = parseImageOnlyLine(line.from, line.text)
    if (!slides) continue
    for (const s of slides) {
      // Skip any slide overlapping the deleted range
      if (s.from < delTo && s.to > delFrom) continue
      remaining.push(s)
    }
  }

  if (remaining.length < 2) return []
  const newKey = buildGroupKey(remaining)
  carryOverCarouselAlignment(oldKey, newKey)
  if (newKey === oldKey || grouped.has(newKey)) return []
  return [ensureGroupedCarouselGroupEffect.of(newKey)]
}

const groupedCarouselGroupsField = StateField.define<Set<string>>({
  create: () => loadGroupedCarouselGroups(),
  update(prev, tr) {
    let next = prev
    let changed = false
    for (const effect of tr.effects) {
      if (effect.is(toggleCarouselGroupEffect)) {
        next = new Set(next)
        if (next.has(effect.value)) {
          next.delete(effect.value)
        } else {
          next.add(effect.value)
        }
        changed = true
      } else if (effect.is(ensureGroupedCarouselGroupEffect)) {
        if (!next.has(effect.value)) {
          next = new Set(next)
          next.add(effect.value)
          changed = true
        }
      } else if (effect.is(clearGroupedCarouselGroupEffect)) {
        if (next.has(effect.value)) {
          next = new Set(next)
          next.delete(effect.value)
          changed = true
        }
      } else if (effect.is(syncGroupedCarouselGroupsEffect)) {
        const incoming = new Set(effect.value.filter((k) => typeof k === 'string'))
        if (
          incoming.size !== next.size ||
          Array.from(incoming).some((k) => !next.has(k))
        ) {
          return incoming
        }
      }
    }
    if (changed) saveGroupedCarouselGroups(next)
    return next
  }
})

function loadCarouselAlignment(groupKey: string): 'left' | 'center' | 'right' | undefined {
  try {
    const map = useSettingsStore.getState().settings.carouselAlignments
    const val = map?.[groupKey]
    return val === 'left' || val === 'right' || val === 'center' ? val : undefined
  } catch {
    return undefined
  }
}

function carryOverCarouselAlignment(oldKey: string, newKey: string): void {
  if (!oldKey || !newKey || oldKey === newKey) return
  try {
    const prev = useSettingsStore.getState().settings.carouselAlignments || {}
    const existing = prev[oldKey]
    if (existing === 'left' || existing === 'right' || existing === 'center') {
      if (prev[newKey] !== existing) {
        void useSettingsStore.getState().updateSetting('carouselAlignments', {
          ...prev,
          [newKey]: existing
        })
      }
    }
  } catch {
    // Ignore persistence errors in headless tests
  }
}

function saveCarouselAlignment(groupKey: string, align: 'left' | 'center' | 'right'): void {
  try {
    const prev = useSettingsStore.getState().settings.carouselAlignments || {}
    void useSettingsStore.getState().updateSetting('carouselAlignments', {
      ...prev,
      [groupKey]: align
    })
  } catch {
    // Ignore persistence errors in headless tests
  }
}

function switchGroupToColumns(view: EditorView, slides: CarouselSlide[]): void {
  if (slides.length < 2) return
  const doc = view.state.doc
  const firstLine = doc.lineAt(Math.min(Math.max(0, slides[0].from), doc.length))
  const lastLine = doc.lineAt(Math.min(Math.max(0, slides[slides.length - 1].to), doc.length))
  const scroller = getEditorScroller(view)
  const savedScrollTop = scroller.scrollTop
  const cols = Math.min(4, Math.max(2, slides.length))
  // Store column layout as a clean ```images N block so every image stays on its own
  // sequential line when inspecting Source mode (instead of one cramped plain-text line).
  const fencedBlock = `\`\`\`images ${cols}\n${slides.map((s) => buildSlideMarkdown(s)).join('\n')}\n\`\`\``
  view.dispatch({
    changes: { from: firstLine.from, to: lastLine.to, insert: fencedBlock },
    scrollIntoView: false
  })
  lockScrollDuringMeasure(view, scroller, savedScrollTop)
}

function switchGridToLines(
  view: EditorView,
  slides: CarouselSlide[],
  groupKey: string,
  separate: boolean
): void {
  if (slides.length < 2) return
  const doc = view.state.doc
  const firstLine = doc.lineAt(Math.min(Math.max(0, slides[0].from), doc.length))
  const lastLine = doc.lineAt(Math.min(Math.max(0, slides[slides.length - 1].to), doc.length))
  const scroller = getEditorScroller(view)
  const savedScrollTop = scroller.scrollTop
  const multiLine = slides.map((s) => buildSlideMarkdown(s)).join('\n')
  view.dispatch({
    changes: { from: firstLine.from, to: lastLine.to, insert: multiLine },
    effects: separate
      ? clearGroupedCarouselGroupEffect.of(groupKey)
      : ensureGroupedCarouselGroupEffect.of(groupKey),
    scrollIntoView: false
  })
  lockScrollDuringMeasure(view, scroller, savedScrollTop)
}

const CAROUSEL_HELPERS = {
  isDirectImageUrl,
  resolveLocalAssetUrl,
  getCachedAssetUrl,
  getAlignment: loadCarouselAlignment,
  setAlignment: saveCarouselAlignment,
  onSwitchToColumns: switchGroupToColumns,
  onEditSource: openImageGroupSource,
  onMutateCarouselGroup: (
    view: EditorView,
    change:
      | { from: number; to: number; insert: string }
      | Array<{ from: number; to: number; insert: string }>,
    oldKey: string | string[],
    nextKey: string | null,
    selectionAnchor?: number
  ) => {
    const scroller = getEditorScroller(view)
    const savedScrollTop = scroller.scrollTop
    const oldKeys = Array.isArray(oldKey) ? oldKey : [oldKey]
    const effects: StateEffect<unknown>[] = oldKeys
      .filter(Boolean)
      .map((k) => clearGroupedCarouselGroupEffect.of(k))
    if (nextKey) {
      effects.push(ensureGroupedCarouselGroupEffect.of(nextKey))
    }
    view.dispatch({
      changes: change,
      ...(selectionAnchor !== undefined ? { selection: { anchor: selectionAnchor } } : {}),
      effects,
      scrollIntoView: false
    })
    lockScrollDuringMeasure(view, scroller, savedScrollTop)
  }
}

function buildDecorations(state: EditorState): DecorationSet {
  const widgets: any[] = []
  const selection = state.selection.main
  const totalLines = state.doc.lines
  const grouped = state.field(groupedCarouselGroupsField, false)
  const activeSourceRange = state.field(imageSourceRangeField, false)

  const isGroupInSourceMode = (from: number, to: number): boolean =>
    Boolean(activeSourceRange && from <= activeSourceRange.to && to >= activeSourceRange.from)

  const addUnifiedSourceChrome = (
    startLineNo: number,
    endLineNo: number,
    labelText: string,
    livePreviewWidget: WidgetType
  ) => {
    const startLine = state.doc.line(startLineNo)
    const endLine = state.doc.line(endLineNo)
    widgets.push(
      Decoration.widget({
        widget: new ImageSourceBarWidget(labelText),
        block: true,
        side: -1
      }).range(startLine.from)
    )
    for (let ln = startLineNo; ln <= endLineNo; ln++) {
      widgets.push(imageSourceLineDeco.range(state.doc.line(ln).from))
    }
    widgets.push(
      Decoration.widget({
        widget: livePreviewWidget,
        block: true,
        side: 1
      }).range(endLine.to)
    )
  }

  let i = 1
  while (i <= totalLines) {
    const line = state.doc.line(i)
    const text = line.text

    // 0. Fenced ```images [2|3|4] or ```gallery [2|3|4] block (matching ```links)
    const fenceHeader = parseImageFenceHeader(text)
    if (fenceHeader.isOpen) {
      let endLineNum = -1
      const fenceSlides: CarouselSlide[] = []
      for (let k = i + 1; k <= totalLines; k++) {
        const inner = state.doc.line(k)
        if (IMAGES_FENCE_CLOSE_RE.test(inner.text.trim())) {
          endLineNum = k
          break
        }
        const parsed = parseImageFenceLine(inner.from, inner.text)
        if (parsed) {
          fenceSlides.push(...parsed)
        }
      }
      if (endLineNum !== -1) {
        const endLine = state.doc.line(endLineNum)
        const blockFrom = line.from
        const blockTo = endLine.to
        const cursorInside = selection.from < blockTo && selection.to > blockFrom
        const inExplicitSource = isGroupInSourceMode(blockFrom, blockTo)
        const inSource = fenceSlides.length === 0 ? inExplicitSource || cursorInside : inExplicitSource
        const groupKey = `fence:${blockFrom}:${buildGroupKey(fenceSlides)}`
        const fenceInfo = {
          openLine: text.trim(),
          from: blockFrom,
          to: blockTo,
          explicitCols: fenceHeader.explicitCols
        }
        const gridWidget = new ImageGridWidget(
          fenceSlides,
          {
            ...CAROUSEL_HELPERS,
            onSwitchToCarousel: (view, slides) => {
              const doc = view.state.doc
              const scroller = getEditorScroller(view)
              const savedScrollTop = scroller.scrollTop
              const multiLine = slides.map((s) => buildSlideMarkdown(s)).join('\n')
              view.dispatch({
                changes: {
                  from: Math.min(blockFrom, doc.length),
                  to: Math.min(blockTo, doc.length),
                  insert: multiLine
                },
                effects: [
                  ensureGroupedCarouselGroupEffect.of(buildGroupKey(slides)),
                  closeImageSourceEffect.of(null)
                ],
                scrollIntoView: false
              })
              lockScrollDuringMeasure(view, scroller, savedScrollTop)
            },
            onSwitchToStack: (view, slides) => {
              const doc = view.state.doc
              const scroller = getEditorScroller(view)
              const savedScrollTop = scroller.scrollTop
              const multiLine = slides.map((s) => buildSlideMarkdown(s)).join('\n')
              view.dispatch({
                changes: {
                  from: Math.min(blockFrom, doc.length),
                  to: Math.min(blockTo, doc.length),
                  insert: multiLine
                },
                effects: [
                  clearGroupedCarouselGroupEffect.of(buildGroupKey(slides)),
                  closeImageSourceEffect.of(null)
                ],
                scrollIntoView: false
              })
              lockScrollDuringMeasure(view, scroller, savedScrollTop)
            }
          },
          groupKey,
          fenceInfo
        )
        // Obsidian / ```links standard:
        // - Empty ```images blocks NEVER hide their ```images ... ``` source lines behind a replace widget.
        //   Keep the markdown fence visible & directly editable, with the dropzone below only while cursor is inside.
        // - Once 1+ images exist, collapse into the rendered grid when cursor leaves, or show Source + live Preview when editing.
        if (fenceSlides.length === 0) {
          widgets.push(
            Decoration.widget({
              widget: new ImageSourceBarWidget('Images Grid Source'),
              block: true,
              side: -1
            }).range(line.from)
          )
          for (let ln = i; ln <= endLineNum; ln++) {
            widgets.push(imageSourceLineDeco.range(state.doc.line(ln).from))
          }
          if (inSource) {
            widgets.push(
              Decoration.widget({
                widget: gridWidget,
                block: true,
                side: 1
              }).range(endLine.to)
            )
          }
        } else if (inSource) {
          addUnifiedSourceChrome(i, endLineNum, 'Images Grid Source', gridWidget)
        } else {
          widgets.push(
            Decoration.replace({
              widget: gridWidget,
              block: true,
              inclusive: false
            }).range(blockFrom, blockTo)
          )
        }
        i = endLineNum + 1
        continue
      }
    }

    if (!lineHasImageSyntax(text)) {
      i++
      continue
    }

    // Group 2+ images on the same line OR across consecutive image-only lines
    // into one album. Check tightly adjacent lines first so a newly grouped pair
    // (e.g. drag-to-group) is never swallowed by ungrouped images separated by blank lines.
    const firstLineSlides = parseImageOnlyLine(line.from, text)
    if (firstLineSlides) {
      const group: CarouselSlide[] = [...firstLineSlides]
      let cursorLine = i + 1
      let lastSlideLine = i

      // Pass 1: tightly adjacent image-only lines (no blank lines between them)
      while (cursorLine <= totalLines) {
        if (group.length >= 2 && grouped?.has(buildGroupKey(group))) {
          break
        }
        const nextLine = state.doc.line(cursorLine)
        const nextSlides = parseImageOnlyLine(nextLine.from, nextLine.text)
        if (nextSlides) {
          group.push(...nextSlides)
          lastSlideLine = cursorLine
          cursorLine++
        } else {
          break
        }
      }

      // Pass 2: if not already an opted-in tight carousel, look past blank lines
      // UNLESS the images after the blank line form their own opted-in tight carousel
      if (!(group.length >= 2 && grouped?.has(buildGroupKey(group)))) {
        while (cursorLine <= totalLines) {
          if (group.length >= 2 && grouped?.has(buildGroupKey(group))) {
            break
          }
          const nextLine = state.doc.line(cursorLine)
          if (nextLine.text.trim() === '') {
            cursorLine++
            continue
          }
          const nextSlides = parseImageOnlyLine(nextLine.from, nextLine.text)
          if (!nextSlides) break
          // Peek ahead: if `cursorLine` starts its own opted-in tight carousel, stop before it
          const peekGroup: CarouselSlide[] = [...nextSlides]
          let peekLine = cursorLine + 1
          while (peekLine <= totalLines) {
            const pLine = state.doc.line(peekLine)
            const pSlides = parseImageOnlyLine(pLine.from, pLine.text)
            if (!pSlides) break
            peekGroup.push(...pSlides)
            peekLine++
            if (grouped?.has(buildGroupKey(peekGroup))) break
          }
          if (peekGroup.length >= 2 && grouped?.has(buildGroupKey(peekGroup))) {
            break
          }
          group.push(...nextSlides)
          lastSlideLine = cursorLine
          cursorLine++
        }
      }

      if (group.length >= 2) {
        const groupKey = buildGroupKey(group)
        const isOptedInCarousel = grouped?.has(groupKey) === true
        const startLine = state.doc.line(i)
        const endLine = state.doc.line(lastSlideLine)
        const groupFrom = startLine.from
        const groupTo = endLine.to
        // Strict interior check so ArrowDown/ArrowUp to outer edges never ungroups an opted-in carousel.
        const cursorInside = selection.from < groupTo && selection.to > groupFrom
        const inExplicitSource = isGroupInSourceMode(groupFrom, groupTo)

        const makeCarouselWidget = () =>
          new ImageCarouselWidget(
            group,
            {
              ...CAROUSEL_HELPERS,
              onToggleSeparate: (view, key) => {
                view.dispatch({ effects: clearGroupedCarouselGroupEffect.of(key) })
              }
            },
            groupKey
          )

        if (inExplicitSource && isOptedInCarousel) {
          addUnifiedSourceChrome(i, lastSlideLine, 'Image Album Source', makeCarouselWidget())
          i = lastSlideLine + 1
          continue
        }

        if (isOptedInCarousel) {
          widgets.push(
            Decoration.replace({
              widget: makeCarouselWidget(),
              block: true,
              inclusive: false
            }).range(groupFrom, groupTo)
          )
          i = lastSlideLine + 1
          continue
        }

        // Always advance past the entire group so images 2..N never split into a second carousel
        // when the user is editing slide #1 or viewing them separated.
        for (const slide of group) {
          const intersects = selection.from < slide.to && selection.to > slide.from
          if (intersects) continue
          const slideLine = state.doc.lineAt(slide.from)
          const isStandaloneLine = slideLine.text.trim() === state.doc.sliceString(slide.from, slide.to)
          const widget = new ImageWidget(
            slide.altText,
            slide.url,
            slide.from,
            slide.to - slide.from,
            null,
            isStandaloneLine,
            groupKey
          )
          if (isStandaloneLine) {
            widgets.push(
              Decoration.replace({
                widget,
                block: true,
                inclusive: false
              }).range(slide.from, slide.to)
            )
          } else {
            widgets.push(
              Decoration.replace({ widget, inclusive: false }).range(slide.from, slide.to)
            )
          }
        }
        i = lastSlideLine + 1
        continue
      }
    }

    const regex = /!\[([^\]]*)\]\(([^)]+)\)/g
    let match: RegExpExecArray | null = null
    while ((match = regex.exec(text)) !== null) {
      if (isVideoMediaUrl(match[2])) continue
      const matchFrom = line.from + match.index
      const matchTo = matchFrom + match[0].length

      const intersects = selection.from < matchTo && selection.to > matchFrom
      if (intersects) continue

      const isStandaloneLine = text.trim() === match[0]
      const widget = new ImageWidget(match[1], match[2], matchFrom, match[0].length, null, isStandaloneLine)

      if (isStandaloneLine) {
        widgets.push(
          Decoration.replace({
            widget,
            block: true,
            inclusive: false
          }).range(matchFrom, matchTo)
        )
      } else {
        widgets.push(
          Decoration.replace({
            widget,
            inclusive: false
          }).range(matchFrom, matchTo)
        )
      }
    }
    i++
  }

  return Decoration.set(widgets, true)
}

function lineOrNeighborHasImage(doc: EditorState['doc'], lineNum: number): boolean {
  const from = Math.max(1, lineNum - 1)
  const to = Math.min(doc.lines, lineNum + 1)
  for (let ln = from; ln <= to; ln++) {
    if (lineHasImageSyntax(doc.line(ln).text)) return true
  }
  return false
}

const imageDecorationsField = StateField.define<DecorationSet>({
  create(state: EditorState) {
    return buildDecorations(state)
  },
  update(value, tr) {
    const prevSource = tr.startState.field(imageSourceRangeField, false)
    const nextSource = tr.state.field(imageSourceRangeField, false)
    if (
      tr.docChanged ||
      prevSource !== nextSource ||
      tr.effects.some(
        (e) =>
          e.is(toggleCarouselGroupEffect) ||
          e.is(ensureGroupedCarouselGroupEffect) ||
          e.is(clearGroupedCarouselGroupEffect) ||
          e.is(syncGroupedCarouselGroupsEffect) ||
          e.is(openImageSourceEffect) ||
          e.is(closeImageSourceEffect)
      )
    ) {
      return buildDecorations(tr.state)
    }
    if (tr.selection) {
      const prevLineNum = tr.startState.doc.lineAt(tr.startState.selection.main.head).number
      const nextLineNum = tr.state.doc.lineAt(tr.state.selection.main.head).number
      if (
        lineOrNeighborHasImage(tr.startState.doc, prevLineNum) ||
        lineOrNeighborHasImage(tr.state.doc, nextLineNum)
      ) {
        return buildDecorations(tr.state)
      }
    }
    return value
  },
  provide: (f) => EditorView.decorations.from(f)
})

interface ImageDeletionRange {
  from: number
  to: number
  isStandalone: boolean
}

/**
 * Builds a CodeMirror transaction spec that deletes the given image ranges
 * WITHOUT ever landing the selection cursor onto an adjacent non-empty line
 * (such as a Mermaid block, URL link card, or another image), so untouched
 * blocks never explode into raw markdown source.
 */
function buildSafeImageDeletionSpec(
  state: EditorState,
  rawRanges: ImageDeletionRange[],
  effects: StateEffect<unknown>[] = []
): {
  changes: Array<{ from: number; to: number; insert: string }>
  effects: StateEffect<unknown>[]
  selection?: { anchor: number }
  scrollIntoView: false
} {
  const doc = state.doc
  const sel = state.selection.main
  const sorted = rawRanges.slice().sort((a, b) => a.from - b.from)

  const expanded: Array<{ from: number; to: number }> = []
  let safeAnchor: number | undefined

  for (const r of sorted) {
    let from = r.from
    let to = r.to

    if (r.isStandalone) {
      const fullTo = to < doc.length ? to + 1 : to
      const selTouches = sel.from <= fullTo && sel.to >= from

      if (selTouches) {
        const nextLineIsNonEmpty =
          fullTo < doc.length && doc.lineAt(fullTo).text.trim().length > 0
        if (nextLineIsNonEmpty) {
          // Leave an empty line at `from` so the next line (Mermaid, URL, image)
          // isn't pulled onto the cursor and flipped into raw source mode.
          expanded.push({ from, to })
          safeAnchor = from
          continue
        }
      }

      expanded.push({ from, to: fullTo })
    } else {
      expanded.push({ from, to })
    }
  }

  // Merge overlapping/adjacent ranges
  const merged: Array<{ from: number; to: number }> = []
  for (const r of expanded) {
    const prev = merged[merged.length - 1]
    if (prev && r.from <= prev.to) {
      prev.to = Math.max(prev.to, r.to)
    } else {
      merged.push({ ...r })
    }
  }

  // Remap safeAnchor if earlier deletions shifted it
  if (safeAnchor !== undefined) {
    let shift = 0
    for (const r of merged) {
      if (r.to <= safeAnchor) {
        shift += r.to - r.from
      }
    }
    safeAnchor = Math.max(0, safeAnchor - shift)
  }

  return {
    changes: merged.map((r) => ({ from: r.from, to: r.to, insert: '' })),
    effects,
    ...(safeAnchor !== undefined ? { selection: { anchor: safeAnchor } } : {}),
    scrollIntoView: false
  }
}

function findDeletedAssetRanges(
  doc: EditorState['doc'],
  matcher: (normUrl: string) => boolean
): ImageDeletionRange[] {
  const rawRanges: ImageDeletionRange[] = []
  const regex = /!\[([^\]]*)\]\(([^)]+)\)/g
  let lineNum = 1
  while (lineNum <= doc.lines) {
    const line = doc.line(lineNum)

    // Handle ```images / ```gallery fences cleanly (including bare asset paths and empty-fence cleanup)
    if (parseImageFenceHeader(line.text).isOpen) {
      let endLineNum = -1
      for (let k = lineNum + 1; k <= doc.lines; k++) {
        if (IMAGES_FENCE_CLOSE_RE.test(doc.line(k).text.trim())) {
          endLineNum = k
          break
        }
      }
      if (endLineNum !== -1) {
        const innerRanges: ImageDeletionRange[] = []
        let remainingSlides = 0
        for (let k = lineNum + 1; k < endLineNum; k++) {
          const inner = doc.line(k)
          const parsed = parseImageFenceLine(inner.from, inner.text)
          if (!parsed || parsed.length === 0) continue
          const matchedSlides = parsed.filter((s) => matcher(normalizeAssetKey(s.url)))
          remainingSlides += parsed.length - matchedSlides.length
          if (matchedSlides.length === 0) continue
          if (matchedSlides.length === parsed.length) {
            innerRanges.push({ from: inner.from, to: inner.to, isStandalone: true })
          } else {
            for (const s of matchedSlides) {
              innerRanges.push({ from: s.from, to: s.to, isStandalone: false })
            }
          }
        }
        if (innerRanges.length > 0) {
          if (remainingSlides === 0) {
            // Every image in this ```images block was deleted — remove the whole fence cleanly
            rawRanges.push({
              from: line.from,
              to: doc.line(endLineNum).to,
              isStandalone: true
            })
          } else {
            rawRanges.push(...innerRanges)
          }
        }
        lineNum = endLineNum + 1
        continue
      }
    }

    if (!lineHasImageSyntax(line.text)) {
      lineNum++
      continue
    }
    regex.lastIndex = 0
    let m: RegExpExecArray | null = null
    while ((m = regex.exec(line.text)) !== null) {
      if (!matcher(normalizeAssetKey(m[2]))) continue
      const matchFrom = line.from + m.index
      const matchTo = matchFrom + m[0].length
      if (line.text.trim() === m[0]) {
        rawRanges.push({ from: line.from, to: line.to, isStandalone: true })
      } else {
        rawRanges.push({ from: matchFrom, to: matchTo, isStandalone: false })
      }
    }
    lineNum++
  }
  return rawRanges
}

function buildPreserveSeparatedEffectsForRanges(
  state: EditorState,
  deletedRanges: Array<{ from: number; to: number }>
): StateEffect<string>[] {
  const grouped = state.field(groupedCarouselGroupsField, false)
  if (!grouped || grouped.size === 0 || deletedRanges.length === 0) return []

  const doc = state.doc
  const totalLines = doc.lines
  const effects: StateEffect<string>[] = []
  const seenKeys = new Set<string>()

  let i = 1
  while (i <= totalLines) {
    const line = doc.line(i)
    const firstSlides = parseImageOnlyLine(line.from, line.text)
    if (!firstSlides) {
      i++
      continue
    }
    const group: CarouselSlide[] = [...firstSlides]
    let cursorLine = i + 1
    let lastSlideLine = i
    while (cursorLine <= totalLines) {
      const nextLine = doc.line(cursorLine)
      if (nextLine.text.trim() === '') {
        cursorLine++
        continue
      }
      const nextSlides = parseImageOnlyLine(nextLine.from, nextLine.text)
      if (nextSlides) {
        group.push(...nextSlides)
        lastSlideLine = cursorLine
        cursorLine++
      } else {
        break
      }
    }

    if (group.length >= 2) {
      const oldKey = buildGroupKey(group)
      const remaining = group.filter(
        (s) => !deletedRanges.some((r) => s.from < r.to && s.to > r.from)
      )
      if (remaining.length >= 2 && remaining.length < group.length) {
        const newKey = buildGroupKey(remaining)
        carryOverCarouselAlignment(oldKey, newKey)
        if (grouped.has(oldKey) && newKey !== oldKey && !grouped.has(newKey) && !seenKeys.has(newKey)) {
          seenKeys.add(newKey)
          effects.push(ensureGroupedCarouselGroupEffect.of(newKey))
        }
      }
    }
    i = lastSlideLine + 1
  }

  return effects
}

const assetDeletedSyncPlugin = ViewPlugin.fromClass(
  class {
    private readonly view: EditorView
    private readonly onAssetDeleted: (e: Event) => void
    private readonly onAssetsReconcile: (e: Event) => void
    constructor(view: EditorView) {
      this.view = view
      const applyRemoval = (matcher: (normUrl: string) => boolean, singleNormPath?: string) => {
        const scroller = getEditorScroller(view)
        const savedScrollTop = scroller.scrollTop

        if (!view.state.readOnly) {
          const ranges = findDeletedAssetRanges(view.state.doc, matcher)
          if (ranges.length > 0) {
            const effects = buildPreserveSeparatedEffectsForRanges(view.state, ranges)
            const spec = buildSafeImageDeletionSpec(view.state, ranges, effects)
            view.dispatch(spec)
            lockScrollDuringMeasure(view, scroller, savedScrollTop)
            return
          }
        }

        if (!singleNormPath) return
        let touched = false
        const widgets = view.dom.querySelectorAll('.cm-image-widget-wrapper')
        widgets.forEach((el) => {
          const host = el as HTMLElement & { __markImageMissing?: () => void }
          if (host.dataset.assetKey === singleNormPath && typeof host.__markImageMissing === 'function') {
            host.__markImageMissing()
            touched = true
          }
        })

        const carousels = view.dom.querySelectorAll('.cm-image-carousel-wrapper')
        carousels.forEach((el) => {
          const host = el as HTMLElement & { __onAssetDeleted?: (path: string) => void }
          if (typeof host.__onAssetDeleted === 'function') {
            host.__onAssetDeleted(singleNormPath)
            touched = true
          }
        })

        if (touched) {
          scroller.scrollTop = savedScrollTop
          requestAnimationFrame(() => {
            scroller.scrollTop = savedScrollTop
          })
        }
      }

      this.onAssetDeleted = (e: Event) => {
        const deletedPath = (e as CustomEvent<{ path?: string }>)?.detail?.path
        if (!deletedPath) return
        const normDeleted = normalizeAssetKey(deletedPath)
        applyRemoval((normUrl) => normUrl === normDeleted, normDeleted)
      }

      this.onAssetsReconcile = (e: Event) => {
        const list = (e as CustomEvent<{ existingAssets?: string[] }>)?.detail?.existingAssets
        if (!Array.isArray(list)) return
        const existingSet = new Set(list.map((p) => normalizeAssetKey(p)))
        applyRemoval((normUrl) => isManagedWorkspaceAsset(normUrl) && !existingSet.has(normUrl))
      }

      this.onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape' && view.state.field(imageSourceRangeField, false)) {
          e.preventDefault()
          view.dispatch({ effects: closeImageSourceEffect.of(null) })
        }
      }

      this.onInsertImage = (e: Event) => {
        if (view.state.readOnly) return
        // Only handle if this view is visible in the DOM
        if (!view.dom.isConnected || view.dom.offsetParent === null) return
        const detail = (
          e as CustomEvent<{
            relPath?: string
            alt?: string
            clientX?: number
            clientY?: number
          }>
        )?.detail
        if (!detail?.relPath) return
        const md = `![${detail.alt || 'Image'}](${encodeMarkdownImageUrl(detail.relPath)})`
        const doc = view.state.doc
        let insertPos = view.state.selection.main.head
        if (typeof detail.clientX === 'number' && typeof detail.clientY === 'number') {
          const rect = view.dom.getBoundingClientRect()
          if (
            detail.clientX < rect.left ||
            detail.clientX > rect.right ||
            detail.clientY < rect.top ||
            detail.clientY > rect.bottom
          ) {
            return
          }
          const coordsPos = view.posAtCoords({ x: detail.clientX, y: detail.clientY })
          if (coordsPos !== null) {
            insertPos = coordsPos
          } else {
            // Dropped in blank area below the last line (or empty note) -> append at end of doc
            const contentRect = view.contentDOM.getBoundingClientRect()
            insertPos = detail.clientY >= contentRect.bottom ? doc.length : 0
          }
        }
        insertPos = Math.max(0, Math.min(insertPos, doc.length))
        let line = doc.lineAt(insertPos)
        // If cursor sits inside a ```images fence, step cleanly below its closing fence
        // so clicking a sidebar image inserts underneath without disturbing the grouped block.
        for (let ln = line.number; ln >= Math.max(1, line.number - 40); ln--) {
          const t = doc.line(ln).text.trim()
          if (IMAGES_FENCE_OPEN_RE.test(t)) {
            for (let k = ln + 1; k <= doc.lines; k++) {
              if (IMAGES_FENCE_CLOSE_RE.test(doc.line(k).text.trim())) {
                if (line.number <= k) {
                  line = doc.line(k)
                  insertPos = line.to
                }
                break
              }
            }
            break
          }
          if (ln < line.number && IMAGES_FENCE_CLOSE_RE.test(t)) break
        }
        const scroller = getEditorScroller(view)
        const savedScrollTop = scroller.scrollTop
        const needsLeadingNewline = line.text.trim().length > 0 && insertPos > line.from
        const needsTrailingNewline = insertPos < line.to && doc.sliceString(insertPos, line.to).trim().length > 0
        const snippet = `${needsLeadingNewline ? '\n' : ''}${md}\n${needsTrailingNewline ? '\n' : ''}`
        view.dispatch({
          changes: { from: insertPos, to: insertPos, insert: snippet },
          selection: { anchor: insertPos + snippet.length },
          scrollIntoView: false
        })
        view.focus()
        lockScrollDuringMeasure(view, scroller, savedScrollTop)
      }

      if (typeof window !== 'undefined') {
        window.addEventListener(ASSET_DELETED_EVENT, this.onAssetDeleted)
        window.addEventListener(ASSETS_RECONCILE_EVENT, this.onAssetsReconcile)
        window.addEventListener('lumina-insert-image', this.onInsertImage)
      }
      view.contentDOM.addEventListener('keydown', this.onKeyDown)

      // Hydrate grouped carousel keys if SettingStore finishes loading after EditorState.create(),
      // and keep split editor panes in sync when groups change.
      let lastGroupsRef = useSettingsStore.getState().settings.groupedCarouselGroups
      this.unsubscribeGroups = useSettingsStore.subscribe((state) => {
        const nextGroups = state.settings.groupedCarouselGroups
        if (nextGroups === lastGroupsRef) return
        lastGroupsRef = nextGroups
        const arr = Array.isArray(nextGroups) ? nextGroups : []
        const current = view.state.field(groupedCarouselGroupsField, false)
        if (
          !current ||
          current.size !== arr.length ||
          arr.some((k) => !current.has(k))
        ) {
          view.dispatch({
            effects: syncGroupedCarouselGroupsEffect.of(arr),
            scrollIntoView: false
          })
        }
      })
    }

    private readonly onKeyDown: (e: KeyboardEvent) => void
    private readonly onInsertImage: (e: Event) => void
    private readonly unsubscribeGroups: () => void

    destroy() {
      this.unsubscribeGroups?.()
      if (typeof window !== 'undefined') {
        window.removeEventListener(ASSET_DELETED_EVENT, this.onAssetDeleted)
        window.removeEventListener(ASSETS_RECONCILE_EVENT, this.onAssetsReconcile)
        window.removeEventListener('lumina-insert-image', this.onInsertImage)
      }
      this.view.contentDOM.removeEventListener('keydown', this.onKeyDown)
    }
  }
)

const imageFenceAutoCloseKeymap = Prec.high(
  keymap.of([
    {
      key: 'Enter',
      run(view) {
        const sel = view.state.selection.main
        if (!sel.empty) return false
        const doc = view.state.doc
        const line = doc.lineAt(sel.head)
        if (sel.head !== line.to) return false
        if (!IMAGES_FENCE_OPEN_RE.test(line.text.trim())) return false
        // Only auto-close if there isn't already a closing fence right below
        for (let k = line.number + 1; k <= Math.min(doc.lines, line.number + 20); k++) {
          const t = doc.line(k).text.trim()
          if (IMAGES_FENCE_CLOSE_RE.test(t)) return false
          if (IMAGES_FENCE_OPEN_RE.test(t)) break
        }
        const insert = '\n\n```'
        const blockTo = line.to + insert.length
        view.dispatch({
          changes: { from: line.to, to: line.to, insert },
          selection: { anchor: line.to + 1 },
          effects: openImageSourceEffect.of({ from: line.from, to: blockTo })
        })
        return true
      }
    },
    {
      key: 'Backspace',
      run(view) {
        const sel = view.state.selection.main
        const doc = view.state.doc

        // Case 3: Selection covers the opening fence line (or its ``` prefix) of an empty fence
        if (!sel.empty) {
          const startLine = doc.lineAt(sel.from)
          const endLine = doc.lineAt(sel.to)
          if (
            startLine.number === endLine.number &&
            ANY_FENCE_OPEN_RE.test(startLine.text.trim()) &&
            sel.from <= startLine.from + 3
          ) {
            const closeLineNo = findEmptyClosingFenceLine(doc, startLine.number)
            if (closeLineNo !== -1) {
              const closeLine = doc.line(closeLineNo)
              view.dispatch({
                changes: { from: startLine.from, to: closeLine.to, insert: '' },
                selection: { anchor: startLine.from },
                effects: closeImageSourceEffect.of(null)
              })
              return true
            }
          }
          return false
        }

        const curLine = doc.lineAt(sel.head)

        // Case 1: Cursor is on an empty line inside an empty fence (```[lang]\n|\n```)
        if (curLine.text.trim() === '' && curLine.number > 1 && curLine.number < doc.lines) {
          const openLineNo = findEmptyOpeningFenceLine(doc, curLine.number)
          const closeLineNo = findEmptyClosingFenceLine(doc, curLine.number)
          if (openLineNo !== -1 && closeLineNo !== -1) {
            const openLine = doc.line(openLineNo)
            const closeLine = doc.line(closeLineNo)
            view.dispatch({
              changes: { from: openLine.from, to: closeLine.to, insert: '' },
              selection: { anchor: openLine.from },
              effects: closeImageSourceEffect.of(null)
            })
            return true
          }
        }

        // Case 2: Cursor is breaking the opening ``` (e.g. ```| after backspacing "images") of an empty fence
        if (
          ANY_FENCE_OPEN_RE.test(curLine.text.trim()) &&
          sel.head > curLine.from &&
          sel.head <= curLine.from + 3
        ) {
          const closeLineNo = findEmptyClosingFenceLine(doc, curLine.number)
          if (closeLineNo !== -1) {
            const closeLine = doc.line(closeLineNo)
            view.dispatch({
              changes: { from: curLine.from, to: closeLine.to, insert: '' },
              selection: { anchor: curLine.from },
              effects: closeImageSourceEffect.of(null)
            })
            return true
          }
        }

        // Case 4: Cursor is breaking the closing ``` of an empty fence
        if (
          IMAGES_FENCE_CLOSE_RE.test(curLine.text.trim()) &&
          sel.head > curLine.from &&
          sel.head <= curLine.from + 3
        ) {
          const openLineNo = findEmptyOpeningFenceLine(doc, curLine.number)
          if (openLineNo !== -1) {
            const openLine = doc.line(openLineNo)
            view.dispatch({
              changes: { from: openLine.from, to: curLine.to, insert: '' },
              selection: { anchor: openLine.from },
              effects: closeImageSourceEffect.of(null)
            })
            return true
          }
        }

        return false
      }
    }
  ])
)

export const imageWidgetExtension = [
  groupedCarouselGroupsField,
  imageSourceRangeField,
  imageDecorationsField,
  imageFenceAutoCloseKeymap,
  assetDeletedSyncPlugin
]

export default imageWidgetExtension
