import { describe, expect, it } from 'vitest'
import {
  buildFlatEdgeCache,
  EDGE_FLAG_GHOST,
  GraphSpatialIndex,
  SegmentScratchBuffer
} from '../../../../../src/renderer/src/features/graph/utils/spatialIndex'

describe('GraphSpatialIndex', () => {
  it('finds the closest node inside query radius', () => {
    const nodes = [
      { id: 'a', x: 10, y: 10 },
      { id: 'b', x: 25, y: 25 },
      { id: 'c', x: 400, y: 400 }
    ]
    const index = new GraphSpatialIndex(64)
    index.rebuild(nodes)

    expect(index.queryPoint(12, 11, 20)).toBe(0)
    expect(index.queryPoint(24, 24, 20)).toBe(1)
    expect(index.queryPoint(100, 100, 20)).toBe(-1)
  })

  it('supports flat SoA Float32Array positions directly', () => {
    const nodes = [{ id: 'a' }, { id: 'b' }]
    const positions = new Float32Array([50, 60, -120, 80])
    const index = new GraphSpatialIndex(64)
    index.rebuild(nodes, positions)

    expect(index.queryPoint(52, 58, 12)).toBe(0)
    expect(index.queryPoint(-119, 81, 12)).toBe(1)
  })

  it('returns only nodes within viewport bounds', () => {
    const nodes = [
      { id: 'a', x: 0, y: 0 },
      { id: 'b', x: 120, y: 40 },
      { id: 'c', x: 900, y: 900 }
    ]
    const index = new GraphSpatialIndex(64)
    index.rebuild(nodes)

    const visible = index.queryBounds(-10, -10, 150, 100)
    expect(visible.sort()).toEqual([0, 1])
  })
})

describe('buildFlatEdgeCache & SegmentScratchBuffer', () => {
  it('encodes edge endpoint indices and ghost bitflags', () => {
    const nodes = [
      { id: 'n1', group: 'note' },
      { id: 'n2', group: 'note' },
      { id: 'g1', group: 'ghost' }
    ]
    const links = [
      { source: 'n1', target: 'n2' },
      { source: { id: 'n2' }, target: { id: 'g1' } },
      { source: 'missing', target: 'n1' }
    ]
    const cache = buildFlatEdgeCache(nodes, links)

    expect(cache.count).toBe(3)
    expect(Array.from(cache.srcIndices)).toEqual([0, 1, -1])
    expect(Array.from(cache.dstIndices)).toEqual([1, 2, 0])
    expect(cache.flags[0]).toBe(0)
    expect(cache.flags[1]).toBe(EDGE_FLAG_GHOST)
    expect(cache.flags[2]).toBe(0)
  })

  it('grows automatically and resets without reallocating', () => {
    const buf = new SegmentScratchBuffer(4)
    for (let i = 0; i < 10; i++) {
      buf.push(i, i + 1, i + 2, i + 3)
    }
    expect(buf.length).toBe(40)
    const ref = buf.data
    buf.reset()
    expect(buf.length).toBe(0)
    expect(buf.data).toBe(ref)
  })
})
