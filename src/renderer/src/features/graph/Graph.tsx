/**
 * Graph.tsx
 *
 * Main entry point for the Lumina Knowledge Graph (2D & 3D).
 * Composes 3 focused sibling modules while preserving 100% of public exports:
 *
 * - `GraphDataHook.ts`     — Theme observer, coalesced graph builder, filters, and graph analytics
 * - `GraphViewportHook.ts` — ResizeObserver, camera focus/compensation, timelapse RAF, and shortcuts
 * - `GraphCanvasView.tsx`  — 2D Canvas and 3D Three.js graph renderer with material caching
 *
 * Project standard: please keep files under 700 lines (and never go beyond 800 lines).
 * If new overlays or analytics are added, place them in a dedicated sibling module.
 */

import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react'
import type { Graph2DFrameContext, TimelapseRefState } from './2d/Graph2D'
import { useWorkspaceStore } from '../../core/store/workspaceStore'
import { useAIStore } from '../AI/tools/lumina'
import { useSettingsStore } from '../../core/store/SettingStore'
import GraphSidebar from './GraphSidebar'
import GraphHoverCard from './GraphHoverCard'
import GraphCanvasErrorBoundary from './GraphCanvasErrorBoundary'
import GraphBottomHud, { TIMELAPSE_SPEEDS, type TimelapseSpeed } from './GraphBottomHud'
import PulseLoader from '../../components/PulseLoader'
import '../canvas/css/canvas-toolbar.css'
import '../canvas/css/canvas-studio.css'
import './css/Graph.css'
import { getNodeColor, drawNode } from './graphs'
import type { GraphColorMode, GraphLayoutMode } from './utils/graphAnalytics'
import {
  exportGraphAsPNG,
  exportGraphAsSVG,
  saveNodePosition,
  clearNodePositions
} from './utils/graphExport'
import {
  captureCurrentLandmark,
  loadGraphLandmarks,
  saveGraphLandmarks,
  type GraphLandmark
} from './utils/graphLandmarks'
import { findSuggestedBridges, type SuggestedBridge } from './utils/graphBuilder'
import {
  getActiveThemeColors,
  useGraphThemeColors,
  useGraphDataPipeline
} from './GraphDataHook'
import { useGraphViewportAndTimelapse } from './GraphViewportHook'
import { GraphCanvasView } from './GraphCanvasView'

export { getActiveThemeColors }

export interface GraphProps {
  isOpen?: boolean
  onClose?: () => void
  onNavigate?: (snippet: any) => void
  embedded?: boolean
}

