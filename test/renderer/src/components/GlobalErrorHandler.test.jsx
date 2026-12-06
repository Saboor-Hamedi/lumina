import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import GlobalErrorHandler from '../../../../src/renderer/src/components/GlobalErrorHandler'
import StatusBarErrorIndicator from '../../../../src/renderer/src/features/Layout/StatusBarErrorIndicator'
import { useErrorStore } from '../../../../src/renderer/src/core/store/errorStore'

const GoodChild = () => <div>All good</div>
const BadChild = () => {
  throw new Error('Test error')
}

describe('GlobalErrorHandler & StatusBarErrorIndicator', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useErrorStore.getState().clearErrors()
  })

  it('renders children when no error', () => {
    render(
      <GlobalErrorHandler>
        <GoodChild />
      </GlobalErrorHandler>
    )
    expect(screen.getByText('All good')).toBeInTheDocument()
  })

  it('records error in errorStore and renders nothing inline (StatusBar is the sole error surface)', () => {
    const { container } = render(
      <GlobalErrorHandler source="Graph">
        <BadChild />
      </GlobalErrorHandler>
    )

    expect(container.firstChild).toBeNull()

    const errors = useErrorStore.getState().errors
    expect(errors).toHaveLength(1)
    expect(errors[0].message).toBe('Test error')
    expect(errors[0].source).toBe('Graph')
    expect(errors[0].unread).toBe(true)
  })

  it('calls custom fallback when provided', () => {
    const fallback = vi.fn(() => <div>Custom fallback</div>)

    render(
      <GlobalErrorHandler fallback={fallback}>
        <BadChild />
      </GlobalErrorHandler>
    )

    expect(screen.getByText('Custom fallback')).toBeInTheDocument()
    expect(fallback).toHaveBeenCalled()
  })

  it('calls window.api.logError when available', () => {
    const logError = vi.fn().mockResolvedValue(true)
    global.window.api = { ...global.window.api, logError }

    render(
      <GlobalErrorHandler>
        <BadChild />
      </GlobalErrorHandler>
    )

    expect(logError).toHaveBeenCalled()
  })

  it('renders nothing inline even when isRoot is true', () => {
    const { container } = render(
      <GlobalErrorHandler isRoot={true}>
        <BadChild />
      </GlobalErrorHandler>
    )

    expect(container.firstChild).toBeNull()
    expect(useErrorStore.getState().errors).toHaveLength(1)
  })

  it('shows error count on StatusBarErrorIndicator and opens upward popover menu on click', async () => {
    const user = userEvent.setup()
    useErrorStore.getState().reportError({
      name: 'TypeError',
      message: 'E3 is not a function',
      fileName: 'assets/vendor-graph.js:4:1661',
      stack: 'TypeError: E3 is not a function\n    at b.graphData (assets/vendor-graph.js:4:1661)',
      source: 'Graph'
    })

    render(<StatusBarErrorIndicator />)

    const btn = screen.getByTestId('status-bar-error-btn')
    expect(btn).toHaveClass('has-errors')
    expect(btn).toHaveTextContent('1')

    await user.click(btn)

    expect(screen.getByText('E3 is not a function')).toBeInTheDocument()
    expect(screen.getByText('assets/vendor-graph.js:4:1661')).toBeInTheDocument()
    expect(screen.getByTitle('Copy error')).toBeInTheDocument()
    expect(screen.getByTitle('Dismiss')).toBeInTheDocument()
  })
})
