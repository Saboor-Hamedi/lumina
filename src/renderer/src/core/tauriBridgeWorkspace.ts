/**
 * tauriBridgeWorkspace.ts
 *
 * Workspace, notes/folders CRUD, binary/image assets, local filesystem access,
 * Rayon indexing/search, Brain knowledge search, and SQLite PDF FTS5 IPC wrappers.
 *
 * Project standard: please keep files under 700 lines (and never go beyond 800 lines).
 * If this bridge starts getting close, extract search/PDF or local FS into a sibling module.
 */

import { invoke } from '@tauri-apps/api/core'

export interface WorkspaceBridgeDeps {
  isTauriRuntime: boolean
  workspaceListeners: Set<() => void>
  indexProgressListeners: Set<(data: any) => void>
  notifyWorkspaceUpdated: () => void
  emitIndexProgress: (data: any) => void
}

/** Normalizes any binary IPC payload (Uint8Array, ArrayBuffer, TypedArray, number[]) into a Uint8Array. */
export function normalizeBinaryAsset(raw: unknown): Uint8Array {
  if (raw instanceof Uint8Array) return raw
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw)
  if (ArrayBuffer.isView(raw)) {
    return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength)
  }
  if (Array.isArray(raw)) return new Uint8Array(raw)
  return new Uint8Array(0)
}

