/**
 * GraphCanvasView.tsx
 *
 * Renders the active 2D (`Graph2D`) or 3D (`Graph3D`) force-directed canvas,
 * sharing Three.js sphere geometry and cached materials for smooth 60fps WebGL.
 *
 * Project standard: please keep files under 700 lines (and never go beyond 800 lines).
 * Keep 2D/3D canvas props and WebGL material caching cleanly isolated here.
 */

import React, { useRef } from 'react'
import * as THREE from 'three'
import Graph3D from './3d/Graph3D'
import Graph2D, { type Graph2DFrameContext, type TimelapseRefState } from './2d/Graph2D'
import { useSettingsStore } from '../../core/store/SettingStore'
import { usePerformanceStore } from './usePerformanceStore'
import {
  getLinkEndpointId,
  makeUndirectedEdgeKey,
  type GraphLayoutMode
} from './utils/graphAnalytics'
import {
  getClusterEdgeColor,
  getLinkCurvature,
  getSharedGlowTexture
} from './utils/graphAtmosphere'

const sharedSphereGeometry = new THREE.SphereGeometry(1, 8, 8)
const materialCache: Record<string, THREE.MeshBasicMaterial> = {}
const haloMaterialCache: Record<string, THREE.SpriteMaterial> = {}

/** Returns a cached Three.js material for a node color so 3D renders avoid material churn. */
const getMaterial = (color: string) => {
  if (!materialCache[color]) {
    materialCache[color] = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.9
    })
  }
  return materialCache[color]
}

/** Returns a cached additive glow SpriteMaterial backed by one shared radial texture. */
const getHaloMaterial = (color: string): THREE.SpriteMaterial | null => {
  const tex = getSharedGlowTexture()
  if (!tex) return null
  if (!haloMaterialCache[color]) {
    haloMaterialCache[color] = new THREE.SpriteMaterial({
      map: tex,
      color,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
  }
  return haloMaterialCache[color]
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

  if (is3DMode) {
    return (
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
          const color = nodeColorFn(node)
          const mesh = new THREE.Mesh(sharedSphereGeometry, getMaterial(color))
          mesh.scale.set(r, r, r)

          // Soft zero-post-processing bloom halo on hub/important nodes only
          const isHub =
            (node.pageRank ?? 0) >= 0.45 ||
            (node.linkCount ?? 0) >= 3 ||
            (node.val ?? 0) >= 4
          if (isHub) {
            const haloMat = getHaloMaterial(color)
            if (haloMat) {
              const group = new THREE.Group()
              group.add(mesh)
              const halo = new THREE.Sprite(haloMat)
              const haloScale = r * 4.4
              halo.scale.set(haloScale, haloScale, 1)
              group.add(halo)
              return group
            }
          }
          return mesh
        }}
        linkCurvature={getLinkCurvature}
        linkVisibility={(link: any) => {
          if (!(window as any)._luminaIsDragging) return true
          return link.source === hoverNode || link.target === hoverNode
        }}
        linkColor={(link: any) => {
          const srcId = getLinkEndpointId(link.source)
          const tgtId = getLinkEndpointId(link.target)
          if (shortestPath && shortestPath.edgeKeys.has(makeUndirectedEdgeKey(srcId, tgtId))) {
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

          const { settings } = useSettingsStore.getState()
          if (isActive) {
            const highlightOpacity = settings.graphLinkHighlightOpacity ?? 0.85
            return `rgba(${themeColors.rgb}, ${highlightOpacity})`
          }
          if (hoverNode || selectedSnippet || shortestPath) {
            const dimOpacity = settings.graphLinkDimOpacity ?? 0.04
            return `rgba(${themeColors.rgb}, ${dimOpacity})`
          }
          if (showClusters) {
            return getClusterEdgeColor(link, 0.34, themeColors.rgb)
          }
          return defaultLineColor
        }}
        linkWidth={0.5}
        onNodeHover={(node: any) => setHoverNode(node)}
        onNodeClick={(node: any, event?: MouseEvent) => {
          if (!event?.altKey && !event?.shiftKey && graphRef.current?.cameraPosition && node) {
            const dist = 210
            const hypot = Math.hypot(node.x || 0, node.y || 0, node.z || 0) || 1
            const ratio = 1 + dist / hypot
            graphRef.current.cameraPosition(
              { x: (node.x || 0) * ratio, y: (node.y || 0) * ratio, z: (node.z || 0) * ratio },
              { x: node.x || 0, y: node.y || 0, z: node.z || 0 },
              500
            )
          }
          onNodeClick(node, event)
        }}
        onNodeDrag={() => {
          if (!(window as any)._luminaIsDragging) {
            ;(window as any)._luminaIsDragging = true
            usePerformanceStore.getState().setDragging(true)
          }
        }}
        onNodeDragEnd={(node: any) => {
          ;(window as any)._luminaIsDragging = false
          usePerformanceStore.getState().setDragging(false)
          setHoverNode(null)
          if (isCentralNode(node)) {
            node.fx = null
            node.fy = null
            node.fz = null
          } else {
            node.fx = node.x
            node.fy = node.y
            node.fz = node.z
            onNodePositionChanged(node)
          }
          if (graphRef.current) graphRef.current.d3ReheatSimulation()
        }}
        onRenderFramePre={() => {
          ;(window as any)._luminaFrameStart = performance.now()
        }}
        onRenderFramePost={() => {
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
        d3AlphaDecay={0.05}
        d3VelocityDecay={0.4}
        showNavInfo={false}
        linkDirectionalParticles={(link: any) => {
          if (!enablePulses) return 0
          const srcId = getLinkEndpointId(link.source)
          const tgtId = getLinkEndpointId(link.target)
          if (shortestPath && shortestPath.edgeKeys.has(makeUndirectedEdgeKey(srcId, tgtId))) {
            return 3
          }
          return 0
        }}
        onEngineStop={() => setIsEngineReady(true)}
      />
    )
  }

  return (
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
      setIsEngineReady={setIsEngineReady}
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
  )
}
