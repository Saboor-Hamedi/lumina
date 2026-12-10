import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const { searchPdfIndexMock } = vi.hoisted(() => ({
  searchPdfIndexMock: vi.fn(async () => [] as any[])
}))

vi.mock('../../../../../../../src/renderer/src/features/media/pdf', () => ({
  searchPdfIndex: searchPdfIndexMock
}))

import {
  retrieveWorkspaceRAG,
  truncateForContext,
  sanitizeSafeSettings
} from '../../../../../../../src/renderer/src/features/AI/services/prompt/contextRetriever'

type Api = Record<string, unknown>
const originalApi = (window as unknown as { api?: Api }).api

beforeEach(() => {
  searchPdfIndexMock.mockReset()
  searchPdfIndexMock.mockResolvedValue([])
  ;(window as unknown as { api?: Api }).api = { ...(originalApi as Api) }
  delete ((window as unknown as { api: Api }).api).searchWorkspace
})

afterEach(() => {
  ;(window as unknown as { api?: Api }).api = originalApi
  vi.restoreAllMocks()
})

describe('truncateForContext', () => {
  it('returns empty string for missing or non-string input', () => {
    expect(truncateForContext()).toBe('')
    expect(truncateForContext(undefined)).toBe('')
    expect(truncateForContext(42 as never)).toBe('')
  })

  it('passes through text within the limit', () => {
    expect(truncateForContext('hello', 10)).toBe('hello')
    expect(truncateForContext('12345', 5)).toBe('12345')
  })

  it('truncates and annotates with the original length', () => {
    const out = truncateForContext('x'.repeat(20), 5)
    expect(out).toBe(
      'xxxxx\n\n*(Content truncated for performance: showing first 5 of 20 characters)*'
    )
  })

  it('defaults to a 25000 character limit', () => {
    expect(truncateForContext('y'.repeat(25_000))).toHaveLength(25_000)
    expect(truncateForContext('y'.repeat(25_001))).toContain('showing first 25000 of 25001')
  })
})

describe('sanitizeSafeSettings', () => {
  it('returns {} for non-objects', () => {
    expect(sanitizeSafeSettings()).toEqual({})
    expect(sanitizeSafeSettings(null as never)).toEqual({})
    expect(sanitizeSafeSettings('nope' as never)).toEqual({})
  })

  it('keeps plain scalar settings', () => {
    const safe = sanitizeSafeSettings({
      theme: 'Dark',
      fontSize: 14,
      showLineNumbers: true,
      activeModel: null
    })
    expect(safe).toEqual({ theme: 'Dark', fontSize: 14, showLineNumbers: true })
  })

  it('strips keys matching credential patterns', () => {
    const safe = sanitizeSafeSettings({
      deepSeekKey: 'abc',
      apiToken: 'abc',
      clientSecret: 'abc',
      passwordHash: 'abc',
      authHeader: 'abc',
      credentialId: 'abc',
      googleUserEmail: 'abc',
      theme: 'Dark'
    })
    expect(safe).toEqual({ theme: 'Dark' })
  })

  it('strips secret-looking string values', () => {
    const safe = sanitizeSafeSettings({
      encValue: 'enc:abcdef',
      bearer: 'Bearer xyz',
      skKey2: 'sk-live-123',
      longToken: 'aB3+/=_-'.repeat(10),
      normal: 'hello there this is a normal sentence with spaces inside it ok'
    })
    expect(safe).toEqual({
      normal: 'hello there this is a normal sentence with spaces inside it ok'
    })
  })

  it('drops non-scalar values (objects/arrays/null)', () => {
    const safe = sanitizeSafeSettings({
      sidebar: { width: 200 },
      tags: ['a'],
      nothing: null,
      theme: 'Dark'
    })
    expect(safe).toEqual({ theme: 'Dark' })
  })
})

