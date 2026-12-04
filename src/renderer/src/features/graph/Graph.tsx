import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react'
import * as THREE from 'three'
import Graph3D from './3d/Graph3D'
import Graph2D, { type Graph2DFrameContext, type TimelapseRefState } from './2d/Graph2D'
import { useWorkspaceStore } from '../../core/store/workspaceStore'
import { useAIStore } from '../AI/tools/lumina'
import { useSettingsStore } from '../../core/store/SettingStore'
import { usePerformanceStore } from './usePerformanceStore'
import { buildGraphData, buildSemanticLinks } from '../../core/utils/graphBuilder'
import GraphSidebar from './GraphSidebar'
import GraphHoverCard from './GraphHoverCard'
import GraphBottomHud, {
  TIMELAPSE_SPEEDS,
  type TimelapseSpeed
} from './GraphBottomHud'
import PulseLoader from '../../components/PulseLoader'
import '../canvas/css/canvas-toolbar.css'
import '../canvas/css/canvas-studio.css'
import './css/Graph.css'
import { getNodeColor, drawNode } from './graphs'
import {
  computeAdjacency,
  computeNHopNeighborhood,
  computePageRank,
  computeTimelineBounds,
  detectCommunities,
  findShortestPath,
  getLinkEndpointId,
  makeUndirectedEdgeKey,
  type GraphColorMode,
  type GraphLayoutMode
} from './utils/graphAnalytics'
import {
  exportGraphAsPNG,
  exportGraphAsSVG,
  saveNodePosition,
  loadNodePositions,
  clearNodePositions
} from './utils/graphExport'

const sharedSphereGeometry = new THREE.SphereGeometry(1, 8, 8)
const materialCache: Record<string, THREE.MeshBasicMaterial> = {}
const getMaterial = (color: string) => {
  if (!materialCache[color]) {
    materialCache[color] = new THREE.MeshBasicMaterial({
      color: color,
      transparent: true,
      opacity: 0.9
    })
  }
  return materialCache[color]
}

export const getActiveThemeColors = () => {
  if (typeof document !== 'undefined') {
    const root = document.documentElement
    const rgb = getComputedStyle(root).getPropertyValue('--text-accent-rgb').trim()
    const hex = getComputedStyle(root).getPropertyValue('--text-accent').trim()
    if (rgb) return { rgb, hex: hex || `rgb(${rgb})` }
    if (hex && hex.startsWith('#')) {
      const clean = hex.replace('#', '')
      const bigint = parseInt(clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean, 16)
      if (!isNaN(bigint)) {
        const r = (bigint >> 16) & 255
        const g = (bigint >> 8) & 255
        const b = bigint & 255
        return { rgb: `${r}, ${g}, ${b}`, hex }
      }
    }
  }
  return { rgb: '167, 139, 250', hex: '#a78bfa' }
}

export interface GraphProps {
  isOpen?: boolean
  onClose?: () => void
  onNavigate?: (snippet: any) => void
  embedded?: boolean
}

