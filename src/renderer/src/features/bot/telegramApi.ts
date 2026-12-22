import type {
  TelegramApiResponse,
  TelegramMessage,
  TelegramUpdate,
  TelegramUser
} from './botTypes'

const TELEGRAM_API_BASE = 'https://api.telegram.org'
const TELEGRAM_MAX_MSG_LEN = 4000

export type FetchLike = typeof fetch

function buildUrl(token: string, method: string): string {
  return `${TELEGRAM_API_BASE}/bot${token.trim()}/${method}`
}

/** Parses a comma/space-separated allowlist string into a Set of numeric ID strings. */
export function parseAllowedUserIds(raw: string): Set<string> {
  const out = new Set<string>()
  for (const part of raw.split(/[\s,;]+/)) {
    const trimmed = part.trim()
    if (/^\d+$/.test(trimmed)) out.add(trimmed)
  }
  return out
}

/** Returns true if the sender is permitted to talk to the bot. Empty allowlist = allow all. */
export function isSenderAllowed(userId: number | undefined, allowedRaw: string): boolean {
  const allowed = parseAllowedUserIds(allowedRaw)
  if (allowed.size === 0) return true
  if (userId === undefined) return false
  return allowed.has(String(userId))
}

/** Splits long responses into Telegram-safe chunks (<= 4000 chars) respecting line breaks. */
export function splitMessageForTelegram(text: string, maxLen = TELEGRAM_MAX_MSG_LEN): string[] {
  const clean = text.trim()
  if (!clean) return []
  if (clean.length <= maxLen) return [clean]

  const chunks: string[] = []
  let remaining = clean
  while (remaining.length > maxLen) {
    let splitIdx = remaining.lastIndexOf('\n', maxLen)
    if (splitIdx < maxLen * 0.4) {
      splitIdx = remaining.lastIndexOf(' ', maxLen)
    }
    if (splitIdx < maxLen * 0.4) {
      splitIdx = maxLen
    }
    chunks.push(remaining.slice(0, splitIdx).trim())
    remaining = remaining.slice(splitIdx).trim()
  }
  if (remaining) chunks.push(remaining)
  return chunks
}

async function callTelegram<T>(
  token: string,
  method: string,
  body?: Record<string, unknown>,
  signal?: AbortSignal,
  fetchImpl: FetchLike = fetch
): Promise<TelegramApiResponse<T>> {
  const cleanToken = token.trim()
  if (!cleanToken) {
    return { ok: false, description: 'Bot token is empty.' }
  }
  const res = await fetchImpl(buildUrl(cleanToken, method), {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal
  })
  const data = (await res.json()) as TelegramApiResponse<T>
  return data
}

export function telegramGetMe(
  token: string,
  signal?: AbortSignal,
  fetchImpl?: FetchLike
): Promise<TelegramApiResponse<TelegramUser>> {
  return callTelegram<TelegramUser>(token, 'getMe', undefined, signal, fetchImpl)
}

export function telegramGetUpdates(
  token: string,
  offset: number,
  timeoutSec = 25,
  signal?: AbortSignal,
  fetchImpl?: FetchLike
): Promise<TelegramApiResponse<TelegramUpdate[]>> {
  return callTelegram<TelegramUpdate[]>(
    token,
    'getUpdates',
    { offset, timeout: timeoutSec, allowed_updates: ['message'] },
    signal,
    fetchImpl
  )
}

/** Escapes HTML special characters for Telegram `parse_mode: 'HTML'`. */
function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/**
 * Converts common Markdown into clean Telegram-safe HTML so Telegram renders
 * real bold, italic, inline code, code blocks, and headings instead of raw `**`/`#` symbols.
 */
