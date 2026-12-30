import type { ClusterHull, GraphColorMode, GraphLayoutMode } from './utils/graphAnalytics'

export interface GraphNode {
  id: string
  name?: string
  title?: string
  snippetId?: string
  group?: 'ghost' | 'tag' | 'mention' | string
  primaryTag?: string
  folder?: string
  linkCount?: number
  val?: number
  ageFactor?: number
  timestamp?: number
  pageRank?: number
  clusterId?: number
  clusterColor?: string
  clusterLabel?: string
  x?: number
  y?: number
  z?: number
  vx?: number
  vy?: number
  vz?: number
  fx?: number | null
  fy?: number | null
  fz?: number | null
  color?: string
  [key: string]: any
}

export interface ViewportBounds {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

export interface LabelRect {
  x1: number
  y1: number
  x2: number
  y2: number
}

export interface DrawNodeOptions {
  isPathNode?: boolean
  isFocusRoot?: boolean
  isFocusDimmed?: boolean
  viewportBounds?: ViewportBounds | null
  placedLabels?: LabelRect[] | null
  accentRgb?: string
  /**
   * Timelapse birth progress:
   * - undefined: normal mode (fully visible)
   * - <= 0: not yet born (skip drawing)
   * - 0 < v < 1: popping in with elastic scale & glowing birth ripple
   * - >= 1: fully born
   */
  timelapseReveal?: number
}

export const stringToColor = (str: string): string => {
  let hash = 0
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash)
  }
  const h = Math.abs(hash) % 360
  return `hsl(${h}, 68%, 60%)`
}

interface CanvasThemePalette {
  themeKey: string
  isLight: boolean
  bgApp: string
  textMain: string
  textAccent: string
  linkDefault: string
  shadowColor: string
  labelBg: string
}

let cachedCanvasTheme: CanvasThemePalette | null = null

