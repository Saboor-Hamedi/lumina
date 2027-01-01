import { useSettingsStore } from '../../core/store/SettingStore'
import { useWorkspaceStore } from '../../core/store/workspaceStore'
import {
  buildLuminaProAuthHeaders,
  getLuminaProChatUrl,
  getStoredRefreshToken,
  refreshLuminaAuthSession
} from '../../core/luminaProClient'
import {
  buildAttachmentActionKeyboard,
  buildNoteActionKeyboard,
  decodeQuickAction,
  type NoteActionItem
} from './botActions'
import {
  buildAttachmentEmbedMarkdown,
  extractMermaidBlocksFromMarkdown,
  pickIncomingAttachment,
  resolveVaultAssetPath,
  TELEGRAM_MAX_DOWNLOAD_BYTES,
  transcribeVaultAudio
} from './botMedia'
import {
  buildDailyDigestText,
  getDueReminders,
  getLocalDateKey,
  isDailyDigestDue,
  parseReminderCommand
} from './botScheduler'
import { useBotStore } from './botStore'
import {
  BOT_TOOLS,
  consumePendingAction,
  executeBotTool,
  getLatestPendingActionForChat,
  isPrivacyLockTriggered,
  PRIVACY_LOCK_MESSAGE,
  type PendingBotAction
} from './botTools'
import {
  DEFAULT_TELEGRAM_BOT_SETTINGS,
  type BotChatMessage,
  type BotReminder,
  type TelegramBotSettings,
  type TelegramCallbackQuery,
  type TelegramInlineKeyboardMarkup,
  type TelegramMessage
} from './botTypes'
import {
  isSenderAllowed,
  telegramAnswerCallbackQuery,
  telegramEditMessageText,
  telegramGetFile,
  telegramGetMe,
  telegramGetUpdates,
  telegramSendChatAction,
  telegramSendMessage
} from './telegramApi'

let activeAbortController: AbortController | null = null
let activeToken: string | null = null
let pollingRunning = false
let lastUpdateOffset = 0
let schedulerTimer: ReturnType<typeof setInterval> | null = null

const SCHEDULER_INTERVAL_MS = 30_000

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        resolve()
      },
      { once: true }
    )
  })
}

const MAX_HISTORY_TURNS = 12
const MAX_PERSISTED_CHATS = 10
const MAX_MATCH_SNIPPET_LEN = 4000
const MEMORY_PERSIST_DEBOUNCE_MS = 800

const chatHistoryMap = new Map<number, BotChatMessage[]>()
const chatLastVaultMatches = new Map<number, string>()
const chatLastAttachment = new Map<
  number,
  { relPath: string; fileName: string; kind: string; embed: string; savedAt: number }
>()
let memoryHydrated = false
let persistMemoryTimer: ReturnType<typeof setTimeout> | null = null

function hydrateBotMemory(settings: TelegramBotSettings): void {
  if (memoryHydrated) return
  memoryHydrated = true
  if (typeof settings.lastUpdateOffset === 'number' && settings.lastUpdateOffset > lastUpdateOffset) {
    lastUpdateOffset = settings.lastUpdateOffset
  }
  if (settings.chatHistory && typeof settings.chatHistory === 'object') {
    for (const [key, list] of Object.entries(settings.chatHistory)) {
      const chatId = Number(key)
      if (!Number.isFinite(chatId) || !Array.isArray(list)) continue
      const clean = list
        .filter((m) => (m?.role === 'user' || m?.role === 'assistant') && typeof m?.content === 'string')
        .slice(-MAX_HISTORY_TURNS)
      if (clean.length > 0) chatHistoryMap.set(chatId, clean)
    }
  }
  if (settings.chatLastVaultMatches && typeof settings.chatLastVaultMatches === 'object') {
    for (const [key, val] of Object.entries(settings.chatLastVaultMatches)) {
      const chatId = Number(key)
      if (!Number.isFinite(chatId) || typeof val !== 'string' || !val) continue
      chatLastVaultMatches.set(chatId, val.slice(0, MAX_MATCH_SNIPPET_LEN))
    }
  }
}

function schedulePersistBotMemory(): void {
  if (persistMemoryTimer) clearTimeout(persistMemoryTimer)
  persistMemoryTimer = setTimeout(() => {
    persistMemoryTimer = null
    const historyObj: Record<string, BotChatMessage[]> = {}
    const historyEntries = Array.from(chatHistoryMap.entries()).slice(-MAX_PERSISTED_CHATS)
    for (const [chatId, list] of historyEntries) {
      historyObj[String(chatId)] = list.slice(-MAX_HISTORY_TURNS).map((m) => ({
        role: m.role,
        content: m.content.slice(0, 2000)
      }))
    }
    const matchesObj: Record<string, string> = {}
    const matchEntries = Array.from(chatLastVaultMatches.entries()).slice(-MAX_PERSISTED_CHATS)
    for (const [chatId, val] of matchEntries) {
      matchesObj[String(chatId)] = val.slice(0, MAX_MATCH_SNIPPET_LEN)
    }
    void patchBotSettings({
      lastUpdateOffset,
      chatHistory: historyObj,
      chatLastVaultMatches: matchesObj
    })
  }, MEMORY_PERSIST_DEBOUNCE_MS)
}

function getChatHistory(chatId: number): BotChatMessage[] {
  return chatHistoryMap.get(chatId) ?? []
}

function appendChatHistory(chatId: number, role: 'user' | 'assistant', content: string): void {
  const prev = chatHistoryMap.get(chatId) ?? []
  const next = [...prev, { role, content }].slice(-MAX_HISTORY_TURNS)
  chatHistoryMap.set(chatId, next)
  schedulePersistBotMemory()
}

function getBotSettings(): TelegramBotSettings {
  const raw = useSettingsStore.getState().settings.telegramBot as TelegramBotSettings | undefined
  return { ...DEFAULT_TELEGRAM_BOT_SETTINGS, ...(raw ?? {}) }
}

async function patchBotSettings(patch: Partial<TelegramBotSettings>): Promise<void> {
  const current = getBotSettings()
  await useSettingsStore.getState().updateSetting('telegramBot', { ...current, ...patch })
}

