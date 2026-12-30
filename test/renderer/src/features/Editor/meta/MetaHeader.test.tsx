import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../../../../../../src/renderer/src/features/graph/InlineGraph', () => ({
  default: () => <div data-testid="inline-graph" />
}))

import { render, screen, act } from '@testing-library/react'
import MetaHeader from '../../../../../../src/renderer/src/features/Editor/meta/MetaHeader'
import { useWorkspaceStore } from '../../../../../../src/renderer/src/core/store/workspaceStore'
import type { Snippet } from '../../../../../../src/renderer/src/core/editor/types'

describe('MetaHeader', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useWorkspaceStore.setState({
      snippets: [],
      selectedSnippet: null,
      openTabs: [],
      activeTabId: null
    } as any)
    global.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as any
  })

  const baseProps = {
    snippet: { id: 'note-1', title: 'Header Test Note', code: '', tags: '' } as Snippet,
    title: 'Header Test Note',
    isDirty: false,
    editorMenu: <div data-testid="editor-menu-mock">Dropdown Menu</div>
  }

  it('renders nothing when snippet is not provided', () => {
    const { container } = render(<MetaHeader {...baseProps} snippet={null} />)
    expect(container.firstChild).toBeNull()
  })

  it('renders nothing when showActions is false', () => {
    const { container } = render(<MetaHeader {...baseProps} showActions={false} />)
    expect(container.firstChild).toBeNull()
  })

  it('renders editorMenu', () => {
    render(<MetaHeader {...baseProps} />)
    expect(screen.getByTestId('editor-menu-mock')).toBeInTheDocument()
  })

  it('does not render the removed Note Actions menu button', () => {
    render(<MetaHeader {...baseProps} />)
    expect(screen.queryByLabelText('Note Actions')).toBeNull()
  })

  it('toggles local graph popover via toggle-local-graph window event', async () => {
    render(<MetaHeader {...baseProps} />)
    act(() => {
      window.dispatchEvent(new CustomEvent('toggle-local-graph'))
    })
    expect(await screen.findByTestId('inline-graph')).toBeInTheDocument()

    act(() => {
      window.dispatchEvent(new CustomEvent('toggle-local-graph'))
    })
    expect(screen.queryByTestId('inline-graph')).toBeNull()
  })
})
