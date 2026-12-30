/**
 * mermaidAsImage.ts
 *
 * Renders an SVG Mermaid diagram natively at crisp HD Retina resolution
 * (up to 4x DPI / 8K max dimension) with the exact active preview theme
 * background and typography, then copies the high-resolution PNG to the clipboard.
 */

const MAX_EXPORT_DIM = 8192
const MAX_EXPORT_PIXELS = 36_000_000
const MIN_EXPORT_LONG_SIDE = 1400

export function computeHdScale(width: number, height: number): number {
  const maxSide = Math.max(width, height, 1)
  // Ensure compact diagrams export at a crisp, generous resolution (at least ~1400px on the long side)
  // while large diagrams stay razor-sharp at 2.5x–4x within safe canvas GPU limits.
  const minUpscale = maxSide < MIN_EXPORT_LONG_SIDE ? MIN_EXPORT_LONG_SIDE / maxSide : 1
  let scale = Math.max(maxSide <= 1200 ? 4 : maxSide <= 2400 ? 3 : 2.5, minUpscale)
  const dimLimitScale = MAX_EXPORT_DIM / maxSide
  const pixelLimitScale = Math.sqrt(MAX_EXPORT_PIXELS / Math.max(width * height, 1))
  scale = Math.min(scale, dimLimitScale, pixelLimitScale, 6)
  return Math.max(1.5, Math.floor(scale * 4) / 4)
}

function resolvePreviewBackground(svgElement: Element): string {
  // Prefer the actual rendered widget card background so the copied PNG matches the preview 1:1
  const widget = svgElement.closest('.cm-mermaid-widget') as HTMLElement | null
  if (widget) {
    const widgetBg = getComputedStyle(widget).backgroundColor?.trim()
    if (widgetBg && widgetBg !== 'transparent' && widgetBg !== 'rgba(0, 0, 0, 0)') {
      return widgetBg
    }
  }
  const computed = getComputedStyle(document.documentElement)
  const bgSurface =
    computed.getPropertyValue('--bg-surface').trim() ||
    computed.getPropertyValue('--bg-editor').trim()
  if (bgSurface) return bgSurface
  const themeAttr = document.documentElement.getAttribute('data-theme')?.toLowerCase() || ''
  const isLight =
    themeAttr.includes('light') || themeAttr.includes('porcelain') || themeAttr.includes('paper')
  return isLight ? '#ffffff' : '#181c24'
}

function parseSvgIntrinsicBox(svg: SVGSVGElement): {
  vbX: number
  vbY: number
  vbWidth: number
  vbHeight: number
} {
  let vbX = 0
  let vbY = 0
  let vbWidth = 0
  let vbHeight = 0

  const viewBox = svg.viewBox?.baseVal
  if (viewBox && viewBox.width > 0 && viewBox.height > 0) {
    vbX = viewBox.x
    vbY = viewBox.y
    vbWidth = viewBox.width
    vbHeight = viewBox.height
  } else {
    const rawVb = svg.getAttribute('viewBox')
    if (rawVb) {
      const parts = rawVb
        .trim()
        .split(/[\s,]+/)
        .map(Number)
      if (
        parts.length === 4 &&
        parts.every((n) => Number.isFinite(n)) &&
        parts[2] > 0 &&
        parts[3] > 0
      ) {
        ;[vbX, vbY, vbWidth, vbHeight] = parts
      }
    }
  }

  // Only fall back to getBBox when viewBox is missing — Mermaid already computes an accurate
  // viewBox, whereas getBBox can include hidden/offscreen markers or markers that distort framing.
  if (vbWidth <= 0 || vbHeight <= 0) {
    try {
      if (typeof svg.getBBox === 'function') {
        const bbox = svg.getBBox()
        if (
          bbox &&
          Number.isFinite(bbox.width) &&
          Number.isFinite(bbox.height) &&
          bbox.width > 0 &&
          bbox.height > 0
        ) {
          const pad = 12
          vbX = bbox.x - pad
          vbY = bbox.y - pad
          vbWidth = bbox.width + pad * 2
          vbHeight = bbox.height + pad * 2
        }
      }
    } catch {
      // getBBox may fail if detached or in jsdom
    }
  }

  if (vbWidth <= 0 || vbHeight <= 0) {
    const attrW = parseFloat(svg.getAttribute('width') || '') || 0
    const attrH = parseFloat(svg.getAttribute('height') || '') || 0
    const rect = svg.getBoundingClientRect()
    vbWidth = attrW > 0 ? attrW : rect.width > 0 ? rect.width : 800
    vbHeight = attrH > 0 ? attrH : rect.height > 0 ? rect.height : 600
  }

  return { vbX, vbY, vbWidth, vbHeight }
}

