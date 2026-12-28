/**
 * Project Structure Standard: features/Explorer/utils/canvasThumbnail.ts
 * Lightweight, zero-IPC pure SVG thumbnail model builder for `.canvas` files.
 * Supports BOTH Lumina Draw (`elements[]`) and Spatial Canvas (`nodes[]` / `edges[]` / `strokes[]`).
 */

export interface PreviewRect {
  kind: 'rect' | 'ellipse' | 'diamond'
  x: number
  y: number
  w: number
  h: number
  rx: number
  fill: string
  stroke: string
  strokeWidth: number
  opacity: number
  dash?: string
  label?: string
}

export interface PreviewPath {
  kind: 'path'
  points: string
  stroke: string
  strokeWidth: number
  opacity: number
  dash?: string
  arrowEnd?: { x: number; y: number; angle: number }
}

export interface PreviewText {
  kind: 'text'
  x: number
  y: number
  text: string
  color: string
  fontSize: number
  opacity: number
}

export type CanvasPreviewPrimitive = PreviewRect | PreviewPath | PreviewText

export interface CanvasPreviewModel {
  viewBox: string
  primitives: CanvasPreviewPrimitive[]
  isEmpty: boolean
}

const NODE_COLOR_MAP: Record<string, { stroke: string; fill: string }> = {
  red: { stroke: '#ef4444', fill: 'rgba(239, 68, 68, 0.16)' },
  orange: { stroke: '#f97316', fill: 'rgba(249, 115, 22, 0.16)' },
  yellow: { stroke: '#eab308', fill: 'rgba(234, 179, 8, 0.18)' },
  green: { stroke: '#22c55e', fill: 'rgba(34, 197, 94, 0.16)' },
  cyan: { stroke: '#06b6d4', fill: 'rgba(6, 182, 212, 0.16)' },
  purple: { stroke: '#a855f7', fill: 'rgba(168, 85, 247, 0.16)' },
  blue: { stroke: '#3b82f6', fill: 'rgba(59, 130, 246, 0.16)' },
  pink: { stroke: '#ec4899', fill: 'rgba(236, 72, 153, 0.16)' },
  default: { stroke: '#818cf8', fill: 'rgba(129, 140, 248, 0.12)' }
}

function strokeDashFor(style?: string, sw = 2): string | undefined {
  if (style === 'dashed') return `${sw * 3.5} ${sw * 2.5}`
  if (style === 'dotted') return `${sw} ${sw * 2}`
  return undefined
}

function safeColor(val: unknown, fallback: string): string {
  if (typeof val !== 'string' || !val.trim()) return fallback
  const t = val.trim()
  if (t === 'transparent' || t === 'none') return 'none'
  return t
}

/**
 * Parses a `.canvas` JSON string into a normalized, auto-fitted SVG preview model.
 * Caps primitive count at 240 so even massive 5,000-element canvases render in <1ms.
 */