/** Interactive 2D/3D Knowledge Graph with semantic clusters, pathfinding, and Timelapse playback. */
const Graph: React.FC<GraphProps> = React.memo(({ isOpen = true, onNavigate, embedded = false }) => {
  const themeColors = useGraphThemeColors()

  const snippets = useWorkspaceStore((s) => s.notes) || []
  const graphSnippets = useMemo(
    () => (snippets || []).filter((s) => s.type !== 'image' && s.language !== 'image'),
    [snippets]
  )
  const selectedSnippet = useWorkspaceStore((s) => s.selectedNote)
  const embeddingsCache = useAIStore((s) => s.embeddingsCache)
  const isAIWriting = useAIStore((s) => s.isChatLoading)

  const graphHideTags = useSettingsStore((s) => s.settings.graphHideTags)
  const graphHideGhosts = useSettingsStore((s) => s.settings.graphHideGhosts)
  const graphHideOrphans = useSettingsStore((s) => s.settings.graphHideOrphans)
  const updateSetting = useSettingsStore((s) => s.updateSetting)

  const isSidebarOpen = useSettingsStore((s) => s.settings.graphSidebarOpen ?? true)
  const is3DMode = useSettingsStore((s) => s.settings.graph3DMode ?? false)
  const layoutMode = useSettingsStore(
    (s) => (s.settings.graphLayoutMode as GraphLayoutMode) || 'force'
  )
  const colorMode = useSettingsStore(
    (s) => (s.settings.graphColorMode as GraphColorMode) || 'default'
  )
  const showClusters = useSettingsStore((s) => s.settings.graphShowClusters ?? false)
  const enablePulses = useSettingsStore((s) => s.settings.graphEnablePulses ?? true)
  const graphNodeSize = useSettingsStore((s) => s.settings.graphNodeSize || 1.5)

  const setLayoutMode = useCallback(
    (mode: GraphLayoutMode) => updateSetting('graphLayoutMode', mode),
    [updateSetting]
  )
  const setColorMode = useCallback(
    (mode: GraphColorMode) => updateSetting('graphColorMode', mode),
    [updateSetting]
  )
  const setShowClusters = useCallback(
    (show: boolean) => updateSetting('graphShowClusters', show),
    [updateSetting]
  )
  const setEnablePulses = useCallback(
    (enable: boolean) => updateSetting('graphEnablePulses', enable),
    [updateSetting]
  )

  const [hoverNode, setHoverNode] = useState<any>(null)
  const [settledHoverNode, setSettledHoverNode] = useState<any>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [, setIsEngineReady] = useState(false)

  // Ephemeral session-only exploration states
  const [focusRootId, setFocusRootId] = useState<string | null>(null)
  const [focusHistory, setFocusHistory] = useState<string[]>([])
  const [focusHops, setFocusHops] = useState<1 | 2>(1)
  const [landmarks, setLandmarks] = useState<GraphLandmark[]>([])
  const [spotlightFilter, setSpotlightFilter] = useState<'all' | 'hubs' | 'orphans'>('all')
  const [pathStartId, setPathStartId] = useState<string | null>(null)
  const [pathEndId, setPathEndId] = useState<string | null>(null)
  const [isTimeTravelOpen, setIsTimeTravelOpen] = useState<boolean>(false)
  const [isTimePlaying, setIsTimePlaying] = useState<boolean>(false)
  const [timelineProgress, setTimelineProgress] = useState<number>(1)
  const [timelapseSpeed, setTimelapseSpeed] = useState<TimelapseSpeed>(0.5)
  const [timelapseAutoFollow, setTimelapseAutoFollow] = useState<boolean>(false)

  const graphRef = useRef<any>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const frameContextRef = useRef<Graph2DFrameContext>({ viewportBounds: null, placedLabels: [] })
  const timelapseRef = useRef<TimelapseRefState>({ active: false, progress: 1 })
  const creatingGhostsRef = useRef<Set<string>>(new Set())
  const landmarkTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  timelapseRef.current.active = isTimeTravelOpen
  if (!isTimePlaying) {
    timelapseRef.current.progress = timelineProgress
  }

  useEffect(() => {
    let cancelled = false
    void loadGraphLandmarks().then((loaded) => {
      if (!cancelled) setLandmarks(loaded)
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    return () => {
      if (landmarkTimerRef.current) {
        clearTimeout(landmarkTimerRef.current)
        landmarkTimerRef.current = null
      }
    }
  }, [])

  // Debounce hover card slightly so fast mouse sweeps never flicker
  useEffect(() => {
    if (!hoverNode) {
      setSettledHoverNode(null)
      return
    }
    const timer = setTimeout(() => setSettledHoverNode(hoverNode), 140)
    return () => clearTimeout(timer)
  }, [hoverNode])

  const {
    rawGraphData,
    graphData,
    isBuildingGraph,
    timelineBounds,
    graphAnalytics,
    focusNodeSet,
    shortestPath,
    centralNodeId
  } = useGraphDataPipeline({
    graphSnippets,
    embeddingsCache,
    selectedSnippet,
    isOpen,
    embedded,
    isAIWriting,
    graphHideTags,
    graphHideGhosts,
    graphHideOrphans,
    focusRootId,
    focusHops,
    spotlightFilter,
    pathStartId,
    pathEndId
  })

  /** Smoothly zooms the camera to fit all visible nodes. */
  const handleRecenter = useCallback((e?: React.MouseEvent) => {
    if (e) e.stopPropagation()
    if (graphRef.current?.zoomToFit) {
      graphRef.current.zoomToFit(800, 100)
    }
  }, [])

  const handleClearExploration = useCallback(() => {
    setFocusRootId(null)
    setSpotlightFilter('all')
    setPathStartId(null)
    setPathEndId(null)
  }, [])

  const { dimensions, latestBornNode, lastFollowedNodeIdRef, handleStepTimelapse } =
    useGraphViewportAndTimelapse({
      isOpen,
      embedded,
      is3DMode,
      isBuildingGraph,
      graphRef,
      containerRef,
      bodyRef,
      rawNodeCount: rawGraphData.nodes.length,
      graphNodes: graphData.nodes,
      chronoNodes: graphAnalytics.chronoNodes,
      selectedSnippet,
      focusRootId,
      pathStartId,
      spotlightFilter,
      onClearExploration: handleClearExploration,
      onRecenter: handleRecenter,
      isTimeTravelOpen,
      isTimePlaying,
      setIsTimePlaying,
      timelineProgress,
      setTimelineProgress,
      timelapseSpeed,
      timelapseAutoFollow,
      timelapseRef
    })

  useEffect(() => {
    if (!isBuildingGraph && graphData.nodes.length > 0) {
      setIsEngineReady(true)
    }
  }, [isBuildingGraph, graphData.nodes.length])

  const handleToggleSidebar = useCallback(() => {
    const next = !(useSettingsStore.getState().settings.graphSidebarOpen ?? true)
    updateSetting('graphSidebarOpen', next)
  }, [updateSetting])

  const handleToggle3D = useCallback(() => {
    const next = !(useSettingsStore.getState().settings.graph3DMode ?? false)
    updateSetting('graph3DMode', next)
  }, [updateSetting])

  const defaultLineColor = useMemo(
    () => `rgba(${themeColors.rgb}, ${is3DMode ? 0.35 : 0.25})`,
    [themeColors.rgb, is3DMode]
  )

  const hoverNeighbors = useMemo(() => {
    if (!hoverNode) return new Set<string>()
    return graphAnalytics.adjacency.get(hoverNode.id) || new Set<string>()
  }, [hoverNode, graphAnalytics.adjacency])

  const nodeColorFn = useCallback(
    (node: any) => getNodeColor(node, selectedSnippet?.id, themeColors.hex, colorMode),
    [selectedSnippet, themeColors.hex, colorMode]
  )

  const handleFocusBack = useCallback(() => {
    if (focusHistory.length <= 1) {
      setFocusRootId(null)
      setFocusHistory([])
      return
    }
    const next = focusHistory.slice(0, -1)
    setFocusHistory(next)
    setFocusRootId(next[next.length - 1] ?? null)
  }, [focusHistory])

  const handleSaveLandmark = useCallback(
    (name: string) => {
      const lm = captureCurrentLandmark(graphRef.current, is3DMode, name)
      if (!lm) return
      setLandmarks((prev) => {
        const next = [lm, ...prev].slice(0, 12)
        saveGraphLandmarks(next)
        return next
      })
    },
    [is3DMode]
  )

  const handleJumpLandmark = useCallback(
    (lm: GraphLandmark) => {
      if (!lm) return
      const targetIs3D = lm.mode === '3d'
      const applyView = () => {
        const fg = graphRef.current
        if (!fg) return
        if (targetIs3D && lm.view3d && fg.cameraPosition) {
          fg.cameraPosition(
            { x: lm.view3d.x, y: lm.view3d.y, z: lm.view3d.z },
            { x: lm.view3d.targetX, y: lm.view3d.targetY, z: lm.view3d.targetZ },
            600
          )
        } else if (!targetIs3D && lm.view2d) {
          fg.centerAt?.(lm.view2d.x, lm.view2d.y, 500)
          fg.zoom?.(lm.view2d.zoom, 500)
        }
      }

      if (targetIs3D !== is3DMode) {
        updateSetting('graph3DMode', targetIs3D)
        setTimeout(applyView, 450)
      } else {
        applyView()
      }
    },
    [is3DMode, updateSetting]
  )

  const handleDeleteLandmark = useCallback((id: string) => {
    setLandmarks((prev) => {
      const next = prev.filter((lm) => lm.id !== id)
      saveGraphLandmarks(next)
      return next
    })
  }, [])

  const handleCreateNoteFromGhost = useCallback(
    async (ghostTitle: string) => {
      const cleanTitle = String(ghostTitle || '').trim()
      if (!cleanTitle) return
      const existing = snippets.find(
        (sn) => String(sn.title || '').trim().toLowerCase() === cleanTitle.toLowerCase()
      )
      if (existing) {
        onNavigate?.(existing)
        return
      }

      // Collect every real note that references this ghost note so the new note starts connected
      const backlinks = new Set<string>()
      for (const l of rawGraphData.links) {
        const s = typeof l.source === 'object' ? l.source.id : l.source
        const t = typeof l.target === 'object' ? l.target.id : l.target
        if (t === cleanTitle && s && s !== cleanTitle) backlinks.add(String(s))
        else if (s === cleanTitle && t && t !== cleanTitle) backlinks.add(String(t))
      }

      const backlinkBlock =
        backlinks.size > 0
          ? `\n## Referenced by\n${Array.from(backlinks)
              .sort((a, b) => a.localeCompare(b))
              .map((title) => `- [[${title}]]`)
              .join('\n')}\n`
          : ''

      const newId =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? `note-${crypto.randomUUID()}`
          : `note-${Date.now().toString(36)}`
      const nowIso = new Date().toISOString()

      try {
        const saved = await useWorkspaceStore.getState().saveNote({
          id: newId,
          title: cleanTitle,
          code: `# ${cleanTitle}\n${backlinkBlock}`,
          tags: [],
          timestamp: Date.now(),
          createdAt: nowIso
        })
        if (saved && onNavigate) onNavigate(saved)
      } catch (err) {
        console.error('[Graph] Failed to create note from ghost node:', err)
      }
    },
    [onNavigate, rawGraphData.links, snippets]
  )

  const suggestedBridges = useMemo(() => {
    if (isOpen === false) return []
    return findSuggestedBridges(rawGraphData.nodes, rawGraphData.links, embeddingsCache, 5, 0.72)
  }, [embeddingsCache, isOpen, rawGraphData.links, rawGraphData.nodes])

  const handleConnectBridge = useCallback(
    async (bridge: SuggestedBridge) => {
      const sourceNote = snippets.find((sn) => sn.id === bridge.sourceSnippetId)
      if (!sourceNote) return
      const existingCode = String(sourceNote.code || '')
      const targetWiki = `[[${bridge.targetTitle}]]`
      if (existingCode.includes(targetWiki)) return
      const suffix = existingCode.endsWith('\n') ? '' : '\n'
      try {
        await useWorkspaceStore.getState().saveNote({
          ...sourceNote,
          code: `${existingCode}${suffix}\nSee also: ${targetWiki}\n`,
          timestamp: Date.now()
        })
      } catch (err) {
        console.error('[Graph] Failed to insert suggested bridge link:', err)
      }
    },
    [snippets]
  )

  /** Handles node click: Alt+Click focuses neighborhood, Shift+Click traces shortest path, Click navigates or creates from ghost. */
  const handleGraphNodeClick = useCallback(
    (node: any, event?: MouseEvent) => {
      if (!node) return
      if (event?.altKey) {
        if (focusRootId === node.id) {
          setFocusRootId(null)
          setFocusHistory([])
        } else {
          setFocusRootId(node.id)
          setFocusHistory((hist) =>
            hist[hist.length - 1] === node.id ? hist : [...hist.slice(-9), node.id]
          )
        }
        return
      }
      if (event?.shiftKey) {
        if (!pathStartId || (pathStartId && pathEndId)) {
          setPathStartId(node.id)
          setPathEndId(null)
        } else if (pathStartId === node.id) {
          setPathStartId(null)
          setPathEndId(null)
        } else {
          setPathEndId(node.id)
        }
        return
      }

      // Clicking an unresolved ghost node creates it as a real Markdown note with backlinks
      if (node.group === 'ghost' && !node.snippetId) {
        void handleCreateNoteFromGhost(node.id)
        return
      }

      if (is3DMode && graphRef.current?.cameraPosition) {
        const distance = 400
        const distRatio =
          1 + distance / Math.max(1, Math.hypot(node.x || 0, node.y || 0, node.z || 0))
        graphRef.current.cameraPosition(
          { x: (node.x || 0) * distRatio, y: (node.y || 0) * distRatio, z: (node.z || 0) * distRatio },
          node,
          1000
        )
        setTimeout(() => {
          if (node.snippetId) {
            const s = snippets.find((sn) => sn.id === node.snippetId)
            if (s) onNavigate?.(s)
          }
        }, 150)
        return
      }

      if (node.snippetId) {
        const s = snippets.find((sn) => sn.id === node.snippetId)
        if (s && onNavigate) onNavigate(s)
      }
    },
    [focusRootId, handleCreateNoteFromGhost, is3DMode, onNavigate, pathEndId, pathStartId, snippets]
  )

  const normalizedSearchQuery = useMemo(() => searchQuery.trim().toLowerCase(), [searchQuery])

  /** Custom 2D canvas painter for nodes, labels, search highlights, paths, and timelapse reveals. */
  const paintNode = useCallback(
    (node: any, ctx: CanvasRenderingContext2D, globalScale: number) => {
      const isActive = Boolean(selectedSnippet && node.snippetId === selectedSnippet.id)
      const isHovered = hoverNode === node
      const rankBoost = 1 + (node.pageRank ?? 0) * 0.35
      const baseR =
        (node.val ? Math.min(10, Math.max(3, Math.sqrt(node.val) * 2.6)) : 3) * rankBoost
      const r = baseR * graphNodeSize + 2.5

      const label = (node.id || '').replace(/[*"']/g, '')
      const isSearchMatch =
        normalizedSearchQuery !== '' && label.toLowerCase().includes(normalizedSearchQuery)
      const isSearchDimmed = normalizedSearchQuery !== '' && !isSearchMatch
      const isPathNode = Boolean(
        (shortestPath && shortestPath.nodeIds.has(node.id)) ||
          (pathStartId && !pathEndId && node.id === pathStartId)
      )
      const isFocusRoot = Boolean(focusRootId && node.id === focusRootId)
      const isFocusDimmed = Boolean(focusNodeSet && !focusNodeSet.has(node.id))
      const isNeighborDimmed = Boolean(
        hoverNode && hoverNode !== node && !hoverNeighbors.has(node.id)
      )

      const showText =
        useSettingsStore.getState().settings.graphShowTexts !== false &&
        (isActive ||
          isHovered ||
          isSearchMatch ||
          isPathNode ||
          isFocusRoot ||
          (node.pageRank ?? 0) >= 0.72 ||
          globalScale >= 1.2)

      let timelapseReveal: number | undefined
      if (timelapseRef.current.active) {
        const order = typeof node.timelapseOrder === 'number' ? node.timelapseOrder : 0
        const prog = timelapseRef.current.progress
        timelapseReveal = prog < order ? 0 : Math.min(1, (prog - order) / 0.08)
      }

      drawNode(
        ctx,
        node,
        r,
        nodeColorFn(node),
        isActive,
        isHovered,
        isSearchMatch,
        isSearchDimmed,
        isNeighborDimmed,
        showText,
        globalScale,
        {
          isPathNode,
          isFocusRoot,
          isFocusDimmed,
          viewportBounds: frameContextRef.current.viewportBounds,
          placedLabels: frameContextRef.current.placedLabels,
          accentRgb: themeColors.rgb,
          timelapseReveal
        }
      )
    },
    [
      selectedSnippet,
      hoverNode,
      hoverNeighbors,
      normalizedSearchQuery,
      graphNodeSize,
      nodeColorFn,
      shortestPath,
      pathStartId,
      pathEndId,
      focusRootId,
      focusNodeSet,
      themeColors.rgb
    ]
  )

  const handleExportPNG = useCallback(() => {
    exportGraphAsPNG(containerRef.current, 'lumina-knowledge-graph.png')
  }, [])

  const handleExportSVG = useCallback(() => {
    exportGraphAsSVG(
      graphData,
      dimensions.width,
      dimensions.height,
      themeColors,
      'lumina-knowledge-graph.svg'
    )
  }, [graphData, dimensions, themeColors])

  const handleResetLayout = useCallback(() => {
    clearNodePositions()
    window.dispatchEvent(new CustomEvent('reset-graph-positions'))
    if (graphRef.current?.zoomToFit) {
      graphRef.current.zoomToFit(600, 50)
    }
  }, [])

  const isCentralNode = useCallback(
    (node: any) => {
      if (!node) return false
      if (centralNodeId && node.id === centralNodeId) return true
      if (selectedSnippet && node.snippetId === selectedSnippet.id) return true
      return Boolean(node.isCenter)
    },
    [centralNodeId, selectedSnippet]
  )

  const handleNodePositionChanged = useCallback(
    (node: any) => {
      if (node?.id && !isCentralNode(node) && node.x !== undefined && node.y !== undefined) {
        saveNodePosition(node.id, node.x, node.y)
      }
    },
    [isCentralNode]
  )

  if (isOpen === false) return null

  return (
    <div
      ref={containerRef}
      className="nexus-embedded-graph"
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'row',
        position: 'relative',
        overflow: 'hidden'
      }}
    >
      <div
        ref={bodyRef}
        className="nexus-body"
        style={{ position: 'relative', flex: 1, minWidth: 0, height: '100%', overflow: 'hidden' }}
      >
        {isBuildingGraph && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              pointerEvents: 'none',
              zIndex: 20
            }}
          >
            <PulseLoader size="md" delayMs={0} />
          </div>
        )}

        <div
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            overflow: 'hidden'
          }}
        >
          <GraphCanvasErrorBoundary
            resetKey={`${is3DMode ? '3d' : '2d'}-${layoutMode}`}
            is3DMode={is3DMode}
            onSwitchMode={handleToggle3D}
          >
            <GraphCanvasView
              is3DMode={is3DMode}
              isOpen={isOpen}
              graphRef={graphRef}
              dimensions={dimensions}
              graphData={graphData}
              layoutMode={layoutMode}
              nodeColorFn={nodeColorFn}
              paintNode={paintNode}
              graphNodeSize={graphNodeSize}
              hoverNode={hoverNode}
              setHoverNode={setHoverNode}
              selectedSnippet={selectedSnippet}
              themeColors={themeColors}
              defaultLineColor={defaultLineColor}
              shortestPath={shortestPath}
              focusNodeSet={focusNodeSet}
              showClusters={showClusters}
              clusters={graphAnalytics.clusters}
              enablePulses={enablePulses}
              frameContextRef={frameContextRef}
              timelapseRef={timelapseRef}
              isTimelapsePlaying={isTimeTravelOpen && isTimePlaying}
              timelineBounds={timelineBounds}
              isCentralNode={isCentralNode}
              onNavigate={onNavigate}
              onNodeClick={handleGraphNodeClick}
              onNodePositionChanged={handleNodePositionChanged}
              setIsEngineReady={setIsEngineReady}
            />
          </GraphCanvasErrorBoundary>
        </div>

        <GraphHoverCard
          node={settledHoverNode}
          snippet={
            settledHoverNode?.snippetId
              ? snippets.find((sn) => sn.id === settledHoverNode.snippetId) || null
              : null
          }
        />

        <GraphBottomHud
          focusRootId={focusRootId}
          focusHistory={focusHistory}
          onFocusBack={handleFocusBack}
          focusHops={focusHops}
          onChangeFocusHops={setFocusHops}
          onClearFocus={() => {
            setFocusRootId(null)
            setFocusHistory([])
          }}
          pathStartId={pathStartId}
          pathEndId={pathEndId}
          shortestPath={shortestPath}
          onClearPath={() => {
            setPathStartId(null)
            setPathEndId(null)
          }}
          isTimeTravelOpen={isTimeTravelOpen}
          isTimePlaying={isTimePlaying}
          onToggleTimePlay={() => {
            if (timelineProgress >= 0.999) {
              timelapseRef.current.progress = 0
              setTimelineProgress(0)
            }
            setIsTimePlaying((p) => !p)
          }}
          timelineProgress={timelineProgress}
          onChangeTimelineProgress={(val) => {
            setIsTimePlaying(false)
            timelapseRef.current.progress = val
            setTimelineProgress(val)
            graphRef.current?.refreshCanvas?.()
          }}
          timelineBounds={timelineBounds}
          visibleNodeCount={
            isTimeTravelOpen
              ? graphData.nodes.reduce(
                  (acc, n) =>
                    acc +
                    ((typeof n.timelapseOrder === 'number' ? n.timelapseOrder : 0) <=
                    timelineProgress
                      ? 1
                      : 0),
                  0
                )
              : graphData.nodes.length
          }
          totalNodeCount={graphData.nodes.length}
          timelapseSpeed={timelapseSpeed}
          onCycleTimelapseSpeed={() => {
            const idx = TIMELAPSE_SPEEDS.indexOf(timelapseSpeed)
            setTimelapseSpeed(TIMELAPSE_SPEEDS[(idx + 1) % TIMELAPSE_SPEEDS.length])
          }}
          timelapseAutoFollow={timelapseAutoFollow}
          onToggleTimelapseAutoFollow={() => setTimelapseAutoFollow((v) => !v)}
          onStepTimelapse={handleStepTimelapse}
          onRestartTimelapse={() => {
            lastFollowedNodeIdRef.current = null
            timelapseRef.current.progress = 0
            setTimelineProgress(0)
            setIsTimePlaying(true)
          }}
          latestBornNodeLabel={
            latestBornNode ? String(latestBornNode.name || latestBornNode.id) : null
          }
          onFocusLatestBornNode={() => {
            if (
              !is3DMode &&
              latestBornNode &&
              typeof latestBornNode.x === 'number' &&
              typeof latestBornNode.y === 'number' &&
              graphRef.current?.centerAt
            ) {
              graphRef.current.centerAt(latestBornNode.x, latestBornNode.y, 400)
            }
          }}
          onCloseTimeTravel={() => {
            setIsTimePlaying(false)
            timelapseRef.current.active = false
            timelapseRef.current.progress = 1
            setTimelineProgress(1)
            setIsTimeTravelOpen(false)
            graphRef.current?.refreshCanvas?.()
          }}
        />
      </div>

      <GraphSidebar
        isOpen={isSidebarOpen}
        onToggleExpand={handleToggleSidebar}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        nodeCount={rawGraphData.nodes.length}
        onRecenter={handleRecenter}
        is3DMode={is3DMode}
        onToggle3D={handleToggle3D}
        onExportPNG={handleExportPNG}
        onExportSVG={handleExportSVG}
        onResetLayout={handleResetLayout}
        layoutMode={layoutMode}
        onChangeLayoutMode={(mode) => {
          setLayoutMode(mode)
          if (mode === 'cluster') setShowClusters(true)
        }}
        colorMode={colorMode}
        onChangeColorMode={setColorMode}
        showClusters={showClusters}
        onToggleClusters={setShowClusters}
        enablePulses={enablePulses}
        onTogglePulses={setEnablePulses}
        isTimeTravelOpen={isTimeTravelOpen}
        spotlightFilter={spotlightFilter}
        onChangeSpotlightFilter={(filter) => {
          setFocusRootId(null)
          setFocusHistory([])
          setSpotlightFilter(filter)
        }}
        landmarks={landmarks}
        onSaveLandmark={handleSaveLandmark}
        onJumpLandmark={handleJumpLandmark}
        onDeleteLandmark={handleDeleteLandmark}
        suggestedBridges={suggestedBridges}
        onConnectBridge={handleConnectBridge}
        onToggleTimeTravel={(open) => {
          setIsTimeTravelOpen(open)
          if (open) {
            timelapseRef.current.active = true
            timelapseRef.current.progress = 0
            setTimelineProgress(0)
            setIsTimePlaying(true)
          } else {
            setIsTimePlaying(false)
            timelapseRef.current.active = false
            timelapseRef.current.progress = 1
            setTimelineProgress(1)
            graphRef.current?.refreshCanvas?.()
          }
        }}
      />
    </div>
  )
})

Graph.displayName = 'Graph'

export default Graph
