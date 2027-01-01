/**
 * =========================================================================================
 * Instagram-Style Inline Image Carousel Widget (`imageCarouselWidget.ts`)
 * =========================================================================================
 *
 * Groups 2+ consecutive standalone centered Markdown images into a sleek, DRY carousel
 * directly inside the CodeMirror 6 editor:
 * - One crisp slide visible at a time with subtle < / > arrows, 1/N pill, and dots.
 * - Click image to open the borderless floating lightbox carousel at the active slide.
 * - Inline caption click-to-rename updates that slide's Markdown `![alt|...](url)`.
 * - Hover toolbar: Edit Source (jumps caret to active slide line), Copy, Delete.
 * - Touch swipe support (>= 40px).
 * =========================================================================================
 */

import { WidgetType, type EditorView } from '@codemirror/view'
import { openImageLightbox } from '../../../core/mermaid/imageLightbox'
import { requestConfirm } from '../../modals/Confirm'
import { copyImageToClipboard } from './imageClipboard'
import { decodeAssetPath, encodeMarkdownImageUrl } from '../utils/assetUrl'
import { buildGroupKey, buildSlideMarkdown } from './imageFenceUtils'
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

export interface CarouselSlide {
  altText: string
  actualAlt: string
  url: string
  from: number
  to: number
  align: string
  width: string
}

export interface CarouselHelpers {
  isDirectImageUrl: (url: string) => boolean
  resolveLocalAssetUrl: (rawUrl: string) => Promise<string | null>
  getCachedAssetUrl?: (rawUrl: string) => string | null
  onToggleSeparate?: (view: EditorView, groupKey: string) => void
  onSwitchToColumns?: (view: EditorView, slides: CarouselSlide[]) => void
  onEditSource?: (view: EditorView, from: number, to: number) => void
  onMutateCarouselGroup?: (
    view: EditorView,
    change:
      | { from: number; to: number; insert: string }
      | Array<{ from: number; to: number; insert: string }>,
    oldKey: string | string[],
    nextKey: string | null,
    selectionAnchor?: number
  ) => void
  getAlignment?: (groupKey: string) => 'left' | 'center' | 'right' | undefined
  setAlignment?: (groupKey: string, align: 'left' | 'center' | 'right') => void
}

