import { describe, it, expect, vi } from 'vitest'
import { createWorkspacePanesSlice } from '../../../../../src/renderer/src/core/store/workspaceStorePanes'
import { collectLeafPaneIds, type SplitTreeNode } from '../../../../../src/renderer/src/core/store/splitTree'

type Pane = { id: string; tabs: string[]; activeTabId: string | null }

function harness(overrides: Record<string, unknown> = {}) {
  const state: Record<string, any> = {
    notes: [
      { id: '1', title: 'One' },
      { id: '2', title: 'Two' },
      { id: '3', title: 'Three' }
    ],
    snippets: [],
    panes: { primary: { id: 'primary', tabs: ['1', '2'], activeTabId: '1' } },
    splitTree: { kind: 'leaf', paneId: 'primary' } as SplitTreeNode,
    focusedPane: 'primary',
    openTabs: ['1', '2'],
    activeTabId: '1',
    pinnedTabIds: [] as string[],
    selectedNote: null,
    selectedSnippet: null,
    splitDirection: 'none',
    splitRatio: 0.5,
    secondaryTabs: [] as string[],
    secondaryActiveTabId: null,
    ...overrides
  }
  const set = ((patch: unknown) => {
    const value =
      typeof patch === 'function'
        ? (patch as (s: typeof state) => Record<string, unknown>)(state)
        : (patch as Record<string, unknown>)
    Object.assign(state, value)
  }) as never

  const stubs = {
    setActiveTabId: vi.fn((id: string | null) => {
      state.activeTabId = id
      if (state.panes.primary)
        state.panes.primary = { ...state.panes.primary, activeTabId: id }
    }),
    reorderTabs: vi.fn((tabs: string[]) => {
      state.openTabs = tabs
    }),
    closeOtherTabs: vi.fn(),
    closeTabsToRight: vi.fn(),
    closeAllTabs: vi.fn(),
    closeTab: vi.fn(),
    closePane: vi.fn()
  }
  const get = (() => ({ ...state, ...stubs })) as never
  const slice = createWorkspacePanesSlice(set, get)
  const leaves = (): string[] => collectLeafPaneIds(state.splitTree as SplitTreeNode)
  return { state, slice, stubs, leaves }
}

const splitState = {
  panes: {
    primary: { id: 'primary', tabs: ['1', '2'], activeTabId: '1' },
    secondary: { id: 'secondary', tabs: ['3'], activeTabId: '3' }
  },
  splitTree: {
    kind: 'split',
    id: 'split-root',
    direction: 'vertical',
    ratio: 0.5,
    first: { kind: 'leaf', paneId: 'primary' },
    second: { kind: 'leaf', paneId: 'secondary' }
  } as SplitTreeNode,
  focusedPane: 'secondary',
  openTabs: ['1', '2'],
  activeTabId: '1',
  splitDirection: 'vertical'
}

describe('workspaceStorePanes splitPane / closePane / closeSplit', () => {
  it('splitPane creates a focused secondary pane with the active tab', () => {
    const { state, slice, leaves } = harness()
    slice.splitPane('vertical')
    expect(leaves()).toEqual(['primary', 'secondary'])
    expect(state.focusedPane).toBe('secondary')
    expect(state.panes.secondary).toMatchObject({ tabs: ['1'], activeTabId: '1' })
    expect(state.splitDirection).toBe('vertical')
    expect(state.secondaryTabs).toEqual(['1'])
    expect(state.secondaryActiveTabId).toBe('1')
  })

  it('splitPane honours an explicit tab and position=before', () => {
    const { state, slice, leaves } = harness()
    slice.splitPane('horizontal', '2', 'primary', 'before')
    expect(state.panes[state.focusedPane].tabs).toEqual(['2'])
    expect(leaves()[0]).toBe(state.focusedPane)
    expect(state.splitDirection).toBe('horizontal')
  })

  it('splitPane is a no-op when there is no tab to split', () => {
    const { state, slice } = harness({
      panes: { primary: { id: 'primary', tabs: [], activeTabId: null } },
      openTabs: [],
      activeTabId: null
    })
    slice.splitPane('vertical')
    expect(state.splitTree).toEqual({ kind: 'leaf', paneId: 'primary' })
    expect(Object.keys(state.panes)).toEqual(['primary'])
  })

  it('closePane collapses back to a single primary pane', () => {
    const { state, slice, leaves } = harness(splitState)
    slice.closePane('secondary')
    expect(leaves()).toEqual(['primary'])
    expect(state.panes.secondary).toBeUndefined()
    expect(state.focusedPane).toBe('primary')
  })

  it('closePane promotes the survivor to primary when primary is closed', () => {
    const { state, slice, leaves } = harness(splitState)
    slice.closePane('primary')
    expect(leaves()).toEqual(['primary'])
    expect(state.panes.primary).toMatchObject({ tabs: ['3'], activeTabId: '3' })
    expect(state.focusedPane).toBe('primary')
    expect(state.openTabs).toEqual(['3'])
  })

  it('closePane is a no-op in single-pane mode', () => {
    const { state, slice } = harness()
    slice.closePane('primary')
    expect(state.splitTree).toEqual({ kind: 'leaf', paneId: 'primary' })
    expect(state.panes.primary.tabs).toEqual(['1', '2'])
  })

  it('closeSplit collapses to the primary pane only', () => {
    const { state, slice, leaves } = harness(splitState)
    slice.closeSplit()
    expect(leaves()).toEqual(['primary'])
    expect(Object.keys(state.panes)).toEqual(['primary'])
    expect(state.focusedPane).toBe('primary')
    expect(state.splitDirection).toBe('none')
  })
})

