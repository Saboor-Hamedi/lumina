import type { GraphNode } from '../graphs'

export type GraphLayoutMode = 'force' | 'cluster' | 'radial' | 'timeline'
export type GraphColorMode = 'default' | 'cluster' | 'folder' | 'recency' | 'centrality'

export interface GraphLinkLike {
  source: string | { id: string }
  target: string | { id: string }
  type?: string
  value?: number
}

export interface ClusterInfo {
  id: number
  label: string
  color: string
  rgb: string
  nodeIds: string[]
  centroidX: number
  centroidY: number
}

export interface ClusterHull {
  clusterId: number
  label: string
  color: string
  rgb: string
  points: Array<[number, number]>
  centroidX: number
  centroidY: number
  nodeCount: number
}

export interface ShortestPathResult {
  orderedPath: string[]
  nodeIds: Set<string>
  edgeKeys: Set<string>
}

export interface TimelineBounds {
  minTime: number
  maxTime: number
  hasRange: boolean
}

const CLUSTER_PALETTE: Array<{ hex: string; rgb: string }> = [
  { hex: '#7b9bb8', rgb: '123, 155, 184' }, // Slate blue
  { hex: '#7fa68a', rgb: '127, 166, 138' }, // Sage
  { hex: '#c4a87c', rgb: '196, 168, 124' }, // Warm sand
  { hex: '#c48778', rgb: '196, 135, 120' }, // Dusty terracotta
  { hex: '#958cb8', rgb: '149, 140, 184' }, // Muted iris
  { hex: '#6e9fa1', rgb: '110, 159, 161' }, // Steel teal
  { hex: '#b59a8d', rgb: '181, 154, 141' }, // Soft clay
  { hex: '#bcae76', rgb: '188, 174, 118' }, // Pale ochre
  { hex: '#8e98a6', rgb: '142, 152, 166' }, // Cool pewter
  { hex: '#b8899a', rgb: '184, 137, 154' } // Dusty rose
]

export function getLinkEndpointId(endpoint: string | { id: string } | undefined | null): string {
  if (!endpoint) return ''
  return typeof endpoint === 'object' ? String(endpoint.id || '') : String(endpoint)
}

export function makeUndirectedEdgeKey(a: string, b: string): string {
  return a < b ? `${a}||${b}` : `${b}||${a}`
}

/**
 * Builds an undirected adjacency map in O(V + E).
 */
export function computeAdjacency(
  nodes: GraphNode[],
  links: GraphLinkLike[]
): Map<string, Set<string>> {
  const adj = new Map<string, Set<string>>()
  for (const n of nodes) {
    adj.set(n.id, new Set())
  }
  for (const l of links) {
    const src = getLinkEndpointId(l.source)
    const tgt = getLinkEndpointId(l.target)
    if (!src || !tgt || src === tgt) continue
    if (!adj.has(src)) adj.set(src, new Set())
    if (!adj.has(tgt)) adj.set(tgt, new Set())
    adj.get(src)!.add(tgt)
    adj.get(tgt)!.add(src)
  }
  return adj
}

/**
 * Fast normalized PageRank [0..1] for identifying conceptual hubs and bridge notes.
 */