/** Builds the workspace, filesystem, asset, search, and PDF index methods for `window.api`. */
export function createWorkspaceBridge({
  isTauriRuntime,
  workspaceListeners,
  indexProgressListeners,
  notifyWorkspaceUpdated,
  emitIndexProgress
}: WorkspaceBridgeDeps) {
  let lastIndexStats = { totalChunks: 0, indexedFiles: 0, lastIndexedAt: 0 }
  let lastIndexedWorkspaceKey: string | null = null

  /** Scans the workspace via Rust, warms `/brain` docs, and emits smooth indexing progress events. */
  const runWorkspaceIndexing = async (
    workspacePath?: string | null,
    options: { force?: boolean; onProgress?: ((p: number) => void) | null } = {}
  ) => {
    emitIndexProgress({ stage: 'starting', indexed: 0, total: 0, progress: 0 })
    const validPath = workspacePath && typeof workspacePath === 'string' ? workspacePath : null
    const scan = await invoke<any>('scan_workspace', { vaultPath: validPath })
    const notes: any[] = Array.isArray(scan?.notes) ? scan.notes : []
    const total = notes.length || Number(scan?.total_scanned) || 0
    const workspaceKey = validPath || String(scan?.workspace_path || scan?.path || '__active__')

    if (
      !options.force &&
      lastIndexStats.lastIndexedAt > 0 &&
      lastIndexedWorkspaceKey === workspaceKey &&
      total === lastIndexStats.indexedFiles
    ) {
      emitIndexProgress({ stage: 'up-to-date', indexed: total, total, progress: 100 })
      options.onProgress?.(100)
      return { success: true, indexed: true, totalFiles: total }
    }

    const mid = Math.max(0, Math.floor(total * 0.5))
    emitIndexProgress({ stage: 'indexing', indexed: mid, total, progress: 50 })
    options.onProgress?.(50)

    // Brief yield so the indexing toast paints smooth progress before completing
    await new Promise((resolve) => setTimeout(resolve, 140))

    // Warm the built-in `/brain` documentation index alongside workspace notes
    let brainChunkCount = 0
    try {
      const { getBrainIndexChunks } = await import('../features/AI/services/brainKnowledge')
      const brainChunks = getBrainIndexChunks(Boolean(options.force))
      brainChunkCount = brainChunks.length
    } catch (err) {
      console.warn('[Index] Failed to warm /brain index chunks:', err)
    }

    const totalChunks =
      notes.reduce((acc, n) => {
        const len = typeof n?.content === 'string' ? n.content.length : 0
        return acc + Math.max(1, Math.ceil(len / 1000))
      }, 0) + brainChunkCount

    lastIndexedWorkspaceKey = workspaceKey
    lastIndexStats = {
      totalChunks,
      indexedFiles: total,
      lastIndexedAt: Date.now()
    }

    emitIndexProgress({ stage: 'completed', indexed: total, total, progress: 100 })
    options.onProgress?.(100)
    return { success: true, indexed: true, totalFiles: total }
  }

  return {
    /** Extracts a file path or fallback filename from a dropped/selected File object. */
    getPathForFile: (file: any) => file?.path || file?.name || '',

    // Workspace & Notes CRUD
    getSnippets: () => invoke('get_snippets'),
    getNotes: () => invoke('get_snippets'),
    readSnippet: (id: string) => invoke('read_snippet', { id }),
    readNotePreview: (id: string) => invoke('read_snippet', { id }),
    saveSnippet: async (snippet: any) => invoke('save_snippet', { snippet }),
    saveNote: async (note: any) => invoke('save_snippet', { snippet: note }),
    deleteSnippet: async (id: string) => {
      const res = await invoke('delete_snippet', { id })
      notifyWorkspaceUpdated()
      return res
    },
    deleteNote: async (id: string) => {
      const res = await invoke('delete_snippet', { id })
      notifyWorkspaceUpdated()
      return res
    },
    deleteAsset: async (relativePath: string) => {
      const res = await invoke('delete_snippet', { id: relativePath })
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('lumina-assets-updated'))
      }
      return res
    },
    /** Reads a workspace binary asset (PDF, image, etc.) and normalizes it to a Uint8Array. */
    readAsset: async (relativePath: string) => {
      const raw = await invoke<unknown>('read_asset_bytes', { relativePath })
      return normalizeBinaryAsset(raw)
    },

    // Clipboard & Image Assets
    /** Reads the first image from the system clipboard as a Uint8Array, or null if none exists. */
    readClipboardImageBuffer: async (): Promise<Uint8Array | null> => {
      try {
        if (typeof navigator === 'undefined' || !navigator.clipboard?.read) return null
        const items = await navigator.clipboard.read()
        for (const item of items) {
          const imageType = item.types.find((t) => t.startsWith('image/'))
          if (imageType) {
            const blob = await item.getType(imageType)
            return new Uint8Array(await blob.arrayBuffer())
          }
        }
      } catch {
        /* Clipboard unavailable or does not contain an image */
      }
      return null
    },
    /** Copies a data URL image onto the system clipboard via the Async Clipboard API. */
    writeImageToClipboard: async (dataUrl: string): Promise<boolean> => {
      try {
        if (
          typeof navigator === 'undefined' ||
          !navigator.clipboard?.write ||
          typeof ClipboardItem === 'undefined'
        ) {
          return false
        }
        const response = await fetch(dataUrl)
        const blob = await response.blob()
        await navigator.clipboard.write([new ClipboardItem({ [blob.type || 'image/png']: blob })])
        return true
      } catch {
        return false
      }
    },
    saveImage: async (buffer: Uint8Array | number[], name?: string) => {
      const res = await invoke('save_workspace_image', {
        bytes: Array.from(buffer || []),
        targetFolder: '.lumina/assets',
        name: name || null
      })
      if (res && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('lumina-assets-updated'))
      }
      return res
    },
    saveImageFromPath: async (filePath: string, filename?: string) => {
      const res = await invoke<string | null>('save_image_from_path', {
        filePath,
        filename: filename || null
      })
      if (res && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('lumina-assets-updated'))
      }
      return res
    },
    saveWorkspaceImage: async (buffer: Uint8Array | number[], targetFolder?: string, name?: string) => {
      const res = await invoke('save_workspace_image', {
        bytes: Array.from(buffer || []),
        targetFolder: targetFolder || '',
        name: name || null
      })
      if (res && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('lumina-assets-updated'))
      }
      return res
    },
    saveVaultImage: async (buffer: Uint8Array | number[], targetFolder?: string, name?: string) => {
      const res = await invoke('save_workspace_image', {
        bytes: Array.from(buffer || []),
        targetFolder: targetFolder || '',
        name: name || null
      })
      if (res && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('lumina-assets-updated'))
      }
      return res
    },
    cleanOrphans: async () => {
      const res = await invoke<{ deleted: number }>('clean_orphans')
      if (res?.deleted && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('lumina-assets-updated'))
      }
      return res
    },

    // OS Paths & Workspace Picker
    openWorkspaceFolder: (relativePath = '') => invoke('open_path_in_os', { path: relativePath }),
    openVaultFolder: (relativePath = '') => invoke('open_path_in_os', { path: relativePath }),
    openPath: (filePath: string) => invoke('open_path_in_os', { path: filePath }),
    openExternal: (url: string) => invoke('open_path_in_os', { path: url }),
    showItemInFolder: (filePath: string) => invoke('reveal_path_in_os', { path: filePath }),
    selectWorkspace: async () => {
      const res = await invoke('select_workspace')
      if (res) notifyWorkspaceUpdated()
      return res
    },
    selectVault: async () => {
      const res = await invoke('select_workspace')
      if (res) notifyWorkspaceUpdated()
      return res
    },
    getRecentWorkspaces: () => invoke('get_recent_workspaces'),
    switchWorkspace: async (path: string) => {
      const res = await invoke('switch_workspace', { path })
      if (res) notifyWorkspaceUpdated()
      return res
    },
    removeRecentWorkspace: (path: string) => invoke('remove_recent_workspace', { path }),

    // Folder & File Operations
    createFolder: (path: string) => invoke('create_folder', { path }),
    renameFolder: (oldPath: string, newPath: string) =>
      invoke('rename_folder', { oldPath, newPath }),
    moveFile: (oldRelPath: string, newRelPath: string) =>
      invoke('move_file', { oldRelPath, newRelPath }),
    moveFiles: (moves: any[]) => invoke('move_files', { moves }),
    copyFile: (oldRelPath: string, newRelPath: string) =>
      invoke('copy_file', { oldRelPath, newRelPath }),
    copyFolder: (srcRelPath: string, dstRelPath: string) =>
      invoke('copy_folder', { srcRelPath, dstRelPath }),
    deleteFolder: (path: string) => invoke('delete_folder', { path }),
    bulkDelete: ({ folderIds, snippetIds }: { folderIds?: string[]; snippetIds?: string[] }) =>
      invoke('bulk_delete', { folderIds, snippetIds }),
    deleteChunks: async () => true,
    pickImportFilesDialog: () => invoke<string[]>('pick_import_files_dialog'),
    importExternalPaths: (paths: string[], targetFolder = '') =>
      invoke('import_external_paths', { paths, targetFolder: targetFolder || '' }),

    onWorkspaceUpdated: (cb: () => void) => {
      workspaceListeners.add(cb)
      return () => workspaceListeners.delete(cb)
    },
    onVaultUpdated: (cb: () => void) => {
      workspaceListeners.add(cb)
      return () => workspaceListeners.delete(cb)
    },

    // Local Computer Filesystem Access
    localListDrives: () => invoke<string[]>('local_list_drives'),
    localListDir: (path: string, maxEntries?: number) =>
      invoke<{
        path: string
        entries: Array<{
          name: string
          path: string
          isDir: boolean
          size: number
          modifiedMs: number
        }>
        truncated: boolean
        totalEntries: number
      }>('local_list_dir', { path, maxEntries }),
    localSearchFiles: (root: string, query: string, maxResults?: number, maxDepth?: number) =>
      invoke<{
        root: string
        query: string
        matches: Array<{
          name: string
          path: string
          isDir: boolean
          size: number
          modifiedMs: number
        }>
        truncated: boolean
        scannedDirs: number
      }>('local_search_files', { root, query, maxResults, maxDepth }),
    localReadFile: (path: string, maxBytes?: number) =>
      invoke<{
        path: string
        content: string
        totalBytes: number
        truncated: boolean
      }>('local_read_file', { path, maxBytes }),
    localOpenFile: (path: string) => invoke<void>('local_open_file', { path }),
    localRevealInFolder: (path: string) => invoke<void>('local_reveal_in_folder', { path }),

    // Indexing, Search, Graph & Brain Knowledge
    indexWorkspace: (
      workspacePath?: string | null,
      options?: { force?: boolean; onProgress?: ((p: number) => void) | null }
    ) => runWorkspaceIndexing(workspacePath, options),
    indexVault: (
      vaultPath?: string | null,
      options?: { force?: boolean; onProgress?: ((p: number) => void) | null }
    ) => runWorkspaceIndexing(vaultPath, options),
    rebuildIndex: (workspacePath?: string | null) =>
      runWorkspaceIndexing(workspacePath, { force: true }),
    /** Returns cached indexing stats, lazily scanning the workspace once if not yet populated. */
    getIndexStats: async () => {
      if (lastIndexStats.lastIndexedAt === 0 && isTauriRuntime) {
        try {
          const scan = await invoke<any>('scan_workspace', { vaultPath: null })
          const notes: any[] = Array.isArray(scan?.notes) ? scan.notes : []
          const total = notes.length || Number(scan?.total_scanned) || 0
          const totalChunks = notes.reduce((acc, n) => {
            const len = typeof n?.content === 'string' ? n.content.length : 0
            return acc + Math.max(1, Math.ceil(len / 1000))
          }, 0)
          lastIndexStats = { totalChunks, indexedFiles: total, lastIndexedAt: Date.now() }
        } catch (err) {
          console.warn('[Index] Failed to read lazy workspace index stats:', err)
        }
      }
      return { ...lastIndexStats }
    },
    onIndexProgress: (cb: (data: any) => void) => {
      indexProgressListeners.add(cb)
      return () => indexProgressListeners.delete(cb)
    },
    searchWorkspace: (query: string, options?: any) =>
      invoke('search_workspace', { query: query || '', limit: options?.limit ?? 40 }),
    searchVault: (query: string, options?: any) =>
      invoke('search_workspace', { query: query || '', limit: options?.limit ?? 40 }),
    searchNotes: (items: any[], query: string, limit = 40) =>
      invoke('search_notes', { items, query, limit }),
    buildGraphData: (notes: any[]) => invoke('build_graph_data', { notes }),
    buildRichGraphData: (notes: any[]) => invoke('build_rich_graph_data', { notes }),
    getSearchStats: async () => ({ totalDocuments: 0 }),
    findSimilar: async () => [],

    /** Searches built-in `/brain` heading chunks via native Rust Rayon `search_notes`. */
    searchBrain: async (query: string, opts?: { limit?: number }) => {
      const clean = (query || '').trim()
      if (!clean) return []
      try {
        const { getBrainIndexChunks } = await import('../features/AI/services/brainKnowledge')
        const chunks = getBrainIndexChunks()
        if (chunks.length === 0) return []
        const items = chunks.map((c) => ({
          id: c.id,
          title: c.breadcrumb || c.title || c.name,
          relative_path: c.path,
          tags: c.folder ? [c.folder, c.name] : [c.name],
          content: c.content
        }))
        const hits = await invoke<any[]>('search_notes', {
          items,
          query: clean,
          limit: opts?.limit ?? 5
        })
        if (!Array.isArray(hits) || hits.length === 0) return []
        const byId = new Map(chunks.map((c) => [c.id, c]))
        return hits
          .map((h: any) => {
            const c = byId.get(h.id)
            if (!c) return null
            return {
              id: c.id,
              relPath: c.path,
              filePath: c.path,
              docTitle: c.name,
              heading: c.heading || c.name,
              breadcrumb: c.breadcrumb || c.name,
              text: c.content,
              score: h.score ?? 1,
              finalScore: h.score ?? 1
            }
          })
          .filter(Boolean)
      } catch {
        return []
      }
    },
    getBrainStats: async () => {
      try {
        const { getBrainDocuments, getBrainIndexChunks } = await import(
          '../features/AI/services/brainKnowledge'
        )
        return {
          totalDocuments: getBrainDocuments().length,
          totalChunks: getBrainIndexChunks().length
        }
      } catch {
        return { totalDocuments: 0, totalChunks: 0 }
      }
    },
    reindexBrain: async () => {
      try {
        const { getBrainIndexChunks } = await import('../features/AI/services/brainKnowledge')
        getBrainIndexChunks(true)
        return true
      } catch {
        return false
      }
    },
    logError: async () => {},
    fetchLinkMetadata: (url: string) => invoke<any>('fetch_link_metadata', { url }),
    webSearch: (query: string, maxResults?: number) =>
      invoke<any>('web_search', { query, maxResults }),

    // Invisible SQLite FTS5 + Int8 Hybrid PDF Index
    pdfIndexFile: (relativePath: string) => invoke<any>('pdf_index_file', { relativePath }),
    pdfGetPendingChunks: (relativePath?: string | null, limit?: number) =>
      invoke<any>('pdf_get_pending_chunks', {
        relativePath: relativePath || null,
        limit: limit ?? 12
      }),
    pdfSaveEmbeddings: (entries: Array<{ chunkId: number; embedding: number[] }>) =>
      invoke<number>('pdf_save_embeddings', { entries }),
    pdfSearch: (
      query: string,
      options?: { queryEmbedding?: number[] | null; relativePath?: string | null; limit?: number }
    ) =>
      invoke<any>('pdf_search', {
        query,
        queryEmbedding: options?.queryEmbedding ?? null,
        relativePath: options?.relativePath ?? null,
        limit: options?.limit ?? 8
      }),
    pdfGetStatus: (relativePath: string) => invoke<any>('pdf_get_status', { relativePath }),
    pdfListDocuments: () => invoke<any>('pdf_list_documents'),
    pdfGetStats: () => invoke<any>('pdf_get_stats'),
    pdfRemoveDocument: (relativePath: string) =>
      invoke<boolean>('pdf_remove_document', { relativePath }),
    pdfPruneMissing: () => invoke<number>('pdf_prune_missing')
  }
}
