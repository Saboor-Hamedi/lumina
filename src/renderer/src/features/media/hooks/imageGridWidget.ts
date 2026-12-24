/**
 * =========================================================================================
 * Side-by-Side Image Columns Widget (`imageGridWidget.ts`)
 * =========================================================================================
 *
 * Renders 2–4+ same-line Markdown images (`![a](u1) ![b](u2) ![c](u3)`) as a crisp,
 * Notion/Craft-style side-by-side column grid directly inside CodeMirror 6:
 * - Responsive CSS Grid (2, 3, or 4 columns) with consistent tile height & object-fit
 * - Shared hover toolbar: Switch to Carousel, Stack (separate), Add images, Edit source
 * - Per-tile actions: click to open Lightbox carousel, drag-to-reorder columns, inline
 *   caption rename, and per-tile delete (preserving scroll position & remaining columns)
 * - Position-independent `eq()` / `updateDOM()` + cached height for zero-shake CM6 scroll
 * =========================================================================================
 */

import { WidgetType, type EditorView } from '@codemirror/view'
import { openImageLightbox } from '../../../core/mermaid'
import { requestConfirm } from '../../modals/Confirm'
import { decodeAssetPath, encodeMarkdownImageUrl } from '../utils/assetUrl'
import type { CarouselHelpers, CarouselSlide } from './imageCarouselWidget'
import {
  IMAGES_FENCE_CLOSE_RE,
  IMAGES_FENCE_OPEN_RE,
  buildSlideMarkdown
} from './imageFenceUtils'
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

export interface ImageGridFenceInfo {
  openLine: string
  from: number
  to: number
  explicitCols?: number
}

export interface ImageGridHelpers extends CarouselHelpers {
  onSwitchToCarousel?: (view: EditorView, slides: CarouselSlide[]) => void
  onSwitchToStack?: (view: EditorView, slides: CarouselSlide[], groupKey: string) => void
}

const GRID_ICONS = {
  carousel: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="13" height="13" rx="2"/><path d="M8 21h10a3 3 0 0 0 3-3V8"/></svg>`,
  stack: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="7" rx="1.5"/><rect x="4" y="14" width="16" height="7" rx="1.5"/></svg>`,
  add: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
  code: `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>`,
  remove: `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
  trash: `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`
}

const GRID_HEIGHT_STORAGE_KEY = 'lumina:grid-height-cache:v1'
const gridHeightCache = new Map<string, number>()

try {
  if (typeof window !== 'undefined' && window.sessionStorage) {
    const raw = window.sessionStorage.getItem(GRID_HEIGHT_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, number>
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'number' && v >= 40) gridHeightCache.set(k, v)
      }
    }
  }
} catch {
  // Ignore sessionStorage errors
}

function recordGridHeight(groupKey: string, height: number): void {
  if (!groupKey || !Number.isFinite(height) || height < 40) return
  gridHeightCache.set(groupKey, Math.round(height))
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const obj: Record<string, number> = {}
      gridHeightCache.forEach((v, k) => {
        obj[k] = v
      })
      window.sessionStorage.setItem(GRID_HEIGHT_STORAGE_KEY, JSON.stringify(obj))
    }
  } catch {
    // Ignore quota errors
  }
}

interface GridHostElement extends HTMLDivElement {
  __gridSlides?: CarouselSlide[]
  __gridFence?: ImageGridFenceInfo
  __onAssetDeleted?: (path: string) => void
}

function resolveLiveGridRange(
  view: EditorView,
  wrap: HTMLElement,
  slides: CarouselSlide[],
  fallbackFence?: ImageGridFenceInfo
): { from: number; to: number; openLine?: string } | null {
  const doc = view.state.doc
  let domPos: number | null = null
  try {
    domPos = view.posAtDOM(wrap)
  } catch {
    domPos = null
  }

  if (fallbackFence) {
    // 1. Try locating the live ```images ... ``` block at or near domPos
    if (domPos !== null && domPos >= 0 && domPos <= doc.length) {
      const anchorLine = doc.lineAt(domPos)
      // Check anchorLine and a small neighborhood upward (e.g. when widget is a side:1 live preview below source)
      for (let ln = anchorLine.number; ln >= Math.max(1, anchorLine.number - 40); ln--) {
        const lineText = doc.line(ln).text.trim()
        if (IMAGES_FENCE_OPEN_RE.test(lineText)) {
          for (let k = ln + 1; k <= doc.lines; k++) {
            if (IMAGES_FENCE_CLOSE_RE.test(doc.line(k).text.trim())) {
              const openLineObj = doc.line(ln)
              const closeLineObj = doc.line(k)
              // Accept if anchorLine is inside/at this fence
              if (anchorLine.number <= k + 1) {
                return {
                  from: openLineObj.from,
                  to: closeLineObj.to,
                  openLine: openLineObj.text.trim()
                }
              }
              break
            }
          }
          break
        }
        if (ln < anchorLine.number && IMAGES_FENCE_CLOSE_RE.test(lineText)) {
          // anchorLine was right below a closing fence; keep scanning up to find its opening fence
          continue
        }
      }
    }
    // 2. Fallback to stored fence offsets (clamped)
    const safeFrom = Math.min(Math.max(0, fallbackFence.from), doc.length)
    const safeTo = Math.min(Math.max(safeFrom, fallbackFence.to), doc.length)
    return { from: safeFrom, to: safeTo, openLine: fallbackFence.openLine }
  }

  if (slides.length === 0) return null
  const firstFrom = Math.min(Math.max(0, slides[0].from), doc.length)
  const lastTo = Math.min(Math.max(firstFrom, slides[slides.length - 1].to), doc.length)
  const line = doc.lineAt(firstFrom)
  return { from: line.from, to: Math.max(line.to, lastTo) }
}

function formatGridReplacement(
  nextSlides: CarouselSlide[],
  openLine?: string
): string {
  if (nextSlides.length === 0) return ''
  // If dragging images out leaves only 1 image, cleanly unwrap it to a standalone image
  if (nextSlides.length === 1) {
    return buildSlideMarkdown(nextSlides[0])
  }
  if (openLine) {
    return `${openLine}\n${nextSlides.map((s) => buildSlideMarkdown(s)).join('\n')}\n\`\`\``
  }
  return nextSlides.map((s) => buildSlideMarkdown(s)).join(' ')
}