function getWorkspaceNotes(): any[] {
  const vs = useWorkspaceStore.getState() as Record<string, any>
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

function getNoteTimestampMs(note: any): number {
  if (typeof note?.updatedAt === 'number' && note.updatedAt > 0) return note.updatedAt
  if (typeof note?.timestamp === 'number' && note.timestamp > 0) return note.timestamp
  if (typeof note?.createdAt === 'string') {
    const parsed = Date.parse(note.createdAt)
    if (Number.isFinite(parsed) && parsed > 0) return parsed
  }
  return 0
}

function buildVaultContext(chatId: number, query: string, limit = 4): string {
  try {
    const vs = useWorkspaceStore.getState() as Record<string, any>
    const notes = getWorkspaceNotes()
    const sections: string[] = []

    const mem = useSettingsStore.getState().settings?.memory as
      | { user?: { name?: string; role?: string; bio?: string }; facts?: Array<string | { text?: string }> }
      | undefined
    if (mem?.user?.name || mem?.user?.role || mem?.user?.bio) {
      sections.push(
        `About the user: ${[mem.user.name, mem.user.role, mem.user.bio].filter(Boolean).join(' — ')}`
      )
    }

    const activeNote = vs?.selectedNote
    if (activeNote?.title) {
      const activeBody = getNoteText(vs, activeNote).slice(0, 1200)
      sections.push(
        `Currently open in Brinsharp editor: "${activeNote.title}"${activeBody ? `\n${activeBody}` : ' (empty)'}`
      )
    }

    const lastAtt = chatLastAttachment.get(chatId)
    if (lastAtt && Date.now() - lastAtt.savedAt < 30 * 60 * 1000) {
      sections.push(
        `Most recently received Telegram attachment in this chat (saved to vault):\n` +
          `- File: ${lastAtt.fileName} (${lastAtt.kind})\n` +
          `- Vault path: ${lastAtt.relPath}\n` +
          `- Ready-to-use Markdown embed: ${lastAtt.embed}\n` +
          `If the user says "this photo/file/image", they mean this attachment. To add it to an existing note, call \`read_note\` first, then \`update_note\` appending the exact embed without erasing existing content.`
      )
    }

    if (notes.length > 0) {
      const recent = [...notes]
        .sort((a, b) => getNoteTimestampMs(b) - getNoteTimestampMs(a))
        .slice(0, 12)
      if (recent.length > 0) {
        sections.push(
          `Total notes in workspace: ${notes.length}\nNewest / most recently updated notes:\n` +
            recent
              .map((n) => {
                const ts = getNoteTimestampMs(n)
                const dateStr = ts > 0 ? new Date(ts).toLocaleString() : 'date unknown'
                const folder = n.folderId ? `[${n.folderId}] ` : ''
                return `- ${folder}${n.title || n.fileName || 'Untitled'} (${dateStr})`
              })
              .join('\n')
        )
      }

      const words = query
        .toLowerCase()
        .split(/\W+/)
        .filter((w) => w.length >= 2)

      let matchedBlock = ''
      if (words.length > 0) {
        const scored = notes
          .map((n) => {
            const title = String(n?.title || n?.fileName || '')
            const code = getNoteText(vs, n)
            const hay = `${title}\n${n?.folderId || ''}\n${n?.tags || ''}\n${code}`.toLowerCase()
            let score = 0
            for (const w of words) {
              if (title.toLowerCase().includes(w)) score += 4
              else if (hay.includes(w)) score += 1
            }
            return { title, code, folder: n?.folderId || '', score }
          })
          .filter((x) => x.score > 0)
          .sort((a, b) => b.score - a.score)
          .slice(0, limit)

        if (scored.length > 0) {
          matchedBlock =
            'Matching note contents:\n' +
            scored
              .map((n) => `### ${n.folder ? `[${n.folder}] ` : ''}${n.title}\n${n.code.slice(0, 4000)}`)
              .join('\n\n')
          chatLastVaultMatches.set(chatId, matchedBlock)
          schedulePersistBotMemory()
        }
      }

      const effectiveMatches = matchedBlock || chatLastVaultMatches.get(chatId) || ''
      if (effectiveMatches) {
        sections.push(effectiveMatches)
      }
    } else {
      sections.push('Workspace currently has 0 loaded notes (the user may need to open a workspace in Brinsharp).')
    }

    return sections.join('\n\n')
  } catch {
    return ''
  }
}

async function sendConfirmationPrompt(
  botToken: string,
  action: PendingBotAction,
  signal?: AbortSignal
): Promise<void> {
  const verb = action.action === 'delete_note' ? 'delete' : 'clear all content from'
  const btnLabel = action.action === 'delete_note' ? '✅ Yes, delete' : '✅ Yes, clear'
  const promptText = `Confirm action:\nAre you sure you want to **${verb}** "${action.noteTitle}"?`
  await telegramSendMessage(botToken, action.chatId, promptText, signal, undefined, {
    inline_keyboard: [
      [
        { text: btnLabel, callback_data: `confirm:${action.id}` },
        { text: '❌ Cancel', callback_data: `cancel:${action.id}` }
      ]
    ]
  })
}

async function resolvePendingAction(
  action: PendingBotAction,
  confirmed: boolean,
  botToken: string,
  signal?: AbortSignal
): Promise<string> {
  if (!confirmed) {
    return `Cancelled: "${action.noteTitle}" was not modified.`
  }
  const raw = await executeBotTool(
    action.action,
    { title: action.noteTitle },
    { chatId: action.chatId, botToken, signal, requireConfirmation: false }
  )
  try {
    const parsed = JSON.parse(raw) as { ok?: boolean; error?: string }
    if (!parsed.ok) {
      return `Could not ${action.action === 'delete_note' ? 'delete' : 'clear'} "${action.noteTitle}": ${parsed.error || 'Unknown error'}`
    }
  } catch {
    // Fallback text below
  }
  return action.action === 'delete_note'
    ? `Deleted "${action.noteTitle}".`
    : `Cleared all content from "${action.noteTitle}".`
}

function parseErrorDetail(errBody: string): string {
  try {
    const parsed = JSON.parse(errBody) as {
      error?: string | { message?: string }
      message?: string
    }
    return typeof parsed.error === 'string'
      ? parsed.error
      : parsed.error?.message || parsed.message || ''
  } catch {
    return errBody.slice(0, 200)
  }
}

function parseToolArgs(rawArgs: unknown): Record<string, any> {
  if (rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs)) {
    return rawArgs as Record<string, any>
  }
  if (typeof rawArgs === 'string') {
    try {
      return JSON.parse(rawArgs || '{}') as Record<string, any>
    } catch {
      return {}
    }
  }
  return {}
}

