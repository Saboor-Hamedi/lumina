import { describe, it, expect } from 'vitest'
import { scoreFuzzy } from '../../../../../src/renderer/src/core/utils/fuzzyScorer'

describe('scoreFuzzy', () => {
  it('returns null for empty query or target', () => {
    expect(scoreFuzzy('hello', '')).toBeNull()
    expect(scoreFuzzy('', 'h')).toBeNull()
    expect(scoreFuzzy('', '')).toBeNull()
  })

  it('returns null when the query is longer than the target', () => {
    expect(scoreFuzzy('hi', 'hello')).toBeNull()
  })

  it('returns null when the query is not a subsequence of the target', () => {
    expect(scoreFuzzy('hello', 'z')).toBeNull()
    expect(scoreFuzzy('hello', 'ol')).toBeNull()
    expect(scoreFuzzy('abcdef', 'az')).toBeNull()
  })

  it('scores an exact (case-insensitive) match with the full range highlighted', () => {
    const result = scoreFuzzy('Rust', 'rust')
    expect(result).not.toBeNull()
    expect(result!.ranges).toEqual([{ start: 0, end: 4 }])
    // exact fast path: 1000 + length bonus for a 4-char target
    expect(result!.score).toBe(1046)
  })

  it('scores a prefix match higher than a scattered subsequence match', () => {
    const prefix = scoreFuzzy('Rustacean', 'rust')
    const scattered = scoreFuzzy('read unsigned stuff', 'rust')
    expect(prefix).not.toBeNull()
    expect(scattered).not.toBeNull()
    expect(prefix!.score).toBeGreaterThan(scattered!.score)
    expect(prefix!.ranges).toEqual([{ start: 0, end: 4 }])
  })

  it('collapses consecutive matched indices into a single range', () => {
    const result = scoreFuzzy('xabcdefy', 'bcd')
    expect(result!.ranges).toEqual([{ start: 2, end: 5 }])
  })

  it('returns separate ranges for non-consecutive matches', () => {
    const result = scoreFuzzy('abcdef', 'ac')
    expect(result!.ranges).toEqual([
      { start: 0, end: 1 },
      { start: 2, end: 3 }
    ])
  })

  it('matches camelCase boundaries', () => {
    const result = scoreFuzzy('HelloWorld', 'hw')
    expect(result!.ranges).toEqual([
      { start: 0, end: 1 },
      { start: 5, end: 6 }
    ])
  })

  it('matches after separators', () => {
    const result = scoreFuzzy('src/core/utils', 'utils')
    expect(result!.ranges).toEqual([{ start: 9, end: 14 }])
  })

  it('rewards word-boundary matches over mid-word matches', () => {
    const boundary = scoreFuzzy('foo-bar', 'b')
    const midWord = scoreFuzzy('foobar', 'b')
    expect(boundary!.score).toBeGreaterThan(midWord!.score)
  })

  it('rewards denser matches over sprawling matches', () => {
    const dense = scoreFuzzy('axxb', 'ab')
    const sprawling = scoreFuzzy(`a${'x'.repeat(40)}b`, 'ab')
    expect(dense!.score).toBeGreaterThan(sprawling!.score)
    expect(dense!.ranges).toEqual([
      { start: 0, end: 1 },
      { start: 3, end: 4 }
    ])
  })

  it('is case-insensitive for matching but rewards exact-case matches', () => {
    const exactCase = scoreFuzzy('ReadMe', 'RM')
    const wrongCase = scoreFuzzy('ReadMe', 'rm')
    expect(exactCase).not.toBeNull()
    expect(wrongCase).not.toBeNull()
    expect(exactCase!.score).toBeGreaterThan(wrongCase!.score)
    expect(exactCase!.ranges).toEqual(wrongCase!.ranges)
  })

  it('always returns ranges that cover exactly the matched characters', () => {
    const result = scoreFuzzy('alpha-betaGamma', 'abg')!
    const covered = result.ranges.reduce((n, r) => n + (r.end - r.start), 0)
    expect(covered).toBe(3)
    for (const range of result.ranges) {
      expect(range.start).toBeLessThan(range.end)
    }
  })
})
