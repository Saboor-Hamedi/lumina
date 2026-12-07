/**
 * tauriBridgeBrowser.ts
 *
 * Native in-app browser WebView IPC commands, SQLite browser history, and
 * Lumina Demo Site preview/export/publish wrappers for `window.api`.
 *
 * Project standard: please keep files under 700 lines (and never go beyond 800 lines).
 * If browser or site-publishing commands grow, split them into separate sibling modules.
 */

import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'

export interface NativeBrowserBounds {
  x: number
  y: number
  width: number
  height: number
  viewportWidth?: number
  viewportHeight?: number
  bottomRadius?: number
}

/** Builds the native browser WebView, SQLite history, and demo-site IPC methods for `window.api`. */
export function createBrowserBridge() {
  return {
    // Floating & Embedded Native Browser Controls
    openInAppBrowser: (url: string, title?: string) =>
      invoke<{ x: number; y: number; width: number; height: number } | null>('open_in_app_browser', {
        url,
        title: title || null
      }),
    closeInAppBrowser: () => invoke('close_in_app_browser'),
    browserSyncTab: (
      tabId: string,
      url: string,
      bounds: NativeBrowserBounds,
      visible: boolean,
      zoom?: number
    ) => invoke('browser_sync_tab', { tabId, url, bounds, visible, zoom: zoom ?? null }),
    browserSetBounds: (
      tabId: string,
      bounds: NativeBrowserBounds,
      visible: boolean,
      zoom?: number
    ) => invoke('browser_set_bounds', { tabId, bounds, visible, zoom: zoom ?? null }),
    browserSetZoom: (tabId: string, zoom: number) => invoke('browser_set_zoom', { tabId, zoom }),
    browserNavigate: (tabId: string, url: string) => invoke('browser_navigate', { tabId, url }),
    browserHistoryNav: (tabId: string, action: 'back' | 'forward' | 'reload') =>
      invoke('browser_history_nav', { tabId, action }),
    browserHideAll: () => invoke('browser_hide_all'),
    browserCloseAll: () => invoke('browser_close_all'),
    browserCloseTab: (tabId: string) => invoke('browser_close_tab', { tabId }),
    browserSuspendInactive: (keepTabId?: string | null) =>
      invoke<number>('browser_suspend_inactive', { keepTabId: keepTabId ?? null }),
    browserFocusActive: () => invoke('browser_focus_active'),
    browserFocusMain: () => invoke('browser_focus_main'),
    browserAutofillLogin: (tabId: string, username: string, password: string) =>
      invoke('browser_autofill_login', { tabId, username, password }),

    // SQLite Browser History
    browserHistoryRecord: (url: string, title?: string, searchQuery?: string) =>
      invoke<{
        id: number
        url: string
        title: string
        domain: string
        searchQuery?: string | null
        visits: number
        visitedAt: number
      }>('browser_history_record', {
        url,
        title: title ?? null,
        searchQuery: searchQuery ?? null
      }),
    browserHistoryUpdateTitle: (url: string, title: string) =>
      invoke<boolean>('browser_history_update_title', { url, title }),
    browserHistorySearch: (query?: string, limit?: number) =>
      invoke<
        Array<{
          id: number
          url: string
          title: string
          domain: string
          searchQuery?: string | null
          visits: number
          visitedAt: number
        }>
      >('browser_history_search', { query: query ?? '', limit: limit ?? 100 }),
    browserHistoryDelete: (id?: number | null, url?: string | null) =>
      invoke<boolean>('browser_history_delete', { id: id ?? null, url: url ?? null }),
    browserHistoryClear: () => invoke<void>('browser_history_clear'),

    // Native Browser Window Event Listeners
    /** Subscribes to the native floating browser closed event and returns an unsubscribe cleanup. */
    onInAppBrowserClosed: (cb: () => void) => {
      let unlisten: (() => void) | null = null
      let cancelled = false
      listen('lumina-browser:closed', () => cb())
        .then((fn) => {
          if (cancelled) fn()
          else unlisten = fn
        })
        .catch(() => {})
      return () => {
        cancelled = true
        if (unlisten) unlisten()
      }
    },
    /** Subscribes to native floating browser bounds updates and returns an unsubscribe cleanup. */
    onInAppBrowserBounds: (
      cb: (bounds: { x: number; y: number; width: number; height: number }) => void
    ) => {
      let unlisten: (() => void) | null = null
      let cancelled = false
      listen<{ x: number; y: number; width: number; height: number }>(
        'lumina-browser:bounds',
        (ev) => {
          if (ev?.payload) cb(ev.payload)
        }
      )
        .then((fn) => {
          if (cancelled) fn()
          else unlisten = fn
        })
        .catch(() => {})
      return () => {
        cancelled = true
        if (unlisten) unlisten()
      }
    },

    // Demo Site Builder, ZIP Export & Share Publish
    saveDemoSite: (payload: {
      slug: string
      title: string
      description: string
      files: Array<{ path: string; content: string }>
    }) =>
      invoke<{
        slug: string
        title: string
        description: string
        previewUrl: string
        fileCount: number
        folderPath: string
      }>('save_demo_site', payload),
    writeDemoSiteFile: (payload: {
      slug: string
      title?: string
      description?: string
      path: string
      content: string
    }) =>
      invoke<{
        slug: string
        title: string
        description: string
        path: string
        previewUrl: string
        fileCount: number
        totalLines: number
        totalBytes: number
        files: Array<{ path: string; lines: number; bytes: number }>
      }>('write_demo_site_file', payload),
    getDemoSitePreviewUrl: (slug: string) =>
      invoke<string>('get_demo_site_preview_url', { slug }),
    readDemoSiteFiles: (slug: string) =>
      invoke<Array<{ name: string; text: string }>>('read_demo_site_files', { slug }),
    openDemoSiteFolder: (slug: string) => invoke('open_demo_site_folder', { slug }),

    /** Prompts for a save location and exports a generated demo site as a ZIP archive. */
    downloadDemoSiteZip: async (slug: string) => {
      const entries = await invoke<Array<{ name: string; text: string }>>('read_demo_site_files', {
        slug
      })
      if (!entries || entries.length === 0) {
        return { canceled: true, success: false }
      }
      const filePath = await invoke<string | null>('export_pick_save_path', {
        title: 'Download Demo Website (ZIP)',
        defaultName: `${slug}.zip`,
        filterName: 'ZIP Archive',
        extensions: ['zip']
      })
      if (!filePath) return { canceled: true, success: false }
      return invoke<{ success: boolean; filePath: string; totalBytes: number; entryCount: number }>(
        'export_write_zip',
        { filePath, entries }
      )
    },

    /** Uploads a generated demo site's files to the Lumina Share publishing endpoint. */
    publishDemoSite: async (slug: string, title?: string, endpoint?: string) => {
      const entries = await invoke<Array<{ name: string; text: string }>>('read_demo_site_files', {
        slug
      })
      if (!entries || entries.length === 0) {
        throw new Error('No website files found to publish.')
      }
      const files = entries
        .filter((e) => e.name && e.name !== 'site.json')
        .map((e) => ({ path: e.name, content: e.text }))
      const publishUrl =
        endpoint ||
        (import.meta as any).env?.VITE_LUMINA_SHARE_ENDPOINT ||
        'https://share.luminatabula.com/api/publish'
      const res = await fetch(publishUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug, title: title || slug, files })
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data?.url) {
        throw new Error(data?.error || `Publish failed (${res.status})`)
      }
      return data as {
        id: string
        url: string
        title: string
        fileCount: number
        expiresAt?: number
        ttlHours?: number
        remainingToday?: number
      }
    }
  }
}
