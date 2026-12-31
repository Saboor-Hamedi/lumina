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
    const hasShortestPath = Boolean(shortestPathEdgeKeys && shortestPathEdgeKeys.size > 0)

    return (
      <ForceGraph2D
        ref={ref as any}
        width={dimensions.width}
        height={dimensions.height}
        graphData={graphData}
        nodeCanvasObject={paintNode}
        onNodeHover={(node: any) => {
          if ((window as any)._luminaIsDragging) return
          setHoverNode(node)
        }}
        nodePointerAreaPaint={(node: any, color: string, ctx: CanvasRenderingContext2D) => {
          if (timelapseRef?.current.active) {
            const order = typeof node.timelapseOrder === 'number' ? node.timelapseOrder : 0
            if (order > timelapseRef.current.progress) return
          }
          const sizeMult = frameSettingsRef.current.graphNodeSize || 1.5
          const baseR = node.val ? Math.min(20, Math.max(4, Math.sqrt(node.val) * 3)) : 4
          const r = baseR * sizeMult + 5
          const hitRadius = (window as any)._luminaIsDragging ? Math.max(r + 20, 25) : r

          ctx.fillStyle = color
          ctx.beginPath()
          ctx.arc(node.x, node.y, hitRadius, 0, 2 * Math.PI, false)
          ctx.fill()
        }}
        linkVisibility={(link: any) => {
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

          if ((window as any)._luminaIsDragging || (window as any)._luminaIsPanning) {
            if (hoverNode) {
              return link.source === hoverNode || link.target === hoverNode
            }
            if ((window as any)._luminaIsPanning) {
              const weight = (link.source.val || 1) + (link.target.val || 1)
              return weight > 3
            }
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
        }}
        linkCurvature={graphData.nodes.length > 500 ? 0 : getLinkCurvature}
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
          if (!enablePulses || (window as any)._luminaIsDragging) return 0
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
          const TARGET_FPS = 60
          const FRAME_MIN_TIME = 1000 / TARGET_FPS
          const now = performance.now()

          if (!(window as any)._luminaLastVsyncFrame) (window as any)._luminaLastVsyncFrame = now
          const delta = now - (window as any)._luminaLastVsyncFrame

          ;(window as any)._luminaLastVsyncFrame = now - (delta % FRAME_MIN_TIME)
          ;(window as any)._luminaGlobalScale = globalScale
          ;(window as any)._luminaFrameStart = now
          ;(window as any)._luminaNodesRenderTime = 0

          // Snapshot settings once per frame
          frameSettingsRef.current = useSettingsStore.getState().settings

          // Reset label collision rects & compute viewport world bounds once per frame
          if (frameContextRef) {
            frameContextRef.current.placedLabels.length = 0
            const fg = (ref as React.MutableRefObject<any>)?.current
            if (fg && typeof fg.screen2GraphCoords === 'function' && dimensions.width > 0 && dimensions.height > 0) {
              try {
                const topLeft = fg.screen2GraphCoords(0, 0)
                const bottomRight = fg.screen2GraphCoords(dimensions.width, dimensions.height)
                if (
                  topLeft &&
                  bottomRight &&
                  Number.isFinite(topLeft.x) &&
                  Number.isFinite(bottomRight.x)
                ) {
                  frameContextRef.current.viewportBounds = {
                    minX: Math.min(topLeft.x, bottomRight.x),
                    maxX: Math.max(topLeft.x, bottomRight.x),
                    minY: Math.min(topLeft.y, bottomRight.y),
                    maxY: Math.max(topLeft.y, bottomRight.y)
                  }
                }
              } catch {
                frameContextRef.current.viewportBounds = null
              }
            }
          }

          const palette = getCanvasThemePalette()

          // Subtle adaptive architectural dot grid (bounded dot count, zero per-frame allocations)
          drawAdaptiveDotGrid(
            ctx,
            frameContextRef?.current?.viewportBounds ?? null,
            globalScale,
            palette.isLight
          )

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
          // Always draw cached hulls (even during pan/zoom) so backgrounds never disappear or flicker.
          if (showClusters && clusters && clusters.size > 0) {
            const hullInterval = graphData.nodes.length > 800 ? 650 : 160
            if (
              !(window as any)._luminaIsPanning &&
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
        autoPauseRedraw={!isTimelapsePlaying && !enablePulses}
        enableNodeDrag={true}
        enableZoomInteraction={true}
        enablePanInteraction={true}
        minZoom={0.05}
        maxZoom={20}
        d3AlphaDecay={0.05}
        d3VelocityDecay={0.4}
        onNodeDrag={(node: any) => {
          if (!(window as any)._luminaIsDragging) {
            ;(window as any)._luminaIsDragging = true
            usePerformanceStore.getState().setDragging(true)
            if (onWorkerDragStart) onWorkerDragStart()
          }
          if (onWorkerDrag) onWorkerDrag(node)
        }}
        onNodeDragEnd={(node: any) => {
          ;(window as any)._luminaIsDragging = false
          usePerformanceStore.getState().setDragging(false)
          if (setHoverNode) setHoverNode(null)
          const isCentral = isCentralNode ? isCentralNode(node) : false
          if (isCentral) {
            node.fx = null
            node.fy = null
          } else {
            node.fx = node.x
            node.fy = node.y
          }
          if (onWorkerDragEnd) onWorkerDragEnd(node, isCentral)
        }}
        onZoom={() => {
          ;(window as any)._luminaIsPanning = true
          if ((window as any)._luminaPanTimeout) clearTimeout((window as any)._luminaPanTimeout)
          ;(window as any)._luminaPanTimeout = setTimeout(() => {
            ;(window as any)._luminaIsPanning = false
          }, 150)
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
        for (let i = 0; i < props.graphData.nodes.length; i++) {
          const n = props.graphData.nodes[i]
          if (draggedId && n.id === draggedId) continue
          n.x = positions[i * 2]
          n.y = positions[i * 2 + 1]
        }
        // Skip heavy canvas reheat while tab is hidden, OS window is resizing, or actively panning
        const isResizing =
          typeof document !== 'undefined' &&
          document.documentElement.classList.contains('is-window-resizing')
        if (props.isOpen !== false && !isResizing && !(window as any)._luminaIsPanning) {
          fgRef.current.d3ReheatSimulation()
        }
        if (!hasFittedInitialTickRef.current && props.graphData.nodes.length > 0) {
          hasFittedInitialTickRef.current = true
          props.setIsEngineReady(true)
          requestAnimationFrame(() => {
            fgRef.current?.zoomToFit?.(300, 60)
          })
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
    if (workerRef.current && props.layoutMode) {
      workerRef.current.postMessage({
        type: 'SET_LAYOUT',
        payload: { layoutMode: props.layoutMode }
      })
      if (prevLayoutModeRef.current !== props.layoutMode) {
        prevLayoutModeRef.current = props.layoutMode
        const fitTimer = setTimeout(() => {
          fgRef.current?.zoomToFit?.(420, 72)
        }, 380)
        return () => clearTimeout(fitTimer)
      }
    }
    prevLayoutModeRef.current = props.layoutMode
    return undefined
  }, [props.layoutMode])

  useEffect(() => {
    return useSettingsStore.subscribe((state, prevState) => {
      const next = state.settings
      const prev = prevState.settings
      if (
        next.graphRepelForce === prev.graphRepelForce &&
        next.graphLinkForce === prev.graphLinkForce &&
        next.graphCenterForce === prev.graphCenterForce
      ) {
        return
      }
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
    })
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
    window.addEventListener('reset-graph-positions', handleReset)
    return () => window.removeEventListener('reset-graph-positions', handleReset)
  }, [])

  return (
    <SafeGraph2DInner
      {...props}
      ref={fgRef}
      onWorkerDragStart={() => workerRef.current?.postMessage({ type: 'DRAG_START' })}
      onWorkerDrag={(node: any) => {
        draggingNodeIdRef.current = node.id
        workerRef.current?.postMessage({
          type: 'DRAG',
          payload: { id: node.id, x: node.x, y: node.y }
        })
      }}
      onWorkerDragEnd={(node: any, isCentral?: boolean) => {
        draggingNodeIdRef.current = null
        workerRef.current?.postMessage({
          type: 'DRAG_END',
          payload: { id: node.id, x: node.x, y: node.y, isCentral }
        })
        if (!isCentral) {
          props.onNodePositionChanged?.(node)
        }
      }}
    />
  )
})

export default React.memo(Graph2D)
