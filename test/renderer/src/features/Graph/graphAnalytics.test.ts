import { describe, it, expect } from 'vitest'
import {
  computeAdjacency,
  computeClusterHulls,
  computeConvexHull2D,
  computeNHopNeighborhood,
  computePageRank,
  computeTimelineBounds,
  detectCommunities,
  extractNoteExcerpt,
  findShortestPath,
  makeUndirectedEdgeKey
} from '../../../../../src/renderer/src/features/graph/utils/graphAnalytics'
import { getNodeColor } from '../../../../../src/renderer/src/features/graph/graphs'

describe('graphAnalytics', () => {
  const nodes = [
    { id: 'Hub', title: 'Hub', folder: 'Core', timestamp: 1000, x: 0, y: 0 },
    { id: 'A', title: 'A', folder: 'Core', timestamp: 2000, x: 50, y: 0 },
    { id: 'B', title: 'B', folder: 'Core', timestamp: 3000, x: 25, y: 50 },
    { id: 'Bridge', title: 'Bridge', folder: 'Other', timestamp: 4000, x: 150, y: 0 },
    { id: 'Leaf', title: 'Leaf', folder: 'Other', timestamp: 5000, x: 220, y: 20 }
  ]

  const links = [
    { source: 'Hub', target: 'A' },
    { source: 'Hub', target: 'B' },
    { source: 'A', target: 'B' },
    { source: 'Hub', target: 'Bridge' },
    { source: 'Bridge', target: 'Leaf' }
  ]

  it('builds undirected adjacency in O(V + E)', () => {
    const adj = computeAdjacency(nodes, links)
    expect(adj.get('Hub')?.has('A')).toBe(true)
    expect(adj.get('A')?.has('Hub')).toBe(true)
    expect(adj.get('Leaf')?.has('Bridge')).toBe(true)
    expect(adj.get('Leaf')?.has('Hub')).toBe(false)
  })

  it('ranks conceptual hubs highest via normalized PageRank', () => {
    const adj = computeAdjacency(nodes, links)
    const pr = computePageRank(nodes, adj)
    expect(pr.get('Hub')!).toBeGreaterThan(pr.get('Leaf')!)
    for (const score of pr.values()) {
      expect(score).toBeGreaterThanOrEqual(0)
      expect(score).toBeLessThanOrEqual(1)
    }
  })

  it('detects communities and builds convex hull territories', () => {
    const adj = computeAdjacency(nodes, links)
    const pr = computePageRank(nodes, adj)
    const { nodeToCluster, clusters } = detectCommunities(nodes, adj, pr)

    expect(clusters.size).toBeGreaterThan(0)
    const enriched = nodes.map((n) => ({
      ...n,
      clusterId: nodeToCluster.get(n.id) ?? 0
    }))

    const hulls = computeClusterHulls(enriched, clusters, 20)
    expect(hulls.length).toBeGreaterThan(0)
    expect(hulls[0].points.length).toBeGreaterThanOrEqual(3)
  })

  it('computes 2D convex hull cleanly', () => {
    const hull = computeConvexHull2D([
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
      [5, 5] // interior point should be excluded
    ])
    expect(hull.length).toBe(4)
  })

  it('computes N-hop neighborhoods accurately', () => {
    const adj = computeAdjacency(nodes, links)
    const oneHop = computeNHopNeighborhood('Hub', adj, 1)
    expect(oneHop.get('Hub')).toBe(0)
    expect(oneHop.get('Bridge')).toBe(1)
    expect(oneHop.has('Leaf')).toBe(false)

    const twoHop = computeNHopNeighborhood('Hub', adj, 2)
    expect(twoHop.get('Leaf')).toBe(2)
  })

  it('finds shortest conceptual path and undirected edge keys', () => {
    const adj = computeAdjacency(nodes, links)
    const result = findShortestPath('A', 'Leaf', adj)
    expect(result).not.toBeNull()
    expect(result!.orderedPath).toEqual(['A', 'Hub', 'Bridge', 'Leaf'])
    expect(result!.edgeKeys.has(makeUndirectedEdgeKey('Hub', 'Bridge'))).toBe(true)
    expect(result!.edgeKeys.has(makeUndirectedEdgeKey('Bridge', 'Leaf'))).toBe(true)
  })

  it('computes timeline bounds and strips Markdown excerpts', () => {
    const bounds = computeTimelineBounds(nodes)
    expect(bounds.minTime).toBe(1000)
    expect(bounds.maxTime).toBe(5000)
    expect(bounds.hasRange).toBe(true)

    const excerpt = extractNoteExcerpt('---\ntitle: Test\n---\n# Heading\nSee [[Other Note|Alias]] and **bold** text.')
    expect(excerpt).toBe('Heading See Alias and bold text.')
  })

  it('supports color-by modes in getNodeColor without breaking default mode', () => {
    const n = { id: 'Hub', folder: 'Core', clusterColor: '#60a5fa', ageFactor: 0.1, pageRank: 0.9 }
    expect(getNodeColor(n, undefined, '#40bafa', 'default')).toBe('#40bafa')
    expect(getNodeColor(n, undefined, '#40bafa', 'cluster')).toBe('#60a5fa')
    expect(getNodeColor(n, undefined, '#40bafa', 'folder')).toMatch(/^hsl\(/)
    expect(getNodeColor(n, undefined, '#40bafa', 'recency')).toMatch(/^hsl\(/)
    expect(getNodeColor(n, undefined, '#40bafa', 'centrality')).toMatch(/^hsl\(/)
  })
})