export function parseCanvasPreview(content: string | undefined | null): CanvasPreviewModel {
  if (!content || typeof content !== 'string' || !content.trim()) {
    return { viewBox: '0 0 100 75', primitives: [], isEmpty: true }
  }

  let data: any
  try {
    data = JSON.parse(content)
  } catch {
    return { viewBox: '0 0 100 75', primitives: [], isEmpty: true }
  }
  if (!data || typeof data !== 'object') {
    return { viewBox: '0 0 100 75', primitives: [], isEmpty: true }
  }

  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity

  const expand = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return
    if (x < minX) minX = x
    if (y < minY) minY = y
    if (x > maxX) maxX = x
    if (y > maxY) maxY = y
  }

  const primitives: CanvasPreviewPrimitive[] = []
  const MAX_PRIMITIVES = 240

  // 1. Lumina Draw format (`elements[]` or `scene.elements[]`)
  const drawElements: any[] = Array.isArray(data.elements)
    ? data.elements
    : Array.isArray(data.scene?.elements)
      ? data.scene.elements
      : []

  if (drawElements.length > 0) {
    const step = drawElements.length > MAX_PRIMITIVES ? Math.ceil(drawElements.length / MAX_PRIMITIVES) : 1
    for (let i = 0; i < drawElements.length && primitives.length < MAX_PRIMITIVES; i += step) {
      const el = drawElements[i]
      if (!el || el.isDeleted) continue
      const x = Number(el.x) || 0
      const y = Number(el.y) || 0
      const w = Math.abs(Number(el.width) || 0)
      const h = Math.abs(Number(el.height) || 0)
      const stroke = safeColor(el.strokeColor, '#94a3b8')
      const fill = safeColor(el.backgroundColor, 'none')
      const sw = Math.max(1.5, Number(el.strokeWidth) || 2)
      const opacity = typeof el.opacity === 'number' ? Math.max(0.15, Math.min(1, el.opacity > 1 ? el.opacity / 100 : el.opacity)) : 1
      const dash = strokeDashFor(el.strokeStyle, sw)

      if (el.type === 'freedraw' || el.type === 'line' || el.type === 'arrow') {
        const pts: any[] = Array.isArray(el.points) ? el.points : []
        if (pts.length >= 2) {
          const stride = pts.length > 60 ? Math.ceil(pts.length / 60) : 1
          const coords: string[] = []
          let lastX = x
          let lastY = y
          let prevX = x
          let prevY = y
          for (let p = 0; p < pts.length; p += stride) {
            const pt = pts[p]
            const px = x + (Array.isArray(pt) ? Number(pt[0]) || 0 : Number(pt?.x) || 0)
            const py = y + (Array.isArray(pt) ? Number(pt[1]) || 0 : Number(pt?.y) || 0)
            expand(px, py)
            coords.push(`${px.toFixed(1)},${py.toFixed(1)}`)
            prevX = lastX
            prevY = lastY
            lastX = px
            lastY = py
          }
          // Always include final endpoint
          const endPt = pts[pts.length - 1]
          const ex = x + (Array.isArray(endPt) ? Number(endPt[0]) || 0 : Number(endPt?.x) || 0)
          const ey = y + (Array.isArray(endPt) ? Number(endPt[1]) || 0 : Number(endPt?.y) || 0)
          if (ex !== lastX || ey !== lastY) {
            expand(ex, ey)
            coords.push(`${ex.toFixed(1)},${ey.toFixed(1)}`)
            prevX = lastX
            prevY = lastY
            lastX = ex
            lastY = ey
          }
          primitives.push({
            kind: 'path',
            points: coords.join(' '),
            stroke: stroke === 'none' ? '#94a3b8' : stroke,
            strokeWidth: sw,
            opacity,
            dash,
            ...(el.type === 'arrow'
              ? { arrowEnd: { x: lastX, y: lastY, angle: Math.atan2(lastY - prevY, lastX - prevX) } }
              : {})
          })
        }
        continue
      }

      if (el.type === 'text') {
        const txt = String(el.text || '').trim().split('\n')[0].slice(0, 28)
        const fs = Math.max(12, Number(el.fontSize) || 18)
        expand(x, y)
        expand(x + Math.max(w, txt.length * fs * 0.55), y + Math.max(h, fs * 1.2))
        if (txt) {
          primitives.push({
            kind: 'text',
            x,
            y: y + fs,
            text: txt,
            color: safeColor(el.textColor || el.strokeColor, '#e2e8f0'),
            fontSize: fs,
            opacity
          })
        }
        continue
      }

      const effW = Math.max(w, 12)
      const effH = Math.max(h, 12)
      expand(x, y)
      expand(x + effW, y + effH)
      const kind = el.type === 'ellipse' ? 'ellipse' : el.type === 'diamond' ? 'diamond' : 'rect'
      primitives.push({
        kind,
        x,
        y,
        w: effW,
        h: effH,
        rx: el.roundness === 'round' || el.type === 'sticky' || el.type === 'card' ? Math.min(12, effW * 0.14) : 2,
        fill: fill === 'none' && el.type === 'sticky' ? 'rgba(250, 204, 21, 0.25)' : fill,
        stroke,
        strokeWidth: sw,
        opacity,
        dash
      })
    }
  }

  // 2. Spatial Canvas format (`nodes[]`, `edges[]`, `strokes[]`)
  const nodes: any[] = Array.isArray(data.nodes) ? data.nodes : []
  const edges: any[] = Array.isArray(data.edges) ? data.edges : []
  const strokes: any[] = Array.isArray(data.strokes) ? data.strokes : []

  if (nodes.length > 0 || strokes.length > 0) {
    const nodeCenters = new Map<string, { cx: number; cy: number }>()
    for (const n of nodes) {
      const x = Number(n.x) || 0
      const y = Number(n.y) || 0
      const w = Math.max(40, Number(n.width) || 200)
      const h = Math.max(30, Number(n.height) || 120)
      nodeCenters.set(String(n.id), { cx: x + w / 2, cy: y + h / 2 })
    }

    for (const edge of edges.slice(0, 80)) {
      const a = nodeCenters.get(String(edge.fromNode))
      const b = nodeCenters.get(String(edge.toNode))
      if (!a || !b) continue
      expand(a.cx, a.cy)
      expand(b.cx, b.cy)
      const palette = NODE_COLOR_MAP[String(edge.color || 'default')] || NODE_COLOR_MAP.default
      primitives.push({
        kind: 'path',
        points: `${a.cx.toFixed(1)},${a.cy.toFixed(1)} ${b.cx.toFixed(1)},${b.cy.toFixed(1)}`,
        stroke: palette.stroke,
        strokeWidth: 2.5,
        opacity: 0.72
      })
    }

    for (const n of nodes.slice(0, 120)) {
      const x = Number(n.x) || 0
      const y = Number(n.y) || 0
      const w = Math.max(40, Number(n.width) || 200)
      const h = Math.max(30, Number(n.height) || 120)
      expand(x, y)
      expand(x + w, y + h)
      const palette = NODE_COLOR_MAP[String(n.color || 'default')] || NODE_COLOR_MAP.default
      const shape = String(n.shape || n.shapeType || '')
      const kind = shape === 'circle' ? 'ellipse' : shape === 'diamond' ? 'diamond' : 'rect'
      primitives.push({
        kind,
        x,
        y,
        w,
        h,
        rx: 10,
        fill: palette.fill,
        stroke: palette.stroke,
        strokeWidth: 2.5,
        opacity: 0.95
      })
    }

    for (const s of strokes.slice(0, 80)) {
      const pts: any[] = Array.isArray(s.points) ? s.points : []
      if (pts.length < 2) continue
      const palette = NODE_COLOR_MAP[String(s.color || 'default')] || NODE_COLOR_MAP.default
      const stride = pts.length > 50 ? Math.ceil(pts.length / 50) : 1
      const coords: string[] = []
      for (let p = 0; p < pts.length; p += stride) {
        const px = Number(pts[p]?.x) || 0
        const py = Number(pts[p]?.y) || 0
        expand(px, py)
        coords.push(`${px.toFixed(1)},${py.toFixed(1)}`)
      }
      primitives.push({
        kind: 'path',
        points: coords.join(' '),
        stroke: palette.stroke,
        strokeWidth: Math.max(2, Number(s.strokeWidth) || 3),
        opacity: typeof s.opacity === 'number' ? s.opacity : 0.9
      })
    }
  }

  if (primitives.length === 0 || !Number.isFinite(minX) || !Number.isFinite(minY)) {
    return { viewBox: '0 0 100 75', primitives: [], isEmpty: true }
  }

  const spanW = Math.max(40, maxX - minX)
  const spanH = Math.max(30, maxY - minY)
  const padX = Math.max(14, spanW * 0.12)
  const padY = Math.max(14, spanH * 0.12)
  const viewBox = `${(minX - padX).toFixed(1)} ${(minY - padY).toFixed(1)} ${(spanW + padX * 2).toFixed(1)} ${(spanH + padY * 2).toFixed(1)}`

  return { viewBox, primitives, isEmpty: false }
}
