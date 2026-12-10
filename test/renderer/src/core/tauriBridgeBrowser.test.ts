import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const { invokeMock, listenMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(async (..._args: any[]) => undefined as unknown),
  listenMock: vi.fn(async (..._args: any[]) => () => {})
}))

vi.mock('@tauri-apps/api/core', () => ({ invoke: invokeMock }))
vi.mock('@tauri-apps/api/event', () => ({ listen: listenMock }))

import { createBrowserBridge } from '../../../../src/renderer/src/core/tauriBridgeBrowser'

const bridge = () => createBrowserBridge()

beforeEach(() => {
  invokeMock.mockReset()
  invokeMock.mockResolvedValue(undefined)
  listenMock.mockReset()
  listenMock.mockResolvedValue(vi.fn())
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('createBrowserBridge native browser commands', () => {
  it('openInAppBrowser passes title or null', async () => {
    await bridge().openInAppBrowser('https://example.dev', 'Example')
    expect(invokeMock).toHaveBeenCalledWith('open_in_app_browser', {
      url: 'https://example.dev',
      title: 'Example'
    })
    await bridge().openInAppBrowser('https://example.dev')
    expect(invokeMock).toHaveBeenLastCalledWith('open_in_app_browser', {
      url: 'https://example.dev',
      title: null
    })
  })

  it('syncs tabs/bounds with zoom defaulting to null', async () => {
    const bounds = { x: 1, y: 2, width: 800, height: 600 }
    await bridge().browserSyncTab('t1', 'https://a.dev', bounds, true)
    expect(invokeMock).toHaveBeenCalledWith('browser_sync_tab', {
      tabId: 't1',
      url: 'https://a.dev',
      bounds,
      visible: true,
      zoom: null
    })
    await bridge().browserSetBounds('t1', bounds, false, 1.25)
    expect(invokeMock).toHaveBeenLastCalledWith('browser_set_bounds', {
      tabId: 't1',
      bounds,
      visible: false,
      zoom: 1.25
    })
  })

  it('maps the remaining browser control commands', async () => {
    const b = bridge()
    await b.browserSetZoom('t1', 0.9)
    await b.browserNavigate('t1', 'https://b.dev')
    await b.browserHistoryNav('t1', 'back')
    await b.browserHideAll()
    await b.browserCloseAll()
    await b.browserCloseTab('t1')
    await b.browserSuspendInactive()
    await b.browserSuspendInactive('keep-me')
    await b.browserFocusActive()
    await b.browserFocusMain()
    await b.browserAutofillLogin('t1', 'user', 'pass')
    await b.closeInAppBrowser()
    expect(invokeMock.mock.calls.map((c: unknown[]) => c[0])).toEqual([
      'browser_set_zoom',
      'browser_navigate',
      'browser_history_nav',
      'browser_hide_all',
      'browser_close_all',
      'browser_close_tab',
      'browser_suspend_inactive',
      'browser_suspend_inactive',
      'browser_focus_active',
      'browser_focus_main',
      'browser_autofill_login',
      'close_in_app_browser'
    ])
    expect(invokeMock).toHaveBeenCalledWith('browser_suspend_inactive', { keepTabId: null })
    expect(invokeMock).toHaveBeenCalledWith('browser_suspend_inactive', { keepTabId: 'keep-me' })
    expect(invokeMock).toHaveBeenCalledWith('browser_autofill_login', {
      tabId: 't1',
      username: 'user',
      password: 'pass'
    })
  })
})

describe('createBrowserBridge history commands', () => {
  it('records history with null defaults', async () => {
    await bridge().browserHistoryRecord('https://a.dev')
    expect(invokeMock).toHaveBeenCalledWith('browser_history_record', {
      url: 'https://a.dev',
      title: null,
      searchQuery: null
    })
  })

  it('defaults history search to empty query and limit 100', async () => {
    await bridge().browserHistorySearch()
    expect(invokeMock).toHaveBeenCalledWith('browser_history_search', { query: '', limit: 100 })
    await bridge().browserHistorySearch('rust', 5)
    expect(invokeMock).toHaveBeenLastCalledWith('browser_history_search', {
      query: 'rust',
      limit: 5
    })
  })

  it('delete/update/clear history commands', async () => {
    const b = bridge()
    await b.browserHistoryUpdateTitle('https://a.dev', 'A')
    await b.browserHistoryDelete(3)
    await b.browserHistoryDelete(undefined, 'https://b.dev')
    await b.browserHistoryClear()
    expect(invokeMock.mock.calls).toEqual([
      ['browser_history_update_title', { url: 'https://a.dev', title: 'A' }],
      ['browser_history_delete', { id: 3, url: null }],
      ['browser_history_delete', { id: null, url: 'https://b.dev' }],
      ['browser_history_clear']
    ])
  })
})

describe('createBrowserBridge event listeners', () => {
  it('onInAppBrowserClosed fires the callback and unsubscribes on cleanup', async () => {
    const unlisten = vi.fn()
    let handler: (() => void) | null = null
    listenMock.mockImplementation(async (_event: string, cb: () => void) => {
      handler = cb
      return unlisten
    })
    const cb = vi.fn()
    const cleanup = bridge().onInAppBrowserClosed(cb)
    await vi.waitFor(() => expect(handler).not.toBeNull())
    handler!()
    expect(cb).toHaveBeenCalledTimes(1)
    cleanup()
    expect(unlisten).toHaveBeenCalledTimes(1)
  })

  it('cleanup before listen resolves still unlistens once the promise settles', async () => {
    const unlisten = vi.fn()
    let resolveListen: ((fn: () => void) => void) | null = null
    listenMock.mockImplementation(
      () =>
        new Promise<() => void>((resolve) => {
          resolveListen = resolve
        })
    )
    const cleanup = bridge().onInAppBrowserClosed(vi.fn())
    cleanup()
    resolveListen!(unlisten)
    await vi.waitFor(() => expect(unlisten).toHaveBeenCalledTimes(1))
  })

  it('onInAppBrowserBounds forwards payloads and ignores empty events', async () => {
    let handler: ((ev: { payload?: unknown }) => void) | null = null
    listenMock.mockImplementation(async (_event: string, cb: (ev: { payload?: unknown }) => void) => {
      handler = cb
      return () => {}
    })
    const cb = vi.fn()
    bridge().onInAppBrowserBounds(cb)
    await vi.waitFor(() => expect(handler).not.toBeNull())
    handler!({})
    expect(cb).not.toHaveBeenCalled()
    handler!({ payload: { x: 1, y: 2, width: 3, height: 4 } })
    expect(cb).toHaveBeenCalledWith({ x: 1, y: 2, width: 3, height: 4 })
  })

  it('swallows listen failures', async () => {
    listenMock.mockRejectedValue(new Error('nope'))
    const cleanup = bridge().onInAppBrowserClosed(vi.fn())
    expect(() => cleanup()).not.toThrow()
    await Promise.resolve()
  })
})

describe('createBrowserBridge demo site commands', () => {
  it('passes payloads through for save/read/open', async () => {
    const payload = { slug: 's', title: 'T', description: 'D', files: [] }
    await bridge().saveDemoSite(payload as never)
    expect(invokeMock).toHaveBeenCalledWith('save_demo_site', payload)
    await bridge().getDemoSitePreviewUrl('s')
    expect(invokeMock).toHaveBeenLastCalledWith('get_demo_site_preview_url', { slug: 's' })
    await bridge().readDemoSiteFiles('s')
    expect(invokeMock).toHaveBeenLastCalledWith('read_demo_site_files', { slug: 's' })
    await bridge().openDemoSiteFolder('s')
    expect(invokeMock).toHaveBeenLastCalledWith('open_demo_site_folder', { slug: 's' })
  })

  it('downloadDemoSiteZip cancels when there are no entries', async () => {
    invokeMock.mockResolvedValueOnce([])
    const res = await bridge().downloadDemoSiteZip('mysite')
    expect(res).toEqual({ canceled: true, success: false })
    expect(invokeMock).toHaveBeenCalledTimes(1)
  })

  it('downloadDemoSiteZip cancels when the save dialog is dismissed', async () => {
    invokeMock
      .mockResolvedValueOnce([{ name: 'index.html', text: '<h1>x</h1>' }])
      .mockResolvedValueOnce(null)
    const res = await bridge().downloadDemoSiteZip('mysite')
    expect(res).toEqual({ canceled: true, success: false })
    expect(invokeMock).toHaveBeenLastCalledWith('export_pick_save_path', {
      title: 'Download Demo Website (ZIP)',
      defaultName: 'mysite.zip',
      filterName: 'ZIP Archive',
      extensions: ['zip']
    })
  })

  it('downloadDemoSiteZip writes the zip with the picked path and entries', async () => {
    const entries = [{ name: 'index.html', text: '<h1>x</h1>' }]
    invokeMock
      .mockResolvedValueOnce(entries)
      .mockResolvedValueOnce('/tmp/mysite.zip')
      .mockResolvedValueOnce({ success: true, filePath: '/tmp/mysite.zip', totalBytes: 12, entryCount: 1 })
    const res = await bridge().downloadDemoSiteZip('mysite')
    expect(res).toMatchObject({ success: true, filePath: '/tmp/mysite.zip' })
    expect(invokeMock).toHaveBeenLastCalledWith('export_write_zip', {
      filePath: '/tmp/mysite.zip',
      entries
    })
  })

  it('publishDemoSite posts files (excluding site.json) and returns the share response', async () => {
    invokeMock.mockResolvedValueOnce([
      { name: 'index.html', text: '<h1>x</h1>' },
      { name: 'site.json', text: '{}' },
      { name: 'app.js', text: 'console.log(1)' }
    ])
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ url: 'https://share.luminatabula.com/s/abc' })
    }))
    vi.stubGlobal('fetch', fetchMock)

    const res = await bridge().publishDemoSite('mysite', 'My Site')
    expect(res).toMatchObject({ url: 'https://share.luminatabula.com/s/abc' })
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://share.luminatabula.com/api/publish')
    expect(JSON.parse(String(init.body))).toEqual({
      slug: 'mysite',
      title: 'My Site',
      files: [
        { path: 'index.html', content: '<h1>x</h1>' },
        { path: 'app.js', content: 'console.log(1)' }
      ]
    })
  })

  it('publishDemoSite defaults the title to the slug and surfaces server errors', async () => {
    invokeMock.mockResolvedValueOnce([{ name: 'index.html', text: 'x' }])
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ url: 'https://share/x' })
      }))
    )
    await bridge().publishDemoSite('onlyslug')
    const init = (fetch as ReturnType<typeof vi.fn>).mock.calls[0][1] as RequestInit
    expect(JSON.parse(String(init.body)).title).toBe('onlyslug')

    invokeMock.mockResolvedValueOnce([{ name: 'index.html', text: 'x' }])
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 500,
        json: async () => ({ error: 'server exploded' })
      }))
    )
    await expect(bridge().publishDemoSite('mysite')).rejects.toThrow('server exploded')
  })

  it('publishDemoSite throws when no files exist', async () => {
    invokeMock.mockResolvedValueOnce([])
    await expect(bridge().publishDemoSite('empty')).rejects.toThrow(
      'No website files found to publish.'
    )
  })
})
