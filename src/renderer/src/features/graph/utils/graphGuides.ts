/**
 * graphGuides.ts
 *
 * Lightweight 2D Canvas helpers for semantic cluster territory hulls and
 * geometric layout guides (concentric Radial orbital rings & Timeline axis).
 * Extracted from `graphs.ts` to keep every graph module well under 700 lines.
 */

import type { ClusterHull, GraphLayoutMode } from './graphAnalytics'

export interface TimelineGuideBounds {
  minTs: number
  maxTs: number
}

function formatShortDateLabel(ts: number): string {
  try {
    return new Date(ts).toLocaleDateString(undefined, { month: 'short', year: '2-digit' })
  } catch {
    return ''
  }
}

/**
 * Renders smooth translucent convex-hull "Semantic Territories" behind graph nodes.
 */
export function drawClusterHulls(
  ctx: CanvasRenderingContext2D,
  hulls: ClusterHull[],
  globalScale: number,
  isLight: boolean
): void {
  if (!hulls || hulls.length === 0) return

  ctx.save()
  const safeScale = Math.max(0.25, globalScale)
  const baseFillAlpha = isLight ? 0.05 : 0.045
  const majorFillAlpha = isLight ? 0.068 : 0.06
  const strokeAlpha = isLight ? 0.22 : 0.18

  for (const hull of hulls) {
    const pts = hull.points
    if (pts.length < 3) continue

    const isMajor = hull.nodeCount >= 6
    let minY = pts[0][1]

    ctx.beginPath()
    const last = pts[pts.length - 1]
    const first = pts[0]
    ctx.moveTo((last[0] + first[0]) / 2, (last[1] + first[1]) / 2)

    for (let i = 0; i < pts.length; i++) {
      const curr = pts[i]
      if (curr[1] < minY) minY = curr[1]
      const next = pts[(i + 1) % pts.length]
      const midX = (curr[0] + next[0]) / 2
      const midY = (curr[1] + next[1]) / 2
      ctx.quadraticCurveTo(curr[0], curr[1], midX, midY)
    }
    ctx.closePath()

    ctx.fillStyle = `rgba(${hull.rgb}, ${isMajor ? majorFillAlpha : baseFillAlpha})`
    ctx.fill()

    const lineW = Math.max(0.6, (isMajor ? 1.3 : 1.05) / Math.max(0.3, globalScale))
    ctx.lineWidth = lineW
    ctx.strokeStyle = `rgba(${hull.rgb}, ${isMajor ? strokeAlpha * 1.15 : strokeAlpha})`
    if (typeof ctx.setLineDash === 'function') {
      ctx.setLineDash(
        hull.nodeCount <= 4
          ? [3 / Math.max(0.4, globalScale), 2.5 / Math.max(0.4, globalScale)]
          : []
      )
    }
    ctx.stroke()
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([])

    // Draw calm editorial territory title + node count cleanly ABOVE the hull so it never collides with the hub
    if (globalScale >= 0.15 && globalScale <= 2.6 && hull.label) {
      const fontSize = Math.max(5.5, Math.min(13.5, 11 / Math.max(0.48, Math.sqrt(globalScale))))
      const text = `${hull.label.toUpperCase()} · ${hull.nodeCount}`
      ctx.font = `600 ${fontSize}px Inter, -apple-system, sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'bottom'
      ctx.fillStyle = `rgba(${hull.rgb}, ${isLight ? 0.7 : 0.66})`
      ctx.fillText(text, hull.centroidX, minY - 8 / safeScale)
    }
  }

  ctx.restore()
}

/**
 * Draws lightweight, theme-aware geometric guides for structured 2D layouts
 * (concentric orbital rings for Radial, chronological axis for Timeline).
 * Strictly O(1) draw calls (<0.03ms per frame).
 */
export function drawLayoutGuides(
  ctx: CanvasRenderingContext2D,
  layoutMode: GraphLayoutMode | undefined,
  nodeCount: number,
  globalScale: number,
  isLight: boolean,
  accentRgb: string,
  timelineBounds?: TimelineGuideBounds | null
): void {
  if (!layoutMode || layoutMode === 'force' || layoutMode === 'cluster' || nodeCount <= 0) return

  const safeScale = Math.max(0.25, globalScale)
  const lineWidth = Math.max(0.45, 0.95 / safeScale)
  const guideStroke = isLight
    ? `rgba(${accentRgb}, 0.16)`
    : `rgba(${accentRgb}, 0.14)`
  const subtleStroke = isLight
    ? 'rgba(30, 30, 40, 0.08)'
    : 'rgba(255, 255, 255, 0.07)'
  const labelColor = isLight
    ? 'rgba(50, 50, 65, 0.45)'
    : 'rgba(210, 220, 240, 0.38)'

  ctx.save()

  if (layoutMode === 'radial') {
    const maxRing = Math.min(640, Math.max(240, Math.sqrt(nodeCount) * 40))
    const rings = [0.25, 0.5, 0.75, 1.0]

    // Subtle center crosshair
    ctx.strokeStyle = subtleStroke
    ctx.lineWidth = lineWidth
    ctx.beginPath()
    ctx.moveTo(-maxRing * 1.05, 0)
    ctx.lineTo(maxRing * 1.05, 0)
    ctx.moveTo(0, -maxRing * 1.05)
    ctx.lineTo(0, maxRing * 1.05)
    ctx.stroke()

    // Concentric orbital rings
    rings.forEach((ratio, idx) => {
      const r = maxRing * ratio
      ctx.beginPath()
      ctx.arc(0, 0, r, 0, Math.PI * 2)
      ctx.strokeStyle = idx === 0 ? guideStroke : subtleStroke
      if (typeof ctx.setLineDash === 'function') {
        ctx.setLineDash(idx === rings.length - 1 ? [6 / safeScale, 6 / safeScale] : [])
      }
      ctx.lineWidth = idx === 0 ? lineWidth * 1.2 : lineWidth
      ctx.stroke()
    })

    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([])

    if (globalScale >= 0.22 && globalScale <= 2.5) {
      const fontSize = Math.max(4.5, Math.min(12, 9.5 / Math.sqrt(safeScale)))
      ctx.font = `500 ${fontSize}px Inter, -apple-system, sans-serif`
      ctx.fillStyle = labelColor
      ctx.textAlign = 'left'
      ctx.textBaseline = 'bottom'
      ctx.fillText('HUBS', 6 / safeScale, -maxRing * 0.25 - 3 / safeScale)
      ctx.fillText('OUTER', 6 / safeScale, -maxRing - 3 / safeScale)
    }
  } else if (layoutMode === 'timeline') {
    const spanX = Math.min(1300, Math.max(460, nodeCount * 15))
    const halfSpan = spanX / 2
    const axisY = Math.min(300, Math.max(150, Math.sqrt(nodeCount) * 20))

    // Main horizontal chronological baseline
    ctx.strokeStyle = guideStroke
    ctx.lineWidth = lineWidth * 1.25
    ctx.beginPath()
    ctx.moveTo(-halfSpan - 24, axisY)
    ctx.lineTo(halfSpan + 24, axisY)
    ctx.stroke()

    // 5 vertical tick hairlines + date labels
    const ticks = 5
    const hasDates =
      timelineBounds &&
      Number.isFinite(timelineBounds.minTs) &&
      Number.isFinite(timelineBounds.maxTs) &&
      timelineBounds.maxTs > timelineBounds.minTs
    const fontSize = Math.max(5, Math.min(12, 10 / Math.sqrt(safeScale)))
    ctx.font = `500 ${fontSize}px Inter, -apple-system, sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'

    for (let i = 0; i < ticks; i++) {
      const t = i / (ticks - 1)
      const x = (t - 0.5) * spanX

      // Faint vertical guide
      ctx.strokeStyle = subtleStroke
      ctx.lineWidth = lineWidth
      if (typeof ctx.setLineDash === 'function') {
        ctx.setLineDash([4 / safeScale, 6 / safeScale])
      }
      ctx.beginPath()
      ctx.moveTo(x, -axisY * 0.85)
      ctx.lineTo(x, axisY)
      ctx.stroke()

      // Crisp tick mark on baseline
      if (typeof ctx.setLineDash === 'function') ctx.setLineDash([])
      ctx.strokeStyle = guideStroke
      ctx.beginPath()
      ctx.moveTo(x, axisY - 5 / safeScale)
      ctx.lineTo(x, axisY + 5 / safeScale)
      ctx.stroke()

      if (globalScale >= 0.18 && globalScale <= 3.0) {
        const label = hasDates
          ? formatShortDateLabel(
              timelineBounds!.minTs + t * (timelineBounds!.maxTs - timelineBounds!.minTs)
            )
          : i === 0
            ? 'Oldest'
            : i === ticks - 1
              ? 'Newest'
              : ''
        if (label) {
          ctx.fillStyle = labelColor
          ctx.fillText(label, x, axisY + 9 / safeScale)
        }
      }
    }
  }

  ctx.restore()
}
