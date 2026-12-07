/**
 * GraphViewportHook.ts
 *
 * Manages viewport ResizeObserver + 2D camera compensation, RAF Timelapse
 * playback with auto-follow camera, initial/selection camera focus, and
 * Graph-scoped keyboard shortcuts (`Space`, `Arrows`, `F`, `Esc`, `Ctrl+`/`-`/`0`).
 *
 * Project standard: please keep files under 700 lines (and never go beyond 800 lines).
 * Keep camera/viewport/timelapse orchestration cleanly separated from rendering.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { TimelapseRefState } from './2d/Graph2D'
import type { TimelapseSpeed } from './GraphBottomHud'

export interface UseGraphViewportParams {
  isOpen: boolean
  embedded: boolean
  is3DMode: boolean
  isBuildingGraph: boolean
  graphRef: React.MutableRefObject<any>
  containerRef: React.RefObject<HTMLDivElement | null>
  bodyRef: React.RefObject<HTMLDivElement | null>
  rawNodeCount: number
  graphNodes: any[]
  chronoNodes: any[]
  selectedSnippet: any
  focusRootId: string | null
  pathStartId: string | null
  spotlightFilter: 'all' | 'hubs' | 'orphans'
  onClearExploration: () => void
  onRecenter: () => void
  isTimeTravelOpen: boolean
  isTimePlaying: boolean
  setIsTimePlaying: React.Dispatch<React.SetStateAction<boolean>>
  timelineProgress: number
  setTimelineProgress: React.Dispatch<React.SetStateAction<number>>
  timelapseSpeed: TimelapseSpeed
  timelapseAutoFollow: boolean
  timelapseRef: React.MutableRefObject<TimelapseRefState>
}

/**
 * Coordinates Graph container sizing, 2D/3D camera zoom & focus, timelapse RAF loop,
 * and keyboard shortcuts for the active Graph view.
 */
