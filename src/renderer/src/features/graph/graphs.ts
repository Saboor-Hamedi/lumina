import type { GraphColorMode } from './utils/graphAnalytics'
export {
  drawClusterHulls,
  drawLayoutGuides,
  type TimelineGuideBounds
} from './utils/graphGuides'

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

const stringColorCache = new Map<string, string>()

export const stringToColor = (str: string): string => {
  const cached = stringColorCache.get(str)
  if (cached !== undefined) return cached
  let hash = 0
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash)
  }
  const h = Math.abs(hash) % 360
  const color = `hsl(${h}, 68%, 60%)`
  if (stringColorCache.size < 1024) stringColorCache.set(str, color)
  return color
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

/** Canonical color constants shared by 2D canvas, 3D WebGL, and the sidebar legend. */
export const GRAPH_NODE_COLORS = {
  ghost: 'rgba(150,150,150,0.3)',
  ghostBorder: 'rgba(148,163,184,0.85)',
  ghost3D: '#475569',
  tag: '#14b8a6',
  mention: '#ff79c6'
} as const

export interface NodeLegendColors {
  noteBackground: string
  noteTitle: string
  ghostBackground: string
  ghostBorder: string
  tagBackground: string
  mentionBackground: string
}

/** Invalidates the cached canvas theme palette when `:root` style variables change dynamically. */
export function invalidateCanvasThemeCache(): void {
  cachedCanvasTheme = null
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
  if (node.group === 'ghost') return GRAPH_NODE_COLORS.ghost
  if (node.group === 'tag') return GRAPH_NODE_COLORS.tag
  if (node.group === 'mention') return GRAPH_NODE_COLORS.mention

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
 * Computes live legend swatch colors directly from `getNodeColor` and the active renderer mode
 * so sidebar swatches always mirror the real node colors on both 2D and 3D canvases.
 */
export function computeNodeLegendColors(
  nodes: GraphNode[],
  defaultNodeColor = '#40bafa',
  colorMode: GraphColorMode = 'default',
  is3DMode = false
): NodeLegendColors {
  let noteBackground = defaultNodeColor
  let noteTitle = `Notes (${colorMode})`

  if (colorMode === 'recency') {
    noteBackground = 'linear-gradient(135deg, hsl(220, 28%, 44%), hsl(155, 80%, 60%))'
    noteTitle = 'Notes (older slate → recent emerald)'
  } else if (colorMode === 'centrality') {
    noteBackground = 'linear-gradient(135deg, hsl(238, 58%, 52%), hsl(38, 90%, 62%))'
    noteTitle = 'Notes (low rank indigo → hub amber)'
  } else {
    const counts = new Map<string, number>()
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i]
      if (n.group === 'ghost' || n.group === 'tag' || n.group === 'mention') continue
      const c = getNodeColor(n, undefined, defaultNodeColor, colorMode)
      counts.set(c, (counts.get(c) || 0) + 1)
    }

    if (counts.size === 1) {
      const [onlyColor] = counts.keys()
      noteBackground = onlyColor
    } else if (counts.size > 1) {
      const topColors = Array.from(counts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([color]) => color)
      noteBackground =
        topColors.length === 1 ? topColors[0] : `linear-gradient(135deg, ${topColors.join(', ')})`
      noteTitle = `Notes (${counts.size} active colors · ${colorMode})`
    }
  }

  return {
    noteBackground,
    noteTitle,
    ghostBackground: is3DMode ? GRAPH_NODE_COLORS.ghost3D : GRAPH_NODE_COLORS.ghost,
    ghostBorder: is3DMode ? 'rgba(148,163,184,0.55)' : GRAPH_NODE_COLORS.ghostBorder,
    tagBackground: GRAPH_NODE_COLORS.tag,
    mentionBackground: GRAPH_NODE_COLORS.mention
  }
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
    const pad = showText ? r + 60 : r + 8
    if (nx + pad < bounds.minX || nx - pad > bounds.maxX || ny + pad < bounds.minY || ny - pad > bounds.maxY) {
      return
    }
  }

  const isPathNode = Boolean(options?.isPathNode)
  const isFocusRoot = Boolean(options?.isFocusRoot)
  const isFocusDimmed = Boolean(options?.isFocusDimmed)
  const isHub = (node.pageRank ?? 0) >= 0.72 && (node.linkCount || 0) >= 2
  const accentRgb = options?.accentRgb || '167, 139, 250'
  const palette = getCanvasThemePalette()
  const isFastLOD = Boolean(
    (window as any)._luminaIsLargeGraph ||
      (window as any)._luminaIsDragging ||
      ((window as any)._luminaPanUntil || 0) > performance.now()
  )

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
  const screenR = drawR * globalScale
  const isHighlightedNode = isHovered || isActive || isPathNode || isFocusRoot
  const drawMask = !isFastLOD && (screenR >= 4 || isHighlightedNode)

  if (node.group === 'ghost' && hasStroke) {
    // Unresolved / Ghost note: avoid expensive setLineDash() unless zoomed in or hovered
    if (drawMask) {
      ctx.globalAlpha = 1.0
      ctx.beginPath()
      ctx.arc(nx, ny, drawR + 0.5, 0, 2 * Math.PI, false)
      ctx.fillStyle = opaqueMask
      ctx.fill()
      ctx.globalAlpha = baseAlpha
    }

    ctx.beginPath()
    ctx.arc(nx, ny, drawR, 0, 2 * Math.PI, false)
    ctx.fillStyle = palette.isLight ? '#cbd5e1' : '#333b4a'
    ctx.fill()
    const useDash = isHovered && !isFastLOD
    if (isHighlightedNode || (!isFastLOD && screenR >= 10 && screenR <= 48)) {
      if (useDash && typeof ctx.setLineDash === 'function') ctx.setLineDash([2.2, 1.8])
      ctx.strokeStyle = isHovered
        ? nodeFillColor
        : palette.isLight
          ? 'rgba(71, 85, 105, 0.7)'
          : 'rgba(148, 163, 184, 0.55)'
      ctx.lineWidth = Math.max(0.45, 0.8 / Math.max(0.6, Math.sqrt(globalScale)))
      ctx.stroke()
      if (useDash && typeof ctx.setLineDash === 'function') ctx.setLineDash([])
    }
    ctx.fillStyle = nodeFillColor
  } else if (node.group === 'tag' && hasLineTo) {
    // Tag node: crisp solid rotated diamond
    const d = drawR * 1.15
    if (drawMask) {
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
    }

    ctx.beginPath()
    ctx.moveTo(nx, ny - d)
    ctx.lineTo(nx + d, ny)
    ctx.lineTo(nx, ny + d)
    ctx.lineTo(nx - d, ny)
    ctx.closePath()
    ctx.fillStyle = nodeFillColor
    ctx.fill()
    if (hasStroke && (!isFastLOD && screenR >= 5 || isHighlightedNode)) {
      ctx.strokeStyle = palette.isLight ? 'rgba(0,0,0,0.2)' : 'rgba(0,0,0,0.35)'
      ctx.lineWidth = Math.max(0.45, 0.7 / Math.max(0.6, Math.sqrt(globalScale)))
      ctx.stroke()
    }
  } else if (node.group === 'mention' && hasLineTo) {
    // Mention node: crisp solid hexagon
    const rad = drawR * 1.08
    if (drawMask) {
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
    }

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
    if (hasStroke && (!isFastLOD && screenR >= 5 || isHighlightedNode)) {
      ctx.strokeStyle = palette.isLight ? 'rgba(0,0,0,0.2)' : 'rgba(0,0,0,0.35)'
      ctx.lineWidth = Math.max(0.45, 0.7 / Math.max(0.6, Math.sqrt(globalScale)))
      ctx.stroke()
    }
  } else {
    // Screen-space LOD: skip redundant backing disks & expensive radial gradients when zoomed out or large
    if (drawMask) {
      // Opaque solid backing disk so lines terminate cleanly outside the ball
      ctx.globalAlpha = 1.0
      ctx.beginPath()
      ctx.arc(nx, ny, drawR + 0.8, 0, 2 * Math.PI, false)
      ctx.fillStyle = opaqueMask
      ctx.fill()
    }

    // Solid filled ball body
    ctx.globalAlpha = baseAlpha
    ctx.beginPath()
    ctx.arc(nx, ny, drawR, 0, 2 * Math.PI, false)
    ctx.fillStyle = nodeFillColor
    ctx.fill()

    // Tactile spherical shading overlay (skip on large graphs, rapid pan/drag, or huge zoomed-in disks)
    if (
      !isDimmed &&
      !isFastLOD &&
      screenR >= 8 &&
      screenR <= 36 &&
      drawR >= 2.2 &&
      typeof ctx.createRadialGradient === 'function'
    ) {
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
    if (!isDimmed && hasStroke && ((!isFastLOD && screenR >= 5) || isHighlightedNode)) {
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

  // Draw text only when needed (skip during drag; keep screen-space font compact even when zoomed far in)
  if (!isDragging && showText && (isHighPriorityLabel || isTopHub || globalScale > 1.25)) {
    const label = (node.label || node.id || '').replace(/[*"']/g, '')
    const displayLabel =
      !isHighPriorityLabel && label.length > 26 ? `${label.slice(0, 25)}…` : label
    // Target crisp ~9–11px screen-space height across zoom levels instead of giant zoomed-in billboards
    const screenPx = isHighPriorityLabel ? 10.5 : isTopHub ? 9.5 : 8.5
    const safeScale = Math.max(0.5, globalScale)
    const fontSize = Math.min(5.2, screenPx / safeScale)
    ctx.font = `${isActive || isPathNode || isFocusRoot || isTopHub ? '600 ' : '400 '}${fontSize}px Inter, -apple-system, sans-serif`

    // Label collision avoidance for non-priority labels so zoomed views stay crisp
    const placedLabels = options?.placedLabels
    let canPlace = true
    if (placedLabels && !isHighPriorityLabel) {
      const approxWidth = Math.min(displayLabel.length, 26) * fontSize * 0.56
      const approxHeight = fontSize * 1.35
      const lx1 = nx - approxWidth / 2
      const ly1 = ny + drawR + Math.min(2, 3 / safeScale)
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

      // Subtle pill backdrop behind high-priority labels (no expensive software shadowBlur)
      const textY = ny + drawR + Math.min(2, 3 / safeScale)
      if (isHighPriorityLabel && typeof ctx.measureText === 'function' && typeof ctx.fillRect === 'function') {
        const tw = ctx.measureText(displayLabel).width
        const padX = Math.min(2.4, 4 / safeScale)
        const padY = Math.min(1.0, 1.8 / safeScale)
        const rx = nx - tw / 2 - padX
        const ry = textY - padY
        const rw = tw + padX * 2
        const rh = fontSize + padY * 2
        ctx.fillStyle = palette.labelBg
        if (typeof ctx.roundRect === 'function') {
          ctx.beginPath()
          ctx.roundRect(rx, ry, rw, rh, Math.min(2.0, 3.2 / safeScale))
          ctx.fill()
        } else {
          ctx.fillRect(rx, ry, rw, rh)
        }
      }

      ctx.fillStyle = isPathNode
        ? '#fbbf24'
        : isActive
          ? palette.isLight
            ? palette.textMain
            : '#ffffff'
          : palette.textMain
      ctx.fillText(displayLabel, nx, textY)

      ctx.globalAlpha = 1.0
    }
  }

  if (trackPerf) {
    ;(window as any)._luminaNodesRenderTime += performance.now() - start
  }
}