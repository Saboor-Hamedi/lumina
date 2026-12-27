/**
 * Swipeable Inline Video Carousel Widget (`media/videos/videoCarouselWidget.ts`)
 *
 * Groups 2+ consecutive standalone Markdown videos into a sleek, swipeable carousel
 * matching Lumina's Image Carousel UX 1-to-1:
 * - Play/pause, custom frosted hover controls, mute, scrub, fullscreen, and Loop (GIF) mode.
 * - Centered transparent `1 / N` counter, bottom `<` / `>` arrows, dots, inline caption rename.
 * - Bulk drag onto another video/carousel (atomic merge), ` ```videos ` grid, or any editor line.
 */

import { WidgetType, type EditorView } from '@codemirror/view'
import { requestConfirm } from '../../modals/Confirm'
import { decodeAssetPath } from '../utils/assetUrl'
import { isDirectImageUrl, markAssetDeleted, resolveLocalAssetUrl } from '../hooks/imageExtension'
import {
  IMAGE_TOOLBAR_ICONS,
  createImageToolbar,
  createImageToolbarButton,
  createImageToolbarDivider
} from '../hooks/imageToolbar'
import {
  clearEditorDropIndicator,
  resolveEditorLineDropPos,
  updateEditorDropIndicator
} from '../hooks/editorDropIndicator'
import {
  buildVideoGroupKey,
  serializeVideoMarkdown,
  type VideoSlide
} from './videoFenceUtils'
import { VIDEO_ICONS, createVideoPlayerFrame } from './videoPlayerCore'

export interface VideoCarouselHelpers {
  onToggleSeparate: (view: EditorView, groupKey: string) => void
  onSwitchToColumns: (view: EditorView, slides: VideoSlide[]) => void
  onEditSource: (view: EditorView, from: number, to: number) => void
  onMutateCarouselGroup: (
    view: EditorView,
    change:
      | { from: number; to: number; insert: string }
      | Array<{ from: number; to: number; insert: string }>,
    oldKey: string | string[],
    nextKey: string | null
  ) => void
}

const videoCarouselActiveIndexCache = new Map<string, number>()

function rememberVideoIndex(groupKey: string, idx: number): void {
  if (videoCarouselActiveIndexCache.size > 150) {
    const oldest = videoCarouselActiveIndexCache.keys().next().value
    if (oldest !== undefined) videoCarouselActiveIndexCache.delete(oldest)
  }
  videoCarouselActiveIndexCache.set(groupKey, idx)
}

function updateAllVideoSlides(
  view: EditorView,
  slides: VideoSlide[],
  patch: Partial<Pick<VideoSlide, 'align' | 'width' | 'loop'>>
): void {
  const docLen = view.state.doc.length
  const changes = slides
    .filter((s) => s.from >= 0 && s.to <= docLen)
    .map((s) => ({
      from: s.from,
      to: s.to,
      insert: serializeVideoMarkdown({
        ...s,
        align: patch.align ?? s.align,
        width: patch.width ?? s.width,
        loop: patch.loop ?? s.loop
      })
    }))
  if (changes.length > 0) {
    view.dispatch({ changes, scrollIntoView: false })
  }
}

export class VideoCarouselWidget extends WidgetType {
  readonly groupKey: string
  readonly signature: string

  constructor(
    readonly slides: VideoSlide[],
    readonly rangeFrom: number,
    readonly rangeTo: number,
    readonly helpers: VideoCarouselHelpers
  ) {
    super()
    this.groupKey = buildVideoGroupKey(slides)
    this.signature = slides
      .map((s) => `${s.url}|${s.caption}|${s.width}|${s.align}|${s.loop ? '1' : '0'}`)
      .join('||')
  }

  eq(other: VideoCarouselWidget): boolean {
    return other.signature === this.signature && other.groupKey === this.groupKey
  }

  ignoreEvent(): boolean {
    return true
  }

