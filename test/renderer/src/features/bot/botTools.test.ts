import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useWorkspaceStore } from '../../../../../src/renderer/src/core/store/workspaceStore'
import { executeBotTool } from '../../../../../src/renderer/src/features/bot/botTools'

describe('botTools CRUD & diagram creation', () => {
  const saveNote = vi.fn()
  const deleteNote = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    saveNote.mockImplementation(async (n: any) => n)
    deleteNote.mockImplementation(async () => undefined)
    useWorkspaceStore.setState({
      notes: [
        {
          id: 'note-1',
          title: 'Supabase Proxy',
          code: 'initial body',
          folderId: 'Dev',
          language: 'markdown',
          timestamp: 100
        }
      ],
      snippets: [
        {
          id: 'note-1',
          title: 'Supabase Proxy',
          code: 'initial body',
          folderId: 'Dev',
          language: 'markdown',
          timestamp: 100
        }
      ],
      folders: ['Dev', 'Personal'],
      drafts: { 'note-1': 'live draft body' },
      saveNote,
      saveSnippet: saveNote,
      deleteNote
    } as any)
  })

  it('reads live draft content before saved code', async () => {
    const res = JSON.parse(await executeBotTool('read_note', { title: 'Supabase Proxy' }))
    expect(res.ok).toBe(true)
    expect(res.content).toBe('live draft body')
  })

  it('updates and clears a note in both saveNote and live drafts', async () => {
    const upd = JSON.parse(
      await executeBotTool('update_note', { title: 'Supabase Proxy', content: 'updated!' })
    )
    expect(upd.ok).toBe(true)
    expect(saveNote).toHaveBeenCalledWith(expect.objectContaining({ id: 'note-1', code: 'updated!' }))
    expect(useWorkspaceStore.getState().drafts['note-1']).toBe('updated!')

    const clr = JSON.parse(await executeBotTool('clear_note', { title: 'Supabase Proxy' }))
    expect(clr.ok).toBe(true)
    expect(saveNote).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'note-1', code: '' }))
    expect(useWorkspaceStore.getState().drafts['note-1']).toBe('')
  })

  it('creates a native .canvas diagram via buildCanvasSceneFromText', async () => {
    const res = JSON.parse(
      await executeBotTool('create_diagram', {
        title: 'Auth Flow',
        content: 'User -> API -> Database',
        folder: 'Dev'
      })
    )
    expect(res.ok).toBe(true)
    expect(res.fileName).toBe('Auth Flow.canvas')
    expect(res.elements).toBeGreaterThan(0)
    expect(saveNote).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Auth Flow',
        fileName: 'Auth Flow.canvas',
        language: 'canvas',
        type: 'canvas',
        folderId: 'Dev'
      })
    )
  })

  it('renames, moves, and deletes a note cleanly', async () => {
    const ren = JSON.parse(
      await executeBotTool('rename_note', { oldTitle: 'Supabase Proxy', newTitle: 'Edge Proxy' })
    )
    expect(ren.ok).toBe(true)
    expect(saveNote).toHaveBeenCalledWith(expect.objectContaining({ id: 'note-1', title: 'Edge Proxy' }))

    const mv = JSON.parse(
      await executeBotTool('move_note', { title: 'Supabase Proxy', folder: 'Personal' })
    )
    expect(mv.ok).toBe(true)
    expect(saveNote).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'note-1', folderId: 'Personal' })
    )

    const del = JSON.parse(await executeBotTool('delete_note', { title: 'Supabase Proxy' }))
    expect(del.ok).toBe(true)
    expect(deleteNote).toHaveBeenCalledWith('note-1', true)
    expect(useWorkspaceStore.getState().drafts['note-1']).toBeUndefined()
  })
})