function replaceGridLine(
  view: EditorView,
  wrap: HTMLElement,
  slides: CarouselSlide[],
  nextSlides: CarouselSlide[],
  fence?: ImageGridFenceInfo
): void {
  const liveRange = resolveLiveGridRange(view, wrap, slides, fence)
  if (!liveRange) return
  const scroller =
    (view.dom?.closest?.('.editor-scroller') as HTMLElement | null) || view.scrollDOM
  const savedScrollTop = scroller.scrollTop

  const replacement = formatGridReplacement(nextSlides, liveRange.openLine)
  view.dispatch({
    changes: { from: liveRange.from, to: liveRange.to, insert: replacement },
    scrollIntoView: false
  })
  view.requestMeasure?.({
    read: () => null,
    write: () => {
      scroller.scrollTop = savedScrollTop
    }
  })
}

function moveTileBetweenGrids(
  view: EditorView,
  sourceWrap: GridHostElement,
  sourceIdx: number,
  targetWrap: GridHostElement,
  targetIdx: number | null
): void {
  if (view.state.readOnly || sourceWrap === targetWrap) return
  const srcSlides = sourceWrap.__gridSlides || []
  const dstSlides = targetWrap.__gridSlides || []
  const movedSlide = srcSlides[sourceIdx]
  if (!movedSlide) return

  const srcRange = resolveLiveGridRange(view, sourceWrap, srcSlides, sourceWrap.__gridFence)
  const dstRange = resolveLiveGridRange(view, targetWrap, dstSlides, targetWrap.__gridFence)
  if (!srcRange || !dstRange) return
  // Guard against overlapping ranges
  if (srcRange.from < dstRange.to && dstRange.from < srcRange.to) return

  const nextSrcSlides = srcSlides.filter((_, i) => i !== sourceIdx)
  const nextDstSlides = dstSlides.slice()
  const insertAt =
    targetIdx !== null && targetIdx >= 0 && targetIdx <= nextDstSlides.length
      ? targetIdx
      : nextDstSlides.length
  nextDstSlides.splice(insertAt, 0, movedSlide)

  const srcInsert = formatGridReplacement(nextSrcSlides, srcRange.openLine)
  const dstInsert = formatGridReplacement(nextDstSlides, dstRange.openLine)

  const changes =
    srcRange.from < dstRange.from
      ? [
          { from: srcRange.from, to: srcRange.to, insert: srcInsert },
          { from: dstRange.from, to: dstRange.to, insert: dstInsert }
        ]
      : [
          { from: dstRange.from, to: dstRange.to, insert: dstInsert },
          { from: srcRange.from, to: srcRange.to, insert: srcInsert }
        ]

  const scroller =
    (view.dom?.closest?.('.editor-scroller') as HTMLElement | null) || view.scrollDOM
  const savedScrollTop = scroller.scrollTop
  view.dispatch({ changes, scrollIntoView: false })
  view.requestMeasure?.({
    read: () => null,
    write: () => {
      scroller.scrollTop = savedScrollTop
    }
  })
}

function deleteUnusedAsset(_view: EditorView, rawUrl: string, isDirect: (u: string) => boolean): void {
  if (!rawUrl || isDirect(rawUrl)) return
  const cleanUrl = decodeAssetPath(rawUrl)
  const deleteAsset = (window as any).api?.deleteAsset
  if (typeof deleteAsset === 'function') {
    deleteAsset(cleanUrl)
      .then(() => {
        window.dispatchEvent(new CustomEvent('lumina-asset-deleted', { detail: { path: cleanUrl } }))
        window.dispatchEvent(new CustomEvent('lumina-assets-updated'))
      })
      .catch((err: any) => {
        if (!err?.message?.includes('ENOENT')) {
          console.error('Failed to delete grid image asset:', err)
        }
      })
  }
}

export class ImageGridWidget extends WidgetType {
  readonly slides: CarouselSlide[]
  readonly groupKey: string
  readonly fence?: ImageGridFenceInfo
  private readonly helpers: ImageGridHelpers

  constructor(
    slides: CarouselSlide[],
    helpers: ImageGridHelpers,
    groupKey = '',
    fence?: ImageGridFenceInfo
  ) {
    super()
    this.slides = slides
    this.helpers = helpers
    this.groupKey = groupKey
    this.fence = fence
  }

  get estimatedHeight(): number {
    return (this.groupKey && gridHeightCache.get(this.groupKey)) || 240
  }

  eq(other: ImageGridWidget): boolean {
    if (other.slides.length !== this.slides.length) return false
    if (other.fence?.openLine !== this.fence?.openLine) return false
    for (let i = 0; i < this.slides.length; i++) {
      const a = this.slides[i]
      const b = other.slides[i]
      if (
        a.url !== b.url ||
        a.altText !== b.altText ||
        a.align !== b.align ||
        a.width !== b.width
      ) {
        return false
      }
    }
    return true
  }

  updateDOM(dom: HTMLElement): boolean {
    const host = dom as HTMLElement & {
      __gridSlides?: CarouselSlide[]
      __gridFence?: ImageGridFenceInfo
    }
    const prev = host.__gridSlides
    if (!prev || prev.length !== this.slides.length) return false
    if (host.__gridFence?.openLine !== this.fence?.openLine) return false
    for (let i = 0; i < this.slides.length; i++) {
      if (
        prev[i].url !== this.slides[i].url ||
        prev[i].altText !== this.slides[i].altText ||
        prev[i].align !== this.slides[i].align ||
        prev[i].width !== this.slides[i].width
      ) {
        return false
      }
    }
    host.__gridSlides = this.slides
    host.__gridFence = this.fence
    return true
  }

