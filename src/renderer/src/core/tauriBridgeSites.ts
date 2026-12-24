/**
 * tauriBridgeSites.ts
 *
 * Lumina Demo Site builder, local preview URL, ZIP export, and Share publish
 * IPC wrappers for `window.api`.
 */

import { invoke } from '@tauri-apps/api/core'

/** Builds the demo-site IPC methods for `window.api`. */
export function createSitesBridge() {
  return {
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
