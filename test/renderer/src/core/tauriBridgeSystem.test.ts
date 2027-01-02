import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const hoisted = vi.hoisted(() => {
  class PhysicalPosition {
    constructor(
      public x: number,
      public y: number
    ) {}
  }
  const fakeWindow = {
    minimize: vi.fn(async () => {}),
    toggleMaximize: vi.fn(async () => {}),
    isMaximized: vi.fn(async () => false),
    close: vi.fn(async () => {}),
    setBackgroundColor: vi.fn(async () => {}),
    startDragging: vi.fn(async () => {}),
    outerPosition: vi.fn(async () => ({ x: 0, y: 0 })),
    setPosition: vi.fn(async () => {}),
    onResized: vi.fn(async () => () => {})
  }
  return {
    invoke: vi.fn(async () => undefined as unknown),
    listen: vi.fn(async () => () => {}),
    fakeWindow,
    PhysicalPosition,
    fakeWebview: { setBackgroundColor: vi.fn(async () => {}) }
  }
})

vi.mock('@tauri-apps/api/core', () => ({ invoke: hoisted.invoke }))
vi.mock('@tauri-apps/api/event', () => ({ listen: hoisted.listen }))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => hoisted.fakeWindow,
  PhysicalPosition: hoisted.PhysicalPosition
}))
vi.mock('@tauri-apps/api/webview', () => ({
  getCurrentWebview: () => hoisted.fakeWebview
}))

import {
  createSystemBridge,
  markWindowResizing,
  setWindowBackgroundColor,
  minimizeWindow,
  toggleMaximizeWindow,
  closeWindow
} from '../../../../src/renderer/src/core/tauriBridgeSystem'

function makeBridge() {
  const updateListeners = new Set<(p: { status: string; data?: unknown }) => void>()
  const notifyUpdateStatus = vi.fn()
  const bridge = createSystemBridge({
    updateListeners: updateListeners as never,
    notifyUpdateStatus: notifyUpdateStatus as never
  })
  return { bridge, updateListeners, notifyUpdateStatus }
}

const originalApi = (window as unknown as { api?: Record<string, unknown> }).api

beforeEach(() => {
  vi.useFakeTimers()
  hoisted.invoke.mockReset()
  hoisted.invoke.mockResolvedValue(undefined)
  for (const fn of Object.values(hoisted.fakeWindow)) fn.mockClear()
  document.documentElement.classList.remove('is-window-resizing')
  document.documentElement.removeAttribute('data-window-maximized')
  delete (window as unknown as Record<string, unknown>).__luminaWindowOpacity
  document.documentElement.style.removeProperty('--app-opacity')
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  ;(window as unknown as { api?: Record<string, unknown> }).api = originalApi
})

describe('markWindowResizing', () => {
  it('adds the class and removes it after 120ms', () => {
    markWindowResizing()
    expect(document.documentElement.classList.contains('is-window-resizing')).toBe(true)
    vi.advanceTimersByTime(119)
    expect(document.documentElement.classList.contains('is-window-resizing')).toBe(true)
    vi.advanceTimersByTime(1)
    expect(document.documentElement.classList.contains('is-window-resizing')).toBe(false)
  })

  it('re-marking extends the freeze window', () => {
    markWindowResizing()
    vi.advanceTimersByTime(100)
    markWindowResizing()
    vi.advanceTimersByTime(100)
    expect(document.documentElement.classList.contains('is-window-resizing')).toBe(true)
    vi.advanceTimersByTime(20)
    expect(document.documentElement.classList.contains('is-window-resizing')).toBe(false)
  })
})

