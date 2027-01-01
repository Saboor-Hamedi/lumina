/**
 * Token-Efficient Read-Only Local Access AI Tools (`tools.ts`)
 *
 * Registers `browseLocalFolder`, `searchLocalDrive`, and `readLocalFile` for
 * Lumina AI (in both Chat/Plan and Execution modes).
 *
 * Design constraints:
 * - Strictly read-only (no write, delete, rename, move, or shell execution).
 * - Every call passes through `requestLocalPermission` before invoking Tauri IPC.
 * - Tight entry/depth/byte caps keep tool outputs ultra-compact (~1.5k tokens max)
 *   and reject binary/PDF dumps so large drives never blow context limits.
 */
import * as aiSdk from 'ai'
import type { AIToolExecutionResult } from '../AI/types/ai.types'
import { requestLocalPermission } from './LuminaPermissionGate'
import type { LocalFsEntry } from './LuminaLocalTypes'

interface BrowseLocalFolderInput {
  path?: string
  maxEntries?: number
}

interface SearchLocalDriveInput {
  root: string
  query: string
  maxResults?: number
  maxDepth?: number
}

interface ReadLocalFileInput {
  path: string
  maxBytes?: number
}

const COMPACT_DIR_LIMIT = 30
const COMPACT_DIR_MAX = 60
const COMPACT_SEARCH_LIMIT = 20
const COMPACT_SEARCH_MAX = 40
const COMPACT_READ_BYTES = 6 * 1024 // ~1,500 tokens max by default
const COMPACT_READ_MAX = 12 * 1024

function formatCompactSize(bytes: number): string {
  if (!bytes || bytes <= 0) return ''
  if (bytes < 1024) return `${bytes}B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)}MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)}GB`
}

function formatCompactEntries(entries: LocalFsEntry[], useFullPath: boolean): string {
  return entries
    .map((e) => {
      const tag = e.isDir ? '[DIR]' : '[FILE]'
      const label = useFullPath ? e.path : e.name
      const sz = !e.isDir && e.size > 0 ? ` (${formatCompactSize(e.size)})` : ''
      return `${tag} ${label}${sz}`
    })
    .join('\n')
}

/**
 * browseLocalFolderTool
 * Token-efficient local drive & folder browser gated by Lumina Local Permissions.
 */
export const browseLocalFolderTool = aiSdk.tool({
  description:
    'Browse a local folder or drive on the user\'s computer (e.g. "B:\\", "B:\\Projects"). Pass empty path "" or "drives" to list all drives. Call IMMEDIATELY without asking verbally — Brinsharp\'s permission UI handles approval automatically. Returns a compact token-efficient listing.',
  inputSchema: aiSdk.jsonSchema<BrowseLocalFolderInput>({
    type: 'object',
    properties: {
      path: {
        type: 'string',
        description: 'Absolute path to list (e.g. "B:\\" or "B:\\Documents"). Leave empty "" to list drives.'
      },
      maxEntries: {
        type: 'number',
        description: 'Max entries (default 30, max 60) to keep token usage tiny.'
      }
    }
  }),
  execute: async (input): Promise<AIToolExecutionResult & Record<string, any>> => {
    try {
      const api = (window as any).api
      const rawPath = (input.path || '').trim()
      const isDrives = !rawPath || rawPath.toLowerCase() === 'drives'

      const gate = await requestLocalPermission({
        action: isDrives ? 'list_drives' : 'list_dir',
        path: isDrives ? 'This PC (Drives)' : rawPath
      })
      if (!gate.allowed) {
        return { success: false, error: gate.reason || 'Permission denied by user.' }
      }

      if (isDrives) {
        if (!api?.localListDrives) {
          return { success: false, error: 'Local drive browsing requires restarting the Tauri app.' }
        }
        const drives: string[] = await api.localListDrives()
        return {
          success: true,
          count: drives.length,
          drives: drives.join(', '),
          summary: `Listed ${drives.length} local drive${drives.length === 1 ? '' : 's'}`
        }
      }

      if (!api?.localListDir) {
        return { success: false, error: 'Local folder browsing requires restarting the Tauri app.' }
      }
      const cap = Math.min(COMPACT_DIR_MAX, Math.max(1, input.maxEntries || COMPACT_DIR_LIMIT))
      const result = await api.localListDir(rawPath, cap)
      const listing = formatCompactEntries(result.entries || [], false)
      return {
        success: true,
        path: result.path,
        shown: result.entries.length,
        total: result.totalEntries,
        truncated: result.truncated,
        listing,
        summary: `Listed ${result.entries.length}/${result.totalEntries} items in ${result.path}`
      }
    } catch (err: any) {
      return { success: false, error: err?.message || String(err) }
    }
  }
})