export function computePageRank(
  nodes: GraphNode[],
  adjacency: Map<string, Set<string>>,
  iterations = 12,
  damping = 0.85
): Map<string, number> {
  const count = nodes.length
  const scores = new Map<string, number>()
  if (count === 0) return scores

  const init = 1 / count
  for (const n of nodes) scores.set(n.id, init)

  const base = (1 - damping) / count
  for (let iter = 0; iter < iterations; iter++) {
    const next = new Map<string, number>()
    let danglingSum = 0
    for (const n of nodes) {
      const deg = adjacency.get(n.id)?.size || 0
      if (deg === 0) danglingSum += scores.get(n.id) || 0
    }
    const danglingShare = (damping * danglingSum) / count

    for (const n of nodes) {
      let sum = 0
      const neighbors = adjacency.get(n.id)
      if (neighbors) {
        for (const nb of neighbors) {
          const nbDeg = adjacency.get(nb)?.size || 1
          sum += (scores.get(nb) || 0) / nbDeg
        }
      }
      next.set(n.id, base + danglingShare + damping * sum)
    }
    for (const [id, val] of next) scores.set(id, val)
  }

  // Normalize to [0..1]
  let min = Infinity
  let max = -Infinity
  for (const v of scores.values()) {
    if (v < min) min = v
    if (v > max) max = v
  }
  const span = max - min
  for (const [id, v] of scores) {
    scores.set(id, span > 1e-9 ? (v - min) / span : 0.5)
  }
  return scores
}

/**
 * Fast deterministic Label Propagation community detection.
 * Groups connected & semantically linked notes into topic clusters with human-readable titles.
 */
export function detectCommunities(
  nodes: GraphNode[],
  adjacency: Map<string, Set<string>>,
  pageRank: Map<string, number>,
  maxIterations = 12
): {
  nodeToCluster: Map<string, number>
  clusters: Map<number, ClusterInfo>
} {
  const nodeToCluster = new Map<string, number>()
  const clusters = new Map<number, ClusterInfo>()
  if (nodes.length === 0) return { nodeToCluster, clusters }

  // Deterministic seed order: highest degree/PageRank first
  const sortedNodes = [...nodes].sort((a, b) => {
    const diff = (pageRank.get(b.id) || 0) - (pageRank.get(a.id) || 0)
    if (Math.abs(diff) > 1e-6) return diff
    return a.id.localeCompare(b.id)
  })

  const labels = new Map<string, string>()
  for (const n of sortedNodes) {
    labels.set(n.id, n.id)
  }

  for (let iter = 0; iter < maxIterations; iter++) {
    let changed = false
    for (const n of sortedNodes) {
      const neighbors = adjacency.get(n.id)
      if (!neighbors || neighbors.size === 0) continue

      const freq = new Map<string, number>()
      for (const nb of neighbors) {
        const lbl = labels.get(nb)
        if (!lbl) continue
        const weight = 1 + (pageRank.get(nb) || 0) * 0.5
        freq.set(lbl, (freq.get(lbl) || 0) + weight)
      }

      let bestLabel = labels.get(n.id)!
      let bestScore = -1
      for (const [lbl, score] of freq) {
        if (score > bestScore || (score === bestScore && lbl < bestLabel)) {
          bestScore = score
          bestLabel = lbl
        }
      }
      if (bestLabel !== labels.get(n.id)) {
        labels.set(n.id, bestLabel)
        changed = true
      }
    }
    if (!changed) break
  }

  // Group nodes by raw label, then compact cluster IDs ordered by size descending
  const rawGroups = new Map<string, GraphNode[]>()
  for (const n of nodes) {
    const lbl = labels.get(n.id) || n.id
    if (!rawGroups.has(lbl)) rawGroups.set(lbl, [])
    rawGroups.get(lbl)!.push(n)
  }

  const orderedGroups = [...rawGroups.values()].sort((a, b) => b.length - a.length)

  orderedGroups.forEach((groupNodes, idx) => {
    const palette = CLUSTER_PALETTE[idx % CLUSTER_PALETTE.length]
    const nodeIds: string[] = []
    let bestNode = groupNodes[0]
    let bestRank = -1
    const folderCounts = new Map<string, number>()
    const tagCounts = new Map<string, number>()

    for (const gn of groupNodes) {
      nodeToCluster.set(gn.id, idx)
      nodeIds.push(gn.id)
      const rank = (pageRank.get(gn.id) || 0) + (gn.linkCount || 0) * 0.1
      if (rank > bestRank && gn.group !== 'ghost' && gn.group !== 'tag') {
        bestRank = rank
        bestNode = gn
      }
      if (gn.folder && typeof gn.folder === 'string') {
        const topFolder = gn.folder.split('/')[0].trim()
        if (topFolder) folderCounts.set(topFolder, (folderCounts.get(topFolder) || 0) + 1)
      }
      if (gn.primaryTag) {
        tagCounts.set(gn.primaryTag, (tagCounts.get(gn.primaryTag) || 0) + 1)
      }
    }

    // Pick a clean cluster title: dominant tag/folder if >=50% share it, else top hub title
    let clusterLabel = (bestNode?.title || bestNode?.name || bestNode?.id || `Cluster ${idx + 1}`).replace(
      /[*"']/g,
      ''
    )
    let topFolder = ''
    let topFolderCount = 0
    for (const [f, c] of folderCounts) {
      if (c > topFolderCount) {
        topFolder = f
        topFolderCount = c
      }
    }
    if (topFolder && topFolderCount >= Math.max(2, Math.ceil(groupNodes.length * 0.55))) {
      clusterLabel = topFolder
    } else {
      let topTag = ''
      let topTagCount = 0
      for (const [t, c] of tagCounts) {
        if (c > topTagCount) {
          topTag = t
          topTagCount = c
        }
      }
      if (topTag && topTagCount >= Math.max(2, Math.ceil(groupNodes.length * 0.55))) {
        clusterLabel = `#${topTag}`
      }
    }

    clusters.set(idx, {
      id: idx,
      label: clusterLabel,
      color: palette.hex,
      rgb: palette.rgb,
      nodeIds,
      centroidX: 0,
      centroidY: 0
    })
  })

  return { nodeToCluster, clusters }
}

/**
 * Andrew's Monotone Chain 2D Convex Hull in O(k log k).
 */
export function computeConvexHull2D(points: Array<[number, number]>): Array<[number, number]> {
  if (points.length <= 2) return points
  const sorted = [...points].sort((a, b) => (a[0] === b[0] ? a[1] - b[1] : a[0] - b[0]))

  const cross = (o: [number, number], a: [number, number], b: [number, number]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

  const lower: Array<[number, number]> = []
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop()
    }
    lower.push(p)
  }

  const upper: Array<[number, number]> = []
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i]
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop()
    }
    upper.push(p)
  }

  upper.pop()
  lower.pop()
  return lower.concat(upper)
}

