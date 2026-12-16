import { copyMermaidAsImage } from './mermaidAsImage'
import { computeMermaidFit, getMermaidNaturalSize } from './mermaidFit'
import { openMermaidInCanvas } from './openMermaidInCanvas'

interface CreateMermaidToolbarParams {
  onZoomIn: () => void
  onZoomOut: () => void
  onReset: () => void
  onCopy: (btn: HTMLElement) => Promise<void>
  onOpenInCanvas?: () => void
  getScaleText: () => string
}

function createMermaidToolbar({
  onZoomIn,
  onZoomOut,
  onReset,
  onCopy,
  onOpenInCanvas,
  getScaleText
}: CreateMermaidToolbarParams) {
  const toolbar = document.createElement('div')
  toolbar.className = 'mermaid-lightbox-toolbar image-lightbox-toolbar-right'

  const zoomOutBtn = document.createElement('button')
  zoomOutBtn.className = 'mermaid-toolbar-btn'
  zoomOutBtn.title = 'Zoom Out'
  zoomOutBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"></line></svg>`
  zoomOutBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    onZoomOut()
  })

  const zoomLabel = document.createElement('span')
  zoomLabel.className = 'mermaid-toolbar-zoom-text'
  zoomLabel.textContent = getScaleText()

  const zoomInBtn = document.createElement('button')
  zoomInBtn.className = 'mermaid-toolbar-btn'
  zoomInBtn.title = 'Zoom In'
  zoomInBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>`
  zoomInBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    onZoomIn()
  })

  const resetBtn = document.createElement('button')
  resetBtn.className = 'mermaid-toolbar-btn'
  resetBtn.title = 'Reset View (100%)'
  resetBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"></path><path d="M3 3v5h5"></path></svg>`
  resetBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    onReset()
  })

  const copyBtn = document.createElement('button')
  copyBtn.className = 'mermaid-toolbar-btn'
  copyBtn.title = 'Copy as Image'
  copyBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>`
  copyBtn.addEventListener('click', async (e) => {
    e.stopPropagation()
    await onCopy(copyBtn)
  })

  toolbar.appendChild(zoomOutBtn)
  toolbar.appendChild(zoomLabel)
  toolbar.appendChild(zoomInBtn)
  toolbar.appendChild(resetBtn)
  toolbar.appendChild(copyBtn)

  if (onOpenInCanvas) {
    const openCanvasBtn = document.createElement('button')
    openCanvasBtn.className = 'mermaid-toolbar-btn'
    openCanvasBtn.setAttribute('data-lumina-tooltip', 'Open in Lumina Canvas')
    openCanvasBtn.setAttribute('aria-label', 'Open in Lumina Canvas')
    openCanvasBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M8.3 10a.7.7 0 0 1-.626-1.079L11.4 3a.7.7 0 0 1 1.198-.043L16.3 8.9a.7.7 0 0 1-.572 1.1Z"></path><rect x="3" y="14" width="7" height="7" rx="1"></rect><circle cx="17.5" cy="17.5" r="3.5"></circle></svg>`
    openCanvasBtn.addEventListener('click', (e) => {
      e.stopPropagation()
      onOpenInCanvas()
    })
    toolbar.appendChild(openCanvasBtn)
  }

  return {
    element: toolbar,
    updateZoomText: (text: string) => {
      zoomLabel.textContent = text
    }
  }
}

