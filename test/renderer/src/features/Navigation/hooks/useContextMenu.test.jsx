import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, renderHook } from '@testing-library/react'
import { useContextMenu } from '../../../../../../src/renderer/src/features/Navigation/hooks/useContextMenu'
import { useWorkspaceStore } from '../../../../../../src/renderer/src/core/store/workspaceStore'
import { useSettingsStore } from '../../../../../../src/renderer/src/core/store/SettingStore'

describe('useContextMenu', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useWorkspaceStore.setState({
      snippets: [],
      clipboard: null,
      folderColors: {}
    })
    useSettingsStore.setState({ settings: {} })
  })

  function setup(callbacks = {}, item = {}, type = 'file') {
    return renderHook(() => useContextMenu({ item, type, callbacks }))
  }

  it('returns file options with expected labels', () => {
    const { result } = setup(
      {},
      { id: '1', title: 'Note', fileName: 'note.md', folderId: null },
      'file'
    )
    const labels = result.current.map((o) => o.label)
    expect(labels).toContain('Open')
    expect(labels).toContain('Rename')
    expect(labels).toContain('Copy')
    expect(labels).toContain('Cut')
    expect(labels).toContain('Paste')
    expect(labels).toContain('Delete')
    expect(labels).toContain('Color')
    expect(labels).toContain('Close')
  })

  it('Open calls window.api.openFile', () => {
    global.window.api = global.window.api || {}
    const openFile = vi.fn()
    global.window.api.openFile = openFile
    const onClose = vi.fn()
    const { result } = setup({ onClose }, { id: '1', fileName: 'n.md' }, 'file')

    result.current.find((o) => o.label === 'Open').onClick()
    expect(openFile).toHaveBeenCalled()
    expect(onClose).toHaveBeenCalled()
  })

  it('Rename calls onRename callback', () => {
    const onRename = vi.fn()
    const onClose = vi.fn()
    const { result } = setup({ onRename, onClose }, { id: '1' }, 'file')

    result.current.find((o) => o.label === 'Rename').onClick()
    expect(onRename).toHaveBeenCalled()
  })

  it('Copy sets clipboard with copy action', () => {
    const item = { id: '1', title: 'Note', fileName: 'n.md' }
    const onClose = vi.fn()
    const { result } = setup({ onClose }, item, 'file')

    result.current.find((o) => o.label === 'Copy').onClick()
    expect(useWorkspaceStore.getState().clipboard).toEqual({ action: 'copy', item })
    expect(onClose).toHaveBeenCalled()
  })

  it('Cut sets clipboard with cut action', () => {
    const item = { id: '1', title: 'Note', fileName: 'n.md' }
    const onClose = vi.fn()
    const { result } = setup({ onClose }, item, 'file')

    result.current.find((o) => o.label === 'Cut').onClick()
    expect(useWorkspaceStore.getState().clipboard).toEqual({ action: 'cut', item })
  })

  it('Paste is disabled when clipboard is empty', () => {
    const { result } = setup({}, {}, 'file')
    expect(result.current.find((o) => o.label === 'Paste').disabled).toBe(true)
  })

  it('Paste copies a snippet into target folder', async () => {
    const item = { id: '1', title: 'Note', fileName: 'n.md', folderId: null }
    useWorkspaceStore.setState({ clipboard: { action: 'copy', item }, snippets: [] })
    const saveSnippet = vi.fn().mockResolvedValue(undefined)
    useWorkspaceStore.setState({ saveSnippet, saveNote: saveSnippet })
    const onClose = vi.fn()

    const { result } = setup({ onClose }, '2', 'folder')
    await result.current.find((o) => o.label === 'Paste').onClick()

    expect(saveSnippet).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Note (Copy)', folderId: '2' })
    )
    expect(onClose).toHaveBeenCalled()
  })

  it('Paste with cut action moves snippet and clears clipboard', async () => {
    const item = { id: '1', title: 'Note', fileName: 'n.md', folderId: null }
    useWorkspaceStore.setState({ clipboard: { action: 'cut', item }, snippets: [] })
    const saveSnippet = vi.fn().mockResolvedValue(undefined)
    useWorkspaceStore.setState({ saveSnippet, saveNote: saveSnippet })
    const onClose = vi.fn()

    const { result } = setup({ onClose }, '2', 'folder')
    await result.current.find((o) => o.label === 'Paste').onClick()

    expect(saveSnippet).toHaveBeenCalledWith(expect.objectContaining({ folderId: '2' }))
    expect(useWorkspaceStore.getState().clipboard).toBeNull()
  })

  it('returns folder options with New Note / New Folder', () => {
    const { result } = setup({}, '2', 'folder')
    const labels = result.current.map((o) => o.label)
    expect(labels).toContain('New Note')
    expect(labels).toContain('New Folder')
    expect(labels).toContain('Rename')
    expect(labels).toContain('Paste')
    expect(labels).toContain('Delete')
    expect(labels).toContain('Color')
  })

  it('returns body options (no item) without Rename/Delete for folder', () => {
    const { result } = setup({}, null, 'folder')
    const labels = result.current.map((o) => o.label)
    expect(labels).not.toContain('Rename')
    expect(labels).not.toContain('Delete')
    expect(labels).not.toContain('Color')
  })

  it('Delete calls onDelete for file', () => {
    const onDelete = vi.fn()
    const onClose = vi.fn()
    const { result } = setup({ onDelete, onClose }, { id: '1' }, 'file')

    result.current.find((o) => o.label === 'Delete').onClick()
    expect(onDelete).toHaveBeenCalled()
    expect(onClose).toHaveBeenCalled()
  })

  it('returns empty array for unknown type', () => {
    const { result } = setup({}, {}, 'unknown')
    expect(result.current).toEqual([])
  })

  it('color submenu renders unified ColorPicker and saves snippet color', () => {
    const item = { id: '1', title: 'Note', fileName: 'n.md', color: null }
    const saveSnippet = vi.fn().mockResolvedValue(undefined)
    useWorkspaceStore.setState({ saveSnippet, saveNote: saveSnippet })
    const { result } = setup({}, item, 'file')

    const colorMenu = result.current.find((o) => o.label === 'Color')
    expect(colorMenu.children).toHaveLength(1)
    expect(colorMenu.children[0].type).toBe('custom')

    render(colorMenu.children[0].render(vi.fn()))
    const hexInput = screen.getByLabelText('Note color picker hex code')
    fireEvent.change(hexInput, { target: { value: '60a5fa' } })
    expect(saveSnippet).toHaveBeenCalledWith({ ...item, color: '#60a5fa' })
  })

  it('folder menu exposes a Sort submenu with Recent/New/Old/Name options', () => {
    const { result } = setup({}, '2', 'folder')
    const sort = result.current.find((o) => o.label === 'Sort')
    expect(sort).toBeTruthy()
    const labels = sort.children.map((c) => c.label)
    expect(labels).toContain('Recent')
    expect(labels).toContain('New')
    expect(labels).toContain('Old')
    expect(labels).toContain('Name (A–Z)')
    expect(labels).toContain('Name (Z–A)')
    expect(labels).toContain('Custom (drag order)')
  })

  it('root/body menu exposes a Sort submenu', () => {
    const { result } = setup({}, null, 'folder')
    expect(result.current.find((o) => o.label === 'Sort')).toBeTruthy()
  })

  it('choosing Recent persists modified desc and clears custom noteOrder', async () => {
    const updateSettings = vi.fn()
    useSettingsStore.setState({ updateSettings })
    const onClose = vi.fn()
    const { result } = setup({ onClose }, '2', 'folder')

    const recent = result.current
      .find((o) => o.label === 'Sort')
      .children.find((c) => c.id === 'recent')
    await recent.onClick()

    expect(updateSettings).toHaveBeenCalledWith({
      sortBy: 'modified',
      sortDirection: 'desc',
      noteOrder: null
    })
    expect(onClose).toHaveBeenCalled()
  })

  it('sort actions do not throw when updateSettings is unavailable', () => {
    const original = useSettingsStore.getState().updateSettings
    useSettingsStore.setState({ updateSettings: undefined })
    try {
      const onClose = vi.fn()
      const { result } = setup({ onClose }, '2', 'folder')

      const nameAsc = result.current
        .find((o) => o.label === 'Sort')
        .children.find((c) => c.id === 'name-asc')

      expect(() => nameAsc.onClick()).not.toThrow()
      expect(onClose).toHaveBeenCalled()
    } finally {
      useSettingsStore.setState({ updateSettings: original })
    }
  })
})
