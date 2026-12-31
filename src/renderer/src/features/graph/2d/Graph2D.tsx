import React, { forwardRef, useRef, useEffect, useImperativeHandle } from 'react'
import ForceGraph2D from 'react-force-graph-2d'
import { useSettingsStore } from '../../../core/store/SettingStore'
import { useWorkspaceStore } from '../../../core/store/workspaceStore'
import { usePerformanceStore } from '../usePerformanceStore'
import {
  drawClusterHulls,
  drawLayoutGuides,
  getCanvasThemePalette,
  type LabelRect,
  type TimelineGuideBounds,
  type ViewportBounds
} from '../graphs'
import {
  computeClusterHulls,
  getLinkEndpointId,
  makeUndirectedEdgeKey,
  type ClusterHull,
  type ClusterInfo,
  type GraphLayoutMode
} from '../utils/graphAnalytics'
import {
  drawAdaptiveDotGrid,
  drawNebulaGlows,
  getClusterEdgeColor,
  getLinkCurvature
} from '../utils/graphAtmosphere'
import {
  buildFlatEdgeCache,
  EDGE_FLAG_GHOST,
  GraphSpatialIndex,
  SegmentScratchBuffer,
  type FlatEdgeCache
} from '../utils/spatialIndex'

export interface Graph2DFrameContext {
  viewportBounds: ViewportBounds | null
  placedLabels: LabelRect[]
}

export interface TimelapseRefState {
  active: boolean
  progress: number
}

export interface Graph2DInnerProps {
  isOpen?: boolean
  dimensions: { width: number; height: number }
  graphData: { nodes: any[]; links: any[] }
  paintNode: (node: any, ctx: CanvasRenderingContext2D, globalScale: number) => void
  hoverNode: any
  setHoverNode: (node: any) => void
  defaultLineColor: string
  accentRgb?: string
  onNavigate?: (snippet: any) => void
  onNodeClick?: (node: any, event?: MouseEvent) => void
  setIsEngineReady: (ready: boolean) => void
  isCentralNode?: (node: any) => boolean
  onWorkerDragStart?: () => void
  onWorkerDrag?: (node: any) => void
  onWorkerDragEnd?: (node: any, isCentral?: boolean) => void
  onNodePositionChanged?: (node: any) => void
  layoutMode?: GraphLayoutMode
  showClusters?: boolean
  clusters?: Map<number, ClusterInfo>
  enablePulses?: boolean
  shortestPathEdgeKeys?: Set<string> | null
  focusNodeSet?: Map<string, number> | null
  frameContextRef?: React.MutableRefObject<Graph2DFrameContext>
  timelapseRef?: React.MutableRefObject<TimelapseRefState>
  isTimelapsePlaying?: boolean
  timelineBounds?: TimelineGuideBounds | null
}

