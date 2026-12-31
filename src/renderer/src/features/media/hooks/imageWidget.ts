/**
 * Project Structure Standard: features/media/hooks/imageWidget.ts
 * Standalone & inline CodeMirror `ImageWidget` for `![alt|size|align](url)`.
 * Delegates caching to `../utils/imageAssetCache.ts`, state/deletion helpers to
 * `../utils/imageStateFields.ts`, toolbar/source editor to `../utils/imageWidgetToolbar.ts`,
 * and drag/drop/resize to `../utils/imageWidgetInteractions.ts`.
 */

import { WidgetType, EditorView } from '@codemirror/view'
import { attachLightbox } from '../../../core/mermaid'
import { renderPulseLoaderHtml } from '../../../components/PulseLoader'
import { createCaptionElement } from './imageCaption'
import {
  MISSING_IMAGE_HEIGHT,
  getCachedAssetUrl,
  getEditorScroller,
  getMeasuredBodyHeight,
  getMeasuredHeight,
  isAssetKnownMissing,
  isDirectImageUrl,
  lockScrollDuringMeasure,
  normalizeAssetKey,
  recordMeasuredHeight,
  resolveLocalAssetUrl
} from '../utils/imageAssetCache'
import {
  buildPreserveSeparatedEffects,
  buildSafeImageDeletionSpec
} from '../utils/imageStateFields'
import {
  attachStandaloneImageDrag,
  attachStandaloneImageDropTargets,
  createImageResizeControls,
  type LocatedImageMatch
} from '../utils/imageWidgetInteractions'
import { mountStandaloneToolbarAndSource } from '../utils/imageWidgetToolbar'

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
    const cached = getMeasuredHeight(this.url, this.width, this.align)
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
      isInline ? 'is-inline' : '',
      this.align !== 'center' ? 'is-floated' : ''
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

    const locateImageMatch = (): LocatedImageMatch | null => {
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

      // Preserve rendered width when switching alignment (e.g. small floated left -> center)
      // so the image never suddenly jumps to 100% width.
      const renderedImgWidth =
        newWidth === undefined &&
        newAlign !== undefined &&
        newAlign !== currentAlign &&
        currentWidth === 'auto'
          ? Math.round(img.getBoundingClientRect().width)
          : 0
      const finalWidth =
        newWidth !== undefined
          ? newWidth
          : renderedImgWidth >= 48
            ? `${renderedImgWidth}px`
            : currentWidth
      const finalAlign = newAlign !== undefined ? newAlign : currentAlign

      const newParts = [actualAlt]
      if (finalWidth && finalWidth !== 'auto') newParts.push(finalWidth)
      if (finalAlign && finalAlign !== 'center') newParts.push(finalAlign)

      const newAlt = newParts.join('|')
      const newText = `![${newAlt}](${finalUrl})`

      if (this.onUpdate) {
        this.altText = newAlt
        this.actualAlt = actualAlt
        this.url = finalUrl
        this.width = finalWidth !== 'auto' ? finalWidth : 'auto'
        this.align = finalAlign
        if (wrap.__imageWidget) {
          wrap.__imageWidget.altText = newAlt
          wrap.__imageWidget.actualAlt = actualAlt
          wrap.__imageWidget.url = finalUrl
        }
        img.alt = actualAlt
        if (caption) caption.textContent = actualAlt
        this.onUpdate(newText)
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

    // Body, Caption & Image element
    const body = document.createElement('span')
    body.className = 'image-widget-body'
    const caption = createCaptionElement(this.actualAlt)

    const img = document.createElement('img')
    img.alt = this.actualAlt
    img.decoding = 'async'
    img.loading = 'eager'
    img.draggable = false

    // Mount floating Action Panel + inline source editor
    mountStandaloneToolbarAndSource({
      view,
      wrap,
      card,
      body,
      img,
      caption,
      altText: this.altText,
      actualAlt: this.actualAlt,
      url: this.url,
      width: this.width,
      align: this.align,
      pos: this.pos,
      carouselGroupKey: this.carouselGroupKey,
      getLiveGroupKey: () => wrap.__imageWidget?.carouselGroupKey ?? this.carouselGroupKey,
      onUpdate: this.onUpdate,
      locateImageMatch,
      updateImage,
      removeImageFromNote
    })

    // Wire drop-to-group receivers and pointer drag-and-drop
    attachStandaloneImageDropTargets({
      view,
      card,
      body,
      img,
      actualAlt: this.actualAlt,
      width: this.width,
      align: this.align,
      hasCustomUpdate: Boolean(this.onUpdate),
      locateImageMatch
    })
    attachStandaloneImageDrag({
      view,
      card,
      img,
      url: this.url,
      actualAlt: this.actualAlt,
      align: this.align,
      width: this.width,
      hasCustomUpdate: Boolean(this.onUpdate),
      locateImageMatch
    })

    attachLightbox(img, {
      getTitle: () => wrap.__imageWidget?.actualAlt ?? this.actualAlt,
      rename: (newAlt: string) => {
        updateImage(undefined, undefined, newAlt)
      },
      getDocRange: () => {
        // Inside table cells, updates go through `onUpdate` rather than raw document offsets
        if (this.onUpdate) return null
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

    let loadingEl: HTMLElement | null = null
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
        removeImageFromNote()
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

    const initialEstimated = this.estimatedHeight
    const reserveHeightBeforeLoad = () => {
      const cachedBodyH = getMeasuredBodyHeight(this.url, this.width, this.align)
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
        reserveHeightBeforeLoad()
        img.decoding = 'sync'
        img.src = cachedUrl
        img.style.display = 'block'
        body.appendChild(img)
      } else if (isAssetKnownMissing(this.url)) {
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

    const { sizeBadge, handle } = createImageResizeControls({
      view,
      wrap,
      card,
      body,
      img,
      getAlign: () => wrap.__imageWidget?.align || this.align || 'center',
      onCommitWidth: (newWidth, align) => updateImage(newWidth, align)
    })

    body.appendChild(sizeBadge)
    card.appendChild(body)
    card.appendChild(handle)
    wrap.appendChild(card)

    if (caption) {
      caption.style.cursor = 'text'
      caption.setAttribute('data-lumina-tooltip', 'Click to rename')
      caption.addEventListener('mousedown', (e) => e.stopPropagation())
      caption.addEventListener('pointerdown', (e) => e.stopPropagation())
      caption.addEventListener('click', (e) => {
        e.preventDefault()
        e.stopPropagation()
        if (view.state.readOnly || caption.querySelector('input')) return
        const currentCaption = wrap.__imageWidget?.actualAlt ?? this.actualAlt
        const input = document.createElement('input')
        input.type = 'text'
        input.className = 'cm-video-caption-input'
        input.value = currentCaption
        input.placeholder = 'Image caption...'
        caption.textContent = ''
        caption.appendChild(input)
        input.focus()
        input.select()

        let committed = false
        const commit = (save: boolean) => {
          if (committed) return
          committed = true
          const nextVal = input.value.trim()
          if (save && nextVal !== currentCaption) {
            updateImage(undefined, undefined, nextVal)
          } else {
            caption.textContent = currentCaption
          }
        }
        input.addEventListener('mousedown', (me) => me.stopPropagation())
        input.addEventListener('pointerdown', (pe) => pe.stopPropagation())
        input.addEventListener('click', (ce) => ce.stopPropagation())
        input.addEventListener('keydown', (ke) => {
          ke.stopPropagation()
          if (ke.key === 'Enter') {
            ke.preventDefault()
            commit(true)
          } else if (ke.key === 'Escape') {
            ke.preventDefault()
            commit(false)
          }
        })
        input.addEventListener('blur', () => commit(true))
      })
      wrap.appendChild(caption)
    }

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

  ignoreEvent(): boolean {
    return true
  }
}