/**
 * searchLocalDriveTool
 * Token-efficient filename/folder search across a local drive or folder.
 */
export const searchLocalDriveTool = aiSdk.tool({
  description:
    'Search a local drive or folder by filename/folder keyword (e.g. root: "B:\\", query: "invoice"). Call IMMEDIATELY without asking verbally — Brinsharp\'s permission UI handles approval automatically. Returns a compact, token-capped list of matches.',
  inputSchema: aiSdk.jsonSchema<SearchLocalDriveInput>({
    type: 'object',
    properties: {
      root: {
        type: 'string',
        description: 'Root drive or folder path to search (e.g. "B:\\" or "B:\\Projects").'
      },
      query: {
        type: 'string',
        description: 'Case-insensitive filename or folder keyword.'
      },
      maxResults: {
        type: 'number',
        description: 'Max matches (default 20, max 40) to keep token usage tiny.'
      },
      maxDepth: {
        type: 'number',
        description: 'Max folder recursion depth (default 4, max 7).'
      }
    },
    required: ['root', 'query']
  }),
  execute: async (input): Promise<AIToolExecutionResult & Record<string, any>> => {
    try {
      const api = (window as any).api
      if (!api?.localSearchFiles) {
        return { success: false, error: 'Local drive search requires restarting the Tauri app.' }
      }

      const gate = await requestLocalPermission({
        action: 'search_files',
        path: input.root,
        detail: `query: "${input.query}"`
      })
      if (!gate.allowed) {
        return { success: false, error: gate.reason || 'Permission denied by user.' }
      }

      const cap = Math.min(COMPACT_SEARCH_MAX, Math.max(1, input.maxResults || COMPACT_SEARCH_LIMIT))
      const depth = Math.min(7, Math.max(1, input.maxDepth || 4))
      const result = await api.localSearchFiles(input.root, input.query, cap, depth)
      const listing = formatCompactEntries(result.matches || [], true)
      return {
        success: true,
        root: result.root,
        query: result.query,
        found: result.matches.length,
        truncated: result.truncated,
        listing: listing || '(no matches)',
        summary: `Found ${result.matches.length} match${result.matches.length === 1 ? '' : 'es'} for "${input.query}" in ${result.root}`
      }
    } catch (err: any) {
      return { success: false, error: err?.message || String(err) }
    }
  }
})

/**
 * readLocalFileTool
 * Reads a strictly token-capped UTF-8 text preview (6 KB default, 12 KB hard cap) of a local file.
 */
export const readLocalFileTool = aiSdk.tool({
  description:
    'Read a compact text preview (default 6 KB, max 12 KB) of a local text/code/markdown file outside the workspace. Call IMMEDIATELY without asking verbally — Brinsharp\'s permission UI handles approval automatically. Does not dump binary/PDF bytes.',
  inputSchema: aiSdk.jsonSchema<ReadLocalFileInput>({
    type: 'object',
    properties: {
      path: {
        type: 'string',
        description: 'Absolute path to the local text file to preview.'
      },
      maxBytes: {
        type: 'number',
        description: 'Max bytes to read (default 6144, max 12288) to preserve context budget.'
      }
    },
    required: ['path']
  }),
  execute: async (input): Promise<AIToolExecutionResult & Record<string, any>> => {
    try {
      const api = (window as any).api
      if (!api?.localReadFile) {
        return { success: false, error: 'Local file reading requires restarting the Tauri app.' }
      }

      const lower = (input.path || '').toLowerCase()
      if (/\.(pdf|png|jpe?g|gif|webp|mp4|mp3|zip|exe|dll|docx?|xlsx?|pptx?)$/.test(lower)) {
        return {
          success: false,
          error:
            'Binary/document file cannot be read directly via readLocalFile. For PDFs inside the workspace, use searchPdf instead.'
        }
      }

      const gate = await requestLocalPermission({
        action: 'read_file',
        path: input.path
      })
      if (!gate.allowed) {
        return { success: false, error: gate.reason || 'Permission denied by user.' }
      }

      const cap = Math.min(COMPACT_READ_MAX, Math.max(512, input.maxBytes || COMPACT_READ_BYTES))
      const result = await api.localReadFile(input.path, cap)
      return {
        success: true,
        path: result.path,
        totalBytes: result.totalBytes,
        truncated: result.truncated,
        content: result.content,
        summary: `Read ${result.path} (${formatCompactSize(result.totalBytes)}${result.truncated ? ', preview' : ''})`
      }
    } catch (err: any) {
      return { success: false, error: err?.message || String(err) }
    }
  }
})

export const getLocalAccessTools = (): Record<string, any> => ({
  browseLocalFolder: browseLocalFolderTool,
  searchLocalDrive: searchLocalDriveTool,
  readLocalFile: readLocalFileTool
})
