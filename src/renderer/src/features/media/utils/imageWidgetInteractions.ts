/**
 * Project Structure Standard: features/media/utils/imageWidgetInteractions.ts
 * Interactive pointer behaviors for standalone inline images:
 * - Bulk / sidebar drop-to-group receivers
 * - Pointer-based drag-and-drop into grids, carousels, cards, or editor text lines
 * - Jump-free edge resize handle with live numeric width readout
 */

import type { EditorView } from '@codemirror/view'
import type { StateEffect } from '@codemirror/state'
import { encodeMarkdownImageUrl } from './assetUrl'
import type { CarouselSlide } from '../hooks/imageCarouselWidget'
import {
  clearEditorDropIndicator,
  resolveEditorLineDropPos,
  updateEditorDropIndicator
} from '../hooks/editorDropIndicator'
import { buildGroupKey, parseImageOnlyLine } from '../hooks/imageFenceUtils'
import {
  getEditorScroller,
  lockScrollDuringMeasure,
  normalizeAssetKey
} from './imageAssetCache'
import {
  clearGroupedCarouselGroupEffect,
  ensureGroupedCarouselGroupEffect,
  saveCarouselAlignment
} from './imageStateFields'

export interface LocatedImageMatch {
  altText: string
  url: string
  from: number
  len: number
}

export interface StandaloneImageDropContext {
  view: EditorView
  card: HTMLElement
  body: HTMLElement
  img: HTMLImageElement
  actualAlt: string
  width: string
  align: string
  hasCustomUpdate: boolean
  locateImageMatch: () => LocatedImageMatch | null
}

/**
 * Attaches drop receivers on a standalone image card so bulk carousels, standalone images,
 * column tiles, or sidebar images dropped onto it atomically merge into a grouped carousel.
 */
export function attachStandaloneImageDropTargets(ctx: StandaloneImageDropContext): void {
  const { view, card, body, img, actualAlt, width, align, hasCustomUpdate, locateImageMatch } = ctx

  // Accept bulk carousel, standalone image, or column tile dragged onto this standalone image -> merge into one grouped carousel atomically
  card.addEventListener('lumina-editor-bulk-image-drop', (e: Event) => {
    if (view.state.readOnly || hasCustomUpdate) return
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
        actualAlt,
        url: found.url,
        from: found.from,
        to: found.from + found.len,
        align,
        width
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
      align === 'left' || align === 'right' ? align : 'center'
    const renderedW = Math.round(img.getBoundingClientRect().width || body.offsetWidth || 0)
    const preservedWidth =
      width !== 'auto' ? width : renderedW >= 100 ? `${renderedW}px` : 'auto'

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
    if (view.state.readOnly || hasCustomUpdate) return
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
        actualAlt,
        url: found.url,
        from: found.from,
        to: found.from + found.len,
        align,
        width
      }
    ]

    // Prevent duplicating an image that is already present here
    const normNew = normalizeAssetKey(encodedUrl)
    if (existingSlides.some((s) => normalizeAssetKey(s.url) === normNew)) {
      return
    }

    const targetAlign: 'left' | 'center' | 'right' =
      align === 'left' || align === 'right' ? align : 'center'
    const renderedW = Math.round(img.getBoundingClientRect().width || body.offsetWidth || 0)
    const preservedWidth =
      width !== 'auto' ? width : renderedW >= 100 ? `${renderedW}px` : 'auto'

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
      targetLine.number > 1 &&
      Boolean(parseImageOnlyLine(doc.line(targetLine.number - 1).from, doc.line(targetLine.number - 1).text))
    const nextLineIsImg =
      targetLine.number < doc.lines &&
      Boolean(parseImageOnlyLine(doc.line(targetLine.number + 1).from, doc.line(targetLine.number + 1).text))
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
}

export interface StandaloneImageDragContext {
  view: EditorView
  card: HTMLElement
  img: HTMLImageElement
  url: string
  actualAlt: string
  align: string
  width: string
  hasCustomUpdate: boolean
  locateImageMatch: () => LocatedImageMatch | null
}

/**
 * Attaches pointer-based drag-and-drop from a standalone image into any ```images grid,
 * carousel, another standalone image (groups them), or any editor text line.
 */
export function attachStandaloneImageDrag(ctx: StandaloneImageDragContext): void {
  const { view, card, img, url, actualAlt, align, width, hasCustomUpdate, locateImageMatch } = ctx

  let standaloneDragged = false
  img.addEventListener('pointerdown', (e: PointerEvent) => {
    if (e.button !== 0 || view.state.readOnly || hasCustomUpdate) return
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
          const isGif = /\.gif(?:[?#].*)?$/i.test(url)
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

      if (targetCarousel || targetCard) {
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
        const target = targetCarousel || targetCard!
        target.dispatchEvent(
          new CustomEvent('lumina-editor-bulk-image-drop', {
            detail: {
              sourceFrom: delFrom,
              sourceTo: delTo,
              slides: [
                {
                  altText: found.altText,
                  actualAlt,
                  url: found.url,
                  from: srcFrom,
                  to: srcTo,
                  align,
                  width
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
}

export interface ImageResizeHandleContext {
  view: EditorView
  wrap: HTMLElement
  card: HTMLElement
  body: HTMLElement
  img: HTMLImageElement
  getAlign: () => string
  onCommitWidth: (width: string, align: string) => void
}

/**
 * Creates and wires the slim edge resize handle + centered live width badge.
 * Locks the rendered width on pointer grab so the image never jumps bigger.
 */
export function createImageResizeControls(ctx: ImageResizeHandleContext): {
  sizeBadge: HTMLSpanElement
  handle: HTMLSpanElement
} {
  const { view, wrap, card, body, img, getAlign, onCommitWidth } = ctx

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
    onCommitWidth('auto', getAlign())
  }

  handle.onpointerdown = (e: PointerEvent) => {
    // Stop table cell pointerdown listeners from hijacking focus during resize drag
    e.stopPropagation()
  }

  handle.onmousedown = (e: MouseEvent) => {
    if (view.state.readOnly) return
    e.preventDefault()
    e.stopPropagation()

    const startX = e.clientX
    const renderedWidth =
      img.getBoundingClientRect().width || body.offsetWidth || img.naturalWidth || 240
    const startWidth = Math.round(renderedWidth)
    const tableCell = wrap.closest<HTMLElement>('td, th')
    const maxWidth = tableCell
      ? Math.max(80, Math.round(tableCell.getBoundingClientRect().width) - 24)
      : Math.max(180, (view.contentDOM?.clientWidth || 720) - 28)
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

    const align = getAlign() || 'center'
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

        const minW = tableCell ? 48 : 100
        const newWidth = Math.max(minW, Math.min(maxWidth, Math.round(startWidth + deltaX)))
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
      onCommitWidth(`${finalWidth}px`, getAlign())
    }

    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', onMouseUp)
    window.addEventListener('blur', onMouseUp)
  }

  return { sizeBadge, handle }
}
