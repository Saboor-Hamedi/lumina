import { useSettingsStore } from '../../core/store/SettingStore'
import { useWorkspaceStore } from '../../core/store/workspaceStore'
import { parseSceneJson, serializeScene } from '../lumina-draw/engine/exportScene'
import { exportToSvgString } from '../lumina-draw/engine/exportSvg'
import { buildCanvasSceneFromText } from '../lumina-draw/engine/textToCanvas'
import { getSelectionBounds } from '../lumina-draw/geometry/math'
import {
  base64ToBytes,
  extractImagePathsFromMarkdown,
  extractMermaidBlocksFromMarkdown,
  rasterizeSvgToPngBytes,
  resolveVaultAssetPath,
  upsertMermaidBlockInMarkdown
} from './botMedia'
import {
  deleteNoteMetadata,
  fetchNoteMetadata,
  upsertNoteMetadata
} from '../Editor/meta/metadata/metadataClient'
import type { MetadataPropertyType } from '../Editor/meta/metadata/types'
import { parseWhenExpression } from './botScheduler'
import {
  DEFAULT_TELEGRAM_BOT_SETTINGS,
  type BotReminder,
  type TelegramBotSettings
} from './botTypes'
import {
  parseAllowedUserIds,
  telegramSendChatAction,
  telegramSendDocument,
  telegramSendPhoto
} from './telegramApi'

const SENSITIVE_TOOLS = new Set([
  'delete_note',
  'clear_note',
  'search_pc_files',
  'send_pc_file',
  'send_note_images'
])

/**
 * Returns true when optional Strict Privacy Lock is ON and no Allowed User IDs are configured.
 * Used by both `botTools` and `botService` (for incoming attachments) so the rule stays DRY.
 */
export function isPrivacyLockTriggered(settings: TelegramBotSettings): boolean {
  return Boolean(settings.strictPrivacyLock) && parseAllowedUserIds(settings.allowedUserIds || '').size === 0
}

export const PRIVACY_LOCK_MESSAGE =
  'Strict Privacy Lock is enabled, but Allowed User IDs is empty. Send /id to your bot and add your ID in Settings → Bot.'

export interface BotToolContext {
  chatId?: number
  botToken?: string
  signal?: AbortSignal
  /** When true, destructive actions (`delete_note`, `clear_note`) queue a confirmation prompt instead of executing immediately. */
  requireConfirmation?: boolean
  /** Callback used by `botService` to send inline confirmation buttons. */
  onConfirmRequest?: (action: PendingBotAction) => Promise<void>
}

export interface PendingBotAction {
  id: string
  chatId: number
  action: 'delete_note' | 'clear_note'
  noteId: string
  noteTitle: string
  createdAt: number
}

const PENDING_ACTION_TTL_MS = 5 * 60 * 1000
const pendingActions = new Map<string, PendingBotAction>()

function pruneExpiredPendingActions(nowMs = Date.now()): void {
  for (const [id, item] of pendingActions.entries()) {
    if (nowMs - item.createdAt > PENDING_ACTION_TTL_MS) {
      pendingActions.delete(id)
    }
  }
}

export function getPendingAction(id: string): PendingBotAction | null {
  pruneExpiredPendingActions()
  return pendingActions.get(id) ?? null
}

export function consumePendingAction(id: string): PendingBotAction | null {
  pruneExpiredPendingActions()
  const item = pendingActions.get(id) ?? null
  if (item) pendingActions.delete(id)
  return item
}

export function getLatestPendingActionForChat(chatId: number): PendingBotAction | null {
  pruneExpiredPendingActions()
  let latest: PendingBotAction | null = null
  for (const item of pendingActions.values()) {
    if (item.chatId === chatId && (!latest || item.createdAt > latest.createdAt)) {
      latest = item
    }
  }
  return latest
}

export function clearPendingActions(): void {
  pendingActions.clear()
}

