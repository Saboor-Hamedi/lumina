import { useSettingsStore } from '../../core/store/SettingStore'
import { useWorkspaceStore } from '../../core/store/workspaceStore'
import {
  buildLuminaProAuthHeaders,
  getLuminaProChatUrl,
  getStoredRefreshToken,
  refreshLuminaAuthSession
} from '../../core/luminaProClient'
import { useBotStore } from './botStore'
import { BOT_TOOLS, executeBotTool } from './botTools'
import type { TelegramBotSettings, TelegramMessage } from './botTypes'
import {
  isSenderAllowed,
  telegramGetMe,
  telegramGetUpdates,
  telegramSendChatAction,
  telegramSendMessage
} from './telegramApi'

let activeAbortController: AbortController | null = null
let activeToken: string | null = null
let pollingRunning = false
let lastUpdateOffset = 0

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
const chatHistoryMap = new Map<number, Array<{ role: 'user' | 'assistant'; content: string }>>()
const chatLastVaultMatches = new Map<number, string>()

function getChatHistory(chatId: number): Array<{ role: 'user' | 'assistant'; content: string }> {
  return chatHistoryMap.get(chatId) ?? []
}

function appendChatHistory(chatId: number, role: 'user' | 'assistant', content: string): void {
  const prev = chatHistoryMap.get(chatId) ?? []
  const next = [...prev, { role, content }].slice(-MAX_HISTORY_TURNS)
  chatHistoryMap.set(chatId, next)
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
    const notes: any[] = Array.isArray(vs?.notes)
      ? vs.notes
      : Array.isArray(vs?.snippets)
        ? vs.snippets
        : []
    const sections: string[] = []

    // Include basic Lumina AI Memory/user profile if available
    const mem = useSettingsStore.getState().settings?.memory as
      | { user?: { name?: string; role?: string; bio?: string }; facts?: Array<string | { text?: string }> }
      | undefined
    if (mem?.user?.name || mem?.user?.role || mem?.user?.bio) {
      sections.push(
        `About the user: ${[mem.user.name, mem.user.role, mem.user.bio].filter(Boolean).join(' — ')}`
      )
    }

    // Tell the bot which note is currently open in the editor
    const activeNote = vs?.selectedNote
    if (activeNote?.title) {
      const activeBody = getNoteText(vs, activeNote).slice(0, 1200)
      sections.push(
        `Currently open in Lumina editor: "${activeNote.title}"${activeBody ? `\n${activeBody}` : ' (empty)'}`
      )
    }

    if (notes.length > 0) {
      // Recently created / updated notes (reads both timestamp & createdAt ISO string)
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
        }
      }

      // On follow-up questions keep the last matched notes in context
      const effectiveMatches = matchedBlock || chatLastVaultMatches.get(chatId) || ''
      if (effectiveMatches) {
        sections.push(effectiveMatches)
      }
    } else {
      sections.push('Workspace currently has 0 loaded notes (the user may need to open a workspace in Lumina).')
    }

    return sections.join('\n\n')
  } catch {
    return ''
  }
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
    'You are Lumina — a warm, friendly, capable personal assistant controlling the user\'s private Lumina desktop workspace from Telegram. ' +
    'Talk like a smart, caring friend: conversational, clear, concise, and helpful. ' +
    'You have real tools to list, read, create, update, clear, rename, move, delete, and open notes, create real native `.canvas` diagrams (`create_diagram`), search the user\'s computer for PDFs/docs/images (`search_pc_files`), send files from their computer straight to this Telegram chat (`send_pc_file`), open/close sidebars, and toggle Zen Mode. ' +
    'When the user asks for a file or PDF on their computer, call `search_pc_files` first, then call `send_pc_file` with the matching file path so they receive the actual file in Telegram. ' +
    'When the user asks for a diagram, flowchart, mind map, or canvas, ALWAYS call `create_diagram` (never just paste fake text saying you created one). ' +
    'When the user asks to clear or empty a note, ALWAYS call `clear_note`. When replacing content, call `update_note`. ' +
    'Always use your tools when the user asks you to find data, read a note, organize files/folders, rename/move/delete notes, or control the Lumina UI. ' +
    'This is the user\'s own private, ID-locked Telegram chat — when they explicitly ask for values saved in their own notes (including keys, configs, URLs, or personal references), return the exact value found in their note directly without refusing.'
  const systemPrompt = vaultContext ? `${personality}\n\n${vaultContext}` : personality
  const messages: any[] = [
    { role: 'system', content: systemPrompt },
    ...getChatHistory(chatId),
    { role: 'user', content: prompt }
  ]

  try {
    if (provider === 'openai' && s.openaiKey) {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${s.openaiKey}`
        },
        body: JSON.stringify({
          model: s.activeModel || 'gpt-4o-mini',
          messages
        }),
        signal
      })
      if (!res.ok) return `OpenAI error (${res.status}). Check Settings → AI Assistant.`
      const data = await res.json()
      const reply = data?.choices?.[0]?.message?.content?.trim() || 'Empty response from OpenAI.'
      appendChatHistory(chatId, 'user', prompt)
      appendChatHistory(chatId, 'assistant', reply)
      return reply
    }

    if (provider === 'ollama') {
      const url = s.ollamaUrl || 'http://localhost:11434/api/chat'
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: s.ollamaModel || s.activeModel || 'llama3.2',
          stream: false,
          messages
        }),
        signal
      })
      if (!res.ok) return `Ollama error (${res.status}). Make sure Ollama is running.`
      const data = await res.json()
      const reply = data?.message?.content?.trim() || 'Empty response from Ollama.'
      appendChatHistory(chatId, 'user', prompt)
      appendChatHistory(chatId, 'assistant', reply)
      return reply
    }

    if (provider === 'openrouter' && s.openrouterKey) {
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${s.openrouterKey}`
        },
        body: JSON.stringify({
          model: s.openrouterModel || s.activeModel || 'openai/gpt-4o-mini',
          messages
        }),
        signal
      })
      if (!res.ok) return `OpenRouter error (${res.status}). Check Settings → AI Assistant.`
      const data = await res.json()
      const reply = data?.choices?.[0]?.message?.content?.trim() || 'Empty response from OpenRouter.'
      appendChatHistory(chatId, 'user', prompt)
      appendChatHistory(chatId, 'assistant', reply)
      return reply
    }

    // Default: Managed Lumina AI proxy with real tool-calling loop (matching DeepSeekProvider 1:1)
    const endpoint = getLuminaProChatUrl()
    const conversation: any[] = [...messages]
    const makeHeaders = (refreshedToken?: string): Record<string, string> => ({
      'Content-Type': 'application/json',
      ...buildLuminaProAuthHeaders(refreshedToken)
    })

    for (let step = 0; step < 6; step++) {
      const payload = JSON.stringify({
        model: s.deepSeekModel === 'deepseek-reasoner' ? 'deepseek-reasoner' : 'deepseek-chat',
        stream: false,
        thinking: { type: 'disabled' },
        messages: conversation,
        tools: BOT_TOOLS,
        tool_choice: 'auto'
      })

      let res = await fetch(endpoint, {
        method: 'POST',
        headers: makeHeaders(),
        body: payload,
        signal
      })
      if ((res.status === 401 || res.status === 402) && getStoredRefreshToken()) {
        const refreshedToken = await refreshLuminaAuthSession()
        if (refreshedToken) {
          res = await fetch(endpoint, {
            method: 'POST',
            headers: makeHeaders(refreshedToken),
            body: payload,
            signal
          })
        }
      }
      if (!res.ok) {
        const errBody = await res.text().catch(() => '')
        let detail = ''
        try {
          const parsed = JSON.parse(errBody) as {
            error?: string | { message?: string }
            message?: string
          }
          detail =
            typeof parsed.error === 'string'
              ? parsed.error
              : parsed.error?.message || parsed.message || ''
        } catch {
          detail = errBody.slice(0, 200)
        }
        return detail
          ? `AI error (${res.status}): ${detail}`
          : `AI error (${res.status}). Check Settings → AI Assistant.`
      }

      const data = await res.json()
      const msgObj = data?.choices?.[0]?.message
      const toolCalls = Array.isArray(msgObj?.tool_calls) ? msgObj.tool_calls : []

      if (toolCalls.length === 0) {
        const reply = msgObj?.content?.trim() || 'Done!'
        appendChatHistory(chatId, 'user', prompt)
        appendChatHistory(chatId, 'assistant', reply)
        return reply
      }

      conversation.push(msgObj)
      for (const tc of toolCalls) {
        const toolName = String(tc?.function?.name || '')
        let toolArgs: Record<string, any> = {}
        try {
          toolArgs = JSON.parse(String(tc?.function?.arguments || '{}'))
        } catch {
          toolArgs = {}
        }
        useBotStore.getState().pushLog('info', `Tool: ${toolName}(${JSON.stringify(toolArgs).slice(0, 80)})`)
        const toolResult = await executeBotTool(toolName, toolArgs, { chatId, botToken, signal })
        conversation.push({
          role: 'tool',
          tool_call_id: tc.id,
          content: toolResult
        })
      }
    }

    return 'I finished running those actions — let me know if you need anything else!'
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