export async function copyMermaidAsImage(svgElement: SVGSVGElement | HTMLElement | null): Promise<void> {
  if (!svgElement) throw new Error('SVG element not provided')

  const svg = svgElement as SVGSVGElement
  const { vbX, vbY, vbWidth, vbHeight } = parseSvgIntrinsicBox(svg)

  const diagramWidth = Math.max(1, Math.round(vbWidth))
  const diagramHeight = Math.max(1, Math.round(vbHeight))

  // Generous balanced padding around the diagram matching the preview card breathing room
  const padding = Math.round(Math.max(20, Math.min(40, Math.min(diagramWidth, diagramHeight) * 0.045)))
  const logicalWidth = diagramWidth + padding * 2
  const logicalHeight = diagramHeight + padding * 2
  const scale = computeHdScale(logicalWidth, logicalHeight)

  const canvasWidth = Math.round(logicalWidth * scale)
  const canvasHeight = Math.round(logicalHeight * scale)
  const svgRenderWidth = Math.round(diagramWidth * scale)
  const svgRenderHeight = Math.round(diagramHeight * scale)
  const padPx = Math.round(padding * scale)

  const clonedSvg = svg.cloneNode(true) as SVGSVGElement
  clonedSvg.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  clonedSvg.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink')
  clonedSvg.setAttribute('viewBox', `${vbX} ${vbY} ${vbWidth} ${vbHeight}`)
  clonedSvg.setAttribute('preserveAspectRatio', 'xMidYMid meet')

  // Clear inline editor-fit sizing/transforms before setting full HD raster dimensions
  clonedSvg.removeAttribute('style')
  clonedSvg.setAttribute('width', String(svgRenderWidth))
  clonedSvg.setAttribute('height', String(svgRenderHeight))
  clonedSvg.style.setProperty('width', `${svgRenderWidth}px`, 'important')
  clonedSvg.style.setProperty('height', `${svgRenderHeight}px`, 'important')
  clonedSvg.style.setProperty('max-width', 'none', 'important')
  clonedSvg.style.setProperty('max-height', 'none', 'important')
  clonedSvg.style.setProperty('display', 'block', 'important')
  clonedSvg.style.setProperty('background', 'transparent', 'important')

  // Embed any externally-referenced Mermaid style block from <head> without deleting existing styles
  const svgId = svg.id || svg.getAttribute('id')
  if (svgId) {
    const headStyle =
      document.getElementById(`style-${svgId}`) ||
      document.querySelector(`style[id*="${svgId}"]`)
    if (headStyle && !clonedSvg.querySelector(`style[id="${headStyle.id}"]`)) {
      clonedSvg.prepend(headStyle.cloneNode(true))
    }
  }

  const computed = getComputedStyle(document.documentElement)
  const previewBg = resolvePreviewBackground(svg)
  const bgSurface =
    computed.getPropertyValue('--bg-surface').trim() ||
    computed.getPropertyValue('--bg-editor').trim() ||
    previewBg
  const borderColor =
    computed.getPropertyValue('--border-color').trim() ||
    computed.getPropertyValue('--border-dim').trim() ||
    'rgba(148, 163, 184, 0.22)'
  const borderStrong =
    computed.getPropertyValue('--border-strong').trim() || 'rgba(161, 161, 170, 0.45)'
  const textMain = computed.getPropertyValue('--text-main').trim() || '#f1f5f9'
  const textMuted = computed.getPropertyValue('--text-muted').trim() || '#94a3b8'
  const accent =
    computed.getPropertyValue('--text-accent').trim() ||
    computed.getPropertyValue('--accent-color').trim() ||
    '#38bdf8'
  const uiFont =
    computed.getPropertyValue('--font-ui').trim() ||
    'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'

  // Use proper SVG namespace <style> with CDATA so XML serialization never breaks on `>` selectors
  // and mirror the preview CSS rules from mermaid.css so the export matches the preview 1:1.
  const overrideStyle = document.createElementNS('http://www.w3.org/2000/svg', 'style')
  overrideStyle.textContent = `/*<![CDATA[*/
    :root {
      --bg-surface: ${bgSurface};
      --border-color: ${borderColor};
      --border-strong: ${borderStrong};
      --text-main: ${textMain};
      --text-muted: ${textMuted};
      --text-accent: ${accent};
      --accent-color: ${accent};
      --font-ui: ${uiFont};
    }
    svg[viewBox] {
      font-family: ${uiFont};
      shape-rendering: geometricPrecision;
      text-rendering: geometricPrecision;
    }
    text, tspan, .nodeLabel, .edgeLabel, foreignObject div, foreignObject span, foreignObject p {
      font-family: ${uiFont};
      -webkit-font-smoothing: antialiased;
      text-rendering: geometricPrecision;
    }
    foreignObject p {
      margin: 0;
      line-height: 1.35;
    }
    .edgeLabel {
      font-size: 12px;
    }
    svg[aria-roledescription="mindmap"] text,
    svg[aria-roledescription="mindmap"] tspan,
    svg[aria-roledescription="mindmap"] foreignObject,
    svg[aria-roledescription="mindmap"] foreignObject div,
    svg[aria-roledescription="mindmap"] foreignObject span,
    svg[aria-roledescription="mindmap"] foreignObject p,
    svg[aria-roledescription="timeline"] text,
    svg[aria-roledescription="timeline"] tspan,
    svg[aria-roledescription="timeline"] foreignObject,
    svg[aria-roledescription="timeline"] foreignObject div,
    svg[aria-roledescription="timeline"] foreignObject span,
    svg[aria-roledescription="timeline"] foreignObject p {
      font-family: ${uiFont} !important;
      fill: ${textMain} !important;
      color: ${textMain} !important;
    }
    svg[aria-roledescription="mindmap"] .node-bkg,
    svg[aria-roledescription="mindmap"] .node-circle,
    svg[aria-roledescription="mindmap"] path.node-bkg {
      stroke-width: 1.5px !important;
      filter: none !important;
    }
    svg[aria-roledescription="mindmap"] .edge {
      stroke-width: 1.75px !important;
      stroke-opacity: 0.72 !important;
    }
    svg[aria-roledescription="timeline"] .lineWrapper line {
      stroke: ${borderStrong} !important;
      stroke-width: 1.5px !important;
    }
  /*]]>*/`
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
    img.width = svgRenderWidth
    img.height = svgRenderHeight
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

    // Paint the exact preview background so the copied PNG matches Lumina's preview 1:1
    ctx.fillStyle = previewBg
    ctx.fillRect(0, 0, canvasWidth, canvasHeight)

    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, padPx, padPx, svgRenderWidth, svgRenderHeight)

    const pngBlob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'))
    if (!pngBlob) throw new Error('Canvas export failed')
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })])
  } finally {
    URL.revokeObjectURL(blobUrl)
  }
}

export default copyMermaidAsImage