/**
 * Computes padded convex hull territories for clusters with >= 3 positioned nodes.
 */
export function computeClusterHulls(
  nodes: GraphNode[],
  clusters: Map<number, ClusterInfo>,
  padding = 26
): ClusterHull[] {
  const byCluster = new Map<number, Array<[number, number]>>()
  for (const n of nodes) {
    const cid = n.clusterId
    if (typeof cid !== 'number') continue
    if (typeof n.x !== 'number' || typeof n.y !== 'number' || Number.isNaN(n.x) || Number.isNaN(n.y)) {
      continue
    }
    if (!byCluster.has(cid)) byCluster.set(cid, [])
    byCluster.get(cid)!.push([n.x, n.y])
  }

  const hulls: ClusterHull[] = []
  for (const [cid, pts] of byCluster) {
    if (pts.length < 3) continue
    const info = clusters.get(cid)
    if (!info) continue

    let cx = 0
    let cy = 0
    for (const [x, y] of pts) {
      cx += x
      cy += y
    }
    cx /= pts.length
    cy /= pts.length

    const rawHull = computeConvexHull2D(pts)
    if (rawHull.length < 3) continue

    const paddedHull: Array<[number, number]> = rawHull.map(([x, y]) => {
      const dx = x - cx
      const dy = y - cy
      const len = Math.hypot(dx, dy) || 1
      return [x + (dx / len) * padding, y + (dy / len) * padding]
    })

    hulls.push({
      clusterId: cid,
      label: info.label,
      color: info.color,
      rgb: info.rgb,
      points: paddedHull,
      centroidX: cx,
      centroidY: cy,
      nodeCount: pts.length
    })
  }

  return hulls
}

