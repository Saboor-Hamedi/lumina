import type {
  TelegramApiResponse,
  TelegramFile,
  TelegramInlineKeyboardMarkup,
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

/**
 * Tracks whether a text chunk ends inside an open fenced code block (```lang)
 * and returns the opening fence tag so the next chunk can reopen it cleanly.
 */
function findUnclosedFence(text: string): string | null {
  let openLang: string | null = null
  for (const line of text.split('\n')) {
    const match = line.match(/^```([a-zA-Z0-9_+-]*)\s*$/)
    if (!match) continue
    if (openLang === null) {
      openLang = match[1] ?? ''
    } else {
      openLang = null
    }
  }
  return openLang
}

/** Splits long responses into Telegram-safe chunks (<= 4000 chars), respecting lines and code fences. */
export function splitMessageForTelegram(text: string, maxLen = TELEGRAM_MAX_MSG_LEN): string[] {
  const clean = text.trim()
  if (!clean) return []
  if (clean.length <= maxLen) return [clean]

  const chunks: string[] = []
  let remaining = clean
  let carryFenceLang: string | null = null

  while (remaining.length > maxLen) {
    const prefix = carryFenceLang !== null ? `\`\`\`${carryFenceLang}\n` : ''
    const budget = Math.max(20, maxLen - prefix.length - 4)
    let splitIdx = remaining.lastIndexOf('\n', budget)
    if (splitIdx < budget * 0.4) {
      splitIdx = remaining.lastIndexOf(' ', budget)
    }
    if (splitIdx < budget * 0.4) {
      splitIdx = budget
    }

    const body = remaining.slice(0, splitIdx).trimEnd()
    let chunk = `${prefix}${body}`
    const unclosed = findUnclosedFence(chunk)
    if (unclosed !== null) {
      chunk = `${chunk}\n\`\`\``
      carryFenceLang = unclosed
    } else {
      carryFenceLang = null
    }

    chunks.push(chunk.trim())
    remaining = remaining.slice(splitIdx).trimStart()
  }

  if (remaining) {
    const prefix = carryFenceLang !== null ? `\`\`\`${carryFenceLang}\n` : ''
    let lastChunk = `${prefix}${remaining}`.trim()
    if (findUnclosedFence(lastChunk) !== null) {
      lastChunk = `${lastChunk}\n\`\`\``
    }
    chunks.push(lastChunk)
  }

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
    { offset, timeout: timeoutSec, allowed_updates: ['message', 'callback_query'] },
    signal,
    fetchImpl
  )
}

/** Escapes HTML special characters for Telegram `parse_mode: 'HTML'`. */
function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** Formats a Markdown table block into a clean aligned monospace string. */
function formatMarkdownTable(lines: string[]): string {
  const isSeparator = (line: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(line)
  const parseCells = (line: string) =>
    line
      .trim()
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((cell) => cell.trim().replace(/\*\*|__/g, ''))

  const rows = lines.filter((l) => !isSeparator(l)).map(parseCells)
  if (rows.length === 0) return lines.join('\n')

  const colCount = Math.max(...rows.map((r) => r.length))
  const widths = Array.from({ length: colCount }, (_, idx) =>
    Math.min(28, Math.max(3, ...rows.map((r) => (r[idx] ?? '').length)))
  )

  return rows
    .map((row, rowIdx) => {
      const rendered = widths
        .map((w, idx) => {
          const val = (row[idx] ?? '').slice(0, w)
          return val.padEnd(w, ' ')
        })
        .join(' | ')
      if (rowIdx === 0 && rows.length > 1) {
        const divider = widths.map((w) => '-'.repeat(w)).join('-+-')
        return `${rendered}\n${divider}`
      }
      return rendered
    })
    .join('\n')
}

/**
 * Converts Markdown into clean Telegram-safe HTML so Telegram renders
 * bold, italic, strikethrough, inline code, code blocks, links, blockquotes,
 * headings, bullets, and aligned tables instead of raw symbols.
 */
export function markdownToTelegramHtml(md: string): string {
  const codeBlocks: string[] = []
  // Stash fenced code blocks first
  let out = md.replace(/```(?:\w+)?\n?([\s\S]*?)```/g, (_m, code: string) => {
    const idx = codeBlocks.length
    codeBlocks.push(`<pre>${escapeHtml(code.replace(/\n$/, ''))}</pre>`)
    return `\u0000CODEBLOCK${idx}\u0000`
  })

  // Stash Markdown tables as aligned <pre> blocks before escaping
  out = out.replace(
    /(?:^|\n)((?:\s*\|?.+\|.+\n)+\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?\s*(?:\n\s*\|?.+\|.*)*)/g,
    (match, tableBlock: string) => {
      const lead = match.startsWith('\n') ? '\n' : ''
      const tableLines = tableBlock.trim().split('\n').filter((l) => l.includes('|'))
      if (tableLines.length < 2) return match
      const idx = codeBlocks.length
      codeBlocks.push(`<pre>${escapeHtml(formatMarkdownTable(tableLines))}</pre>`)
      return `${lead}\u0000CODEBLOCK${idx}\u0000`
    }
  )

  // Escape HTML in remaining prose
  out = escapeHtml(out)

  // Stash inline code
  const inlineCodes: string[] = []
  out = out.replace(/`([^`\n]+)`/g, (_m, code: string) => {
    const idx = inlineCodes.length
    inlineCodes.push(`<code>${code}</code>`)
    return `\u0000INLINE${idx}\u0000`
  })

  // Group consecutive blockquote lines (already HTML-escaped as `&gt;`)
  out = out.replace(/(?:^&gt;\s?.*(?:\n|$))+/gm, (block) => {
    const stripped = block
      .replace(/\n$/, '')
      .split('\n')
      .map((line) => line.replace(/^&gt;\s?/, ''))
      .join('\n')
    const trailing = block.endsWith('\n') ? '\n' : ''
    return `<blockquote>${stripped}</blockquote>${trailing}`
  })

  // Safe links [label](url) — allow only http/https/mailto
  out = out.replace(/\[([^\]]+)\]\(((?:https?:\/\/|mailto:)[^)\s]+)\)/g, (_m, label: string, url: string) => {
    const safeUrl = url.replace(/"/g, '&quot;')
    return `<a href="${safeUrl}">${label}</a>`
  })

  // Headings -> bold line
  out = out.replace(/^#{1,6}\s+(.+)$/gm, '<b>$1</b>')
  // Bullet list markers -> clean bullet
  out = out.replace(/^\s*[-*]\s+/gm, '• ')
  // Strikethrough ~~text~~
  out = out.replace(/~~([^~\n]+)~~/g, '<s>$1</s>')
  // Bold **text** or __text__
  out = out.replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
  out = out.replace(/__([^_\n]+)__/g, '<b>$1</b>')
  // Italic *text* or _text_
  out = out.replace(/(?<!\w)\*([^*\n]+)\*(?!\w)/g, '<i>$1</i>')
  out = out.replace(/(?<!\w)_([^_\n]+)_(?!\w)/g, '<i>$1</i>')

  // Restore inline code & fenced/table blocks
  out = out.replace(/\u0000INLINE(\d+)\u0000/g, (_m, idx) => inlineCodes[Number(idx)] ?? '')
  out = out.replace(/\u0000CODEBLOCK(\d+)\u0000/g, (_m, idx) => codeBlocks[Number(idx)] ?? '')
  return out
}

export async function telegramSendMessage(
  token: string,
  chatId: number,
  text: string,
  signal?: AbortSignal,
  fetchImpl?: FetchLike,
  replyMarkup?: TelegramInlineKeyboardMarkup
): Promise<TelegramApiResponse<TelegramMessage>> {
  const parts = splitMessageForTelegram(text)
  if (parts.length === 0) {
    return { ok: false, description: 'Message text is empty.' }
  }
  let last: TelegramApiResponse<TelegramMessage> = { ok: false, description: 'Not sent.' }
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]
    const isLast = i === parts.length - 1
    const html = markdownToTelegramHtml(part)
    const payload: Record<string, unknown> = {
      chat_id: chatId,
      text: html,
      parse_mode: 'HTML'
    }
    if (isLast && replyMarkup) {
      payload.reply_markup = replyMarkup
    }
    last = await callTelegram<TelegramMessage>(token, 'sendMessage', payload, signal, fetchImpl)
    // Fallback to plain text if Telegram ever rejects malformed HTML
    if (!last.ok && last.description?.toLowerCase().includes('parse')) {
      const fallback: Record<string, unknown> = { chat_id: chatId, text: part }
      if (isLast && replyMarkup) fallback.reply_markup = replyMarkup
      last = await callTelegram<TelegramMessage>(token, 'sendMessage', fallback, signal, fetchImpl)
    }
    if (!last.ok) return last
  }
  return last
}

export function telegramEditMessageText(
  token: string,
  chatId: number,
  messageId: number,
  text: string,
  replyMarkup?: TelegramInlineKeyboardMarkup,
  signal?: AbortSignal,
  fetchImpl?: FetchLike
): Promise<TelegramApiResponse<TelegramMessage | boolean>> {
  const payload: Record<string, unknown> = {
    chat_id: chatId,
    message_id: messageId,
    text: markdownToTelegramHtml(text),
    parse_mode: 'HTML'
  }
  if (replyMarkup) payload.reply_markup = replyMarkup
  return callTelegram<TelegramMessage | boolean>(token, 'editMessageText', payload, signal, fetchImpl)
}

export function telegramAnswerCallbackQuery(
  token: string,
  callbackQueryId: string,
  text?: string,
  signal?: AbortSignal,
  fetchImpl?: FetchLike
): Promise<TelegramApiResponse<boolean>> {
  const payload: Record<string, unknown> = { callback_query_id: callbackQueryId }
  if (text) payload.text = text.slice(0, 200)
  return callTelegram<boolean>(token, 'answerCallbackQuery', payload, signal, fetchImpl)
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

/** Uploads an image (PNG, JPG, WebP) so Telegram displays it as an inline photo preview. */
export async function telegramSendPhoto(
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
  const ext = filename.toLowerCase().split('.').pop() || 'png'
  const mime =
    ext === 'jpg' || ext === 'jpeg'
      ? 'image/jpeg'
      : ext === 'webp'
        ? 'image/webp'
        : ext === 'gif'
          ? 'image/gif'
          : 'image/png'
  const form = new FormData()
  form.append('chat_id', String(chatId))
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  form.append('photo', new Blob([copy.buffer], { type: mime }), filename || 'preview.png')
  if (caption?.trim()) {
    form.append('caption', caption.trim().slice(0, 1000))
  }
  const res = await fetchImpl(buildUrl(cleanToken, 'sendPhoto'), {
    method: 'POST',
    body: form,
    signal
  })
  return (await res.json()) as TelegramApiResponse<TelegramMessage>
}

/** Resolves a Telegram `file_id` into a downloadable `file_path`. */
export function telegramGetFile(
  token: string,
  fileId: string,
  signal?: AbortSignal,
  fetchImpl?: FetchLike
): Promise<TelegramApiResponse<TelegramFile>> {
  return callTelegram<TelegramFile>(token, 'getFile', { file_id: fileId }, signal, fetchImpl)
}

/** Downloads binary bytes from Telegram's file CDN for a `file_path` returned by `getFile`. */
export async function telegramDownloadFile(
  token: string,
  filePath: string,
  signal?: AbortSignal,
  fetchImpl: FetchLike = fetch
): Promise<Uint8Array> {
  const cleanToken = token.trim()
  if (!cleanToken) throw new Error('Bot token is empty.')
  const url = `${TELEGRAM_API_BASE}/file/bot${cleanToken}/${filePath.replace(/^\/+/, '')}`
  const res = await fetchImpl(url, { method: 'GET', signal })
  if (!res.ok) {
    throw new Error(`Telegram file download failed (${res.status}).`)
  }
  return new Uint8Array(await res.arrayBuffer())
}
