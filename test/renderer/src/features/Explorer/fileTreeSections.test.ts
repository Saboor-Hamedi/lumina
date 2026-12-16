import { describe, it, expect } from 'vitest'
import { renderHook } from '@testing-library/react'
import {
  useFileTree,
  getSnippetSection,
  type ExplorerSectionId,
  type Snippet
} from '../../../../../src/renderer/src/features/Explorer/hooks/FileTree'

describe('FileTree section partitioning (Notes / Canvases / PDFs)', () => {
  const sampleSnippets: Snippet[] = [
    { id: 'note-1', title: 'Welcome', type: 'snippet', fileName: 'Welcome.md', folderId: '' },
    {
      id: 'note-2',
      title: 'Subnote',
      type: 'snippet',
      fileName: 'Subnote.md',
      folderId: 'Projects'
    },
    {
      id: 'canvas-1',
      title: 'Architecture',
      type: 'canvas',
      fileName: 'Architecture.canvas',
      folderId: 'Projects'
    },
    {
      id: 'pdf-abc123',
      title: 'Attention Paper',
      type: 'pdf',
      language: 'pdf',
      ext: '.pdf',
      fileName: 'Attention Paper.pdf',
      folderId: 'Papers'
    },
    {
      id: 'legacy-pdf',
      title: 'Syllabus.pdf',
      fileName: 'Syllabus.pdf',
      folderId: ''
    }
  ]

  it('classifies notes, canvases, and all pdf variants accurately', () => {
    expect(getSnippetSection(sampleSnippets[0])).toBe('notes')
    expect(getSnippetSection(sampleSnippets[2])).toBe('canvases')
    expect(getSnippetSection(sampleSnippets[3])).toBe('pdfs')
    expect(getSnippetSection(sampleSnippets[4])).toBe('pdfs')
  })

  it('partitions notes, canvases, and pdfs into independent sections without duplication', () => {
    const { result } = renderHook(() =>
      useFileTree({
        allSnippets: sampleSnippets,
        folders: ['Projects', 'Papers'],
        activeTab: 'all',
        query: '',
        expandedFolders: new Set(['Projects', 'Papers']),
        collapsedSections: new Set(),
        creating: null,
        collapsedDuringSearch: new Set()
      })
    )

    const flat = result.current
    const sections = flat.filter((item) => item.type === 'section')
    expect(sections.map((s) => ({ id: s.id, count: s.count }))).toEqual([
      { id: 'notes', count: 2 },
      { id: 'canvases', count: 1 },
      { id: 'pdfs', count: 2 }
    ])

    // Every file appears exactly once across the entire flatTree
    const fileIds = flat
      .filter((item) => item.type === 'file')
      .map((item) => (item.type === 'file' ? item.snippet.id : ''))
    expect(fileIds).toEqual(['note-2', 'note-1', 'canvas-1', 'pdf-abc123', 'legacy-pdf'])
  })

  it('collapses each section independently without affecting other sections', () => {
    const collapsed = new Set<ExplorerSectionId>(['notes', 'pdfs'])
    const { result } = renderHook(() =>
      useFileTree({
        allSnippets: sampleSnippets,
        folders: ['Projects'],
        activeTab: 'all',
        query: '',
        expandedFolders: new Set(['Projects']),
        collapsedSections: collapsed,
        creating: null,
        collapsedDuringSearch: new Set()
      })
    )

    const flat = result.current
    // Only the Canvases section's file should be visible while all 3 section headers remain
    const visibleFiles = flat.filter((item) => item.type === 'file')
    expect(visibleFiles).toHaveLength(1)
    expect(visibleFiles[0].type === 'file' && visibleFiles[0].snippet.id).toBe('canvas-1')
  })
})
