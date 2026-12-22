import { useSettingsStore } from '../../core/store/SettingStore'
import { useWorkspaceStore } from '../../core/store/workspaceStore'
import { buildCanvasSceneFromText } from '../lumina-draw/engine/textToCanvas'
import { telegramSendChatAction, telegramSendDocument } from './telegramApi'

export interface BotToolContext {
  chatId?: number
  botToken?: string
  signal?: AbortSignal
}

export interface BotToolDefinition {
  type: 'function'
  function: {
    name: string
    description: string
    parameters: Record<string, unknown>
  }
}

export const BOT_TOOLS: BotToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'list_notes',
      description: 'List notes and folders in the user\'s Lumina workspace.',
      parameters: {
        type: 'object',
        properties: {
          folder: { type: 'string', description: 'Optional folder name to filter by.' }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'read_note',
      description: 'Read the full text content of a note from the user\'s Lumina workspace by title or keyword.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Note title or search keyword.' }
        },
        required: ['title']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'create_note',
      description: 'Create and save a new Markdown note in the user\'s Lumina workspace.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Short note title without .md extension.' },
          content: { type: 'string', description: 'Markdown body content.' },
          folder: { type: 'string', description: 'Optional folder name.' }
        },
        required: ['title', 'content']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'update_note',
      description: 'Replace the full content of an existing note in place.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Existing note title.' },
          content: { type: 'string', description: 'New Markdown content.' }
        },
        required: ['title', 'content']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'clear_note',
      description: 'Clear/empty all text inside an existing note (keeps the note file, makes it blank).',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Existing note title to clear.' }
        },
        required: ['title']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'rename_note',
      description: 'Rename an existing note in the user\'s Lumina workspace.',
      parameters: {
        type: 'object',
        properties: {
          oldTitle: { type: 'string', description: 'Current note title.' },
          newTitle: { type: 'string', description: 'New note title.' }
        },
        required: ['oldTitle', 'newTitle']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'move_note',
      description: 'Move a note into a different folder (or root when folder is empty).',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Note title to move.' },
          folder: { type: 'string', description: 'Target folder name (empty string for root).' }
        },
        required: ['title', 'folder']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'delete_note',
      description: 'Delete a note from the user\'s Lumina workspace by title.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Exact or matching note title to delete.' }
        },
        required: ['title']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'open_note',
      description: 'Open a note in the Lumina Editor window.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Note title to open.' }
        },
        required: ['title']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'toggle_sidebar',
      description: 'Open or close Lumina\'s left sidebar (File Explorer) or right sidebar (AI dock).',
      parameters: {
        type: 'object',
        properties: {
          side: { type: 'string', enum: ['left', 'right'], description: 'Which sidebar to control.' },
          open: { type: 'boolean', description: 'true to open, false to close.' }
        },
        required: ['side', 'open']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'create_diagram',
      description:
        'Create a real native Lumina `.canvas` visual diagram (flowchart, architecture, mind map, sequence, etc.) in the user\'s workspace. Pass Mermaid syntax, `A -> B -> C` flows, or bullet outlines in `content`.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Diagram title without .canvas extension.' },
          content: {
            type: 'string',
            description: 'Diagram specification: arrow flows like `Start -> Process -> End`, Mermaid diagram, or structured outline.'
          },
          folder: { type: 'string', description: 'Optional destination folder.' },
          openInApp: { type: 'boolean', description: 'If true, opens the new canvas tab in Lumina.' }
        },
        required: ['title', 'content']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'toggle_zen_mode',
      description: 'Enter or exit Zen Mode in Lumina.',
      parameters: {
        type: 'object',
        properties: {
          enabled: { type: 'boolean', description: 'true to enter Zen Mode, false to exit.' }
        },
        required: ['enabled']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'search_pc_files',
      description:
        'Search the user\'s computer (drives, Desktop, Documents, Downloads, or a specific folder) for files such as PDFs, Word docs, images, spreadsheets, etc.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Filename or extension keyword (e.g. "resume", ".pdf", "invoice").' },
          root: { type: 'string', description: 'Optional directory path to search inside. Leave blank to search detected drives/folders.' }
        },
        required: ['query']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'send_pc_file',
      description:
        'Send a file from the user\'s computer (PDF, doc, image, etc., up to 25 MB) directly into this Telegram chat. Always use search_pc_files first to get the exact file path.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Exact full path returned by search_pc_files.' },
          caption: { type: 'string', description: 'Optional short caption for the file.' }
        },
        required: ['path']
      }
    }
  }
]

