import { describe, it, expect, vi } from 'vitest'
import React from 'react'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import NoteDetails from '../../../../../src/renderer/src/features/Inspector/NoteDetails'

vi.mock('../../../../../src/renderer/src/core/store/workspaceStore', () => ({
  useWorkspaceStore: (selector: any) =>
    selector({
      pinnedTabIds: []
    })
}))

vi.mock('../../../../../src/renderer/src/core/store/SettingStore', () => ({
  useSettingsStore: Object.assign(
    (selector: any) =>
      selector({
        settings: { vaultPath: 'Default Workspace', shortcuts: {} }
      }),
    {
      getState: () => ({
        settings: { vaultPath: 'Default Workspace', shortcuts: {} }
      })
    }
  )
}))

describe('NoteDetails Component', () => {
  const mockNote = {
    id: 'note-uuid-5678',
    title: 'Lumina Architecture',
    folderId: 'docs',
    timestamp: 1725264000000,
    language: 'markdown',
    code: 'This note describes the system architecture and state flow.',
    customIcon: undefined,
    tags: ['lumina', 'architecture']
  }

  it('renders properties and statistics correctly', async () => {
    render(<NoteDetails note={mockNote} />)
    expect(screen.getByText('note-uuid-5678')).toBeDefined()
    expect(screen.getByText('Lumina Architecture')).toBeDefined()
    await waitFor(() => {
      expect(screen.getByText('9')).toBeDefined()
    })
  })

  it('copies note ID to clipboard on click', () => {
    const writeTextMock = vi.fn()
    Object.assign(navigator, {
      clipboard: {
        writeText: writeTextMock
      }
    })

    render(<NoteDetails note={mockNote} />)
    const idRow = screen.getByText('note-uuid-5678')
    fireEvent.click(idRow)

    expect(writeTextMock).toHaveBeenCalledWith('note-uuid-5678')
  })
})
