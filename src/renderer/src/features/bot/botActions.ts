/**
 * Compact, DRY inline quick-action button registry for Lumina's Telegram Bot.
 * Maps short opaque tokens to note references so `callback_data` always stays
 * well under Telegram's 64-byte limit.
 */
import type { TelegramInlineKeyboardButton, TelegramInlineKeyboardMarkup } from './botTypes'

export type QuickActionKind = 'read' | 'prev' | 'open' | 'del' | 'note_att'

export interface QuickActionTarget {
  kind: 'note' | 'attachment'
  id: string
  title: string
  isCanvas?: boolean
  hasMermaid?: boolean
  relPath?: string
  attachmentKind?: 'photo' | 'document' | 'voice' | 'audio'
}

const MAX_REGISTRY_SIZE = 200
const registry = new Map<string, QuickActionTarget>()
let seq = 0

function registerTarget(target: QuickActionTarget): string {
  // Reuse existing key for identical note id when possible
  for (const [key, val] of registry.entries()) {
    if (val.kind === target.kind && val.id === target.id && val.relPath === target.relPath) {
      return key
    }
  }
  seq = (seq + 1) % 1_000_000
  const key = `t${seq.toString(36)}`
  registry.set(key, target)
  if (registry.size > MAX_REGISTRY_SIZE) {
    const oldest = registry.keys().next().value
    if (oldest) registry.delete(oldest)
  }
  return key
}

export function getQuickActionTarget(refKey: string): QuickActionTarget | null {
  return registry.get(refKey) ?? null
}

export function clearQuickActionRegistry(): void {
  registry.clear()
  seq = 0
}

export function encodeQuickAction(action: QuickActionKind, target: QuickActionTarget): string {
  const key = registerTarget(target)
  return `qa:${action}:${key}`
}

export function decodeQuickAction(
  data: string
): { action: QuickActionKind; target: QuickActionTarget } | null {
  const match = data.match(/^qa:(read|prev|open|del|note_att):([a-z0-9]+)$/)
  if (!match) return null
  const target = getQuickActionTarget(match[2])
  if (!target) return null
  return { action: match[1] as QuickActionKind, target }
}

function truncateLabel(text: string, max = 22): string {
  const clean = text.trim()
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean
}

export interface NoteActionItem {
  id: string
  title: string
  isCanvas?: boolean
  hasMermaid?: boolean
}

/** Builds compact one-tap inline buttons for a single note or a list of search matches. */
export function buildNoteActionKeyboard(notes: NoteActionItem[]): TelegramInlineKeyboardMarkup | undefined {
  if (notes.length === 0) return undefined

  if (notes.length === 1) {
    const n = notes[0]
    const target: QuickActionTarget = {
      kind: 'note',
      id: n.id,
      title: n.title,
      isCanvas: n.isCanvas,
      hasMermaid: n.hasMermaid
    }
    const row: TelegramInlineKeyboardButton[] = [
      { text: 'Read', callback_data: encodeQuickAction('read', target) }
    ]
    if (n.isCanvas || n.hasMermaid) {
      row.push({ text: 'Preview', callback_data: encodeQuickAction('prev', target) })
    }
    row.push(
      { text: 'Open', callback_data: encodeQuickAction('open', target) },
      { text: 'Delete', callback_data: encodeQuickAction('del', target) }
    )
    return { inline_keyboard: [row] }
  }

  const rows: TelegramInlineKeyboardButton[][] = notes.slice(0, 5).map((n) => {
    const target: QuickActionTarget = {
      kind: 'note',
      id: n.id,
      title: n.title,
      isCanvas: n.isCanvas,
      hasMermaid: n.hasMermaid
    }
    const row: TelegramInlineKeyboardButton[] = [
      { text: `📖 ${truncateLabel(n.title, 20)}`, callback_data: encodeQuickAction('read', target) }
    ]
    if (n.isCanvas || n.hasMermaid) {
      row.push({ text: '🖼', callback_data: encodeQuickAction('prev', target) })
    }
    row.push(
      { text: '↗', callback_data: encodeQuickAction('open', target) },
      { text: '🗑', callback_data: encodeQuickAction('del', target) }
    )
    return row
  })

  return { inline_keyboard: rows }
}

/** Builds a one-tap button to turn a saved Telegram attachment into a new note. */
export function buildAttachmentActionKeyboard(
  relPath: string,
  fileName: string,
  attachmentKind: 'photo' | 'document' | 'voice' | 'audio'
): TelegramInlineKeyboardMarkup {
  const target: QuickActionTarget = {
    kind: 'attachment',
    id: relPath,
    title: fileName,
    relPath,
    attachmentKind
  }
  return {
    inline_keyboard: [
      [{ text: '📝 Create Note with Attachment', callback_data: encodeQuickAction('note_att', target) }]
    ]
  }
}