describe('window control fallbacks (browser runtime)', () => {
  it('setWindowBackgroundColor is a no-op without Tauri', async () => {
    await setWindowBackgroundColor('#112233')
    expect(hoisted.fakeWindow.setBackgroundColor).not.toHaveBeenCalled()
    expect(hoisted.fakeWebview.setBackgroundColor).not.toHaveBeenCalled()
  })

  it('minimize/close fall back to window.api', async () => {
    const minimize = vi.fn()
    const closeWindowApi = vi.fn()
    const toggleMaximize = vi.fn()
    ;(window as unknown as { api: Record<string, unknown> }).api = {
      ...(originalApi as Record<string, unknown>),
      minimize,
      closeWindow: closeWindowApi,
      toggleMaximize
    }
    await minimizeWindow()
    expect(minimize).toHaveBeenCalledTimes(1)
    await closeWindow()
    expect(closeWindowApi).toHaveBeenCalledTimes(1)
    await toggleMaximizeWindow()
    expect(toggleMaximize).toHaveBeenCalledTimes(1)
    expect(document.documentElement.classList.contains('is-window-resizing')).toBe(true)
  })

  it('bridge window controls are browser-safe no-ops', async () => {
    const { bridge } = makeBridge()
    await expect(bridge.isMaximized()).resolves.toBe(false)
    await expect(bridge.getWindowPosition()).resolves.toEqual({ x: 0, y: 0 })
    await expect(bridge.setWindowPosition(10, 20)).resolves.toBeUndefined()
    await expect(bridge.startWindowDrag()).resolves.toBeUndefined()
    await expect(bridge.moveWindow(5, 5)).resolves.toBeUndefined()
    await expect(bridge.setWindowBackgroundColor('#aabbcc')).resolves.toBeUndefined()
    expect(hoisted.fakeWindow.setPosition).not.toHaveBeenCalled()
    expect(hoisted.fakeWindow.startDragging).not.toHaveBeenCalled()
  })

  it('onMaximizedChange returns a no-op unsubscribe in browser mode', () => {
    const { bridge } = makeBridge()
    const cb = vi.fn()
    const unsubscribe = bridge.onMaximizedChange(cb)
    expect(cb).not.toHaveBeenCalled()
    expect(() => unsubscribe()).not.toThrow()
    expect(hoisted.fakeWindow.onResized).not.toHaveBeenCalled()
  })
})

describe('createSystemBridge dialogs and misc', () => {
  it('confirmDelete proxies window.confirm with a default message', async () => {
    const { bridge } = makeBridge()
    const confirmSpy = vi.spyOn(window, 'confirm').mockImplementation(() => true)
    await expect(bridge.confirmDelete('Delete this?')).resolves.toBe(true)
    expect(confirmSpy).toHaveBeenCalledWith('Delete this?')
    confirmSpy.mockImplementation(() => false)
    await expect(bridge.confirmDelete('')).resolves.toBe(false)
    expect(confirmSpy).toHaveBeenLastCalledWith('Are you sure?')
  })

  it('confirmWorkspaceChange always resolves true; openDevTools is a no-op', async () => {
    const { bridge } = makeBridge()
    await expect(bridge.confirmWorkspaceChange()).resolves.toBe(true)
    await expect(bridge.openDevTools()).resolves.toBeUndefined()
    expect(typeof bridge.onAppError()).toBe('function')
    expect(typeof bridge.onToggleCommandPalette()).toBe('function')
  })

  it('openFile invokes the file dialog command', async () => {
    const { bridge } = makeBridge()
    await bridge.openFile()
    expect(hoisted.invoke).toHaveBeenCalledWith('open_file_dialog')
  })

  it('getVersion falls back to the bundled version in browser mode', async () => {
    const { bridge } = makeBridge()
    await expect(bridge.getVersion()).resolves.toBe('1.1.2')
  })

  it('isPackaged mirrors import.meta.env.DEV', async () => {
    const { bridge } = makeBridge()
    await expect(bridge.isPackaged()).resolves.toBe(!(import.meta as unknown as { env: { DEV: boolean } }).env.DEV)
  })

  it('terminalAttach reports missing sessions; isCapsLockOn is false', async () => {
    const { bridge } = makeBridge()
    await expect(bridge.terminalAttach()).resolves.toEqual({ exists: false })
    await expect(bridge.isCapsLockOn()).resolves.toBe(false)
  })
})

describe('createSystemBridge opacity', () => {
  it('defaults to 1.0 before any set', async () => {
    const { bridge } = makeBridge()
    await expect(bridge.getWindowOpacity()).resolves.toBe(1.0)
  })

  it('normalizes values into [0.2, 1.0] and mirrors to the CSS variable', async () => {
    const { bridge } = makeBridge()
    await expect(bridge.setWindowOpacity(0.5)).resolves.toBe(true)
    expect(document.documentElement.style.getPropertyValue('--app-opacity')).toBe('0.5')
    await expect(bridge.getWindowOpacity()).resolves.toBe(0.5)

    await bridge.setWindowOpacity(50)
    await expect(bridge.getWindowOpacity()).resolves.toBe(0.5)

    await bridge.setWindowOpacity(2)
    await expect(bridge.getWindowOpacity()).resolves.toBe(0.2)

    await bridge.setWindowOpacity(0.05)
    await expect(bridge.getWindowOpacity()).resolves.toBe(0.2)
  })

  it('falls back to 1.0 for non-numeric input', async () => {
    const { bridge } = makeBridge()
    await bridge.setWindowOpacity('abc' as never)
    await expect(bridge.getWindowOpacity()).resolves.toBe(1.0)
  })
})

