/**
 * spatialIndex.ts
 *
 * Lightweight, zero-dependency spatial hash grid for O(1) average hover/click
 * hit-testing and O(visible) viewport culling across large knowledge graphs.
 */

export interface SpatialNodeLike {
  id: string
  x?: number
  y?: number
  val?: number
  [key: string]: any
}

const HASH_PRIME_X = 73856093
const HASH_PRIME_Y = 19349663

export class GraphSpatialIndex {
  private cellSize: number
  private invCellSize: number
  private buckets = new Map<number, number[]>()
  private nodes: SpatialNodeLike[] = []
  private positions: Float32Array | null = null

  constructor(cellSize = 96) {
    this.cellSize = Math.max(16, cellSize)
    this.invCellSize = 1 / this.cellSize
  }

  private key(cx: number, cy: number): number {
    // Bit-safe integer hash for fast Map lookup without allocating string keys
    return ((cx * HASH_PRIME_X) ^ (cy * HASH_PRIME_Y)) | 0
  }

  /** Rebuilds the spatial grid in O(N) using either flat SoA positions or node objects. */
  rebuild(nodes: SpatialNodeLike[], positions?: Float32Array | null): void {
    this.nodes = nodes
    this.positions = positions && positions.length >= nodes.length * 2 ? positions : null
    this.buckets.clear()

    const count = nodes.length
    if (count === 0) return

    const inv = this.invCellSize
    for (let i = 0; i < count; i++) {
      const x = this.positions ? this.positions[i * 2] : nodes[i].x
      const y = this.positions ? this.positions[i * 2 + 1] : nodes[i].y
      if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) {
        continue
      }
      const cx = Math.floor(x * inv)
      const cy = Math.floor(y * inv)
      const k = this.key(cx, cy)
      let bucket = this.buckets.get(k)
      if (!bucket) {
        bucket = [i]
        this.buckets.set(k, bucket)
      } else {
        bucket.push(i)
      }
    }
  }

  /** Updates a single node's bucket? Fast path falls back to nearest check on rebuild. */
  get nodeCount(): number {
    return this.nodes.length
  }

  /** Returns the closest node index within `maxRadius` of `(x, y)`, or -1 if none. */
  queryPoint(x: number, y: number, maxRadius = 24): number {
    if (this.nodes.length === 0 || !Number.isFinite(x) || !Number.isFinite(y)) return -1

    const r = Math.max(0, maxRadius)
    const inv = this.invCellSize
    const minCX = Math.floor((x - r) * inv)
    const maxCX = Math.floor((x + r) * inv)
    const minCY = Math.floor((y - r) * inv)
    const maxCY = Math.floor((y + r) * inv)

    let bestIdx = -1
    let bestDistSq = r * r

    for (let cx = minCX; cx <= maxCX; cx++) {
      for (let cy = minCY; cy <= maxCY; cy++) {
        const bucket = this.buckets.get(this.key(cx, cy))
        if (!bucket) continue
        for (let b = 0; b < bucket.length; b++) {
          const i = bucket[b]
          const nx = this.positions ? this.positions[i * 2] : this.nodes[i].x
          const ny = this.positions ? this.positions[i * 2 + 1] : this.nodes[i].y
          if (typeof nx !== 'number' || typeof ny !== 'number') continue
          const dx = nx - x
          const dy = ny - y
          const dSq = dx * dx + dy * dy
          if (dSq <= bestDistSq) {
            bestDistSq = dSq
            bestIdx = i
          }
        }
      }
    }

    return bestIdx
  }

  /** Appends all node indices overlapping the world-space AABB into `out`. */
  queryBounds(
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
    out: number[] = []
  ): number[] {
    out.length = 0
    if (this.nodes.length === 0) return out

    const inv = this.invCellSize
    const minCX = Math.floor(minX * inv)
    const maxCX = Math.floor(maxX * inv)
    const minCY = Math.floor(minY * inv)
    const maxCY = Math.floor(maxY * inv)

    // Guard against absurdly huge zoom-out scans
    const spanCells = (maxCX - minCX + 1) * (maxCY - minCY + 1)
    if (spanCells > 4096) {
      for (let i = 0; i < this.nodes.length; i++) out.push(i)
      return out
    }

    for (let cx = minCX; cx <= maxCX; cx++) {
      for (let cy = minCY; cy <= maxCY; cy++) {
        const bucket = this.buckets.get(this.key(cx, cy))
        if (!bucket) continue
        for (let b = 0; b < bucket.length; b++) {
          const i = bucket[b]
          const nx = this.positions ? this.positions[i * 2] : this.nodes[i].x
          const ny = this.positions ? this.positions[i * 2 + 1] : this.nodes[i].y
          if (typeof nx !== 'number' || typeof ny !== 'number') continue
          if (nx >= minX && nx <= maxX && ny >= minY && ny <= maxY) {
            out.push(i)
          }
        }
      }
    }

    return out
  }

  clear(): void {
    this.buckets.clear()
    this.nodes = []
    this.positions = null
  }
}

/**
 * Flat Structure-of-Arrays (SoA) edge buffer eliminating per-frame object lookups,
 * string comparisons, and JS array allocations during batched 2D Canvas rendering.
 */
export const EDGE_FLAG_GHOST = 1

export interface FlatEdgeCache {
  count: number
  srcIndices: Int32Array
  dstIndices: Int32Array
  flags: Uint8Array
}

export function buildFlatEdgeCache(nodes: SpatialNodeLike[], links: any[]): FlatEdgeCache {
  const nodeIdxById = new Map<string, number>()
  for (let i = 0; i < nodes.length; i++) {
    nodeIdxById.set(nodes[i].id, i)
  }

  const count = links.length
  const srcIndices = new Int32Array(count)
  const dstIndices = new Int32Array(count)
  const flags = new Uint8Array(count)

  for (let i = 0; i < count; i++) {
    const link = links[i]
    const s = link.source
    const t = link.target
    const sId = typeof s === 'object' && s !== null ? s.id : s
    const tId = typeof t === 'object' && t !== null ? t.id : t
    const si = nodeIdxById.get(sId)
    const di = nodeIdxById.get(tId)
    srcIndices[i] = si !== undefined ? si : -1
    dstIndices[i] = di !== undefined ? di : -1
    const sGhost = si !== undefined && nodes[si].group === 'ghost'
    const tGhost = di !== undefined && nodes[di].group === 'ghost'
    flags[i] = sGhost || tGhost ? EDGE_FLAG_GHOST : 0
  }

  return { count, srcIndices, dstIndices, flags }
}

/** Reusable grow-only Float32Array segment scratch buffer (4 floats per line segment). */
export class SegmentScratchBuffer {
  data: Float32Array
  length = 0

  constructor(initialSegments = 1024) {
    this.data = new Float32Array(Math.max(16, initialSegments * 4))
  }

  reset(): void {
    this.length = 0
  }

  push(x1: number, y1: number, x2: number, y2: number): void {
    if (this.length + 4 > this.data.length) {
      const grown = new Float32Array(this.data.length * 2)
      grown.set(this.data)
      this.data = grown
    }
    const i = this.length
    this.data[i] = x1
    this.data[i + 1] = y1
    this.data[i + 2] = x2
    this.data[i + 3] = y2
    this.length = i + 4
  }
}
