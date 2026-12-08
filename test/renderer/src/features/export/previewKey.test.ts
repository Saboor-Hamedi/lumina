import { describe, it, expect } from 'vitest'
import { makePreviewKey } from '../../../../../src/renderer/src/features/export/previewKey'

describe('makePreviewKey', () => {
  it('is deterministic for identical parts', () => {
    expect(makePreviewKey(['note.md', 42, true])).toBe(makePreviewKey(['note.md', 42, true]))
    expect(makePreviewKey([])).toBe(makePreviewKey([]))
  })

  it('produces different keys for different parts', () => {
    expect(makePreviewKey(['a'])).not.toBe(makePreviewKey(['b']))
    expect(makePreviewKey(['note.md', 1])).not.toBe(makePreviewKey(['note.md', 2]))
  })

  it('is sensitive to part order', () => {
    expect(makePreviewKey(['a', 'b'])).not.toBe(makePreviewKey(['b', 'a']))
  })

  it('treats undefined parts the same as empty strings', () => {
    expect(makePreviewKey(['a', undefined])).toBe(makePreviewKey(['a', '']))
    expect(makePreviewKey([undefined])).toBe(makePreviewKey(['']))
  })

  it('separates parts so ab+c does not collide with a+bc', () => {
    expect(makePreviewKey(['ab', 'c'])).not.toBe(makePreviewKey(['a', 'bc']))
  })

  it('returns a short non-empty base-36 string', () => {
    const key = makePreviewKey(['some/path/note.md', 123456, false])
    expect(typeof key).toBe('string')
    expect(key.length).toBeGreaterThan(0)
    expect(key.length).toBeLessThanOrEqual(7) // 32-bit hash in base 36
    expect(key).toMatch(/^[0-9a-z]+$/)
  })
})