describe('createSystemBridge terminal and shortcuts', () => {
  it('terminal commands map to PTY IPC', async () => {
    const { bridge } = makeBridge()
    await bridge.terminalGetAvailableShells()
    await bridge.terminalSpawn({ shell: 'bash' })
    await bridge.terminalWrite({ sessionId: 's1', data: 'ls\n' })
    await bridge.terminalResize({ sessionId: 's1', cols: 80, rows: 24 })
    await bridge.terminalKill('s1')
    expect(hoisted.invoke.mock.calls).toEqual([
      ['terminal_get_shells'],
      ['terminal_spawn', { payload: { shell: 'bash' } }],
      ['pty_write_tauri', { sessionId: 's1', data: 'ls\n' }],
      ['pty_resize_tauri', { sessionId: 's1', cols: 80, rows: 24 }],
      ['pty_kill_tauri', { sessionId: 's1' }]
    ])
  })

  it('onTerminalData/onTerminalExit are no-ops in browser mode', () => {
    const { bridge } = makeBridge()
    const dataCb = vi.fn()
    const exitCb = vi.fn()
    const offData = bridge.onTerminalData('s1', dataCb)
    const offExit = bridge.onTerminalExit('s1', exitCb)
    expect(hoisted.listen).not.toHaveBeenCalled()
    expect(() => offData()).not.toThrow()
    expect(() => offExit()).not.toThrow()
    expect(dataCb).not.toHaveBeenCalled()
    expect(exitCb).not.toHaveBeenCalled()
  })

  it('global shortcut toggles swallow IPC failures', async () => {
    const { bridge } = makeBridge()
    hoisted.invoke.mockRejectedValue(new Error('no tauri'))
    await expect(bridge.pauseGlobalShortcuts()).resolves.toBeUndefined()
    await expect(bridge.resumeGlobalShortcuts()).resolves.toBeUndefined()
    await expect(bridge.syncGlobalSpotlightShortcut()).resolves.toBeUndefined()
    expect(hoisted.invoke.mock.calls).toEqual([
      ['pause_live_voice_hotkey'],
      ['resume_live_voice_hotkey'],
      ['sync_live_voice_hotkey', { shortcut: null }]
    ])
  })
})

