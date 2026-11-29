import { describe, it, expect } from 'vitest'
import { createUntitledSnippet, type SnippetItem } from '../../../../../src/renderer/src/features/Breadcrumbs/utils/breadcrumbUtils'

describe('createUntitledSnippet (multiple Untitled notes)', () => {
  it('generates sequential unique names, IDs, and relativePaths in the same folder', () => {
    const notes: SnippetItem[] = []

    const first = createUntitledSnippet('', notes)
    notes.push(first)
    const second = createUntitledSnippet('', notes)
    notes.push(second)
    const third = createUntitledSnippet('', notes)
    notes.push(third)

    expect([first.title, second.title, third.title]).toEqual(['Untitled', 'Untitled 1', 'Untitled 2'])
    expect([first.fileName, second.fileName, third.fileName]).toEqual([
      'Untitled.md',
      'Untitled 1.md',
      'Untitled 2.md'
    ])
    expect([(first as any).relativePath, (second as any).relativePath, (third as any).relativePath]).toEqual([
      'Untitled.md',
      'Untitled 1.md',
      'Untitled 2.md'
    ])
    expect(new Set([first.id, second.id, third.id]).size).toBe(3)
  })

  it('scopes Untitled collisions per folder so separate folders do not collide or skip names', () => {
    const notes: SnippetItem[] = [
      { id: 'a1', title: 'Untitled', fileName: 'Untitled.md', folderId: 'FolderA' }
    ]

    const inFolderB = createUntitledSnippet('FolderB', notes)
    expect(inFolderB.title).toBe('Untitled')
    expect((inFolderB as any).relativePath).toBe('FolderB/Untitled.md')

    const secondInFolderA = createUntitledSnippet('FolderA', notes)
    expect(secondInFolderA.title).toBe('Untitled 1')
    expect((secondInFolderA as any).relativePath).toBe('FolderA/Untitled 1.md')
  })
})