  toDOM(view: EditorView): HTMLElement {
    const resolvedUrls = new Map<number, string>()
    const cols = this.fence?.explicitCols
      ? Math.min(4, Math.max(1, this.fence.explicitCols))
      : Math.min(4, Math.max(2, this.slides.length))

    const wrap = document.createElement('div') as HTMLDivElement & {
      __gridSlides?: CarouselSlide[]
      __gridFence?: ImageGridFenceInfo
      __onAssetDeleted?: (path: string) => void
    }
    wrap.className = `cm-image-grid-wrapper cols-${cols}`
    wrap.setAttribute('contenteditable', 'false')
    wrap.__gridSlides = this.slides
    wrap.__gridFence = this.fence
    const getSlides = () => wrap.__gridSlides || this.slides
    const getFence = () => wrap.__gridFence || this.fence

    wrap.addEventListener('mousedown', (e) => e.stopPropagation())

    // --- Floating Image Action Panel (shared module: ./imageToolbar.ts) ---
    const toolbar = createImageToolbar('cm-image-grid-toolbar')

    const makeBtn = (icon: string, label: string, onClick: () => void) =>
      createImageToolbarButton({
        icon,
        label,
        onClick: () => onClick()
      })

    const colSwitcher = document.createElement('div')
    colSwitcher.className = 'cm-image-grid-col-switch'
    colSwitcher.setAttribute('role', 'group')
    colSwitcher.setAttribute('aria-label', 'Column count')

    const applyColumnCount = (targetCols: number) => {
      if (view.state.readOnly) return
      const liveSlides = getSlides()
      const liveRange = resolveLiveGridRange(view, wrap, liveSlides, getFence())
      if (!liveRange) return
      const scroller =
        (view.dom?.closest?.('.editor-scroller') as HTMLElement | null) || view.scrollDOM
      const savedScrollTop = scroller.scrollTop
      const newFenceBlock = `\`\`\`images ${targetCols}\n${liveSlides.map((s) => buildSlideMarkdown(s)).join('\n')}\n\`\`\``
      const sel = view.state.selection.main
      const selInsideOrEdge = sel.from <= liveRange.to && sel.to >= liveRange.from
      view.dispatch({
        changes: { from: liveRange.from, to: liveRange.to, insert: newFenceBlock },
        ...(selInsideOrEdge ? { selection: { anchor: liveRange.from } } : {}),
        scrollIntoView: false
      })
      view.requestMeasure?.({
        read: () => null,
        write: () => {
          scroller.scrollTop = savedScrollTop
        }
      })
    }

    for (const n of [2, 3, 4]) {
      const cBtn = document.createElement('button')
      cBtn.type = 'button'
      cBtn.className = `cm-image-grid-col-btn${cols === n ? ' active' : ''}`
      cBtn.textContent = String(n)
      cBtn.setAttribute('data-lumina-tooltip', `${n} columns`)
      cBtn.setAttribute('aria-label', `${n} columns`)
      cBtn.onmousedown = (e) => {
        e.preventDefault()
        e.stopPropagation()
      }
      cBtn.onclick = (e) => {
        e.preventDefault()
        e.stopPropagation()
        if (cols !== n) applyColumnCount(n)
      }
      colSwitcher.appendChild(cBtn)
    }

    const divider = createImageToolbarDivider()

    const carouselBtn = makeBtn(IMAGE_TOOLBAR_ICONS.layers, 'Switch to carousel', () => {
      this.helpers.onSwitchToCarousel?.(view, getSlides())
    })

    const stackBtn = makeBtn(IMAGE_TOOLBAR_ICONS.stack, 'Stack vertically', () => {
      this.helpers.onSwitchToStack?.(view, getSlides(), this.groupKey)
    })

    const addBtn = makeBtn(IMAGE_TOOLBAR_ICONS.add, 'Add image to row', () => {
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = 'image/*'
      input.multiple = true
      input.onchange = async () => {
        const files = Array.from(input.files || []).filter((f) => f.type.startsWith('image/'))
        if (files.length === 0) return
        const api = (window as any).api
        const added: CarouselSlide[] = []
        for (const file of files) {
          const alt = file.name.replace(/\.[^.]+$/, '') || 'Image'
          let savedUrl: string | null = null
          try {
            if (typeof api?.saveImage === 'function') {
              const buf = await file.arrayBuffer()
              const rel = await api.saveImage(new Uint8Array(buf), file.name)
              if (rel) savedUrl = encodeMarkdownImageUrl(rel)
            }
          } catch {
            // fallback below
          }
          if (savedUrl) {
            added.push({
              altText: alt,
              actualAlt: alt,
              url: savedUrl,
              from: 0,
              to: 0,
              align: 'center',
              width: 'auto'
            })
          }
        }
        if (added.length > 0) {
          const live = getSlides()
          replaceGridLine(view, wrap, live, [...live, ...added], getFence())
        }
      }
      input.click()
    })

    const srcBtn = makeBtn(IMAGE_TOOLBAR_ICONS.edit, 'Edit markdown source', () => {
      const fence = getFence()
      if (fence) {
        if (this.helpers.onEditSource) {
          this.helpers.onEditSource(view, fence.from, fence.to)
          return
        }
        const insidePos = fence.from < fence.to ? fence.from + 1 : fence.from
        view.dispatch({ selection: { anchor: insidePos } })
        view.focus()
        return
      }
      const slides = getSlides()
      const first = slides[0]
      const last = slides[slides.length - 1]
      if (!first || !last) return
      if (this.helpers.onEditSource) {
        this.helpers.onEditSource(view, first.from, last.to)
        return
      }
      const insidePos = first.from < first.to ? first.from + 1 : first.from
      view.dispatch({ selection: { anchor: insidePos } })
      view.focus()
    })

    toolbar.appendChild(colSwitcher)
    toolbar.appendChild(divider)
    toolbar.appendChild(carouselBtn)
    toolbar.appendChild(stackBtn)
    toolbar.appendChild(addBtn)
    toolbar.appendChild(srcBtn)

    // --- Grid Container (or sleek Empty Dropzone when ```images has no images yet) ---
    const grid = document.createElement('div')
    grid.className = this.slides.length === 0 ? 'cm-image-grid cm-image-grid-empty' : 'cm-image-grid'
    if (this.slides.length > 0) {
      grid.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`
      const knownHeight = this.groupKey ? gridHeightCache.get(this.groupKey) : undefined
      if (knownHeight && knownHeight >= 80) {
        grid.style.minHeight = `${Math.max(80, knownHeight - 24)}px`
      }
    } else {
      const emptyPrompt = document.createElement('div')
      emptyPrompt.className = 'cm-image-grid-empty-inner'
      const emptyLabel = document.createElement('span')
      emptyLabel.className = 'cm-image-grid-empty-text'
      emptyLabel.textContent = 'Drop images here or click Add to build a column grid'
      const emptyAddBtn = document.createElement('button')
      emptyAddBtn.type = 'button'
      emptyAddBtn.className = 'cm-image-grid-empty-btn'
      emptyAddBtn.textContent = '+ Add images'
      emptyAddBtn.onmousedown = (e) => {
        e.preventDefault()
        e.stopPropagation()
      }
      emptyAddBtn.onclick = (e) => {
        e.preventDefault()
        e.stopPropagation()
        addBtn.click()
      }
      emptyPrompt.appendChild(emptyLabel)
      emptyPrompt.appendChild(emptyAddBtn)
      grid.appendChild(emptyPrompt)
    }

    // Support pointer-based drop from Sidebar Images panel (works natively in Tauri WebView2)
    grid.addEventListener('lumina-sidebar-image-drop', (e: Event) => {
      const detail = (e as CustomEvent<{ relPath?: string; alt?: string }>)?.detail
      if (!detail?.relPath) return
      const name = detail.alt || detail.relPath.split('/').pop()?.replace(/\.[^.]+$/, '') || 'Image'
      const encodedUrl = encodeMarkdownImageUrl(detail.relPath)
      const normNew = decodeAssetPath(encodedUrl)
      const cur = getSlides()
      // Prevent duplicating an image that is already in this grid
      if (cur.some((s) => decodeAssetPath(s.url) === normNew)) {
        return
      }
      const newSlide: CarouselSlide = {
        altText: name,
        actualAlt: name,
        url: encodedUrl,
        from: 0,
        to: 0,
        align: 'center',
        width: 'auto'
      }
      replaceGridLine(view, wrap, cur, [...cur, newSlide], getFence())
    })

    // Support bulk carousel (or standalone image) dropped directly onto this ```images grid
    grid.addEventListener('lumina-editor-bulk-image-drop', (e: Event) => {
      if (view.state.readOnly) return
      const detail = (
        e as CustomEvent<{
          sourceFrom?: number
          sourceTo?: number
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
      const doc = view.state.doc
      const srcFrom = Math.max(0, Math.min(detail.sourceFrom, doc.length))
      const srcTo = Math.max(srcFrom, Math.min(detail.sourceTo, doc.length))
      const cur = getSlides()
      const liveRange = resolveLiveGridRange(view, wrap, cur, getFence())
      if (!liveRange) return
      if (srcFrom <= liveRange.to && srcTo >= liveRange.from) return

      const existingNorms = new Set(cur.map((s) => decodeAssetPath(s.url)))
      const uniqueIncoming = detail.slides.filter((s) => {
        const norm = decodeAssetPath(s.url)
        if (existingNorms.has(norm)) return false
        existingNorms.add(norm)
        return true
      })
      if (uniqueIncoming.length === 0) return

      const replacement = formatGridReplacement([...cur, ...uniqueIncoming], liveRange.openLine)
      const changes =
        srcFrom < liveRange.from
          ? [
              { from: srcFrom, to: srcTo, insert: '' },
              { from: liveRange.from, to: liveRange.to, insert: replacement }
            ]
          : [
              { from: liveRange.from, to: liveRange.to, insert: replacement },
              { from: srcFrom, to: srcTo, insert: '' }
            ]
      const scroller =
        (view.dom?.closest?.('.editor-scroller') as HTMLElement | null) || view.scrollDOM
      const savedScrollTop = scroller.scrollTop
      view.dispatch({ changes, scrollIntoView: false })
      view.requestMeasure?.({
        read: () => null,
        write: () => {
          scroller.scrollTop = savedScrollTop
        }
      })
    })

    // Support pointer-based drop of a standalone image from elsewhere in the editor
    grid.addEventListener('lumina-editor-image-drop', (e: Event) => {
      if (view.state.readOnly) return
      const detail = (e as CustomEvent<{ from?: number; to?: number }>)?.detail
      if (typeof detail?.from !== 'number' || typeof detail?.to !== 'number') return
      const doc = view.state.doc
      const srcFrom = detail.from
      const srcTo = detail.to
      if (srcFrom < 0 || srcTo > doc.length || srcFrom >= srcTo) return
      const liveRange = resolveLiveGridRange(view, wrap, getSlides(), getFence())
      if (!liveRange) return
      if (srcFrom >= liveRange.from && srcTo <= liveRange.to) return

      const srcText = doc.sliceString(srcFrom, srcTo)
      const m = srcText.match(/!\[([^\]]*)\]\(([^)]+)\)/)
      if (!m) return
      const srcLine = doc.lineAt(srcFrom)
      const delFrom = srcLine.text.trim() === srcText.trim() ? srcLine.from : srcFrom
      const delTo =
        srcLine.text.trim() === srcText.trim()
          ? srcLine.to < doc.length
            ? srcLine.to + 1
            : srcLine.to
          : srcTo
      const movedSlide: CarouselSlide = {
        altText: m[1],
        actualAlt: m[1].split('|')[0]?.trim() || '',
        url: m[2],
        from: 0,
        to: 0,
        align: 'center',
        width: 'auto'
      }
      const nextSlides = [...getSlides(), movedSlide]
      const replacement = formatGridReplacement(nextSlides, liveRange.openLine)
      const scroller =
        (view.dom?.closest?.('.editor-scroller') as HTMLElement | null) || view.scrollDOM
      const savedScrollTop = scroller.scrollTop
      const changes =
        delFrom < liveRange.from
          ? [
              { from: delFrom, to: delTo, insert: '' },
              { from: liveRange.from, to: liveRange.to, insert: replacement }
            ]
          : [
              { from: liveRange.from, to: liveRange.to, insert: replacement },
              { from: delFrom, to: delTo, insert: '' }
            ]
      view.dispatch({ changes, scrollIntoView: false })
      view.requestMeasure?.({
        read: () => null,
        write: () => {
          scroller.scrollTop = savedScrollTop
        }
      })
    })

    let pointerDragging = false
    const tileImgEls: HTMLImageElement[] = []
    const tileErrEls: HTMLElement[] = []

    const openLightboxAt = (startIdx: number, anchorImg: HTMLImageElement) => {
      const liveSlides = getSlides()
      const items = liveSlides.map((slide, idx) => ({
        src: resolvedUrls.get(idx) || this.helpers.getCachedAssetUrl?.(slide.url) || slide.url,
        title: slide.actualAlt,
        onRename: (newTitle: string) => {
          const cur = getSlides()
          const next = cur.map((s, i) => (i === idx ? { ...s, actualAlt: newTitle } : s))
          replaceGridLine(view, wrap, cur, next, getFence())
        },
        resolveSrc: this.helpers.isDirectImageUrl(slide.url)
          ? undefined
          : async () => {
              const url = await this.helpers.resolveLocalAssetUrl(slide.url)
              if (url) resolvedUrls.set(idx, url)
              return url
            }
      }))
      openImageLightbox(anchorImg, {
        items,
        initialIndex: startIdx,
        onReorder: (fromIdx, toIdx) => {
          const cur = getSlides().slice()
          if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= cur.length || toIdx >= cur.length) {
            return
          }
          const [moved] = cur.splice(fromIdx, 1)
          cur.splice(toIdx, 0, moved)
          replaceGridLine(view, wrap, getSlides(), cur, getFence())
        }
      })
    }

    this.slides.forEach((slide, idx) => {
      const tile = document.createElement('div')
      tile.className = 'cm-image-grid-tile'
      tile.dataset.tileIdx = String(idx)

      // Pointer-based drag-to-swap within the same grid AND drag-to-move between different ```images grids
      // (works natively inside Tauri WebView2 where HTML5 DnD is intercepted)
      tile.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || view.state.readOnly) return
        if ((e.target as HTMLElement)?.closest('button')) return
        const startX = e.clientX
        const startY = e.clientY
        let started = false
        let ghost: HTMLElement | null = null
        let hoveredTargetWrap: GridHostElement | null = null
        let hoveredTargetIdx: number | null = null
        let hoveredGroupTarget: HTMLElement | null = null
        let overEditorText = false

        const clearTargetHighlights = () => {
          view.dom
            .querySelectorAll('.is-swap-target')
            .forEach((el) => el.classList.remove('is-swap-target'))
          view.dom
            .querySelectorAll('.is-grid-drop-target')
            .forEach((el) => el.classList.remove('is-grid-drop-target'))
          if (hoveredGroupTarget) {
            hoveredGroupTarget.classList.remove('is-drop-target')
            hoveredGroupTarget = null
          }
          clearEditorDropIndicator()
        }

        const onMove = (ev: PointerEvent) => {
          const dx = ev.clientX - startX
          const dy = ev.clientY - startY
          if (!started && Math.hypot(dx, dy) < 6) return
          if (!started) {
            started = true
            pointerDragging = true
            tile.classList.add('is-dragging')
            document.body.style.cursor = 'grabbing'
            const rect = tile.getBoundingClientRect()
            ghost = tile.cloneNode(true) as HTMLElement
            ghost.style.cssText = `position:fixed;left:${rect.left}px;top:${rect.top}px;width:${Math.min(rect.width, 220)}px;height:${Math.min(rect.height, 160)}px;pointer-events:none;z-index:999999;opacity:0.86;transform:scale(1.03);box-shadow:0 12px 32px rgba(0,0,0,0.4);border-radius:7px;transition:none;`
            document.body.appendChild(ghost)
          }
          if (ghost) {
            ghost.style.left = `${ev.clientX - ghost.offsetWidth / 2}px`
            ghost.style.top = `${ev.clientY - ghost.offsetHeight / 2}px`
          }
          clearTargetHighlights()
          overEditorText = false
          const hit = document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null
          const targetGridWrap = hit?.closest('.cm-image-grid-wrapper') as GridHostElement | null
          const targetTile = hit?.closest('.cm-image-grid-tile') as HTMLElement | null

          if (targetGridWrap && view.dom.contains(targetGridWrap)) {
            if (targetGridWrap === wrap) {
              // Same grid: swap with another tile
              if (targetTile && grid.contains(targetTile)) {
                const tIdx = Number(targetTile.dataset.tileIdx)
                if (Number.isFinite(tIdx) && tIdx !== idx) {
                  hoveredTargetWrap = wrap
                  hoveredTargetIdx = tIdx
                  targetTile.classList.add('is-swap-target')
                } else {
                  hoveredTargetWrap = null
                  hoveredTargetIdx = null
                }
              } else {
                hoveredTargetWrap = null
                hoveredTargetIdx = null
              }
            } else {
              // Different ```images grid: highlight target grid (and specific tile if hovering one)
              hoveredTargetWrap = targetGridWrap
              const targetGridEl = targetGridWrap.querySelector('.cm-image-grid')
              targetGridEl?.classList.add('is-grid-drop-target')
              if (targetTile && targetGridWrap.contains(targetTile)) {
                const tIdx = Number(targetTile.dataset.tileIdx)
                hoveredTargetIdx = Number.isFinite(tIdx) ? tIdx : null
                targetTile.classList.add('is-swap-target')
              } else {
                hoveredTargetIdx = null
              }
            }
          } else {
            hoveredTargetWrap = null
            hoveredTargetIdx = null
            // Check if hovering over a standalone image or carousel to group with it
            const groupEl = hit?.closest('.cm-image-card, .cm-image-carousel-wrapper') as HTMLElement | null
            if (groupEl && view.dom.contains(groupEl)) {
              hoveredGroupTarget = groupEl
              groupEl.classList.add('is-drop-target')
              return
            }
            // Otherwise, if over the editor anywhere outside this grid, show live drop placeholder + smooth auto-scroll
            const editorEl = hit?.closest('.cm-editor, .editor-scroller') as HTMLElement | null
            if (editorEl) {
              overEditorText = true
              const isGif = /\.gif(?:[?#].*)?$/i.test(slide.url)
              updateEditorDropIndicator(editorEl, ev.clientY, isGif ? 'Drop GIF here' : 'Drop image here')
            }
          }
        }

        const onUp = (ue: PointerEvent) => {
          window.removeEventListener('pointermove', onMove)
          window.removeEventListener('pointerup', onUp)
          window.removeEventListener('pointercancel', onUp)
          const dropGroupTarget = hoveredGroupTarget
          const dropInEditor = overEditorText
          clearTargetHighlights()
          tile.classList.remove('is-dragging')
          document.body.style.cursor = ''
          if (ghost) {
            ghost.remove()
            ghost = null
          }
          if (started) {
            // Suppress the trailing click event after a drag-swap/move
            window.setTimeout(() => {
              pointerDragging = false
            }, 40)
            if (hoveredTargetWrap === wrap && hoveredTargetIdx !== null && hoveredTargetIdx !== idx) {
              const cur = getSlides()
              const swapped = cur.slice()
              const tmp = swapped[idx]
              swapped[idx] = swapped[hoveredTargetIdx]
              swapped[hoveredTargetIdx] = tmp
              replaceGridLine(view, wrap, cur, swapped, getFence())
            } else if (hoveredTargetWrap && hoveredTargetWrap !== wrap) {
              moveTileBetweenGrids(view, wrap, idx, hoveredTargetWrap, hoveredTargetIdx)
            } else if (dropGroupTarget) {
              // Extract this 1 tile from the column grid and merge it onto the target image/carousel
              // in ONE single atomic transaction (zero DOM detach or stale offset issues!).
              const cur = getSlides()
              const moved = cur[idx]
              if (!moved) return
              const liveRange = resolveLiveGridRange(view, wrap, cur, getFence())
              if (!liveRange) return
              const remaining = cur.filter((_, i) => i !== idx)
              const nextGridMd = formatGridReplacement(remaining, liveRange.openLine)
              dropGroupTarget.dispatchEvent(
                new CustomEvent('lumina-editor-bulk-image-drop', {
                  detail: {
                    sourceFrom: liveRange.from,
                    sourceTo: liveRange.to,
                    sourceInsert: nextGridMd,
                    slides: [moved]
                  }
                })
              )
            } else if (dropInEditor) {
              // Pull this single image OUT of the column grid and place it cleanly at the exact paragraph drop line!
              const cur = getSlides()
              const moved = cur[idx]
              if (!moved) return
              const liveRange = resolveLiveGridRange(view, wrap, cur, getFence())
              if (!liveRange) return
              const drop = resolveEditorLineDropPos(view, ue.clientX, ue.clientY)
              // Ignore dropping back inside the grid's own range
              if (drop.pos >= liveRange.from && drop.pos <= liveRange.to) return

              const remaining = cur.filter((_, i) => i !== idx)
              const nextGridMd = formatGridReplacement(remaining, liveRange.openLine)
              const movedMd = buildSlideMarkdown(moved)
              const insertText = drop.beforeLine ? `${movedMd}\n\n` : `\n\n${movedMd}`
              const changes =
                drop.pos < liveRange.from
                  ? [
                      { from: drop.pos, to: drop.pos, insert: insertText },
                      { from: liveRange.from, to: liveRange.to, insert: nextGridMd }
                    ]
                  : [
                      { from: liveRange.from, to: liveRange.to, insert: nextGridMd },
                      { from: drop.pos, to: drop.pos, insert: insertText }
                    ]
              const scroller =
                (view.dom?.closest?.('.editor-scroller') as HTMLElement | null) || view.scrollDOM
              const savedScrollTop = scroller.scrollTop
              view.dispatch({ changes, scrollIntoView: false })
              view.requestMeasure?.({
                read: () => null,
                write: () => {
                  scroller.scrollTop = savedScrollTop
                }
              })
            }
          }
        }

        window.addEventListener('pointermove', onMove)
        window.addEventListener('pointerup', onUp)
        window.addEventListener('pointercancel', onUp)
      })

      const mediaBox = document.createElement('div')
      mediaBox.className = 'cm-image-grid-media'

      const img = document.createElement('img')
      img.className = 'cm-image-grid-img'
      img.alt = slide.actualAlt
      img.decoding = 'async'
      img.loading = 'eager'
      img.draggable = false
      tileImgEls.push(img)

      const errBox = document.createElement('div')
      errBox.className = 'cm-image-grid-error'
      errBox.textContent = 'Image missing'
      errBox.style.display = 'none'
      tileErrEls.push(errBox)

      img.addEventListener('load', () => {
        errBox.style.display = 'none'
        img.style.display = 'block'
        grid.style.minHeight = ''
        const measured = wrap.offsetHeight
        if (this.groupKey && measured >= 40) {
          recordGridHeight(this.groupKey, measured)
        }
      })
      img.addEventListener('error', () => {
        img.style.display = 'none'
        errBox.style.display = 'flex'
      })
      img.addEventListener('click', (e) => {
        e.preventDefault()
        e.stopPropagation()
        if (pointerDragging) return
        openLightboxAt(idx, img)
      })

      // Load image source (sync cache hit or async local asset)
      if (this.helpers.isDirectImageUrl(slide.url)) {
        resolvedUrls.set(idx, slide.url)
        img.src = slide.url
      } else {
        const cached = this.helpers.getCachedAssetUrl?.(slide.url)
        if (cached) {
          resolvedUrls.set(idx, cached)
          img.decoding = 'sync'
          img.src = cached
        } else {
          this.helpers.resolveLocalAssetUrl(slide.url).then((url) => {
            if (!url) {
              img.style.display = 'none'
              errBox.style.display = 'flex'
              return
            }
            resolvedUrls.set(idx, url)
            img.src = url
          })
        }
      }

      const tileActions = document.createElement('div')
      tileActions.className = 'cm-image-grid-tile-actions'

      const removeTileBtn = document.createElement('button')
      removeTileBtn.type = 'button'
      removeTileBtn.className = 'cm-image-grid-tile-btn'
      removeTileBtn.setAttribute('data-lumina-tooltip', 'Remove from note (keeps file)')
      removeTileBtn.setAttribute('aria-label', 'Remove from note')
      removeTileBtn.innerHTML = GRID_ICONS.remove
      removeTileBtn.onmousedown = (e) => {
        e.preventDefault()
        e.stopPropagation()
      }
      removeTileBtn.onclick = (e) => {
        e.preventDefault()
        e.stopPropagation()
        if (view.state.readOnly) return
        const cur = getSlides()
        if (!cur[idx]) return
        const remaining = cur.filter((_, i) => i !== idx)
        replaceGridLine(view, wrap, cur, remaining, getFence())
      }
      tileActions.appendChild(removeTileBtn)

      if (!this.helpers.isDirectImageUrl(slide.url)) {
        const delTileBtn = document.createElement('button')
        delTileBtn.type = 'button'
        delTileBtn.className = 'cm-image-grid-tile-btn is-delete'
        delTileBtn.setAttribute('data-lumina-tooltip', 'Delete image permanently')
        delTileBtn.setAttribute('aria-label', 'Delete image permanently')
        delTileBtn.innerHTML = GRID_ICONS.trash
        delTileBtn.onmousedown = (e) => {
          e.preventDefault()
          e.stopPropagation()
        }
        delTileBtn.onclick = async (e) => {
          e.preventDefault()
          e.stopPropagation()
          if (view.state.readOnly) return
          const cur = getSlides()
          const target = cur[idx]
          if (!target) return
          const label = target.actualAlt || decodeAssetPath(target.url).split('/').pop() || 'this image'
          const confirmed = await requestConfirm({
            title: 'Delete image permanently?',
            message: `This will permanently delete "${label}" from your workspace assets and remove it from this note.`,
            confirmText: 'Delete',
            cancelText: 'Cancel',
            danger: true
          })
          if (!confirmed) return
          const latest = getSlides()
          const latestTarget = latest[idx] || target
          deleteUnusedAsset(view, latestTarget.url, this.helpers.isDirectImageUrl)
          const remaining = latest.filter((s) => s !== latestTarget)
          replaceGridLine(view, wrap, latest, remaining, getFence())
        }
        tileActions.appendChild(delTileBtn)
      }

      mediaBox.appendChild(img)
      mediaBox.appendChild(errBox)
      mediaBox.appendChild(tileActions)
      tile.appendChild(mediaBox)

      if (slide.actualAlt) {
        const cap = document.createElement('div')
        cap.className = 'cm-image-grid-caption'
        cap.textContent = slide.actualAlt
        tile.appendChild(cap)
      }

      grid.appendChild(tile)
    })