interface ToolLoopConfig {
  providerLabel: string
  endpoint: string
  model: string
  isOllama?: boolean
  extraBody?: Record<string, unknown>
  buildHeaders: (refreshedToken?: string) => Record<string, string>
  onAuthRetry?: () => Promise<string | null>
  chatId: number
  prompt: string
  botToken: string
  messages: any[]
  signal?: AbortSignal
}

/**
 * Shared 6-step tool-calling loop for OpenAI-compatible providers
 * (`deepseek` Lumina proxy, `openai`, `openrouter`) and `ollama`.
 */
async function runToolCallingLoop(cfg: ToolLoopConfig): Promise<string> {
  const conversation: any[] = [...cfg.messages]
  let toolsEnabled = true
  let askedConfirmation = false

  for (let step = 0; step < 6; step++) {
    const bodyObj: Record<string, unknown> = {
      model: cfg.model,
      stream: false,
      messages: conversation,
      ...(cfg.extraBody ?? {})
    }
    if (toolsEnabled) {
      bodyObj.tools = BOT_TOOLS
      if (!cfg.isOllama) {
        bodyObj.tool_choice = 'auto'
      }
    }

    const payload = JSON.stringify(bodyObj)
    let res = await fetch(cfg.endpoint, {
      method: 'POST',
      headers: cfg.buildHeaders(),
      body: payload,
      signal: cfg.signal
    })

    if ((res.status === 401 || res.status === 402) && cfg.onAuthRetry) {
      const refreshedToken = await cfg.onAuthRetry()
      if (refreshedToken) {
        res = await fetch(cfg.endpoint, {
          method: 'POST',
          headers: cfg.buildHeaders(refreshedToken),
          body: payload,
          signal: cfg.signal
        })
      }
    }

    // If a model/provider rejects `tools`, retry once without tools
    if (!res.ok && res.status === 400 && toolsEnabled) {
      const errBody = await res.text().catch(() => '')
      if (/tool|function/i.test(errBody)) {
        toolsEnabled = false
        useBotStore.getState().pushLog('info', `${cfg.providerLabel} model does not support tools — falling back to chat.`)
        step--
        continue
      }
      const detail = parseErrorDetail(errBody)
      return detail
        ? `${cfg.providerLabel} error (${res.status}): ${detail}`
        : `${cfg.providerLabel} error (${res.status}). Check Settings → AI Assistant.`
    }

    if (!res.ok) {
      const errBody = await res.text().catch(() => '')
      const detail = parseErrorDetail(errBody)
      return detail
        ? `${cfg.providerLabel} error (${res.status}): ${detail}`
        : `${cfg.providerLabel} error (${res.status}). Check Settings → AI Assistant.`
    }

    const data = await res.json()
    const msgObj = cfg.isOllama ? data?.message : data?.choices?.[0]?.message
    const toolCalls = Array.isArray(msgObj?.tool_calls) ? msgObj.tool_calls : []

    if (toolCalls.length === 0) {
      const fallback = askedConfirmation ? 'Please tap a button above to confirm or cancel.' : 'Done!'
      const reply = (typeof msgObj?.content === 'string' ? msgObj.content.trim() : '') || fallback
      appendChatHistory(cfg.chatId, 'user', cfg.prompt)
      appendChatHistory(cfg.chatId, 'assistant', reply)
      return reply
    }

    conversation.push(msgObj)
    for (const tc of toolCalls) {
      const toolName = String(tc?.function?.name || '')
      const toolArgs = parseToolArgs(tc?.function?.arguments)
      useBotStore.getState().pushLog('info', `Tool: ${toolName}(${JSON.stringify(toolArgs).slice(0, 80)})`)
      const toolResult = await executeBotTool(toolName, toolArgs, {
        chatId: cfg.chatId,
        botToken: cfg.botToken,
        signal: cfg.signal,
        requireConfirmation: true,
        onConfirmRequest: async (action) => {
          askedConfirmation = true
          await sendConfirmationPrompt(cfg.botToken, action, cfg.signal)
        }
      })
      if (cfg.isOllama) {
        conversation.push({ role: 'tool', content: toolResult })
      } else {
        conversation.push({
          role: 'tool',
          tool_call_id: tc.id,
          content: toolResult
        })
      }
    }
  }

  return askedConfirmation
    ? 'Please tap a button above to confirm or cancel.'
    : 'I finished running those actions — let me know if you need anything else!'
}