describe('workspaceStorePanes focus and ratio', () => {
  it('setFocusedPane syncs the selected note to the target pane', () => {
    const { state, slice } = harness(splitState)
    state.selectedNote = { id: '3', title: 'Three' }
    slice.setFocusedPane('primary')
    expect(state.focusedPane).toBe('primary')
    expect(state.selectedNote).toMatchObject({ id: '1' })
  })

  it('setFocusedPane ignores the current pane and unknown panes', () => {
    const { state, slice } = harness(splitState)
    slice.setFocusedPane('secondary')
    expect(state.focusedPane).toBe('secondary')
    slice.setFocusedPane('missing' as never)
    expect(state.focusedPane).toBe('secondary')
  })

  it('setSplitRatio clamps in single-pane mode', () => {
    const { state, slice } = harness()
    slice.setSplitRatio(2)
    expect(state.splitRatio).toBe(0.85)
    slice.setSplitRatio(0)
    expect(state.splitRatio).toBe(0.15)
  })

  it('setSplitRatio updates the root (or named) split in split mode', () => {
    const { state, slice } = harness(splitState)
    slice.setSplitRatio(0.7)
    expect((state.splitTree as { ratio: number }).ratio).toBe(0.7)
    expect(state.splitRatio).toBe(0.7)
    slice.setSplitRatio(0.1)
    expect((state.splitTree as { ratio: number }).ratio).toBe(0.15)
  })

  it('toggleSplitDirection flips the parent split orientation', () => {
    const { state, slice } = harness(splitState)
    slice.toggleSplitDirection()
    expect((state.splitTree as { direction: string }).direction).toBe('horizontal')
    expect(state.splitDirection).toBe('horizontal')
    slice.toggleSplitDirection('primary')
    expect((state.splitTree as { direction: string }).direction).toBe('vertical')
  })
})

