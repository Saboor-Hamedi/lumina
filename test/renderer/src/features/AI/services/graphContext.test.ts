import { describe, it, expect } from 'vitest'
import { extractGraphContext } from '../../../../../../src/renderer/src/features/AI/services/graphContext'

type Snip = { title?: string; code?: string }

describe('extractGraphContext', () => {
  it('returns empty string for missing inputs', () => {
    expect(extractGraphContext([], [{ title: 'A' }])).toBe('')
    expect(extractGraphContext([{ title: 'A' }], [])).toBe('')
    expect(
      extractGraphContext(null as never, [{ title: 'A' }] as Snip[])
    ).toBe('')
  })

  it('returns empty when the target has no connections', () => {
    const all: Snip[] = [
      { title: 'Alpha', code: 'no links here' },
      { title: 'Beta', code: 'also none' }
    ]
    expect(extractGraphContext([{ title: 'Alpha' }], all)).toBe('')
  })

  it('lists direct forward and back links with canonical casing', () => {
    const all: Snip[] = [
      { title: 'Alpha', code: 'see [[beta]]' },
      { title: 'Beta', code: '' },
      { title: 'Gamma', code: 'links [[ALPHA]]' }
    ]
    const out = extractGraphContext([{ title: 'Alpha' }], all)
    expect(out).toContain('Active Knowledge Graph Topology')
    expect(out).toContain('- **Alpha** directly connects to: [[Beta]], [[Gamma]]')
  })

  it('resolves aliases and heading fragments to the base note', () => {
    const all: Snip[] = [
      { title: 'Alpha', code: 'see [[Beta|the beta note]] and [[Beta#Section]]' },
      { title: 'Beta', code: '' }
    ]
    const out = extractGraphContext([{ title: 'Alpha' }], all)
    expect(out).toContain('[[Beta]]')
    expect(out).not.toContain('the beta note')
    expect(out).not.toContain('#Section')
  })

  it('ignores self-links', () => {
    const all: Snip[] = [{ title: 'Alpha', code: '[[Alpha]] [[alpha]]' }]
    expect(extractGraphContext([{ title: 'Alpha' }], all)).toBe('')
  })

  it('includes unresolved targets using their raw (lowercased) name', () => {
    const all: Snip[] = [{ title: 'Alpha', code: 'see [[Ghost Note]]' }]
    const out = extractGraphContext([{ title: 'Alpha' }], all)
    expect(out).toContain('[[ghost note]]')
  })

  it('adds second-hop connections by default and suppresses them with maxHops=1', () => {
    const all: Snip[] = [
      { title: 'Alpha', code: '[[Beta]]' },
      { title: 'Beta', code: '[[Delta]]' },
      { title: 'Delta', code: '' }
    ]
    const withHops = extractGraphContext([{ title: 'Alpha' }], all)
    expect(withHops).toContain('[[Beta]] connects deeper to: [[Delta]]')

    const oneHop = extractGraphContext([{ title: 'Alpha' }], all, 1)
    expect(oneHop).toContain('directly connects to: [[Beta]]')
    expect(oneHop).not.toContain('connects deeper')
  })

  it('caps the emitted connection lines at maxConnectedNotes', () => {
    const all: Snip[] = [
      { title: 'A', code: '[[B]]' },
      { title: 'B', code: '[[C]]' },
      { title: 'C', code: '[[D]]' },
      { title: 'D', code: '[[E]]' },
      { title: 'E', code: '' }
    ]
    const out = extractGraphContext([{ title: 'A' }, { title: 'B' }, { title: 'C' }], all, 2, 2)
    const lines = out.split('\n').filter((l) => l.includes('connects'))
    expect(lines).toHaveLength(2)
  })

  it('trims whitespace around titles when matching', () => {
    const all: Snip[] = [
      { title: '  Alpha  ', code: '[[Beta]]' },
      { title: 'Beta', code: '' }
    ]
    const out = extractGraphContext([{ title: 'Alpha' }], all)
    expect(out).toContain('directly connects to: [[Beta]]')
  })
})
