/**
 * =========================================================================================
 * Mermaid Full-Screen Carousel Lightbox (`mermaidBox.ts`)
 * =========================================================================================
 *
 * Uses the exact same borderless, full-screen floating aesthetic as `imageLightbox.ts`:
 * - Collects ALL Mermaid diagrams in the active document (without grouping them in the editor).
 * - Switch across every diagram with < / > arrows, ArrowLeft / ArrowRight keys, or bottom dots.
 * - Smooth pan, wheel/pinch zoom (20%–600%), double-click zoom toggle, Reset, Copy as Image,
 *   and Open in Lumina Canvas.
 * =========================================================================================
 */

import { copyMermaidAsImage } from './mermaidAsImage'
import { computeMermaidFit, getMermaidNaturalSize } from './mermaidFit'
import { openMermaidInCanvas } from './openMermaidInCanvas'
import './imageLightbox.css'

const ICONS = {
  close: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
  prev: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>`,
  next: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>`,
  zoomOut: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
  zoomIn: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
  reset: `<svg width="12.5" height="12.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>`,
  copy: `<svg width="12.5" height="12.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`,
  check: `<svg width="12.5" height="12.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
  canvas: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M8.3 10a.7.7 0 0 1-.626-1.079L11.4 3a.7.7 0 0 1 1.198-.043L16.3 8.9a.7.7 0 0 1-.572 1.1Z"/><rect x="3" y="14" width="7" height="7" rx="1"/><circle cx="17.5" cy="17.5" r="3.5"/></svg>`
}

interface MermaidSlide {
  svgEl: SVGSVGElement | HTMLElement
  code?: string
}

function cloneMermaidSvg(svgEl: SVGSVGElement | HTMLElement): SVGSVGElement | HTMLElement {
  const clone = svgEl.cloneNode(true) as SVGSVGElement | HTMLElement
  clone.removeAttribute('width')
  clone.removeAttribute('height')
  clone.style.transform = 'none'
  clone.style.maxWidth = 'none'
  clone.style.maxHeight = 'none'
  clone.style.width = 'auto'
  clone.style.height = 'auto'
  clone.style.display = 'block'
  clone.style.margin = 'auto'
  clone.style.pointerEvents = 'none'
  clone.style.userSelect = 'none'
  clone.style.shapeRendering = 'geometricPrecision'
  clone.style.textRendering = 'geometricPrecision'

  const svgId = svgEl.id || svgEl.getAttribute('id')
  if (svgId) {
    const headStyle =
      document.getElementById(svgId) ||
      document.getElementById(`style-${svgId}`) ||
      document.querySelector(`style[id*="${svgId}"]`)
    if (headStyle && !clone.querySelector('style')) {
      clone.prepend(headStyle.cloneNode(true))
    }
  }
  return clone
}

function collectSiblingMermaids(
  svgEl: SVGSVGElement | HTMLElement,
  initialCode?: string
): { slides: MermaidSlide[]; initialIndex: number } {
  const scope =
    svgEl.closest('.cm-content') ||
    svgEl.closest('.markdown-editor') ||
    svgEl.closest('.docs-container') ||
    null

  if (!scope) {
    return { slides: [{ svgEl, code: initialCode }], initialIndex: 0 }
  }

  const svgs = Array.from(
    scope.querySelectorAll('.cm-mermaid-widget .mermaid-content svg, .mermaid-content svg')
  ) as Array<SVGSVGElement | HTMLElement>

  const unique: Array<SVGSVGElement | HTMLElement> = []
  for (const el of svgs) {
    if (!unique.includes(el)) unique.push(el)
  }

  if (unique.length === 0) {
    return { slides: [{ svgEl, code: initialCode }], initialIndex: 0 }
  }

  const foundIdx = unique.indexOf(svgEl)
  const slides: MermaidSlide[] = unique.map((el, idx) => ({
    svgEl: el,
    code: idx === foundIdx ? initialCode : undefined
  }))
  return { slides, initialIndex: foundIdx >= 0 ? foundIdx : 0 }
}

