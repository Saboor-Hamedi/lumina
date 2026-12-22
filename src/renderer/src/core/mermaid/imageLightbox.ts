/**
 * =========================================================================================
 * Image Lightbox & Carousel Module (`imageLightbox.ts`)
 * =========================================================================================
 *
 * Pure, image-first floating lightbox with zero heavy modal card:
 * - Only the image floats over a soft blurred backdrop (click backdrop or Esc to close).
 * - Small, subtle inline rename pill directly below (no F2 hijack — keeps F2 for file rename).
 * - Clean < / > carousel arrows + Instagram-style dots when multiple images exist.
 * - Smooth pan, wheel/pinch zoom (20%–600%), double-click zoom toggle, 90° rotate, and copy.
 * =========================================================================================
 */

import { copyImageToClipboard } from '../../features/media/hooks/imageClipboard'
import './imageLightbox.css'

export interface LightboxImageItem {
  src: string
  title?: string
  onRename?: (newTitle: string) => void
  resolveSrc?: () => Promise<string | null>
}

export interface OpenImageLightboxOptions {
  title?: string
  onRename?: (newTitle: string) => void
  items?: LightboxImageItem[]
  initialIndex?: number
}

export interface LuminaLightboxMeta {
  getTitle: () => string
  rename: (newTitle: string) => void
}

export type LightboxImageElement = HTMLImageElement & {
  __luminaLightboxMeta?: LuminaLightboxMeta
}

const ICONS = {
  pencil: `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>`,
  close: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
  prev: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>`,
  next: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>`,
  zoomOut: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
  zoomIn: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
  reset: `<svg width="12.5" height="12.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>`,
  rotate: `<svg width="12.5" height="12.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/></svg>`,
  copy: `<svg width="12.5" height="12.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`,
  grid: `<svg width="12.5" height="12.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>`,
  check: `<svg width="12.5" height="12.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`
}

function deriveFallbackTitle(src: string): string {
  try {
    if (src.startsWith('data:') || src.startsWith('blob:')) return 'Untitled image'
    const clean = src.split('?')[0].split('#')[0]
    const decoded = decodeURIComponent(clean.split('/').pop() || '').trim()
    return decoded || 'Untitled image'
  } catch {
    return 'Untitled image'
  }
}

function collectSiblingImages(imgEl: HTMLImageElement): {
  items: LightboxImageItem[]
  initialIndex: number
} {
  const scope =
    imgEl.closest('.cm-content') ||
    imgEl.closest('.markdown-editor') ||
    imgEl.closest('.docs-container') ||
    null

  if (!scope) {
    const meta = (imgEl as LightboxImageElement).__luminaLightboxMeta
    return {
      items: [
        {
          src: imgEl.currentSrc || imgEl.src,
          title: meta?.getTitle?.() ?? imgEl.alt ?? '',
          onRename: meta?.rename
        }
      ],
      initialIndex: 0
    }
  }

  const nodes = Array.from(scope.querySelectorAll('.image-widget-body img')) as LightboxImageElement[]
  const valid = nodes.filter((el) => Boolean(el.currentSrc || el.src))
  if (valid.length === 0) {
    const meta = (imgEl as LightboxImageElement).__luminaLightboxMeta
    return {
      items: [{ src: imgEl.currentSrc || imgEl.src, title: meta?.getTitle?.() ?? imgEl.alt ?? '', onRename: meta?.rename }],
      initialIndex: 0
    }
  }

  const items: LightboxImageItem[] = valid.map((el) => {
    const meta = el.__luminaLightboxMeta
    return {
      src: el.currentSrc || el.src,
      title: meta?.getTitle?.() ?? el.alt ?? '',
      onRename: meta?.rename
    }
  })
  const foundIdx = valid.indexOf(imgEl as LightboxImageElement)
  return { items, initialIndex: foundIdx >= 0 ? foundIdx : 0 }
}

/**
 * Opens the borderless floating image lightbox (with optional multi-image carousel & inline rename).
 */
