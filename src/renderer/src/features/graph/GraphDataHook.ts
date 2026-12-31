/**
 * GraphDataHook.ts
 *
 * Theme color observer, coalesced graph builder (AI-write & drag-aware),
 * visibility filters, and Graph Intelligence analytics (adjacency, PageRank,
 * semantic communities, shortest path, and chronological timelapse order).
 *
 * Project standard: please keep files under 700 lines (and never go beyond 800 lines).
 * If graph analytics or filtering grows, extract additional helpers into `utils/`.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { buildGraphData, buildSemanticLinks } from './utils/graphBuilder'
import {
  computeAdjacency,
  computeNHopNeighborhood,
  computePageRank,
  computeTimelineBounds,
  detectCommunities,
  findShortestPath
} from './utils/graphAnalytics'
import { loadNodePositions } from './utils/graphExport'
import { invalidateCanvasThemeCache } from './graphs'

/**
 * Offloads graph construction to the Rust `build_rich_graph_data` IPC command for large
 * vaults (>= 150 notes), mapping `snippet_id` -> `snippetId` for frontend parity.
 * Seamlessly falls back to the JS builder outside Tauri or on any IPC failure.
 */
async function buildGraphDataWithRustFallback(snippets: any[]): Promise<{ nodes: any[]; links: any[] }> {
  const api = typeof window !== 'undefined' ? (window as any).api : null
  if (!api || typeof api.buildRichGraphData !== 'function' || snippets.length < 150) {
    return buildGraphData(snippets)
  }

  try {
    const wikiRegex = /\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g
    const tagRegex = /(?:^|\s)(#[\w-]+)/g
    const mentionRegex = /(?:^|\s)(@[\w-]+)/g

    const richInputs = snippets.map((s) => {
      let code = typeof s.code === 'string' ? s.code : ''
      code = code.replace(/```[\s\S]*?```/g, '').replace(/`[^`]+`/g, '')

      const wikilinks: string[] = []
      const tags: string[] = []
      const mentions: string[] = []

      if (s.tags) {
        const rawTags: unknown[] = Array.isArray(s.tags)
          ? s.tags
          : typeof s.tags === 'string'
            ? s.tags.split(',')
            : []
        for (let i = 0; i < rawTags.length; i++) {
          const t = String(rawTags[i]).trim()
          if (t) tags.push(t)
        }
      }

      wikiRegex.lastIndex = 0
      let match: RegExpExecArray | null
      while ((match = wikiRegex.exec(code)) !== null) {
        const target = match[1].trim()
        if (target) wikilinks.push(target)
      }

      tagRegex.lastIndex = 0
      while ((match = tagRegex.exec(code)) !== null) {
        tags.push(match[1])
      }

      mentionRegex.lastIndex = 0
      while ((match = mentionRegex.exec(code)) !== null) {
        mentions.push(match[1])
      }

      return {
        id: String(s.id ?? s.title ?? ''),
        title: String(s.title || 'Untitled'),
        wikilinks,
        tags,
        mentions
      }
    })

    const res = await api.buildRichGraphData(richInputs)
    if (res && Array.isArray(res.nodes) && Array.isArray(res.links)) {
      const nodes = res.nodes.map((n: any) => ({
        id: n.id,
        label: n.label,
        group: n.group,
        val: typeof n.val === 'number' ? n.val : 1,
        snippetId: n.snippet_id ?? n.snippetId ?? undefined
      }))
      const links = res.links.map((l: any) => ({
        source: l.source,
        target: l.target,
        value: typeof l.value === 'number' ? l.value : 1
      }))
      return { nodes, links }
    }
  } catch {
    // Fall back silently to JS graph builder so the graph never breaks
  }

  return buildGraphData(snippets)
}

/** Reads the active CSS theme's accent RGB and hex values from `:root`. */
export const getActiveThemeColors = () => {
  if (typeof document !== 'undefined') {
    const root = document.documentElement
    const rgb = getComputedStyle(root).getPropertyValue('--text-accent-rgb').trim()
    const hex = getComputedStyle(root).getPropertyValue('--text-accent').trim()
    if (rgb) return { rgb, hex: hex || `rgb(${rgb})` }
    if (hex && hex.startsWith('#')) {
      const clean = hex.replace('#', '')
      const bigint = parseInt(
        clean.length === 3
          ? clean
              .split('')
              .map((c) => c + c)
              .join('')
          : clean,
        16
      )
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

/** Subscribes to theme attribute/event changes and returns the live `{ rgb, hex }` accent colors. */
export function useGraphThemeColors() {
  const [themeColors, setThemeColors] = useState(() => getActiveThemeColors())

  useEffect(() => {
    const updateTheme = () => {
      invalidateCanvasThemeCache()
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
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'style']
    })
    window.addEventListener('theme-changed', updateTheme)
    window.addEventListener('storage', updateTheme)

    return () => {
      observer.disconnect()
      window.removeEventListener('theme-changed', updateTheme)
      window.removeEventListener('storage', updateTheme)
    }
  }, [])

  return themeColors
}

export interface UseGraphDataPipelineParams {
  graphSnippets: any[]
  embeddingsCache: any
  selectedSnippet: any
  isOpen: boolean
  embedded: boolean
  isAIWriting: boolean
  graphHideTags?: boolean
  graphHideGhosts?: boolean
  graphHideOrphans?: boolean
  focusRootId: string | null
  focusHops: 1 | 2
  spotlightFilter: 'all' | 'hubs' | 'orphans'
  pathStartId: string | null
  pathEndId: string | null
}

/**
 * Builds and maintains the filtered knowledge graph, preserving existing node coordinates
 * across rebuilds and computing PageRank, clusters, neighborhoods, and shortest paths.
 */
export function useGraphDataPipeline({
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
}: UseGraphDataPipelineParams) {
  const [rawGraphData, setRawGraphData] = useState<{ nodes: any[]; links: any[] }>({
    nodes: [],
    links: []
  })
  const [isBuildingGraph, setIsBuildingGraph] = useState(true)
  const hasBuiltGraphRef = useRef(false)
  const wasAIWritingRef = useRef(false)
  const lastBuiltInputsRef = useRef<{ snippets: any[]; embeddings: any } | null>(null)

  useEffect(() => {
    // Skip rebuilding completely while the Graph tab/modal is hidden so AI writes never burn CPU off-screen
    if (isOpen === false) return

    // Skip rebuilding when simply returning to the Graph tab with unchanged data
    if (
      hasBuiltGraphRef.current &&
      lastBuiltInputsRef.current &&
      lastBuiltInputsRef.current.snippets === graphSnippets &&
      lastBuiltInputsRef.current.embeddings === embeddingsCache
    ) {
      return
    }

    const justFinishedAIWrite = wasAIWritingRef.current && !isAIWriting
    wasAIWritingRef.current = isAIWriting

    if (!hasBuiltGraphRef.current) {
      setIsBuildingGraph(true)
    }

    // Adaptive coalescing keeps dragging/zooming at 60fps while AI or user edits arrive
    const delayMs = !hasBuiltGraphRef.current
      ? embedded
        ? 0
        : 20
      : isAIWriting
        ? 1800
        : justFinishedAIWrite
          ? 150
          : 350

    let timer: ReturnType<typeof setTimeout> | null = null
    let cancelled = false

    const runBuild = async () => {
      if (cancelled) return
      // Never stutter the canvas mid-drag or mid-pan; retry gently once pointer interaction settles
      if (
        hasBuiltGraphRef.current &&
        ((window as any)._luminaIsDragging || (window as any)._luminaIsPanning)
      ) {
        timer = setTimeout(runBuild, 300)
        return
      }

      const rawData = await buildGraphDataWithRustFallback(graphSnippets)
      if (cancelled) return
      lastBuiltInputsRef.current = { snippets: graphSnippets, embeddings: embeddingsCache }
      const semantic = buildSemanticLinks(
        rawData.nodes,
        rawData.links,
        graphSnippets,
        embeddingsCache
      )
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
            // Defer unpositioned nodes to deterministic golden-angle placement below
            n.x = undefined
            n.y = undefined
            n.z = undefined
          }
          return n
        })

        // O(N log N) deterministic initial layout: hubs at center, leaves radiating out
        // in a balanced 2D phyllotaxis spiral / 3D Fibonacci sphere (never a random rectangle).
        const unpositioned = nextNodes.filter((n) => n.x === undefined || n.y === undefined)
        if (unpositioned.length > 0) {
          unpositioned.sort((a, b) => (b.val || 1) - (a.val || 1))
          const GOLDEN_ANGLE = 2.399963229728653
          const total = unpositioned.length
          const spacing = total <= 12 ? 52 : total <= 150 ? 34 : 26
          const maxRadius3D = Math.min(720, Math.max(180, Math.sqrt(total) * 32))

          for (let i = 0; i < total; i++) {
            const n = unpositioned[i]
            const t = total === 1 ? 0 : i / (total - 1)
            const r2d = spacing * Math.sqrt(i + 0.5)
            const angle = i * GOLDEN_ANGLE
            n.x = Math.cos(angle) * r2d
            n.y = Math.sin(angle) * r2d

            // 3D shell radius grows smoothly from center (hubs) to outer sphere (leaves)
            const yNorm = 1 - 2 * t
            const sinPhi = Math.sqrt(Math.max(0, 1 - yNorm * yNorm))
            const r3d = maxRadius3D * Math.cbrt(0.15 + 0.85 * t)
            n.z = r3d * yNorm
            // Keep x/y balanced for 2D while preserving gentle depth spread
            if (total > 12 && sinPhi > 0) {
              n.x = (n.x + Math.cos(angle) * r3d * sinPhi * 0.25) * 0.85
              n.y = (n.y + Math.sin(angle) * r3d * sinPhi * 0.25) * 0.85
            }
          }
        }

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

        if (isSameStructure) return prev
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

  const timelineBounds = useMemo(
    () => computeTimelineBounds(rawGraphData.nodes),
    [rawGraphData.nodes]
  )

  const graphData = useMemo(() => {
    let { nodes, links } = rawGraphData
    if (graphHideTags) nodes = nodes.filter((n) => n.group !== 'tag')
    if (graphHideGhosts) nodes = nodes.filter((n) => n.group !== 'ghost')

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

  // Graph Intelligence: Adjacency O(V+E), PageRank Centrality, Semantic Communities & Timelapse Order
  const graphAnalytics = useMemo(() => {
    const adjacency = computeAdjacency(graphData.nodes, graphData.links)
    const pageRank = computePageRank(graphData.nodes, adjacency)
    const { nodeToCluster, clusters } = detectCommunities(graphData.nodes, adjacency, pageRank)
    const timeSpan = Math.max(1, timelineBounds.maxTime - timelineBounds.minTime)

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
        if ((n.pageRank ?? 0) >= 0.45 || deg >= 3) hubs.add(n.id)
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

  const shortestPath = useMemo(() => {
    if (!pathStartId || !pathEndId) return null
    return findShortestPath(pathStartId, pathEndId, graphAnalytics.adjacency)
  }, [pathStartId, pathEndId, graphAnalytics.adjacency])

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

  const nodeBreakdown = useMemo(() => {
    let notes = 0
    let ghosts = 0
    let tags = 0
    let mentions = 0
    const all = rawGraphData.nodes
    for (let i = 0; i < all.length; i++) {
      const g = all[i].group
      if (g === 'ghost') ghosts++
      else if (g === 'tag') tags++
      else if (g === 'mention') mentions++
      else notes++
    }
    return { total: all.length, notes, ghosts, tags, mentions }
  }, [rawGraphData.nodes])

  return {
    rawGraphData,
    graphData,
    isBuildingGraph,
    timelineBounds,
    graphAnalytics,
    focusNodeSet,
    shortestPath,
    centralNodeId,
    nodeBreakdown
  }
}