const Graph2DInner = forwardRef<any, Graph2DInnerProps>(
  (
    {
      dimensions,
      graphData,
      paintNode,
      hoverNode,
      setHoverNode,
      accentRgb,
      onNavigate,
      onNodeClick,
      setIsEngineReady,
      isCentralNode,
      onWorkerDragStart,
      onWorkerDrag,
      onWorkerDragEnd,
      layoutMode = 'force',
      showClusters = false,
      clusters,
      enablePulses = true,
      shortestPathEdgeKeys,
      focusNodeSet,
      frameContextRef,
      timelapseRef,
      isTimelapsePlaying = false,
      timelineBounds = null
    },
    ref
  ) => {
    const selectedSnippet = useWorkspaceStore((s) => s.selectedNote)

    // Cached per-frame settings & theme RGB to avoid 60,000/sec getComputedStyle & store reads
    const cachedRgbRef = useRef<string>(accentRgb || '167, 139, 250')
    useEffect(() => {
      if (accentRgb) {
        cachedRgbRef.current = accentRgb
        return
      }
      if (typeof document !== 'undefined') {
        const rootRgb = getComputedStyle(document.documentElement)
          .getPropertyValue('--text-accent-rgb')
          .trim()
        if (rootRgb) cachedRgbRef.current = rootRgb
      }
    }, [accentRgb])

    const frameSettingsRef = useRef(useSettingsStore.getState().settings)
    const cachedHullsRef = useRef<{ ts: number; hulls: ClusterHull[] }>({ ts: 0, hulls: [] })
    const hullMorphUntilRef = useRef<number>(0)
    const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const lastHoverNodeRef = useRef<any>(null)
    const hasShortestPath = Boolean(shortestPathEdgeKeys && shortestPathEdgeKeys.size > 0)

    // Invalidate cluster hulls immediately whenever layoutMode changes so islands morph dynamically
    useEffect(() => {
      cachedHullsRef.current = { ts: 0, hulls: [] }
      hullMorphUntilRef.current = performance.now() + 1800
    }, [layoutMode])

    useEffect(() => {
      return () => {
        if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current)
      }
    }, [])
    const isLargeGraph = graphData.nodes.length > 500 || graphData.links.length > 1000
    const useBatchedLinks = graphData.links.length > 250

    // Pre-indexed SoA flat edge cache & reusable Float32Array scratch buffers (zero per-frame GC)
    const flatEdgeCacheRef = useRef<FlatEdgeCache | null>(null)
    const scratchRef = useRef<{
      base: SegmentScratchBuffer
      ghost: SegmentScratchBuffer
      active: SegmentScratchBuffer
      shortest: SegmentScratchBuffer
    } | null>(null)
    if (!scratchRef.current) {
      scratchRef.current = {
        base: new SegmentScratchBuffer(1024),
        ghost: new SegmentScratchBuffer(512),
        active: new SegmentScratchBuffer(64),
        shortest: new SegmentScratchBuffer(32)
      }
    }

    useEffect(() => {
      flatEdgeCacheRef.current = useBatchedLinks
        ? buildFlatEdgeCache(graphData.nodes, graphData.links)
        : null
    }, [graphData, useBatchedLinks])

    // Keep global fast-LOD flag synced without per-node store reads
    useEffect(() => {
      ;(window as any)._luminaIsLargeGraph = isLargeGraph
    }, [isLargeGraph])

    return (
      <ForceGraph2D
        ref={ref as any}
        width={dimensions.width}
        height={dimensions.height}
        graphData={graphData}
        nodeCanvasObject={paintNode}
        onNodeHover={(node: any) => {
          if ((window as any)._luminaIsDragging || ((window as any)._luminaPanUntil || 0) > performance.now()) return
          if (hoverTimerRef.current) {
            clearTimeout(hoverTimerRef.current)
            hoverTimerRef.current = null
          }
          // Gentle stickiness when hopping directly between dense neighboring nodes so you don't lose focus
          if (node && lastHoverNodeRef.current && node !== lastHoverNodeRef.current && isLargeGraph) {
            hoverTimerRef.current = setTimeout(() => {
              hoverTimerRef.current = null
              lastHoverNodeRef.current = node
              setHoverNode(node)
            }, 65)
            return
          }
          lastHoverNodeRef.current = node
          setHoverNode(node)
        }}
        nodePointerAreaPaint={(node: any, color: string, ctx: CanvasRenderingContext2D) => {
          // Skip offscreen shadow hit-test canvas work while rapidly panning/dragging
          if ((window as any)._luminaIsDragging || ((window as any)._luminaPanUntil || 0) > performance.now()) {
            return
          }
          if (timelapseRef?.current.active) {
            const order = typeof node.timelapseOrder === 'number' ? node.timelapseOrder : 0
            if (order > timelapseRef.current.progress) return
          }
          const nx = node.x
          const ny = node.y
          if (typeof nx !== 'number' || typeof ny !== 'number') return
          const bounds = frameContextRef?.current?.viewportBounds
          if (bounds && (nx + 40 < bounds.minX || nx - 40 > bounds.maxX || ny + 40 < bounds.minY || ny - 40 > bounds.maxY)) {
            return
          }
          const sizeMult = frameSettingsRef.current.graphNodeSize || 1.5
          const scale = Math.max(0.5, (window as any)._luminaGlobalScale || 1)
          const baseR = node.val ? Math.min(20, Math.max(4, Math.sqrt(node.val) * 3)) : 4
          // Keep hit radius tight when zoomed in so dense nodes don't steal hover/clicks from each other
          const hitPad = Math.max(1.2, Math.min(5, 4.5 / scale))
          const hitRadius = baseR * sizeMult + hitPad

          ctx.fillStyle = color
          ctx.beginPath()
          ctx.arc(nx, ny, hitRadius, 0, 2 * Math.PI, false)
          ctx.fill()
        }}
        linkVisibility={
          useBatchedLinks
            ? false
            : (link: any) => {
          if (timelapseRef?.current.active) {
            const prog = timelapseRef.current.progress
            const srcOrder = typeof link.source?.timelapseOrder === 'number' ? link.source.timelapseOrder : 0
            const tgtOrder = typeof link.target?.timelapseOrder === 'number' ? link.target.timelapseOrder : 0
            if (srcOrder > prog || tgtOrder > prog) return false
          }

          const srcId = getLinkEndpointId(link.source)
          const tgtId = getLinkEndpointId(link.target)

          // Shortest path edges are always visible
          if (hasShortestPath && shortestPathEdgeKeys!.has(makeUndirectedEdgeKey(srcId, tgtId))) {
            return true
          }

          const isSelected =
            selectedSnippet &&
            (link.source.snippetId === selectedSnippet.id || link.target.snippetId === selectedSnippet.id)
          const isHovered =
            hoverNode && (srcId === hoverNode?.id || tgtId === hoverNode?.id)
          if (isSelected || isHovered) return true

          const isGhost = link.source.group === 'ghost' || link.target.group === 'ghost'

          if (isGhost) {
            const scale = (window as any)._luminaGlobalScale || 1
            const visibilitySlider = frameSettingsRef.current.graphGhostLinkOpacity ?? 0.3
            if (visibilitySlider <= 0) return false
            if (scale < 1.2 && visibilitySlider < 0.5) return false
          } else {
            const scale = (window as any)._luminaGlobalScale
            if (scale && scale < 0.8) {
              const isLargeGraph = graphData.nodes.length > 150
              const threshold = (isLargeGraph ? 2.4 : 1.5) / scale
              const weight = (link.source.val || 1) + (link.target.val || 1)
              if (weight < threshold) return false
            }
          }

          return true
        }
        }
        linkCurvature={useBatchedLinks ? 0 : getLinkCurvature}
        linkColor={(link: any) => {
          const srcId = getLinkEndpointId(link.source)
          const tgtId = getLinkEndpointId(link.target)

          if (hasShortestPath && shortestPathEdgeKeys!.has(makeUndirectedEdgeKey(srcId, tgtId))) {
            return 'rgba(251, 191, 36, 0.95)'
          }

          const settings = frameSettingsRef.current
          const rgb = cachedRgbRef.current

          if (focusNodeSet && (!focusNodeSet.has(srcId) || !focusNodeSet.has(tgtId))) {
            return `rgba(${rgb}, 0.025)`
          }

          const isHoverConnected = hoverNode && (srcId === hoverNode.id || tgtId === hoverNode.id)
          const isSelectedConnected =
            selectedSnippet &&
            (link.source.snippetId === selectedSnippet.id ||
              link.target.snippetId === selectedSnippet.id)
          const isActive = isHoverConnected || isSelectedConnected

          const isGhost = link.source.group === 'ghost' || link.target.group === 'ghost'

          if (isActive) {
            const highlightOpacity = settings.graphLinkHighlightOpacity ?? 0.85
            return getClusterEdgeColor(link, highlightOpacity, rgb)
          }

          if (isGhost) {
            const ghostOpacity = settings.graphGhostLinkOpacity ?? 0.3
            return `rgba(${rgb}, ${ghostOpacity * 0.35})`
          }

          if (hoverNode || selectedSnippet || hasShortestPath) {
            const dimOpacity = settings.graphLinkDimOpacity ?? 0.04
            return `rgba(${rgb}, ${dimOpacity})`
          }

          const baseAlpha = graphData.nodes.length > 200 ? 0.13 : 0.18
          return getClusterEdgeColor(link, baseAlpha, rgb)
        }}
        linkWidth={(link: any) => {
          const srcId = getLinkEndpointId(link.source)
          const tgtId = getLinkEndpointId(link.target)

          if (hasShortestPath && shortestPathEdgeKeys!.has(makeUndirectedEdgeKey(srcId, tgtId))) {
            return 1.5
          }

          const isHoverConnected = hoverNode && (srcId === hoverNode.id || tgtId === hoverNode.id)
          const isSelectedConnected =
            selectedSnippet &&
            (link.source.snippetId === selectedSnippet.id ||
              link.target.snippetId === selectedSnippet.id)
          if (isHoverConnected || isSelectedConnected) return 0.75

          const isGhost = link.source.group === 'ghost' || link.target.group === 'ghost'
          if (isGhost) return 0.08
          if (link.type === 'semantic') return 0.11
          const srcVal = typeof link.source === 'object' ? link.source.val || 1 : 1
          const tgtVal = typeof link.target === 'object' ? link.target.val || 1 : 1
          return srcVal + tgtVal >= 10 ? 0.22 : 0.16
        }}
        linkDirectionalArrowLength={(link: any) => {
          const srcId = getLinkEndpointId(link.source)
          const tgtId = getLinkEndpointId(link.target)
          if (hasShortestPath && shortestPathEdgeKeys!.has(makeUndirectedEdgeKey(srcId, tgtId))) {
            return 4.5
          }
          if (hoverNode && (srcId === hoverNode.id || tgtId === hoverNode.id)) {
            return 3.2
          }
          return 0
        }}
        linkDirectionalArrowRelPos={0.85}
        linkDirectionalParticles={(link: any) => {
          if (isLargeGraph || !enablePulses || (window as any)._luminaIsDragging) return 0
          const srcId = getLinkEndpointId(link.source)
          const tgtId = getLinkEndpointId(link.target)
          if (hasShortestPath && shortestPathEdgeKeys!.has(makeUndirectedEdgeKey(srcId, tgtId))) {
            return 3
          }
          const isHover = hoverNode && (srcId === hoverNode.id || tgtId === hoverNode.id)
          const isSelected =
            selectedSnippet &&
            (link.source?.snippetId === selectedSnippet.id ||
              link.target?.snippetId === selectedSnippet.id)
          if (isHover || isSelected) return 2

          // Ambient pulses along hub highways (and small vaults) without lagging huge graphs
          const isGhost = link.source?.group === 'ghost' || link.target?.group === 'ghost'
          if (isGhost) return 0
          if (graphData.links.length <= 120) return 1
          const srcRank = typeof link.source === 'object' ? link.source.pageRank ?? 0 : 0
          const tgtRank = typeof link.target === 'object' ? link.target.pageRank ?? 0 : 0
          const srcVal = typeof link.source === 'object' ? link.source.val ?? 1 : 1
          const tgtVal = typeof link.target === 'object' ? link.target.val ?? 1 : 1
          if (graphData.links.length > 1000) {
            return (srcRank >= 0.55 && tgtRank >= 0.55) || srcVal + tgtVal >= 10 ? 1 : 0
          }
          if ((srcRank >= 0.45 && tgtRank >= 0.45) || srcVal + tgtVal >= 8) return 1
          return 0
        }}
        linkDirectionalParticleWidth={(link: any) => {
          const srcId = getLinkEndpointId(link.source)
          const tgtId = getLinkEndpointId(link.target)
          if (hasShortestPath && shortestPathEdgeKeys!.has(makeUndirectedEdgeKey(srcId, tgtId))) {
            return 2.4
          }
          if (hoverNode && (srcId === hoverNode.id || tgtId === hoverNode.id)) {
            return 1.8
          }
          return 1.35
        }}
        linkDirectionalParticleSpeed={0.006}
        linkDirectionalParticleColor={(link: any) => {
          const srcId = getLinkEndpointId(link.source)
          const tgtId = getLinkEndpointId(link.target)
          if (hasShortestPath && shortestPathEdgeKeys!.has(makeUndirectedEdgeKey(srcId, tgtId))) {
            return '#fbbf24'
          }
          return getClusterEdgeColor(link, 0.92, cachedRgbRef.current)
        }}
        onNodeClick={(node: any, event?: MouseEvent) => {
          if (onNodeClick) {
            onNodeClick(node, event)
            return
          }
          if (node.snippetId) {
            const currentNotes = useWorkspaceStore.getState().notes || []
            const s = currentNotes.find((sn) => sn.id === node.snippetId)
            if (s && onNavigate) onNavigate(s)
          }
        }}
        onRenderFramePre={(ctx: CanvasRenderingContext2D, globalScale: number) => {
          const now = performance.now()
          const isPanning = ((window as any)._luminaPanUntil || 0) > now
          const isDragging = Boolean((window as any)._luminaIsDragging)
          ;(window as any)._luminaIsPanning = isPanning
          ;(window as any)._luminaIsLargeGraph = isLargeGraph
          ;(window as any)._luminaGlobalScale = globalScale
          ;(window as any)._luminaFrameStart = now
          ;(window as any)._luminaNodesRenderTime = 0

          // Snapshot settings once per frame
          frameSettingsRef.current = useSettingsStore.getState().settings

          // Reset label collision rects & compute viewport world bounds in O(1) via transform matrix
          let bounds: ViewportBounds | null = null
          if (frameContextRef) {
            frameContextRef.current.placedLabels.length = 0
            if (dimensions.width > 0 && dimensions.height > 0) {
              if (typeof ctx.getTransform === 'function') {
                const m = ctx.getTransform()
                const dpr = m.a / (globalScale || 1)
                if (m.a !== 0 && Number.isFinite(m.e) && Number.isFinite(m.f)) {
                  const invScale = 1 / m.a
                  const minX = -m.e * invScale
                  const minY = -m.f * invScale
                  const maxX = (dimensions.width * dpr - m.e) * invScale
                  const maxY = (dimensions.height * dpr - m.f) * invScale
                  bounds = {
                    minX: Math.min(minX, maxX),
                    maxX: Math.max(minX, maxX),
                    minY: Math.min(minY, maxY),
                    maxY: Math.max(minY, maxY)
                  }
                  frameContextRef.current.viewportBounds = bounds
                }
              } else {
                const fg = (ref as React.MutableRefObject<any>)?.current
                if (fg && typeof fg.screen2GraphCoords === 'function') {
                  try {
                    const topLeft = fg.screen2GraphCoords(0, 0)
                    const bottomRight = fg.screen2GraphCoords(dimensions.width, dimensions.height)
                    if (
                      topLeft &&
                      bottomRight &&
                      Number.isFinite(topLeft.x) &&
                      Number.isFinite(bottomRight.x)
                    ) {
                      bounds = {
                        minX: Math.min(topLeft.x, bottomRight.x),
                        maxX: Math.max(topLeft.x, bottomRight.x),
                        minY: Math.min(topLeft.y, bottomRight.y),
                        maxY: Math.max(topLeft.y, bottomRight.y)
                      }
                      frameContextRef.current.viewportBounds = bounds
                    }
                  } catch {
                    frameContextRef.current.viewportBounds = null
                  }
                }
              }
            }
          }

          const palette = getCanvasThemePalette()

          // Subtle adaptive architectural dot grid (skip during rapid pan/drag on huge graphs)
          if (!isLargeGraph || (!isPanning && !isDragging)) {
            drawAdaptiveDotGrid(ctx, bounds, globalScale, palette.isLight)
          }

          // Render lightweight geometric layout guides (Radial rings / Timeline axis)
          drawLayoutGuides(
            ctx,
            layoutMode,
            graphData.nodes.length,
            globalScale,
            palette.isLight,
            cachedRgbRef.current,
            timelineBounds
          )

          // Render translucent Semantic Cluster Territories behind edges & nodes.
          // Recompute rapidly while morphing between layouts so island shapes stay dynamic.
          if (showClusters && clusters && clusters.size > 0) {
            const isMorphing = now < hullMorphUntilRef.current
            const hullInterval = isMorphing ? 80 : graphData.nodes.length > 800 ? 650 : 160
            if (
              (!isPanning || isMorphing) &&
              (now - cachedHullsRef.current.ts > hullInterval || cachedHullsRef.current.hulls.length === 0)
            ) {
              cachedHullsRef.current = {
                ts: now,
                hulls: computeClusterHulls(graphData.nodes, clusters, 26)
              }
            }
            if (cachedHullsRef.current.hulls.length > 0) {
              drawNebulaGlows(ctx, cachedHullsRef.current.hulls, palette.isLight, globalScale)
              drawClusterHulls(ctx, cachedHullsRef.current.hulls, globalScale, palette.isLight)
            }
          }

          // Zero-GC SoA batched link renderer: collapses 15,000-40,000 Canvas draw calls into 2-4 strokes
          const edgeCache = flatEdgeCacheRef.current
          if (useBatchedLinks && edgeCache && edgeCache.count > 0 && scratchRef.current) {
            const nodes = graphData.nodes
            const settings = frameSettingsRef.current
            const rgb = cachedRgbRef.current
            const hoverId = hoverNode?.id ?? null
            const selectedId = selectedSnippet?.id ?? null
            const ghostOpacity = settings.graphGhostLinkOpacity ?? 0.3
            const showGhostLinks =
              ghostOpacity > 0 && !(isLargeGraph && (isPanning || isDragging) && globalScale < 0.9)
            const timelapseActive = Boolean(timelapseRef?.current.active)
            const timelapseProg = timelapseActive ? timelapseRef!.current.progress : 1
            const scaleNorm = Math.max(0.5, globalScale)
            const hasActiveFocus = Boolean(hoverId || selectedId || hasShortestPath || focusNodeSet)

            const bMinX = bounds ? bounds.minX - 20 : -Infinity
            const bMaxX = bounds ? bounds.maxX + 20 : Infinity
            const bMinY = bounds ? bounds.minY - 20 : -Infinity
            const bMaxY = bounds ? bounds.maxY + 20 : Infinity

            const { base, ghost, active, shortest } = scratchRef.current
            base.reset()
            ghost.reset()
            active.reset()
            shortest.reset()

            const { count, srcIndices, dstIndices, flags } = edgeCache
            for (let i = 0; i < count; i++) {
              const si = srcIndices[i]
              const di = dstIndices[i]
              if (si < 0 || di < 0) continue
              const s = nodes[si]
              const t = nodes[di]
              if (!s || !t) continue
              const sx = s.x
              const sy = s.y
              const tx = t.x
              const ty = t.y
              if (sx === undefined || sy === undefined || tx === undefined || ty === undefined) continue

              // Viewport AABB culling (4 float comparisons)
              if (bounds) {
                if (
                  (sx < bMinX && tx < bMinX) ||
                  (sx > bMaxX && tx > bMaxX) ||
                  (sy < bMinY && ty < bMinY) ||
                  (sy > bMaxY && ty > bMaxY)
                ) {
                  continue
                }
              }

              if (timelapseActive) {
                if ((s.timelapseOrder || 0) > timelapseProg || (t.timelapseOrder || 0) > timelapseProg) {
                  continue
                }
              }

              if (hasShortestPath && shortestPathEdgeKeys!.has(makeUndirectedEdgeKey(s.id, t.id))) {
                shortest.push(sx, sy, tx, ty)
                continue
              }

              if (
                (hoverId !== null && (s.id === hoverId || t.id === hoverId)) ||
                (selectedId !== null && (s.snippetId === selectedId || t.snippetId === selectedId))
              ) {
                active.push(sx, sy, tx, ty)
                continue
              }

              if (focusNodeSet && (!focusNodeSet.has(s.id) || !focusNodeSet.has(t.id))) {
                continue
              }

              if ((flags[i] & EDGE_FLAG_GHOST) !== 0) {
                if (!showGhostLinks) continue
                if (globalScale < 0.7 && ghostOpacity < 0.5) continue
                ghost.push(sx, sy, tx, ty)
              } else {
                base.push(sx, sy, tx, ty)
              }
            }

            // Stroke 1: Normal edges
            if (base.length > 0) {
              const alpha = hasActiveFocus
                ? (settings.graphLinkDimOpacity ?? 0.04)
                : palette.isLight
                  ? 0.16
                  : 0.14
              const d = base.data
              ctx.beginPath()
              for (let i = 0; i < base.length; i += 4) {
                ctx.moveTo(d[i], d[i + 1])
                ctx.lineTo(d[i + 2], d[i + 3])
              }
              ctx.strokeStyle = `rgba(${rgb}, ${alpha})`
              ctx.lineWidth = Math.max(0.18, 0.55 / scaleNorm)
              ctx.stroke()
            }

            // Stroke 2: Ghost / unresolved edges
            if (ghost.length > 0) {
              const gAlpha = hasActiveFocus ? Math.min(0.03, ghostOpacity * 0.15) : ghostOpacity * 0.32
              const d = ghost.data
              ctx.beginPath()
              for (let i = 0; i < ghost.length; i += 4) {
                ctx.moveTo(d[i], d[i + 1])
                ctx.lineTo(d[i + 2], d[i + 3])
              }
              ctx.strokeStyle = `rgba(${rgb}, ${gAlpha})`
              ctx.lineWidth = Math.max(0.12, 0.38 / scaleNorm)
              ctx.stroke()
            }

            // Stroke 3: Hover / selected edges
            if (active.length > 0) {
              const d = active.data
              ctx.beginPath()
              for (let i = 0; i < active.length; i += 4) {
                ctx.moveTo(d[i], d[i + 1])
                ctx.lineTo(d[i + 2], d[i + 3])
              }
              ctx.strokeStyle = `rgba(${rgb}, ${settings.graphLinkHighlightOpacity ?? 0.85})`
              ctx.lineWidth = Math.max(0.55, 1.15 / scaleNorm)
              ctx.stroke()
            }

            // Stroke 4: Shortest path edges
            if (shortest.length > 0) {
              const d = shortest.data
              ctx.beginPath()
              for (let i = 0; i < shortest.length; i += 4) {
                ctx.moveTo(d[i], d[i + 1])
                ctx.lineTo(d[i + 2], d[i + 3])
              }
              ctx.strokeStyle = 'rgba(251, 191, 36, 0.95)'
              ctx.lineWidth = Math.max(1.1, 2.0 / scaleNorm)
              ctx.stroke()
            }
          }
        }}
        onRenderFramePost={() => {
          const now = performance.now()
          const frameTime = now - ((window as any)._luminaFrameStart || now)
          const nodesTime = (window as any)._luminaNodesRenderTime || 0
          const linksTime = Math.max(0, frameTime - nodesTime)

          const fps = (window as any)._luminaLastFrame
            ? 1000 / (now - (window as any)._luminaLastFrame)
            : 60
          ;(window as any)._luminaLastFrame = now

          if (
            !(window as any)._luminaLastHudUpdate ||
            now - (window as any)._luminaLastHudUpdate > 500
          ) {
            ;(window as any)._luminaLastHudUpdate = now
            usePerformanceStore.getState().updateMetrics({
              frameTime,
              fps,
              nodesRenderTime: nodesTime,
              linksRenderTime: linksTime,
              nodeCount: graphData?.nodes?.length || 0,
              linkCount: graphData?.links?.length || 0
            })
          }
        }}
        backgroundColor="transparent"
        autoPauseRedraw={isLargeGraph ? !isTimelapsePlaying : !isTimelapsePlaying && !enablePulses}
        enableNodeDrag={true}
        enableZoomInteraction={true}
        enablePanInteraction={true}
        minZoom={0.05}
        maxZoom={20}
        cooldownTicks={0}
        d3AlphaDecay={0.05}
        d3VelocityDecay={0.4}
        onNodeDrag={(node: any) => {
          if (!(window as any)._luminaIsDragging) {
            ;(window as any)._luminaIsDragging = true
            document.body.style.cursor = 'grabbing'
            if (onWorkerDragStart) onWorkerDragStart()
          }
          if (onWorkerDrag) onWorkerDrag(node)
        }}
        onNodeDragEnd={(node: any) => {
          ;(window as any)._luminaIsDragging = false
          document.body.style.cursor = ''
          if (setHoverNode) setHoverNode(null)
          // Release the node after drag so the graph flows naturally like Obsidian
          node.fx = null
          node.fy = null
          if (onWorkerDragEnd) onWorkerDragEnd(node, true)
        }}
        onZoom={() => {
          ;(window as any)._luminaPanUntil = performance.now() + 140
        }}
        onEngineStop={() => setIsEngineReady(true)}
      />
    )
  }
)

