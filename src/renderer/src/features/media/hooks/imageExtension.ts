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

import { WidgetType, EditorView, Decoration, ViewPlugin, type DecorationSet } from '@codemirror/view'
import { StateEffect, StateField, type EditorState } from '@codemirror/state'
import '../css/imageExtension.css'
import { attachLightbox } from '../../../core/mermaid'
import { renderPulseLoaderHtml } from '../../../components/PulseLoader'
import { copyImageToClipboard } from './imageClipboard'
import { createCaptionElement } from './imageCaption'
import { assetResponseToUrl, decodeAssetPath } from '../utils/assetUrl'
import { ImageCarouselWidget, type CarouselSlide } from './imageCarouselWidget'
import { useSettingsStore } from '../../../core/store/SettingStore'

const MAX_RESOLVED_URL_CACHE = 250
const MAX_HEIGHT_CACHE = 400
const FAILED_URL_TTL_MS = 30_000
const MISSING_IMAGE_HEIGHT = 56
const ASSET_DELETED_EVENT = 'lumina-asset-deleted'
const ASSETS_RECONCILE_EVENT = 'lumina-assets-reconcile'
const urlCache = new Map<string, Promise<string | null>>()
const resolvedUrlCache = new Map<string, string>()
const failedUrlCache = new Map<string, number>()
const measuredHeightCache = new Map<string, number>()
const measuredBodyHeightCache = new Map<string, number>()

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
  avif: 'image/avif'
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
  code: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"></polyline><polyline points="8 6 2 12 8 18"></polyline></svg>`,
  copy: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>`,
  check: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>`,
  layers: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="13" height="13" rx="2"/><path d="M8 21h10a3 3 0 0 0 3-3V8"/></svg>`,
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
      return Math.min(420, Math.round(parsedWidth * 0.75))
    }
    return 360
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
    const isFloated = this.align === 'left' || this.align === 'right'
    const isInline = !this.isStandaloneLine || isFloated
    const isBlockWidget = this.isStandaloneLine && !isFloated

    const wrap = document.createElement(isBlockWidget ? 'div' : 'span') as HTMLElement & {
      __imageWidget?: ImageWidget
    }
    wrap.className = [
      'cm-image-widget-wrapper',
      `align-${this.align}`,
      isFloated ? 'is-floated' : '',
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

      view.dispatch({
        changes: { from: actualPos, to: actualPos + currentLen, insert: newText }
      })
    }

    // Floating Hover Toolbar (matches CodeWrapper compact aesthetic)
    const toolbar = document.createElement('span')
    toolbar.className = 'image-widget-toolbar'

    const btnLeft = this.createBtn(icons.left, 'Align left', () =>
      updateImage(undefined, 'left')
    )
    if (this.align === 'left') btnLeft.classList.add('active')

    const btnCenter = this.createBtn(icons.center, 'Center', () =>
      updateImage(undefined, 'center')
    )
    if (this.align === 'center') btnCenter.classList.add('active')

    const btnRight = this.createBtn(icons.right, 'Align right', () =>
      updateImage(undefined, 'right')
    )
    if (this.align === 'right') btnRight.classList.add('active')

    const divider = document.createElement('span')
    divider.className = 'image-widget-toolbar-divider'

    let isSourceMode = false
    const btnSource = this.createBtn(icons.code, 'Edit name / link')

    const btnCopy = this.createBtn(icons.copy, 'Copy image', () => {
      const origHtml = btnCopy.innerHTML
      copyImageToClipboard(this.url, () => {
        btnCopy.innerHTML = icons.check
        btnCopy.style.color = '#4ade80'
        setTimeout(() => {
          btnCopy.innerHTML = origHtml
          btnCopy.style.color = ''
        }, 2000)
      })
    })

    const btnDelete = this.createBtn(icons.trash, 'Delete Image', (e) => {
      e.preventDefault()
      e.stopPropagation()
      if (view.state.readOnly) return

      const scroller = getEditorScroller(view)
      const savedScrollTop = scroller.scrollTop

      if (this.url && !isDirectImageUrl(this.url)) {
        const cleanUrl = decodeAssetPath(this.url)
        if ((window as any).api?.deleteAsset) {
          ;(window as any).api.deleteAsset(cleanUrl)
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
      }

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
        scroller.scrollTop = savedScrollTop
        requestAnimationFrame(() => {
          scroller.scrollTop = savedScrollTop
        })
      }
    })
    btnDelete.classList.add('delete')

    toolbar.appendChild(btnLeft)
    toolbar.appendChild(btnCenter)
    toolbar.appendChild(btnRight)
    toolbar.appendChild(divider)
    if (this.carouselGroupKey) {
      const btnStack = this.createBtn(icons.layers, 'Group as carousel', () => {
        const doc = view.state.doc
        const liveKey = wrap.__imageWidget?.carouselGroupKey || this.carouselGroupKey
        if (!liveKey) return
        const found = locateImageMatch()
        const anchorPos = Math.min(Math.max(0, found ? found.from : this.pos), doc.length)
        const currentLine = doc.lineAt(anchorPos)

        // Expand across the entire consecutive image group (skipping blank lines)
        // so moving the cursor outside guarantees the carousel collapses on the FIRST click
        // regardless of which slide the user clicked or where the cursor was sitting.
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

        const groupFrom = doc.line(startLineNo).from
        const groupTo = doc.line(endLineNo).to
        const sel = view.state.selection.main
        const selInsideGroup = sel.from <= groupTo && sel.to >= groupFrom
        // Prefer staying on an empty boundary without jumping into adjacent text/audio lines
        const safeOutside =
          groupTo < doc.length ? groupTo : groupFrom > 0 ? groupFrom - 1 : 0

        const isCurrentlySeparated = view.state.field(separatedCarouselGroupsField, false)?.has(liveKey) === true
        view.dispatch({
          effects: isCurrentlySeparated ? toggleCarouselGroupEffect.of(liveKey) : [],
          ...(selInsideGroup ? { selection: { anchor: safeOutside } } : {})
        })
        if (view.requestMeasure) view.requestMeasure()
      })
      toolbar.appendChild(btnStack)
    }
    toolbar.appendChild(btnSource)
    toolbar.appendChild(btnCopy)
    toolbar.appendChild(btnDelete)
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
    img.draggable = true
    img.addEventListener('dragstart', (e: DragEvent) => {
      if (!e.dataTransfer) return
      const found = locateImageMatch()
      if (!found) return
      e.dataTransfer.setData('application/x-lumina-image-from', String(found.from))
      e.dataTransfer.setData('application/x-lumina-image-to', String(found.from + found.len))
      e.dataTransfer.effectAllowed = 'move'
    })
    // Allow dropping another separated image onto this image to merge them into an album
    card.addEventListener('dragover', (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('application/x-lumina-image-from')) {
        e.preventDefault()
        e.stopPropagation()
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
        card.classList.add('is-drop-target')
      }
    })
    card.addEventListener('dragleave', () => {
      card.classList.remove('is-drop-target')
    })
    card.addEventListener('drop', (e: DragEvent) => {
      card.classList.remove('is-drop-target')
      const srcFromStr = e.dataTransfer?.getData('application/x-lumina-image-from')
      const srcToStr = e.dataTransfer?.getData('application/x-lumina-image-to')
      if (!srcFromStr || !srcToStr) return
      const srcFrom = Number(srcFromStr)
      const srcTo = Number(srcToStr)
      const target = locateImageMatch()
      if (!target || !Number.isFinite(srcFrom) || !Number.isFinite(srcTo) || srcFrom === target.from) return
      e.preventDefault()
      e.stopPropagation()
      const doc = view.state.doc
      const srcLine = doc.lineAt(srcFrom)
      const srcText = doc.sliceString(srcFrom, srcTo)
      const targetLine = doc.lineAt(target.from)
      const delFrom = srcLine.from
      const delTo = srcLine.to < doc.length ? srcLine.to + 1 : srcLine.to
      if (delFrom > targetLine.to) {
        const insertText = `\n${srcText}\n`
        view.dispatch({
          changes: [
            { from: delFrom, to: delTo, insert: '' },
            { from: targetLine.to, to: targetLine.to, insert: insertText }
          ],
          selection: { anchor: targetLine.to + insertText.length }
        })
      } else {
        const insertText = `\n${srcText}\n`
        const removedLen = delTo - delFrom
        view.dispatch({
          changes: [
            { from: targetLine.to, to: targetLine.to, insert: insertText },
            { from: delFrom, to: delTo, insert: '' }
          ],
          selection: { anchor: Math.max(0, targetLine.to - removedLen + insertText.length) }
        })
      }
    })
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
          scroller.scrollTop = savedScrollTop
          requestAnimationFrame(() => {
            scroller.scrollTop = savedScrollTop
          })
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

    // Reserve known/estimated height synchronously inside toDOM() so CodeMirror's
    // measure() loop never sees a 400px -> 44px collapse before img.onload fires.
    const initialEstimated = this.estimatedHeight
    const reserveHeightBeforeLoad = () => {
      const cachedBodyH = measuredBodyHeightCache.get(
        getHeightCacheKey(this.url, this.width, this.align)
      )
      const chromeH = (caption ? 20 : 0) + (this.isStandaloneLine && this.align === 'center' ? 12 : 0) + 16
      const reserved = cachedBodyH || Math.max(44, initialEstimated - chromeH)
      body.style.minHeight = `${reserved}px`
    }

    img.onload = () => {
      loadingEl?.remove()
      loadingEl = null
      img.style.display = 'block'
      body.style.minHeight = ''
      const h = wrap.offsetHeight || img.offsetHeight
      const bodyH = body.offsetHeight || img.offsetHeight
      if (h > 0) {
        recordMeasuredHeight(this.url, this.width, this.align, h, bodyH)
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
    handle.setAttribute('aria-label', 'Resize image')

    handle.onmousedown = (e: MouseEvent) => {
      if (view.state.readOnly) return
      e.preventDefault()
      e.stopPropagation()

      const startX = e.clientX
      const startWidth = body.offsetWidth || img.naturalWidth || 240
      wrap.classList.add('resizing')

      const align = wrap.__imageWidget?.align || 'center'
      sizeBadge.textContent = `${Math.round(startWidth)}px`
      let animationFrame: number | null = null

      const onMouseMove = (moveEvent: MouseEvent) => {
        if (animationFrame) cancelAnimationFrame(animationFrame)
        animationFrame = requestAnimationFrame(() => {
          let deltaX = moveEvent.clientX - startX
          if (align === 'center') {
            deltaX *= 2
          } else if (align === 'right') {
            deltaX = -deltaX
          }

          const newWidth = Math.max(80, Math.round(startWidth + deltaX))
          wrap.classList.add('has-custom-width')
          body.style.width = `${newWidth}px`
          card.style.width = `${newWidth}px`
          img.style.maxHeight = 'none'
          img.style.height = 'auto'
          sizeBadge.textContent = `${newWidth}px`
          if (view?.requestMeasure) view.requestMeasure()
        })
      }

      const onMouseUp = () => {
        window.removeEventListener('mousemove', onMouseMove)
        window.removeEventListener('mouseup', onMouseUp)
        wrap.classList.remove('resizing')

        const finalWidth = Math.max(80, Math.round(body.offsetWidth))
        const widget = wrap.__imageWidget
        if (widget) {
          updateImage(`${finalWidth}px`, widget.align)
        }
      }

      window.addEventListener('mousemove', onMouseMove)
      window.addEventListener('mouseup', onMouseUp)
    }

    body.appendChild(handle)
    body.appendChild(sizeBadge)
    card.appendChild(body)
    wrap.appendChild(card)

    if (caption) {
      wrap.appendChild(caption)
    }

    // Subtle click-to-write-below hit zone for standalone images (lets users easily type under each separated image)
    if (this.isStandaloneLine && this.align === 'center') {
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

function parseSingleImageMatch(
  altRaw: string,
  url: string,
  from: number,
  to: number
): CarouselSlide {
  const parts = (altRaw || '').replace(/\\\|/g, '|').split('|')
  const actualAlt = parts[0] ? parts[0].trim() : ''
  let width = 'auto'
  let align = 'center'
  for (let i = 1; i < parts.length; i++) {
    const p = parts[i].toLowerCase().trim()
    if (['left', 'center', 'right'].includes(p)) {
      align = p
    } else if (/^\d+x\d+$/.test(p)) {
      width = `${p.split('x')[0]}px`
    } else if (/^\d+%$/.test(p) || /^\d+px$/.test(p)) {
      width = p
    } else if (/^\d+$/.test(p)) {
      width = `${p}px`
    }
  }
  return { altText: altRaw, actualAlt, url, from, to, align, width }
}

/**
 * Parses a line that contains ONLY markdown image token(s) (and optional whitespace).
 * Supports both single-image lines AND multiple images placed on the same line (`![a](u1) ![b](u2)`).
 */
function parseImageOnlyLine(lineFrom: number, text: string): CarouselSlide[] | null {
  if (!lineHasImageSyntax(text)) return null
  const slides: CarouselSlide[] = []
  const regex = /!\[([^\]]*)\]\(([^)]+)\)/g
  let lastEnd = 0
  let m: RegExpExecArray | null = null
  while ((m = regex.exec(text)) !== null) {
    if (text.slice(lastEnd, m.index).trim() !== '') return null
    const from = lineFrom + m.index
    const to = from + m[0].length
    slides.push(parseSingleImageMatch(m[1], m[2], from, to))
    lastEnd = m.index + m[0].length
  }
  if (slides.length === 0 || text.slice(lastEnd).trim() !== '') return null
  return slides
}

function loadSeparatedGroups(): Set<string> {
  try {
    const raw = useSettingsStore.getState().settings.separatedCarouselGroups
    return Array.isArray(raw) ? new Set(raw.filter((k) => typeof k === 'string')) : new Set()
  } catch {
    return new Set()
  }
}

function saveSeparatedGroups(groups: Set<string>): void {
  try {
    const list = Array.from(groups)
    void useSettingsStore.getState().updateSetting('separatedCarouselGroups', list)
  } catch {
    // Ignore persistence errors in headless tests
  }
}

const toggleCarouselGroupEffect = StateEffect.define<string>()
const ensureSeparatedCarouselGroupEffect = StateEffect.define<string>()

function buildPreserveSeparatedEffects(
  state: EditorState,
  delFrom: number,
  delTo: number,
  oldKey: string | null | undefined
): StateEffect<string>[] {
  if (!oldKey) return []
  const separated = state.field(separatedCarouselGroupsField, false)
  if (!separated?.has(oldKey)) return []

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
  if (newKey === oldKey || separated.has(newKey)) return []
  return [ensureSeparatedCarouselGroupEffect.of(newKey)]
}

const separatedCarouselGroupsField = StateField.define<Set<string>>({
  create: () => loadSeparatedGroups(),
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
      } else if (effect.is(ensureSeparatedCarouselGroupEffect)) {
        if (!next.has(effect.value)) {
          next = new Set(next)
          next.add(effect.value)
          changed = true
        }
      }
    }
    if (changed) saveSeparatedGroups(next)
    return next
  }
})

function buildGroupKey(slides: CarouselSlide[]): string {
  // Sort URLs so reordering slides keeps the same group identity
  return slides
    .map((s) => s.url)
    .slice()
    .sort()
    .join('|')
}

function loadCarouselAlignment(groupKey: string): 'left' | 'center' | 'right' {
  try {
    const map = useSettingsStore.getState().settings.carouselAlignments
    const val = map?.[groupKey]
    return val === 'left' || val === 'right' || val === 'center' ? val : 'center'
  } catch {
    return 'center'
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

const CAROUSEL_HELPERS = {
  isDirectImageUrl,
  resolveLocalAssetUrl,
  getCachedAssetUrl,
  getAlignment: loadCarouselAlignment,
  setAlignment: saveCarouselAlignment
}

function buildDecorations(state: EditorState): DecorationSet {
  const widgets: any[] = []
  const selection = state.selection.main
  const totalLines = state.doc.lines
  const separated = state.field(separatedCarouselGroupsField, false)

  let i = 1
  while (i <= totalLines) {
    const line = state.doc.line(i)
    const text = line.text
    if (!lineHasImageSyntax(text)) {
      i++
      continue
    }

    // Group 2+ images on the same line OR across consecutive image-only lines
    // (skipping blank lines between them, regardless of |left/|right/|center) into one album.
    const firstLineSlides = parseImageOnlyLine(line.from, text)
    if (firstLineSlides) {
      const group: CarouselSlide[] = [...firstLineSlides]
      let cursorLine = i + 1
      let lastSlideLine = i
      while (cursorLine <= totalLines) {
        const nextLine = state.doc.line(cursorLine)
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
        const groupKey = buildGroupKey(group)
        const isSeparated = separated?.has(groupKey) === true
        const startLine = state.doc.line(i)
        const endLine = state.doc.line(lastSlideLine)
        const groupFrom = startLine.from
        const groupTo = endLine.to
        const cursorInside = selection.from <= groupTo && selection.to >= groupFrom
        if (!isSeparated && !cursorInside) {
          widgets.push(
            Decoration.replace({
              widget: new ImageCarouselWidget(
                group,
                {
                  ...CAROUSEL_HELPERS,
                  onToggleSeparate: (view, key) => {
                    view.dispatch({ effects: toggleCarouselGroupEffect.of(key) })
                  }
                },
                groupKey
              ),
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
          if (widget.align === 'center' && isStandaloneLine) {
            widgets.push(
              Decoration.replace({
                widget,
                block: true,
                inclusive: false
              }).range(slide.from, slide.to)
            )
          } else {
            // Preserve inline/floated alignment for left/right images when separated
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
      const matchFrom = line.from + match.index
      const matchTo = matchFrom + match[0].length

      const intersects = selection.from < matchTo && selection.to > matchFrom
      if (intersects) continue

      const isStandaloneLine = text.trim() === match[0]
      const widget = new ImageWidget(match[1], match[2], matchFrom, match[0].length, null, isStandaloneLine)

      if (widget.align === 'center' && isStandaloneLine) {
        widgets.push(
          Decoration.replace({
            widget,
            block: true,
            inclusive: false
          }).range(matchFrom, matchTo)
        )
      } else {
        // Inline/floated widget preserves `.cm-line` so users can type directly to the left/right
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

function lineHasImageSyntax(text: string): boolean {
  return text.includes('![') && text.includes('](')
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
    if (
      tr.docChanged ||
      tr.effects.some((e) => e.is(toggleCarouselGroupEffect) || e.is(ensureSeparatedCarouselGroupEffect))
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
  for (let lineNum = 1; lineNum <= doc.lines; lineNum++) {
    const line = doc.line(lineNum)
    if (!lineHasImageSyntax(line.text)) continue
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
  }
  return rawRanges
}

function buildPreserveSeparatedEffectsForRanges(
  state: EditorState,
  deletedRanges: Array<{ from: number; to: number }>
): StateEffect<string>[] {
  const separated = state.field(separatedCarouselGroupsField, false)
  if (!separated || separated.size === 0 || deletedRanges.length === 0) return []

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
      if (separated.has(oldKey)) {
        const remaining = group.filter(
          (s) => !deletedRanges.some((r) => s.from < r.to && s.to > r.from)
        )
        if (remaining.length >= 2 && remaining.length < group.length) {
          const newKey = buildGroupKey(remaining)
          if (newKey !== oldKey && !separated.has(newKey) && !seenKeys.has(newKey)) {
            seenKeys.add(newKey)
            effects.push(ensureSeparatedCarouselGroupEffect.of(newKey))
          }
        }
      }
    }
    i = lastSlideLine + 1
  }

  return effects
}

const assetDeletedSyncPlugin = ViewPlugin.fromClass(
  class {
    private readonly onAssetDeleted: (e: Event) => void
    private readonly onAssetsReconcile: (e: Event) => void
    constructor(view: EditorView) {
      const applyRemoval = (matcher: (normUrl: string) => boolean, singleNormPath?: string) => {
        const scroller = getEditorScroller(view)
        const savedScrollTop = scroller.scrollTop

        if (!view.state.readOnly) {
          const ranges = findDeletedAssetRanges(view.state.doc, matcher)
          if (ranges.length > 0) {
            const effects = buildPreserveSeparatedEffectsForRanges(view.state, ranges)
            const spec = buildSafeImageDeletionSpec(view.state, ranges, effects)
            view.dispatch(spec)
            scroller.scrollTop = savedScrollTop
            requestAnimationFrame(() => {
              scroller.scrollTop = savedScrollTop
            })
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

      if (typeof window !== 'undefined') {
        window.addEventListener(ASSET_DELETED_EVENT, this.onAssetDeleted)
        window.addEventListener(ASSETS_RECONCILE_EVENT, this.onAssetsReconcile)
      }
    }

    destroy() {
      if (typeof window !== 'undefined') {
        window.removeEventListener(ASSET_DELETED_EVENT, this.onAssetDeleted)
        window.removeEventListener(ASSETS_RECONCILE_EVENT, this.onAssetsReconcile)
      }
    }
  }
)

export const imageWidgetExtension = [
  separatedCarouselGroupsField,
  imageDecorationsField,
  assetDeletedSyncPlugin
]

export default imageWidgetExtension
