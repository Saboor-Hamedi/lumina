import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const hoisted = vi.hoisted(() => ({
  invoke: vi.fn(async (..._args: any[]) => undefined as unknown),
  brainChunks: [
    { id: 'c1', path: 'brain/guide.md', name: 'Guide', folder: 'brain', breadcrumb: 'Guide', heading: 'Intro', content: 'guide body' },
    { id: 'c2', path: 'brain/api.md', name: 'Api', folder: '', breadcrumb: 'Api', heading: 'Api', content: 'api body' }
  ] as any[]
}))

vi.mock('@tauri-apps/api/core', () => ({ invoke: hoisted.invoke }))
vi.mock('../../../../src/renderer/src/features/AI/services/brainKnowledge', () => ({
  getBrainIndexChunks: vi.fn(() => hoisted.brainChunks),
  getBrainDocuments: vi.fn(() => hoisted.brainChunks)
}))

import {
  createWorkspaceBridge,
  normalizeBinaryAsset
} from '../../../../src/renderer/src/core/tauriBridgeWorkspace'

function makeBridge(isTauriRuntime = false) {
  const deps = {
    isTauriRuntime,
    workspaceListeners: new Set<() => void>(),
    indexProgressListeners: new Set<(d: never) => void>(),
    notifyWorkspaceUpdated: vi.fn(),
    emitIndexProgress: vi.fn()
  }
  return { bridge: createWorkspaceBridge(deps as never), deps }
}

