import { describe, it, expect, vi } from 'vitest'
import React from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import ShortcutRenameBox, { normalizeCombo, findConflict, getMainKey } from '../../../../../src/renderer/src/core/shortcuts/components/ShortcutRenameBox'

describe('ShortcutRenameBox.tsx', () => {
  it('normalizes semicolon key combos accurately', () => {
    expect(normalizeCombo('Ctrl + Shift + ;')).toBe('ctrl+shift+;')
    expect(normalizeCombo('Ctrl + Shift + :')).toBe('ctrl+shift+;')
  })

  it('extracts semicolon and colon as semicolon key', () => {
    expect(getMainKey({ key: ';', code: 'Semicolon' } as any)).toBe(';')
    expect(getMainKey({ key: ':', code: 'Semicolon' } as any)).toBe(';')
  })

  it('detects conflicts for existing canvas shortcut', () => {
    const isConflict = findConflict('Ctrl + Shift + ;', 'otherId', [
      { id: 'canvasDrawer', label: 'Spatial Canvas', defaultKey: 'Ctrl + Shift + ;' } as any
    ])
    expect(isConflict).toBe(true)
  })

  it('differentiates Alt+G (Local Graph) from Ctrl+G (Graph View)', () => {
    expect(normalizeCombo('Alt + G')).toBe('alt+g')
    expect(normalizeCombo('Ctrl + G')).toBe('ctrl+g')
    // Alt + G does not conflict with Graph View (Ctrl + G)
    expect(findConflict('Alt + G', 'localGraph')).toBe(false)
    // Conflicting combo matches
    expect(findConflict('Alt + G', 'otherAction')).toBe(true)
  })

  it('renders modal when open', () => {
    const item = {
      id: 'canvasDrawer',
      label: 'Spatial Canvas',
      key: 'Ctrl + Shift + ;',
      defaultKey: 'Ctrl + Shift + ;'
    }
    render(
      <ShortcutRenameBox
        isOpen={true}
        onClose={vi.fn()}
        shortcutItem={item}
        onSave={vi.fn()}
      />
    )
    expect(screen.getByText('Spatial Canvas')).toBeInTheDocument()
  })

  it('records 3-key combinations like Alt + Shift + L and Ctrl + Alt + Backspace and ignores AltGraph noise', () => {
    expect(getMainKey({ key: 'AltGraph', code: 'AltRight' } as any)).toBeNull()
    expect(getMainKey({ key: 'Dead', code: '' } as any)).toBeNull()
    expect(getMainKey({ key: 'Backspace', code: 'Backspace' } as any)).toBe('Backspace')

    const onSave = vi.fn()
    const onClose = vi.fn()
    const item = {
      id: 'localGraph',
      label: 'Local Graph',
      key: 'Alt + G',
      defaultKey: 'Alt + G'
    }

    const { unmount } = render(
      <ShortcutRenameBox
        isOpen={true}
        onClose={onClose}
        shortcutItem={item}
        onSave={onSave}
      />
    )

    // Press Alt + Shift + L and hit Enter to save
    fireEvent.keyDown(window, { key: 'Alt', altKey: true })
    fireEvent.keyDown(window, { key: 'Shift', altKey: true, shiftKey: true })
    fireEvent.keyDown(window, { key: 'L', code: 'KeyL', altKey: true, shiftKey: true })
    fireEvent.keyDown(window, { key: 'Enter' })

    expect(onSave).toHaveBeenCalledWith('localGraph', 'Alt + Shift + L')

    onSave.mockClear()
    unmount()
    render(
      <ShortcutRenameBox
        isOpen={true}
        onClose={vi.fn()}
        shortcutItem={item}
        onSave={onSave}
      />
    )

    fireEvent.keyDown(window, { key: 'AltGraph', ctrlKey: true, altKey: true })
    fireEvent.keyDown(window, { key: 'Backspace', code: 'Backspace', ctrlKey: true, altKey: true })
    fireEvent.keyDown(window, { key: 'Enter' })

    expect(onSave).toHaveBeenCalledWith('localGraph', 'Ctrl + Alt + Backspace')
  })
})