function getBotSettings(): TelegramBotSettings {
  const raw = useSettingsStore.getState().settings.telegramBot as TelegramBotSettings | undefined
  return { ...DEFAULT_TELEGRAM_BOT_SETTINGS, ...(raw ?? {}) }
}

async function patchBotSettings(patch: Partial<TelegramBotSettings>): Promise<void> {
  const current = getBotSettings()
  await useSettingsStore.getState().updateSetting('telegramBot', { ...current, ...patch })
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
      description: 'List notes and folders in the user\'s Brinsharp workspace.',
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
      description: 'Read the full text content of a note from the user\'s Brinsharp workspace by title or keyword.',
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
      description: 'Create and save a new Markdown note in the user\'s Brinsharp workspace.',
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
      description: 'Rename an existing note in the user\'s Brinsharp workspace.',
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
      description: 'Delete a note from the user\'s Brinsharp workspace by title.',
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
      description: 'Open a note in the Brinsharp Editor window.',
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
      description: 'Open or close Brinsharp\'s left sidebar (File Explorer) or right sidebar (AI dock).',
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
        'Create a real native Brinsharp `.canvas` visual diagram (flowchart, architecture, mind map, sequence, etc.) in the user\'s workspace. Pass Mermaid syntax, `A -> B -> C` flows, or bullet outlines in `content`.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Diagram title without .canvas extension.' },
          content: {
            type: 'string',
            description: 'Diagram specification: arrow flows like `Start -> Process -> End`, Mermaid diagram, or structured outline.'
          },
          folder: { type: 'string', description: 'Optional destination folder.' },
          embedInNote: {
            type: 'string',
            description: 'Optional existing Markdown note title to embed `![[Title.canvas]]` into automatically.'
          },
          openInApp: { type: 'boolean', description: 'If true, opens the new canvas tab in Brinsharp.' }
        },
        required: ['title', 'content']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'update_diagram',
      description:
        'Update an existing `.canvas` diagram (replace or append elements) OR update/insert a ```mermaid diagram inside an existing Markdown note. Always call this instead of `create_diagram` when modifying an existing diagram.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Existing diagram (`.canvas`) or Markdown note title.' },
          content: {
            type: 'string',
            description: 'Updated diagram specification: arrow flows (`A -> B -> C`), Mermaid syntax, or structured outline.'
          },
          mode: {
            type: 'string',
            enum: ['replace', 'append'],
            description: 'For `.canvas` files: "replace" rebuilds the diagram; "append" adds new elements beside existing ones. Defaults to "replace".'
          },
          openInApp: { type: 'boolean', description: 'If true, opens the updated diagram in Brinsharp.' }
        },
        required: ['title', 'content']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'send_diagram_preview',
      description:
        'Render an existing `.canvas` diagram (or the Mermaid diagram inside a Markdown note) as a PNG image and send it directly into this Telegram chat as a photo preview.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Diagram (`.canvas`) or Markdown note title containing a Mermaid diagram.' },
          caption: { type: 'string', description: 'Optional caption for the preview image.' },
          theme: {
            type: 'string',
            enum: ['light', 'dark'],
            description: 'Optional preview theme (defaults to "light").'
          }
        },
        required: ['title']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'send_note_images',
      description:
        'Extract images embedded in a Markdown note (e.g. `.lumina/assets/...` or `![[image.png]]`) and send them directly into this Telegram chat as photo previews.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Markdown note title containing the images.' },
          query: { type: 'string', description: 'Optional filename/alt-text keyword to filter which images to send.' },
          limit: { type: 'number', description: 'Maximum number of images to send (default 5, max 10).' }
        },
        required: ['title']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'toggle_zen_mode',
      description: 'Enter or exit Zen Mode in Brinsharp.',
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
  },
  {
    type: 'function',
    function: {
      name: 'get_note_metadata',
      description: 'Read structured metadata properties of a note (author, status, tags, date, url, priority, custom fields).',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Note title to inspect metadata for.' }
        },
        required: ['title']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'set_note_metadata',
      description: 'Add or update a structured metadata property on a note (e.g. author, status, tags, url, date, priority, custom key).',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Note title.' },
          key: { type: 'string', description: 'Metadata property name (e.g. "author", "status", "tags").' },
          value: { type: 'string', description: 'Value to store.' },
          type: {
            type: 'string',
            enum: ['text', 'number', 'date', 'checkbox', 'select', 'multi_select', 'url', 'email'],
            description: 'Optional property type (defaults to "text").'
          }
        },
        required: ['title', 'key', 'value']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'delete_note_metadata',
      description: 'Delete a metadata property from a note.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Note title.' },
          key: { type: 'string', description: 'Metadata property key to remove.' }
        },
        required: ['title', 'key']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'schedule_reminder',
      description:
        'Schedule a proactive Telegram reminder message for the user (one-time or daily).',
      parameters: {
        type: 'object',
        properties: {
          message: { type: 'string', description: 'Reminder text to send when due.' },
          when: {
            type: 'string',
            description: 'Relative duration ("10m", "2h", "in 30 min"), clock time ("09:00"), or "daily 09:00".'
          },
          recurrence: {
            type: 'string',
            enum: ['once', 'daily'],
            description: 'Optional override for recurrence.'
          }
        },
        required: ['message', 'when']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'list_reminders',
      description: 'List all active scheduled Telegram reminders.',
      parameters: {
        type: 'object',
        properties: {}
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'cancel_reminder',
      description: 'Cancel a scheduled reminder by ID or matching message text.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Reminder ID or keyword from its message.' }
        },
        required: ['query']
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
  if (SENSITIVE_TOOLS.has(name) && isPrivacyLockTriggered(getBotSettings())) {
    return JSON.stringify({
      ok: false,
      blockedByPrivacyLock: true,
      error: PRIVACY_LOCK_MESSAGE
    })
  }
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
        const metaEntries = note.id ? await fetchNoteMetadata(String(note.id)).catch(() => []) : []
        const metadata = Object.fromEntries(metaEntries.map((m) => [m.key, m.value]))
        return JSON.stringify({
          ok: true,
          title: note.title || note.fileName || 'Untitled',
          folder: note.folderId || '',
          ...(metaEntries.length > 0 ? { metadata } : {}),
          content: content.slice(0, 10000)
        })
      }

      case 'get_note_metadata': {
        const query = String(args.title || '').trim()
        const note = findBestNote(notes, query)
        if (!note) {
          return JSON.stringify({ ok: false, error: `No note found matching "${query}".` })
        }
        const entries = note.id ? await fetchNoteMetadata(String(note.id)) : []
        return JSON.stringify({
          ok: true,
          title: note.title || note.fileName || 'Untitled',
          count: entries.length,
          metadata: Object.fromEntries(entries.map((m) => [m.key, m.value])),
          properties: entries.map((m) => ({ key: m.key, type: m.propType, value: m.value }))
        })
      }

      case 'set_note_metadata': {
        const query = String(args.title || '').trim()
        const key = String(args.key || '').trim()
        const value = String(args.value ?? '')
        const propType = (String(args.type || 'text').trim() || 'text') as MetadataPropertyType
        if (!query || !key) {
          return JSON.stringify({ ok: false, error: 'Note title and metadata key are required.' })
        }
        const note = findBestNote(notes, query)
        if (!note || !note.id) {
          return JSON.stringify({ ok: false, error: `No note found matching "${query}".` })
        }
        const updated = await upsertNoteMetadata(String(note.id), key, propType, value)
        if (!updated) {
          return JSON.stringify({ ok: false, error: 'Could not save metadata property.' })
        }
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('lumina-metadata-updated', { detail: { noteId: note.id } }))
        }
        return JSON.stringify({
          ok: true,
          title: note.title || note.fileName || 'Untitled',
          key,
          value,
          type: propType
        })
      }

      case 'delete_note_metadata': {
        const query = String(args.title || '').trim()
        const key = String(args.key || '').trim()
        if (!query || !key) {
          return JSON.stringify({ ok: false, error: 'Note title and metadata key are required.' })
        }
        const note = findBestNote(notes, query)
        if (!note || !note.id) {
          return JSON.stringify({ ok: false, error: `No note found matching "${query}".` })
        }
        const updated = await deleteNoteMetadata(String(note.id), key)
        if (!updated) {
          return JSON.stringify({ ok: false, error: 'Could not delete metadata property.' })
        }
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('lumina-metadata-updated', { detail: { noteId: note.id } }))
        }
        return JSON.stringify({ ok: true, title: note.title || note.fileName || 'Untitled', deletedKey: key })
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
        if (name === 'clear_note' && context.requireConfirmation && context.chatId !== undefined) {
          const action: PendingBotAction = {
            id: crypto.randomUUID().slice(0, 8),
            chatId: context.chatId,
            action: 'clear_note',
            noteId: note.id,
            noteTitle: note.title || note.fileName || title,
            createdAt: Date.now()
          }
          pendingActions.set(action.id, action)
          if (context.onConfirmRequest) {
            await context.onConfirmRequest(action)
          }
          return JSON.stringify({
            ok: false,
            pendingConfirmation: true,
            actionId: action.id,
            message: `Asked the user to confirm clearing "${action.noteTitle}". Do NOT claim it has been cleared yet.`
          })
        }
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
        if (context.requireConfirmation && context.chatId !== undefined) {
          const action: PendingBotAction = {
            id: crypto.randomUUID().slice(0, 8),
            chatId: context.chatId,
            action: 'delete_note',
            noteId: note.id,
            noteTitle: note.title || note.fileName || title,
            createdAt: Date.now()
          }
          pendingActions.set(action.id, action)
          if (context.onConfirmRequest) {
            await context.onConfirmRequest(action)
          }
          return JSON.stringify({
            ok: false,
            pendingConfirmation: true,
            actionId: action.id,
            message: `Asked the user to confirm deleting "${action.noteTitle}". Do NOT claim it has been deleted yet.`
          })
        }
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

        let embeddedIn: string | undefined
        const embedTarget = String(args.embedInNote || '').trim()
        if (embedTarget) {
          const targetNote = findBestNote(notes, embedTarget)
          if (targetNote) {
            const existingBody = getNoteText(vs, targetNote)
            const embedTag = `![[${fileName}]]`
            if (!existingBody.includes(embedTag)) {
              const updatedBody = `${existingBody.trimEnd()}${existingBody.trim() ? '\n\n' : ''}${embedTag}\n`
              await saveAction({ ...targetNote, code: updatedBody, timestamp: Date.now() })
              syncDraftAndEmit(targetNote.id, targetNote.title || embedTarget, updatedBody)
            }
            embeddedIn = targetNote.title || embedTarget
          }
        }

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
          elements: scene.elements.length,
          ...(embeddedIn ? { embeddedIn } : {})
        })
      }

      case 'update_diagram': {
        const query = String(args.title || '').trim()
        const rawContent = String(args.content || '').trim()
        const mode = args.mode === 'append' ? 'append' : 'replace'
        if (!query || !rawContent) {
          return JSON.stringify({ ok: false, error: 'Both title and content are required.' })
        }
        const saveAction = getSaveAction(vs)
        if (!saveAction) {
          return JSON.stringify({ ok: false, error: 'Workspace saveNote API unavailable.' })
        }

        // Prefer matching a `.canvas` file first when both exist
        const canvasNotes = notes.filter(
          (n) =>
            n?.type === 'canvas' ||
            n?.language === 'canvas' ||
            String(n?.fileName || n?.title || '').toLowerCase().endsWith('.canvas')
        )
        const target = findBestNote(canvasNotes, query) || findBestNote(notes, query)
        if (!target) {
          return JSON.stringify({
            ok: false,
            error: `No diagram or note found matching "${query}".`
          })
        }

        const isCanvas =
          target?.type === 'canvas' ||
          target?.language === 'canvas' ||
          String(target?.fileName || target?.title || '').toLowerCase().endsWith('.canvas')

        if (isCanvas) {
          const cleanTitle = String(target.title || query).replace(/\.canvas$/i, '').trim()
          const compiled = buildCanvasSceneFromText(cleanTitle, rawContent)
          let finalElements = compiled.elements
          let gridEnabled = true
          let snapToGrid = true
          let gridStyle: any = 'dots'
          let groupNames: Record<string, string> | undefined
          let canvasBg: string | undefined

          if (mode === 'append') {
            const rawExisting = getNoteText(vs, target)
            if (rawExisting.trim()) {
              try {
                const parsed = parseSceneJson(rawExisting)
                gridEnabled = parsed.gridEnabled ?? true
                snapToGrid = parsed.snapToGrid ?? true
                gridStyle = parsed.gridStyle ?? 'dots'
                groupNames = parsed.groupNames
                canvasBg = parsed.canvasBg
                const existingVisible = parsed.elements.filter((el) => !el.isHidden)
                if (existingVisible.length > 0 && compiled.elements.length > 0) {
                const exBounds = getSelectionBounds(existingVisible)
                const newBounds = getSelectionBounds(compiled.elements)
                if (exBounds && newBounds) {
                  const dx = exBounds.x + exBounds.width + 80 - newBounds.x
                  const dy = exBounds.y - newBounds.y
                  const shifted = compiled.elements.map((el) => ({
                    ...el,
                    x: el.x + dx,
                    y: el.y + dy
                  }))
                  finalElements = [...parsed.elements, ...shifted]
                } else {
                  finalElements = [...parsed.elements, ...compiled.elements]
                }
                } else {
                  finalElements = [...parsed.elements, ...compiled.elements]
                }
              } catch {
                finalElements = compiled.elements
              }
            }
          }

          const serialized = serializeScene(
            finalElements,
            gridEnabled,
            snapToGrid,
            gridStyle,
            groupNames,
            canvasBg
          )
          const saved = (await saveAction({
            ...target,
            code: serialized,
            language: 'canvas',
            type: 'canvas',
            timestamp: Date.now()
          })) || { ...target, code: serialized }
          syncDraftAndEmit(saved.id || target.id, saved.title || cleanTitle, serialized)
          if (args.openInApp) {
            const selectAction = vs?.selectNote || vs?.setSelectedNote || vs?.openTab
            if (typeof selectAction === 'function') {
              selectAction({ ...saved, code: serialized, type: 'canvas', language: 'canvas' })
            }
          }
          return JSON.stringify({
            ok: true,
            updated: saved.title || cleanTitle,
            type: 'canvas',
            mode,
            elements: finalElements.length
          })
        }

        // Markdown note: upsert the fenced ```mermaid block directly in the note
        const currentMd = getNoteText(vs, target)
        const { updated, replaced } = upsertMermaidBlockInMarkdown(currentMd, rawContent)
        const saved = (await saveAction({ ...target, code: updated, timestamp: Date.now() })) || {
          ...target,
          code: updated
        }
        syncDraftAndEmit(saved.id || target.id, saved.title || target.title, updated)
        if (args.openInApp) {
          const selectAction = vs?.selectNote || vs?.setSelectedNote || vs?.openTab
          if (typeof selectAction === 'function') {
            selectAction({ ...saved, code: updated })
          }
        }
        return JSON.stringify({
          ok: true,
          updated: saved.title || target.title,
          type: 'mermaid-in-note',
          action: replaced ? 'replaced-mermaid-block' : 'appended-mermaid-block'
        })
      }

      case 'send_diagram_preview': {
        const query = String(args.title || '').trim()
        const caption = args.caption ? String(args.caption) : undefined
        const theme: 'light' | 'dark' = args.theme === 'dark' ? 'dark' : 'light'
        if (!query) return JSON.stringify({ ok: false, error: 'Diagram or note title is required.' })
        if (!context.botToken || context.chatId === undefined) {
          return JSON.stringify({ ok: false, error: 'Telegram chat context unavailable.' })
        }

        const canvasNotes = notes.filter(
          (n) =>
            n?.type === 'canvas' ||
            n?.language === 'canvas' ||
            String(n?.fileName || n?.title || '').toLowerCase().endsWith('.canvas')
        )
        const target = findBestNote(canvasNotes, query) || findBestNote(notes, query)
        if (!target) {
          return JSON.stringify({ ok: false, error: `No diagram or note found matching "${query}".` })
        }

        const isCanvas =
          target?.type === 'canvas' ||
          target?.language === 'canvas' ||
          String(target?.fileName || target?.title || '').toLowerCase().endsWith('.canvas')
        const rawText = getNoteText(vs, target)
        let svgString = ''
        let filename = `${String(target.title || 'diagram').replace(/[^\w.-]+/g, '_')}.png`

        if (isCanvas) {
          const scene = parseSceneJson(rawText)
          const visible = scene.elements.filter((el) => !el.isHidden)
          if (visible.length === 0) {
            return JSON.stringify({ ok: false, error: `"${target.title}" canvas is empty.` })
          }
          svgString = exportToSvgString(visible, theme === 'dark', true, scene.canvasBg)
        } else {
          const blocks = extractMermaidBlocksFromMarkdown(rawText)
          if (blocks.length === 0) {
            return JSON.stringify({
              ok: false,
              error: `"${target.title}" does not contain a Mermaid diagram block.`
            })
          }
          const mermaidMod = await import('mermaid')
          const mermaid = mermaidMod.default
          mermaid.initialize({ startOnLoad: false, theme: theme === 'dark' ? 'dark' : 'default' })
          const rendered = await mermaid.render(`lumina-bot-mmd-${Date.now()}`, blocks[0])
          svgString = rendered.svg
        }

        void telegramSendChatAction(context.botToken, context.chatId, 'upload_document', context.signal).catch(
          () => {}
        )
        const pngBytes = await rasterizeSvgToPngBytes(svgString, {
          background: theme === 'dark' ? '#0f172a' : '#ffffff'
        })
        const sent = await telegramSendPhoto(
          context.botToken,
          context.chatId,
          pngBytes,
          filename,
          caption || `${target.title || 'Diagram'} preview`,
          context.signal
        )
        if (!sent.ok) {
          return JSON.stringify({ ok: false, error: sent.description || 'Telegram rejected photo upload.' })
        }
        return JSON.stringify({ ok: true, sent: filename, type: isCanvas ? 'canvas' : 'mermaid' })
      }

      case 'send_note_images': {
        const query = String(args.title || '').trim()
        const filter = String(args.query || '').trim().toLowerCase()
        const limit = Math.min(10, Math.max(1, Number(args.limit) || 5))
        if (!query) return JSON.stringify({ ok: false, error: 'Note title is required.' })
        if (!context.botToken || context.chatId === undefined) {
          return JSON.stringify({ ok: false, error: 'Telegram chat context unavailable.' })
        }
        const target = findBestNote(notes, query)
        if (!target) {
          return JSON.stringify({ ok: false, error: `No note found matching "${query}".` })
        }
        const rawText = getNoteText(vs, target)
        let imgs = extractImagePathsFromMarkdown(rawText)
        if (filter) {
          imgs = imgs.filter(
            (i) => i.alt.toLowerCase().includes(filter) || i.rawPath.toLowerCase().includes(filter)
          )
        }
        if (imgs.length === 0) {
          return JSON.stringify({ ok: false, error: `No matching images found in "${target.title}".` })
        }

        const wsPath = String(useSettingsStore.getState().settings.workspacePath || '')
        const { invoke } = await import('@tauri-apps/api/core')
        const sentNames: string[] = []
        const errors: string[] = []

        for (const img of imgs.slice(0, limit)) {
          const absPath = resolveVaultAssetPath(img.rawPath, wsPath)
          try {
            const fileRes = await invoke<{
              path: string
              fileName: string
              size: number
              base64: string
            }>('local_read_file_base64', { path: absPath })
            const bytes = base64ToBytes(fileRes.base64)
            const sent = await telegramSendPhoto(
              context.botToken,
              context.chatId,
              bytes,
              fileRes.fileName,
              img.alt || fileRes.fileName,
              context.signal
            )
            if (sent.ok) {
              sentNames.push(fileRes.fileName)
            } else {
              errors.push(`${fileRes.fileName}: ${sent.description || 'upload failed'}`)
            }
          } catch (err) {
            errors.push(`${img.rawPath}: ${err instanceof Error ? err.message : 'unreadable'}`)
          }
        }

        return JSON.stringify({
          ok: sentNames.length > 0,
          sentCount: sentNames.length,
          sent: sentNames,
          ...(errors.length > 0 ? { errors } : {})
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

        const bytes = base64ToBytes(fileRes.base64)
        const isImage = /\.(png|jpe?g|webp|gif)$/i.test(fileRes.fileName)
        const sent = isImage
          ? await telegramSendPhoto(
              context.botToken,
              context.chatId,
              bytes,
              fileRes.fileName,
              caption,
              context.signal
            )
          : await telegramSendDocument(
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

      case 'schedule_reminder': {
        const message = String(args.message || '').trim()
        const whenRaw = String(args.when || '').trim()
        if (!message || !whenRaw) {
          return JSON.stringify({ ok: false, error: 'Both message and when are required.' })
        }
        if (context.chatId === undefined) {
          return JSON.stringify({ ok: false, error: 'Telegram chat ID unavailable.' })
        }
        const parsed = parseWhenExpression(whenRaw)
        if (!parsed) {
          return JSON.stringify({
            ok: false,
            error: `Could not understand time "${whenRaw}". Try "10m", "2h", "09:00", or "daily 09:00".`
          })
        }
        const recurrence: 'once' | 'daily' =
          args.recurrence === 'daily' ? 'daily' : parsed.recurrence
        const reminder: BotReminder = {
          id: crypto.randomUUID().slice(0, 8),
          chatId: context.chatId,
          message,
          triggerAtMs: parsed.triggerAtMs,
          createdAtMs: Date.now(),
          recurrence
        }
        const bot = getBotSettings()
        const nextReminders = [...(bot.reminders ?? []), reminder]
        await patchBotSettings({ reminders: nextReminders })
        return JSON.stringify({
          ok: true,
          id: reminder.id,
          message: reminder.message,
          recurrence: reminder.recurrence,
          triggerAt: new Date(reminder.triggerAtMs).toLocaleString()
        })
      }

      case 'list_reminders': {
        const reminders = getBotSettings().reminders ?? []
        return JSON.stringify({
          ok: true,
          count: reminders.length,
          reminders: reminders
            .slice()
            .sort((a, b) => a.triggerAtMs - b.triggerAtMs)
            .map((r) => ({
              id: r.id,
              message: r.message,
              recurrence: r.recurrence,
              triggerAt: new Date(r.triggerAtMs).toLocaleString()
            }))
        })
      }

      case 'cancel_reminder': {
        const query = String(args.query || '').trim().toLowerCase()
        if (!query) return JSON.stringify({ ok: false, error: 'Reminder ID or keyword required.' })
        const bot = getBotSettings()
        const existing = bot.reminders ?? []
        const remaining = existing.filter(
          (r) => r.id.toLowerCase() !== query && !r.message.toLowerCase().includes(query)
        )
        const removed = existing.length - remaining.length
        if (removed === 0) {
          return JSON.stringify({ ok: false, error: `No reminder found matching "${query}".` })
        }
        await patchBotSettings({ reminders: remaining })
        return JSON.stringify({ ok: true, removed, remaining: remaining.length })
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