beforeEach(() => {
  hoisted.invoke.mockReset()
  hoisted.invoke.mockResolvedValue(undefined)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('normalizeBinaryAsset', () => {
  it('passes Uint8Array through by reference', () => {
    const bytes = new Uint8Array([1, 2, 3])
    expect(normalizeBinaryAsset(bytes)).toBe(bytes)
  })

  it('wraps ArrayBuffer and respects offsets on other views', () => {
    const buffer = new Uint8Array([9, 8, 7, 6]).buffer
    expect(Array.from(normalizeBinaryAsset(buffer))).toEqual([9, 8, 7, 6])
    const sub = new Uint8Array([1, 2, 3, 4]).subarray(1, 3)
    expect(Array.from(normalizeBinaryAsset(sub))).toEqual([2, 3])
  })

  it('converts number arrays and empties everything else', () => {
    expect(Array.from(normalizeBinaryAsset([1, 2, 255]))).toEqual([1, 2, 255])
    for (const raw of [null, undefined, 'bytes', 42, {}, true]) {
      expect(normalizeBinaryAsset(raw)).toHaveLength(0)
    }
  })
})

describe('createWorkspaceBridge CRUD and notifications', () => {
  it('getPathForFile prefers path, then name, then empty string', () => {
    const { bridge } = makeBridge()
    expect(bridge.getPathForFile({ path: '/a.md', name: 'a.md' })).toBe('/a.md')
    expect(bridge.getPathForFile({ name: 'a.md' })).toBe('a.md')
    expect(bridge.getPathForFile({})).toBe('')
    expect(bridge.getPathForFile(null)).toBe('')
  })

  it('maps snippet read/save/delete commands (note-shaped)', async () => {
    const { bridge, deps } = makeBridge()
    hoisted.invoke.mockResolvedValue('ok')
    await bridge.getSnippets()
    await bridge.getNotes()
    await bridge.readSnippet('1')
    await bridge.readNotePreview('1')
    await bridge.saveSnippet({ id: '1' })
    await bridge.saveNote({ id: '1' })
    await bridge.deleteSnippet('1')
    await bridge.deleteNote('1')
    await bridge.deleteAsset('img/x.png')
    expect(hoisted.invoke.mock.calls).toEqual([
      ['get_snippets'],
      ['get_snippets'],
      ['read_snippet', { id: '1' }],
      ['read_snippet', { id: '1' }],
      ['save_snippet', { snippet: { id: '1' } }],
      ['save_snippet', { snippet: { id: '1' } }],
      ['delete_snippet', { id: '1' }],
      ['delete_snippet', { id: '1' }],
      ['delete_snippet', { id: 'img/x.png' }]
    ])
    // notify fires for deleteSnippet/deleteNote but not deleteAsset
    expect(deps.notifyWorkspaceUpdated).toHaveBeenCalledTimes(2)
  })

  it('readAsset normalizes the IPC bytes', async () => {
    hoisted.invoke.mockResolvedValueOnce([1, 2, 3])
    const { bridge } = makeBridge()
    const bytes = await bridge.readAsset('a.png')
    expect(hoisted.invoke).toHaveBeenCalledWith('read_asset_bytes', { relativePath: 'a.png' })
    expect(Array.from(bytes)).toEqual([1, 2, 3])
  })

  it('select/switch workspace notify only on truthy results', async () => {
    const { bridge, deps } = makeBridge()
    hoisted.invoke.mockResolvedValueOnce('/vault')
    await bridge.selectWorkspace()
    hoisted.invoke.mockResolvedValueOnce(null)
    await bridge.selectVault()
    hoisted.invoke.mockResolvedValueOnce('/vault2')
    await bridge.switchWorkspace('/vault2')
    expect(deps.notifyWorkspaceUpdated).toHaveBeenCalledTimes(2)
    expect(hoisted.invoke.mock.calls.map((c: unknown[]) => c[0])).toEqual([
      'select_workspace',
      'select_workspace',
      'switch_workspace'
    ])
  })

  it('onWorkspaceUpdated/onVaultUpdated register and unregister listeners', () => {
    const { bridge, deps } = makeBridge()
    const cb = vi.fn()
    const off1 = bridge.onWorkspaceUpdated(cb)
    const off2 = bridge.onVaultUpdated(cb)
    expect(deps.workspaceListeners.has(cb)).toBe(true)
    off1()
    expect(deps.workspaceListeners.has(cb)).toBe(false)
    off2()
    expect(deps.workspaceListeners.size).toBe(0)
  })
})

describe('createWorkspaceBridge folders/files/images', () => {
  it('maps folder and file operations', async () => {
    const { bridge } = makeBridge()
    await bridge.createFolder('Docs')
    await bridge.renameFolder('Docs', 'Archive')
    await bridge.moveFile('a.md', 'Docs/a.md')
    await bridge.moveFiles([{ from: 'a' }])
    await bridge.copyFile('a.md', 'b.md')
    await bridge.copyFolder('Docs', 'Copy')
    await bridge.deleteFolder('Docs')
    await bridge.bulkDelete({ folderIds: ['Docs'] })
    await bridge.pickImportFilesDialog()
    await bridge.importExternalPaths(['/x/a.md'])
    expect(hoisted.invoke.mock.calls).toEqual([
      ['create_folder', { path: 'Docs' }],
      ['rename_folder', { oldPath: 'Docs', newPath: 'Archive' }],
      ['move_file', { oldRelPath: 'a.md', newRelPath: 'Docs/a.md' }],
      ['move_files', { moves: [{ from: 'a' }] }],
      ['copy_file', { oldRelPath: 'a.md', newRelPath: 'b.md' }],
      ['copy_folder', { srcRelPath: 'Docs', dstRelPath: 'Copy' }],
      ['delete_folder', { path: 'Docs' }],
      ['bulk_delete', { folderIds: ['Docs'], snippetIds: undefined }],
      ['pick_import_files_dialog'],
      ['import_external_paths', { paths: ['/x/a.md'], targetFolder: '' }]
    ])
  })

  it('deleteChunks is an in-memory no-op returning true', async () => {
    const { bridge } = makeBridge()
    await expect(bridge.deleteChunks()).resolves.toBe(true)
    expect(hoisted.invoke).not.toHaveBeenCalled()
  })

  it('image saves convert buffers to number arrays with folder defaults', async () => {
    const { bridge } = makeBridge()
    await bridge.saveImage(new Uint8Array([1, 2]))
    expect(hoisted.invoke).toHaveBeenLastCalledWith('save_workspace_image', {
      bytes: [1, 2],
      targetFolder: '.lumina/assets',
      name: null
    })
    await bridge.saveWorkspaceImage([3], 'assets', 'pic.png')
    expect(hoisted.invoke).toHaveBeenLastCalledWith('save_workspace_image', {
      bytes: [3],
      targetFolder: 'assets',
      name: 'pic.png'
    })
    await bridge.saveImageFromPath('/tmp/a.png')
    expect(hoisted.invoke).toHaveBeenLastCalledWith('save_image_from_path', {
      filePath: '/tmp/a.png',
      filename: null
    })
    await bridge.cleanOrphans()
    expect(hoisted.invoke).toHaveBeenLastCalledWith('clean_orphans')
  })

  it('path openers map to the OS commands', async () => {
    const { bridge } = makeBridge()
    await bridge.openWorkspaceFolder()
    await bridge.openVaultFolder('Docs')
    await bridge.openPath('/x')
    await bridge.openExternal('https://example.dev')
    await bridge.showItemInFolder('/x/a.md')
    await bridge.getRecentWorkspaces()
    await bridge.removeRecentWorkspace('/vault')
    expect(hoisted.invoke.mock.calls).toEqual([
      ['open_path_in_os', { path: '' }],
      ['open_path_in_os', { path: 'Docs' }],
      ['open_path_in_os', { path: '/x' }],
      ['open_path_in_os', { path: 'https://example.dev' }],
      ['reveal_path_in_os', { path: '/x/a.md' }],
      ['get_recent_workspaces'],
      ['remove_recent_workspace', { path: '/vault' }]
    ])
  })
})

describe('createWorkspaceBridge clipboard', () => {
  it('readClipboardImageBuffer returns null when clipboard is unavailable', async () => {
    const { bridge } = makeBridge()
    // jsdom has no navigator.clipboard.read
    await expect(bridge.readClipboardImageBuffer()).resolves.toBeNull()
  })

  it('readClipboardImageBuffer extracts the first image item', async () => {
    const read = vi.fn(async () => [
      { types: ['text/plain'] },
      {
        types: ['image/png'],
        // fake Blob: the bridge only reads .arrayBuffer() from it
        getType: async () =>
          ({ arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer }) as Blob
      }
    ])
    Object.defineProperty(navigator, 'clipboard', { value: { read }, configurable: true })
    const { bridge } = makeBridge()
    const bytes = await bridge.readClipboardImageBuffer()
    expect(bytes).toBeInstanceOf(Uint8Array)
    expect(Array.from(bytes!)).toEqual([1, 2, 3])
  })

  it('writeImageToClipboard returns false without ClipboardItem support', async () => {
    const { bridge } = makeBridge()
    await expect(bridge.writeImageToClipboard('data:image/png;base64,AA==')).resolves.toBe(false)
  })
})

describe('createWorkspaceBridge search/index/pdf', () => {
  it('search commands apply default limits', async () => {
    const { bridge } = makeBridge()
    await bridge.searchWorkspace('')
    await bridge.searchVault('rust', { limit: 5 })
    await bridge.searchNotes([{ id: '1' }], 'rust')
    await bridge.buildGraphData([{ id: '1' }])
    expect(hoisted.invoke.mock.calls).toEqual([
      ['search_workspace', { query: '', limit: 40 }],
      ['search_workspace', { query: 'rust', limit: 5 }],
      ['search_notes', { items: [{ id: '1' }], query: 'rust', limit: 40 }],
      ['build_graph_data', { notes: [{ id: '1' }] }]
    ])
  })

  it('static fallbacks: getSearchStats, findSimilar, logError', async () => {
    const { bridge } = makeBridge()
    await expect(bridge.getSearchStats()).resolves.toEqual({ totalDocuments: 0 })
    await expect(bridge.findSimilar()).resolves.toEqual([])
    await expect(bridge.logError()).resolves.toBeUndefined()
    expect(hoisted.invoke).not.toHaveBeenCalled()
  })

  it('indexWorkspace scans, reports progress, caches stats, and short-circuits when up-to-date', async () => {
    hoisted.invoke.mockImplementation(async (cmd: string) => {
      if (cmd === 'scan_workspace')
        return {
          notes: [{ content: 'x'.repeat(1500) }, { content: 'hi' }],
          total_scanned: 2
        }
      return undefined
    })
    const { bridge, deps } = makeBridge(true)
    const onProgress = vi.fn()

    const first = await bridge.indexWorkspace('/vault', { onProgress })
    expect(first).toEqual({ success: true, indexed: true, totalFiles: 2 })
    expect(hoisted.invoke).toHaveBeenCalledWith('scan_workspace', { vaultPath: '/vault' })
    const stages = deps.emitIndexProgress.mock.calls.map((c: unknown[]) => (c[0] as { stage: string }).stage)
    expect(stages).toEqual(['starting', 'indexing', 'completed'])
    expect(onProgress.mock.calls.map((c: unknown[]) => c[0])).toEqual([50, 100])

    // stats: 2 chunks (1500 chars) + 1 chunk (hi) + 2 brain chunks
    const stats = await bridge.getIndexStats()
    expect(stats).toMatchObject({ totalChunks: 5, indexedFiles: 2 })

    deps.emitIndexProgress.mockClear()
    onProgress.mockClear()
    const second = await bridge.indexWorkspace('/vault', { onProgress })
    expect(second).toEqual({ success: true, indexed: true, totalFiles: 2 })
    const stages2 = deps.emitIndexProgress.mock.calls.map((c: unknown[]) => (c[0] as { stage: string }).stage)
    expect(stages2).toEqual(['starting', 'up-to-date'])

    // force re-indexes even when up-to-date
    deps.emitIndexProgress.mockClear()
    await bridge.indexWorkspace('/vault', { force: true })
    const stages3 = deps.emitIndexProgress.mock.calls.map((c: unknown[]) => (c[0] as { stage: string }).stage)
    expect(stages3).toEqual(['starting', 'indexing', 'completed'])
  })

  it('getIndexStats in browser mode returns zeros without scanning', async () => {
    const { bridge } = makeBridge(false)
    await expect(bridge.getIndexStats()).resolves.toEqual({
      totalChunks: 0,
      indexedFiles: 0,
      lastIndexedAt: 0
    })
    expect(hoisted.invoke).not.toHaveBeenCalledWith('scan_workspace', expect.anything())
  })

  it('searchBrain maps hits back to brain chunks and filters unknown ids', async () => {
    hoisted.invoke.mockImplementation(async (cmd: string) => {
      if (cmd === 'search_notes') return [{ id: 'c2', score: 0.7 }, { id: 'ghost', score: 1 }]
      return undefined
    })
    const { bridge } = makeBridge()
    const hits = await bridge.searchBrain('api')
    expect(hoisted.invoke).toHaveBeenCalledWith(
      'search_notes',
      expect.objectContaining({ query: 'api', limit: 5 })
    )
    expect(hits).toEqual([
      expect.objectContaining({
        id: 'c2',
        docTitle: 'Api',
        heading: 'Api',
        score: 0.7,
        finalScore: 0.7
      })
    ])
  })

  it('searchBrain returns [] for blank queries without invoking', async () => {
    const { bridge } = makeBridge()
    await expect(bridge.searchBrain('   ')).resolves.toEqual([])
    expect(hoisted.invoke).not.toHaveBeenCalled()
  })

  it('getBrainStats / reindexBrain use the brain chunk source', async () => {
    const { bridge } = makeBridge()
    await expect(bridge.getBrainStats()).resolves.toEqual({ totalDocuments: 2, totalChunks: 2 })
    await expect(bridge.reindexBrain()).resolves.toBe(true)
  })

  it('pdf commands apply default limits and nulls', async () => {
    const { bridge } = makeBridge()
    await bridge.pdfIndexFile('a.pdf')
    await bridge.pdfGetPendingChunks()
    await bridge.pdfGetPendingChunks('a.pdf', 3)
    await bridge.pdfSaveEmbeddings([{ chunkId: 1, embedding: [0.1] }])
    await bridge.pdfSearch('q')
    await bridge.pdfSearch('q', { queryEmbedding: [1], relativePath: 'a.pdf', limit: 2 })
    await bridge.pdfGetStatus('a.pdf')
    await bridge.pdfListDocuments()
    await bridge.pdfGetStats()
    await bridge.pdfRemoveDocument('a.pdf')
    await bridge.pdfPruneMissing()
    expect(hoisted.invoke.mock.calls).toEqual([
      ['pdf_index_file', { relativePath: 'a.pdf' }],
      ['pdf_get_pending_chunks', { relativePath: null, limit: 12 }],
      ['pdf_get_pending_chunks', { relativePath: 'a.pdf', limit: 3 }],
      ['pdf_save_embeddings', { entries: [{ chunkId: 1, embedding: [0.1] }] }],
      ['pdf_search', { query: 'q', queryEmbedding: null, relativePath: null, limit: 8 }],
      ['pdf_search', { query: 'q', queryEmbedding: [1], relativePath: 'a.pdf', limit: 2 }],
      ['pdf_get_status', { relativePath: 'a.pdf' }],
      ['pdf_list_documents'],
      ['pdf_get_stats'],
      ['pdf_remove_document', { relativePath: 'a.pdf' }],
      ['pdf_prune_missing']
    ])
  })

  it('webSearch and fetchLinkMetadata map to IPC', async () => {
    const { bridge } = makeBridge()
    await bridge.webSearch('rust', 3)
    await bridge.fetchLinkMetadata('https://example.dev')
    expect(hoisted.invoke.mock.calls).toEqual([
      ['web_search', { query: 'rust', maxResults: 3 }],
      ['fetch_link_metadata', { url: 'https://example.dev' }]
    ])
  })
})