function parseHexLuminance(color: string): number | null {
  const hex = color.trim().replace(/^#/, '')
  if (hex.length === 3) {
    const r = parseInt(hex[0] + hex[0], 16)
    const g = parseInt(hex[1] + hex[1], 16)
    const b = parseInt(hex[2] + hex[2], 16)
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255
  }
  if (hex.length === 6) {
    const r = parseInt(hex.slice(0, 2), 16)
    const g = parseInt(hex.slice(2, 4), 16)
    const b = parseInt(hex.slice(4, 6), 16)
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255
  }
  return null
}

/**
 * Resolves live computed theme colors for HTML5 Canvas 2D (which cannot parse CSS `var()`).
 * Cached per `data-theme` attribute so frame rendering stays O(1).
 */
export function getCanvasThemePalette(): CanvasThemePalette {
  if (typeof document === 'undefined') {
    return {
      themeKey: 'dark',
      isLight: false,
      bgApp: '#111111',
      textMain: '#e2e8f0',
      textAccent: '#40bafa',
      linkDefault: 'rgba(180,180,180,0.22)',
      shadowColor: 'rgba(0,0,0,0.8)',
      labelBg: 'rgba(17, 17, 22, 0.84)'
    }
  }
  const root = document.documentElement
  const themeKey = root.getAttribute('data-theme') || 'dark'
  if (cachedCanvasTheme && cachedCanvasTheme.themeKey === themeKey) {
    return cachedCanvasTheme
  }

  const styles = getComputedStyle(root)
  const bgApp =
    styles.getPropertyValue('--bg-app').trim() ||
    styles.getPropertyValue('--bg-panel').trim() ||
    '#111111'
  const textMain = styles.getPropertyValue('--text-main').trim() || '#e2e8f0'
  const textAccent = styles.getPropertyValue('--text-accent').trim() || '#40bafa'

  const lum = parseHexLuminance(bgApp)
  const isLight =
    lum !== null
      ? lum > 0.55
      : themeKey === 'light' ||
        themeKey === 'parchment' ||
        themeKey === 'porcelain' ||
        themeKey === 'rosePineDawn'

  cachedCanvasTheme = {
    themeKey,
    isLight,
    bgApp,
    textMain,
    textAccent,
    linkDefault: isLight ? 'rgba(60, 50, 40, 0.28)' : 'rgba(180, 180, 180, 0.22)',
    shadowColor: isLight ? 'rgba(255, 255, 255, 0.85)' : 'rgba(0, 0, 0, 0.8)',
    labelBg: isLight ? 'rgba(255, 255, 255, 0.88)' : 'rgba(16, 17, 22, 0.84)'
  }
  return cachedCanvasTheme
}

export const getNodeColor = (
  node: GraphNode,
  selectedSnippetId?: string,
  defaultNodeColor = '#40bafa',
  colorMode: GraphColorMode = 'default'
): string => {
  if (selectedSnippetId && node.snippetId === selectedSnippetId) {
    const palette = getCanvasThemePalette()
    return palette.isLight ? palette.textAccent : '#ffffff'
  }
  if (node.group === 'ghost') return 'rgba(150,150,150,0.3)'
  if (node.group === 'tag') return '#14b8a6' // Teal for Tags
  if (node.group === 'mention') return '#ff79c6' // Pink/Accent for Mentions

  if (colorMode === 'cluster' && node.clusterColor) {
    return node.clusterColor
  }
  if (colorMode === 'folder') {
    return node.folder ? stringToColor(node.folder) : defaultNodeColor
  }
  if (colorMode === 'recency') {
    const freshness = 1 - Math.max(0, Math.min(1, node.ageFactor ?? 0.5))
    // Fresh notes: vibrant emerald (155°), older notes: cool slate blue (220°)
    const hue = Math.round(220 - freshness * 65)
    const sat = Math.round(28 + freshness * 52)
    const light = Math.round(44 + freshness * 16)
    return `hsl(${hue}, ${sat}%, ${light}%)`
  }
  if (colorMode === 'centrality') {
    const rank = Math.max(0, Math.min(1, node.pageRank ?? 0))
    // Low rank: cool indigo (238°), high hubs: warm amber/gold (38°)
    const hue = Math.round(238 - rank * 200)
    const sat = Math.round(58 + rank * 32)
    const light = Math.round(52 + rank * 10)
    return `hsl(${hue}, ${sat}%, ${light}%)`
  }

  // Default: dynamic color by primary tag
  if (node.primaryTag) return stringToColor(node.primaryTag)

  return defaultNodeColor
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
  const fillAlpha = isLight ? 0.07 : 0.06
  const strokeAlpha = isLight ? 0.24 : 0.2
  const labelAlpha = isLight ? 0.72 : 0.65

  for (const hull of hulls) {
    const pts = hull.points
    if (pts.length < 3) continue

    ctx.beginPath()
    const last = pts[pts.length - 1]
    const first = pts[0]
    ctx.moveTo((last[0] + first[0]) / 2, (last[1] + first[1]) / 2)

    for (let i = 0; i < pts.length; i++) {
      const curr = pts[i]
      const next = pts[(i + 1) % pts.length]
      const midX = (curr[0] + next[0]) / 2
      const midY = (curr[1] + next[1]) / 2
      ctx.quadraticCurveTo(curr[0], curr[1], midX, midY)
    }
    ctx.closePath()

    ctx.fillStyle = `rgba(${hull.rgb}, ${fillAlpha})`
    ctx.fill()

    ctx.lineWidth = Math.max(0.6, 1.15 / Math.max(0.3, globalScale))
    ctx.strokeStyle = `rgba(${hull.rgb}, ${strokeAlpha})`
    if (typeof ctx.setLineDash === 'function') {
      ctx.setLineDash(hull.nodeCount <= 4 ? [3 / Math.max(0.4, globalScale), 2.5 / Math.max(0.4, globalScale)] : [])
    }
    ctx.stroke()
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([])

    // Draw calm editorial territory title without noisy pill chrome
    if (globalScale >= 0.16 && globalScale <= 2.4 && hull.label) {
      const fontSize = Math.max(5.5, Math.min(15, 12.5 / Math.max(0.45, Math.sqrt(globalScale))))
      const text = hull.label.toUpperCase()
      ctx.font = `600 ${fontSize}px Inter, -apple-system, sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = `rgba(${hull.rgb}, ${isLight ? 0.62 : 0.56})`
      ctx.fillText(text, hull.centroidX, hull.centroidY)
    }
  }

  ctx.restore()
}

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
    const maxRing = Math.min(580, Math.max(220, Math.sqrt(nodeCount) * 38))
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
    const spanX = Math.min(1200, Math.max(420, nodeCount * 14))
    const halfSpan = spanX / 2
    const axisY = Math.min(260, Math.max(130, Math.sqrt(nodeCount) * 18))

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

export const drawNode = (
  ctx: CanvasRenderingContext2D,
  node: GraphNode,
  r: number,
  color: string,
  isActive: boolean,
  isHovered: boolean,
  isSearchMatch: boolean,
  isSearchDimmed: boolean,
  isNeighborDimmed: boolean,
  showText: boolean,
  globalScale = 1,
  options?: DrawNodeOptions
): void => {
  const nx = typeof node.x === 'number' ? node.x : 0
  const ny = typeof node.y === 'number' ? node.y : 0

  // Timelapse visibility & elastic birth animation
  const reveal = options?.timelapseReveal
  if (reveal !== undefined && reveal <= 0) {
    return
  }

  // Viewport culling: skip off-screen nodes immediately
  const bounds = options?.viewportBounds
  if (bounds) {
    const pad = r + 60
    if (nx + pad < bounds.minX || nx - pad > bounds.maxX || ny + pad < bounds.minY || ny - pad > bounds.maxY) {
      return
    }
  }

  const label = (node.label || node.id || '').replace(/[*"']/g, '')
  const isPathNode = Boolean(options?.isPathNode)
  const isFocusRoot = Boolean(options?.isFocusRoot)
  const isFocusDimmed = Boolean(options?.isFocusDimmed)
  const isHub = (node.pageRank ?? 0) >= 0.72 && (node.linkCount || 0) >= 2
  const accentRgb = options?.accentRgb || '167, 139, 250'
  const palette = getCanvasThemePalette()

  // Compute elastic scale & alpha during timelapse birth
  let birthScale = 1
  let birthAlpha = 1
  let birthRipple = 0
  if (reveal !== undefined && reveal < 1) {
    // Smooth ease-out-back pop: 0.2 -> 1.18 -> 1.0
    const t = Math.max(0, Math.min(1, reveal))
    const c1 = 1.70158
    const c3 = c1 + 1
    birthScale = Math.max(0.18, 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2))
    birthAlpha = Math.min(1, t * 2.2)
    birthRipple = 1 - t
  }

  const drawR = r * birthScale

  // Dimming logic
  let baseAlpha = birthAlpha
  if (isSearchDimmed && !isHovered && !isActive && !isPathNode) {
    baseAlpha *= 0.05
  } else if (isFocusDimmed && !isHovered && !isPathNode) {
    baseAlpha *= 0.08
  } else if (isNeighborDimmed && !isPathNode) {
    baseAlpha *= 0.15
  }

  // Track node render time only when performance profiler is active
  const trackPerf = (window as any)._luminaNodesRenderTime !== undefined
  const start = trackPerf ? performance.now() : 0

  const isDimmed = baseAlpha < 0.25
  const hasStroke = typeof ctx.stroke === 'function'
  const hasLineTo = typeof ctx.lineTo === 'function' && typeof ctx.moveTo === 'function'
  const nodeFillColor = isPathNode ? '#fbbf24' : color

  // 1. Whisper-subtle ring backing only for hovered/active/path/focus nodes (zero fuzzy glow blobs)
  if (!isDimmed && (isHovered || isActive || isPathNode || isFocusRoot)) {
    const glowR = drawR * 1.9
    ctx.globalAlpha = baseAlpha * 0.11
    ctx.beginPath()
    ctx.arc(nx, ny, glowR, 0, 2 * Math.PI, false)
    ctx.fillStyle = nodeFillColor
    ctx.fill()
  }

  // 2. Expanding birth ripple ring during Timelapse pop-in
  if (birthRipple > 0.02 && hasStroke) {
    ctx.globalAlpha = birthRipple * 0.72
    ctx.beginPath()
    ctx.arc(nx, ny, drawR + (1 - birthRipple) * (r * 2.1 + 5), 0, 2 * Math.PI, false)
    ctx.strokeStyle = `rgba(${accentRgb}, 0.9)`
    ctx.lineWidth = Math.max(0.7, 1.4 * birthRipple)
    ctx.stroke()
  }

  // 3. Meaningful Semantic Node Shapes
  // Always mask edges behind the node with an opaque backing disk so lines never show inside
  const opaqueMask =
    palette.bgApp && palette.bgApp !== 'transparent' && !palette.bgApp.startsWith('rgba(')
      ? palette.bgApp
      : palette.isLight
        ? '#f8fafc'
        : '#0e1017'

  ctx.globalAlpha = baseAlpha
  if (node.group === 'ghost' && hasStroke) {
    // Unresolved / Ghost note: solid muted filled disk with crisp dashed rim (never empty inside)
    ctx.globalAlpha = 1.0
    ctx.beginPath()
    ctx.arc(nx, ny, drawR + 0.5, 0, 2 * Math.PI, false)
    ctx.fillStyle = opaqueMask
    ctx.fill()

    ctx.globalAlpha = baseAlpha
    ctx.beginPath()
    ctx.arc(nx, ny, drawR, 0, 2 * Math.PI, false)
    ctx.fillStyle = palette.isLight ? '#cbd5e1' : '#333b4a'
    ctx.fill()
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([2.2, 1.8])
    ctx.strokeStyle = isHovered
      ? nodeFillColor
      : palette.isLight
        ? 'rgba(71, 85, 105, 0.7)'
        : 'rgba(148, 163, 184, 0.55)'
    ctx.lineWidth = Math.max(0.55, 0.9 / Math.max(0.6, Math.sqrt(globalScale)))
    ctx.stroke()
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([])
    ctx.fillStyle = nodeFillColor
  } else if (node.group === 'tag' && hasLineTo) {
    // Tag node: crisp solid rotated diamond
    const d = drawR * 1.15
    ctx.globalAlpha = 1.0
    ctx.beginPath()
    ctx.moveTo(nx, ny - d - 0.8)
    ctx.lineTo(nx + d + 0.8, ny)
    ctx.lineTo(nx, ny + d + 0.8)
    ctx.lineTo(nx - d - 0.8, ny)
    ctx.closePath()
    ctx.fillStyle = opaqueMask
    ctx.fill()

    ctx.globalAlpha = baseAlpha
    ctx.beginPath()
    ctx.moveTo(nx, ny - d)
    ctx.lineTo(nx + d, ny)
    ctx.lineTo(nx, ny + d)
    ctx.lineTo(nx - d, ny)
    ctx.closePath()
    ctx.fillStyle = nodeFillColor
    ctx.fill()
    if (hasStroke) {
      ctx.strokeStyle = palette.isLight ? 'rgba(0,0,0,0.2)' : 'rgba(0,0,0,0.35)'
      ctx.lineWidth = Math.max(0.45, 0.7 / Math.max(0.6, Math.sqrt(globalScale)))
      ctx.stroke()
    }
  } else if (node.group === 'mention' && hasLineTo) {
    // Mention node: crisp solid hexagon
    const rad = drawR * 1.08
    ctx.globalAlpha = 1.0
    ctx.beginPath()
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i - Math.PI / 6
      const px = nx + (rad + 0.8) * Math.cos(a)
      const py = ny + (rad + 0.8) * Math.sin(a)
      if (i === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.closePath()
    ctx.fillStyle = opaqueMask
    ctx.fill()

    ctx.globalAlpha = baseAlpha
    ctx.beginPath()
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i - Math.PI / 6
      const px = nx + rad * Math.cos(a)
      const py = ny + rad * Math.sin(a)
      if (i === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.closePath()
    ctx.fillStyle = nodeFillColor
    ctx.fill()
    if (hasStroke) {
      ctx.strokeStyle = palette.isLight ? 'rgba(0,0,0,0.2)' : 'rgba(0,0,0,0.35)'
      ctx.lineWidth = Math.max(0.45, 0.7 / Math.max(0.6, Math.sqrt(globalScale)))
      ctx.stroke()
    }
  } else {
    // Regular & Hub Note: opaque solid backing disk so lines terminate cleanly outside the ball
    ctx.globalAlpha = 1.0
    ctx.beginPath()
    ctx.arc(nx, ny, drawR + 0.8, 0, 2 * Math.PI, false)
    ctx.fillStyle = opaqueMask
    ctx.fill()

    // Solid filled ball body
    ctx.globalAlpha = baseAlpha
    ctx.beginPath()
    ctx.arc(nx, ny, drawR, 0, 2 * Math.PI, false)
    ctx.fillStyle = nodeFillColor
    ctx.fill()

    // Tactile spherical shading overlay (makes the filled node feel solid & weighty, not flat/empty)
    if (!isDimmed && drawR >= 2.2 && typeof ctx.createRadialGradient === 'function') {
      const shade = ctx.createRadialGradient(
        nx - drawR * 0.3,
        ny - drawR * 0.3,
        drawR * 0.08,
        nx,
        ny,
        drawR
      )
      shade.addColorStop(0, palette.isLight ? 'rgba(255, 255, 255, 0.28)' : 'rgba(255, 255, 255, 0.2)')
      shade.addColorStop(0.55, 'rgba(255, 255, 255, 0)')
      shade.addColorStop(1, palette.isLight ? 'rgba(15, 23, 42, 0.22)' : 'rgba(0, 0, 0, 0.34)')
      ctx.beginPath()
      ctx.arc(nx, ny, drawR, 0, 2 * Math.PI, false)
      ctx.fillStyle = shade
      ctx.fill()
    }

    // Grounded subtle rim so every ball sits cleanly against both dark & light canvases
    if (!isDimmed && hasStroke) {
      ctx.globalAlpha = baseAlpha
      ctx.beginPath()
      ctx.arc(nx, ny, drawR, 0, 2 * Math.PI, false)
      ctx.strokeStyle = palette.isLight ? 'rgba(15, 23, 42, 0.2)' : 'rgba(0, 0, 0, 0.32)'
      ctx.lineWidth = Math.max(0.4, 0.7 / Math.max(0.6, Math.sqrt(globalScale)))
      ctx.stroke()
    }

    // Crisp transit-map center pinpoint on focal or shortest-path anchor nodes
    if (!isDimmed && (isFocusRoot || isPathNode) && drawR >= 2.5) {
      ctx.globalAlpha = baseAlpha
      ctx.beginPath()
      ctx.arc(nx, ny, Math.max(0.9, drawR * 0.28), 0, 2 * Math.PI, false)
      ctx.fillStyle = palette.isLight ? '#0f172a' : '#f8fafc'
      ctx.fill()
    }
    ctx.fillStyle = nodeFillColor
  }

  // 4. Precision hairline orbital ring for hubs, focal, path, hovered, or active nodes
  if (
    !isDimmed &&
    hasStroke &&
    (isPathNode || isFocusRoot || isHovered || isActive || isHub)
  ) {
    const scaleNorm = Math.max(0.65, Math.sqrt(globalScale))
    const orbitR = drawR + (isPathNode || isFocusRoot ? 3.2 : isHub ? 2.8 : 2.2)
    const ringColor = isPathNode
      ? 'rgba(251, 191, 36, 0.92)'
      : isFocusRoot
        ? `rgba(${accentRgb}, 0.95)`
        : nodeFillColor
    ctx.globalAlpha = baseAlpha * (isPathNode || isFocusRoot ? 1 : isHovered || isActive ? 0.72 : 0.38)
    ctx.beginPath()
    ctx.arc(nx, ny, orbitR, 0, 2 * Math.PI, false)
    ctx.strokeStyle = ringColor
    ctx.lineWidth = (isPathNode || isFocusRoot ? 1.25 : isHovered || isActive ? 0.9 : 0.65) / scaleNorm
    ctx.stroke()

    // Tiny satellite marker only on true anchor hubs
    if (isHub && !isHovered && !isPathNode) {
      ctx.globalAlpha = baseAlpha * 0.85
      ctx.beginPath()
      ctx.arc(nx + orbitR * 0.707, ny - orbitR * 0.707, Math.max(0.85, drawR * 0.13), 0, 2 * Math.PI, false)
      ctx.fillStyle = nodeFillColor
      ctx.fill()
    }
  }

  ctx.globalAlpha = 1.0

  const isDragging = Boolean((window as any)._luminaIsDragging)
  const isHighPriorityLabel = isHovered || isActive || isSearchMatch || isPathNode || isFocusRoot
  const isTopHub = isHub && globalScale >= 0.35

  // Draw text only when needed (skip during drag; apply collision avoidance for non-priority labels)
  if (!isDragging && showText && (isHighPriorityLabel || isTopHub || globalScale > 1.25)) {
    const displayLabel =
      !isHighPriorityLabel && label.length > 26 ? `${label.slice(0, 25)}…` : label
    const fontSize = isHighPriorityLabel ? 5.2 : isTopHub ? 4.8 : 3.8
    ctx.font = `${isActive || isPathNode || isFocusRoot || isTopHub ? '600 ' : '400 '}${fontSize}px Inter, -apple-system, sans-serif`

    // Label collision avoidance for non-priority labels so zoomed views stay crisp
    const placedLabels = options?.placedLabels
    let canPlace = true
    if (placedLabels && !isHighPriorityLabel) {
      const approxWidth = Math.min(displayLabel.length, 26) * fontSize * 0.56
      const approxHeight = fontSize * 1.35
      const lx1 = nx - approxWidth / 2
      const ly1 = ny + drawR + 2
      const lx2 = nx + approxWidth / 2
      const ly2 = ly1 + approxHeight
      for (let i = 0; i < placedLabels.length; i++) {
        const rect = placedLabels[i]
        if (lx1 < rect.x2 && lx2 > rect.x1 && ly1 < rect.y2 && ly2 > rect.y1) {
          canPlace = false
          break
        }
      }
      if (canPlace) {
        placedLabels.push({ x1: lx1, y1: ly1, x2: lx2, y2: ly2 })
      }
    }

    if (canPlace) {
      ctx.textAlign = 'center'
      ctx.textBaseline = 'top'

      const textAlpha =
        (isHighPriorityLabel
          ? 1
          : isTopHub
            ? Math.min(0.92, (globalScale - 0.28) / 0.45)
            : Math.min(1, (globalScale - 1.15) / 0.75)) * birthAlpha
      ctx.globalAlpha = Math.max(0, Math.min(1, textAlpha))

      // Subtle pill backdrop behind high-priority labels for crystal legibility over dense edges
      const textY = ny + drawR + 2
      if (isHighPriorityLabel && typeof ctx.measureText === 'function' && typeof ctx.fillRect === 'function') {
        const tw = ctx.measureText(displayLabel).width
        const padX = 2.6
        const padY = 1.1
        const rx = nx - tw / 2 - padX
        const ry = textY - padY
        const rw = tw + padX * 2
        const rh = fontSize + padY * 2
        ctx.fillStyle = palette.labelBg
        if (typeof ctx.roundRect === 'function') {
          ctx.beginPath()
          ctx.roundRect(rx, ry, rw, rh, 2.2)
          ctx.fill()
        } else {
          ctx.fillRect(rx, ry, rw, rh)
        }
      } else {
        ctx.shadowColor = palette.shadowColor
        ctx.shadowBlur = 2 / Math.max(0.4, globalScale)
      }

      ctx.fillStyle = isPathNode
        ? '#fbbf24'
        : isActive
          ? palette.isLight
            ? palette.textMain
            : '#ffffff'
          : palette.textMain
      ctx.fillText(displayLabel, nx, textY)

      ctx.shadowBlur = 0
      ctx.globalAlpha = 1.0
    }
  }

  if (trackPerf) {
    ;(window as any)._luminaNodesRenderTime += performance.now() - start
  }
}
