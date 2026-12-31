/**
 * GraphCanvasView.tsx
 *
 * Renders the active 2D (`Graph2D`) or 3D (`Graph3D`) force-directed canvas,
 * sharing Three.js sphere geometry and cached materials for smooth 60fps WebGL.
 *
 * Project standard: please keep files under 700 lines (and never go beyond 800 lines).
 * Keep 2D/3D canvas props and WebGL material caching cleanly isolated here.
 */

import React, { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import Graph3D from './3d/Graph3D'
import Graph2D, { type Graph2DFrameContext, type TimelapseRefState } from './2d/Graph2D'
import PulseLoader from '../../components/PulseLoader'
import { useSettingsStore } from '../../core/store/SettingStore'
import { usePerformanceStore } from './usePerformanceStore'
import {
  getLinkEndpointId,
  makeUndirectedEdgeKey,
  type GraphLayoutMode
} from './utils/graphAnalytics'
import { getClusterEdgeColor } from './utils/graphAtmosphere'
import { GRAPH_NODE_COLORS } from './graphs'

const sharedSphereGeometry = new THREE.SphereGeometry(1, 12, 12)
const sharedTagGeometry = new THREE.OctahedronGeometry(1.12, 0)
const sharedMentionGeometry = new THREE.IcosahedronGeometry(1.06, 0)
const materialCache: Record<string, THREE.MeshLambertMaterial> = {}

/** Returns a cached matte Three.js material with subtle emissive fill so spheres stay rich on all sides. */
const getMaterial = (color: string, opacity = 0.96) => {
  const key = `${color}|${opacity}`
  if (!materialCache[key]) {
    const baseColor = new THREE.Color(color)
    const emissive = baseColor.clone().multiplyScalar(0.18)
    materialCache[key] = new THREE.MeshLambertMaterial({
      color: baseColor,
      emissive,
      transparent: opacity < 1,
      opacity
    })
  }
  return materialCache[key]
}

export interface GraphCanvasViewProps {
  is3DMode: boolean
  isOpen: boolean
  graphRef: React.MutableRefObject<any>
  dimensions: { width: number; height: number }
  graphData: { nodes: any[]; links: any[] }
  layoutMode: GraphLayoutMode
  nodeColorFn: (node: any) => string
  paintNode: (node: any, ctx: CanvasRenderingContext2D, globalScale: number) => void
  graphNodeSize: number
  hoverNode: any
  setHoverNode: (node: any) => void
  selectedSnippet: any
  themeColors: { rgb: string; hex: string }
  defaultLineColor: string
  shortestPath: { nodeIds: Set<string>; edgeKeys: Set<string> } | null
  focusNodeSet: Map<string, number> | Set<string> | null
  showClusters: boolean
  clusters: Map<number, any>
  enablePulses: boolean
  frameContextRef: React.MutableRefObject<Graph2DFrameContext>
  timelapseRef: React.MutableRefObject<TimelapseRefState>
  isTimelapsePlaying: boolean
  timelineBounds: { minTime: number; maxTime: number }
  isCentralNode: (node: any) => boolean
  onNavigate?: (snippet: any) => void
  onNodeClick: (node: any, event?: MouseEvent) => void
  onNodePositionChanged: (node: any) => void
  setIsEngineReady: (ready: boolean) => void
}

/** Switches cleanly between the Three.js 3D graph and the HTML5 Canvas 2D graph. */
export const GraphCanvasView: React.FC<GraphCanvasViewProps> = ({
  is3DMode,
  isOpen,
  graphRef,
  dimensions,
  graphData,
  layoutMode,
  nodeColorFn,
  paintNode,
  graphNodeSize,
  hoverNode,
  setHoverNode,
  selectedSnippet,
  themeColors,
  defaultLineColor,
  shortestPath,
  focusNodeSet,
  showClusters,
  clusters,
  enablePulses,
  frameContextRef,
  timelapseRef,
  isTimelapsePlaying,
  timelineBounds,
  isCentralNode,
  onNavigate,
  onNodeClick,
  onNodePositionChanged,
  setIsEngineReady
}) => {
  const last3dHudUpdateRef = useRef<number>(0)
  const [isSwitchingMode, setIsSwitchingMode] = useState(false)
  const prev3DModeRef = useRef(is3DMode)

  useEffect(() => {
    if (prev3DModeRef.current === is3DMode) return
    prev3DModeRef.current = is3DMode
    setIsSwitchingMode(true)
    const fallback = window.setTimeout(() => setIsSwitchingMode(false), 650)
    return () => window.clearTimeout(fallback)
  }, [is3DMode])

  const clearSwitching = () => {
    if (isSwitchingMode) setIsSwitchingMode(false)
  }

  const switchOverlay = isSwitchingMode ? (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: 25,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        pointerEvents: 'none'
      }}
    >
      <PulseLoader size="md" delayMs={0} message="" />
    </div>
  ) : null

  if (is3DMode) {
    const hasShortestPath = Boolean(shortestPath && shortestPath.edgeKeys.size > 0)
    const liveSettings = useSettingsStore.getState().settings
    const highlightOpacity = liveSettings.graphLinkHighlightOpacity ?? 0.85
    const dimOpacity = liveSettings.graphLinkDimOpacity ?? 0.04
    const isLarge3DGraph = graphData.nodes.length > 1000

    return (
      <div style={{ position: 'relative', width: '100%', height: '100%' }}>
        {switchOverlay}
        <Graph3D
        key={`3d-graph-${graphData.nodes.length > 0 ? 'ready' : 'empty'}`}
        ref={graphRef}
        width={dimensions.width}
        height={dimensions.height}
        graphData={graphData}
        layoutMode={layoutMode}
        nodeColor={nodeColorFn}
        nodeRelSize={4}
        nodeThreeObject={(node: any) => {
          const base = node.val ? Math.min(10, Math.max(3, Math.sqrt(node.val) * 2.8)) : 3
          const r = base * graphNodeSize + 3
          const isGhost = node.group === 'ghost'
          const geometry =
            node.group === 'tag'
              ? sharedTagGeometry
              : node.group === 'mention'
                ? sharedMentionGeometry
                : sharedSphereGeometry
          const color = isGhost ? GRAPH_NODE_COLORS.ghost3D : nodeColorFn(node)
          const opacity = isGhost ? 0.78 : 0.96
          const mesh = new THREE.Mesh(geometry, getMaterial(color, opacity))
          mesh.scale.set(r, r, r)
          return mesh
        }}
        linkVisibility={() => true}
        linkColor={(link: any) => {
          const srcId = getLinkEndpointId(link.source)
          const tgtId = getLinkEndpointId(link.target)
          if (hasShortestPath && shortestPath!.edgeKeys.has(makeUndirectedEdgeKey(srcId, tgtId))) {
            return 'rgba(251, 191, 36, 0.95)'
          }
          if (focusNodeSet && (!focusNodeSet.has(srcId) || !focusNodeSet.has(tgtId))) {
            return `rgba(${themeColors.rgb}, 0.025)`
          }
          const isHoverConnected =
            hoverNode && (link.source === hoverNode || link.target === hoverNode)
          const isSelectedConnected =
            selectedSnippet &&
            (link.source?.snippetId === selectedSnippet.id ||
              link.target?.snippetId === selectedSnippet.id)
          const isActive = hoverNode ? isHoverConnected : isSelectedConnected

          if (isActive) {
            return getClusterEdgeColor(link, highlightOpacity, themeColors.rgb)
          }
          if (hoverNode || selectedSnippet || hasShortestPath) {
            return `rgba(${themeColors.rgb}, ${dimOpacity})`
          }
          return getClusterEdgeColor(link, 0.24, themeColors.rgb)
        }}
        linkWidth={0.5}
        onNodeHover={(node: any) => {
          if ((window as any)._luminaIsDragging) return
          setHoverNode(node)
        }}
        onNodeClick={(node: any, event?: MouseEvent) => {
          onNodeClick(node, event)
        }}
        onNodeDrag={() => {
          if (!(window as any)._luminaIsDragging) {
            ;(window as any)._luminaIsDragging = true
            document.body.style.cursor = 'grabbing'
          }
        }}
        onNodeDragEnd={(node: any) => {
          ;(window as any)._luminaIsDragging = false
          document.body.style.cursor = ''
          setHoverNode(null)
          node.fx = null
          node.fy = null
          node.fz = null
          if (graphRef.current) graphRef.current.d3ReheatSimulation()
        }}
        onRenderFramePre={() => {
          ;(window as any)._luminaFrameStart = performance.now()
        }}
        onRenderFramePost={() => {
          clearSwitching()
          const now = performance.now()
          const frameTime = now - ((window as any)._luminaFrameStart || now)
          const fps = (window as any)._luminaLastFrame
            ? 1000 / (now - (window as any)._luminaLastFrame)
            : 60
          ;(window as any)._luminaLastFrame = now
          if (now - last3dHudUpdateRef.current > 500) {
            last3dHudUpdateRef.current = now
            usePerformanceStore.getState().updateMetrics({
              frameTime,
              fps,
              nodeCount: graphData?.nodes?.length || 0,
              linkCount: graphData?.links?.length || 0
            })
          }
        }}
        backgroundColor="rgba(0,0,0,0)"
        d3AlphaDecay={isLarge3DGraph ? 0.085 : 0.05}
        d3VelocityDecay={0.4}
        showNavInfo={false}
        linkDirectionalParticles={(link: any) => {
          if (graphData.nodes.length > 500 || !enablePulses || (window as any)._luminaIsDragging) return 0
          const srcId = getLinkEndpointId(link.source)
          const tgtId = getLinkEndpointId(link.target)
          if (hasShortestPath && shortestPath!.edgeKeys.has(makeUndirectedEdgeKey(srcId, tgtId))) {
            return 3
          }
          const isHover = hoverNode && (srcId === hoverNode.id || tgtId === hoverNode.id)
          const isSelected =
            selectedSnippet &&
            (link.source?.snippetId === selectedSnippet.id ||
              link.target?.snippetId === selectedSnippet.id)
          if (isHover || isSelected) return 2

          // Ambient pulses along hub highways (and small vaults) so toggling Pulses ON is immediately alive without lagging huge graphs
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
          if (hasShortestPath && shortestPath!.edgeKeys.has(makeUndirectedEdgeKey(srcId, tgtId))) {
            return 2.4
          }
          if (hoverNode && (srcId === hoverNode.id || tgtId === hoverNode.id)) {
            return 1.8
          }
          return 1.35
        }}
        linkDirectionalParticleSpeed={0.006}
        linkDirectionalParticleResolution={isLarge3DGraph ? 6 : 8}
        linkDirectionalParticleColor={(link: any) => {
          const srcId = getLinkEndpointId(link.source)
          const tgtId = getLinkEndpointId(link.target)
          if (hasShortestPath && shortestPath!.edgeKeys.has(makeUndirectedEdgeKey(srcId, tgtId))) {
            return '#fbbf24'
          }
          return getClusterEdgeColor(link, 0.95, themeColors.rgb)
        }}
        onEngineStop={() => {
          clearSwitching()
          setIsEngineReady(true)
        }}
      />
      </div>
    )
  }

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      {switchOverlay}
      <Graph2D
        key={`2d-graph-${graphData.nodes.length > 0 ? 'ready' : 'empty'}`}
        ref={graphRef}
        isOpen={isOpen}
        dimensions={dimensions}
        graphData={graphData}
        paintNode={paintNode}
        hoverNode={hoverNode}
        setHoverNode={setHoverNode}
        defaultLineColor={defaultLineColor}
        accentRgb={themeColors.rgb}
        onNavigate={onNavigate}
        onNodeClick={onNodeClick}
        setIsEngineReady={(ready: boolean) => {
          if (ready) clearSwitching()
          setIsEngineReady(ready)
        }}
        onNodePositionChanged={onNodePositionChanged}
        isCentralNode={isCentralNode}
        layoutMode={layoutMode}
        showClusters={showClusters}
        clusters={clusters}
        enablePulses={enablePulses}
        shortestPathEdgeKeys={shortestPath?.edgeKeys ?? null}
        focusNodeSet={focusNodeSet}
        frameContextRef={frameContextRef}
        timelapseRef={timelapseRef}
        isTimelapsePlaying={isTimelapsePlaying}
        timelineBounds={timelineBounds}
      />
    </div>
  )
}