describe('retrieveWorkspaceRAG', () => {
  const setSearchWorkspace = (impl: ReturnType<typeof vi.fn>) => {
    ;(window as unknown as { api: Api }).api.searchWorkspace = impl
  }

  it('returns defaults when no search API is available', async () => {
    const res = await retrieveWorkspaceRAG('what is lumina?')
    expect(res.vaultContext).toEqual([])
    expect(res.vaultAccessNote).toBe('Synthesizing from general knowledge and active context.')
  })

  it('does not search for empty messages', async () => {
    const search = vi.fn(async () => [])
    setSearchWorkspace(search)
    const res = await retrieveWorkspaceRAG('   ')
    expect(search).not.toHaveBeenCalled()
    expect(searchPdfIndexMock).not.toHaveBeenCalled()
    expect(res.vaultContext).toEqual([])
  })

  it('filters low-score chunks and maps file/text/score', async () => {
    setSearchWorkspace(
      vi.fn(async () => [
        {
          finalScore: 0.9,
          text: '  relevant chunk  ',
          metadata: { fileName: 'Note.md' }
        },
        { finalScore: 0.1, text: 'noise', metadata: { fileName: 'Noise.md' } },
        { score: 0.5, text: 'fallback score chunk', metadata: {} }
      ])
    )
    const res = await retrieveWorkspaceRAG('query')
    expect(res.vaultContext).toEqual([
      { file: 'Note.md', text: 'relevant chunk', score: 0.9 },
      { file: 'Unknown', text: 'fallback score chunk', score: 0 }
    ])
    expect(res.vaultAccessNote).toBe('Retrieved relevant context from workspace.')
  })

  it('uses the adaptive threshold and truncates very long queries', async () => {
    const search = vi.fn(async (_query: string, _options?: unknown) => [] as any[])
    setSearchWorkspace(search)
    await retrieveWorkspaceRAG('short')
    expect(search).toHaveBeenCalledWith('short', { threshold: 0.3, limit: 6, rerank: true })

    search.mockClear()
    await retrieveWorkspaceRAG('x'.repeat(300))
    expect(search.mock.calls[0][0]).toHaveLength(250)
    expect(search.mock.calls[0][1]).toEqual({ threshold: 0.35, limit: 6, rerank: true })
  })

  it('falls back to searchVault when searchWorkspace is unavailable', async () => {
    const searchVault = vi.fn(async () => [
      { finalScore: 0.8, text: 'hit', metadata: { fileName: 'A.md' } }
    ])
    ;(window as unknown as { api: Api }).api.searchVault = searchVault
    const res = await retrieveWorkspaceRAG('query')
    expect(searchVault).toHaveBeenCalled()
    expect(res.vaultContext[0].file).toBe('A.md')
  })

  it('merges PDF hits with page citations and a floored score', async () => {
    setSearchWorkspace(vi.fn(async () => []))
    searchPdfIndexMock.mockResolvedValue([
      { title: 'Paper', pageNumber: 4, content: ' pdf body ', score: 0.01 },
      { title: 'Paper', pageNumber: 9, content: 'second', score: 0.9 }
    ])
    const res = await retrieveWorkspaceRAG('query')
    expect(res.vaultContext).toEqual([
      { file: 'Paper.pdf (p. 4)', text: 'pdf body', score: 0.5 },
      { file: 'Paper.pdf (p. 9)', text: 'second', score: 18 }
    ])
    expect(res.vaultAccessNote).toBe('Retrieved relevant context from workspace notes and PDFs.')
  })

  it('survives a throwing search backend', async () => {
    setSearchWorkspace(
      vi.fn(async () => {
        throw new Error('ipc down')
      })
    )
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const res = await retrieveWorkspaceRAG('query')
    expect(res.vaultContext).toEqual([])
    expect(res.vaultAccessNote).toBe('Synthesizing from general knowledge and active context.')
    expect(warn).toHaveBeenCalled()
  })
})