export function openImageLightbox(
  imgSource: HTMLImageElement | string,
  options?: OpenImageLightboxOptions
): void {
  let items: LightboxImageItem[] = []
  let activeIndex = 0

  if (options?.items && options.items.length > 0) {
    items = options.items.filter((it) => Boolean(it.src)).map((it) => ({ ...it }))
    activeIndex = Math.max(0, Math.min(options.initialIndex ?? 0, items.length - 1))
  } else if (typeof imgSource === 'string') {
    if (!imgSource) return
    items = [{ src: imgSource, title: options?.title ?? '', onRename: options?.onRename }]
  } else if (imgSource?.src || imgSource?.currentSrc) {
    const collected = collectSiblingImages(imgSource)
    items = collected.items
    activeIndex = collected.initialIndex
    if (options?.title !== undefined) items[activeIndex].title = options.title
    if (options?.onRename) items[activeIndex].onRename = options.onRename
  }

  if (items.length === 0) return

  const isMulti = items.length > 1

  // --- Root Overlay ---
  const overlay = document.createElement('div')
  overlay.className = 'lumina-img-lightbox-overlay'
  overlay.setAttribute('role', 'dialog')
  overlay.setAttribute('aria-modal', 'true')
  overlay.setAttribute('aria-label', 'Image viewer')
  overlay.tabIndex = 0

  // --- Subtle Top-Right Close Button ---
  const closeBtn = document.createElement('button')
  closeBtn.type = 'button'
  closeBtn.className = 'lumina-img-lightbox-close'
  closeBtn.title = 'Close (Esc)'
  closeBtn.innerHTML = ICONS.close

  // --- Subtle Top-Left Counter (multi-image only) ---
  const counterBadge = document.createElement('span')
  counterBadge.className = 'lumina-img-lightbox-counter'

  // --- Frameless Image Stage ---
  const stage = document.createElement('div')
  stage.className = 'lumina-img-lightbox-stage'

  const canvas = document.createElement('div')
  canvas.className = 'lumina-img-lightbox-canvas'

  const imgFrame = document.createElement('div')
  imgFrame.className = 'lumina-img-lightbox-frame'

  const mainImg = document.createElement('img')
  mainImg.className = 'lumina-img-lightbox-img'
  mainImg.draggable = false
  imgFrame.appendChild(mainImg)
  canvas.appendChild(imgFrame)
  stage.appendChild(canvas)

  // --- Left / Right Carousel Arrows ---
  const prevBtn = document.createElement('button')
  prevBtn.type = 'button'
  prevBtn.className = 'lumina-img-lightbox-nav prev'
  prevBtn.title = 'Previous (←)'
  prevBtn.innerHTML = ICONS.prev

  const nextBtn = document.createElement('button')
  nextBtn.type = 'button'
  nextBtn.className = 'lumina-img-lightbox-nav next'
  nextBtn.title = 'Next (→)'
  nextBtn.innerHTML = ICONS.next

  // --- Bottom Floating Cluster (Instagram Dots + Subtle Rename & Actions Pill) ---
  const bottom = document.createElement('div')
  bottom.className = 'lumina-img-lightbox-bottom'
  bottom.addEventListener('click', (e) => e.stopPropagation())
  bottom.addEventListener('mousedown', (e) => e.stopPropagation())

  let dotButtons: HTMLButtonElement[] = []
  let dotsWrap: HTMLDivElement | null = null
  let gridOverlay: HTMLDivElement | null = null
  let isGridOpen = false

  const toggleGrid = (force?: boolean) => {
    if (!isMulti || !gridOverlay) return
    isGridOpen = force !== undefined ? force : !isGridOpen
    gridOverlay.classList.toggle('is-open', isGridOpen)
    if (isGridOpen) {
      gridOverlay.querySelectorAll('.lumina-img-lightbox-grid-item').forEach((el, idx) => {
        el.classList.toggle('is-active', idx === activeIndex)
      })
    }
  }

  if (isMulti) {
    dotsWrap = document.createElement('div')
    dotsWrap.className = 'lumina-img-lightbox-dots'
    dotsWrap.addEventListener('click', (e) => e.stopPropagation())
    dotsWrap.addEventListener('mousedown', (e) => e.stopPropagation())
    dotButtons = items.map((item, idx) => {
      const dot = document.createElement('button')
      dot.type = 'button'
      dot.className = 'lumina-img-lightbox-dot'
      dot.title = item.title?.trim() || `${idx + 1} / ${items.length}`
      dot.setAttribute('aria-label', `Show image ${idx + 1}`)
      dot.addEventListener('click', (e) => {
        e.stopPropagation()
        showImage(idx)
      })
      dotsWrap!.appendChild(dot)
      return dot
    })

    // Visual Grid Overview for jumping straight to any slide in large albums (e.g. 50 images)
    gridOverlay = document.createElement('div')
    gridOverlay.className = 'lumina-img-lightbox-grid'
    gridOverlay.addEventListener('click', (e) => {
      e.stopPropagation()
      if (e.target === gridOverlay) toggleGrid(false)
    })
    items.forEach((item, idx) => {
      const tile = document.createElement('button')
      tile.type = 'button'
      tile.className = 'lumina-img-lightbox-grid-item'
      tile.title = item.title?.trim() || `Image ${idx + 1}`
      const thumb = document.createElement('img')
      thumb.src = item.src
      thumb.alt = item.title ?? ''
      thumb.loading = 'lazy'
      thumb.draggable = false
      if (item.resolveSrc && !/^(https?:|data:|blob:|asset:)/i.test(item.src)) {
        item.resolveSrc().then((resolved) => {
          if (resolved) {
            item.src = resolved
            thumb.src = resolved
          }
        })
      }
      tile.appendChild(thumb)
      tile.addEventListener('click', (e) => {
        e.stopPropagation()
        toggleGrid(false)
        showImage(idx)
      })
      gridOverlay!.appendChild(tile)
    })
  }

  const bar = document.createElement('div')
  bar.className = 'lumina-img-lightbox-bar'

  const renameWrap = document.createElement('div')
  renameWrap.className = 'lumina-img-lightbox-rename-wrap'

  const titleBtn = document.createElement('button')
  titleBtn.type = 'button'
  titleBtn.className = 'lumina-img-lightbox-title-btn'
  titleBtn.title = 'Click to rename image'

  const titleText = document.createElement('span')
  titleText.className = 'lumina-img-lightbox-title-text'

  const editIcon = document.createElement('span')
  editIcon.className = 'lumina-img-lightbox-edit-icon'
  editIcon.innerHTML = ICONS.pencil

  titleBtn.appendChild(titleText)
  titleBtn.appendChild(editIcon)
  renameWrap.appendChild(titleBtn)

  const makeDockBtn = (iconHtml: string, title: string, onClick: (btn: HTMLButtonElement) => void) => {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'lumina-img-lightbox-dock-btn'
    btn.title = title
    btn.innerHTML = iconHtml
    btn.addEventListener('click', (e) => {
      e.stopPropagation()
      onClick(btn)
    })
    return btn
  }

  const zoomLabelBtn = document.createElement('button')
  zoomLabelBtn.type = 'button'
  zoomLabelBtn.className = 'lumina-img-lightbox-zoom-btn'
  zoomLabelBtn.title = 'Reset zoom (0)'

  // --- State ---
  let scale = 1
  let panX = 0
  let panY = 0
  let rotation = 0
  let isDragging = false
  let startX = 0
  let startY = 0
  let isRenaming = false
  let renameInput: HTMLInputElement | null = null

  const applyTransform = (animate = false) => {
    canvas.classList.toggle('is-animating', animate)
    canvas.style.transform = `translate(${panX}px, ${panY}px) scale(${scale}) rotate(${rotation}deg)`
    zoomLabelBtn.textContent = `${Math.round(scale * 100)}%`
  }

  const resetView = (animate = true) => {
    scale = 1
    panX = 0
    panY = 0
    rotation = 0
    applyTransform(animate)
  }

  const updateTitleDisplay = () => {
    const current = items[activeIndex]
    const raw = (current.title ?? '').trim()
    if (raw) {
      titleText.textContent = raw
      titleText.classList.remove('is-placeholder')
    } else {
      titleText.textContent = deriveFallbackTitle(current.src)
      titleText.classList.add('is-placeholder')
    }
  }

  const stopRename = (commit: boolean) => {
    if (!isRenaming || !renameInput) return
    const value = renameInput.value.trim()
    const inputToRemove = renameInput
    renameInput = null
    isRenaming = false
    inputToRemove.remove()
    titleBtn.style.display = 'inline-flex'

    if (commit) {
      const current = items[activeIndex]
      if (value !== (current.title ?? '').trim()) {
        current.title = value
        current.onRename?.(value)
        if (dotButtons[activeIndex]) {
          dotButtons[activeIndex].title = value || `${activeIndex + 1} / ${items.length}`
        }
        window.dispatchEvent(
          new CustomEvent('show-toast', {
            detail: { message: value ? `Renamed to "${value}"` : 'Image name cleared', type: 'success' }
          })
        )
      }
      updateTitleDisplay()
    }
    overlay.focus()
  }

  const startRename = () => {
    if (isRenaming) return
    isRenaming = true
    const current = items[activeIndex]
    titleBtn.style.display = 'none'

    const input = document.createElement('input')
    input.type = 'text'
    input.className = 'lumina-img-lightbox-rename-input'
    input.value = (current.title ?? '').trim()
    input.placeholder = 'Image name…'
    input.setAttribute('aria-label', 'Rename image')
    renameInput = input

    input.addEventListener('click', (e) => e.stopPropagation())
    input.addEventListener('mousedown', (e) => e.stopPropagation())
    input.addEventListener('keydown', (e) => {
      e.stopPropagation()
      if (e.key === 'Enter') {
        e.preventDefault()
        stopRename(true)
      } else if (e.key === 'Escape') {
        e.preventDefault()
        stopRename(false)
      }
    })
    input.addEventListener('blur', () => {
      if (isRenaming) stopRename(true)
    })

    renameWrap.appendChild(input)
    input.focus()
    input.select()
  }

  titleBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    startRename()
  })

  function showImage(index: number) {
    if (isRenaming) stopRename(true)
    activeIndex = (index + items.length) % items.length
    const reqIndex = activeIndex
    const current = items[activeIndex]
    mainImg.src = current.src
    mainImg.alt = current.title ?? ''
    updateTitleDisplay()

    // On-demand async resolution when jumping directly to an uncached slide in large albums
    if (current.resolveSrc && !/^(https?:|data:|blob:|asset:)/i.test(current.src)) {
      current.resolveSrc().then((resolved) => {
        if (!resolved) return
        current.src = resolved
        if (activeIndex === reqIndex) {
          mainImg.src = resolved
        }
      })
    }

    if (isMulti) {
      counterBadge.textContent = `${activeIndex + 1} / ${items.length}`
      dotButtons.forEach((btn, idx) => btn.classList.toggle('is-active', idx === activeIndex))
    }

    resetView(false)
  }

  // --- Controls ---
  const divider = document.createElement('div')
  divider.className = 'lumina-img-lightbox-divider'

  const zoomOutBtn = makeDockBtn(ICONS.zoomOut, 'Zoom out (-)', () => {
    scale = Math.max(0.2, scale * 0.85)
    applyTransform(true)
  })
  zoomLabelBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    resetView(true)
  })
  const zoomInBtn = makeDockBtn(ICONS.zoomIn, 'Zoom in (+)', () => {
    scale = Math.min(6, scale * 1.15)
    applyTransform(true)
  })
  const resetBtn = makeDockBtn(ICONS.reset, 'Reset view (0)', () => resetView(true))
  const rotateBtn = makeDockBtn(ICONS.rotate, 'Rotate 90° (R)', () => {
    rotation = (rotation + 90) % 360
    applyTransform(true)
  })
  const copyBtn = makeDockBtn(ICONS.copy, 'Copy image', async (btn) => {
    try {
      await copyImageToClipboard(items[activeIndex].src, () => {
        btn.innerHTML = ICONS.check
        btn.classList.add('is-success')
        window.setTimeout(() => {
          btn.innerHTML = ICONS.copy
          btn.classList.remove('is-success')
        }, 1400)
      })
      window.dispatchEvent(
        new CustomEvent('show-toast', {
          detail: { message: 'Image copied to clipboard', type: 'success' }
        })
      )
    } catch (err) {
      console.error('Failed to copy image', err)
      window.dispatchEvent(
        new CustomEvent('show-toast', {
          detail: { message: 'Failed to copy image', type: 'error' }
        })
      )
    }
  })

  bar.appendChild(renameWrap)
  bar.appendChild(divider)
  bar.appendChild(zoomOutBtn)
  bar.appendChild(zoomLabelBtn)
  bar.appendChild(zoomInBtn)
  bar.appendChild(resetBtn)
  bar.appendChild(rotateBtn)
  bar.appendChild(copyBtn)
  if (isMulti) {
    const gridBtn = makeDockBtn(ICONS.grid, 'All images grid', () => toggleGrid())
    bar.appendChild(gridBtn)
    const counterDivider = document.createElement('div')
    counterDivider.className = 'lumina-img-lightbox-divider'
    bar.insertBefore(counterDivider, renameWrap)
    bar.insertBefore(counterBadge, counterDivider)
  }
  const closeDivider = document.createElement('div')
  closeDivider.className = 'lumina-img-lightbox-divider'
  bar.appendChild(closeDivider)
  bar.appendChild(closeBtn)
  bottom.appendChild(bar)

  prevBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    showImage(activeIndex - 1)
  })
  nextBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    showImage(activeIndex + 1)
  })

  // --- Image click shouldn't close backdrop; drag to pan ---
  canvas.addEventListener('click', (e) => e.stopPropagation())
  canvas.addEventListener('mousedown', (e: MouseEvent) => {
    e.stopPropagation()
    if (isRenaming) stopRename(true)
    isDragging = true
    startX = e.clientX - panX
    startY = e.clientY - panY
    canvas.classList.add('is-panning')
  })

  const onMouseMove = (e: MouseEvent) => {
    if (!isDragging) return
    panX = e.clientX - startX
    panY = e.clientY - startY
    applyTransform(false)
  }

  const onMouseUp = () => {
    if (!isDragging) return
    isDragging = false
    canvas.classList.remove('is-panning')
  }

  let lastSwipeAt = 0
  let swipeAccumX = 0

  stage.addEventListener(
    'wheel',
    (e: WheelEvent) => {
      e.preventDefault()

      // 2-finger horizontal trackpad swipe switches slides when multi-image and not zoomed in
      const isHorizontalSwipe =
        isMulti &&
        !e.ctrlKey &&
        Math.abs(scale - 1) <= 0.05 &&
        Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.2 &&
        Math.abs(e.deltaX) > 4

      if (isHorizontalSwipe) {
        const now = Date.now()
        if (now - lastSwipeAt < 340) return
        swipeAccumX += e.deltaX
        if (Math.abs(swipeAccumX) >= 32) {
          showImage(swipeAccumX > 0 ? activeIndex + 1 : activeIndex - 1)
          swipeAccumX = 0
          lastSwipeAt = now
        }
        return
      }

      swipeAccumX = 0
      const factor =
        e.ctrlKey && e.deltaMode === 0 && Math.abs(e.deltaY) < 40
          ? Math.exp(-e.deltaY * 0.012)
          : e.deltaY < 0
            ? 1.15
            : 0.85
      scale = Math.min(Math.max(0.2, scale * factor), 6)
      applyTransform(false)
    },
    { passive: false }
  )

  canvas.addEventListener('dblclick', (e: MouseEvent) => {
    e.stopPropagation()
    if (Math.abs(scale - 1) > 0.05 || panX !== 0 || panY !== 0) {
      resetView(true)
    } else {
      scale = 2
      applyTransform(true)
    }
  })

  // --- Teardown ---
  const close = () => {
    if (isRenaming) stopRename(false)
    overlay.classList.remove('show')
    window.removeEventListener('mousemove', onMouseMove)
    window.removeEventListener('mouseup', onMouseUp)
    window.removeEventListener('keydown', onKeyDown, { capture: true })
    window.removeEventListener('close-lightbox', close)
    window.setTimeout(() => overlay.remove(), 200)
  }

  const onKeyDown = (k: KeyboardEvent) => {
    if (isRenaming) return
    if (k.key === 'Escape' || k.key === 'Esc' || k.keyCode === 27) {
      k.preventDefault()
      k.stopPropagation()
      if (isGridOpen) {
        toggleGrid(false)
        return
      }
      close()
    } else if (k.key === 'ArrowLeft' && isMulti) {
      k.preventDefault()
      k.stopPropagation()
      showImage(activeIndex - 1)
    } else if (k.key === 'ArrowRight' && isMulti) {
      k.preventDefault()
      k.stopPropagation()
      showImage(activeIndex + 1)
    } else if (k.key === '+' || k.key === '=') {
      k.preventDefault()
      scale = Math.min(6, scale * 1.15)
      applyTransform(true)
    } else if (k.key === '-') {
      k.preventDefault()
      scale = Math.max(0.2, scale * 0.85)
      applyTransform(true)
    } else if (k.key === '0') {
      k.preventDefault()
      resetView(true)
    } else if (k.key === 'r' || k.key === 'R') {
      k.preventDefault()
      rotation = (rotation + 90) % 360
      applyTransform(true)
    }
  }

  overlay.addEventListener('click', close)
  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    close()
  })

  window.addEventListener('mousemove', onMouseMove)
  window.addEventListener('mouseup', onMouseUp)
  window.addEventListener('keydown', onKeyDown, { capture: true })
  window.addEventListener('close-lightbox', close)

  overlay.appendChild(stage)
  if (isMulti) {
    overlay.appendChild(prevBtn)
    overlay.appendChild(nextBtn)
  }
  if (dotsWrap) imgFrame.appendChild(dotsWrap)
  overlay.appendChild(bottom)
  if (gridOverlay) overlay.appendChild(gridOverlay)
  document.body.appendChild(overlay)

  showImage(activeIndex)
  overlay.focus()
  requestAnimationFrame(() => {
    overlay.classList.add('show')
  })
}

/**
 * Attaches the borderless floating lightbox opener to an image element.
 */
export function attachLightbox(
  imgElement: HTMLImageElement | null,
  meta?: LuminaLightboxMeta
): void {
  if (!imgElement) return
  if (meta) {
    ;(imgElement as LightboxImageElement).__luminaLightboxMeta = meta
  }
  imgElement.style.cursor = 'zoom-in'
  imgElement.title = 'Click to view'

  imgElement.addEventListener('click', (e: MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    openImageLightbox(imgElement)
  })
}

export default openImageLightbox