const ICONS = {
  layers: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="13" height="13" rx="2"/><path d="M8 21h10a3 3 0 0 0 3-3V8"/></svg>`,
  add: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
  columns: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="7.5" height="16" rx="1.5"/><rect x="13.5" y="4" width="7.5" height="16" rx="1.5"/></svg>`,
  separate: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>`,
  prev: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>`,
  next: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>`,
  alignLeft: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="17" y1="12" x2="3" y2="12"/><polyline points="8 7 3 12 8 17"/><line x1="21" y1="19" x2="21" y2="5"/></svg>`,
  alignCenter: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="21" y1="12" x2="3" y2="12"/><polyline points="8 7 3 12 8 17"/><polyline points="16 17 21 12 16 7"/></svg>`,
  alignRight: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="7" y1="12" x2="21" y2="12"/><polyline points="16 7 21 12 16 17"/><line x1="3" y1="19" x2="3" y2="5"/></svg>`,
  code: `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>`,
  copy: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`,
  check: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
  remove: `<svg width="11.5" height="11.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
  trash: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`
}

function updateAllSlidesMeta(
  view: EditorView,
  slides: CarouselSlide[],
  newAlign?: 'left' | 'center' | 'right',
  newWidth?: string
): void {
  if (slides.length === 0) return
  const docLen = view.state.doc.length
  const changes = slides
    .filter((s) => s.from >= 0 && s.to <= docLen)
    .map((slide) => {
      const finalWidth = newWidth !== undefined ? newWidth : slide.width
      const finalAlign = newAlign !== undefined ? newAlign : slide.align
      const parts = [slide.actualAlt]
      if (finalWidth && finalWidth !== 'auto') parts.push(finalWidth)
      if (finalAlign && finalAlign !== 'center') parts.push(finalAlign)
      return {
        from: slide.from,
        to: slide.to,
        insert: `![${parts.join('|')}](${slide.url})`
      }
    })
  if (changes.length > 0) {
    view.dispatch({ changes })
  }
}

function renameSlideInView(view: EditorView, slide: CarouselSlide, newAlt: string): void {
  const replacement = buildSlideMarkdown(slide, newAlt)
  const docLen = view.state.doc.length
  if (slide.from < 0 || slide.to > docLen) return
  view.dispatch({
    changes: { from: slide.from, to: slide.to, insert: replacement }
  })
}

function reorderSlidesInView(
  view: EditorView,
  slides: CarouselSlide[],
  fromIdx: number,
  toIdx: number,
  helpers?: CarouselHelpers,
  oldGroupKey?: string
): CarouselSlide[] | null {
  if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= slides.length || toIdx >= slides.length) {
    return null
  }
  const reordered = slides.slice()
  const [moved] = reordered.splice(fromIdx, 1)
  reordered.splice(toIdx, 0, moved)
  const doc = view.state.doc
  const firstLine = doc.lineAt(Math.min(Math.max(0, slides[0].from), doc.length))
  const lastLine = doc.lineAt(Math.min(Math.max(0, slides[slides.length - 1].to), doc.length))
  const replacement = reordered
    .map((s) => buildSlideMarkdown(s, s.actualAlt))
    .join('\n')
  const nextGroupKey = buildGroupKey(reordered)
  if (oldGroupKey && helpers?.getAlignment && helpers?.setAlignment) {
    const prevAlign = helpers.getAlignment(oldGroupKey)
    if (prevAlign) helpers.setAlignment(nextGroupKey, prevAlign)
  }
  if (helpers?.onMutateCarouselGroup) {
    helpers.onMutateCarouselGroup(
      view,
      { from: firstLine.from, to: lastLine.to, insert: replacement },
      oldGroupKey || buildGroupKey(slides),
      nextGroupKey
    )
  } else {
    view.dispatch({
      changes: { from: firstLine.from, to: lastLine.to, insert: replacement },
      scrollIntoView: false
    })
  }
  return reordered
}

function deleteUnusedLocalAsset(_view: EditorView, rawUrl: string, isDirect: (u: string) => boolean): void {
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
          console.error('Failed to delete carousel asset:', err)
        }
      })
  }
}

function saveFilesAndInsert(
  view: EditorView,
  files: File[],
  insertPos: number
): void {
  const imageFiles = files.filter((f) => f.type.startsWith('image/'))
  if (imageFiles.length === 0) return

  const processAll = async () => {
    const snippets: string[] = []
    for (const file of imageFiles) {
      const name = file.name.replace(/\.[^.]+$/, '') || 'Image'
      try {
        const api = (window as any).api
        const buf = await file.arrayBuffer()
        let savedPath: string | null = null
        if (typeof api?.saveImage === 'function') {
          savedPath = await api.saveImage(new Uint8Array(buf), file.name)
        } else if (typeof api?.saveAsset === 'function') {
          const res = await api.saveAsset(file.name, new Uint8Array(buf))
          savedPath = typeof res === 'string' ? res : res?.path || res?.relativePath || null
        }
        if (savedPath) {
          snippets.push(`![${name}](${encodeMarkdownImageUrl(savedPath)})`)
          continue
        }
      } catch {
        // Fallback to data URL below
      }
      const dataUrl = await new Promise<string | null>((resolve) => {
        const reader = new FileReader()
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null)
        reader.onerror = () => resolve(null)
        reader.readAsDataURL(file)
      })
      if (dataUrl) snippets.push(`![${name}](${dataUrl})`)
    }
    if (snippets.length === 0) return
    const insertText = `\n${snippets.join('\n')}`
    const safePos = Math.max(0, Math.min(insertPos, view.state.doc.length))
    // Keep selection safely outside the album so adding/dropping never ungroups existing images
    const endPos = safePos + insertText.length
    const needsNewlineAfter = endPos < view.state.doc.length ? false : true
    const finalInsert = needsNewlineAfter ? `${insertText}\n` : insertText
    view.dispatch({
      changes: { from: safePos, to: safePos, insert: finalInsert },
      selection: { anchor: safePos + finalInsert.length }
    })
  }

  void processAll()
}

const carouselHeightCache = new Map<string, number>()
const carouselActiveIndexCache = new Map<string, number>()
function setCarouselActiveIndex(key: string, idx: number): void {
  if (!key) return
  if (carouselActiveIndexCache.has(key)) carouselActiveIndexCache.delete(key)
  carouselActiveIndexCache.set(key, idx)
  if (carouselActiveIndexCache.size > 200) {
    const oldest = carouselActiveIndexCache.keys().next().value
    if (oldest !== undefined) carouselActiveIndexCache.delete(oldest)
  }
}

export class ImageCarouselWidget extends WidgetType {
  readonly slides: CarouselSlide[]
  readonly groupKey: string
  private readonly helpers: CarouselHelpers

  constructor(slides: CarouselSlide[], helpers: CarouselHelpers, groupKey = '') {
    super()
    this.slides = slides
    this.helpers = helpers
    this.groupKey = groupKey
  }

  get estimatedHeight(): number {
    return (this.groupKey && carouselHeightCache.get(this.groupKey)) || 320
  }

  eq(other: ImageCarouselWidget): boolean {
    if (other.slides.length !== this.slides.length) return false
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
    const host = dom as HTMLElement & { __carouselSlides?: CarouselSlide[] }
    const prev = host.__carouselSlides
    if (!prev || prev.length !== this.slides.length) return false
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
    host.__carouselSlides = this.slides
    return true
  }

  toDOM(view: EditorView): HTMLElement {
    const savedIdx = this.groupKey ? carouselActiveIndexCache.get(this.groupKey) : undefined
    let activeIdx =
      typeof savedIdx === 'number' && Number.isFinite(savedIdx)
        ? Math.max(0, Math.min(savedIdx, this.slides.length - 1))
        : 0
    const resolvedUrls = new Map<number, string>()

    const wrap = document.createElement('div') as HTMLDivElement & {
      __carouselSlides?: CarouselSlide[]
    }
    wrap.__carouselSlides = this.slides
    const getSlides = () => wrap.__carouselSlides || this.slides
    wrap.className = 'cm-image-carousel-wrapper'
    wrap.setAttribute('contenteditable', 'false')
    wrap.addEventListener('mousedown', (e) => e.stopPropagation())

    const frame = document.createElement('div')
    frame.className = 'cm-image-carousel-frame'
    // Reserve known/estimated height before image decodes so CM6 measure() never oscillates
    frame.style.minHeight = `${Math.max(140, this.estimatedHeight - 12)}px`

    const img = document.createElement('img')
    img.className = 'cm-image-carousel-img'
    img.draggable = false
    img.decoding = 'async'
    img.loading = 'eager'

    const counter = document.createElement('span')
    counter.className = 'cm-image-carousel-counter'

    const counterText = document.createElement('span')
    counter.appendChild(counterText)

    // --- Floating Image Action Panel (shared module: ./imageToolbar.ts) ---
    const toolbar = createImageToolbar()

    const makeToolBtn = (icon: string, label: string, onClick: (btn: HTMLButtonElement) => void) =>
      createImageToolbarButton({
        icon,
        label,
        onClick: (_e, btn) => onClick(btn)
      })

    const srcBtn = makeToolBtn(ICONS.code, 'Edit markdown source', () => {
      const slides = getSlides()
      const first = slides[0]
      const last = slides[slides.length - 1]
      if (!first || !last) return
      if (this.helpers.onEditSource) {
        this.helpers.onEditSource(view, first.from, last.to)
        return
      }
      const slide = slides[activeIdx] || first
      const insidePos = slide.from < slide.to ? slide.from + 1 : slide.from
      view.dispatch({ selection: { anchor: insidePos } })
      view.focus()
    })

    const copyBtn = makeToolBtn(ICONS.copy, 'Copy image', async (btn) => {
      const slide = getSlides()[activeIdx]
      if (!slide) return
      const src = resolvedUrls.get(activeIdx) || slide.url
      try {
        await copyImageToClipboard(src, () => {
          btn.innerHTML = ICONS.check
          window.setTimeout(() => {
            btn.innerHTML = ICONS.copy
          }, 1200)
        })
      } catch {
        // Ignore clipboard errors gracefully
      }
    })

    const removeActiveSlideFromNote = (deleteAssetFile: boolean) => {
      if (view.state.readOnly) return
      const scroller = (view.dom?.closest?.('.editor-scroller') as HTMLElement | null) || view.scrollDOM
      const savedScrollTop = scroller.scrollTop
      const slides = getSlides()
      const slide = slides[activeIdx]
      if (!slide) return
      // Carry over current alignment to the remaining groupKey so removing 1 slide
      // from a left/right-aligned carousel never snaps the remaining slides to center.
      const remaining = slides.filter((_, idx) => idx !== activeIdx)
      let nextKey: string | null = null
      if (remaining.length >= 2) {
        nextKey = remaining.map((s) => s.url).slice().sort().join('|')
        if (nextKey !== this.groupKey) {
          this.helpers.setAlignment?.(nextKey, currentAlign)
        }
        // Stay on the nearest slide (e.g. removing #20 lands on #19, never jumps back to #1)
        setCarouselActiveIndex(nextKey, Math.max(0, Math.min(activeIdx, remaining.length - 1)))
      }
      if (deleteAssetFile) {
        deleteUnusedLocalAsset(view, slide.url, this.helpers.isDirectImageUrl)
      }
      const doc = view.state.doc
      const sel = view.state.selection.main
      const line = doc.lineAt(slide.from)
      const from = line.from
      const fullTo = line.to < doc.length ? line.to + 1 : line.to
      const selTouches = sel.from <= fullTo && sel.to >= from
      const nextNonEmpty = fullTo < doc.length && doc.lineAt(fullTo).text.trim().length > 0
      const to = selTouches && nextNonEmpty ? line.to : fullTo
      if (this.helpers.onMutateCarouselGroup) {
        this.helpers.onMutateCarouselGroup(
          view,
          { from, to, insert: '' },
          this.groupKey,
          nextKey,
          selTouches && nextNonEmpty ? from : undefined
        )
      } else {
        view.dispatch({
          changes: { from, to, insert: '' },
          ...(selTouches && nextNonEmpty ? { selection: { anchor: from } } : {}),
          scrollIntoView: false
        })
        scroller.scrollTop = savedScrollTop
        requestAnimationFrame(() => {
          scroller.scrollTop = savedScrollTop
        })
      }
    }

    const removeBtn = makeToolBtn(ICONS.remove, 'Remove slide from note (keeps file)', () => {
      removeActiveSlideFromNote(false)
    })

    const delBtn = makeToolBtn(ICONS.trash, 'Delete image permanently', async () => {
      if (view.state.readOnly) return
      const slide = getSlides()[activeIdx]
      if (!slide) return
      if (this.helpers.isDirectImageUrl(slide.url)) {
        removeActiveSlideFromNote(false)
        return
      }
      const label = slide.actualAlt || decodeAssetPath(slide.url).split('/').pop() || 'this image'
      const confirmed = await requestConfirm({
        title: 'Delete image permanently?',
        message: `This will permanently delete "${label}" from your workspace assets and remove it from this note.`,
        confirmText: 'Delete',
        cancelText: 'Cancel',
        danger: true
      })
      if (!confirmed) return
      removeActiveSlideFromNote(true)
    })
    delBtn.classList.add('delete')

    let currentAlign: 'left' | 'center' | 'right' =
      this.helpers.getAlignment?.(this.groupKey) ??
      (this.slides[0]?.align === 'left' || this.slides[0]?.align === 'right'
        ? this.slides[0].align
        : 'center')

    const setAlbumAlign = (align: 'left' | 'center' | 'right', persist = true) => {
      currentAlign = align
      wrap.classList.remove('align-left', 'align-center', 'align-right')
      wrap.classList.add(`align-${align}`)
      btnLeft.classList.toggle('active', align === 'left')
      btnCenter.classList.toggle('active', align === 'center')
      btnRight.classList.toggle('active', align === 'right')
      if (persist) {
        this.helpers.setAlignment?.(this.groupKey, align)
        updateAllSlidesMeta(view, getSlides(), align, undefined)
      }
    }

    const btnLeft = makeToolBtn(ICONS.alignLeft, 'Align left', () => setAlbumAlign('left'))
    const btnCenter = makeToolBtn(ICONS.alignCenter, 'Center', () => setAlbumAlign('center'))
    const btnRight = makeToolBtn(ICONS.alignRight, 'Align right', () => setAlbumAlign('right'))
    setAlbumAlign(currentAlign, false)

    const divider = createImageToolbarDivider()

    const addBtn = makeToolBtn(ICONS.add, 'Add images to album', () => {
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = 'image/*'
      input.multiple = true
      input.onchange = () => {
        const files = Array.from(input.files || [])
        const lastSlide = this.slides[this.slides.length - 1]
        if (files.length > 0 && lastSlide) {
          saveFilesAndInsert(view, files, lastSlide.to)
        }
      }
      input.click()
    })

    const columnsBtn = makeToolBtn(ICONS.columns, 'Side-by-side columns', () => {
      this.helpers.onSwitchToColumns?.(view, getSlides())
    })

    const separateBtn = makeToolBtn(ICONS.separate, 'Separate images', () => {
      this.helpers.onToggleSeparate?.(view, this.groupKey)
    })

    toolbar.appendChild(btnLeft)
    toolbar.appendChild(btnCenter)
    toolbar.appendChild(btnRight)
    toolbar.appendChild(divider)
    toolbar.appendChild(addBtn)
    toolbar.appendChild(columnsBtn)
    toolbar.appendChild(separateBtn)
    toolbar.appendChild(srcBtn)
    toolbar.appendChild(copyBtn)
    toolbar.appendChild(createImageToolbarDivider())
    toolbar.appendChild(removeBtn)
    toolbar.appendChild(delBtn)

    // --- Arrows ---
    const prevBtn = document.createElement('button')
    prevBtn.type = 'button'
    prevBtn.className = 'cm-image-carousel-nav prev'
    prevBtn.setAttribute('aria-label', 'Previous image')
    prevBtn.innerHTML = ICONS.prev

    const nextBtn = document.createElement('button')
    nextBtn.type = 'button'
    nextBtn.className = 'cm-image-carousel-nav next'
    nextBtn.setAttribute('aria-label', 'Next image')
    nextBtn.innerHTML = ICONS.next

    // --- Overlay inside bottom edge of image (dots + subtle name) ---
    const overlayBottom = document.createElement('div')
    overlayBottom.className = 'cm-image-carousel-overlay'

    const dotsWrap = document.createElement('div')
    dotsWrap.className = 'cm-image-carousel-dots'
    const dotButtons = this.slides.map((_, idx) => {
      const dot = document.createElement('button')
      dot.type = 'button'
      dot.className = 'cm-image-carousel-dot'
      dot.setAttribute('aria-label', `Slide ${idx + 1}`)
      dot.onmousedown = (e) => {
        e.preventDefault()
        e.stopPropagation()
      }
      dot.onclick = (e) => {
        e.preventDefault()
        e.stopPropagation()
        setSlide(idx)
      }
      dotsWrap.appendChild(dot)
      return dot
    })

    const caption = document.createElement('span')
    caption.className = 'cm-image-carousel-caption'
    caption.setAttribute('data-lumina-tooltip', 'Click to rename caption')
    caption.style.pointerEvents = 'auto'
    caption.style.cursor = 'text'
    caption.addEventListener('mousedown', (e) => e.stopPropagation())
    caption.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      const slide = this.slides[activeIdx]
      if (!slide) return
      const input = document.createElement('input')
      input.type = 'text'
      input.className = 'cm-image-carousel-caption-input'
      input.value = slide.actualAlt
      input.placeholder = 'Image name…'
      caption.style.display = 'none'
      overlayBottom.appendChild(input)
      input.focus()
      input.select()
      let finished = false
      const finish = (commit: boolean) => {
        if (finished) return
        finished = true
        const val = input.value.trim()
        input.remove()
        caption.style.display = val ? 'inline-block' : 'none'
        if (commit && val !== slide.actualAlt) {
          renameSlideInView(view, slide, val)
        }
      }
      input.addEventListener('mousedown', (e) => e.stopPropagation())
      input.addEventListener('click', (e) => e.stopPropagation())
      input.addEventListener('keydown', (e) => {
        e.stopPropagation()
        if (e.key === 'Enter') {
          e.preventDefault()
          finish(true)
        } else if (e.key === 'Escape') {
          e.preventDefault()
          finish(false)
        }
      })
      input.addEventListener('blur', () => finish(true))
    })

    const errorBanner = document.createElement('div')
    errorBanner.className = 'cm-image-carousel-error'
    errorBanner.style.display = 'none'
    const errorMsg = document.createElement('span')
    const retryBtn = document.createElement('button')
    retryBtn.type = 'button'
    retryBtn.className = 'cm-image-carousel-retry'
    retryBtn.textContent = 'Retry'
    retryBtn.onclick = (e) => {
      e.preventDefault()
      e.stopPropagation()
      errorBanner.style.display = 'none'
      img.style.display = 'block'
      resolvedUrls.delete(activeIdx)
      loadSlideSrc(activeIdx)
    }
    errorBanner.appendChild(errorMsg)
    errorBanner.appendChild(retryBtn)

    img.addEventListener('error', () => {
      const slide = this.slides[activeIdx]
      errorMsg.textContent = `Could not load ${slide?.actualAlt || 'image'}`
      img.style.display = 'none'
      errorBanner.style.display = 'flex'
      frame.style.minHeight = ''
    })
    img.addEventListener('load', () => {
      errorBanner.style.display = 'none'
      img.style.display = 'block'
      frame.style.minHeight = ''
      const measured = wrap.offsetHeight || frame.offsetHeight
      if (this.groupKey && measured >= 40) {
        carouselHeightCache.set(this.groupKey, Math.round(measured))
      }
      view.requestMeasure?.()
    })

    const loadSlideSrc = (idx: number) => {
      const slide = this.slides[idx]
      if (!slide) return
      if (this.helpers.isDirectImageUrl(slide.url)) {
        resolvedUrls.set(idx, slide.url)
        if (idx === activeIdx) img.src = slide.url
        return
      }
      const cached = resolvedUrls.get(idx) || this.helpers.getCachedAssetUrl?.(slide.url)
      if (cached) {
        resolvedUrls.set(idx, cached)
        if (idx === activeIdx) img.src = cached
        return
      }
      this.helpers.resolveLocalAssetUrl(slide.url).then((url) => {
        if (!url) {
          if (idx === activeIdx) {
            errorMsg.textContent = `Image not found`
            img.style.display = 'none'
            errorBanner.style.display = 'flex'
          }
          return
        }
        resolvedUrls.set(idx, url)
        if (idx === activeIdx) img.src = url
      })
    }

    const setSlide = (idx: number) => {
      const liveSlides = getSlides()
      activeIdx = (idx + liveSlides.length) % liveSlides.length
      if (this.groupKey) {
        setCarouselActiveIndex(this.groupKey, activeIdx)
      }
      const slide = liveSlides[activeIdx]
      counterText.textContent = `${activeIdx + 1} / ${this.slides.length}`
      img.alt = slide.actualAlt
      caption.textContent = slide.actualAlt || ''
      caption.style.display = slide.actualAlt ? 'inline-block' : 'none'
      dotButtons.forEach((d, i) => d.classList.toggle('is-active', i === activeIdx))
      loadSlideSrc(activeIdx)
      // Preload adjacent slides for snappy Instagram-like flipping
      loadSlideSrc((activeIdx + 1) % this.slides.length)
      loadSlideSrc((activeIdx - 1 + this.slides.length) % this.slides.length)
    }

    prevBtn.onmousedown = (e) => {
      e.preventDefault()
      e.stopPropagation()
    }
    prevBtn.onclick = (e) => {
      e.preventDefault()
      e.stopPropagation()
      setSlide(activeIdx - 1)
    }
    nextBtn.onmousedown = (e) => {
      e.preventDefault()
      e.stopPropagation()
    }
    nextBtn.onclick = (e) => {
      e.preventDefault()
      e.stopPropagation()
      setSlide(activeIdx + 1)
    }

    // 2-finger horizontal trackpad swipe support
    let lastSwipeAt = 0
    let swipeAccumX = 0
    frame.addEventListener(
      'wheel',
      (e: WheelEvent) => {
        if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) * 1.2 || Math.abs(e.deltaX) <= 4) {
          swipeAccumX = 0
          return
        }
        e.preventDefault()
        const now = Date.now()
        if (now - lastSwipeAt < 340) return
        swipeAccumX += e.deltaX
        if (Math.abs(swipeAccumX) >= 32) {
          setSlide(swipeAccumX > 0 ? activeIdx + 1 : activeIdx - 1)
          swipeAccumX = 0
          lastSwipeAt = now
        }
      },
      { passive: false }
    )

    // Touch swipe support (touch only; mouse/pen drag moves the entire carousel group)
    let touchStartX: number | null = null
    frame.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch') return
      if ((e.target as HTMLElement)?.closest('button')) return
      touchStartX = e.clientX
    })
    frame.addEventListener('pointerup', (e) => {
      if (touchStartX === null) return
      const dx = e.clientX - touchStartX
      touchStartX = null
      if (Math.abs(dx) >= 40) {
        setSlide(dx < 0 ? activeIdx + 1 : activeIdx - 1)
      }
    })

    // Pointer-based bulk drag of the entire grouped carousel onto another image, carousel, or ```images grid
    // (quick click < 8px still opens Lightbox normally)
    let carouselDragged = false
    img.addEventListener('pointerdown', (e: PointerEvent) => {
      if (e.button !== 0 || e.pointerType === 'touch' || view.state.readOnly) return
      const startX = e.clientX
      const startY = e.clientY
      let started = false
      let ghost: HTMLDivElement | null = null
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
          carouselDragged = true
          document.body.style.cursor = 'grabbing'
          const liveCount = getSlides().length
          const rect = img.getBoundingClientRect()
          ghost = document.createElement('div')
          ghost.style.cssText = `position:fixed;left:${rect.left}px;top:${rect.top}px;width:${Math.min(rect.width, 172)}px;pointer-events:none;z-index:999999;border-radius:8px;overflow:hidden;box-shadow:0 14px 36px rgba(0,0,0,0.48);border:2px solid var(--text-accent, #6366f1);opacity:0.92;`
          const ghostImg = img.cloneNode(true) as HTMLImageElement
          ghostImg.style.cssText = 'display:block;width:100%;height:auto;max-height:130px;object-fit:cover;'
          const badge = document.createElement('span')
          badge.textContent = `${liveCount} images`
          badge.style.cssText = 'position:absolute;top:5px;right:5px;padding:2px 7px;border-radius:999px;background:var(--text-accent, #6366f1);color:#fff;font-size:10.5px;font-weight:700;box-shadow:0 2px 8px rgba(0,0,0,0.35);'
          ghost.appendChild(ghostImg)
          ghost.appendChild(badge)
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
        if (targetCarousel && targetCarousel !== wrap && view.dom.contains(targetCarousel)) {
          hoveredCarousel = targetCarousel
          targetCarousel.classList.add('is-drop-target')
          return
        }
        const targetCard = hit?.closest('.cm-image-card') as HTMLElement | null
        if (targetCard && view.dom.contains(targetCard)) {
          hoveredCard = targetCard
          targetCard.classList.add('is-drop-target')
          return
        }
        if (!hit?.closest('.cm-image-carousel-wrapper')) {
          const editorEl = hit?.closest('.cm-editor, .editor-scroller') as HTMLElement | null
          if (editorEl) {
            overEditorText = true
            updateEditorDropIndicator(editorEl, ev.clientY, `Move ${getSlides().length} images here`)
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
          carouselDragged = false
        }, 60)

        const liveSlides = getSlides()
        if (liveSlides.length === 0) return
        const doc = view.state.doc
        const firstLine = doc.lineAt(Math.max(0, Math.min(liveSlides[0].from, doc.length)))
        const lastLine = doc.lineAt(
          Math.max(0, Math.min(liveSlides[liveSlides.length - 1].to, doc.length))
        )
        let delFrom = firstLine.from
        let delTo = lastLine.to
        if (delTo < doc.length && doc.sliceString(delTo, delTo + 1) === '\n') {
          delTo += 1
        } else if (delFrom > 0 && doc.sliceString(delFrom - 1, delFrom) === '\n') {
          delFrom -= 1
        }

        const targetEl = targetGrid || targetCarousel || targetCard
        if (targetEl) {
          targetEl.dispatchEvent(
            new CustomEvent('lumina-editor-bulk-image-drop', {
              detail: {
                sourceFrom: delFrom,
                sourceTo: delTo,
                sourceGroupKey: this.groupKey,
                slides: liveSlides
              }
            })
          )
          return
        }

        if (dropInEditor) {
          const drop = resolveEditorLineDropPos(view, ue.clientX, ue.clientY)
          if (drop.pos >= firstLine.from && drop.pos <= lastLine.to) return
          const blockMd = doc.sliceString(firstLine.from, lastLine.to)
          const insertText = drop.beforeLine ? `${blockMd}\n\n` : `\n\n${blockMd}`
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
          setCarouselActiveIndex(this.groupKey, activeIdx)
          if (this.helpers.onMutateCarouselGroup) {
            this.helpers.onMutateCarouselGroup(view, changes, this.groupKey, this.groupKey)
          } else {
            view.dispatch({ changes, scrollIntoView: false })
          }
        }
      }

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
    })

    // Accept another carousel (bulk), standalone image, or column tile dropped directly onto this carousel -> merge atomically
    wrap.addEventListener('lumina-editor-bulk-image-drop', (e: Event) => {
      if (view.state.readOnly) return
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
      const liveSlides = getSlides()
      if (liveSlides.length === 0) return
      const doc = view.state.doc
      const firstLine = doc.lineAt(Math.max(0, Math.min(liveSlides[0].from, doc.length)))
      const lastLine = doc.lineAt(
        Math.max(0, Math.min(liveSlides[liveSlides.length - 1].to, doc.length))
      )
      const srcFrom = Math.max(0, Math.min(detail.sourceFrom, doc.length))
      const srcTo = Math.max(srcFrom, Math.min(detail.sourceTo, doc.length))
      const srcInsert = typeof detail.sourceInsert === 'string' ? detail.sourceInsert : ''
      if (srcFrom <= lastLine.to && srcTo >= firstLine.from) return

      const existingNorms = new Set(liveSlides.map((s) => decodeAssetPath(s.url)))
      const uniqueIncoming = detail.slides.filter((s) => {
        const norm = decodeAssetPath(s.url)
        if (existingNorms.has(norm)) return false
        existingNorms.add(norm)
        return true
      })
      if (uniqueIncoming.length === 0) return

      const inheritedWidth = liveSlides[0]?.width
      const newLines = uniqueIncoming
        .map((s) => {
          const parts = [(s.actualAlt || 'Image').trim() || 'Image']
          if (inheritedWidth && inheritedWidth !== 'auto') parts.push(inheritedWidth)
          if (currentAlign !== 'center') parts.push(currentAlign)
          return `![${parts.join('|')}](${s.url})`
        })
        .join('\n')

      const nextKey = [...liveSlides, ...uniqueIncoming]
        .map((s) => s.url)
        .slice()
        .sort()
        .join('|')
      if (nextKey !== this.groupKey) {
        this.helpers.setAlignment?.(nextKey, currentAlign)
      }
      setCarouselActiveIndex(nextKey, activeIdx)

      const changes =
        srcFrom < lastLine.to
          ? [
              { from: srcFrom, to: srcTo, insert: srcInsert },
              { from: lastLine.to, to: lastLine.to, insert: `\n${newLines}` }
            ]
          : [
              { from: lastLine.to, to: lastLine.to, insert: `\n${newLines}` },
              { from: srcFrom, to: srcTo, insert: srcInsert }
            ]
      const oldKeys = detail.sourceGroupKey
        ? [this.groupKey, detail.sourceGroupKey]
        : [this.groupKey]

      if (this.helpers.onMutateCarouselGroup) {
        this.helpers.onMutateCarouselGroup(view, changes, oldKeys, nextKey)
      } else {
        view.dispatch({ changes, scrollIntoView: false })
      }
    })

    // Accept sidebar image dropped directly on top of this carousel -> append to group
    wrap.addEventListener('lumina-sidebar-image-group-drop', (e: Event) => {
      if (view.state.readOnly) return
      const detail = (e as CustomEvent<{ relPath?: string; alt?: string }>).detail
      if (!detail?.relPath) return
      const liveSlides = getSlides()
      const lastSlide = liveSlides[liveSlides.length - 1]
      if (!lastSlide) return
      const doc = view.state.doc
      const lastLine = doc.lineAt(Math.min(Math.max(0, lastSlide.to), doc.length))
      const encodedUrl = encodeMarkdownImageUrl(detail.relPath)
      const normNew = decodeAssetPath(encodedUrl)
      // Prevent duplicating an image that is already in this carousel
      if (liveSlides.some((s) => decodeAssetPath(s.url) === normNew)) {
        return
      }
      const newAlt = (detail.alt || 'Image').trim() || 'Image'
      const inheritedWidth = liveSlides[0]?.width
      const parts = [newAlt]
      if (inheritedWidth && inheritedWidth !== 'auto') parts.push(inheritedWidth)
      if (currentAlign !== 'center') parts.push(currentAlign)
      const newMd = `![${parts.join('|')}](${encodedUrl})`
      const nextKey = [...liveSlides.map((s) => s.url), encodedUrl].slice().sort().join('|')
      if (nextKey !== this.groupKey) {
        this.helpers.setAlignment?.(nextKey, currentAlign)
      }
      carouselActiveIndexCache.set(nextKey, activeIdx)
      if (this.helpers.onMutateCarouselGroup) {
        this.helpers.onMutateCarouselGroup(
          view,
          { from: lastLine.to, to: lastLine.to, insert: `\n${newMd}` },
          this.groupKey,
          nextKey
        )
      } else {
        const scroller =
          (view.dom?.closest?.('.editor-scroller') as HTMLElement | null) || view.scrollDOM
        const savedScrollTop = scroller.scrollTop
        view.dispatch({
          changes: { from: lastLine.to, to: lastLine.to, insert: `\n${newMd}` },
          scrollIntoView: false
        })
        scroller.scrollTop = savedScrollTop
        requestAnimationFrame(() => {
          scroller.scrollTop = savedScrollTop
        })
      }
    })

    // Drop image files OR another separated image card directly onto the album to append it
    frame.addEventListener('dragover', (e) => {
      if (
        e.dataTransfer?.types?.includes('Files') ||
        e.dataTransfer?.types?.includes('application/x-lumina-image-from')
      ) {
        e.preventDefault()
        e.stopPropagation()
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
        frame.classList.add('is-drop-target')
      }
    })
    frame.addEventListener('dragleave', () => {
      frame.classList.remove('is-drop-target')
    })
    frame.addEventListener('drop', (e) => {
      frame.classList.remove('is-drop-target')
      const lastSlide = this.slides[this.slides.length - 1]
      const srcFromStr = e.dataTransfer?.getData('application/x-lumina-image-from')
      const srcToStr = e.dataTransfer?.getData('application/x-lumina-image-to')
      if (srcFromStr && srcToStr && lastSlide) {
        e.preventDefault()
        e.stopPropagation()
        const srcFrom = Number(srcFromStr)
        const srcTo = Number(srcToStr)
        const doc = view.state.doc
        if (Number.isFinite(srcFrom) && Number.isFinite(srcTo) && srcTo <= doc.length) {
          const srcLine = doc.lineAt(srcFrom)
          const srcText = doc.sliceString(srcFrom, srcTo)
          const targetLine = doc.lineAt(lastSlide.to)
          const delFrom = srcLine.from
          const delTo = srcLine.to < doc.length ? srcLine.to + 1 : srcLine.to
          if (delFrom > targetLine.to) {
            const insertText = `\n${srcText}`
            const afterPos = targetLine.to + insertText.length
            view.dispatch({
              changes: [
                { from: delFrom, to: delTo, insert: '' },
                { from: targetLine.to, to: targetLine.to, insert: `${insertText}\n` }
              ],
              selection: { anchor: afterPos + 1 }
            })
          } else if (delTo < targetLine.from) {
            const insertText = `\n${srcText}`
            const removedLen = delTo - delFrom
            const afterPos = targetLine.to - removedLen + insertText.length
            view.dispatch({
              changes: [
                { from: targetLine.to, to: targetLine.to, insert: `${insertText}\n` },
                { from: delFrom, to: delTo, insert: '' }
              ],
              selection: { anchor: Math.max(0, afterPos + 1) }
            })
          }
        }
        return
      }
      const files = Array.from(e.dataTransfer?.files || []).filter((f) => f.type.startsWith('image/'))
      if (files.length === 0) return
      e.preventDefault()
      e.stopPropagation()
      if (lastSlide) saveFilesAndInsert(view, files, lastSlide.to)
    })

    // Click image → borderless lightbox carousel starting at activeIdx
    img.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      if (carouselDragged) return
      const liveSlides = getSlides()
      const items = liveSlides.map((slide, idx) => ({
        src: resolvedUrls.get(idx) || this.helpers.getCachedAssetUrl?.(slide.url) || slide.url,
        title: slide.actualAlt,
        onRename: (newTitle: string) => renameSlideInView(view, slide, newTitle),
        resolveSrc: this.helpers.isDirectImageUrl(slide.url)
          ? undefined
          : async () => {
              const url = await this.helpers.resolveLocalAssetUrl(slide.url)
              if (url) resolvedUrls.set(idx, url)
              return url
            }
      }))
      let activeSlidesRef = liveSlides.slice()
      let activeGroupKeyRef = this.groupKey || buildGroupKey(liveSlides)
      openImageLightbox(img, {
        items,
        initialIndex: activeIdx,
        onReorder: (fromIdx, toIdx) => {
          const next = reorderSlidesInView(
            view,
            activeSlidesRef,
            fromIdx,
            toIdx,
            this.helpers,
            activeGroupKeyRef
          )
          if (next) {
            activeSlidesRef = next
            activeGroupKeyRef = buildGroupKey(next)
            wrap.__carouselSlides = next
          }
        }
      })
    })

    // --- Apply shared width if set on slides ---
    const sharedWidth = this.slides[0]?.width
    if (sharedWidth && sharedWidth !== 'auto') {
      wrap.classList.add('has-custom-width')
      frame.style.width = sharedWidth
      img.style.width = '100%'
      img.style.maxWidth = '100%'
    }

    // --- Slim Edge Resize Handle + Live Width Badge (syncs width across all slides) ---
    const sizeBadge = document.createElement('span')
    sizeBadge.className = 'image-widget-size-badge'

    const resizeHandle = document.createElement('span')
    resizeHandle.className = 'image-widget-resize-handle'
    resizeHandle.setAttribute('data-lumina-tooltip', 'Drag to resize · Double-click to reset')
    resizeHandle.setAttribute('aria-label', 'Resize album')
    resizeHandle.ondblclick = (e: MouseEvent) => {
      if (view.state.readOnly) return
      e.preventDefault()
      e.stopPropagation()
      updateAllSlidesMeta(view, getSlides(), currentAlign, 'auto')
    }
    resizeHandle.onmousedown = (e: MouseEvent) => {
      if (view.state.readOnly) return
      e.preventDefault()
      e.stopPropagation()
      const startX = e.clientX
      const startWidth = Math.round(
        img.getBoundingClientRect().width || frame.offsetWidth || img.naturalWidth || 320
      )
      const maxWidth = Math.max(220, (view.contentDOM?.clientWidth || 720) - 28)
      const hadCustomWidth = wrap.classList.contains('has-custom-width')
      const prevFrameWidth = frame.style.width
      const prevImgWidth = img.style.width
      const prevImgMaxWidth = img.style.maxWidth

      // Lock exact rendered width BEFORE adding `.resizing` so grabbing never jumps bigger
      frame.style.width = `${startWidth}px`
      wrap.classList.add('resizing')
      document.body.style.cursor = 'ew-resize'
      sizeBadge.textContent = `${startWidth}`
      let rafId: number | null = null
      let hasMoved = false
      let currentWidth = startWidth

      const onMouseMove = (moveEvent: MouseEvent) => {
        if (!hasMoved && Math.abs(moveEvent.clientX - startX) < 2) return
        hasMoved = true
        if (rafId) cancelAnimationFrame(rafId)
        rafId = requestAnimationFrame(() => {
          let deltaX = moveEvent.clientX - startX
          if (currentAlign === 'center') deltaX *= 2
          else if (currentAlign === 'right') deltaX = -deltaX
          const newWidth = Math.max(160, Math.min(maxWidth, Math.round(startWidth + deltaX)))
          currentWidth = newWidth
          wrap.classList.add('has-custom-width')
          frame.style.width = `${newWidth}px`
          img.style.width = '100%'
          img.style.maxWidth = '100%'
          sizeBadge.textContent = `${newWidth}`
          view.requestMeasure?.()
        })
      }

      const onMouseUp = () => {
        if (rafId) cancelAnimationFrame(rafId)
        window.removeEventListener('mousemove', onMouseMove)
        window.removeEventListener('mouseup', onMouseUp)
        window.removeEventListener('blur', onMouseUp)
        wrap.classList.remove('resizing')
        document.body.style.cursor = ''
        if (!hasMoved) {
          if (!hadCustomWidth) wrap.classList.remove('has-custom-width')
          frame.style.width = prevFrameWidth
          img.style.width = prevImgWidth
          img.style.maxWidth = prevImgMaxWidth
          return
        }
        const finalWidth = Math.max(160, Math.min(maxWidth, Math.round(currentWidth)))
        updateAllSlidesMeta(view, getSlides(), currentAlign, `${finalWidth}px`)
      }

      window.addEventListener('mousemove', onMouseMove)
      window.addEventListener('mouseup', onMouseUp)
      window.addEventListener('blur', onMouseUp)
    }

    overlayBottom.appendChild(dotsWrap)
    overlayBottom.appendChild(caption)
    frame.appendChild(img)
    frame.appendChild(errorBanner)
    frame.appendChild(resizeHandle)
    frame.appendChild(sizeBadge)
    frame.appendChild(counter)
    frame.appendChild(toolbar)
    frame.appendChild(prevBtn)
    frame.appendChild(nextBtn)
    frame.appendChild(overlayBottom)
    wrap.appendChild(frame)

    const belowZone = document.createElement('div')
    belowZone.className = 'image-widget-below-zone'
    belowZone.setAttribute('data-lumina-tooltip', 'Click to write below')
    belowZone.addEventListener('mousedown', (e) => {
      e.preventDefault()
      e.stopPropagation()
      if (view.state.readOnly) return
      const liveSlides = getSlides()
      const last = liveSlides[liveSlides.length - 1]
      if (!last) return
      const doc = view.state.doc
      const endLine = doc.lineAt(Math.min(Math.max(0, last.to), doc.length))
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

    ;(wrap as HTMLElement & { __onAssetDeleted?: (path: string) => void }).__onAssetDeleted = (
      deletedPath: string
    ) => {
      this.slides.forEach((slide, idx) => {
        if (decodeAssetPath(slide.url) === deletedPath) {
          resolvedUrls.delete(idx)
          if (idx === activeIdx) {
            errorMsg.textContent = 'Image not found'
            img.style.display = 'none'
            errorBanner.style.display = 'flex'
          }
        }
      })
    }

    setSlide(activeIdx)
    return wrap
  }

  ignoreEvent(): boolean {
    return true
  }
}
