import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import SettingShortcuts from '../../../../../src/renderer/src/features/Settings/SettingShortcuts'

describe('SettingShortcuts', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders search input and shortcut categories', () => {
    render(<SettingShortcuts />)
    expect(screen.getByPlaceholderText(/Find a shortcut/i)).toBeInTheDocument()
    expect(screen.getAllByText('General').length).toBeGreaterThan(0)
  })

  it('filters shortcuts based on search query', () => {
    render(<SettingShortcuts />)
    const searchInput = screen.getByPlaceholderText(/Find a shortcut/i)

    fireEvent.change(searchInput, { target: { value: 'Settings' } })

    expect(screen.getByText('Settings')).toBeInTheDocument()
  })

  it('clears search input when clear button is clicked', () => {
    render(<SettingShortcuts />)
    const searchInput = screen.getByPlaceholderText(/Find a shortcut/i) as HTMLInputElement

    fireEvent.change(searchInput, { target: { value: 'Settings' } })
    expect(searchInput.value).toBe('Settings')

    const clearBtn = screen.getByRole('button', { name: /clear search/i })
    fireEvent.click(clearBtn)

    expect(searchInput.value).toBe('')
    expect(screen.getAllByText('General').length).toBeGreaterThan(0)
  })

  it('renders no results message when query has no matches', () => {
    render(<SettingShortcuts />)
    const searchInput = screen.getByPlaceholderText(/Find a shortcut/i)

    fireEvent.change(searchInput, { target: { value: 'xyznonexistent123' } })

    expect(screen.getByText(/No shortcuts found matching/i)).toBeInTheDocument()
  })

  it('records 3-key shortcuts like Alt + Shift + L and Ctrl + Alt + Backspace inline', () => {
    render(<SettingShortcuts />)
    const customizeBtns = screen.getAllByRole('button', { name: /Customize/i })
    fireEvent.click(customizeBtns[0])

    expect((window as any).__isRecordingShortcut).toBe(true)

    fireEvent.keyDown(window, { key: 'Alt', altKey: true })
    fireEvent.keyDown(window, { key: 'Shift', altKey: true, shiftKey: true })
    fireEvent.keyDown(window, { key: 'L', code: 'KeyL', altKey: true, shiftKey: true })

    const input = screen.getByPlaceholderText('Press keys...') as HTMLInputElement
    expect(input.value).toBe('Alt + Shift + L')

    fireEvent.keyDown(window, { key: 'Backspace', code: 'Backspace', ctrlKey: true, altKey: true })
    expect(input.value).toBe('Ctrl + Alt + Backspace')

    fireEvent.keyDown(window, { key: 'Escape' })
    expect((window as any).__isRecordingShortcut).toBe(false)
  })
})
