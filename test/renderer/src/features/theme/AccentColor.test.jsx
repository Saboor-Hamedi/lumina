import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import AccentColor from '../../../../../src/renderer/src/features/theme/AccentColor'

describe('AccentColor', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders nothing when isOpen is false', () => {
    const { container } = render(
      <AccentColor isOpen={false} onClose={vi.fn()} onSelect={vi.fn()} />
    )
    expect(container.firstChild).toBeNull()
  })

  it('renders modal when isOpen is true with unified ColorPicker', () => {
    render(
      <AccentColor
        isOpen={true}
        onClose={vi.fn()}
        onSelect={vi.fn()}
        title="Choose Accent"
      />
    )
    expect(screen.getByText('Choose Accent')).toBeInTheDocument()
    expect(screen.getByRole('slider', { name: 'Color saturation and brightness' })).toBeInTheDocument()
    expect(screen.getByLabelText('Choose Accent hex code')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument()
  })

  it('calls onSelect and onClose when Done is clicked', () => {
    const onSelect = vi.fn()
    const onClose = vi.fn()
    render(
      <AccentColor
        isOpen={true}
        initialColor="#3b82f6"
        onClose={onClose}
        onSelect={onSelect}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(onSelect).toHaveBeenCalledWith('#3b82f6')
    expect(onClose).toHaveBeenCalled()
  })

  it('renders dropdown variant with embedded ColorPicker, hex input, and Quick Controls', () => {
    const onSelect = vi.fn()
    render(
      <AccentColor
        isOpen={true}
        variant="dropdown"
        initialColor="#3b82f6"
        onClose={vi.fn()}
        onSelect={onSelect}
      />
    )

    expect(screen.getByRole('slider', { name: 'Color saturation and brightness' })).toBeInTheDocument()
    expect(screen.getByText('Quick Controls')).toBeInTheDocument()
    const hexInput = screen.getByLabelText('Accent Color hex code')
    fireEvent.change(hexInput, { target: { value: '10b981' } })
    expect(onSelect).toHaveBeenCalledWith('#10b981')
  })

  it('calls onClose when close button is clicked', () => {
    const onClose = vi.fn()
    render(
      <AccentColor
        isOpen={true}
        onClose={onClose}
        onSelect={vi.fn()}
      />
    )

    fireEvent.click(screen.getByLabelText('Close'))
    expect(onClose).toHaveBeenCalled()
  })
})
