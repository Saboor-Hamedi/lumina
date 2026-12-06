/**
 * mermaidAsImage.ts
 *
 * Renders an SVG Mermaid diagram natively at HD Retina resolution (up to 4x DPI /
 * 6K max dimension) with a pure transparent background (zero card/border) and
 * copies the crisp PNG directly to the system clipboard.
 */

const MAX_EXPORT_DIM = 6144
const MAX_EXPORT_PIXELS = 24_000_000

function computeHdScale(width: number, height: number): number {
  const maxSide = Math.max(width, height, 1)
  // 4x for compact/medium diagrams, 3x for large diagrams, clamped safely to GPU canvas limits
  let scale = maxSide <= 1100 ? 4 : 3
  const dimLimitScale = MAX_EXPORT_DIM / maxSide
  const pixelLimitScale = Math.sqrt(MAX_EXPORT_PIXELS / Math.max(width * height, 1))
  scale = Math.min(scale, dimLimitScale, pixelLimitScale)
  return Math.max(1.5, Math.floor(scale * 4) / 4)
}

export async function copyMermaidAsImage(svgElement: SVGSVGElement | HTMLElement | null): Promise<void> {
  if (!svgElement) throw new Error('SVG element not provided')

  const svg = svgElement as SVGSVGElement
  const viewBox = svg.viewBox?.baseVal
  const rect = svg.getBoundingClientRect()

  let vbX = viewBox && viewBox.width > 0 ? viewBox.x : 0
  let vbY = viewBox && viewBox.height > 0 ? viewBox.y : 0
  let vbWidth = viewBox && viewBox.width > 0 ? viewBox.width : 0
  let vbHeight = viewBox && viewBox.height > 0 ? viewBox.height : 0

  if (vbWidth <= 0 || vbHeight <= 0) {
    const rawVb = svg.getAttribute('viewBox')
    if (rawVb) {
      const parts = rawVb
        .trim()
        .split(/[\s,]+/)
        .map(Number)
      if (parts.length === 4 && parts.every((n) => Number.isFinite(n)) && parts[2] > 0 && parts[3] > 0) {
        ;[vbX, vbY, vbWidth, vbHeight] = parts
      }
    }
  }

  try {
    if (typeof svg.getBBox === 'function') {
      const bbox = svg.getBBox()
      if (bbox && Number.isFinite(bbox.width) && Number.isFinite(bbox.height) && bbox.width > 0 && bbox.height > 0) {
        if (vbWidth <= 0 || vbHeight <= 0) {
          const pad = 12
          vbX = bbox.x - pad
          vbY = bbox.y - pad
          vbWidth = bbox.width + pad * 2
          vbHeight = bbox.height + pad * 2
        } else {
          const minX = Math.min(vbX, bbox.x - 4)
          const minY = Math.min(vbY, bbox.y - 4)
          const maxX = Math.max(vbX + vbWidth, bbox.x + bbox.width + 4)
          const maxY = Math.max(vbY + vbHeight, bbox.y + bbox.height + 4)
          vbX = minX
          vbY = minY
          vbWidth = maxX - minX
          vbHeight = maxY - minY
        }
      }
    }
  } catch {
    // getBBox may fail if element is detached or in test environments
  }

  const attrWidth = parseFloat(svg.getAttribute('width') || '') || 0
  const attrHeight = parseFloat(svg.getAttribute('height') || '') || 0

  const intrinsicWidth = vbWidth > 0 ? vbWidth : attrWidth > 0 ? attrWidth : rect.width || 800
  const intrinsicHeight = vbHeight > 0 ? vbHeight : attrHeight > 0 ? attrHeight : rect.height || 600
  const aspect = intrinsicWidth > 0 && intrinsicHeight > 0 ? intrinsicWidth / intrinsicHeight : 4 / 3

  // Preserve full intrinsic dimensions (never shrink large diagrams down to a narrow editor pane)
  const diagramHeight = Math.max(intrinsicHeight, rect.height || 0) || 600
  const diagramWidth = Math.round(diagramHeight * aspect) || Math.max(intrinsicWidth, rect.width || 0) || 800

  const padding = Math.round(Math.max(12, Math.min(24, Math.min(diagramWidth, diagramHeight) * 0.03)))
  const logicalWidth = diagramWidth + padding * 2
  const logicalHeight = diagramHeight + padding * 2
  const scale = computeHdScale(logicalWidth, logicalHeight)

  const canvasWidth = Math.round(logicalWidth * scale)
  const canvasHeight = Math.round(logicalHeight * scale)
  const svgRenderWidth = Math.round(diagramWidth * scale)
  const svgRenderHeight = Math.round(diagramHeight * scale)
  const padPx = Math.round(padding * scale)

  const clonedSvg = svg.cloneNode(true) as SVGSVGElement
  if (vbWidth > 0 && vbHeight > 0) {
    clonedSvg.setAttribute('viewBox', `${vbX} ${vbY} ${vbWidth} ${vbHeight}`)
  } else if (!clonedSvg.getAttribute('viewBox')) {
    clonedSvg.setAttribute('viewBox', `0 0 ${intrinsicWidth} ${intrinsicHeight}`)
  }
  clonedSvg.setAttribute('preserveAspectRatio', 'xMidYMid meet')
  // Rasterize SVG natively at full HD target pixels (never 1x -> bilinear upscale)
  clonedSvg.setAttribute('width', String(svgRenderWidth))
  clonedSvg.setAttribute('height', String(svgRenderHeight))
  clonedSvg.style.setProperty('width', `${svgRenderWidth}px`, 'important')
  clonedSvg.style.setProperty('height', `${svgRenderHeight}px`, 'important')
  clonedSvg.style.setProperty('max-width', 'none', 'important')
  clonedSvg.style.setProperty('max-height', 'none', 'important')

  // Embed any externally-referenced style block
  const svgId = svg.id || svg.getAttribute('id')
  if (svgId) {
    const headStyle =
      document.getElementById(svgId) ||
      document.getElementById(`style-${svgId}`) ||
      document.querySelector(`style[id*="${svgId}"]`)
    if (headStyle && !clonedSvg.querySelector('style')) {
      clonedSvg.prepend(headStyle.cloneNode(true))
    }
  }

  const styles = clonedSvg.querySelectorAll('style')
  for (let i = 1; i < styles.length; i++) styles[i].remove()

  const computed = getComputedStyle(document.documentElement)
  const bgSurface =
    computed.getPropertyValue('--bg-surface').trim() ||
    computed.getPropertyValue('--bg-editor').trim() ||
    '#141821'
  const borderColor =
    computed.getPropertyValue('--border-color').trim() ||
    computed.getPropertyValue('--border-dim').trim() ||
    'rgba(148, 163, 184, 0.22)'
  const textMain = computed.getPropertyValue('--text-main').trim() || '#f1f5f9'
  const textMuted = computed.getPropertyValue('--text-muted').trim() || '#94a3b8'
  const accent =
    computed.getPropertyValue('--text-accent').trim() ||
    computed.getPropertyValue('--accent-color').trim() ||
    '#38bdf8'
  const uiFont =
    computed.getPropertyValue('--font-ui').trim() ||
    'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'

  clonedSvg.style.setProperty('background', 'transparent', 'important')
  clonedSvg.style.setProperty('background-color', 'transparent', 'important')

  const overrideStyle = document.createElement('style')
  overrideStyle.textContent = `
    :root, svg {
      --bg-surface: ${bgSurface};
      --border-color: ${borderColor};
      --text-main: ${textMain};
      --text-muted: ${textMuted};
      --text-accent: ${accent};
      --accent-color: ${accent};
      --font-ui: ${uiFont};
      font-family: ${uiFont};
      background: transparent !important;
      background-color: transparent !important;
      width: ${svgRenderWidth}px !important;
      height: ${svgRenderHeight}px !important;
      max-width: none !important;
      max-height: none !important;
    }
    svg > rect.background, svg > rect[class*="background"], svg > rect[id*="background"] {
      fill: transparent !important;
    }
    svg text, svg tspan, svg foreignObject, svg foreignObject div, svg foreignObject span, svg foreignObject p {
      font-family: ${uiFont};
      -webkit-font-smoothing: antialiased;
      text-rendering: geometricPrecision;
    }
    svg foreignObject p {
      margin: 0;
      line-height: 1.35;
    }
    .cluster-label,
    .cluster-label text,
    .cluster-label tspan,
    .cluster-label span,
    .cluster-label p,
    .cluster-label div {
      font-family: ${uiFont} !important;
      font-weight: 600 !important;
      font-size: 12.5px !important;
      letter-spacing: 0.015em !important;
      fill: ${textMain} !important;
      color: ${textMain} !important;
    }
    text.titleText,
    .flowchartTitleText,
    .diagramTitle,
    .pieTitleText,
    g.title text {
      font-family: ${uiFont} !important;
      font-size: 15px !important;
      font-weight: 700 !important;
      letter-spacing: -0.01em !important;
      fill: ${textMain} !important;
      color: ${textMain} !important;
    }
    .edgeLabel rect,
    .edgeLabel .labelBkg {
      rx: 5px;
      ry: 5px;
      opacity: 1 !important;
    }
    .edgeLabel,
    .edgeLabel text,
    .edgeLabel tspan,
    .edgeLabel span,
    .edgeLabel p,
    .edgeLabel div {
      font-family: ${uiFont} !important;
      font-size: 12px !important;
      font-weight: 600 !important;
      fill: ${textMain} !important;
      color: ${textMain} !important;
    }
    .messageText, .loopText, .labelText, .sectionTitle, .relationshipLabel {
      font-family: ${uiFont} !important;
      font-weight: 500 !important;
      fill: ${textMain} !important;
      color: ${textMain} !important;
    }
  `
  clonedSvg.appendChild(overrideStyle)

  let svgString = new XMLSerializer().serializeToString(clonedSvg)
  if (!svgString.match(/^<svg[^>]+xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)) {
    svgString = svgString.replace(/^<svg/, '<svg xmlns="http://www.w3.org/2000/svg"')
  }
  svgString = svgString.replace(/&nbsp;/g, '&#160;').replace(/<br>/g, '<br/>')

  const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' })
  const blobUrl = URL.createObjectURL(svgBlob)

  try {
    const img = new Image()
    img.decoding = 'sync'
    await new Promise<void>((res, rej) => {
      img.onload = () => res()
      img.onerror = () => rej(new Error('Failed to load SVG blob'))
      img.src = blobUrl
    })

    const canvas = document.createElement('canvas')
    canvas.width = canvasWidth
    canvas.height = canvasHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D context unavailable')

    ctx.clearRect(0, 0, canvasWidth, canvasHeight)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'

    // Draw directly onto a pure transparent canvas (no background slab or border)
    ctx.drawImage(img, padPx, padPx, svgRenderWidth, svgRenderHeight)

    const pngBlob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'))
    if (!pngBlob) throw new Error('Canvas export failed')
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })])
  } finally {
    URL.revokeObjectURL(blobUrl)
  }
}

export default copyMermaidAsImage
