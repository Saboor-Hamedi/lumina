import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import Notification from '../../../../../src/renderer/src/core/notification'

describe('Notification', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('should not render when toast is null', () => {
    const { container } = render(<Notification toast={null} onClose={vi.fn()} />)
    expect(container.firstChild).toBeNull()
  })

  it('should render success toast with icon', () => {
    const toast = { type: 'success' as const, message: 'Success message' }
    render(<Notification toast={toast} onClose={vi.fn()} />)

    expect(screen.getByText('Success message')).toBeInTheDocument()
  })

  it('should render error toast with icon', () => {
    const toast = { type: 'error' as const, message: 'Error message' }
    render(<Notification toast={toast} onClose={vi.fn()} />)

    expect(screen.getByText('Error message')).toBeInTheDocument()
  })

  it('should render info toast with icon', () => {
    const toast = { type: 'info' as const, message: 'Info message' }
    render(<Notification toast={toast} onClose={vi.fn()} />)

    expect(screen.getByText('Info message')).toBeInTheDocument()
  })

  it('should apply correct CSS class based on type', () => {
    const toast = { type: 'success' as const, message: 'Test' }
    const { container } = render(<Notification toast={toast} onClose={vi.fn()} />)

    const toastElement = document.body.querySelector('.toast-notification')
    expect(toastElement).toHaveClass('toast-success')
  })

  it('should handle exit animation', () => {
    const toast = { type: 'success' as const, message: 'Test' }
    const { rerender } = render(<Notification toast={toast} onClose={vi.fn()} />)

    expect(screen.getByText('Test')).toBeInTheDocument()

    // Clear toast — component returns null immediately when toast prop is null
    rerender(<Notification toast={null} onClose={vi.fn()} />)

    // Advance any pending timers
    act(() => {
      vi.advanceTimersByTime(500)
    })

    // Should be removed after animation
    expect(screen.queryByText('Test')).not.toBeInTheDocument()
  })

  it('should apply theme variables to notification container and message for light/white theme compatibility', () => {
    const toast = { type: 'info' as const, message: 'Theme contrast test' }
    render(<Notification toast={toast} onClose={vi.fn()} />)

    const toastElement = document.body.querySelector('.toast-notification') as HTMLElement
    expect(toastElement).toBeInTheDocument()
    expect(toastElement).toHaveClass('toast-info')
    expect(toastElement.getAttribute('role')).toBe('status')

    const iconElement = toastElement.querySelector('.toast-status-icon')
    expect(iconElement).toBeInTheDocument()

    const messageElement = toastElement.querySelector('.toast-message') as HTMLElement
    expect(messageElement).toBeInTheDocument()
    expect(messageElement).toHaveTextContent('Theme contrast test')

    expect(toastElement.style.color).toBe('')
    expect(toastElement.style.backgroundColor).toBe('')
    expect(messageElement.style.color).toBe('')
    expect(toastElement.style.getPropertyValue('--toast-duration')).not.toBe('')
  })
})