    wrap.__onAssetDeleted = (deletedPath: string) => {
      this.slides.forEach((slide, idx) => {
        if (decodeAssetPath(slide.url) === deletedPath) {
          resolvedUrls.delete(idx)
          if (tileImgEls[idx]) tileImgEls[idx].style.display = 'none'
          if (tileErrEls[idx]) tileErrEls[idx].style.display = 'flex'
        }
      })
    }

    // Smooth drag-and-drop into the grid from:
    // 1. Sidebar Images panel (`application/x-lumina-image`)
    // 2. Another image inside the editor (`application/x-lumina-image-from` / `-to`)
    // 3. OS image files (`Files`)
    grid.addEventListener('dragover', (e) => {
      if (pointerDragging) return
      const types = e.dataTransfer?.types
      if (
        types?.includes('application/x-lumina-image') ||
        types?.includes('application/x-lumina-image-from') ||
        types?.includes('Files')
      ) {
        e.preventDefault()
        e.stopPropagation()
        if (e.dataTransfer) {
          e.dataTransfer.dropEffect = types.includes('application/x-lumina-image-from') ? 'move' : 'copy'
        }
        grid.classList.add('is-grid-drop-target')
      }
    })
    grid.addEventListener('dragleave', (e) => {
      if (!grid.contains(e.relatedTarget as Node | null)) {
        grid.classList.remove('is-grid-drop-target')
      }
    })
    grid.addEventListener('drop', (e) => {
      grid.classList.remove('is-grid-drop-target')
      if (pointerDragging) return
      const dt = e.dataTransfer
      if (!dt) return

      // A. Sidebar image dragged in
      const sidebarRelPath = dt.getData('application/x-lumina-image')
      if (sidebarRelPath) {
        e.preventDefault()
        e.stopPropagation()
        const name = sidebarRelPath.split('/').pop()?.replace(/\.[^.]+$/, '') || 'Image'
        const newSlide: CarouselSlide = {
          altText: name,
          actualAlt: name,
          url: encodeMarkdownImageUrl(sidebarRelPath),
          from: 0,
          to: 0,
          align: 'center',
          width: 'auto'
        }
        const cur = getSlides()
        replaceGridLine(view, wrap, cur, [...cur, newSlide], getFence())
        return
      }

      // B. Image dragged from elsewhere in the editor -> move cleanly into the grid
      const srcFromStr = dt.getData('application/x-lumina-image-from')
      const srcToStr = dt.getData('application/x-lumina-image-to')
      if (srcFromStr && srcToStr) {
        const srcFrom = Number(srcFromStr)
        const srcTo = Number(srcToStr)
        const doc = view.state.doc
        if (Number.isFinite(srcFrom) && Number.isFinite(srcTo) && srcFrom >= 0 && srcTo <= doc.length) {
          const srcText = doc.sliceString(srcFrom, srcTo)
          const m = srcText.match(/!\[([^\]]*)\]\(([^)]+)\)/)
          if (m) {
            e.preventDefault()
            e.stopPropagation()
            const cur = getSlides()
            const fence = getFence()
            const targetFrom = fence ? fence.from : doc.lineAt(cur[0].from).from
            const targetTo = fence ? fence.to : doc.lineAt(cur[cur.length - 1].to).to
            if (srcFrom >= targetFrom && srcTo <= targetTo) return

            const srcLine = doc.lineAt(srcFrom)
            const delFrom = srcLine.text.trim() === srcText.trim() ? srcLine.from : srcFrom
            const delTo =
              srcLine.text.trim() === srcText.trim()
                ? srcLine.to < doc.length
                  ? srcLine.to + 1
                  : srcLine.to
                : srcTo
            const movedSlide: CarouselSlide = {
              altText: m[1],
              actualAlt: m[1].split('|')[0]?.trim() || '',
              url: m[2],
              from: 0,
              to: 0,
              align: 'center',
              width: 'auto'
            }
            const nextSlides = [...cur, movedSlide]
            const replacement = fence
              ? `${fence.openLine}\n${nextSlides.map((s) => buildSlideMarkdown(s)).join('\n')}\n\`\`\``
              : nextSlides.map((s) => buildSlideMarkdown(s)).join(' ')
            const scroller =
              (view.dom?.closest?.('.editor-scroller') as HTMLElement | null) || view.scrollDOM
            const savedScrollTop = scroller.scrollTop
            const changes =
              delFrom < targetFrom
                ? [
                    { from: delFrom, to: delTo, insert: '' },
                    { from: targetFrom, to: targetTo, insert: replacement }
                  ]
                : [
                    { from: targetFrom, to: targetTo, insert: replacement },
                    { from: delFrom, to: delTo, insert: '' }
                  ]
            view.dispatch({ changes, scrollIntoView: false })
            view.requestMeasure?.({
              read: () => null,
              write: () => {
                scroller.scrollTop = savedScrollTop
              }
            })
            return
          }
        }
      }