  toDOM(view: EditorView): HTMLElement {
    const first = this.slides[0]
    const align = first?.align || 'center'
    const width = first?.width || 'auto'

    const wrapper = document.createElement('div')
    wrapper.className = `cm-video-carousel-wrapper align-${align}`
    wrapper.setAttribute('contenteditable', 'false')
    wrapper.dataset.videoGroupKey = this.groupKey
    wrapper.dataset.videoRangeFrom = String(this.rangeFrom)
    wrapper.dataset.videoRangeTo = String(this.rangeTo)

    const card = document.createElement('div')
    card.className = 'cm-video-card cm-video-carousel-card'
    if (width && width !== 'auto') {
      card.style.width = width
      card.classList.add('has-custom-width')
    }

    let activeIndex = Math.min(
      this.slides.length - 1,
      Math.max(0, videoCarouselActiveIndexCache.get(this.groupKey) ?? 0)
    )

    const player = createVideoPlayerFrame({
      url: this.slides[activeIndex].url,
      loop: this.slides[activeIndex].loop,
      inCarousel: true
    })

    // Pre-warm local asset URLs for all slides so Next/Prev switches instantaneously with zero stall
    for (const s of this.slides) {
      if (!isDirectImageUrl(s.url)) {
        void resolveLocalAssetUrl(s.url).catch(() => {})
      }
    }

    // 2-finger trackpad & touch horizontal swipe support
    let wheelAccumX = 0
    let wheelCooldown = false
    player.frame.addEventListener(
      'wheel',
      (e) => {
        if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) || Math.abs(e.deltaX) < 12) return
        e.preventDefault()
        if (wheelCooldown) return
        wheelAccumX += e.deltaX
        if (Math.abs(wheelAccumX) >= 45) {
          const dir = wheelAccumX > 0 ? 1 : -1
          wheelAccumX = 0
          wheelCooldown = true
          activeIndex = (activeIndex + dir + this.slides.length) % this.slides.length
          renderActiveSlide(true)
          setTimeout(() => {
            wheelCooldown = false
          }, 260)
        }
      },
      { passive: false }
    )

    // Centered transparent `1 / N` counter
    const counter = document.createElement('div')
    counter.className = 'cm-video-carousel-counter'

    // Compact bottom-left / bottom-right `<` `>` nav arrows
    const prevBtn = document.createElement('button')
    prevBtn.type = 'button'
    prevBtn.className = 'cm-video-carousel-nav prev'
    prevBtn.innerHTML = VIDEO_ICONS.prev
    prevBtn.setAttribute('aria-label', 'Previous video')

    const nextBtn = document.createElement('button')
    nextBtn.type = 'button'
    nextBtn.className = 'cm-video-carousel-nav next'
    nextBtn.innerHTML = VIDEO_ICONS.next
    nextBtn.setAttribute('aria-label', 'Next video')

    // Pagination dots
    const dotsWrap = document.createElement('div')
    dotsWrap.className = 'cm-video-carousel-dots'
    const dotEls: HTMLButtonElement[] = []

    // Caption
    const capWrap = document.createElement('div')
    capWrap.className = 'cm-video-caption'

    const renderActiveSlide = (switchMedia: boolean) => {
      const slide = this.slides[activeIndex]
      if (!slide) return
      rememberVideoIndex(this.groupKey, activeIndex)
      if (switchMedia) {
        player.setSource(slide.url, slide.loop)
      }
      counter.textContent = `${activeIndex + 1} / ${this.slides.length}`
      capWrap.textContent = slide.caption || 'Add caption...'
      capWrap.classList.toggle('is-empty', !slide.caption)
      dotEls.forEach((d, idx) => d.classList.toggle('active', idx === activeIndex))
    }

    this.slides.forEach((_s, idx) => {
      const dot = document.createElement('button')
      dot.type = 'button'
      dot.className = `cm-video-carousel-dot${idx === activeIndex ? ' active' : ''}`
      dot.setAttribute('aria-label', `Video ${idx + 1}`)
      dot.onclick = (e) => {
        e.preventDefault()
        e.stopPropagation()
        if (idx === activeIndex) return
        activeIndex = idx
        renderActiveSlide(true)
      }
      dotEls.push(dot)
      dotsWrap.appendChild(dot)
    })

    prevBtn.onclick = (e) => {
      e.preventDefault()
      e.stopPropagation()
      activeIndex = (activeIndex - 1 + this.slides.length) % this.slides.length
      renderActiveSlide(true)
    }

    nextBtn.onclick = (e) => {
      e.preventDefault()
      e.stopPropagation()
      activeIndex = (activeIndex + 1) % this.slides.length
      renderActiveSlide(true)
    }

    // Inline click-to-rename active slide caption (stop mousedown/pointerdown so CodeMirror never steals focus)
    capWrap.addEventListener('mousedown', (e) => e.stopPropagation())
    capWrap.addEventListener('pointerdown', (e) => e.stopPropagation())
    capWrap.onclick = (e) => {
      e.preventDefault()
      e.stopPropagation()
      if (view.state.readOnly || capWrap.querySelector('input')) return
      const slide = this.slides[activeIndex]
      if (!slide) return
      const input = document.createElement('input')
      input.type = 'text'
      input.className = 'cm-video-caption-input'
      input.value = slide.caption
      input.placeholder = 'Video caption...'
      capWrap.textContent = ''
      capWrap.appendChild(input)
      input.focus()
      input.select()

      let committed = false
      const commit = (save: boolean) => {
        if (committed) return
        committed = true
        const nextVal = input.value.trim()
        if (save && nextVal !== slide.caption && slide.to <= view.state.doc.length) {
          view.dispatch({
            changes: {
              from: slide.from,
              to: slide.to,
              insert: serializeVideoMarkdown({ ...slide, caption: nextVal })
            },
            scrollIntoView: false
          })
        } else {
          capWrap.textContent = slide.caption || 'Add caption...'
          capWrap.classList.toggle('is-empty', !slide.caption)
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
    }

    const removeActiveSlide = (deleteAssetFromDisk: boolean) => {
      const slide = this.slides[activeIndex]
      if (!slide) return
      const remaining = this.slides.filter((_, idx) => idx !== activeIndex)
      const nextKey = remaining.length >= 2 ? buildVideoGroupKey(remaining) : null
      if (nextKey) {
        rememberVideoIndex(nextKey, Math.min(activeIndex, remaining.length - 1))
      }
      const doc = view.state.doc
      const safeTo = Math.min(this.rangeTo, doc.length)
      const deleteTo = safeTo < doc.length && remaining.length === 0 ? safeTo + 1 : safeTo
      const replacement = remaining.map((s) => serializeVideoMarkdown(s)).join('\n')
      this.helpers.onMutateCarouselGroup(
        view,
        { from: Math.min(this.rangeFrom, doc.length), to: deleteTo, insert: replacement },
        this.groupKey,
        nextKey
      )
      if (deleteAssetFromDisk && !isDirectImageUrl(slide.url)) {
        const clean = decodeAssetPath(slide.url)
        markAssetDeleted(clean)
        const api = (window as any).api
        if (typeof api?.deleteAsset === 'function') {
          void api.deleteAsset(clean).catch(() => {})
        }
      }
    }

    // Bulk Drag Handle (moves entire carousel onto another video/carousel/grid/line)
    const dragHandle = document.createElement('button')
    dragHandle.type = 'button'
    dragHandle.className = 'cm-video-drag-handle'
    dragHandle.innerHTML = VIDEO_ICONS.drag
    dragHandle.setAttribute('data-lumina-tooltip', `Drag all ${this.slides.length} videos`)
    dragHandle.setAttribute('aria-label', 'Drag video group')
    dragHandle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return
      e.preventDefault()
      e.stopPropagation()
      const startX = e.clientX
      const startY = e.clientY
      let dragging = false
      let ghost: HTMLDivElement | null = null
      let hoveredTarget: HTMLElement | null = null
      const editorEl = view.dom.closest('.cm-editor') as HTMLElement | null

      const clearTargets = () => {
        if (hoveredTarget) {
          hoveredTarget.classList.remove('is-drop-target', 'is-grid-drop-target')
          hoveredTarget = null
        }
        clearEditorDropIndicator()
      }

      const onMove = (ev: PointerEvent) => {
        if (!dragging && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return
        if (!dragging) {
          dragging = true
          card.classList.add('is-dragging')
          ghost = document.createElement('div')
          ghost.className = 'cm-video-drag-ghost'
          ghost.textContent = `${this.slides.length} videos`
          document.body.appendChild(ghost)
        }
        if (ghost) {
          ghost.style.left = `${ev.clientX + 12}px`
          ghost.style.top = `${ev.clientY + 12}px`
        }
        clearTargets()
        const hit = document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null
        if (hit && wrapper.contains(hit)) return
        const targetGrid = hit?.closest('.cm-video-grid') as HTMLElement | null
        if (targetGrid) {
          hoveredTarget = targetGrid
          targetGrid.classList.add('is-grid-drop-target')
          return
        }
        const targetWrap = hit?.closest(
          '.cm-video-widget-wrapper, .cm-video-carousel-wrapper'
        ) as HTMLElement | null
        const targetVideo = targetWrap?.classList.contains('cm-video-widget-wrapper')
          ? (targetWrap.querySelector('.cm-video-card') as HTMLElement | null)
          : targetWrap
        if (targetVideo && targetVideo !== wrapper && !wrapper.contains(targetVideo)) {
          hoveredTarget = targetVideo
          targetVideo.classList.add('is-drop-target')
          return
        }
        if (editorEl) {
          updateEditorDropIndicator(editorEl, ev.clientY, `Drop ${this.slides.length} videos here`)
        }
      }

      const onUp = (ev: PointerEvent) => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        card.classList.remove('is-dragging')
        if (ghost) ghost.remove()
        clearTargets()
        if (!dragging) return

        const hit = document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null
        const targetGrid = hit?.closest('.cm-video-grid') as HTMLElement | null
        const targetWrap = hit?.closest(
          '.cm-video-widget-wrapper, .cm-video-carousel-wrapper'
        ) as HTMLElement | null
        const targetVideo = targetWrap?.classList.contains('cm-video-widget-wrapper')
          ? (targetWrap.querySelector('.cm-video-card') as HTMLElement | null)
          : targetWrap

        const doc = view.state.doc
        const srcFrom = Math.min(this.rangeFrom, doc.length)
        const srcTo = Math.min(this.rangeTo, doc.length)
        const deleteTo = srcTo < doc.length ? srcTo + 1 : srcTo

        if (targetGrid) {
          window.dispatchEvent(
            new CustomEvent('lumina-editor-bulk-video-drop', {
              detail: {
                targetKind: 'grid',
                targetEl: targetGrid,
                slides: this.slides,
                sourceFrom: srcFrom,
                sourceTo: deleteTo,
                sourceGroupKey: this.groupKey
              }
            })
          )
          return
        }

        if (targetVideo && targetVideo !== wrapper && !wrapper.contains(targetVideo)) {
          window.dispatchEvent(
            new CustomEvent('lumina-editor-bulk-video-drop', {
              detail: {
                targetKind: 'video',
                targetEl: targetVideo,
                slides: this.slides,
                sourceFrom: srcFrom,
                sourceTo: deleteTo,
                sourceGroupKey: this.groupKey
              }
            })
          )
          return
        }

        const dropTarget = resolveEditorLineDropPos(view, ev.clientX, ev.clientY)
        if (!dropTarget) return
        const targetPos = dropTarget.pos
        if (targetPos >= srcFrom && targetPos <= deleteTo) return

        const md = this.slides.map((s) => serializeVideoMarkdown(s)).join('\n')
        const insertText = dropTarget.beforeLine ? `${md}\n` : `\n${md}`
        const changes =
          targetPos < srcFrom
            ? [
                { from: targetPos, to: targetPos, insert: insertText },
                { from: srcFrom, to: deleteTo, insert: '' }
              ]
            : [
                { from: srcFrom, to: deleteTo, insert: '' },
                { from: targetPos, to: targetPos, insert: insertText }
              ]
        const scroller = view.scrollDOM
        const savedScrollTop = scroller.scrollTop
        view.dispatch({ changes, scrollIntoView: false })
        requestAnimationFrame(() => {
          scroller.scrollTop = savedScrollTop
        })
      }

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
    })

    // Unified Floating Action Panel (`imageToolbar.ts`)
    const toolbar = createImageToolbar()
    const alignDefs: Array<{ key: 'left' | 'center' | 'right'; icon: string; tip: string }> = [
      { key: 'left', icon: IMAGE_TOOLBAR_ICONS.alignLeft, tip: 'Align left' },
      { key: 'center', icon: IMAGE_TOOLBAR_ICONS.alignCenter, tip: 'Align center' },
      { key: 'right', icon: IMAGE_TOOLBAR_ICONS.alignRight, tip: 'Align right' }
    ]
    for (const a of alignDefs) {
      toolbar.appendChild(
        createImageToolbarButton({
          icon: a.icon,
          label: a.tip,
          active: align === a.key,
          onClick: () => updateAllVideoSlides(view, this.slides, { align: a.key })
        })
      )
    }

    toolbar.appendChild(createImageToolbarDivider())

    toolbar.appendChild(
      createImageToolbarButton({
        icon: IMAGE_TOOLBAR_ICONS.columns,
        label: 'Side-by-side columns',
        onClick: () => this.helpers.onSwitchToColumns(view, this.slides)
      })
    )

    toolbar.appendChild(
      createImageToolbarButton({
        icon: IMAGE_TOOLBAR_ICONS.separate,
        label: 'Separate videos',
        onClick: () => this.helpers.onToggleSeparate(view, this.groupKey)
      })
    )

    toolbar.appendChild(
      createImageToolbarButton({
        icon: VIDEO_ICONS.loop,
        label: this.slides[activeIndex]?.loop ? 'Switch to player controls' : 'Loop silently like a GIF',
        active: Boolean(this.slides[activeIndex]?.loop),
        onClick: () =>
          updateAllVideoSlides(view, this.slides, { loop: !this.slides[activeIndex]?.loop })
      })
    )

    toolbar.appendChild(
      createImageToolbarButton({
        icon: IMAGE_TOOLBAR_ICONS.edit,
        label: 'Edit Markdown source',
        onClick: () => this.helpers.onEditSource(view, this.rangeFrom, this.rangeTo)
      })
    )

    toolbar.appendChild(createImageToolbarDivider())

    toolbar.appendChild(
      createImageToolbarButton({
        icon: IMAGE_TOOLBAR_ICONS.remove,
        label: 'Remove slide from note',
        onClick: () => removeActiveSlide(false)
      })
    )

    toolbar.appendChild(
      createImageToolbarButton({
        icon: IMAGE_TOOLBAR_ICONS.trash,
        label: 'Delete video permanently',
        danger: true,
        onClick: () => {
          void (async () => {
            const slide = this.slides[activeIndex]
            if (!slide) return
            const ok = await requestConfirm({
              title: 'Delete video permanently?',
              message: `This will permanently delete "${slide.caption || slide.url.split('/').pop()}" from your workspace assets.`,
              confirmText: 'Delete',
              cancelText: 'Cancel',
              danger: true
            })
            if (!ok) return
            removeActiveSlide(true)
          })()
        }
      })
    )

    // Right-edge resize handle + centered transparent 40px numeric readout
    const sizeBadge = document.createElement('div')
    sizeBadge.className = 'image-widget-size-badge'

    const resizeHandle = document.createElement('div')
    resizeHandle.className = 'cm-video-resize-handle'
    resizeHandle.setAttribute('data-lumina-tooltip', 'Drag to resize (double-click to reset)')
    resizeHandle.addEventListener('dblclick', (e) => {
      e.preventDefault()
      e.stopPropagation()
      updateAllVideoSlides(view, this.slides, { width: 'auto' })
    })
    resizeHandle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return
      e.preventDefault()
      e.stopPropagation()
      const startX = e.clientX
      const startWidth = card.getBoundingClientRect().width
      const maxWidth = Math.max(240, wrapper.getBoundingClientRect().width || 800)
      let currentW = Math.round(startWidth)
      let moved = false
      card.style.width = `${currentW}px`
      card.classList.add('has-custom-width', 'is-resizing')

      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startX
        if (!moved && Math.abs(dx) < 2) return
        moved = true
        const factor = align === 'center' ? 2 : align === 'right' ? -1 : 1
        currentW = Math.round(Math.min(maxWidth, Math.max(220, startWidth + dx * factor)))
        card.style.width = `${currentW}px`
        sizeBadge.textContent = String(currentW)
        sizeBadge.classList.add('visible')
      }
      const onUp = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        card.classList.remove('is-resizing')
        sizeBadge.classList.remove('visible')
        if (moved) updateAllVideoSlides(view, this.slides, { width: `${currentW}px` })
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
    })

    player.frame.appendChild(counter)
    player.frame.appendChild(prevBtn)
    player.frame.appendChild(nextBtn)
    player.frame.appendChild(dragHandle)
    player.frame.appendChild(toolbar)
    player.frame.appendChild(sizeBadge)
    player.frame.appendChild(resizeHandle)

    card.appendChild(player.frame)
    card.appendChild(dotsWrap)
    card.appendChild(capWrap)

    const belowZone = document.createElement('div')
    belowZone.className = 'cm-video-below-hit'
    belowZone.addEventListener('mousedown', (e) => {
      e.preventDefault()
      e.stopPropagation()
      const doc = view.state.doc
      const safeTo = Math.min(this.rangeTo, doc.length)
      if (safeTo >= doc.length) {
        view.dispatch({
          changes: { from: safeTo, to: safeTo, insert: '\n' },
          selection: { anchor: safeTo + 1 },
          scrollIntoView: true
        })
      } else {
        const nextLine = doc.lineAt(safeTo + 1)
        view.dispatch({ selection: { anchor: nextLine.from }, scrollIntoView: true })
      }
      view.focus()
    })

    wrapper.appendChild(card)
    wrapper.appendChild(belowZone)
    renderActiveSlide(false)
    return wrapper
  }
}