export function useGraphViewportAndTimelapse({
  isOpen,
  embedded,
  is3DMode,
  isBuildingGraph,
  graphRef,
  containerRef,
  bodyRef,
  rawNodeCount,
  graphNodes,
  chronoNodes,
  selectedSnippet,
  focusRootId,
  pathStartId,
  spotlightFilter,
  onClearExploration,
  onRecenter,
  isTimeTravelOpen,
  isTimePlaying,
  setIsTimePlaying,
  timelineProgress,
  setTimelineProgress,
  timelapseSpeed,
  timelapseAutoFollow,
  timelapseRef
}: UseGraphViewportParams) {
  const [dimensions, setDimensions] = useState({
    width: typeof window !== 'undefined' ? window.innerWidth : 800,
    height: typeof window !== 'undefined' ? window.innerHeight : 600
  })

  const dimensionsRef = useRef(dimensions)
  dimensionsRef.current = dimensions
  const timelapseSpeedRef = useRef<TimelapseSpeed>(timelapseSpeed)
  timelapseSpeedRef.current = timelapseSpeed
  const lastFollowedNodeIdRef = useRef<string | null>(null)
  const stepTimelapseRef = useRef<(delta: -1 | 1) => void>(() => {})
  const recenterRef = useRef<() => void>(onRecenter)
  recenterRef.current = onRecenter

  /** Zooms the active 2D or 3D camera smoothly by the given multiplier factor. */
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
    [graphRef, is3DMode]
  )

  // Smooth RAF Timelapse animation with cleanup on tab hide / close
  useEffect(() => {
    if (!isTimeTravelOpen || !isTimePlaying || isOpen === false) return

    let rafId = 0
    let isDisposed = false
    let lastTs = performance.now()
    let lastUiSync = 0
    const nodeTotal = Math.max(1, rawNodeCount)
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
  }, [isTimeTravelOpen, isTimePlaying, isOpen, rawNodeCount, setIsTimePlaying, setTimelineProgress, timelapseRef])

  // Latest newly born node during Timelapse (for live story ticker & auto-follow camera)
  const latestBornNode = useMemo(() => {
    if (!isTimeTravelOpen || chronoNodes.length === 0) return null
    let latest: any = null
    for (const n of chronoNodes) {
      const order = typeof n.timelapseOrder === 'number' ? n.timelapseOrder : 0
      if (order <= timelineProgress) {
        latest = n
      } else {
        break
      }
    }
    return latest
  }, [isTimeTravelOpen, chronoNodes, timelineProgress])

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
  }, [isTimeTravelOpen, timelapseAutoFollow, is3DMode, latestBornNode, graphRef])

  /** Steps Timelapse backward or forward by one chronological node and centers on it in 2D mode. */
  const handleStepTimelapse = useCallback(
    (delta: -1 | 1) => {
      if (chronoNodes.length === 0) return
      setIsTimePlaying(false)
      let currentIdx = -1
      for (let i = 0; i < chronoNodes.length; i++) {
        const order =
          typeof chronoNodes[i].timelapseOrder === 'number' ? chronoNodes[i].timelapseOrder : 0
        if (order <= timelineProgress + 0.0005) currentIdx = i
      }
      const nextIdx = Math.max(0, Math.min(chronoNodes.length - 1, currentIdx + delta))
      const targetOrder =
        typeof chronoNodes[nextIdx].timelapseOrder === 'number'
          ? chronoNodes[nextIdx].timelapseOrder
          : 0
      const nextVal = Math.min(1, targetOrder + 0.001)
      timelapseRef.current.progress = nextVal
      setTimelineProgress(nextVal)
      graphRef.current?.refreshCanvas?.()
      if (
        !is3DMode &&
        typeof chronoNodes[nextIdx].x === 'number' &&
        typeof chronoNodes[nextIdx].y === 'number' &&
        graphRef.current?.centerAt
      ) {
        graphRef.current.centerAt(chronoNodes[nextIdx].x, chronoNodes[nextIdx].y, 360)
      }
    },
    [chronoNodes, timelineProgress, is3DMode, setIsTimePlaying, setTimelineProgress, timelapseRef, graphRef]
  )
  stepTimelapseRef.current = handleStepTimelapse

  // Graph-scoped keyboard shortcuts (Escape, Space, ArrowLeft/Right, F, Ctrl+ / - / 0)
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
        onClearExploration()
        return
      }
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
      } else if (
        e.key === '-' ||
        e.key === '_' ||
        e.code === 'Minus' ||
        e.code === 'NumpadSubtract'
      ) {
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
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true })
  }, [
    isOpen,
    containerRef,
    handleZoomBy,
    focusRootId,
    pathStartId,
    spotlightFilter,
    onClearExploration,
    isTimeTravelOpen,
    timelineProgress,
    setIsTimePlaying,
    setTimelineProgress,
    timelapseRef,
    graphRef
  ])

  // Track viewport size with 2D camera center compensation when sidebars resize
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
      if (!currentCenter || !Number.isFinite(currentCenter.x) || !Number.isFinite(currentCenter.y))
        return
      const dx = (newW - oldW) / (2 * k)
      const dy = (newH - oldH) / (2 * k)
      if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) {
        requestAnimationFrame(() => {
          try {
            graphRef.current?.centerAt?.(currentCenter.x + dx, currentCenter.y + dy, 0)
          } catch {}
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

    syncDimensions()

    const resizeObserver = new ResizeObserver(scheduleSync)
    if (bodyRef.current) resizeObserver.observe(bodyRef.current)
    else if (containerRef.current) resizeObserver.observe(containerRef.current)
    window.addEventListener('resize', scheduleSync, { passive: true })
    return () => {
      if (rafId) cancelAnimationFrame(rafId)
      resizeObserver.disconnect()
      window.removeEventListener('resize', scheduleSync)
    }
  }, [isOpen, is3DMode, bodyRef, containerRef, graphRef])

  // Center camera on the active note (or fit all nodes on initial mount)
  const prevSelectedId = useRef(selectedSnippet?.id)
  const hasInitialRender = useRef(false)

  useEffect(() => {
    if (graphRef.current && !isBuildingGraph && graphNodes.length > 0) {
      const isFirstRender = !hasInitialRender.current
      const didSnippetChange = !embedded && prevSelectedId.current !== selectedSnippet?.id

      if (isFirstRender || didSnippetChange) {
        hasInitialRender.current = true
        prevSelectedId.current = selectedSnippet?.id

        setTimeout(() => {
          if (!graphRef.current) return
          if (selectedSnippet) {
            const node = graphNodes.find((n) => n.snippetId === selectedSnippet.id)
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
              } else if (graphRef.current.centerAt) {
                graphRef.current.centerAt(node.x || 0, node.y || 0, 400)
                graphRef.current.zoom(1.0, 400)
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
  }, [selectedSnippet, isBuildingGraph, graphNodes, is3DMode, embedded, graphRef])

  return {
    dimensions,
    latestBornNode,
    lastFollowedNodeIdRef,
    handleStepTimelapse
  }
}
