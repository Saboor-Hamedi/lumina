import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import {
  applySiteFileEdits,
  readSiteFilesTool,
  patchSiteFileTool,
  LUMINA_SITE_UPDATED_EVENT
} from '../../../../../src/renderer/src/features/AI/tools/createDemoWebsite'
import { buildSiteSrcDoc } from '../../../../../src/renderer/src/features/AI/services/siteBundler'
import { LuminaSiteBadge } from '../../../../../src/renderer/src/features/AI/components/LuminaSiteBadge'
import { useBrowserStore } from '../../../../../src/renderer/src/features/browser/utils/browserStore'
import {
  useWorkspaceStore,
  BROWSER_TAB_ID
} from '../../../../../src/renderer/src/core/store/workspaceStore'

describe('Web Canvas in-place updates & Gemini-style Canvas preview', () => {
  let siteFiles: Array<{ name: string; text: string }>
  let readDemoSiteFilesMock: ReturnType<typeof vi.fn>
  let writeDemoSiteFileMock: ReturnType<typeof vi.fn>
  let getDemoSitePreviewUrlMock: ReturnType<typeof vi.fn>
  let openInAppBrowserMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.clearAllMocks()
    // Start from a clean Lumina Browser / workspace state (same reset as browser.test.ts)
    useBrowserStore.setState({
      tabs: [{ id: 'btab-home', url: '', title: 'New Tab', createdAt: 1 }],
      activeTabId: 'btab-home',
      searchEngine: 'google',
      history: [],
      savedAccounts: [],
      hydrated: true
    })
    useWorkspaceStore.setState({
      openTabs: [],
      activeTabId: null
    })
    siteFiles = [
      {
        name: 'index.html',
        text: '<!doctype html><html><head><link rel="stylesheet" href="styles.css" /></head><body><h1>Old Title</h1><script src="app.js" defer></script></body></html>'
      },
      {
        name: 'styles.css',
        text: 'body { background: #111; color: #eee; }\nh1 { color: #a78bfa; }'
      },
      {
        name: 'app.js',
        text: 'console.log("ready");'
      }
    ]

    readDemoSiteFilesMock = vi.fn(async () => siteFiles.map((f) => ({ ...f })))
    getDemoSitePreviewUrlMock = vi.fn(async (slug: string) => `http://127.0.0.1:4321/${slug}/index.html`)
    openInAppBrowserMock = vi.fn(async () => ({ x: 64, y: 74, width: 1152, height: 672 }))
    writeDemoSiteFileMock = vi.fn(async ({ slug, title, description, path, content }: any) => {
      const idx = siteFiles.findIndex((f) => f.name === path)
      if (idx >= 0) siteFiles[idx] = { name: path, text: content }
      else siteFiles.push({ name: path, text: content })

      const stats = siteFiles.map((f) => ({
        path: f.name,
        lines: f.text.split('\n').length,
        bytes: f.text.length
      }))
      return {
        slug,
        title: title || slug,
        description: description || '',
        path,
        previewUrl: `http://127.0.0.1:4321/${slug}/index.html`,
        fileCount: stats.length,
        totalLines: stats.reduce((a, b) => a + b.lines, 0),
        totalBytes: stats.reduce((a, b) => a + b.bytes, 0),
        files: stats
      }
    })

    ;(window as any).api = {
      ...(window as any).api,
      readDemoSiteFiles: readDemoSiteFilesMock,
      writeDemoSiteFile: writeDemoSiteFileMock,
      getDemoSitePreviewUrl: getDemoSitePreviewUrlMock,
      openInAppBrowser: openInAppBrowserMock
    }
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  describe('applySiteFileEdits', () => {
    it('patches exact snippets while preserving untouched lines and CRLF endings', () => {
      const original = 'body {\r\n  color: #111;\r\n  background: #fff;\r\n}'
      const res = applySiteFileEdits(original, [
        { search: 'background: #fff;', replace: 'background: #0f172a;' }
      ])
      expect(res.ok).toBe(true)
      if (res.ok) {
        expect(res.appliedCount).toBe(1)
        expect(res.content).toBe('body {\r\n  color: #111;\r\n  background: #0f172a;\r\n}')
      }
    })

    it('rejects missing or ambiguous search snippets cleanly', () => {
      const missing = applySiteFileEdits('<h1>Hi</h1>', [{ search: '<h2>Bye</h2>', replace: 'x' }])
      expect(missing.ok).toBe(false)

      const ambiguous = applySiteFileEdits('<p>a</p>\n<p>a</p>', [{ search: '<p>a</p>', replace: '<p>b</p>' }])
      expect(ambiguous.ok).toBe(false)

      const replaceAllRes = applySiteFileEdits('<p>a</p>\n<p>a</p>', [
        { search: '<p>a</p>', replace: '<p>b</p>', replaceAll: true }
      ])
      expect(replaceAllRes.ok).toBe(true)
      if (replaceAllRes.ok) {
        expect(replaceAllRes.content).toBe('<p>b</p>\n<p>b</p>')
      }
    })
  })

  describe('readSiteFilesTool & patchSiteFileTool', () => {
    it('reads existing site files and applies surgical patches without rewriting other files', async () => {
      const readRes = await (readSiteFilesTool as any).execute({ slug: 'demo-site' })
      expect(readRes.success).toBe(true)
      expect(readRes.fileCount).toBe(3)
      expect(readRes.files[0].path).toBe('index.html')

      const updatedListener = vi.fn()
      window.addEventListener(LUMINA_SITE_UPDATED_EVENT, updatedListener)

      const patchRes = await (patchSiteFileTool as any).execute({
        slug: 'demo-site',
        path: 'index.html',
        edits: [{ search: '<h1>Old Title</h1>', replace: '<h1>New Title</h1>' }],
        done: true
      })

      window.removeEventListener(LUMINA_SITE_UPDATED_EVENT, updatedListener)

      expect(patchRes.success).toBe(true)
      expect(patchRes.appliedEdits).toBe(1)
      expect(writeDemoSiteFileMock).toHaveBeenCalledTimes(1)
      expect(siteFiles.find((f) => f.name === 'index.html')?.text).toContain('<h1>New Title</h1>')
      // Untouched CSS & JS remain byte-for-byte identical
      expect(siteFiles.find((f) => f.name === 'styles.css')?.text).toContain('color: #a78bfa;')
      expect(siteFiles.find((f) => f.name === 'app.js')?.text).toBe('console.log("ready");')
      expect(updatedListener).toHaveBeenCalledTimes(1)
    })
  })

  describe('buildSiteSrcDoc', () => {
    it('inlines CSS, JS (escaping </script>), and local JSON fetch shim', () => {
      const html = buildSiteSrcDoc([
        {
          path: 'index.html',
          content:
            '<!doctype html><html><head><link rel="stylesheet" href="styles.css" /></head><body><script src="./app.js" defer></script></body></html>'
        },
        { path: 'styles.css', content: 'body { margin: 0; }' },
        { path: 'app.js', content: 'const tag = "</script>"; fetch("data.json");' },
        { path: 'data.json', content: '{"ok":true}' }
      ])

      expect(html).toContain('<style data-lumina-file="styles.css">')
      expect(html).toContain('body { margin: 0; }')
      expect(html).toContain('<script data-lumina-file="app.js">')
      expect(html).toContain('<\\/script>')
      expect(html).toContain('data.json')
    })
  })

  describe('LuminaSiteBadge & Fullscreen Canvas', () => {
    const readyPayload = JSON.stringify({
      slug: 'demo-site',
      title: 'Demo Site',
      fileCount: 3,
      totalLines: 4,
      isBuilding: false
    })

    it('renders inline Gemini-style Canvas preview and opens Lumina Browser on Expand/Run', async () => {
      render(<LuminaSiteBadge content={readyPayload} isStreaming={false} />)

      // Open inline Canvas preview
      fireEvent.click(screen.getByTestId('lumina-site-preview-btn'))
      expect(await screen.findByTestId('lumina-site-inline-canvas')).toBeInTheDocument()

      await waitFor(() => {
        expect(getDemoSitePreviewUrlMock).toHaveBeenCalledWith('demo-site')
      })

      // No redundant second header/Expand bar inside the inline Canvas
      expect(screen.queryByText(/Click to open in Lumina Browser/i)).not.toBeInTheDocument()

      // Clicking Run opens the site in the Lumina Browser workspace tab
      // (openInLuminaBrowser -> openUrlInBrowserTab), not the legacy modal
      // native WebView (window.api.openInAppBrowser).
      fireEvent.click(screen.getByTestId('lumina-site-run-btn'))
      await waitFor(() => {
        const browserState = useBrowserStore.getState()
        const openedTab = browserState.tabs.find(
          (t) => t.url === 'http://127.0.0.1:4321/demo-site/index.html'
        )
        expect(openedTab).toBeDefined()
        expect(openedTab?.title).toBe('Demo Site')
        expect(browserState.activeTabId).toBe(openedTab?.id)

        const workspaceState = useWorkspaceStore.getState()
        expect(workspaceState.openTabs).toContain(BROWSER_TAB_ID)
        expect(workspaceState.activeTabId).toBe(BROWSER_TAB_ID)
      })
      expect(openInAppBrowserMock).not.toHaveBeenCalled()

      // Code drawer still opens cleanly
      fireEvent.click(screen.getByTestId('lumina-site-code-btn'))
      expect(await screen.findByText('index.html')).toBeInTheDocument()
    })

    it('auto-opens inline Canvas when live build completes and hot-reloads on lumina-site-updated', async () => {
      const buildingPayload = JSON.stringify({
        slug: 'demo-site',
        title: 'Demo Site',
        isBuilding: true,
        activeFile: 'index.html'
      })

      const { rerender } = render(<LuminaSiteBadge content={buildingPayload} isStreaming={true} />)
      expect(screen.queryByTestId('lumina-site-inline-canvas')).not.toBeInTheDocument()

      rerender(<LuminaSiteBadge content={readyPayload} isStreaming={false} />)
      expect(await screen.findByTestId('lumina-site-inline-canvas')).toBeInTheDocument()

      await waitFor(() => {
        expect(readDemoSiteFilesMock).toHaveBeenCalledTimes(1)
      })

      // Simulate patchSiteFile dispatching lumina-site-updated
      siteFiles[0].text = '<!doctype html><html><body><h1>Hot Reloaded</h1></body></html>'
      act(() => {
        window.dispatchEvent(
          new CustomEvent(LUMINA_SITE_UPDATED_EVENT, {
            detail: { slug: 'demo-site', path: 'index.html' }
          })
        )
      })

      await waitFor(() => {
        expect(readDemoSiteFilesMock).toHaveBeenCalledTimes(2)
      })
    })
  })
})
