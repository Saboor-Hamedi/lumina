import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createWorkspaceTabsSlice } from '../../../../../src/renderer/src/core/store/workspaceStoreTabs'
import {
  GRAPH_TAB_ID,
  LUMINA_TAB_ID,
  BROWSER_TAB_ID,
  RELEASE_NOTES_TAB_ID
} from '../../../../../src/renderer/src/core/store/workspaceStoreTypes'
import { useBrowserStore } from '../../../../../src/renderer/src/features/browser/utils/browserStore'
import { useLuminaDockStore } from '../../../../../src/renderer/src/features/AI/store/luminaDockStore'

function harness(overrides: Record<string, unknown> = {}) {
  const state: Record<string, any> = {
    notes: [
      { id: '1', title: 'One' },
      { id: '2', title: 'Two' },
      { id: '3', title: 'Three' }
    ],
    openTabs: ['1', '2', '3'],
    activeTabId: '1',
    selectedNote: { id: '1', title: 'One' },
    selectedSnippet: { id: '1', title: 'One' },
    pinnedTabIds: [] as string[],
    focusedPane: 'primary',
    panes: { primary: { id: 'primary', tabs: ['1', '2', '3'], activeTabId: '1' } },
    splitTree: { kind: 'leaf', paneId: 'primary' },
    ...overrides
  }
  const set = ((patch: unknown) => {
    const value =
      typeof patch === 'function'
        ? (patch as (s: typeof state) => Record<string, unknown>)(state)
        : (patch as Record<string, unknown>)
    Object.assign(state, value)
  }) as never
  const slice = createWorkspaceTabsSlice(set)
  return { state, slice }
}

beforeEach(() => {
  useBrowserStore.setState({ isDockOpen: false })
  useLuminaDockStore.setState({ isOpen: false })
})

describe('workspaceStoreTabs restoreSession', () => {
  it('filters invalid tabs, de-dupes, strips the legacy Lumina tab and picks a fallback active', () => {
    const { state, slice } = harness()
    slice.restoreSession(['1', 'ghost', LUMINA_TAB_ID, '2', '2'], null, ['3', '2'])
    expect(state.openTabs).toEqual(['1', '2'])
    expect(state.pinnedTabIds).toEqual(['2'])
    expect(state.activeTabId).toBe('1')
    expect(state.selectedNote).toMatchObject({ id: '1' })
  })

  it('keeps a valid requested active tab and pins only the first valid pin', () => {
    const { state, slice } = harness()
    slice.restoreSession(['1', '2', '3'], '3', ['2', '1'])
    expect(state.activeTabId).toBe('3')
    expect(state.pinnedTabIds).toEqual(['2'])
    expect(state.selectedNote).toMatchObject({ id: '3' })
  })

  it('restores virtual tabs with no selected note', () => {
    const { state, slice } = harness()
    slice.restoreSession([GRAPH_TAB_ID, '1'], GRAPH_TAB_ID)
    expect(state.openTabs).toEqual([GRAPH_TAB_ID, '1'])
    expect(state.activeTabId).toBe(GRAPH_TAB_ID)
    expect(state.selectedNote).toBeNull()
  })
})

describe('workspaceStoreTabs setSelectedNote / setActiveTabId', () => {
  it('setSelectedNote(null) clears selection and primary active tab', () => {
    const { state, slice } = harness()
    slice.setSelectedNote(null)
    expect(state.selectedNote).toBeNull()
    expect(state.selectedSnippet).toBeNull()
    expect(state.activeTabId).toBeNull()
    expect(state.panes.primary.activeTabId).toBeNull()
  })

  it('setSelectedNote opens and activates a new note tab once', () => {
    const { state, slice } = harness({ openTabs: ['1'], activeTabId: '1' })
    slice.setSelectedNote({ id: '2', title: 'Two' })
    expect(state.openTabs).toEqual(['1', '2'])
    expect(state.activeTabId).toBe('2')
    expect(state.selectedNote).toMatchObject({ id: '2' })

    slice.setSelectedNote({ id: '2', title: 'Two' })
    expect(state.openTabs).toEqual(['1', '2'])
  })

  it('setActiveTabId opens virtual tabs and clears selection', () => {
    const { state, slice } = harness()
    slice.setActiveTabId(GRAPH_TAB_ID)
    expect(state.openTabs).toContain(GRAPH_TAB_ID)
    expect(state.activeTabId).toBe(GRAPH_TAB_ID)
    expect(state.selectedNote).toBeNull()
  })

  it('setActiveTabId(null) clears the active tab but keeps tabs open', () => {
    const { state, slice } = harness()
    slice.setActiveTabId(null)
    expect(state.activeTabId).toBeNull()
    expect(state.openTabs).toEqual(['1', '2', '3'])
  })

  it('setActiveTabId for an unknown note activates it with a null selection', () => {
    const { state, slice } = harness()
    slice.setActiveTabId('missing')
    expect(state.activeTabId).toBe('missing')
    expect(state.openTabs).toContain('missing')
    expect(state.selectedNote).toBeNull()
  })
})