      // C. OS image files dropped onto the grid
      const files = Array.from(dt.files || []).filter((f) => f.type.startsWith('image/'))
      if (files.length > 0) {
        e.preventDefault()
        e.stopPropagation()
        void (async () => {
          const api = (window as any).api
          const added: CarouselSlide[] = []
          for (const file of files) {
            const alt = file.name.replace(/\.[^.]+$/, '') || 'Image'
            if (typeof api?.saveImage === 'function') {
              try {
                const buf = await file.arrayBuffer()
                const rel = await api.saveImage(new Uint8Array(buf), file.name)
                if (rel) {
                  added.push({
                    altText: alt,
                    actualAlt: alt,
                    url: encodeMarkdownImageUrl(rel),
                    from: 0,
                    to: 0,
                    align: 'center',
                    width: 'auto'
                  })
                }
              } catch {
                // skip failed file
              }
            }
          }
          if (added.length > 0) {
            const cur = getSlides()
            replaceGridLine(view, wrap, cur, [...cur, ...added], getFence())
          }
        })()
      }
    })

    wrap.appendChild(toolbar)
    wrap.appendChild(grid)

    const belowZone = document.createElement('div')
    belowZone.className = 'image-widget-below-zone'
    belowZone.setAttribute('data-lumina-tooltip', 'Click to write below')
    belowZone.addEventListener('mousedown', (e) => {
      e.preventDefault()
      e.stopPropagation()
      if (view.state.readOnly) return
      const doc = view.state.doc
      const fence = getFence()
      const liveSlides = getSlides()
      const endPos = fence
        ? Math.min(Math.max(0, fence.to), doc.length)
        : liveSlides.length > 0
          ? Math.min(Math.max(0, liveSlides[liveSlides.length - 1].to), doc.length)
          : doc.length
      const endLine = doc.lineAt(endPos)
      const nextLineNum = endLine.number + 1
      if (nextLineNum <= doc.lines && doc.line(nextLineNum).text.trim() === '') {
        view.dispatch({ selection: { anchor: doc.line(nextLineNum).from } })
      } else {
        view.dispatch({
          changes: { from: endLine.to, to: endLine.to, insert: '\n' },
          selection: { anchor: endLine.to + 1 }
        })
      }
      view.focus()
    })
    wrap.appendChild(belowZone)

    return wrap
  }

  ignoreEvent(): boolean {
    return true
  }
}
