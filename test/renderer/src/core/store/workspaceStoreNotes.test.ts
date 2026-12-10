import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createWorkspaceNotesSlice } from '../../../../../src/renderer/src/core/store/workspaceStoreNotes'
import { workspaceRuntime } from '../../../../../src/renderer/src/core/store/workspaceStoreTypes'

type Api = Record<string, unknown>
const originalApi = (window as unknown as { api?: Api }).api

function harness(overrides: Record<string, any> = {}) {
  const state: Record<string, any> = {
    notes: [
      { id: '1', title: 'Alpha', code: 'links [[Beta]]', folderId: 'Docs', createdAt: '2026-01-01T00:00:00.000Z' },
      { id: '2', title: 'Beta', code: 'beta body', createdAt: '2026-01-02T00:00:00.000Z' }
    ],
    snippets: [],
    folders: [] as string[],
    drafts: {} as Record<string, string>,
    dirtyNoteIds: [] as string[],
    folderColors: {} as Record<string, string>,
    selectedNote: null,
    selectedSnippet: null,
    selectedFolder: null,
    clipboard: null,
    isLoading: false,
    searchQuery: '',
    openTabs: ['1', '2'],
    activeTabId: '1',
    pinnedTabIds: [] as string[],
    focusedPane: 'primary',
    panes: { primary: { id: 'primary', tabs: ['1', '2'], activeTabId: '1' } },
    splitTree: { kind: 'leaf', paneId: 'primary' },
    ...overrides
  }
  const set = ((patch: unknown) => {
    const value =
      typeof patch === 'function'
        ? (patch as (s: typeof state) => Record<string, unknown>)(state)
        : (patch as Record<string, unknown>)
    Object.assign(state, value)
  }) as never

  const stubs = {
    setSelectedNote: vi.fn((note: unknown) => {
      state.selectedNote = note
    }),
    saveNote: vi.fn(async () => null),
    deleteNote: vi.fn(async () => {}),
    loadWorkspace: vi.fn(async () => {})
  }
  const get = (() => ({ ...state, ...stubs })) as never
  const slice = createWorkspaceNotesSlice(set, get)
  return { state, slice, stubs }
}

let api: { getSetting: ReturnType<typeof vi.fn>; saveSetting: ReturnType<typeof vi.fn> }

beforeEach(() => {
  api = {
    getSetting: vi.fn(async () => ({})),
    saveSetting: vi.fn(async () => true)
  }
  ;(window as unknown as { api?: Api }).api = { ...(originalApi as Api), ...api }
})

afterEach(() => {
  ;(window as unknown as { api?: Api }).api = originalApi
  vi.restoreAllMocks()
})

describe('workspaceStoreNotes simple setters and aliases', () => {
  it('setNotes mirrors into snippets; folder/clipboard/loading/search setters work', () => {
    const { state, slice } = harness()
    const notes = [{ id: '9', title: 'Nine' }]
    slice.setNotes(notes as never)
    expect(state.notes).toBe(notes)
    expect(state.snippets).toBe(notes)

    slice.setSelectedFolder('Docs')
    expect(state.selectedFolder).toBe('Docs')
    slice.setClipboard({ kind: 'copy' })
    expect(state.clipboard).toEqual({ kind: 'copy' })
    slice.setLoading(true)
    expect(state.isLoading).toBe(true)
    slice.setSearchQuery('alp')
    expect(state.searchQuery).toBe('alp')
  })

  it('legacy aliases delegate to the canonical actions', async () => {
    const { slice, stubs } = harness()
    slice.setSelectedSnippet({ id: '1' } as never)
    expect(stubs.setSelectedNote).toHaveBeenCalledWith({ id: '1' })
    await slice.saveSnippet({ id: '1', title: 'X' })
    expect(stubs.saveNote).toHaveBeenCalledWith({ id: '1', title: 'X' })
    await slice.deleteSnippet('1', true)
    expect(stubs.deleteNote).toHaveBeenCalledWith('1', true)
  })

  it('setDraft accumulates unsaved buffers per note', () => {
    const { state, slice } = harness()
    slice.setDraft('1', 'draft one')
    slice.setDraft('2', 'draft two')
    slice.setDraft('1', 'draft one v2')
    expect(state.drafts).toEqual({ '1': 'draft one v2', '2': 'draft two' })
  })

  it('addFolder registers the path and ancestors, normalizing backslashes', () => {
    const { state, slice } = harness()
    slice.addFolder('Docs\\Sub\\Deep')
    expect(state.folders).toEqual(['Docs', 'Docs/Sub', 'Docs/Sub/Deep'])
    slice.addFolder('Docs')
    slice.addFolder('/Docs/Sub/')
    expect(state.folders).toEqual(['Docs', 'Docs/Sub', 'Docs/Sub/Deep'])
  })

  it('addFolder ignores empty and non-string input', () => {
    const { state, slice } = harness()
    slice.addFolder('')
    slice.addFolder(null as never)
    slice.addFolder('///')
    expect(state.folders).toEqual([])
  })

  it('setDirty adds/removes without duplicates', () => {
    const { state, slice } = harness()
    slice.setDirty('1', true)
    slice.setDirty('1', true)
    slice.setDirty('2', true)
    expect(state.dirtyNoteIds).toEqual(['1', '2'])
    slice.setDirty('1', false)
    expect(state.dirtyNoteIds).toEqual(['2'])
  })

  it('updateNoteSelection updates the note list and the selection only when selected', () => {
    const { state, slice } = harness({ selectedNote: { id: '1', title: 'Alpha' } })
    slice.updateNoteSelection('2', { from: 3, to: 9 })
    expect(state.notes.find((n: any) => n.id === '2').selection).toEqual({ from: 3, to: 9 })
    expect(state.selectedNote).toMatchObject({ id: '1' })
    expect((state.selectedNote as any).selection).toBeUndefined()

    slice.updateNoteSelection('1', { from: 0, to: 4 })
    expect((state.selectedNote as any).selection).toEqual({ from: 0, to: 4 })
  })
})

