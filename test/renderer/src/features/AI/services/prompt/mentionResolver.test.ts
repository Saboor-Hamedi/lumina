import { describe, it, expect } from 'vitest'
import {
  normalizeTitle,
  editDistance,
  collectWorkspaceFolders,
  getNotesInFolder,
  matchFolderByQuery,
  resolveMentions,
  resolveReferencedFiles
} from '../../../../../../../src/renderer/src/features/AI/services/prompt/mentionResolver'

type Snip = Record<string, unknown> & { id: string; title?: string }

const vault: Snip[] = [
  { id: '1', title: 'Alpha Note', folderId: 'Docs' },
  { id: '2', title: 'Beta', folderId: 'Docs/Sub' },
  { id: '3', title: 'Gamma', folderId: 'Research' },
  { id: '4', title: 'Types of RAG', folderId: 'Research' },
  { id: '5', title: 'Root Note' }
]

describe('normalizeTitle', () => {
  it('lowercases and strips spaces, dashes, underscores and dots', () => {
    expect(normalizeTitle('My-Note_Title')).toBe('mynotetitle')
    expect(normalizeTitle('Types of RAG')).toBe('typesofrag')
    expect(normalizeTitle('a.b c-d_e')).toBe('abcde')
  })

  it('returns empty string for missing input', () => {
    expect(normalizeTitle()).toBe('')
    expect(normalizeTitle(undefined)).toBe('')
  })
})

describe('editDistance', () => {
  it('computes Levenshtein distance', () => {
    expect(editDistance('abc', 'abc')).toBe(0)
    expect(editDistance('', 'abc')).toBe(3)
    expect(editDistance('abc', '')).toBe(3)
    expect(editDistance('kitten', 'sitting')).toBe(3)
    expect(editDistance('enrichment', 'entrichment')).toBe(1)
  })
})

describe('collectWorkspaceFolders', () => {
  it('collects folders and all ancestors from explicit lists and notes', () => {
    const folders = collectWorkspaceFolders(vault, ['Archive/2025'])
    expect(folders).toContain('Docs')
    expect(folders).toContain('Docs/Sub')
    expect(folders).toContain('Research')
    expect(folders).toContain('Archive')
    expect(folders).toContain('Archive/2025')
  })

  it('derives folders from relativePath when folderId is absent', () => {
    const folders = collectWorkspaceFolders([
      { id: 'x', title: 'X', relativePath: 'a/b/X.md' }
    ])
    expect(folders).toEqual(['a', 'a/b'])
  })

  it('normalizes backslashes and de-duplicates', () => {
    const folders = collectWorkspaceFolders(
      [{ id: 'x', title: 'X', folderId: 'Docs\\Sub' }],
      ['Docs', 'Docs/Sub']
    )
    expect(folders.filter((f) => f === 'Docs/Sub')).toHaveLength(1)
  })

  it('returns [] for empty inputs', () => {
    expect(collectWorkspaceFolders()).toEqual([])
    expect(collectWorkspaceFolders([])).toEqual([])
  })
})

describe('getNotesInFolder', () => {
  it('returns direct and nested notes, stamped with fromMentionedFolder', () => {
    const notes = getNotesInFolder('Docs', vault)
    expect(notes.map((n) => n.id)).toEqual(['1', '2'])
    expect(notes[0].fromMentionedFolder).toBe('Docs')
  })

  it('matches by basename against nested paths', () => {
    expect(getNotesInFolder('Sub', vault).map((n) => n.id)).toEqual(['2'])
  })

  it('excludes root notes and returns [] for empty/unknown folders', () => {
    expect(getNotesInFolder('Nowhere', vault)).toEqual([])
    expect(getNotesInFolder('', vault)).toEqual([])
  })
})

