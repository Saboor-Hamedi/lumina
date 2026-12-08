import { describe, it, expect } from 'vitest'
import {
  clampSplitRatio,
  collectLeafPaneIds,
  splitLeafInTree,
  removeLeafFromTree,
  updateSplitRatioInTree,
  toggleSplitDirectionInTree,
  type SplitTreeNode
} from '../../../../../src/renderer/src/core/store/splitTree'

const leaf = (paneId: string): SplitTreeNode => ({ kind: 'leaf', paneId })

const split = (
  id: string,
  first: SplitTreeNode,
  second: SplitTreeNode,
  direction: 'vertical' | 'horizontal' = 'vertical',
  ratio = 0.5
): SplitTreeNode => ({ kind: 'split', id, direction, ratio, first, second })

describe('clampSplitRatio', () => {
  it('clamps ratios into [0.15, 0.85]', () => {
    expect(clampSplitRatio(0)).toBe(0.15)
    expect(clampSplitRatio(-1)).toBe(0.15)
    expect(clampSplitRatio(1)).toBe(0.85)
    expect(clampSplitRatio(2)).toBe(0.85)
  })

  it('passes through in-range ratios unchanged', () => {
    expect(clampSplitRatio(0.15)).toBe(0.15)
    expect(clampSplitRatio(0.5)).toBe(0.5)
    expect(clampSplitRatio(0.85)).toBe(0.85)
  })
})

describe('collectLeafPaneIds', () => {
  it('returns the single pane for a leaf', () => {
    expect(collectLeafPaneIds(leaf('a'))).toEqual(['a'])
  })

  it('collects leaves left-to-right across nested splits', () => {
    const tree = split('s1', leaf('a'), split('s2', leaf('b'), split('s3', leaf('c'), leaf('d'))))
    expect(collectLeafPaneIds(tree)).toEqual(['a', 'b', 'c', 'd'])
  })
})

describe('splitLeafInTree', () => {
  it('splits a leaf with the new pane after the target by default', () => {
    const tree = splitLeafInTree(leaf('a'), 'a', 'b', 'vertical')
    expect(tree.kind).toBe('split')
    if (tree.kind !== 'split') return
    expect(tree.direction).toBe('vertical')
    expect(tree.ratio).toBe(0.5)
    expect(collectLeafPaneIds(tree)).toEqual(['a', 'b'])
  })

  it('honours position="before" and horizontal direction', () => {
    const tree = splitLeafInTree(leaf('a'), 'a', 'b', 'horizontal', 'before')
    if (tree.kind !== 'split') throw new Error('expected split')
    expect(tree.direction).toBe('horizontal')
    expect(collectLeafPaneIds(tree)).toEqual(['b', 'a'])
  })

  it('splits only the targeted leaf in a nested tree', () => {
    const tree = split('s1', leaf('a'), split('s2', leaf('b'), leaf('c')))
    const next = splitLeafInTree(tree, 'c', 'd', 'vertical')
    expect(collectLeafPaneIds(next)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('never mutates the original tree', () => {
    const tree = split('s1', leaf('a'), leaf('b'))
    splitLeafInTree(tree, 'a', 'x', 'vertical')
    expect(collectLeafPaneIds(tree)).toEqual(['a', 'b'])
  })

  it('returns the same reference when the target pane does not exist', () => {
    const tree = split('s1', leaf('a'), leaf('b'))
    expect(splitLeafInTree(tree, 'missing', 'x', 'vertical')).toBe(tree)
  })

  it('generates unique split ids', () => {
    const first = splitLeafInTree(leaf('a'), 'a', 'b', 'vertical')
    const second = splitLeafInTree(leaf('a'), 'a', 'c', 'vertical')
    if (first.kind !== 'split' || second.kind !== 'split') throw new Error('expected splits')
    expect(first.id).not.toBe(second.id)
  })
})

describe('removeLeafFromTree', () => {
  it('returns null when removing the only leaf', () => {
    expect(removeLeafFromTree(leaf('a'), 'a')).toBeNull()
  })

  it('collapses a split to its remaining sibling', () => {
    const tree = split('s1', leaf('a'), leaf('b'))
    expect(removeLeafFromTree(tree, 'a')).toEqual(leaf('b'))
    expect(removeLeafFromTree(tree, 'b')).toEqual(leaf('a'))
  })

  it('removes a nested leaf and keeps the rest of the tree', () => {
    const tree = split('s1', leaf('a'), split('s2', leaf('b'), leaf('c')))
    const next = removeLeafFromTree(tree, 'b')
    expect(next).not.toBeNull()
    expect(collectLeafPaneIds(next!)).toEqual(['a', 'c'])
  })

  it('returns the same reference when the pane does not exist', () => {
    const tree = split('s1', leaf('a'), leaf('b'))
    expect(removeLeafFromTree(tree, 'missing')).toBe(tree)
    expect(removeLeafFromTree(leaf('a'), 'missing')).toEqual(leaf('a'))
  })
})

describe('updateSplitRatioInTree', () => {
  it('updates and clamps the ratio of the targeted split', () => {
    const tree = split('s1', leaf('a'), leaf('b'))
    const next = updateSplitRatioInTree(tree, 's1', 2)
    if (next.kind !== 'split') throw new Error('expected split')
    expect(next.ratio).toBe(0.85)
    const mid = updateSplitRatioInTree(tree, 's1', 0.3)
    if (mid.kind !== 'split') throw new Error('expected split')
    expect(mid.ratio).toBe(0.3)
  })

  it('updates nested splits by id without touching siblings', () => {
    const tree = split('s1', leaf('a'), split('s2', leaf('b'), leaf('c')), 'vertical', 0.4)
    const next = updateSplitRatioInTree(tree, 's2', 0.7)
    if (next.kind !== 'split' || next.second.kind !== 'split') throw new Error('expected splits')
    expect(next.ratio).toBe(0.4)
    expect(next.second.ratio).toBe(0.7)
  })

  it('returns the same reference for unknown ids and leaves', () => {
    const tree = split('s1', leaf('a'), leaf('b'))
    expect(updateSplitRatioInTree(tree, 'nope', 0.7)).toBe(tree)
    const single = leaf('a')
    expect(updateSplitRatioInTree(single, 's1', 0.7)).toBe(single)
  })
})

describe('toggleSplitDirectionInTree', () => {
  it('toggles the direct parent split of a leaf', () => {
    const tree = split('s1', leaf('a'), leaf('b'), 'vertical')
    const next = toggleSplitDirectionInTree(tree, 'b')
    if (next.kind !== 'split') throw new Error('expected split')
    expect(next.direction).toBe('horizontal')
    expect(toggleSplitDirectionInTree(next, 'a')).toMatchObject({ direction: 'vertical' })
  })

  it('toggles only the innermost containing split for nested panes', () => {
    const tree = split(
      's1',
      split('s2', leaf('a'), leaf('b'), 'vertical'),
      leaf('c'),
      'horizontal'
    )
    const next = toggleSplitDirectionInTree(tree, 'a')
    if (next.kind !== 'split' || next.first.kind !== 'split') throw new Error('expected splits')
    expect(next.direction).toBe('horizontal')
    expect(next.first.direction).toBe('horizontal')
  })

  it('returns the same reference when the pane does not exist', () => {
    const tree = split('s1', leaf('a'), leaf('b'))
    expect(toggleSplitDirectionInTree(tree, 'missing')).toBe(tree)
    const single = leaf('a')
    expect(toggleSplitDirectionInTree(single, 'a')).toBe(single)
  })
})