describe('workspaceStoreNotes folder colors', () => {
  it('setFolderColor merges persisted + current colors and persists', async () => {
    api.getSetting.mockResolvedValue({ Archive: 'red' })
    const { state, slice } = harness({ folderColors: { Docs: 'blue' } })
    await slice.setFolderColor('Research', 'green')
    expect(state.folderColors).toEqual({ Archive: 'red', Docs: 'blue', Research: 'green' })
    expect(api.saveSetting).toHaveBeenCalledWith(
      'folderColors',
      expect.objectContaining({ Research: 'green' })
    )
  })

  it('setFolderColor with null removes the entry', async () => {
    api.getSetting.mockResolvedValue({})
    const { state, slice } = harness({ folderColors: { Docs: 'blue', Keep: 'pink' } })
    await slice.setFolderColor('Docs', null)
    expect(state.folderColors).toEqual({ Keep: 'pink' })
  })

  it('migrateFolderColor rewrites the folder and nested subfolder keys', async () => {
    api.getSetting.mockResolvedValue({ Docs: 'blue', 'Docs/Sub': 'red', Other: 'gray' })
    const { state, slice } = harness()
    await slice.migrateFolderColor('Docs', 'Archive')
    expect(state.folderColors).toEqual({
      Archive: 'blue',
      'Archive/Sub': 'red',
      Other: 'gray'
    })
  })

  it('migrateFolderColor is a no-op for same/empty ids or when nothing matches', async () => {
    api.getSetting.mockResolvedValue({ Docs: 'blue' })
    const { slice } = harness()
    await slice.migrateFolderColor('Docs', 'Docs')
    expect(api.getSetting).not.toHaveBeenCalled()
    await slice.migrateFolderColor('Missing', 'Elsewhere')
    expect(api.saveSetting).not.toHaveBeenCalled()
  })
})

