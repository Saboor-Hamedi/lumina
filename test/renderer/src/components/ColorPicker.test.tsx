import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { ColorPicker } from '../../../../src/renderer/src/components/ColorPicker'

describe('Unified ColorPicker', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders the 2D color pad, hue slider, and hex input with no recent-colors strip', () => {
    render(
      <ColorPicker
        value="#3b82f6"
        onChange={vi.fn()}
        ariaLabel="Accent color"
      />
    )

    expect(screen.getByRole('group', { name: 'Accent color' })).toBeInTheDocument()
    expect(screen.getByRole('slider', { name: 'Color saturation and brightness' })).toBeInTheDocument()
    expect(screen.getByRole('slider', { name: 'Color hue' })).toBeInTheDocument()
    expect(screen.getByLabelText('Accent color hex code')).toHaveValue('3b82f6')
    expect(screen.queryByLabelText('Recent colors')).toBeNull()
  })

  it('emits normalized hex on valid 6-char hex input without adding a recent-colors row', () => {
    const onChange = vi.fn()
    const onCommit = vi.fn()
    render(
      <ColorPicker
        value="#3b82f6"
        onChange={onChange}
        onCommit={onCommit}
        ariaLabel="Folder color"
      />
    )

    const input = screen.getByLabelText('Folder color hex code')
    fireEvent.change(input, { target: { value: 'ff5500' } })

    expect(onChange).toHaveBeenCalledWith('#ff5500')
    expect(onCommit).toHaveBeenCalledWith('#ff5500')
    expect(screen.queryByLabelText('Recent colors')).toBeNull()
  })

  it('calls onReset when Reset button is clicked', () => {
    const onReset = vi.fn()
    render(
      <ColorPicker
        value="#ff5500"
        onChange={vi.fn()}
        onReset={onReset}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Reset color' }))
    expect(onReset).toHaveBeenCalledTimes(1)
  })
})