export function markdownToTelegramHtml(md: string): string {
  const codeBlocks: string[] = []
  // Stash fenced code blocks first
  let out = md.replace(/```(?:\w+)?\n?([\s\S]*?)```/g, (_m, code: string) => {
    const idx = codeBlocks.length
    codeBlocks.push(`<pre>${escapeHtml(code.replace(/\n$/, ''))}</pre>`)
    return `\u0000CODEBLOCK${idx}\u0000`
  })

  // Escape HTML in remaining prose
  out = escapeHtml(out)

  // Stash inline code
  const inlineCodes: string[] = []
  out = out.replace(/`([^`\n]+)`/g, (_m, code: string) => {
    const idx = inlineCodes.length
    inlineCodes.push(`<code>${code}</code>`)
    return `\u0000INLINE${idx}\u0000`
  })

  // Headings -> bold line
  out = out.replace(/^#{1,6}\s+(.+)$/gm, '<b>$1</b>')
  // Bullet list markers -> clean bullet
  out = out.replace(/^\s*[-*]\s+/gm, '• ')
  // Bold **text** or __text__
  out = out.replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
  out = out.replace(/__([^_\n]+)__/g, '<b>$1</b>')
  // Italic *text* or _text_
  out = out.replace(/(?<!\w)\*([^*\n]+)\*(?!\w)/g, '<i>$1</i>')
  out = out.replace(/(?<!\w)_([^_\n]+)_(?!\w)/g, '<i>$1</i>')

  // Restore inline code & fenced blocks
  out = out.replace(/\u0000INLINE(\d+)\u0000/g, (_m, idx) => inlineCodes[Number(idx)] ?? '')
  out = out.replace(/\u0000CODEBLOCK(\d+)\u0000/g, (_m, idx) => codeBlocks[Number(idx)] ?? '')
  return out
}

export async function telegramSendMessage(
  token: string,
  chatId: number,
  text: string,
  signal?: AbortSignal,
  fetchImpl?: FetchLike
): Promise<TelegramApiResponse<TelegramMessage>> {
  const parts = splitMessageForTelegram(text)
  if (parts.length === 0) {
    return { ok: false, description: 'Message text is empty.' }
  }
  let last: TelegramApiResponse<TelegramMessage> = { ok: false, description: 'Not sent.' }
  for (const part of parts) {
    const html = markdownToTelegramHtml(part)
    last = await callTelegram<TelegramMessage>(
      token,
      'sendMessage',
      { chat_id: chatId, text: html, parse_mode: 'HTML' },
      signal,
      fetchImpl
    )
    // Fallback to plain text if Telegram ever rejects malformed HTML
    if (!last.ok && last.description?.toLowerCase().includes('parse')) {
      last = await callTelegram<TelegramMessage>(
        token,
        'sendMessage',
        { chat_id: chatId, text: part },
        signal,
        fetchImpl
      )
    }
    if (!last.ok) return last
  }
  return last
}

export function telegramSendChatAction(
  token: string,
  chatId: number,
  action: 'typing' | 'upload_document' = 'typing',
  signal?: AbortSignal,
  fetchImpl?: FetchLike
): Promise<TelegramApiResponse<boolean>> {
  return callTelegram<boolean>(token, 'sendChatAction', { chat_id: chatId, action }, signal, fetchImpl)
}

/** Uploads a binary file (PDF, image, doc, zip, etc.) straight to a Telegram chat. */
export async function telegramSendDocument(
  token: string,
  chatId: number,
  bytes: Uint8Array,
  filename: string,
  caption?: string,
  signal?: AbortSignal,
  fetchImpl: FetchLike = fetch
): Promise<TelegramApiResponse<TelegramMessage>> {
  const cleanToken = token.trim()
  if (!cleanToken) {
    return { ok: false, description: 'Bot token is empty.' }
  }
  const form = new FormData()
  form.append('chat_id', String(chatId))
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  form.append('document', new Blob([copy.buffer]), filename || 'file')
  if (caption?.trim()) {
    form.append('caption', caption.trim().slice(0, 1000))
  }
  const res = await fetchImpl(buildUrl(cleanToken, 'sendDocument'), {
    method: 'POST',
    body: form,
    signal
  })
  return (await res.json()) as TelegramApiResponse<TelegramMessage>
}