function getAllNotes(vs: Record<string, any>): any[] {
  if (Array.isArray(vs?.notes)) return vs.notes
  if (Array.isArray(vs?.snippets)) return vs.snippets
  return []
}

function getNoteText(vs: Record<string, any>, note: any): string {
  if (!note) return ''
  const draft = note.id && vs?.drafts ? vs.drafts[note.id] : undefined
  if (typeof draft === 'string') return draft
  return typeof note.code === 'string' ? note.code : ''
}

function findBestNote(notes: any[], query: string): any | null {
  const q = query.trim().toLowerCase()
  if (!q) return null
  const exact = notes.find((n) => String(n?.title || '').trim().toLowerCase() === q)
  if (exact) return exact
  const starts = notes.find((n) => String(n?.title || '').trim().toLowerCase().startsWith(q))
  if (starts) return starts
  const contains = notes.find((n) => String(n?.title || '').toLowerCase().includes(q))
  if (contains) return contains
  return notes.find((n) => String(n?.fileName || '').toLowerCase().includes(q)) ?? null
}

function syncDraftAndEmit(id: string, title: string, content: string): void {
  useWorkspaceStore.setState((state: any) => {
    const nextDrafts = { ...(state.drafts || {}) }
    nextDrafts[id] = content
    return { drafts: nextDrafts }
  })
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('ai-saved-note', { detail: { id, code: content, title } }))
    window.dispatchEvent(new CustomEvent('ai-saved-snippet', { detail: { id, code: content, title } }))
  }
}

function getSaveAction(vs: Record<string, any>): ((note: any) => Promise<any>) | null {
  if (typeof vs?.saveNote === 'function') return vs.saveNote
  if (typeof vs?.saveSnippet === 'function') return vs.saveSnippet
  const api = (typeof window !== 'undefined' ? (window as any).api : null)
  if (typeof api?.saveNote === 'function') return api.saveNote
  if (typeof api?.saveSnippet === 'function') return api.saveSnippet
  return null
}