describe('workspaceStoreTabs closing/reordering', () => {
  it('closeTab activates the next tab and prunes pinned ids', () => {
    const { state, slice } = harness({ pinnedTabIds: ['2'] })
    slice.closeTab('1')
    expect(state.openTabs).toEqual(['2', '3'])
    expect(state.activeTabId).toBe('2')
    expect(state.selectedNote).toMatchObject({ id: '2' })
    expect(state.pinnedTabIds).toEqual(['2'])

    slice.closeTab('2')
    expect(state.pinnedTabIds).toEqual([])
    expect(state.activeTabId).toBe('3')
  })

  it('closeTab on a non-active tab keeps the current selection', () => {
    const { state, slice } = harness()
    slice.closeTab('3')
    expect(state.activeTabId).toBe('1')
    expect(state.selectedNote).toMatchObject({ id: '1' })
  })

  it('closeTab on the last tab clears everything', () => {
    const { state, slice } = harness({
      openTabs: ['1'],
      activeTabId: '1',
      panes: { primary: { id: 'primary', tabs: ['1'], activeTabId: '1' } }
    })
    slice.closeTab('1')
    expect(state.openTabs).toEqual([])
    expect(state.activeTabId).toBeNull()
    expect(state.selectedNote).toBeNull()
  })

  it('reorderTabs keeps pinned tabs anchored at the front', () => {
    const { state, slice } = harness({ pinnedTabIds: ['2'] })
    slice.reorderTabs(['3', '2', '1'])
    expect(state.openTabs).toEqual(['2', '3', '1'])
  })

  it('closeOtherTabs keeps one tab (note or virtual)', () => {
    const { state, slice } = harness()
    slice.closeOtherTabs('2')
    expect(state.openTabs).toEqual(['2'])
    expect(state.activeTabId).toBe('2')
    expect(state.selectedNote).toMatchObject({ id: '2' })

    slice.closeOtherTabs(GRAPH_TAB_ID)
    expect(state.openTabs).toEqual([GRAPH_TAB_ID])
    expect(state.selectedNote).toBeNull()
  })

  it('closeTabsToRight truncates and re-activates at the boundary tab', () => {
    const { state, slice } = harness({ activeTabId: '3' })
    slice.closeTabsToRight('2')
    expect(state.openTabs).toEqual(['1', '2'])
    expect(state.activeTabId).toBe('2')
    expect(state.selectedNote).toMatchObject({ id: '2' })
  })

  it('closeAllTabs keeps only pinned tabs', () => {
    const { state, slice } = harness({ pinnedTabIds: ['2'] })
    slice.closeAllTabs()
    expect(state.openTabs).toEqual(['2'])
    expect(state.activeTabId).toBe('2')
    expect(state.selectedNote).toMatchObject({ id: '2' })
  })

  it('togglePinTab uses a single pinned slot and moves it to the front', () => {
    const { state, slice } = harness()
    slice.togglePinTab('3')
    expect(state.pinnedTabIds).toEqual(['3'])
    expect(state.openTabs[0]).toBe('3')

    slice.togglePinTab('2')
    expect(state.pinnedTabIds).toEqual(['2'])
    expect(state.openTabs[0]).toBe('2')

    slice.togglePinTab('2')
    expect(state.pinnedTabIds).toEqual([])
  })

  it('setPinnedTabs filters to open tabs and clamps to one', () => {
    const { state, slice } = harness()
    slice.setPinnedTabs(['ghost', '2', '3'])
    expect(state.pinnedTabIds).toEqual(['2'])
  })
})

describe('workspaceStoreTabs virtual tabs', () => {
  it('openGraphTab opens once and activates without a selected note', () => {
    const { state, slice } = harness()
    slice.openGraphTab()
    slice.openGraphTab()
    expect(state.openTabs.filter((t: string) => t === GRAPH_TAB_ID)).toHaveLength(1)
    expect(state.activeTabId).toBe(GRAPH_TAB_ID)
    expect(state.selectedNote).toBeNull()
  })

  it('openReleaseNotesTab opens and activates the release-notes tab', () => {
    const { state, slice } = harness()
    slice.openReleaseNotesTab()
    expect(state.openTabs).toContain(RELEASE_NOTES_TAB_ID)
    expect(state.activeTabId).toBe(RELEASE_NOTES_TAB_ID)
    expect(state.selectedNote).toBeNull()
    expect(state.selectedSnippet).toBeNull()
  })

  it('openBrowserTab toggles the browser dock and strips legacy browser tabs', () => {
    const { state, slice } = harness({
      openTabs: ['1', BROWSER_TAB_ID, '2'],
      activeTabId: BROWSER_TAB_ID,
      panes: {
        primary: { id: 'primary', tabs: ['1', BROWSER_TAB_ID, '2'], activeTabId: BROWSER_TAB_ID }
      }
    })
    slice.openBrowserTab()
    expect(useBrowserStore.getState().isDockOpen).toBe(true)
    expect(state.openTabs).toEqual(['1', '2'])
    expect(state.activeTabId).toBe('1')
  })

  it('openLuminaTab opens the AI dock and strips legacy Lumina tabs', () => {
    const { state, slice } = harness({
      openTabs: ['1', LUMINA_TAB_ID, '2'],
      activeTabId: LUMINA_TAB_ID,
      panes: {
        primary: { id: 'primary', tabs: ['1', LUMINA_TAB_ID, '2'], activeTabId: LUMINA_TAB_ID }
      }
    })
    slice.openLuminaTab()
    expect(useLuminaDockStore.getState().isOpen).toBe(true)
    expect(state.openTabs).toEqual(['1', '2'])
    // falls back to the last remaining tab
    expect(state.activeTabId).toBe('2')
  })
})