/**
 * BFS N-hop neighborhood from a focal node. Returns Map<nodeId, hopDistance>.
 */
export function computeNHopNeighborhood(
  startId: string,
  adjacency: Map<string, Set<string>>,
  maxHops = 1
): Map<string, number> {
  const visited = new Map<string, number>()
  if (!startId) return visited

  visited.set(startId, 0)
  const queue: Array<[string, number]> = [[startId, 0]]
  let head = 0

  while (head < queue.length) {
    const [curr, depth] = queue[head++]
    if (depth >= maxHops) continue
    const neighbors = adjacency.get(curr)
    if (!neighbors) continue
    for (const nb of neighbors) {
      if (!visited.has(nb)) {
        visited.set(nb, depth + 1)
        queue.push([nb, depth + 1])
      }
    }
  }

  return visited
}

/**
 * BFS shortest conceptual path between any two notes in O(V + E).
 */
export function findShortestPath(
  startId: string,
  endId: string,
  adjacency: Map<string, Set<string>>
): ShortestPathResult | null {
  if (!startId || !endId) return null
  if (startId === endId) {
    return {
      orderedPath: [startId],
      nodeIds: new Set([startId]),
      edgeKeys: new Set()
    }
  }

  const visited = new Set<string>([startId])
  const parent = new Map<string, string>()
  const queue: string[] = [startId]
  let head = 0
  let found = false

  while (head < queue.length) {
    const curr = queue[head++]
    const neighbors = adjacency.get(curr)
    if (!neighbors) continue
    for (const nb of neighbors) {
      if (visited.has(nb)) continue
      visited.add(nb)
      parent.set(nb, curr)
      if (nb === endId) {
        found = true
        break
      }
      queue.push(nb)
    }
    if (found) break
  }

  if (!found) return null

  const orderedPath: string[] = []
  let cur: string | undefined = endId
  while (cur) {
    orderedPath.push(cur)
    cur = parent.get(cur)
  }
  orderedPath.reverse()

  const nodeIds = new Set(orderedPath)
  const edgeKeys = new Set<string>()
  for (let i = 0; i < orderedPath.length - 1; i++) {
    edgeKeys.add(makeUndirectedEdgeKey(orderedPath[i], orderedPath[i + 1]))
  }

  return { orderedPath, nodeIds, edgeKeys }
}

/**
 * Computes min/max timestamp range across notes for the Time-Travel Scrubber.
 */
export function computeTimelineBounds(nodes: GraphNode[]): TimelineBounds {
  let minTime = Infinity
  let maxTime = -Infinity
  for (const n of nodes) {
    const ts = typeof n.timestamp === 'number' && n.timestamp > 0 ? n.timestamp : null
    if (ts !== null) {
      if (ts < minTime) minTime = ts
      if (ts > maxTime) maxTime = ts
    }
  }
  if (!Number.isFinite(minTime) || !Number.isFinite(maxTime)) {
    const now = Date.now()
    return { minTime: now - 86400000, maxTime: now, hasRange: false }
  }
  return {
    minTime,
    maxTime,
    hasRange: maxTime - minTime > 1000
  }
}

/**
 * Strips basic Markdown syntax for clean 2-line hover preview excerpts.
 */
export function extractNoteExcerpt(rawContent?: string, maxLen = 150): string {
  if (!rawContent || typeof rawContent !== 'string') return ''
  const stripped = rawContent
    .replace(/^---[\s\S]*?---\s*/m, '') // strip frontmatter
    .replace(/```[\s\S]*?```/g, ' ') // strip code fences
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '') // strip images
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, a, b) => b || a) // unwrap wikilinks
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1') // unwrap markdown links
    .replace(/[#>*_`~=-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  if (stripped.length <= maxLen) return stripped
  return `${stripped.slice(0, maxLen).trimEnd()}…`
}