function searchNotesFromBot(query: string): string {
  const clean = query.trim().toLowerCase()
  if (!clean) return 'Try typing something like: /search supabase'
  const vs = useWorkspaceStore.getState() as Record<string, any>
  const notes: any[] = Array.isArray(vs?.notes)
    ? vs.notes
    : Array.isArray(vs?.snippets)
      ? vs.snippets
      : []
  const matches = notes
    .filter((n) => {
      const code = getNoteText(vs, n)
      return `${n?.title || ''}\n${n?.folderId || ''}\n${code}`.toLowerCase().includes(clean)
    })
    .sort((a, b) => getNoteTimestampMs(b) - getNoteTimestampMs(a))
    .slice(0, 8)
  if (matches.length === 0) return `I couldn't find any notes matching "${query.trim()}" yet.`
  return [
    `Found ${matches.length} note${matches.length === 1 ? '' : 's'} for "${query.trim()}":`,
    ...matches.map((n) => `• ${n.folderId ? `[${n.folderId}] ` : ''}${n.title || 'Untitled'}`)
  ].join('\n')
}

/** Handles a single incoming Telegram message and returns the reply text. */
export async function buildBotReply(
  msg: TelegramMessage,
  settings: TelegramBotSettings,
  signal?: AbortSignal
): Promise<string | null> {
  const text = msg.text?.trim()
  if (!text) return null

  const cmd = text.split(/\s+/)[0].toLowerCase().replace(/@.+$/, '')

  if (cmd === '/start' || cmd === '/help') {
    return [
      'Lumina Bot is connected.',
      '',
      'Commands:',
      '/ping — Check if Lumina is online',
      '/status — Show bot & AI status',
      '/id — Show your Telegram User ID',
      '/note <text> — Save a quick note to your vault',
      '/search <query> — Search notes in your vault',
      '/clear — Reset conversation memory',
      '',
      settings.aiReplies
        ? 'Send any other message to chat with your active Lumina AI.'
        : 'AI replies are currently disabled in Settings → Bot.'
    ].join('\n')
  }

  if (cmd === '/ping') {
    return 'Pong! Lumina is online.'
  }

  if (cmd === '/id') {
    return `Your Telegram User ID: ${msg.from?.id ?? 'unknown'}`
  }

  if (cmd === '/status') {
    const aiProvider = useSettingsStore.getState().settings.activeProvider || 'deepseek'
    return [
      'Status: Online',
      `Active AI: ${aiProvider}`,
      `AI Replies: ${settings.aiReplies ? 'On' : 'Off'}`
    ].join('\n')
  }

  if (cmd === '/note') {
    const body = text.slice(cmd.length).trim()
    return await createQuickNoteFromBot(body)
  }

  if (cmd === '/search') {
    const query = text.slice(cmd.length).trim()
    return searchNotesFromBot(query)
  }

  if (cmd === '/clear') {
    chatHistoryMap.delete(msg.chat.id)
    chatLastVaultMatches.delete(msg.chat.id)
    return 'Conversation memory cleared.'
  }

  if (!settings.aiReplies) {
    return 'Received. Use /help for commands (AI replies are turned off in Settings → Bot).'
  }

  return await askActiveAi(msg.chat.id, text, settings.token, signal)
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

  // Long-polling loop
  let backoffMs = 1500
  while (pollingRunning && !controller.signal.aborted) {
    try {
      const latestSettings =
        (useSettingsStore.getState().settings.telegramBot as TelegramBotSettings | undefined) ?? settings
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
        const msg = update.message
        if (!msg || !msg.text) continue

        if (!isSenderAllowed(msg.from?.id, latestSettings.allowedUserIds)) {
          useBotStore
            .getState()
            .pushLog('error', `Blocked unauthorized user ID: ${msg.from?.id ?? 'unknown'}`)
          continue
        }

        const who = msg.from?.username ? `@${msg.from.username}` : String(msg.from?.id ?? 'user')
        useBotStore.getState().pushLog('in', `${who}: ${msg.text}`)

        void telegramSendChatAction(cleanToken, msg.chat.id, 'typing', controller.signal).catch(
          () => {}
        )

        const reply = await buildBotReply(msg, latestSettings, controller.signal)
        if (!reply || controller.signal.aborted) continue

        const sent = await telegramSendMessage(cleanToken, msg.chat.id, reply, controller.signal)
        if (sent.ok) {
          useBotStore.getState().pushLog('out', reply.slice(0, 120))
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