describe('workspaceStorePanes per-pane tabs', () => {
  it('setPaneActiveTabId on primary delegates to setActiveTabId', () => {
    const { state, slice, stubs } = harness(splitState)
    slice.setPaneActiveTabId('primary', '2')
    expect(stubs.setActiveTabId).toHaveBeenCalledWith('2')
    expect(state.focusedPane).toBe('primary')
    expect(state.panes.primary.activeTabId).toBe('2')
  })

  it('setPaneActiveTabId on a secondary pane appends unknown tabs and focuses it', () => {
    const { state, slice } = harness(splitState)
    slice.setPaneActiveTabId('secondary', '2')
    expect(state.panes.secondary.tabs).toEqual(['3', '2'])
    expect(state.panes.secondary.activeTabId).toBe('2')
    expect(state.focusedPane).toBe('secondary')
    expect(state.selectedNote).toMatchObject({ id: '2' })
  })

  it('setPaneActiveTabId with null clears the pane active tab', () => {
    const { state, slice } = harness(splitState)
    slice.setPaneActiveTabId('secondary', null)
    expect(state.panes.secondary.activeTabId).toBeNull()
    expect(state.panes.secondary.tabs).toEqual(['3'])
  })

  it('closePaneTab activates a neighbour in a secondary pane', () => {
    const { state, slice } = harness({
      ...splitState,
      panes: {
        primary: { id: 'primary', tabs: ['1'], activeTabId: '1' },
        secondary: { id: 'secondary', tabs: ['3', '2'], activeTabId: '3' }
      }
    })
    slice.closePaneTab('secondary', '3')
    expect(state.panes.secondary.tabs).toEqual(['2'])
    expect(state.panes.secondary.activeTabId).toBe('2')
  })

  it('closePaneTab closing the last secondary tab collapses the split', () => {
    const { state, slice, leaves } = harness(splitState)
    slice.closePaneTab('secondary', '3')
    expect(leaves()).toEqual(['primary'])
    expect(state.panes.secondary).toBeUndefined()
    expect(state.focusedPane).toBe('primary')
  })

  it('closePaneTab on the Lumina tab in single-pane delegates to closeTab', () => {
    const { slice, stubs } = harness({
      panes: { primary: { id: 'primary', tabs: ['__lumina__'], activeTabId: '__lumina__' } },
      openTabs: ['__lumina__'],
      activeTabId: '__lumina__'
    })
    slice.closePaneTab('primary', '__lumina__')
    expect(stubs.closeTab).toHaveBeenCalledWith('__lumina__')
  })

  it('reorderPaneTabs delegates for primary and reorders secondary locally', () => {
    const { state, slice, stubs } = harness(splitState)
    slice.reorderPaneTabs('primary', ['2', '1'])
    expect(stubs.reorderTabs).toHaveBeenCalledWith(['2', '1'])
    expect(state.panes.primary.tabs).toEqual(['2', '1'])

    slice.reorderPaneTabs('secondary', ['3', '2'])
    expect(state.panes.secondary.tabs).toEqual(['3', '2'])
  })

  it('closeOtherPaneTabs / closePaneTabsToRight / closeAllPaneTabs on secondary panes', () => {
    const { state, slice, stubs } = harness({
      ...splitState,
      panes: {
        primary: { id: 'primary', tabs: ['1'], activeTabId: '1' },
        secondary: { id: 'secondary', tabs: ['3', '2', '1'], activeTabId: '1' }
      }
    })
    slice.closePaneTabsToRight('secondary', '2')
    expect(state.panes.secondary.tabs).toEqual(['3', '2'])
    expect(state.panes.secondary.activeTabId).toBe('2')

    slice.closeOtherPaneTabs('secondary', '3')
    expect(state.panes.secondary.tabs).toEqual(['3'])
    expect(state.panes.secondary.activeTabId).toBe('3')

    slice.closeAllPaneTabs('secondary')
    expect(stubs.closePane).toHaveBeenCalledWith('secondary')
  })

  it('primary-pane tab ops delegate to the tabs slice actions', () => {
    const { slice, stubs } = harness()
    slice.closeOtherPaneTabs('primary', '2')
    slice.closePaneTabsToRight('primary', '1')
    slice.closeAllPaneTabs('primary')
    expect(stubs.closeOtherTabs).toHaveBeenCalledWith('2')
    expect(stubs.closeTabsToRight).toHaveBeenCalledWith('1')
    expect(stubs.closeAllTabs).toHaveBeenCalledTimes(1)
  })
})

describe('workspaceStorePanes moveTabToPane', () => {
  it('moves a tab into an existing pane and focuses it', () => {
    const { state, slice } = harness(splitState)
    slice.moveTabToPane('2', 'secondary')
    expect(state.panes.secondary.tabs).toEqual(['3', '2'])
    expect(state.panes.secondary.activeTabId).toBe('2')
    expect(state.panes.primary.tabs).toEqual(['1'])
    expect(state.focusedPane).toBe('secondary')
    expect(state.selectedNote).toMatchObject({ id: '2' })
  })

  it('is a no-op when moving within the same pane', () => {
    const { state, slice } = harness(splitState)
    const before = state.panes.secondary.tabs
    slice.moveTabToPane('3', 'secondary')
    expect(state.panes.secondary.tabs).toBe(before)
  })

  it('splits the target pane to host the moved tab when split options are given', () => {
    const { state, slice, leaves } = harness()
    slice.moveTabToPane('2', 'primary', { direction: 'horizontal', position: 'after' })
    expect(leaves()).toHaveLength(2)
    expect(state.focusedPane).not.toBe('primary')
    expect(state.panes[state.focusedPane].tabs).toEqual(['2'])
    expect(state.panes.primary.tabs).toEqual(['1'])
    expect(state.splitDirection).toBe('horizontal')
  })

  it('creates the named pane when moving to a not-yet-open pane', () => {
    const { state, slice, leaves } = harness()
    slice.moveTabToPane('2', 'secondary')
    expect(leaves()).toEqual(['primary', 'secondary'])
    expect(state.panes.secondary.tabs).toEqual(['2'])
    expect(state.focusedPane).toBe('secondary')
  })
})