describe('matchFolderByQuery', () => {
  const folders = ['Docs', 'Docs/Sub', 'Research', 'Enrichment']

  it('matches exact path and basename', () => {
    expect(matchFolderByQuery('docs/sub', folders)).toBe('Docs/Sub')
    expect(matchFolderByQuery('Research', folders)).toBe('Research')
  })

  it('matches normalized names ignoring spaces and dashes', () => {
    expect(matchFolderByQuery('my research', ['My Research'])).toBe('My Research')
    expect(matchFolderByQuery('my-research', ['My Research'])).toBe('My Research')
  })

  it('matches substrings for queries of 4+ chars', () => {
    expect(matchFolderByQuery('resea', folders)).toBe('Research')
  })

  it('tolerates typos within edit distance 2', () => {
    expect(matchFolderByQuery('enrichmnt', folders)).toBe('Enrichment')
    expect(matchFolderByQuery('entrichment', folders)).toBe('Enrichment')
  })

  it('returns null when nothing matches', () => {
    expect(matchFolderByQuery('zzzzqq', folders)).toBeNull()
    expect(matchFolderByQuery('ab', folders)).toBeNull()
    expect(matchFolderByQuery('', folders)).toBeNull()
  })
})

describe('resolveMentions', () => {
  it('resolves multi-word @note titles longest-first', () => {
    const found = resolveMentions('summarize @Types of RAG please', [], vault, [])
    expect(found.map((f) => f.id)).toContain('4')
  })

  it('expands @folder mentions into all notes in the folder tree', () => {
    const found = resolveMentions('@Docs what is here?', [], vault, [])
    expect(found.map((f) => f.id).sort()).toEqual(['1', '2'])
  })

  it('expands pre-attached folder mentions from the composer UI', () => {
    const found = resolveMentions('look', [{ id: 'folder:Research', isFolder: true } as never], vault, [])
    expect(found.map((f) => f.id).sort()).toEqual(['3', '4'])
  })

  it('passes through pre-attached note mentions once', () => {
    const attached = { id: '5', title: 'Root Note' }
    const found = resolveMentions('look @Root Note', [attached as never], vault, [])
    expect(found.filter((f) => f.id === '5')).toHaveLength(1)
  })

  it('resolves typo single-word folder mentions', () => {
    const found = resolveMentions('@researh stuff', [], vault, [])
    expect(found.map((f) => f.id).sort()).toEqual(['3', '4'])
  })

  it('returns pre-attached mentions even without a message', () => {
    const found = resolveMentions(undefined, [{ id: '1', title: 'Alpha Note' } as never], vault, [])
    expect(found.map((f) => f.id)).toEqual(['1'])
  })

  it('returns [] when there is nothing to resolve', () => {
    expect(resolveMentions('plain text no mentions', [], vault, [])).toEqual([])
    expect(resolveMentions()).toEqual([])
  })
})

describe('resolveReferencedFiles', () => {
  it('expands a folder referenced by name in prose', () => {
    const found = resolveReferencedFiles('read the Research folder please', vault, [], [])
    expect(found.map((f: Snip) => f.id).sort()).toEqual(['3', '4'])
  })

  it('matches individual note titles mentioned in prose', () => {
    const found = resolveReferencedFiles('what does Alpha Note say?', vault, [], [])
    expect(found.map((f: Snip) => f.id)).toEqual(['1'])
  })

  it('excludes already-mentioned notes', () => {
    const found = resolveReferencedFiles('Alpha Note and Gamma', vault, [{ id: '1' } as never], [])
    expect(found.map((f: Snip) => f.id)).toEqual(['3'])
  })

  it('caps individual file matches at 5', () => {
    const many: Snip[] = Array.from({ length: 7 }, (_, i) => ({
      id: String(i + 1),
      title: `Note${i + 1}zz`
    }))
    const message = many.map((n) => n.title).join(' and ')
    const found = resolveReferencedFiles(message, many, [], [])
    expect(found).toHaveLength(5)
  })

  it('returns [] for empty messages', () => {
    expect(resolveReferencedFiles('', vault, [], [])).toEqual([])
    expect(resolveReferencedFiles(undefined, vault, [], [])).toEqual([])
  })
})