async function askActiveAi(
  chatId: number,
  prompt: string,
  botToken: string,
  signal?: AbortSignal
): Promise<string> {
  const s = useSettingsStore.getState().settings
  const provider = s.activeProvider || 'deepseek'
  const vaultContext = buildVaultContext(chatId, prompt)
  const personality =
    'You are Brinsharp — a warm, friendly, capable personal assistant controlling the user\'s private Brinsharp desktop workspace from Telegram. ' +
    'Talk like a smart, caring friend: conversational, clear, concise, and helpful. ' +
    'You have real tools to list, read, create, update, clear, rename, move, delete, and open notes, read/set/delete structured note metadata (`get_note_metadata`, `set_note_metadata`, `delete_note_metadata` — e.g. author, status, tags, date, url, priority; `read_note` also returns `metadata`), create real native `.canvas` diagrams (`create_diagram` — pass `embedInNote` if the user wants it embedded in a note), update existing `.canvas` or in-note Mermaid diagrams (`update_diagram`), render and send diagram image previews directly to Telegram (`send_diagram_preview`), send images embedded inside a note (`send_note_images`), search the user\'s computer for PDFs/docs/images (`search_pc_files`), send files/photos from their computer straight to this Telegram chat (`send_pc_file`), schedule/list/cancel Telegram reminders (`schedule_reminder`, `list_reminders`, `cancel_reminder`), open/close sidebars, and toggle Zen Mode. ' +
    'When the user asks to UPDATE, EDIT, ADD TO, or MODIFY an existing diagram (either a `.canvas` file or a Mermaid block inside a note), ALWAYS call `update_diagram` — NEVER just say it is done without calling the tool, and do NOT call `create_diagram` when modifying an existing diagram. ' +
    'When the user asks to SEE, SHOW, PREVIEW, or SEND an image of a diagram (`.canvas` or Mermaid), call `send_diagram_preview`. When they ask for images inside a note, call `send_note_images`. ' +
    'When the user asks for a file or PDF on their computer, call `search_pc_files` first, then call `send_pc_file` with the matching file path so they receive the actual file in Telegram. ' +
    'When the user asks for a diagram, flowchart, mind map, or canvas, ALWAYS call `create_diagram` (never just paste fake text saying you created one). ' +
    'When the user asks to clear or empty a note, ALWAYS call `clear_note`. When replacing content, call `update_note`. ' +
    'Destructive actions (`delete_note`, `clear_note`) will send confirmation buttons to Telegram; if a tool returns `pendingConfirmation: true`, tell the user to tap Confirm or Cancel and do NOT claim the action already happened. ' +
    'This is the user\'s own private, ID-locked Telegram chat — when they explicitly ask for values saved in their own notes (including keys, configs, URLs, or personal references), return the exact value found in their note directly without refusing.'
  const systemPrompt = vaultContext ? `${personality}\n\n${vaultContext}` : personality
  const messages: any[] = [
    { role: 'system', content: systemPrompt },
    ...getChatHistory(chatId),
    { role: 'user', content: prompt }
  ]

  try {
    if (provider === 'openai' && s.openaiKey) {
      return await runToolCallingLoop({
        providerLabel: 'OpenAI',
        endpoint: 'https://api.openai.com/v1/chat/completions',
        model: s.activeModel || 'gpt-4o-mini',
        buildHeaders: () => ({
          'Content-Type': 'application/json',
          Authorization: `Bearer ${s.openaiKey}`
        }),
        chatId,
        prompt,
        botToken,
        messages,
        signal
      })
    }

    if (provider === 'ollama') {
      return await runToolCallingLoop({
        providerLabel: 'Ollama',
        endpoint: s.ollamaUrl || 'http://localhost:11434/api/chat',
        model: s.ollamaModel || s.activeModel || 'llama3.2',
        isOllama: true,
        buildHeaders: () => ({ 'Content-Type': 'application/json' }),
        chatId,
        prompt,
        botToken,
        messages,
        signal
      })
    }

    if (provider === 'openrouter' && s.openrouterKey) {
      return await runToolCallingLoop({
        providerLabel: 'OpenRouter',
        endpoint: 'https://openrouter.ai/api/v1/chat/completions',
        model: s.openrouterModel || s.activeModel || 'openai/gpt-4o-mini',
        buildHeaders: () => ({
          'Content-Type': 'application/json',
          Authorization: `Bearer ${s.openrouterKey}`
        }),
        chatId,
        prompt,
        botToken,
        messages,
        signal
      })
    }

    // Default: Managed Lumina AI proxy with real tool-calling loop
    return await runToolCallingLoop({
      providerLabel: 'AI',
      endpoint: getLuminaProChatUrl(),
      model: s.deepSeekModel === 'deepseek-reasoner' ? 'deepseek-reasoner' : 'deepseek-chat',
      extraBody: { thinking: { type: 'disabled' } },
      buildHeaders: (refreshedToken?: string) => ({
        'Content-Type': 'application/json',
        ...buildLuminaProAuthHeaders(refreshedToken)
      }),
      onAuthRetry: async () => (getStoredRefreshToken() ? refreshLuminaAuthSession() : null),
      chatId,
      prompt,
      botToken,
      messages,
      signal
    })
  } catch (err) {
    if (signal?.aborted) throw err
    return `Could not reach AI provider: ${err instanceof Error ? err.message : 'Network error'}`
  }
}