describe('workspaceStoreNotes.saveNote', () => {
  it('rejects notes without an id', async () => {
    const { slice } = harness()
    await expect(slice.saveNote({} as never)).rejects.toThrow('Note ID is required')
    await expect(slice.saveNote(null as never)).rejects.toThrow('Note is required')
  })

  it('ignores saves for recently deleted notes', async () => {
    const saveNote = vi.fn(async (n: unknown) => n)
    ;(window as unknown as { api: Api }).api.saveNote = saveNote
    workspaceRuntime.recentlyDeletedIds.add('1')
    try {
      const { slice } = harness()
      expect(await slice.saveNote({ id: '1', title: 'Alpha' })).toBeNull()
      expect(saveNote).not.toHaveBeenCalled()
    } finally {
      workspaceRuntime.recentlyDeletedIds.delete('1')
    }
  })

  it('appends new notes, clears draft/dirty flags and registers folders', async () => {
    const saveNote = vi.fn(async (n: any) => ({ ...n }))
    ;(window as unknown as { api: Api }).api.saveNote = saveNote
    const { state, slice } = harness({
      drafts: { '9': 'unsaved' },
      dirtyNoteIds: ['9']
    })
    const saved = await slice.saveNote({
      id: '9',
      title: 'New',
      code: 'body',
      folderId: 'Docs/Sub'
    })
    expect(saved).toMatchObject({ id: '9', title: 'New' })
    expect(state.notes.map((n: any) => n.id)).toContain('9')
    expect(state.drafts).toEqual({})
    expect(state.dirtyNoteIds).toEqual([])
    expect(state.folders).toEqual(expect.arrayContaining(['Docs', 'Docs/Sub']))
  })

  it('preserves the original createdAt on updates', async () => {
    const saveNote = vi.fn(async (n: any) => ({ ...n, createdAt: '2999-01-01T00:00:00.000Z' }))
    ;(window as unknown as { api: Api }).api.saveNote = saveNote
    const { slice } = harness()
    const saved = await slice.saveNote({ id: '1', title: 'Alpha', code: 'v2' })
    expect(saved!.createdAt).toBe('2026-01-01T00:00:00.000Z')
  })

  it('persists color changes to noteColors settings', async () => {
    api.getSetting.mockResolvedValue({})
    const saveNote = vi.fn(async (n: any) => ({ ...n }))
    ;(window as unknown as { api: Api }).api.saveNote = saveNote
    const { slice } = harness()
    await slice.saveNote({ id: '1', title: 'Alpha', color: 'red' })
    expect(api.saveSetting).toHaveBeenCalledWith('noteColors', { '1': 'red' })
  })

  it('rewrites [[wikilinks]] in other notes when a note is renamed', async () => {
    const saveNote = vi.fn(async (n: any) => ({ ...n }))
    ;(window as unknown as { api: Api }).api.saveNote = saveNote
    const { state, slice } = harness({
      notes: [
        { id: '1', title: 'Alpha', code: 'alpha body' },
        { id: '2', title: 'Beta', code: 'see [[Alpha]] and [[Alpha|the alpha]]' }
      ]
    })
    await slice.saveNote({ id: '1', title: 'Alpha Renamed' })
    const beta = state.notes.find((n: any) => n.id === '2')
    expect(beta.code).toBe('see [[Alpha Renamed]] and [[Alpha Renamed|the alpha]]')
    // the rewritten note is fire-and-forget persisted too
    expect(saveNote.mock.calls.length).toBeGreaterThanOrEqual(2)
  })

  it('falls back to the merged note when the backend returns nothing', async () => {
    const saveNote = vi.fn(async () => null)
    ;(window as unknown as { api: Api }).api.saveNote = saveNote
    const { slice } = harness()
    const saved = await slice.saveNote({ id: '1', title: 'Alpha', code: 'v3' })
    expect(saved).toMatchObject({ id: '1', code: 'v3', createdAt: '2026-01-01T00:00:00.000Z' })
  })
})

describe('workspaceStoreNotes.deleteNote', () => {
  it('rejects a missing id', async () => {
    const { slice } = harness()
    await expect(slice.deleteNote('')).rejects.toThrow('Note ID is required')
  })

  it('aborts when the user declines confirmation', async () => {
    const deleteNote = vi.fn(async () => {})
    const confirmDelete = vi.fn(async () => false)
    ;(window as unknown as { api: Api }).api.deleteNote = deleteNote
    ;(window as unknown as { api: Api }).api.confirmDelete = confirmDelete
    const { state, slice } = harness()
    await slice.deleteNote('1')
    expect(confirmDelete).toHaveBeenCalled()
    expect(deleteNote).not.toHaveBeenCalled()
    expect(state.notes).toHaveLength(2)
  })

  it('removes the note, tabs, drafts and dirty flags and activates a neighbour', async () => {
    const deleteNote = vi.fn(async () => {})
    ;(window as unknown as { api: Api }).api.deleteNote = deleteNote
    const { state, slice } = harness({
      drafts: { '1': 'unsaved' },
      dirtyNoteIds: ['1'],
      selectedNote: { id: '1', title: 'Alpha' }
    })
    await slice.deleteNote('1', true)
    expect(deleteNote).toHaveBeenCalledWith('1')
    expect(state.notes.map((n: any) => n.id)).toEqual(['2'])
    expect(state.openTabs).toEqual(['2'])
    expect(state.activeTabId).toBe('2')
    expect(state.selectedNote).toMatchObject({ id: '2' })
    expect(state.drafts).toEqual({})
    expect(state.dirtyNoteIds).toEqual([])
  })

  it('reloads the workspace and rethrows when the backend delete fails', async () => {
    const deleteNote = vi.fn(async () => {
      throw new Error('disk locked')
    })
    ;(window as unknown as { api: Api }).api.deleteNote = deleteNote
    const { slice, stubs } = harness()
    await expect(slice.deleteNote('1', true)).rejects.toThrow('disk locked')
    expect(stubs.loadWorkspace).toHaveBeenCalledTimes(1)
  })
})