Graph2DInner.displayName = 'Graph2DInner'
const SafeGraph2DInner = Graph2DInner as any

export interface Graph2DProps
  extends Omit<Graph2DInnerProps, 'onWorkerDragStart' | 'onWorkerDrag' | 'onWorkerDragEnd'> {
  [key: string]: any
}

const Graph2D = forwardRef<any, Graph2DProps>(function Graph2DWrapper(props, ref) {
  const fgRef = useRef<any>(null)

  useImperativeHandle(
    ref,
    () => ({
      zoom: (...args: any[]) => fgRef.current?.zoom?.(...args),
      zoomToFit: (...args: any[]) => fgRef.current?.zoomToFit?.(...args),
      centerAt: (...args: any[]) => fgRef.current?.centerAt?.(...args),
      d3Force: (...args: any[]) => fgRef.current?.d3Force?.(...args),
      d3ReheatSimulation: (...args: any[]) => fgRef.current?.d3ReheatSimulation?.(...args),
      resumeAnimation: () => fgRef.current?.resumeAnimation?.(),
      getGraphBbox: (...args: any[]) => fgRef.current?.getGraphBbox?.(...args),
      screen2GraphCoords: (...args: any[]) => fgRef.current?.screen2GraphCoords?.(...args),
      graph2ScreenCoords: (...args: any[]) => fgRef.current?.graph2ScreenCoords?.(...args),
      refreshCanvas: () => {
        // Trigger a single zero-physics canvas repaint when scrubbing Timelapse while paused
        const fg = fgRef.current
        if (!fg) return
        if (typeof fg.resumeAnimation === 'function') {
          fg.resumeAnimation()
        }
        if (typeof fg.zoom === 'function') {
          const z = fg.zoom()
          if (typeof z === 'number' && Number.isFinite(z)) fg.zoom(z)
        }
      }
    }),
    []
  )

  const workerRef = useRef<Worker | null>(null)
  const hasFittedInitialTickRef = useRef(false)
  const draggingNodeIdRef = useRef<string | null>(null)
  const pendingDragRef = useRef<{ id: string; x: number; y: number } | null>(null)
  const dragRafRef = useRef<number | null>(null)
  const panWrapRef = useRef<HTMLDivElement | null>(null)
  const panGlideRafRef = useRef<number | null>(null)
  const spatialIndexRef = useRef<GraphSpatialIndex>(new GraphSpatialIndex(96))
  const lastSpatialRebuildRef = useRef(0)

  useEffect(() => {
    if (fgRef.current) {
      fgRef.current.d3Force('charge', null)
      fgRef.current.d3Force('link', null)
      fgRef.current.d3Force('center', null)
      fgRef.current.d3Force('collide', null)
    }

    workerRef.current = new Worker(new URL('../physics.worker.ts', import.meta.url), {
      type: 'module'
    })

    const repelForce = useSettingsStore.getState().settings.graphRepelForce ?? 0.3
    const linkForce = useSettingsStore.getState().settings.graphLinkForce ?? 0.05
    const centerForce = useSettingsStore.getState().settings.graphCenterForce ?? 0.05

    const safeNodes = props.graphData.nodes.map((n: any) => ({
      id: n.id,
      val: n.val,
      clusterId: n.clusterId ?? 0,
      pageRank: n.pageRank ?? 0,
      timeNorm: n.timeNorm ?? 0.5,
      x: n.x,
      y: n.y,
      fx: n.fx,
      fy: n.fy
    }))
    const safeLinks = props.graphData.links.map((l: any) => ({
      source: typeof l.source === 'object' ? l.source.id : l.source,
      target: typeof l.target === 'object' ? l.target.id : l.target,
      value: typeof l.value === 'number' ? l.value : 1,
      type: l.type
    }))

    workerRef.current.postMessage({
      type: 'INIT',
      payload: {
        nodes: safeNodes,
        links: safeLinks,
        layoutMode: props.layoutMode || 'force',
        settings: { repelForce, linkForce, centerForce }
      }
    })

    workerRef.current.onmessage = (e) => {
      const { type, positions } = e.data
      if (type === 'TICK' && fgRef.current && props.graphData.nodes) {
        const draggedId = draggingNodeIdRef.current
        const nodes = props.graphData.nodes
        for (let i = 0; i < nodes.length; i++) {
          const n = nodes[i]
          if (draggedId && n.id === draggedId) continue
          n.x = positions[i * 2]
          n.y = positions[i * 2 + 1]
        }
        // Keep O(1) spatial hash grid warm (throttled while settling to avoid tick overhead)
        const now = performance.now()
        if (now - lastSpatialRebuildRef.current > 120 || !hasFittedInitialTickRef.current) {
          lastSpatialRebuildRef.current = now
          spatialIndexRef.current.rebuild(nodes)
        }
        // Repaint without reheating ForceGraph2D's disabled main-thread simulation
        // (calling d3ReheatSimulation() here made two simulations fight each other and stuttered drag).
        const isResizing =
          typeof document !== 'undefined' &&
          document.documentElement.classList.contains('is-window-resizing')
        if (props.isOpen !== false && !isResizing) {
          fgRef.current.resumeAnimation?.()
        }
        if (!hasFittedInitialTickRef.current && props.graphData.nodes.length > 0) {
          hasFittedInitialTickRef.current = true
          props.setIsEngineReady(true)
          fgRef.current?.zoomToFit?.(0, 60)
        }

        workerRef.current?.postMessage(
          { type: 'RELEASE_BUFFER', payload: { buffer: positions.buffer } },
          [positions.buffer]
        )
      }
    }

    return () => {
      if (workerRef.current) {
        workerRef.current.terminate()
      }
    }
  }, [props.graphData])

  // Switch layout mode smoothly without re-creating the worker & auto-fit camera cleanly
  const prevLayoutModeRef = useRef<GraphLayoutMode | undefined>(props.layoutMode)
  useEffect(() => {
    if (workerRef.current && props.layoutMode && prevLayoutModeRef.current !== props.layoutMode) {
      prevLayoutModeRef.current = props.layoutMode
      workerRef.current.postMessage({
        type: 'SET_LAYOUT',
        payload: { layoutMode: props.layoutMode }
      })
      const fitTimer = setTimeout(() => {
        fgRef.current?.zoomToFit?.(360, 72)
      }, 360)
      return () => clearTimeout(fitTimer)
    }
    prevLayoutModeRef.current = props.layoutMode
    return undefined
  }, [props.layoutMode])

  useEffect(() => {
    let settingsTimer: ReturnType<typeof setTimeout> | null = null
    const unsub = useSettingsStore.subscribe((state, prevState) => {
      const next = state.settings
      const prev = prevState.settings
      if (
        next.graphRepelForce === prev.graphRepelForce &&
        next.graphLinkForce === prev.graphLinkForce &&
        next.graphCenterForce === prev.graphCenterForce
      ) {
        return
      }
      if (settingsTimer) clearTimeout(settingsTimer)
      settingsTimer = setTimeout(() => {
        settingsTimer = null
        if (workerRef.current) {
          workerRef.current.postMessage({
            type: 'UPDATE_SETTINGS',
            payload: {
              settings: {
                repelForce: next.graphRepelForce ?? 0.3,
                linkForce: next.graphLinkForce ?? 0.05,
                centerForce: next.graphCenterForce ?? 0.05
              }
            }
          })
        }
      }, 90)
    })
    return () => {
      if (settingsTimer) clearTimeout(settingsTimer)
      unsub()
    }
  }, [])

  useEffect(() => {
    const fg = fgRef.current
    if (!fg) return
    if (props.isOpen === false) {
      fg.pauseAnimation?.()
    } else {
      fg.resumeAnimation?.()
    }
  }, [props.isOpen])

  useEffect(() => {
    const handleReset = () => {
      workerRef.current?.postMessage({ type: 'RESET_POSITIONS' })
    }
    const handleReleaseDrag = () => {
      if (dragRafRef.current !== null) {
        cancelAnimationFrame(dragRafRef.current)
        dragRafRef.current = null
      }
      pendingDragRef.current = null
      if ((window as any)._luminaIsDragging) {
        ;(window as any)._luminaIsDragging = false
        document.body.style.cursor = ''
        if (draggingNodeIdRef.current) {
          const id = draggingNodeIdRef.current
          draggingNodeIdRef.current = null
          workerRef.current?.postMessage({ type: 'DRAG_END', payload: { id, isCentral: true } })
        }
      }
    }
    window.addEventListener('reset-graph-positions', handleReset)
    window.addEventListener('pointerup', handleReleaseDrag)
    window.addEventListener('mouseup', handleReleaseDrag)
    window.addEventListener('blur', handleReleaseDrag)
    return () => {
      window.removeEventListener('reset-graph-positions', handleReset)
      window.removeEventListener('pointerup', handleReleaseDrag)
      window.removeEventListener('mouseup', handleReleaseDrag)
      window.removeEventListener('blur', handleReleaseDrag)
      handleReleaseDrag()
      if (panGlideRafRef.current !== null) {
        cancelAnimationFrame(panGlideRafRef.current)
        panGlideRafRef.current = null
      }
    }
  }, [])

  // Kinetic Obsidian-smooth inertia glide when releasing a pan gesture on empty canvas
  useEffect(() => {
    const el = panWrapRef.current
    if (!el) return
    let active = false
    let lastX = 0
    let lastY = 0
    let lastT = 0
    let vx = 0
    let vy = 0

    const stopGlide = () => {
      if (panGlideRafRef.current !== null) {
        cancelAnimationFrame(panGlideRafRef.current)
        panGlideRafRef.current = null
      }
    }

    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 || (window as any)._luminaIsDragging) return
      stopGlide()
      active = true
      lastX = e.clientX
      lastY = e.clientY
      lastT = performance.now()
      vx = 0
      vy = 0
    }

    const onMove = (e: PointerEvent) => {
      if (!active) return
      if ((window as any)._luminaIsDragging) {
        active = false
        return
      }
      const now = performance.now()
      const dt = Math.max(1, now - lastT)
      const dx = e.clientX - lastX
      const dy = e.clientY - lastY
      vx = vx * 0.45 + (dx / dt) * 16.67 * 0.55
      vy = vy * 0.45 + (dy / dt) * 16.67 * 0.55
      lastX = e.clientX
      lastY = e.clientY
      lastT = now
    }

    const onUp = () => {
      if (!active) return
      active = false
      if ((window as any)._luminaIsDragging) return
      const speed = Math.hypot(vx, vy)
      if (speed < 1.2 || performance.now() - lastT > 80) return
      const fg = fgRef.current
      if (!fg || typeof fg.centerAt !== 'function' || typeof fg.screen2GraphCoords !== 'function') {
        return
      }

      const step = () => {
        vx *= 0.89
        vy *= 0.89
        if (Math.hypot(vx, vy) < 0.25 || (window as any)._luminaIsDragging) {
          panGlideRafRef.current = null
          return
        }
        const z = typeof fg.zoom === 'function' ? fg.zoom() || 1 : 1
        const center = fg.centerAt()
        if (center && Number.isFinite(center.x) && Number.isFinite(center.y)) {
          ;(window as any)._luminaPanUntil = performance.now() + 80
          fg.centerAt(center.x - vx / z, center.y - vy / z, 0)
        }
        panGlideRafRef.current = requestAnimationFrame(step)
      }
      panGlideRafRef.current = requestAnimationFrame(step)
    }

    el.addEventListener('pointerdown', onDown, { passive: true })
    window.addEventListener('pointermove', onMove, { passive: true })
    window.addEventListener('pointerup', onUp, { passive: true })
    el.addEventListener('wheel', stopGlide, { passive: true })
    return () => {
      stopGlide()
      el.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      el.removeEventListener('wheel', stopGlide)
    }
  }, [])

  return (
    <div ref={panWrapRef} style={{ width: '100%', height: '100%' }}>
      <SafeGraph2DInner
        {...props}
        ref={fgRef}
        onWorkerDragStart={() => workerRef.current?.postMessage({ type: 'DRAG_START' })}
        onWorkerDrag={(node: any) => {
          draggingNodeIdRef.current = node.id
          pendingDragRef.current = { id: node.id, x: node.x, y: node.y }
          if (dragRafRef.current === null) {
            dragRafRef.current = requestAnimationFrame(() => {
              dragRafRef.current = null
              const payload = pendingDragRef.current
              if (payload && workerRef.current) {
                workerRef.current.postMessage({ type: 'DRAG', payload })
              }
            })
          }
        }}
        onWorkerDragEnd={(node: any, isCentral?: boolean) => {
          draggingNodeIdRef.current = null
          if (dragRafRef.current !== null) {
            cancelAnimationFrame(dragRafRef.current)
            dragRafRef.current = null
          }
          pendingDragRef.current = null
          workerRef.current?.postMessage({
            type: 'DRAG_END',
            payload: { id: node.id, x: node.x, y: node.y, isCentral }
          })
          if (!isCentral) {
            props.onNodePositionChanged?.(node)
          }
        }}
      />
    </div>
  )
})

export default React.memo(Graph2D)