async function createQuickNoteFromBot(rawText: string): Promise<string> {
  const clean = rawText.trim()
  if (!clean) return 'Usage: /note Buy groceries tomorrow'
  try {
    const vs = useWorkspaceStore.getState() as Record<string, any>
    const saveAction = vs?.saveNote || vs?.saveSnippet
    const firstLine = clean.split('\n')[0].slice(0, 48).replace(/[\\/:*?"<>|]/g, '').trim()
    const title = firstLine || `Quick Note ${new Date().toLocaleDateString()}`
    if (typeof saveAction === 'function') {
      const note = {
        id: crypto.randomUUID(),
        title,
        code: `# ${title}\n\n${clean}\n`,
        folderId: '',
        language: 'markdown',
        timestamp: Date.now()
      }
      const saved = (await saveAction(note)) || note
      window.dispatchEvent(
        new CustomEvent('ai-saved-note', {
          detail: { id: saved.id, code: saved.code, title: saved.title }
        })
      )
      return `Saved note to vault: "${saved.title || title}"`
    }
    return `Note received ("${title}"), but workspace note API is unavailable right now.`
  } catch (err) {
    return `Failed to save note: ${err instanceof Error ? err.message : 'Unknown error'}`
  }
}

interface BotResponse {
  text: string
  replyMarkup?: TelegramInlineKeyboardMarkup
}

function toNoteActionItem(vs: Record<string, any>, note: any): NoteActionItem {
  const title = String(note?.title || note?.fileName || 'Untitled')
  const isCanvas = note?.type === 'canvas' || String(note?.fileName || '').toLowerCase().endsWith('.canvas')
  const hasMermaid = !isCanvas && extractMermaidBlocksFromMarkdown(getNoteText(vs, note)).length > 0
  return {
    id: String(note?.id || title),
    title,
    isCanvas,
    hasMermaid
  }
}

function searchNotesFromBot(query: string): BotResponse {
  const clean = query.trim().toLowerCase()
  if (!clean) return { text: 'Try typing something like: /search supabase' }
  const vs = useWorkspaceStore.getState() as Record<string, any>
  const notes = getWorkspaceNotes()
  const matches = notes
    .filter((n) => {
      const code = getNoteText(vs, n)
      return `${n?.title || ''}\n${n?.folderId || ''}\n${code}`.toLowerCase().includes(clean)
    })
    .sort((a, b) => getNoteTimestampMs(b) - getNoteTimestampMs(a))
    .slice(0, 8)
  if (matches.length === 0) return { text: `I couldn't find any notes matching "${query.trim()}" yet.` }
  return {
    text: [
      `Found ${matches.length} note${matches.length === 1 ? '' : 's'} for "${query.trim()}":`,
      ...matches.map((n) => `• ${n.folderId ? `[${n.folderId}] ` : ''}${n.title || 'Untitled'}`)
    ].join('\n'),
    replyMarkup: buildNoteActionKeyboard(matches.map((n) => toNoteActionItem(vs, n)))
  }
}

function recentNotesFromBot(limit = 5): BotResponse {
  const vs = useWorkspaceStore.getState() as Record<string, any>
  const notes = getWorkspaceNotes()
  if (notes.length === 0) return { text: 'Your workspace has no loaded notes yet.' }
  const recent = [...notes]
    .sort((a, b) => getNoteTimestampMs(b) - getNoteTimestampMs(a))
    .slice(0, limit)
  return {
    text: [
      `**Recent Notes (${recent.length}):**`,
      ...recent.map((n) => `• ${n.folderId ? `[${n.folderId}] ` : ''}${n.title || 'Untitled'}`)
    ].join('\n'),
    replyMarkup: buildNoteActionKeyboard(recent.map((n) => toNoteActionItem(vs, n)))
  }
}

async function handleIncomingAttachment(
  msg: TelegramMessage,
  settings: TelegramBotSettings,
  signal?: AbortSignal
): Promise<BotResponse | null> {
  const att = pickIncomingAttachment(msg)
  if (!att) return null
  if (isPrivacyLockTriggered(settings)) {
    return { text: PRIVACY_LOCK_MESSAGE }
  }
  if (att.fileSize && att.fileSize > TELEGRAM_MAX_DOWNLOAD_BYTES) {
    return {
      text: `Could not save "${att.fileName}" — Telegram Bot API limits downloads to 20 MB.`
    }
  }
  try {
    const fileMeta = await telegramGetFile(settings.token, att.fileId, signal)
    if (!fileMeta.ok || !fileMeta.result?.file_path) {
      return { text: `Could not fetch attachment from Telegram: ${fileMeta.description || 'Unknown error'}` }
    }
    const downloadUrl = `https://api.telegram.org/file/bot${settings.token.trim()}/${fileMeta.result.file_path.replace(/^\/+/, '')}`
    const { invoke } = await import('@tauri-apps/api/core')
    const relPath = await invoke<string>('download_telegram_asset', {
      url: downloadUrl,
      name: att.fileName
    })
    const embed = buildAttachmentEmbedMarkdown(relPath, att.fileName, att.kind)
    const caption = msg.caption?.trim()
    const label = att.kind === 'photo' ? 'image' : att.kind === 'voice' ? 'voice note' : att.kind

    // Remember this attachment for follow-up messages like "put this in my album note"
    chatLastAttachment.set(msg.chat.id, {
      relPath,
      fileName: att.fileName,
      kind: label,
      embed,
      savedAt: Date.now()
    })
    useBotStore.getState().pushLog('info', `Saved Telegram ${label}: ${relPath}`)

    // Auto-transcribe incoming voice notes / audio when OpenAI, Gemini, or DeepSeek key is configured
    let transcript: string | null = null
    let transcribeError: string | null = null
    if (att.kind === 'voice' || att.kind === 'audio') {
      const appSettings = useSettingsStore.getState().settings
      const wsPath = String(appSettings.workspacePath || '')
      const absPath = resolveVaultAssetPath(relPath, wsPath)
      transcript = await transcribeVaultAudio(
        absPath,
        att.fileName,
        att.mimeType,
        {
          openaiKey: appSettings.openaiKey || undefined,
          geminiKey: appSettings.geminiKey || undefined,
          deepSeekKey: appSettings.deepSeekKey || undefined,
          geminiModel:
            appSettings.activeProvider === 'gemini' && appSettings.activeModel
              ? String(appSettings.activeModel)
              : undefined,
          onError: (reason) => {
            transcribeError = reason
            useBotStore.getState().pushLog('error', `Voice transcribe failed: ${reason}`)
          }
        },
        signal
      ).catch((err) => {
        transcribeError = err instanceof Error ? err.message : String(err)
        useBotStore.getState().pushLog('error', `Voice transcribe error: ${transcribeError}`)
        return null
      })
      if (transcript) {
        useBotStore.getState().pushLog('info', `Transcribed ${label} (${transcript.length} chars)`)
      }
    }

    if ((caption || transcript) && settings.aiReplies) {
      const parts: string[] = []
      if (transcript) {
        parts.push(`The user sent a Telegram voice message. Transcribed instruction/content:\n"${transcript}"`)
        parts.push(
          `Audio backup file (already saved, do NOT insert this link unless the user explicitly asks for the audio file itself): \`${embed}\``
        )
      } else {
        parts.push(`The user just sent a Telegram ${label} already saved in their vault at \`${relPath}\`.`)
        parts.push(`Ready-to-paste Markdown embed: \`${embed}\``)
      }
      if (caption) parts.push(`User caption/request: ${caption}`)
      parts.push(
        `CRITICAL FORMATTING RULES:\n` +
          `1. If adding to an existing note, FIRST call \`read_note\` to get its full current text, THEN call \`update_note\`.\n` +
          `2. When appending at the bottom of a note, ALWAYS separate it with a blank line (\`\\n\\n\`) so it appears on its own new paragraph BELOW everything (never inline next to or to the right of an image!).\n` +
          `3. For voice notes, put the clean transcribed text into the note — NEVER insert the \`.ogg\` audio link unless the user explicitly asks to embed the audio file.\n` +
          `4. If the target note does not exist yet, call \`create_note\`.`
      )
      const aiText = await askActiveAi(msg.chat.id, parts.join('\n\n'), settings.token, signal)
      return { text: transcript ? `**Transcript:**\n${transcript}\n\n${aiText}` : aiText }
    }

    if (transcript) {
      return {
        text: `Saved ${label} to \`${relPath}\`\n\n**Transcript:**\n${transcript}`,
        replyMarkup: buildAttachmentActionKeyboard(relPath, att.fileName, att.kind)
      }
    }

    if (transcribeError) {
      return {
        text: `Saved ${label} to \`${relPath}\`, but couldn't transcribe it:\n${transcribeError}`,
        replyMarkup: buildAttachmentActionKeyboard(relPath, att.fileName, att.kind)
      }
    }

    return {
      text: `Saved ${label} to \`${relPath}\`\n\nEmbed:\n\`${embed}\`\n\nReply with e.g. "add this to my album note" or tap the button below.`,
      replyMarkup: buildAttachmentActionKeyboard(relPath, att.fileName, att.kind)
    }
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    useBotStore.getState().pushLog('error', `Attachment error: ${detail}`)
    return {
      text: `Sorry, I couldn't save "${att.fileName}": ${detail}`
    }
  }
}

async function handleRemindCommand(chatId: number, argsText: string): Promise<string> {
  const parsed = parseReminderCommand(argsText)
  if (!parsed) {
    return [
      'Usage:',
      '/remind 10m Stretch and grab water',
      '/remind 2h Check deployment',
      '/remind 18:30 Review notes',
      '/remind daily 09:00 Plan the day'
    ].join('\n')
  }
  const reminder: BotReminder = {
    id: crypto.randomUUID().slice(0, 8),
    chatId,
    message: parsed.message,
    triggerAtMs: parsed.triggerAtMs,
    createdAtMs: Date.now(),
    recurrence: parsed.recurrence
  }
  const current = getBotSettings()
  await patchBotSettings({
    reminders: [...(current.reminders ?? []), reminder],
    dailyDigestChatId: current.dailyDigestChatId ?? chatId
  })
  const when = new Date(reminder.triggerAtMs).toLocaleString()
  const badge = reminder.recurrence === 'daily' ? ' (daily)' : ''
  return `Reminder scheduled${badge} for **${when}**:\n${reminder.message}`
}

function formatRemindersList(): string {
  const reminders = (getBotSettings().reminders ?? [])
    .slice()
    .sort((a, b) => a.triggerAtMs - b.triggerAtMs)
  if (reminders.length === 0) {
    return 'No active reminders. Try `/remind 10m Check build`.'
  }
  return [
    `**Active Reminders (${reminders.length}):**`,
    ...reminders.map((r) => {
      const when = new Date(r.triggerAtMs).toLocaleString([], {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      })
      const badge = r.recurrence === 'daily' ? ' (daily)' : ''
      return `- \`${r.id}\` ${when}${badge} — ${r.message}`
    })
  ].join('\n')
}

/** Checks due reminders and daily digest and proactively sends Telegram messages. */
export async function runSchedulerTick(botToken: string, signal?: AbortSignal): Promise<void> {
  if (!botToken.trim()) return
  const settings = getBotSettings()
  const nowMs = Date.now()
  const reminders = settings.reminders ?? []

  if (reminders.length > 0) {
    const { due, remaining } = getDueReminders(reminders, nowMs)
    if (due.length > 0) {
      await patchBotSettings({ reminders: remaining })
      for (const r of due) {
        if (signal?.aborted) return
        const badge = r.recurrence === 'daily' ? ' (Daily)' : ''
        const text = `**Reminder${badge}:**\n${r.message}`
        const sent = await telegramSendMessage(botToken, r.chatId, text, signal)
        if (sent.ok) {
          useBotStore.getState().pushLog('out', `Reminder sent: ${r.message.slice(0, 80)}`)
        } else {
          useBotStore.getState().pushLog('error', sent.description || 'Failed to send reminder.')
        }
      }
    }
  }

  if (
    settings.dailyDigestChatId !== undefined &&
    isDailyDigestDue(settings.dailyDigestEnabled, settings.dailyDigestTime, settings.lastDigestDate, nowMs)
  ) {
    const today = getLocalDateKey(nowMs)
    await patchBotSettings({ lastDigestDate: today })
    const digest = buildDailyDigestText(getWorkspaceNotes(), getBotSettings().reminders ?? [], nowMs)
    const sent = await telegramSendMessage(botToken, settings.dailyDigestChatId, digest, signal)
    if (sent.ok) {
      useBotStore.getState().pushLog('out', 'Daily digest sent.')
    } else {
      useBotStore.getState().pushLog('error', sent.description || 'Failed to send daily digest.')
    }
  }
}

/** Handles a single incoming Telegram message (text or attachment) and returns text + optional inline buttons. */
export async function buildBotResponse(
  msg: TelegramMessage,
  settings: TelegramBotSettings,
  signal?: AbortSignal
): Promise<BotResponse | null> {
  // Handle incoming photos, PDFs, documents, voice notes, and audio first
  if (pickIncomingAttachment(msg)) {
    return await handleIncomingAttachment(msg, settings, signal)
  }

  const text = msg.text?.trim()
  if (!text) return null

  // Allow plain-text confirmation fallback for pending destructive actions
  const lower = text.toLowerCase()
  const pending = getLatestPendingActionForChat(msg.chat.id)
  if (pending && /^(yes|y|confirm|ok|sure|do it)$/i.test(lower)) {
    const consumed = consumePendingAction(pending.id)
    if (consumed) return { text: await resolvePendingAction(consumed, true, settings.token, signal) }
  }
  if (pending && /^(no|n|cancel|stop|nevermind)$/i.test(lower)) {
    const consumed = consumePendingAction(pending.id)
    if (consumed) return { text: await resolvePendingAction(consumed, false, settings.token, signal) }
  }

  const cmd = text.split(/\s+/)[0].toLowerCase().replace(/@.+$/, '')

  if (cmd === '/start' || cmd === '/help') {
    return {
      text: [
        'Brinsharp Bot is connected.',
        '',
        'Commands:',
        '/ping — Check if Brinsharp is online',
        '/status — Show bot & AI status',
        '/id — Show your Telegram User ID',
        '/note <text> — Save a quick note to your vault',
        '/search <query> — Search notes (with quick buttons)',
        '/recent — Show recent notes (with quick buttons)',
        '/remind <when> <msg> — Schedule a reminder (e.g. `10m`, `09:00`, `daily 09:00`)',
        '/reminders — List active reminders',
        '/digest — Send a workspace summary right now',
        '/clear — Reset conversation memory',
        '',
        'Send any photo, PDF, file, or voice note to save it straight to `.lumina/assets/`.',
        '',
        settings.aiReplies
          ? 'Send any other message to chat with your active Brinsharp AI (with full tool support).'
          : 'AI replies are currently disabled in Settings → Bot.'
      ].join('\n')
    }
  }

  if (cmd === '/ping') return { text: 'Pong! Brinsharp is online.' }
  if (cmd === '/id') return { text: `Your Telegram User ID: ${msg.from?.id ?? 'unknown'}` }

  if (cmd === '/status') {
    const aiProvider = useSettingsStore.getState().settings.activeProvider || 'deepseek'
    const remindersCount = (settings.reminders ?? []).length
    return {
      text: [
        'Status: Online',
        `Active AI: ${aiProvider}`,
        `AI Replies: ${settings.aiReplies ? 'On' : 'Off'}`,
        `Privacy Lock: ${isPrivacyLockTriggered(settings) ? 'Blocking (add User ID)' : settings.strictPrivacyLock ? 'Armed' : 'Off'}`,
        `Active Reminders: ${remindersCount}`,
        `Daily Digest: ${settings.dailyDigestEnabled ? `On (${settings.dailyDigestTime || '09:00'})` : 'Off'}`
      ].join('\n')
    }
  }

  if (cmd === '/note') {
    return { text: await createQuickNoteFromBot(text.slice(cmd.length).trim()) }
  }

  if (cmd === '/search') {
    return searchNotesFromBot(text.slice(cmd.length).trim())
  }

  if (cmd === '/recent') {
    return recentNotesFromBot()
  }

  if (cmd === '/remind') {
    return { text: await handleRemindCommand(msg.chat.id, text.slice(cmd.length).trim()) }
  }

  if (cmd === '/reminders') {
    return { text: formatRemindersList() }
  }

  if (cmd === '/digest') {
    return { text: buildDailyDigestText(getWorkspaceNotes(), settings.reminders ?? []) }
  }

  if (cmd === '/clear') {
    chatHistoryMap.delete(msg.chat.id)
    chatLastVaultMatches.delete(msg.chat.id)
    schedulePersistBotMemory()
    return { text: 'Conversation memory cleared.' }
  }

  if (!settings.aiReplies) {
    return { text: 'Received. Use /help for commands (AI replies are turned off in Settings → Bot).' }
  }

  return { text: await askActiveAi(msg.chat.id, text, settings.token, signal) }
}

/** Handles a single incoming Telegram message and returns the reply text. */
export async function buildBotReply(
  msg: TelegramMessage,
  settings: TelegramBotSettings,
  signal?: AbortSignal
): Promise<string | null> {
  const res = await buildBotResponse(msg, settings, signal)
  return res?.text ?? null
}

async function handleCallbackQuery(
  cq: TelegramCallbackQuery,
  botToken: string,
  allowedUserIds: string,
  signal?: AbortSignal
): Promise<void> {
  if (!isSenderAllowed(cq.from?.id, allowedUserIds)) {
    await telegramAnswerCallbackQuery(botToken, cq.id, 'Unauthorized.', signal).catch(() => {})
    return
  }
  const data = String(cq.data || '')
  const chatId = cq.message?.chat.id

  // 1) Quick-action buttons on search/list/attachment messages
  const qa = decodeQuickAction(data)
  if (qa && chatId !== undefined) {
    const { action, target } = qa
    const ctx = { chatId, botToken, signal, requireConfirmation: true }
    if (action === 'read') {
      const raw = await executeBotTool('read_note', { title: target.title }, ctx)
      let body = `Could not read "${target.title}".`
      try {
        const parsed = JSON.parse(raw) as { ok?: boolean; title?: string; content?: string; error?: string }
        body = parsed.ok
          ? `**${parsed.title || target.title}**\n\n${(parsed.content || '(empty)').slice(0, 3500)}`
          : parsed.error || body
      } catch {
        // Fallback body above
      }
      await telegramAnswerCallbackQuery(botToken, cq.id, 'Loaded note', signal).catch(() => {})
      await telegramSendMessage(botToken, chatId, body, signal, undefined, buildNoteActionKeyboard([target]))
      return
    }
    if (action === 'prev') {
      await telegramAnswerCallbackQuery(botToken, cq.id, 'Rendering preview…', signal).catch(() => {})
      const raw = await executeBotTool('send_diagram_preview', { title: target.title }, ctx)
      try {
        const parsed = JSON.parse(raw) as { ok?: boolean; error?: string }
        if (!parsed.ok) {
          await telegramSendMessage(botToken, chatId, `Preview failed: ${parsed.error || 'Unknown error'}`, signal)
        }
      } catch {
        // Ignore parse error
      }
      return
    }
    if (action === 'open') {
      const raw = await executeBotTool('open_note', { title: target.title }, ctx)
      let toast = `Opened "${target.title}"`
      try {
        const parsed = JSON.parse(raw) as { ok?: boolean; error?: string }
        if (!parsed.ok) toast = parsed.error || 'Could not open note'
      } catch {
        // Ignore parse error
      }
      await telegramAnswerCallbackQuery(botToken, cq.id, toast, signal).catch(() => {})
      return
    }
    if (action === 'del') {
      await telegramAnswerCallbackQuery(botToken, cq.id, 'Confirm delete', signal).catch(() => {})
      const raw = await executeBotTool('delete_note', { title: target.title }, {
        ...ctx,
        onConfirmRequest: async (pending) => {
          await sendConfirmationPrompt(botToken, pending, signal)
        }
      })
      try {
        const parsed = JSON.parse(raw) as { blockedByPrivacyLock?: boolean; error?: string }
        if (parsed.blockedByPrivacyLock) {
          await telegramSendMessage(botToken, chatId, parsed.error || PRIVACY_LOCK_MESSAGE, signal)
        }
      } catch {
        // Ignore parse error
      }
      return
    }
    if (action === 'note_att' && target.relPath && target.attachmentKind) {
      const embed = buildAttachmentEmbedMarkdown(target.relPath, target.title, target.attachmentKind)
      const noteTitle = target.title.replace(/\.[a-zA-Z0-9]{1,8}$/, '')
      const raw = await executeBotTool('create_note', {
        title: noteTitle,
        content: `# ${noteTitle}\n\n${embed}\n`
      }, ctx)
      let msgText = `Created note "${noteTitle}" with attachment.`
      try {
        const parsed = JSON.parse(raw) as { ok?: boolean; error?: string }
        if (!parsed.ok) msgText = `Could not create note: ${parsed.error || 'Unknown error'}`
      } catch {
        // Ignore parse error
      }
      await telegramAnswerCallbackQuery(botToken, cq.id, 'Note created', signal).catch(() => {})
      await telegramSendMessage(botToken, chatId, msgText, signal)
      return
    }
  }

  // 2) Destructive action confirmation buttons
  const match = data.match(/^(confirm|cancel):(.+)$/)
  if (!match) {
    await telegramAnswerCallbackQuery(botToken, cq.id, undefined, signal).catch(() => {})
    return
  }
  const confirmed = match[1] === 'confirm'
  const actionId = match[2]
  const action = consumePendingAction(actionId)
  if (!action) {
    await telegramAnswerCallbackQuery(botToken, cq.id, 'This request expired.', signal).catch(() => {})
    if (cq.message) {
      await telegramEditMessageText(
        botToken,
        cq.message.chat.id,
        cq.message.message_id,
        'This confirmation request has expired.',
        { inline_keyboard: [] },
        signal
      ).catch(() => {})
    }
    return
  }

  const outcome = await resolvePendingAction(action, confirmed, botToken, signal)
  await telegramAnswerCallbackQuery(
    botToken,
    cq.id,
    confirmed ? 'Action completed' : 'Cancelled',
    signal
  ).catch(() => {})
  useBotStore.getState().pushLog(confirmed ? 'out' : 'info', outcome)

  if (cq.message) {
    await telegramEditMessageText(
      botToken,
      cq.message.chat.id,
      cq.message.message_id,
      outcome,
      { inline_keyboard: [] },
      signal
    ).catch(() => {})
  } else {
    await telegramSendMessage(botToken, action.chatId, outcome, signal).catch(() => {})
  }
}

export async function testTelegramBotConnection(token: string): Promise<{
  ok: boolean
  username?: string
  firstName?: string
  error?: string
}> {
  const store = useBotStore.getState()
  const clean = token.trim()
  if (!clean) {
    return { ok: false, error: 'Paste your Telegram bot token from @BotFather first.' }
  }
  try {
    const res = await telegramGetMe(clean)
    if (!res.ok || !res.result) {
      return { ok: false, error: res.description || 'Invalid bot token.' }
    }
    store.setBotIdentity(res.result.username ?? null, res.result.first_name ?? null)
    store.pushLog('info', `Verified @${res.result.username ?? res.result.first_name ?? 'bot'}`)
    return {
      ok: true,
      username: res.result.username,
      firstName: res.result.first_name
    }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error.' }
  }
}

export function stopTelegramBot(): void {
  pollingRunning = false
  activeToken = null
  if (schedulerTimer) {
    clearInterval(schedulerTimer)
    schedulerTimer = null
  }
  if (activeAbortController) {
    activeAbortController.abort()
    activeAbortController = null
  }
  const store = useBotStore.getState()
  if (store.status !== 'disconnected') {
    store.setStatus('disconnected', null)
    store.pushLog('info', 'Bot stopped.')
  }
}

export async function startTelegramBot(settings: TelegramBotSettings): Promise<void> {
  const cleanToken = settings.token.trim()
  if (!cleanToken) {
    useBotStore.getState().setStatus('error', 'Missing bot token.')
    return
  }

  if (pollingRunning && activeToken === cleanToken) {
    return
  }

  stopTelegramBot()
  hydrateBotMemory(getBotSettings())

  const controller = new AbortController()
  activeAbortController = controller
  activeToken = cleanToken
  pollingRunning = true

  const store = useBotStore.getState()
  store.setStatus('connecting', null)

  try {
    const me = await telegramGetMe(cleanToken, controller.signal)
    if (controller.signal.aborted) return
    if (!me.ok || !me.result) {
      pollingRunning = false
      activeToken = null
      store.setStatus('error', me.description || 'Invalid Telegram bot token.')
      store.pushLog('error', me.description || 'Invalid bot token.')
      return
    }
    store.setBotIdentity(me.result.username ?? null, me.result.first_name ?? null)
    store.setStatus('connected', null)
    store.pushLog('info', `Connected as @${me.result.username ?? me.result.first_name ?? 'bot'}`)
  } catch (err) {
    if (controller.signal.aborted) return
    pollingRunning = false
    activeToken = null
    const msg = err instanceof Error ? err.message : 'Failed to connect to Telegram.'
    store.setStatus('error', msg)
    store.pushLog('error', msg)
    return
  }

  // Start proactive reminder & daily digest scheduler
  schedulerTimer = setInterval(() => {
    if (pollingRunning && !controller.signal.aborted) {
      void runSchedulerTick(cleanToken, controller.signal).catch(() => {})
    }
  }, SCHEDULER_INTERVAL_MS)
  void runSchedulerTick(cleanToken, controller.signal).catch(() => {})

  // Long-polling loop
  let backoffMs = 1500
  while (pollingRunning && !controller.signal.aborted) {
    try {
      const latestSettings = getBotSettings()
      const res = await telegramGetUpdates(cleanToken, lastUpdateOffset, 25, controller.signal)
      if (controller.signal.aborted) break

      if (!res.ok) {
        useBotStore.getState().pushLog('error', res.description || 'Telegram polling error.')
        await sleep(backoffMs, controller.signal)
        backoffMs = Math.min(15000, backoffMs * 1.5)
        continue
      }

      backoffMs = 1500
      const updates = res.result ?? []
      for (const update of updates) {
        lastUpdateOffset = Math.max(lastUpdateOffset, update.update_id + 1)
        schedulePersistBotMemory()

        if (update.callback_query) {
          await handleCallbackQuery(
            update.callback_query,
            cleanToken,
            latestSettings.allowedUserIds,
            controller.signal
          )
          continue
        }

        const msg = update.message
        if (!msg) continue
        const att = pickIncomingAttachment(msg)
        if (!msg.text && !att) continue

        if (!isSenderAllowed(msg.from?.id, latestSettings.allowedUserIds)) {
          useBotStore
            .getState()
            .pushLog('error', `Blocked unauthorized user ID: ${msg.from?.id ?? 'unknown'}`)
          continue
        }

        // Remember target chat ID for proactive daily digests
        if (latestSettings.dailyDigestChatId === undefined) {
          void patchBotSettings({ dailyDigestChatId: msg.chat.id })
        }

        const who = msg.from?.username ? `@${msg.from.username}` : String(msg.from?.id ?? 'user')
        useBotStore.getState().pushLog('in', `${who}: ${msg.text || msg.caption || `[${att?.kind || 'file'}]`}`)

        void telegramSendChatAction(cleanToken, msg.chat.id, 'typing', controller.signal).catch(
          () => {}
        )

        const response = await buildBotResponse(msg, latestSettings, controller.signal)
        if (!response?.text || controller.signal.aborted) continue

        const sent = await telegramSendMessage(
          cleanToken,
          msg.chat.id,
          response.text,
          controller.signal,
          undefined,
          response.replyMarkup
        )
        if (sent.ok) {
          useBotStore.getState().pushLog('out', response.text.slice(0, 120))
        } else {
          useBotStore.getState().pushLog('error', sent.description || 'Failed to send reply.')
        }
      }
    } catch (err) {
      if (controller.signal.aborted) break
      useBotStore
        .getState()
        .pushLog('error', err instanceof Error ? err.message : 'Polling connection dropped.')
      await sleep(backoffMs, controller.signal)
      backoffMs = Math.min(15000, backoffMs * 1.5)
    }
  }
}