describe('createSystemBridge updater', () => {
  const release = (overrides: Record<string, unknown> = {}) => ({
    id: 7,
    tag_name: 'v1.2.0',
    name: 'Lumina 1.2',
    body: 'release notes',
    html_url: 'https://github.com/Saboor-Hamedi/lumina/releases/tag/v1.2.0',
    published_at: '2026-01-01T00:00:00Z',
    prerelease: false,
    draft: false,
    assets: [
      {
        name: 'Lumina-Setup.exe',
        browser_download_url: 'https://example.dev/Lumina-Setup.exe',
        size: 424242,
        digest: 'sha256:deadbeef'
      }
    ],
    ...overrides
  })

  it('getGithubReleases maps the REST fallback, filters drafts and strips sha256 prefixes', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => [
        release(),
        release({ id: 8, tag_name: 'v1.1.2', draft: false }),
        release({ id: 9, tag_name: 'v9.9.9', draft: true })
      ]
    }))
    vi.stubGlobal('fetch', fetchMock)
    const { bridge } = makeBridge()

    const data = await bridge.getGithubReleases()
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.github.com/repos/Saboor-Hamedi/brinsharp/releases?per_page=25',
      { headers: { Accept: 'application/vnd.github+json' } }
    )
    expect(data).toMatchObject({
      currentVersion: '1.1.2',
      latestVersion: '1.2.0',
      updateAvailable: true,
      fromCache: false
    })
    expect(data.releases).toHaveLength(2)
    expect(data.releases[0]).toMatchObject({
      version: '1.2.0',
      isLatest: true,
      isInstalled: false,
      isNewerThanCurrent: true
    })
    expect(data.releases[0].assets[0]).toMatchObject({
      name: 'Lumina-Setup.exe',
      browserDownloadUrl: 'https://example.dev/Lumina-Setup.exe',
      size: 424242,
      sha256: 'deadbeef'
    })
    expect(data.releases[1]).toMatchObject({ version: '1.1.2', isInstalled: true })
  })

  it('getGithubReleases returns null on HTTP failure or a non-array payload', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, json: async () => ({}) }))
    )
    const { bridge } = makeBridge()
    await expect(bridge.getGithubReleases()).resolves.toBeNull()

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => ({ message: 'nope' }) }))
    )
    await expect(bridge.getGithubReleases()).resolves.toBeNull()
  })

  it('checkForUpdates announces a newer release and dispatches the detected event', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => release() }))
    )
    const { bridge, notifyUpdateStatus } = makeBridge()
    const onDetected = vi.fn()
    window.addEventListener('lumina-update-detected', onDetected)

    const res = await bridge.checkForUpdates()
    expect(res).toMatchObject({ updateAvailable: true, version: '1.2.0' })
    expect(notifyUpdateStatus).toHaveBeenCalledWith('checking')
    expect(notifyUpdateStatus).toHaveBeenCalledWith(
      'available',
      expect.objectContaining({ version: '1.2.0', releaseNotes: 'release notes' })
    )
    expect(onDetected).toHaveBeenCalledTimes(1)
    const detail = (onDetected.mock.calls[0][0] as CustomEvent).detail
    expect(detail).toEqual({ version: '1.2.0' })
    window.removeEventListener('lumina-update-detected', onDetected)
  })

  it('checkForUpdates reports not-available when already current or the fetch fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => release({ tag_name: 'v1.1.2' }) }))
    )
    const first = makeBridge()
    await expect(first.bridge.checkForUpdates()).resolves.toEqual({ updateAvailable: false })
    expect(first.notifyUpdateStatus).toHaveBeenCalledWith('not-available', { version: '1.1.2' })

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, json: async () => ({}) }))
    )
    const second = makeBridge()
    await expect(second.bridge.checkForUpdates()).resolves.toEqual({ updateAvailable: false })
    expect(second.notifyUpdateStatus).toHaveBeenCalledWith('not-available', { version: '1.1.2' })
  })

  it('downloadUpdate without a picked asset opens the release page via IPC', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => release({ assets: [], html_url: 'https://example.dev/rel' })
      }))
    )
    const { bridge, notifyUpdateStatus } = makeBridge()
    await bridge.checkForUpdates()
    notifyUpdateStatus.mockClear()
    hoisted.invoke.mockClear()

    await bridge.downloadUpdate()
    expect(hoisted.invoke).toHaveBeenCalledWith('open_path_in_os', {
      path: 'https://example.dev/rel'
    })
    expect(notifyUpdateStatus).toHaveBeenCalledWith(
      'available',
      expect.objectContaining({ version: '1.2.0' })
    )
  })

  it('downloadUpdate on a fresh bridge opens the default releases page', async () => {
    const { bridge, notifyUpdateStatus } = makeBridge()
    await bridge.downloadUpdate()
    expect(hoisted.invoke).toHaveBeenCalledWith('open_path_in_os', {
      path: 'https://github.com/Saboor-Hamedi/brinsharp/releases'
    })
    expect(notifyUpdateStatus).toHaveBeenCalledWith('not-available')
  })

  it('quitAndInstall falls back to opening the release URL without a downloaded installer', async () => {
    const { bridge } = makeBridge()
    await bridge.quitAndInstall()
    expect(hoisted.invoke).toHaveBeenCalledWith('open_path_in_os', {
      path: 'https://github.com/Saboor-Hamedi/brinsharp/releases'
    })
  })

  it('cancelUpdate swallows IPC failures', async () => {
    hoisted.invoke.mockRejectedValue(new Error('nope'))
    const { bridge } = makeBridge()
    await expect(bridge.cancelUpdate()).resolves.toBeUndefined()
    expect(hoisted.invoke).toHaveBeenCalledWith('cancel_app_update')
  })

  it('onUpdateStatus subscribes and unsubscribes listeners', () => {
    const { bridge, updateListeners } = makeBridge()
    const cb = vi.fn()
    const unsubscribe = bridge.onUpdateStatus(cb as never)
    expect(updateListeners.has(cb as never)).toBe(true)
    unsubscribe()
    expect(updateListeners.has(cb as never)).toBe(false)
  })
})