const Graph: React.FC<GraphProps> = React.memo(({ isOpen = true, onClose, onNavigate, embedded = false }) => {
  const [themeColors, setThemeColors] = useState(() => getActiveThemeColors())

  useEffect(() => {
    const updateTheme = () => {
      setThemeColors(getActiveThemeColors())
    }
    updateTheme()

    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.attributeName === 'data-theme' || m.attributeName === 'style') {
          updateTheme()
          break
        }
      }
    })
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'style'] })
    window.addEventListener('theme-changed', updateTheme)
    window.addEventListener('storage', updateTheme)

    return () => {
      observer.disconnect()
      window.removeEventListener('theme-changed', updateTheme)
      window.removeEventListener('storage', updateTheme)
    }
  }, [])

  const snippets = useWorkspaceStore((s) => s.notes) || []
  const graphSnippets = useMemo(() => {
    return (snippets || []).filter((s) => s.type !== 'image' && s.language !== 'image')
  }, [snippets])
  const selectedSnippet = useWorkspaceStore((s) => s.selectedNote)
  const embeddingsCache = useAIStore((s) => s.embeddingsCache)
  const isAIWriting = useAIStore((s) => s.isChatLoading)

  const handleRecenter = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation()
    if (graphRef.current && graphRef.current.zoomToFit) {
      graphRef.current.zoomToFit(800, 100)
    }
  }

  const graphHideTags = useSettingsStore((s) => s.settings.graphHideTags)
  const graphHideGhosts = useSettingsStore((s) => s.settings.graphHideGhosts)
  const graphHideOrphans = useSettingsStore((s) => s.settings.graphHideOrphans)
  const updateSetting = useSettingsStore((s) => s.updateSetting)

  // Persisted in settings.json so toggling 3D, splitting tabs, or restarting never resets graph state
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

  // Ephemeral session-only exploration states
  const [focusRootId, setFocusRootId] = useState<string | null>(null)
  const [focusHops, setFocusHops] = useState<1 | 2>(1)
  const [spotlightFilter, setSpotlightFilter] = useState<'all' | 'hubs' | 'orphans'>('all')
  const [pathStartId, setPathStartId] = useState<string | null>(null)
  const [pathEndId, setPathEndId] = useState<string | null>(null)
  const [isTimeTravelOpen, setIsTimeTravelOpen] = useState<boolean>(false)
  const [isTimePlaying, setIsTimePlaying] = useState<boolean>(false)
  const [timelineProgress, setTimelineProgress] = useState<number>(1)
  const [timelapseSpeed, setTimelapseSpeed] = useState<TimelapseSpeed>(0.5)
  const [timelapseAutoFollow, setTimelapseAutoFollow] = useState<boolean>(false)
  const timelapseSpeedRef = useRef<TimelapseSpeed>(timelapseSpeed)
  timelapseSpeedRef.current = timelapseSpeed
  const lastFollowedNodeIdRef = useRef<string | null>(null)
  const stepTimelapseRef = useRef<(delta: -1 | 1) => void>(() => {})
  const recenterRef = useRef<() => void>(() => {})

  const frameContextRef = useRef<Graph2DFrameContext>({
    viewportBounds: null,
    placedLabels: []
  })
  const timelapseRef = useRef<TimelapseRefState>({
    active: false,
    progress: 1
  })
  timelapseRef.current.active = isTimeTravelOpen
  if (!isTimePlaying) {
    timelapseRef.current.progress = timelineProgress
  }

  const last3dHudUpdateRef = useRef<number>(0)

  // Debounce hover card slightly so fast mouse sweeps never flicker
  useEffect(() => {
    if (!hoverNode) {
      setSettledHoverNode(null)
      return
    }
    const timer = setTimeout(() => setSettledHoverNode(hoverNode), 140)
    return () => clearTimeout(timer)
  }, [hoverNode])

  // Smooth RAF Timelapse animation with complete cleanup on close tab, close app, or hidden window
  useEffect(() => {
    if (!isTimeTravelOpen || !isTimePlaying || isOpen === false) return

    let rafId = 0
    let isDisposed = false
    let lastTs = performance.now()
    let lastUiSync = 0
    // Adaptive cinematic pacing: calm 34s–78s at 1x, scaled by selected speed (default 0.5x = ultra-smooth)
    const nodeTotal = Math.max(1, rawGraphData.nodes.length)
    const BASE_DURATION_MS = Math.max(34_000, Math.min(78_000, nodeTotal * 700))

    const stopPlayback = () => {
      if (isDisposed) return
      isDisposed = true
      if (rafId) cancelAnimationFrame(rafId)
      rafId = 0
      setIsTimePlaying(false)
    }

    const handleVisibility = () => {
      if (document.hidden) stopPlayback()
    }
    const handleUnload = () => {
      isDisposed = true
      if (rafId) cancelAnimationFrame(rafId)
      rafId = 0
    }

    document.addEventListener('visibilitychange', handleVisibility)
    window.addEventListener('beforeunload', handleUnload)
    window.addEventListener('pagehide', handleUnload)

    const step = (now: number) => {
      if (isDisposed) return
      const dt = Math.min(100, Math.max(0, now - lastTs))
      lastTs = now

      const effectiveDuration = BASE_DURATION_MS / Math.max(0.1, timelapseSpeedRef.current)
      const next = Math.min(1, timelapseRef.current.progress + dt / effectiveDuration)
      timelapseRef.current.progress = next

      // Throttle React slider state updates (~30fps) while canvas renders at full 60fps
      if (now - lastUiSync >= 33 || next >= 1) {
        lastUiSync = now
        setTimelineProgress(next)
      }

      if (next >= 1) {
        isDisposed = true
        setIsTimePlaying(false)
        return
      }

      rafId = requestAnimationFrame(step)
    }

    rafId = requestAnimationFrame(step)

    return () => {
      isDisposed = true
      if (rafId) cancelAnimationFrame(rafId)
      document.removeEventListener('visibilitychange', handleVisibility)
      window.removeEventListener('beforeunload', handleUnload)
      window.removeEventListener('pagehide', handleUnload)
    }
  }, [isTimeTravelOpen, isTimePlaying, isOpen])

  const graphRef = useRef<any>(null)

  const handleZoomBy = useCallback(
    (factor: number, e?: React.MouseEvent) => {
      if (e) e.stopPropagation()
      const fg = graphRef.current
      if (!fg) return
      if (is3DMode && typeof fg.cameraPosition === 'function') {
        const cam = fg.cameraPosition()
        if (cam) {
          fg.cameraPosition(
            { x: cam.x / factor, y: cam.y / factor, z: cam.z / factor },
            undefined,
            220
          )
        }
      } else if (typeof fg.zoom === 'function') {
        const current = fg.zoom() || 1
        const next = Math.max(0.05, Math.min(20, current * factor))
        fg.zoom(next, 220)
      }
    },
    [is3DMode]
  )

  useEffect(() => {
    if (isOpen === false) return
    const onKeyDown = (e: KeyboardEvent) => {
      const container = containerRef.current
      if (!container || container.offsetParent === null) return
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return
      }
      if (e.key === 'Escape' && (focusRootId || pathStartId || spotlightFilter !== 'all')) {
        e.preventDefault()
        e.stopPropagation()
        setFocusRootId(null)
        setSpotlightFilter('all')
        setPathStartId(null)
        setPathEndId(null)
        return
      }
      // Timelapse & Camera keyboard shortcuts inside active Graph view
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        if (isTimeTravelOpen && (e.key === ' ' || e.code === 'Space')) {
          e.preventDefault()
          e.stopPropagation()
          if (timelineProgress >= 0.999) {
            timelapseRef.current.progress = 0
            setTimelineProgress(0)
          }
          setIsTimePlaying((p) => !p)
          return
        }
        if (isTimeTravelOpen && e.key === 'ArrowLeft') {
          e.preventDefault()
          e.stopPropagation()
          stepTimelapseRef.current(-1)
          return
        }
        if (isTimeTravelOpen && e.key === 'ArrowRight') {
          e.preventDefault()
          e.stopPropagation()
          stepTimelapseRef.current(1)
          return
        }
        if (e.key === 'f' || e.key === 'F') {
          e.preventDefault()
          e.stopPropagation()
          recenterRef.current()
          return
        }
      }
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      if (e.key === '=' || e.key === '+' || e.code === 'Equal' || e.code === 'NumpadAdd') {
        e.preventDefault()
        e.stopPropagation()
        handleZoomBy(1.35)
      } else if (e.key === '-' || e.key === '_' || e.code === 'Minus' || e.code === 'NumpadSubtract') {
        e.preventDefault()
        e.stopPropagation()
        handleZoomBy(1 / 1.35)
      } else if (e.key === '0' || e.code === 'Digit0' || e.code === 'Numpad0') {
        e.preventDefault()
        e.stopPropagation()
        if (graphRef.current?.zoomToFit) {
          graphRef.current.zoomToFit(400, 50)
        }
      }
    }
    window.addEventListener('keydown', onKeyDown, { capture: true })

    return () => {
      window.removeEventListener('keydown', onKeyDown, { capture: true })
    }
  }, [isOpen, handleZoomBy, focusRootId, pathStartId, spotlightFilter, isTimeTravelOpen, timelineProgress])
  const containerRef = useRef<HTMLDivElement | null>(null)
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const [isEngineReady, setIsEngineReady] = useState(false)
  const [dimensions, setDimensions] = useState({
    width: typeof window !== 'undefined' ? window.innerWidth : 800,
    height: typeof window !== 'undefined' ? window.innerHeight : 600
  })

  const handleToggleSidebar = useCallback(() => {
    const next = !(useSettingsStore.getState().settings.graphSidebarOpen ?? true)
    updateSetting('graphSidebarOpen', next)
  }, [updateSetting])

  const handleToggle3D = useCallback(() => {
    const next = !(useSettingsStore.getState().settings.graph3DMode ?? false)
    updateSetting('graph3DMode', next)
  }, [updateSetting])

  const dimensionsRef = useRef(dimensions)
  dimensionsRef.current = dimensions

  useEffect(() => {
    if (isOpen === false) return

    let rafId = 0

    const compensateCamera = (oldW: number, oldH: number, newW: number, newH: number) => {
      if (is3DMode || !graphRef.current) return
      const fg = graphRef.current
      if (typeof fg.centerAt !== 'function' || typeof fg.zoom !== 'function') return
      const k = fg.zoom()
      if (!Number.isFinite(k) || k <= 0) return
      const currentCenter = fg.centerAt()
      if (!currentCenter || !Number.isFinite(currentCenter.x) || !Number.isFinite(currentCenter.y)) return
      const dx = (newW - oldW) / (2 * k)
      const dy = (newH - oldH) / (2 * k)
      if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) {
        requestAnimationFrame(() => {
          try {
            graphRef.current?.centerAt?.(currentCenter.x + dx, currentCenter.y + dy, 0)
          } catch (_) {}
        })
      }
    }

    const syncDimensions = () => {
      const targetEl = bodyRef.current || containerRef.current
      if (!targetEl) return
      const rect = targetEl.getBoundingClientRect()
      const nextW = Math.ceil(rect.width)
      const nextH = Math.ceil(rect.height)
      if (nextW <= 0 || nextH <= 0) return

      const prev = dimensionsRef.current
      if (nextW !== prev.width || nextH !== prev.height) {
        dimensionsRef.current = { width: nextW, height: nextH }
        setDimensions({ width: nextW, height: nextH })
        compensateCamera(prev.width, prev.height, nextW, nextH)
      }
    }

    const scheduleSync = () => {
      if (rafId) return
      rafId = requestAnimationFrame(() => {
        rafId = 0
        syncDimensions()
      })
    }

    // Measure exact container size immediately on mount / tab activation
    syncDimensions()

    const resizeObserver = new ResizeObserver(scheduleSync)
    if (bodyRef.current) {
      resizeObserver.observe(bodyRef.current)
    } else if (containerRef.current) {
      resizeObserver.observe(containerRef.current)
    }
    window.addEventListener('resize', scheduleSync, { passive: true })
    return () => {
      if (rafId) cancelAnimationFrame(rafId)
      resizeObserver.disconnect()
      window.removeEventListener('resize', scheduleSync)
    }
  }, [isOpen, is3DMode])

  const [rawGraphData, setRawGraphData] = useState<{ nodes: any[]; links: any[] }>({ nodes: [], links: [] })
  const [isBuildingGraph, setIsBuildingGraph] = useState(true)
  const hasBuiltGraphRef = useRef(false)
  const wasAIWritingRef = useRef(false)

  useEffect(() => {
    // Skip rebuilding completely while the Graph tab/modal is hidden so AI writes never burn CPU off-screen
    if (isOpen === false) return

    const justFinishedAIWrite = wasAIWritingRef.current && !isAIWriting
    wasAIWritingRef.current = isAIWriting

    // Only show initial loading spinner before the first graph build completes
    if (!hasBuiltGraphRef.current) {
      setIsBuildingGraph(true)
    }

    // Adaptive coalescing:
    // - Initial mount: build immediately (20ms)
    // - While AI is actively writing/moving many files: coalesce to 1800ms so dragging/zooming stays 60fps
    // - Right after AI finishes writing: flush cleanly after 150ms
    // - Normal user edits: calm 350ms debounce
    const delayMs = !hasBuiltGraphRef.current
      ? (embedded ? 0 : 20)
      : isAIWriting
        ? 1800
        : justFinishedAIWrite
          ? 150
          : 350

    let timer: ReturnType<typeof setTimeout> | null = null
    let cancelled = false

    const runBuild = () => {
      if (cancelled) return
      // Never stutter the canvas mid-drag or mid-pan; retry gently once pointer interaction settles
      if (hasBuiltGraphRef.current && ((window as any)._luminaIsDragging || (window as any)._luminaIsPanning)) {
        timer = setTimeout(runBuild, 300)
        return
      }

      const rawData = buildGraphData(graphSnippets)
      const semantic = buildSemanticLinks(rawData.nodes, rawData.links, graphSnippets, embeddingsCache)
      const nodes = rawData.nodes
      const links = [...rawData.links, ...semantic]

      const now = Date.now()
      const maxAge = 30 * 24 * 60 * 60 * 1000

      const linkCounts: Record<string, number> = {}
      links.forEach((l) => {
        const src = typeof l.source === 'object' ? l.source.id : l.source
        const tgt = typeof l.target === 'object' ? l.target.id : l.target
        linkCounts[src] = (linkCounts[src] || 0) + 1
        linkCounts[tgt] = (linkCounts[tgt] || 0) + 1
      })

      const savedPositions = loadNodePositions()
      const snippetById = new Map(graphSnippets.map((sn) => [sn.id, sn]))

      setRawGraphData((prev) => {
        const prevNodes = new Map(prev.nodes.map((n) => [n.id, n]))
        const prevLinks = new Map(
          prev.links.map((l) => {
            const s = typeof l.source === 'object' ? l.source.id : l.source
            const t = typeof l.target === 'object' ? l.target.id : l.target
            return [`${s}|${t}`, l]
          })
        )

        const nextNodes = nodes.map((n) => {
          if (n.snippetId) {
            const s = snippetById.get(n.snippetId)
            if (s && s.tags) {
              const rawTags = Array.isArray(s.tags)
                ? s.tags
                : typeof s.tags === 'string'
                  ? s.tags.split(',')
                  : []
              if (rawTags.length > 0) {
                n.primaryTag = String(rawTags[0]).trim().toLowerCase()
              }
            }
            const parsedCreated = (s as any)?.createdAt ? Date.parse((s as any).createdAt) : NaN
            const resolvedTs = Number.isFinite(parsedCreated) ? parsedCreated : s?.timestamp || now
            const age = now - resolvedTs
            n.ageFactor = Math.min(1, Math.max(0, age / maxAge))
            n.timestamp = resolvedTs
            n.folder = s?.folderId || ''
          } else {
            n.ageFactor = 0.5
            n.timestamp = now
            n.folder = ''
          }
          n.linkCount = linkCounts[n.id] || 0
          n.val = n.linkCount + 1

          const savedPos = savedPositions[n.id]

          const oldN = prevNodes.get(n.id)
          if (oldN) {
            oldN.ageFactor = n.ageFactor
            oldN.timestamp = n.timestamp
            oldN.folder = n.folder
            oldN.val = n.val
            oldN.linkCount = n.linkCount
            oldN.primaryTag = n.primaryTag
            if (savedPos) {
              oldN.fx = savedPos.x
              oldN.fy = savedPos.y
              oldN.x = savedPos.x
              oldN.y = savedPos.y
            }
            return oldN
          }

          if (savedPos) {
            n.fx = savedPos.x
            n.fy = savedPos.y
            n.x = savedPos.x
            n.y = savedPos.y
          } else {
            const spread = nodes.length <= 10 ? 200 : 1000
            n.x = (Math.random() - 0.5) * spread
            n.y = (Math.random() - 0.5) * spread
            n.z = (Math.random() - 0.5) * spread
          }
          return n
        })

        const nextLinks = links.map((l) => {
          const s = typeof l.source === 'object' ? l.source.id : l.source
          const t = typeof l.target === 'object' ? l.target.id : l.target
          const oldL = prevLinks.get(`${s}|${t}`)
          if (oldL) {
            oldL.value = l.value
            if (l.type) oldL.type = l.type
            return oldL
          }
          return l
        })

        const isSameStructure =
          prev.nodes.length === nextNodes.length &&
          prev.links.length === nextLinks.length &&
          nextNodes.every((n) => prevNodes.has(n.id)) &&
          nextLinks.every((l, i) => {
            const prevL = prev.links[i]
            const src = typeof l.source === 'object' ? l.source.id : l.source
            const tgt = typeof l.target === 'object' ? l.target.id : l.target
            const prevSrc = typeof prevL.source === 'object' ? prevL.source.id : prevL.source
            const prevTgt = typeof prevL.target === 'object' ? prevL.target.id : prevL.target
            return src === prevSrc && tgt === prevTgt
          })

        if (isSameStructure) {
          return prev
        }

        return { nodes: nextNodes, links: nextLinks }
      })

      hasBuiltGraphRef.current = true
      setIsBuildingGraph(false)
    }

    timer = setTimeout(runBuild, delayMs)

    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [graphSnippets, embeddingsCache, embedded, isOpen, isAIWriting])

  const timelineBounds = useMemo(() => computeTimelineBounds(rawGraphData.nodes), [rawGraphData.nodes])

  const graphData = useMemo(() => {
    let { nodes, links } = rawGraphData
    if (graphHideTags) {
      nodes = nodes.filter((n) => n.group !== 'tag')
    }
    if (graphHideGhosts) {
      nodes = nodes.filter((n) => n.group !== 'ghost')
    }

    const validNodeIds = new Set(nodes.map((n) => n.id))
    links = links.filter((l) => {
      const src = typeof l.source === 'object' ? l.source.id : l.source
      const tgt = typeof l.target === 'object' ? l.target.id : l.target
      return validNodeIds.has(src) && validNodeIds.has(tgt)
    })

    if (graphHideOrphans) {
      const nodesWithLinks = new Set()
      links.forEach((l) => {
        const src = typeof l.source === 'object' ? l.source.id : l.source
        const tgt = typeof l.target === 'object' ? l.target.id : l.target
        nodesWithLinks.add(src)
        nodesWithLinks.add(tgt)
      })
      nodes = nodes.filter((n) => nodesWithLinks.has(n.id))
    }

    return { nodes, links }
  }, [rawGraphData, graphHideTags, graphHideGhosts, graphHideOrphans])

  // Graph Intelligence: Adjacency O(V+E), PageRank Centrality, Semantic Communities, & Chronological Timelapse Order
  const graphAnalytics = useMemo(() => {
    const adjacency = computeAdjacency(graphData.nodes, graphData.links)
    const pageRank = computePageRank(graphData.nodes, adjacency)
    const { nodeToCluster, clusters } = detectCommunities(graphData.nodes, adjacency, pageRank)
    const timeSpan = Math.max(1, timelineBounds.maxTime - timelineBounds.minTime)

    // Assign deterministic chronological order [0..0.92] so every node pops in cleanly during Timelapse
    const chronoSorted = [...graphData.nodes].sort((a, b) => {
      const ta = typeof a.timestamp === 'number' ? a.timestamp : timelineBounds.maxTime
      const tb = typeof b.timestamp === 'number' ? b.timestamp : timelineBounds.maxTime
      if (ta !== tb) return ta - tb
      return String(a.id).localeCompare(String(b.id))
    })
    const denom = Math.max(1, chronoSorted.length - 1)
    const orderMap = new Map<string, number>()
    chronoSorted.forEach((n, idx) => {
      orderMap.set(n.id, (idx / denom) * 0.9)
    })

    for (const n of graphData.nodes) {
      const rank = pageRank.get(n.id) ?? 0
      const cid = nodeToCluster.get(n.id) ?? 0
      const cInfo = clusters.get(cid)
      n.pageRank = rank
      n.clusterId = cid
      n.clusterColor = cInfo?.color
      n.clusterLabel = cInfo?.label
      n.timelapseOrder = orderMap.get(n.id) ?? 0
      n.timeNorm =
        typeof n.timestamp === 'number'
          ? Math.max(0, Math.min(1, (n.timestamp - timelineBounds.minTime) / timeSpan))
          : 0.5
    }

    return { adjacency, pageRank, clusters, chronoNodes: chronoSorted }
  }, [graphData, timelineBounds])

  const focusNodeSet = useMemo(() => {
    if (focusRootId) {
      return computeNHopNeighborhood(focusRootId, graphAnalytics.adjacency, focusHops)
    }
    if (spotlightFilter === 'hubs') {
      const hubs = new Set<string>()
      for (const n of graphData.nodes) {
        const deg = graphAnalytics.adjacency.get(n.id)?.size ?? 0
        if ((n.pageRank ?? 0) >= 0.45 || deg >= 3) {
          hubs.add(n.id)
        }
      }
      return hubs.size > 0 ? hubs : null
    }
    if (spotlightFilter === 'orphans') {
      const orphans = new Set<string>()
      for (const n of graphData.nodes) {
        const deg = graphAnalytics.adjacency.get(n.id)?.size ?? 0
        if (deg === 0) orphans.add(n.id)
      }
      return orphans.size > 0 ? orphans : null
    }
    return null
  }, [focusRootId, focusHops, spotlightFilter, graphAnalytics.adjacency, graphData.nodes])

  // Latest newly born node during Timelapse (for live story ticker & auto-follow camera)
  const latestBornNode = useMemo(() => {
    if (!isTimeTravelOpen || graphAnalytics.chronoNodes.length === 0) return null
    let latest: any = null
    for (const n of graphAnalytics.chronoNodes) {
      const order = typeof n.timelapseOrder === 'number' ? n.timelapseOrder : 0
      if (order <= timelineProgress) {
        latest = n
      } else {
        break
      }
    }
    return latest
  }, [isTimeTravelOpen, graphAnalytics.chronoNodes, timelineProgress])

  // Optional Auto-Follow Camera: smoothly pan 2D camera toward each newly born node
  useEffect(() => {
    if (!isTimeTravelOpen || !timelapseAutoFollow || is3DMode || !latestBornNode) return
    if (lastFollowedNodeIdRef.current === latestBornNode.id) return
    lastFollowedNodeIdRef.current = latestBornNode.id
    if (
      typeof latestBornNode.x === 'number' &&
      typeof latestBornNode.y === 'number' &&
      graphRef.current?.centerAt
    ) {
      graphRef.current.centerAt(latestBornNode.x, latestBornNode.y, 480)
    }
  }, [isTimeTravelOpen, timelapseAutoFollow, is3DMode, latestBornNode])

  const handleStepTimelapse = useCallback(
    (delta: -1 | 1) => {
      const list = graphAnalytics.chronoNodes
      if (list.length === 0) return
      setIsTimePlaying(false)
      let currentIdx = -1
      for (let i = 0; i < list.length; i++) {
        const order = typeof list[i].timelapseOrder === 'number' ? list[i].timelapseOrder : 0
        if (order <= timelineProgress + 0.0005) currentIdx = i
      }
      const nextIdx = Math.max(0, Math.min(list.length - 1, currentIdx + delta))
      const targetOrder =
        typeof list[nextIdx].timelapseOrder === 'number' ? list[nextIdx].timelapseOrder : 0
      const nextVal = Math.min(1, targetOrder + 0.001)
      timelapseRef.current.progress = nextVal
      setTimelineProgress(nextVal)
      graphRef.current?.refreshCanvas?.()
      if (
        !is3DMode &&
        typeof list[nextIdx].x === 'number' &&
        typeof list[nextIdx].y === 'number' &&
        graphRef.current?.centerAt
      ) {
        graphRef.current.centerAt(list[nextIdx].x, list[nextIdx].y, 360)
      }
    },
    [graphAnalytics.chronoNodes, timelineProgress, is3DMode]
  )
  stepTimelapseRef.current = handleStepTimelapse

  const shortestPath = useMemo(() => {
    if (!pathStartId || !pathEndId) return null
    return findShortestPath(pathStartId, pathEndId, graphAnalytics.adjacency)
  }, [pathStartId, pathEndId, graphAnalytics.adjacency])

  const prevSelectedId = useRef(selectedSnippet?.id)
  const hasInitialRender = useRef(false)

  useEffect(() => {
    if (graphRef.current && !isBuildingGraph && graphData.nodes.length > 0) {
      const isFirstRender = !hasInitialRender.current
      const didSnippetChange = !embedded && prevSelectedId.current !== selectedSnippet?.id

      if (isFirstRender || didSnippetChange) {
        hasInitialRender.current = true
        prevSelectedId.current = selectedSnippet?.id

        setTimeout(() => {
          if (!graphRef.current) return
          if (selectedSnippet) {
            const node = graphData.nodes.find((n) => n.snippetId === selectedSnippet.id)
            if (node) {
              if (is3DMode) {
                const distance = 200
                const distRatio =
                  1 + distance / Math.max(1, Math.hypot(node.x || 0, node.y || 0, node.z || 0))

                graphRef.current.cameraPosition(
                  {
                    x: (node.x || 0) * distRatio,
                    y: (node.y || 0) * distRatio,
                    z: (node.z || 0) * distRatio
                  },
                  { x: node.x || 0, y: node.y || 0, z: node.z || 0 },
                  400
                )
              } else {
                if (graphRef.current.centerAt) {
                  graphRef.current.centerAt(node.x || 0, node.y || 0, 400)
                  graphRef.current.zoom(1.0, 400)
                }
              }
            }
          } else if (isFirstRender) {
            if (is3DMode && graphRef.current.cameraPosition) {
              graphRef.current.zoomToFit(400, 50)
            } else if (!is3DMode && graphRef.current.zoomToFit) {
              graphRef.current.zoomToFit(400, 50)
              setTimeout(() => {
                if (graphRef.current && graphRef.current.zoom() > 1.5) {
                  graphRef.current.zoom(1.5, 400)
                }
              }, 450)
            }
          }
        }, 100)
      }
    }
  }, [selectedSnippet, isBuildingGraph, graphData.nodes, is3DMode])

  useEffect(() => {
    if (!isBuildingGraph && graphData.nodes.length > 0) {
      setIsEngineReady(true)
    }
  }, [isBuildingGraph, graphData.nodes.length])

  const defaultLineColor = useMemo(() => {
    return `rgba(${themeColors.rgb}, ${is3DMode ? 0.35 : 0.25})`
  }, [themeColors.rgb, is3DMode])

  const hoverNeighbors = useMemo(() => {
    if (!hoverNode) return new Set<string>()
    return graphAnalytics.adjacency.get(hoverNode.id) || new Set<string>()
  }, [hoverNode, graphAnalytics.adjacency])

  const nodeColorFn = useCallback(
    (node: any) => {
      return getNodeColor(node, selectedSnippet?.id, themeColors.hex, colorMode)
    },
    [selectedSnippet, themeColors.hex, colorMode]
  )

  const handleGraphNodeClick = useCallback(
    (node: any, event?: MouseEvent) => {
      if (!node) return
      // Alt+Click toggles N-Hop Focus isolation around the clicked node
      if (event?.altKey) {
        setFocusRootId((prev) => (prev === node.id ? null : node.id))
        return
      }
      // Shift+Click builds a shortest conceptual path between two nodes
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

      if (is3DMode && graphRef.current?.cameraPosition) {
        const distance = 400
        const distRatio = 1 + distance / Math.max(1, Math.hypot(node.x || 0, node.y || 0, node.z || 0))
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
    [is3DMode, onNavigate, pathEndId, pathStartId, snippets]
  )

  const normalizedSearchQuery = useMemo(() => searchQuery.trim().toLowerCase(), [searchQuery])

  const paintNode = useCallback(
    (node: any, ctx: CanvasRenderingContext2D, globalScale: number) => {
      const isActive = Boolean(selectedSnippet && node.snippetId === selectedSnippet.id)
      const isHovered = hoverNode === node
      const rankBoost = 1 + (node.pageRank ?? 0) * 0.35
      const baseR = (node.val ? Math.min(10, Math.max(3, Math.sqrt(node.val) * 2.6)) : 3) * rankBoost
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

      const isNeighborDimmed = Boolean(hoverNode && hoverNode !== node && !hoverNeighbors.has(node.id))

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
        if (prog < order) {
          timelapseReveal = 0
        } else {
          // 0.08 reveal window gives a crisp elastic pop + expanding birth ripple
          timelapseReveal = Math.min(1, (prog - order) / 0.08)
        }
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

  // Handlers for exporting and resetting layout
  const handleExportPNG = useCallback(() => {
    exportGraphAsPNG(containerRef.current, 'lumina-knowledge-graph.png')
  }, [])

  const handleExportSVG = useCallback(() => {
    exportGraphAsSVG(graphData, dimensions.width, dimensions.height, themeColors, 'lumina-knowledge-graph.svg')
  }, [graphData, dimensions, themeColors])

  const handleResetLayout = useCallback(() => {
    clearNodePositions()
    window.dispatchEvent(new CustomEvent('reset-graph-positions'))
    if (graphRef.current?.zoomToFit) {
      graphRef.current.zoomToFit(600, 50)
    }
  }, [])

  const centralNodeId = useMemo(() => {
    if (selectedSnippet) {
      const sNode = graphData.nodes.find((n) => n.snippetId === selectedSnippet.id)
      if (sNode) return sNode.id
    }
    let maxDegree = -1
    let maxId: any = null
    for (const n of graphData.nodes) {
      const deg = n.linkCount || n.val || 0
      if (deg > maxDegree) {
        maxDegree = deg
        maxId = n.id
      }
    }
    return maxId
  }, [selectedSnippet, graphData.nodes])

  const isCentralNode = useCallback(
    (node: any) => {
      if (!node) return false
      if (centralNodeId && node.id === centralNodeId) return true
      if (selectedSnippet && node.snippetId === selectedSnippet.id) return true
      return Boolean(node.isCenter)
    },
    [centralNodeId, selectedSnippet]
  )

  const handleNodePositionChanged = useCallback((node: any) => {
    if (node?.id && !isCentralNode(node) && node.x !== undefined && node.y !== undefined) {
      saveNodePosition(node.id, node.x, node.y)
    }
  }, [isCentralNode])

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
        {is3DMode ? (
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
              const mesh = new THREE.Mesh(sharedSphereGeometry, getMaterial(nodeColorFn(node)))
              mesh.scale.set(r, r, r)
              return mesh
            }}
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
                (link.source.snippetId === selectedSnippet.id ||
                  link.target.snippetId === selectedSnippet.id)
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
              handleGraphNodeClick(node, event)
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
              const isCentral = isCentralNode(node)
              if (isCentral) {
                node.fx = null
                node.fy = null
                node.fz = null
              } else {
                node.fx = node.x
                node.fy = node.y
                node.fz = node.z
                handleNodePositionChanged(node)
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
        ) : (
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
            onNodeClick={handleGraphNodeClick}
            setIsEngineReady={setIsEngineReady}
            onNodePositionChanged={handleNodePositionChanged}
            isCentralNode={isCentralNode}
            layoutMode={layoutMode}
            showClusters={showClusters}
            clusters={graphAnalytics.clusters}
            enablePulses={enablePulses}
            shortestPathEdgeKeys={shortestPath?.edgeKeys ?? null}
            focusNodeSet={focusNodeSet}
            frameContextRef={frameContextRef}
            timelapseRef={timelapseRef}
            isTimelapsePlaying={isTimeTravelOpen && isTimePlaying}
            timelineBounds={timelineBounds}
          />
        )}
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
          focusHops={focusHops}
          onChangeFocusHops={setFocusHops}
          onClearFocus={() => setFocusRootId(null)}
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
                    acc + ((typeof n.timelapseOrder === 'number' ? n.timelapseOrder : 0) <= timelineProgress ? 1 : 0),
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
          latestBornNodeLabel={latestBornNode ? String(latestBornNode.name || latestBornNode.id) : null}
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
        onRecenter={(() => {
          recenterRef.current = handleRecenter
          return handleRecenter
        })()}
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
          setSpotlightFilter(filter)
        }}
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