/** Executes a single Lumina tool call requested by the Telegram bot LLM. */
export async function executeBotTool(
  name: string,
  args: Record<string, any>,
  context: BotToolContext = {}
): Promise<string> {
  const vs = useWorkspaceStore.getState() as Record<string, any>
  const notes = getAllNotes(vs)

  try {
    switch (name) {
      case 'list_notes': {
        const folderFilter = String(args.folder || '').trim().toLowerCase()
        const filtered = folderFilter
          ? notes.filter((n) => String(n?.folderId || '').toLowerCase().includes(folderFilter))
          : notes
        const folders: string[] = Array.isArray(vs?.folders) ? vs.folders : []
        const list = filtered.slice(0, 60).map((n) => ({
          title: n.title || n.fileName || 'Untitled',
          folder: n.folderId || '',
          type: n.type || (String(n.fileName || '').endsWith('.canvas') ? 'canvas' : 'note')
        }))
        return JSON.stringify({
          totalNotes: filtered.length,
          folders: folders.slice(0, 30),
          notes: list
        })
      }

      case 'read_note': {
        const query = String(args.title || '').trim()
        const note = findBestNote(notes, query)
        if (!note) {
          return JSON.stringify({ ok: false, error: `No note found matching "${query}".` })
        }
        const content = getNoteText(vs, note)
        return JSON.stringify({
          ok: true,
          title: note.title || note.fileName || 'Untitled',
          folder: note.folderId || '',
          content: content.slice(0, 10000)
        })
      }

      case 'create_note': {
        const title = String(args.title || '').trim().replace(/[\\/:*?"<>|]/g, '')
        const content = String(args.content ?? '')
        const folderId = String(args.folder || '').trim()
        if (!title) return JSON.stringify({ ok: false, error: 'Title is required.' })
        const saveAction = getSaveAction(vs)
        if (!saveAction) {
          return JSON.stringify({ ok: false, error: 'Workspace saveNote API unavailable.' })
        }
        const note = {
          id: crypto.randomUUID(),
          title,
          code: content,
          folderId,
          language: 'markdown',
          timestamp: Date.now()
        }
        const saved = (await saveAction(note)) || note
        syncDraftAndEmit(saved.id || note.id, saved.title || title, content)
        return JSON.stringify({ ok: true, title: saved.title || title, folder: folderId })
      }

      case 'update_note':
      case 'clear_note': {
        const title = String(args.title || '').trim()
        const newContent = name === 'clear_note' ? '' : String(args.content ?? '')
        const note = findBestNote(notes, title)
        if (!note) return JSON.stringify({ ok: false, error: `Note "${title}" not found.` })
        const saveAction = getSaveAction(vs)
        if (!saveAction) {
          return JSON.stringify({ ok: false, error: 'Workspace saveNote API unavailable.' })
        }
        const saved = (await saveAction({ ...note, code: newContent, timestamp: Date.now() })) || {
          ...note,
          code: newContent
        }
        syncDraftAndEmit(saved.id || note.id, saved.title || note.title, newContent)
        return JSON.stringify({
          ok: true,
          action: name === 'clear_note' ? 'cleared' : 'updated',
          title: saved.title || note.title
        })
      }

      case 'rename_note': {
        const oldTitle = String(args.oldTitle || '').trim()
        const newTitle = String(args.newTitle || '').trim().replace(/[\\/:*?"<>|]/g, '')
        const note = findBestNote(notes, oldTitle)
        if (!note) return JSON.stringify({ ok: false, error: `Note "${oldTitle}" not found.` })
        if (!newTitle) return JSON.stringify({ ok: false, error: 'New title is required.' })
        const saveAction = getSaveAction(vs)
        if (!saveAction) {
          return JSON.stringify({ ok: false, error: 'Workspace saveNote API unavailable.' })
        }
        await saveAction({ ...note, title: newTitle, timestamp: Date.now() })
        syncDraftAndEmit(note.id, newTitle, getNoteText(vs, note))
        return JSON.stringify({ ok: true, oldTitle: note.title, newTitle })
      }

      case 'move_note': {
        const title = String(args.title || '').trim()
        const targetFolder = String(args.folder ?? '').trim()
        const note = findBestNote(notes, title)
        if (!note) return JSON.stringify({ ok: false, error: `Note "${title}" not found.` })
        const saveAction = getSaveAction(vs)
        if (!saveAction) {
          return JSON.stringify({ ok: false, error: 'Workspace saveNote API unavailable.' })
        }
        await saveAction({ ...note, folderId: targetFolder, timestamp: Date.now() })
        syncDraftAndEmit(note.id, note.title || title, getNoteText(vs, note))
        return JSON.stringify({ ok: true, title: note.title, folder: targetFolder || '(root)' })
      }

      case 'delete_note': {
        const title = String(args.title || '').trim()
        const note = findBestNote(notes, title)
        if (!note) return JSON.stringify({ ok: false, error: `Note "${title}" not found.` })
        const deleteAction = vs?.deleteNote
        if (typeof deleteAction !== 'function') {
          return JSON.stringify({ ok: false, error: 'Workspace deleteNote API unavailable.' })
        }
        await deleteAction(note.id, true)
        useWorkspaceStore.setState((state: any) => {
          if (!state.drafts || !(note.id in state.drafts)) return {}
          const nextDrafts = { ...state.drafts }
          delete nextDrafts[note.id]
          return { drafts: nextDrafts }
        })
        return JSON.stringify({ ok: true, deleted: note.title || note.id })
      }

      case 'create_diagram': {
        const cleanTitle = String(args.title || 'Untitled Canvas')
          .trim()
          .replace(/\.canvas$/i, '')
          .replace(/[\\/:*?"<>|]/g, '')
          .trim() || 'Untitled Canvas'
        const rawContent = String(args.content || '').trim()
        const folderId = String(args.folder || '').trim()
        if (!rawContent) {
          return JSON.stringify({ ok: false, error: 'Diagram content is required.' })
        }
        const saveAction = getSaveAction(vs)
        if (!saveAction) {
          return JSON.stringify({ ok: false, error: 'Workspace saveNote API unavailable.' })
        }
        const scene = buildCanvasSceneFromText(cleanTitle, rawContent)
        const serialized = JSON.stringify(scene, null, 2)
        const fileName = `${cleanTitle}.canvas`
        const relativePath = folderId ? `${folderId}/${fileName}` : fileName
        const canvasNote = {
          id: crypto.randomUUID(),
          title: cleanTitle,
          fileName,
          code: serialized,
          language: 'canvas',
          type: 'canvas',
          folderId,
          relativePath,
          timestamp: Date.now()
        }
        const saved = (await saveAction(canvasNote)) || canvasNote
        syncDraftAndEmit(saved.id || canvasNote.id, saved.title || cleanTitle, serialized)
        if (args.openInApp) {
          const selectAction = vs?.selectNote || vs?.setSelectedNote || vs?.openTab
          if (typeof selectAction === 'function') {
            selectAction({ ...saved, code: serialized, type: 'canvas', language: 'canvas' })
          }
        }
        return JSON.stringify({
          ok: true,
          fileName,
          title: cleanTitle,
          folder: folderId || '(root)',
          elements: scene.elements.length
        })
      }

      case 'open_note': {
        const title = String(args.title || '').trim()
        const note = findBestNote(notes, title)
        if (!note) return JSON.stringify({ ok: false, error: `Note "${title}" not found.` })
        const selectAction = vs?.selectNote || vs?.setSelectedNote || vs?.openTab
        if (typeof selectAction === 'function') {
          selectAction(note)
        }
        return JSON.stringify({ ok: true, opened: note.title || note.id })
      }

      case 'toggle_sidebar': {
        const side = args.side === 'right' ? 'right' : 'left'
        const wantOpen = Boolean(args.open)
        const sStore = useSettingsStore.getState()
        const currentOpen =
          side === 'left'
            ? sStore.settings.sidebarGeometry?.isLeftOpen ?? true
            : sStore.settings.rightSidebarGeometry?.isRightOpen ?? true
        if (currentOpen !== wantOpen) {
          if (side === 'left') {
            await sStore.togglePrimarySidebar()
          } else {
            await sStore.toggleSecondarySidebar()
          }
        }
        return JSON.stringify({ ok: true, side, open: wantOpen })
      }

      case 'toggle_zen_mode': {
        const enabled = Boolean(args.enabled)
        const sStore = useSettingsStore.getState()
        if (enabled) {
          await sStore.enterZenMode()
        } else {
          await sStore.exitZenMode()
        }
        return JSON.stringify({ ok: true, zenMode: enabled })
      }

      case 'search_pc_files': {
        const query = String(args.query || '').trim()
        if (!query) return JSON.stringify({ ok: false, error: 'Search query is required.' })
        const { invoke } = await import('@tauri-apps/api/core')
        const rawRoot = String(args.root || '').trim()
        let roots: string[] = []
        if (rawRoot) {
          roots = [rawRoot]
        } else {
          try {
            const drives = await invoke<string[]>('local_list_drives')
            roots = Array.isArray(drives) ? drives.slice(0, 4) : []
          } catch {
            roots = []
          }
        }
        if (roots.length === 0) {
          return JSON.stringify({ ok: false, error: 'Could not detect local drives/folders to search.' })
        }

        const allMatches: Array<{ name: string; path: string; size: number; modifiedMs: number; isDir: boolean }> = []
        for (const root of roots) {
          try {
            const res = await invoke<{
              matches: Array<{ name: string; path: string; size: number; modifiedMs: number; isDir: boolean }>
            }>('local_search_files', {
              root,
              query,
              maxResults: 20,
              maxDepth: 5
            })
            if (Array.isArray(res?.matches)) {
              for (const m of res.matches) {
                if (!m.isDir) allMatches.push(m)
              }
            }
          } catch {
            // Skip unreadable roots and keep searching
          }
          if (allMatches.length >= 25) break
        }
        return JSON.stringify({
          ok: true,
          query,
          count: allMatches.length,
          files: allMatches.slice(0, 20).map((f) => ({
            name: f.name,
            path: f.path,
            sizeKB: Math.round((f.size || 0) / 1024),
            modified: f.modifiedMs ? new Date(f.modifiedMs).toLocaleDateString() : ''
          }))
        })
      }

      case 'send_pc_file': {
        const filePath = String(args.path || '').trim()
        const caption = args.caption ? String(args.caption) : undefined
        if (!filePath) return JSON.stringify({ ok: false, error: 'File path is required.' })
        if (!context.botToken || context.chatId === undefined) {
          return JSON.stringify({ ok: false, error: 'Telegram chat context unavailable for file upload.' })
        }
        const { invoke } = await import('@tauri-apps/api/core')
        void telegramSendChatAction(context.botToken, context.chatId, 'upload_document', context.signal).catch(
          () => {}
        )
        const fileRes = await invoke<{
          path: string
          fileName: string
          size: number
          base64: string
        }>('local_read_file_base64', { path: filePath })

        const binary = atob(fileRes.base64)
        const bytes = new Uint8Array(binary.length)
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i)
        }
        const sent = await telegramSendDocument(
          context.botToken,
          context.chatId,
          bytes,
          fileRes.fileName,
          caption,
          context.signal
        )
        if (!sent.ok) {
          return JSON.stringify({ ok: false, error: sent.description || 'Telegram rejected file upload.' })
        }
        return JSON.stringify({
          ok: true,
          sent: fileRes.fileName,
          sizeKB: Math.round(fileRes.size / 1024)
        })
      }

      default:
        return JSON.stringify({ ok: false, error: `Unknown tool: ${name}` })
    }
  } catch (err) {
    return JSON.stringify({
      ok: false,
      error: err instanceof Error ? err.message : 'Tool execution failed.'
    })
  }
}
