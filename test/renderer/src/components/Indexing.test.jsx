import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import Indexing from '../../../../src/renderer/src/components/Indexing'
import { useSettingsStore } from '../../../../src/renderer/src/core/store/SettingStore'

describe('Indexing', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    delete global.window.api?.onIndexProgress
  })

  it('renders nothing when no stats', () => {
    const { container } = render(<Indexing />)
    expect(container.firstChild).toBeNull()
  })

  it('subscribes to onIndexProgress on mount', () => {
    const onIndexProgress = vi.fn()
    global.window.api.onIndexProgress = onIndexProgress

    render(<Indexing />)
    expect(onIndexProgress).toHaveBeenCalled()
  })

  it('renders indexing progress when stats received', () => {
    const onIndexProgress = vi.fn((cb) => {
      cb({ progress: 50, stage: 'indexing', indexed: 5, total: 10 })
    })
    global.window.api.onIndexProgress = onIndexProgress

    render(<Indexing />)
    expect(screen.getByText('Indexing…')).toBeInTheDocument()
    expect(screen.getByText('50%')).toBeInTheDocument()
  })

  it('shows completed state at 100%', () => {
    const onIndexProgress = vi.fn((cb) => {
      cb({ progress: 100, stage: 'completed', indexed: 10, total: 10 })
    })
    global.window.api.onIndexProgress = onIndexProgress

    render(<Indexing />)
    expect(screen.getByText('Indexing complete')).toBeInTheDocument()
    expect(screen.getByText('Indexed 10 files.')).toBeInTheDocument()
  })

  it('ignores up-to-date stage when vault is already up to date', () => {
    const onIndexProgress = vi.fn((cb) => {
      cb({ progress: 100, stage: 'up-to-date', indexed: 10, total: 10 })
    })
    global.window.api.onIndexProgress = onIndexProgress

    const { container } = render(<Indexing />)
    expect(container.firstChild).toBeNull()
  })

  it('hides percentage when complete', () => {
    const onIndexProgress = vi.fn((cb) => {
      cb({ progress: 100, stage: 'completed', indexed: 10, total: 10 })
    })
    global.window.api.onIndexProgress = onIndexProgress

    render(<Indexing />)
    expect(screen.queryByText('100%')).not.toBeInTheDocument()
  })

  it('auto-hides after 2.5 seconds when complete', () => {
    const onIndexProgress = vi.fn((cb) => {
      cb({ progress: 100, stage: 'completed', indexed: 10, total: 10 })
    })
    global.window.api.onIndexProgress = onIndexProgress

    render(<Indexing />)
    expect(screen.getByText('Indexing complete')).toBeInTheDocument()

    act(() => {
      vi.advanceTimersByTime(2501)
    })

    expect(screen.queryByText('Indexing complete')).not.toBeInTheDocument()
  })

  it('displays processing message during indexing', () => {
    const onIndexProgress = vi.fn((cb) => {
      cb({ progress: 10, stage: 'indexing', indexed: 0, total: 15 })
    })
    global.window.api.onIndexProgress = onIndexProgress

    render(<Indexing />)
    expect(screen.getByText(/Processed 0 of 15 files/)).toBeInTheDocument()
  })

  it('displays processing message during indexing', () => {
    const onIndexProgress = vi.fn((cb) => {
      cb({ progress: 40, stage: 'indexing', indexed: 4, total: 10 })
    })
    global.window.api.onIndexProgress = onIndexProgress

    render(<Indexing />)
    expect(screen.getByText(/Processed 4 of 10 files/)).toBeInTheDocument()
  })

  it('ignores backup-type progress events', () => {
    const onIndexProgress = vi.fn((cb) => {
      cb({ type: 'backup', stage: 'uploading', progress: 60 })
    })
    global.window.api.onIndexProgress = onIndexProgress

    const { container } = render(<Indexing />)
    expect(container.firstChild).toBeNull()
  })

  it('unsubscribes on unmount', () => {
    const unsubscribe = vi.fn()
    const onIndexProgress = vi.fn(() => unsubscribe)
    global.window.api.onIndexProgress = onIndexProgress

    const { unmount } = render(<Indexing />)
    unmount()

    expect(unsubscribe).toHaveBeenCalled()
  })

  it('positions indexing notification using configured notificationPosition and respects disabled settings', () => {
    const onIndexProgress = vi.fn((cb) => {
      cb({ progress: 50, stage: 'indexing', indexed: 5, total: 10 })
    })
    global.window.api.onIndexProgress = onIndexProgress

    const prevSettings = { ...useSettingsStore.getState().settings }
    act(() => {
      useSettingsStore.setState({
        settings: {
          ...prevSettings,
          notificationsEnabled: true,
          notifyOnWorkspaceEvents: true,
          notificationPosition: 'top-left'
        }
      })
    })

    const { container, rerender } = render(<Indexing />)
    expect(container.querySelector('.indexing-toast')).toHaveClass('toast-pos-top-left')

    act(() => {
      useSettingsStore.setState({
        settings: {
          ...prevSettings,
          notificationsEnabled: false
        }
      })
    })
    rerender(<Indexing />)
    expect(container.firstChild).toBeNull()

    act(() => {
      useSettingsStore.setState({ settings: prevSettings })
    })
  })
})
