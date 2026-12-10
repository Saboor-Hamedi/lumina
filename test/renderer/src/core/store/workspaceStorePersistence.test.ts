import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// The real workspace store pulls in the Dexie cache module; stub it like
// the workspaceStore suite does.
vi.mock('../../../../../src/renderer/src/core/db/cache', () => ({
  cacheSnippets: vi.fn(() => Promise.resolve()),
  getCachedSnippets: vi.fn(() => Promise.resolve([]))
}))

import { useWorkspaceStore } from '../../../../../src/renderer/src/core/store/workspaceStore'
// Note: workspaceStore.ts already calls attachWorkspacePersistence(useWorkspaceStore)
// at module import — attaching again here would double every debounced save.
import { useSettingsStore } from '../../../../../src/renderer/src/core/store/SettingStore'
import { workspaceRuntime } from '../../../../../src/renderer/src/core/store/workspaceStoreTypes'

type Api = Record<string, unknown>
const originalApi = (window as unknown as { api?: Api }).api
let saveSettingMock: ReturnType<typeof vi.fn>
let updateSettingSpy: ReturnType<typeof vi.spyOn>

function resetWorkspace(patch: Record<string, unknown> = {}): void {
  useWorkspaceStore.setState({
    notes: [],
    snippets: [],
    openTabs: [],
    activeTabId: null,
    pinnedTabIds: [],
    isLoading: false,
    focusedPane: 'primary',
    panes: { primary: { id: 'primary', tabs: [], activeTabId: null } },
    splitTree: { kind: 'leaf', paneId: 'primary' },
    ...patch
  } as never)
}

beforeEach(() => {
  vi.useFakeTimers()
  workspaceRuntime.hasLoadedWorkspaceOnce = false
  saveSettingMock = vi.fn(async () => true)
  ;(window as unknown as { api?: Api }).api = {
    ...(originalApi as Api),
    saveSetting: saveSettingMock
  }
  updateSettingSpy = vi.spyOn(useSettingsStore.getState(), 'updateSetting')
  resetWorkspace()
  // drop any debounced saves scheduled by the reset itself
  vi.clearAllTimers()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  ;(window as unknown as { api?: Api }).api = originalApi
})

const openTabsCalls = () =>
  updateSettingSpy.mock.calls.filter((c: unknown[]) => c[0] === 'openTabs')
const pinnedCalls = () =>
  updateSettingSpy.mock.calls.filter((c: unknown[]) => c[0] === 'pinnedTabIds')

describe('attachWorkspacePersistence', () => {
  it('does not persist tab changes before the workspace first initializes', async () => {
    resetWorkspace({ openTabs: ['1'] })
    // still no notes and never loaded: subscriber gate stays closed
    await vi.advanceTimersByTimeAsync(0)
    resetWorkspace({ openTabs: ['1', '2'] })
    await vi.advanceTimersByTimeAsync(1_000)
    expect(openTabsCalls()).toHaveLength(0)
  })

  it('debounces openTabs saves (800ms) once notes are present', async () => {
    resetWorkspace({ notes: [{ id: '1' }], openTabs: ['1'] })
    await vi.advanceTimersByTimeAsync(0)
    updateSettingSpy.mockClear()

    resetWorkspace({ openTabs: ['1', '2'] })
    await vi.advanceTimersByTimeAsync(400)
    resetWorkspace({ openTabs: ['1', '2', '3'] })
    await vi.advanceTimersByTimeAsync(400)
    expect(openTabsCalls()).toHaveLength(0)

    await vi.advanceTimersByTimeAsync(400)
    const calls = openTabsCalls()
    expect(calls).toHaveLength(1)
    expect(calls[0][1]).toEqual(['1', '2', '3'])
  })

  it('debounces pinnedTabIds saves (800ms)', async () => {
    resetWorkspace({ notes: [{ id: '1' }], openTabs: ['1'] })
    await vi.advanceTimersByTimeAsync(0)
    updateSettingSpy.mockClear()

    resetWorkspace({ pinnedTabIds: ['1'] })
    await vi.advanceTimersByTimeAsync(800)
    expect(pinnedCalls()).toHaveLength(1)
    expect(pinnedCalls()[0][1]).toEqual(['1'])
  })

  it('persists lastNoteId via saveSetting after 1200ms and mirrors it onto settings', async () => {
    resetWorkspace({ notes: [{ id: '1' }, { id: '2' }], openTabs: ['1', '2'], activeTabId: '1' })
    await vi.advanceTimersByTimeAsync(0)
    saveSettingMock.mockClear()

    resetWorkspace({ activeTabId: '2' })
    await vi.advanceTimersByTimeAsync(1_200)
    expect(saveSettingMock).toHaveBeenCalledWith('lastNoteId', '2')
    expect((useSettingsStore.getState().settings as Record<string, unknown>).lastNoteId).toBe('2')
  })

  it('persists split layout (500ms) and null when the split collapses', async () => {
    const splitTree = {
      kind: 'split',
      id: 'root',
      direction: 'vertical',
      ratio: 0.5,
      first: { kind: 'leaf', paneId: 'primary' },
      second: { kind: 'leaf', paneId: 'secondary' }
    }
    const panes = {
      primary: { id: 'primary', tabs: ['1'], activeTabId: '1' },
      secondary: { id: 'secondary', tabs: ['2'], activeTabId: '2' }
    }
    resetWorkspace({ notes: [{ id: '1' }, { id: '2' }] })
    await vi.advanceTimersByTimeAsync(0)
    updateSettingSpy.mockClear()

    resetWorkspace({ splitTree, panes, focusedPane: 'secondary' })
    await vi.advanceTimersByTimeAsync(500)
    const layoutCalls = updateSettingSpy.mock.calls.filter((c: unknown[]) => c[0] === 'splitLayout')
    expect(layoutCalls.length).toBeGreaterThan(0)
    expect(layoutCalls[0][1]).toMatchObject({ splitTree, panes, focusedPane: 'secondary' })

    // the spy lived on the pre-save state object; re-spy on the current one
    updateSettingSpy = vi.spyOn(useSettingsStore.getState(), 'updateSetting')
    updateSettingSpy.mockClear()
    resetWorkspace({ splitTree: { kind: 'leaf', paneId: 'primary' }, panes: { primary: panes.primary }, focusedPane: 'primary' })
    await vi.advanceTimersByTimeAsync(500)
    const collapsed = updateSettingSpy.mock.calls.filter((c: unknown[]) => c[0] === 'splitLayout')
    expect(collapsed.length).toBeGreaterThan(0)
    expect(collapsed[0][1]).toBeNull()
  })

  it('flushes pending debounced saves synchronously on beforeunload', async () => {
    resetWorkspace({ notes: [{ id: '1' }, { id: '2' }], openTabs: ['1'] })
    await vi.advanceTimersByTimeAsync(0)
    saveSettingMock.mockClear()

    resetWorkspace({ openTabs: ['1', '2'] })
    window.dispatchEvent(new Event('beforeunload'))
    expect(saveSettingMock).toHaveBeenCalledWith('openTabs', ['1', '2'])
  })

  it('ignores state changes while the workspace is loading', async () => {
    resetWorkspace({ notes: [{ id: '1' }], openTabs: ['1'] })
    await vi.advanceTimersByTimeAsync(0)
    updateSettingSpy.mockClear()
    vi.clearAllTimers()

    resetWorkspace({ isLoading: true, openTabs: ['1', '2'] })
    await vi.advanceTimersByTimeAsync(1_000)
    expect(openTabsCalls()).toHaveLength(0)
  })
})