export function openMermaidLightbox(
  svgEl: SVGSVGElement | HTMLElement | null,
  mermaidCode?: string
): void {
  if (!svgEl) return

  const { slides, initialIndex } = collectSiblingMermaids(svgEl, mermaidCode)
  let activeIndex = initialIndex
  const isMulti = slides.length > 1

  // --- Root Full-Screen Borderless Overlay ---
  const overlay = document.createElement('div')
  overlay.className = 'lumina-img-lightbox-overlay lumina-mermaid-fullscreen-overlay'
  overlay.setAttribute('role', 'dialog')
  overlay.setAttribute('aria-modal', 'true')
  overlay.setAttribute('aria-label', 'Mermaid diagram viewer')
  overlay.tabIndex = 0

  const closeBtn = document.createElement('button')
  closeBtn.type = 'button'
  closeBtn.className = 'lumina-img-lightbox-close'
  closeBtn.setAttribute('data-lumina-tooltip', 'Close viewer (Esc)')
  closeBtn.setAttribute('aria-label', 'Close viewer (Esc)')
  closeBtn.innerHTML = ICONS.close

  const counterBadge = document.createElement('span')
  counterBadge.className = 'lumina-img-lightbox-counter'

  // --- Full-Screen Stage ---
  const stage = document.createElement('div')
  stage.className = 'lumina-img-lightbox-stage'

  const canvas = document.createElement('div')
  canvas.className = 'lumina-img-lightbox-canvas lumina-mermaid-fullscreen-canvas'
  canvas.style.maxWidth = 'calc(100vw - 96px)'
  canvas.style.maxHeight = 'calc(100vh - 110px)'
  stage.appendChild(canvas)

  // --- Left / Right Arrows (when multiple diagrams exist) ---
  const prevBtn = document.createElement('button')
  prevBtn.type = 'button'
  prevBtn.className = 'lumina-img-lightbox-nav prev'
  prevBtn.style.left = '18px'
  prevBtn.setAttribute('data-lumina-tooltip', 'Previous diagram (←)')
  prevBtn.setAttribute('aria-label', 'Previous diagram (←)')
  prevBtn.innerHTML = ICONS.prev

  const nextBtn = document.createElement('button')
  nextBtn.type = 'button'
  nextBtn.className = 'lumina-img-lightbox-nav next'
  nextBtn.style.right = '18px'
  nextBtn.setAttribute('data-lumina-tooltip', 'Next diagram (→)')
  nextBtn.setAttribute('aria-label', 'Next diagram (→)')
  nextBtn.innerHTML = ICONS.next

  // --- Top Floating Pill Bar ---
  const topCluster = document.createElement('div')
  topCluster.className = 'lumina-img-lightbox-bottom'
  topCluster.addEventListener('click', (e) => e.stopPropagation())
  topCluster.addEventListener('mousedown', (e) => e.stopPropagation())

  const bar = document.createElement('div')
  bar.className = 'lumina-img-lightbox-bar'

  const makeBtn = (iconHtml: string, tipText: string, onClick: (btn: HTMLButtonElement) => void) => {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'lumina-img-lightbox-dock-btn'
    btn.setAttribute('data-lumina-tooltip', tipText)
    btn.setAttribute('aria-label', tipText)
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
  zoomLabelBtn.setAttribute('data-lumina-tooltip', 'Reset zoom to 100% (0)')
  zoomLabelBtn.setAttribute('aria-label', 'Reset zoom to 100% (0)')

  // --- Bottom Dots (multi-diagram only) ---
  let dotButtons: HTMLButtonElement[] = []
  let dotsWrap: HTMLDivElement | null = null
  if (isMulti) {
    dotsWrap = document.createElement('div')
    dotsWrap.className = 'lumina-img-lightbox-dots'
    dotsWrap.addEventListener('click', (e) => e.stopPropagation())
    dotsWrap.addEventListener('mousedown', (e) => e.stopPropagation())
    dotButtons = slides.map((_, idx) => {
      const dot = document.createElement('button')
      dot.type = 'button'
      dot.className = 'lumina-img-lightbox-dot'
      dot.setAttribute('data-lumina-tooltip', `Diagram ${idx + 1} of ${slides.length}`)
      dot.setAttribute('aria-label', `Show diagram ${idx + 1}`)
      dot.addEventListener('click', (e) => {
        e.stopPropagation()
        showDiagram(idx)
      })
      dotsWrap!.appendChild(dot)
      return dot
    })
  }

  // --- State ---
  let scale = 1
  let panX = 0
  let panY = 0
  let isDragging = false
  let startX = 0
  let startY = 0
  let currentClone: SVGSVGElement | HTMLElement | null = null
  let rafId: number | null = null

  const applyTransform = (animate = false) => {
    if (rafId) cancelAnimationFrame(rafId)
    rafId = requestAnimationFrame(() => {
      canvas.classList.toggle('is-animating', animate)
      canvas.style.transform = `translate(${panX}px, ${panY}px) scale(${scale})`
      zoomLabelBtn.textContent = `${Math.round(scale * 100)}%`
    })
  }

  const resetView = (animate = true) => {
    scale = 1
    panX = 0
    panY = 0
    applyTransform(animate)
  }

  const fitCloneToViewport = () => {
    if (!currentClone) return
    const natural = getMermaidNaturalSize(currentClone as SVGSVGElement)
    if (!natural) return
    const availWidth = Math.max(200, window.innerWidth - 140)
    const availHeight = Math.max(200, window.innerHeight - 160)
    const fit = computeMermaidFit(natural.width, natural.height, availWidth, availHeight, 1.8)
    if (!fit) return
    currentClone.style.width = `${fit.width}px`
    currentClone.style.height = `${fit.height}px`
  }

  function showDiagram(index: number) {
    activeIndex = (index + slides.length) % slides.length
    const slide = slides[activeIndex]
    canvas.innerHTML = ''
    currentClone = cloneMermaidSvg(slide.svgEl)
    canvas.appendChild(currentClone)

    if (isMulti) {
      counterBadge.textContent = `${activeIndex + 1} / ${slides.length}`
      dotButtons.forEach((btn, idx) => btn.classList.toggle('is-active', idx === activeIndex))
    }

    canvasBtn.style.display = slide.code ? 'inline-flex' : 'none'
    resetView(false)
    requestAnimationFrame(() => fitCloneToViewport())
  }

  const MAX_ZOOM = 10
  const MIN_ZOOM = 0.2

  const zoomAtPoint = (nextScale: number, clientX: number, clientY: number, animate = false) => {
    const clamped = Math.min(Math.max(MIN_ZOOM, nextScale), MAX_ZOOM)
    const ratio = clamped / scale
    if (Math.abs(ratio - 1) < 1e-4) return
    const stageRect = stage.getBoundingClientRect()
    const cx = stageRect.left + stageRect.width / 2
    const cy = stageRect.top + stageRect.height / 2
    const dx = clientX - cx
    const dy = clientY - cy
    panX = dx - (dx - panX) * ratio
    panY = dy - (dy - panY) * ratio
    scale = clamped
    applyTransform(animate)
  }

  const zoomOutBtn = makeBtn(ICONS.zoomOut, 'Zoom out (-)', () => {
    scale = Math.max(MIN_ZOOM, scale * 0.85)
    applyTransform(true)
  })
  zoomLabelBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    resetView(true)
  })
  const zoomInBtn = makeBtn(ICONS.zoomIn, 'Zoom in (+)', () => {
    scale = Math.min(MAX_ZOOM, scale * 1.15)
    applyTransform(true)
  })
  const resetBtn = makeBtn(ICONS.reset, 'Reset view (0)', () => resetView(true))
  const copyBtn = makeBtn(ICONS.copy, 'Copy as image', async (btn) => {
    const targetSvg = slides[activeIndex]?.svgEl || currentClone
    if (!targetSvg) return
    try {
      await copyMermaidAsImage(targetSvg)
      btn.innerHTML = ICONS.check
      btn.classList.add('is-success')
      window.setTimeout(() => {
        btn.innerHTML = ICONS.copy
        btn.classList.remove('is-success')
      }, 1400)
    } catch (err) {
      console.error('Failed to copy mermaid diagram', err)
    }
  })
  const canvasBtn = makeBtn(ICONS.canvas, 'Open in Brinsharp Canvas', () => {
    const code = slides[activeIndex].code
    if (!code) return
    close()
    void openMermaidInCanvas(code)
  })

  bar.appendChild(zoomOutBtn)
  bar.appendChild(zoomLabelBtn)
  bar.appendChild(zoomInBtn)
  bar.appendChild(resetBtn)
  bar.appendChild(copyBtn)
  bar.appendChild(canvasBtn)
  if (isMulti) {
    const counterDivider = document.createElement('div')
    counterDivider.className = 'lumina-img-lightbox-divider'
    bar.insertBefore(counterDivider, zoomOutBtn)
    bar.insertBefore(counterBadge, counterDivider)
  }
  const closeDivider = document.createElement('div')
  closeDivider.className = 'lumina-img-lightbox-divider'
  bar.appendChild(closeDivider)
  bar.appendChild(closeBtn)
  topCluster.appendChild(bar)

  prevBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    showDiagram(activeIndex - 1)
  })
  nextBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    showDiagram(activeIndex + 1)
  })

  // --- Pan & Wheel Zoom ---
  canvas.addEventListener('click', (e) => e.stopPropagation())
  canvas.addEventListener('mousedown', (e: MouseEvent) => {
    e.stopPropagation()
    e.preventDefault()
    isDragging = true
    startX = e.clientX - panX
    startY = e.clientY - panY
    canvas.classList.add('is-panning')
  })

  const onMouseMove = (e: MouseEvent) => {
    if (!isDragging) return
    e.preventDefault()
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

      // 2-finger horizontal trackpad swipe switches diagrams when multi-diagram and not zoomed in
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
          showDiagram(swipeAccumX > 0 ? activeIndex + 1 : activeIndex - 1)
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
      zoomAtPoint(scale * factor, e.clientX, e.clientY, false)
    },
    { passive: false }
  )

  canvas.addEventListener('dblclick', (e: MouseEvent) => {
    e.stopPropagation()
    if (Math.abs(scale - 1) > 0.05 || panX !== 0 || panY !== 0) {
      resetView(true)
    } else {
      zoomAtPoint(2.5, e.clientX, e.clientY, true)
    }
  })

  const close = () => {
    overlay.classList.remove('show')
    window.removeEventListener('mousemove', onMouseMove)
    window.removeEventListener('mouseup', onMouseUp)
    window.removeEventListener('keydown', onKeyDown, true)
    window.removeEventListener('close-lightbox', close)
    window.setTimeout(() => overlay.remove(), 200)
  }

  const onKeyDown = (k: KeyboardEvent) => {
    if (k.key === 'Escape' || k.key === 'Esc' || k.keyCode === 27) {
      k.preventDefault()
      k.stopPropagation()
      close()
    } else if (k.key === 'ArrowLeft' && isMulti) {
      k.preventDefault()
      k.stopPropagation()
      showDiagram(activeIndex - 1)
    } else if (k.key === 'ArrowRight' && isMulti) {
      k.preventDefault()
      k.stopPropagation()
      showDiagram(activeIndex + 1)
    } else if (k.key === '+' || k.key === '=') {
      k.preventDefault()
      scale = Math.min(MAX_ZOOM, scale * 1.15)
      applyTransform(true)
    } else if (k.key === '-') {
      k.preventDefault()
      scale = Math.max(MIN_ZOOM, scale * 0.85)
      applyTransform(true)
    } else if (k.key === '0') {
      k.preventDefault()
      resetView(true)
    }
  }

  overlay.addEventListener('click', close)
  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    close()
  })

  window.addEventListener('mousemove', onMouseMove)
  window.addEventListener('mouseup', onMouseUp)
  window.addEventListener('keydown', onKeyDown, true)
  window.addEventListener('close-lightbox', close)

  overlay.appendChild(stage)
  if (isMulti) {
    overlay.appendChild(prevBtn)
    overlay.appendChild(nextBtn)
  }
  overlay.appendChild(topCluster)
  if (dotsWrap) canvas.appendChild(dotsWrap)
  document.body.appendChild(overlay)

  showDiagram(activeIndex)
  overlay.focus()
  requestAnimationFrame(() => {
    overlay.classList.add('show')
  })
}