export function openMermaidLightbox(
  svgEl: SVGSVGElement | HTMLElement | null,
  mermaidCode?: string
): void {
  if (!svgEl) return

  const overlay = document.createElement('div')
  overlay.className = 'image-lightbox-overlay mermaid-lightbox-overlay'
  overlay.tabIndex = 0

  const wrapper = document.createElement('div')
  wrapper.className = 'image-lightbox-wrapper mermaid-lightbox-wrapper'

  const card = document.createElement('div')
  card.className = 'mermaid-lightbox-card'

  const viewport = document.createElement('div')
  viewport.className = 'mermaid-lightbox-viewport'

  const canvas = document.createElement('div')
  canvas.className = 'mermaid-lightbox-canvas'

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

  const svgId = svgEl.id || svgEl.getAttribute('id')
  if (svgId) {
    const headStyle =
      document.getElementById(svgId) ||
      document.getElementById(`style-${svgId}`) ||
      document.querySelector(`style[id*="${svgId}"]`)
    if (headStyle && !clone.querySelector('style')) {
      const clonedStyle = headStyle.cloneNode(true)
      clone.prepend(clonedStyle)
    }
  }

  clone.style.pointerEvents = 'none'
  clone.style.userSelect = 'none'
  clone.style.shapeRendering = 'geometricPrecision'
  clone.style.textRendering = 'geometricPrecision'

  canvas.appendChild(clone)
  viewport.appendChild(canvas)
  card.appendChild(viewport)

  let scale = 1
  let panX = 0
  let panY = 0
  let isDragging = false
  let startX = 0
  let startY = 0
  let rafId: number | null = null

  let toolbarObj: ReturnType<typeof createMermaidToolbar> | null = null

  const updateTransform = () => {
    if (rafId) cancelAnimationFrame(rafId)
    rafId = requestAnimationFrame(() => {
      canvas.style.transform = `translate(${panX}px, ${panY}px) scale(${scale})`
      if (toolbarObj) {
        toolbarObj.updateZoomText(`${Math.round(scale * 100)}%`)
      }
    })
  }

  viewport.addEventListener('mousedown', (e: MouseEvent) => {
    const target = e.target as HTMLElement | null
    if (target?.closest('.mermaid-lightbox-toolbar') || target?.closest('.image-lightbox-close'))
      return
    e.preventDefault()
    isDragging = true
    startX = e.clientX - panX
    startY = e.clientY - panY
    viewport.classList.add('is-panning')
  })

  const onMouseMove = (e: MouseEvent) => {
    if (!isDragging) return
    e.preventDefault()
    panX = e.clientX - startX
    panY = e.clientY - startY
    updateTransform()
  }

  const onMouseUp = () => {
    if (isDragging) {
      isDragging = false
      viewport.classList.remove('is-panning')
    }
  }

  window.addEventListener('mousemove', onMouseMove)
  window.addEventListener('mouseup', onMouseUp)

  viewport.addEventListener(
    'wheel',
    (e: WheelEvent) => {
      e.preventDefault()
      const factor =
        e.ctrlKey && e.deltaMode === 0 && Math.abs(e.deltaY) < 40
          ? Math.exp(-e.deltaY * 0.012)
          : e.deltaY < 0
            ? 1.15
            : 0.85
      scale = Math.min(Math.max(0.2, scale * factor), 6)
      updateTransform()
    },
    { passive: false }
  )

  viewport.addEventListener('dblclick', (e: MouseEvent) => {
    const target = e.target as HTMLElement | null
    if (target?.closest('.mermaid-lightbox-toolbar')) return
    scale = 1
    panX = 0
    panY = 0
    updateTransform()
  })

  toolbarObj = createMermaidToolbar({
    getScaleText: () => `${Math.round(scale * 100)}%`,
    onZoomIn: () => {
      scale = Math.min(6, scale * 1.15)
      updateTransform()
    },
    onZoomOut: () => {
      scale = Math.max(0.2, scale * 0.85)
      updateTransform()
    },
    onReset: () => {
      scale = 1
      panX = 0
      panY = 0
      updateTransform()
    },
    onCopy: async (btn) => {
      try {
        await copyMermaidAsImage(clone)
        btn.style.color = '#4ade80'
        setTimeout(() => (btn.style.color = ''), 1500)
      } catch (err) {
        console.error('Failed to copy mermaid diagram', err)
      }
    },
    onOpenInCanvas: mermaidCode
      ? () => {
          close()
          void openMermaidInCanvas(mermaidCode)
        }
      : undefined
  })
  card.appendChild(toolbarObj.element)

  const closeBtn = document.createElement('div')
  closeBtn.className = 'image-lightbox-close'
  closeBtn.title = 'Close (Esc)'
  closeBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>`

  const close = () => {
    overlay.classList.remove('show')
    window.removeEventListener('mousemove', onMouseMove)
    window.removeEventListener('mouseup', onMouseUp)
    window.removeEventListener('keydown', onKeyDown, true)
    window.removeEventListener('close-lightbox', close)
    setTimeout(() => overlay.remove(), 250)
  }

  overlay.addEventListener('click', close)
  card.addEventListener('click', (e) => e.stopPropagation())
  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    close()
  })

  const onKeyDown = (k: KeyboardEvent) => {
    if (k.key === 'Escape' || k.key === 'Esc' || k.keyCode === 27) {
      k.preventDefault()
      k.stopPropagation()
      close()
    }
  }
  window.addEventListener('keydown', onKeyDown, true)
  window.addEventListener('close-lightbox', close)

  wrapper.appendChild(card)
  wrapper.appendChild(closeBtn)
  overlay.appendChild(wrapper)
  document.body.appendChild(overlay)

  overlay.focus()

  // Fit the diagram comfortably inside the popup lightbox without over-magnifying small charts.
  const fitCloneToViewport = () => {
    const natural = getMermaidNaturalSize(clone as SVGSVGElement)
    if (!natural) return
    const style = getComputedStyle(canvas)
    const padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0)
    const padY = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0)
    const availWidth = Math.max(120, canvas.clientWidth - padX - 48)
    const availHeight = Math.max(120, canvas.clientHeight - padY - 48)
    const fit = computeMermaidFit(natural.width, natural.height, availWidth, availHeight, 1.35, 0.1)
    if (!fit) return
    clone.style.width = `${Math.round(fit.width)}px`
    clone.style.height = `${Math.round(fit.height)}px`
  }

  requestAnimationFrame(() => {
    overlay.classList.add('show')
    fitCloneToViewport()
    requestAnimationFrame(fitCloneToViewport)
  })
}

export default openMermaidLightbox
