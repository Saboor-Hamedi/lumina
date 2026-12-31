import { db, openDb } from '../../../core/db/cache'
import type { ChatMessage, ChatSession } from '../types/ai.types'

/**
 * Chat Storage Service
 * Encapsulates IndexedDB persistence with localStorage fallback for multi-session chat history.
 */

export interface LoadSessionsResult {
  sessions: ChatSession[]
  activeSessionId: string
}

export interface SessionMutationResult {
  sessions: ChatSession[]
  updatedSession?: ChatSession | null
  newSession?: ChatSession | null
}

export const loadChatSessions = async (): Promise<LoadSessionsResult> => {
  try {
    let savedSessions: ChatSession[] = []
    try {
      await openDb()
      savedSessions = await (db as any).chatSessions.orderBy('timestamp').reverse().toArray()
    } catch (dbErr) {
      console.warn('[ChatStorage] IndexedDB not available, falling back to localStorage:', dbErr)
    }

    // Fallback to localStorage for migration or if DB is empty
    if (savedSessions.length === 0) {
      const legacy = localStorage.getItem('lumina-chat-sessions')
      if (legacy) {
        try {
          const parsed = JSON.parse(legacy)
          if (Array.isArray(parsed) && parsed.length > 0) {
            savedSessions = parsed
            try {
              await openDb()
              await (db as any).chatSessions.bulkAdd(parsed)
              localStorage.removeItem('lumina-chat-sessions')
            } catch (err) {
              console.warn('[chatStorage] Legacy session migration failed:', err)
            }
          }
        } catch (err) {
          console.warn('[chatStorage] Failed to parse legacy chat sessions:', err)
        }
      }
    }

    if (savedSessions.length > 0) {
      // 1. Deduplicate sessions with identical IDs
      const uniqueSessions: ChatSession[] = []
      const seenIds = new Set<string>()
      for (const s of savedSessions) {
        if (!seenIds.has(s.id)) {
          seenIds.add(s.id)
          uniqueSessions.push(s)
        }
      }

      // 2. Consolidate multiple empty "New Chat" sessions
      let hasEmptyNewChat = false
      const cleanedSessions = uniqueSessions.filter((s) => {
        const isEmptyNewChat =
          (!s.messages || s.messages.length === 0) &&
          (s.title === 'New Chat' || !s.title)
        if (isEmptyNewChat) {
          if (hasEmptyNewChat) return false
          hasEmptyNewChat = true
        }
        return true
      })

      if (cleanedSessions.length < savedSessions.length) {
        try {
          await openDb()
          await (db as any).chatSessions.clear()
          await (db as any).chatSessions.bulkAdd(cleanedSessions)
        } catch (err) {
          console.warn('[chatStorage] Failed to persist deduplicated sessions:', err)
        }
      }

      const lastActive = localStorage.getItem('lumina-active-session-id')
      const activeId =
        lastActive && cleanedSessions.some((s) => s.id === lastActive)
          ? lastActive
          : cleanedSessions[0].id
      localStorage.setItem('lumina-active-session-id', activeId)
      return { sessions: cleanedSessions, activeSessionId: activeId }
    }

    // Initial default: create first session
    const firstSession: ChatSession = {
      id: crypto.randomUUID(),
      title: 'New Chat',
      messages: [],
      timestamp: Date.now()
    }

    try {
      await openDb()
      await (db as any).chatSessions.add(firstSession)
    } catch (e) {
      console.warn('[ChatStorage] Failed to save initial session to db:', e)
    }

    localStorage.setItem('lumina-active-session-id', firstSession.id)
    return { sessions: [firstSession], activeSessionId: firstSession.id }
  } catch (e) {
    console.warn('[ChatStorage] Failed to load sessions:', e)
    const fallbackSession: ChatSession = {
      id: crypto.randomUUID(),
      title: 'New Chat',
      messages: [],
      timestamp: Date.now()
    }
    return { sessions: [fallbackSession], activeSessionId: fallbackSession.id }
  }
}

export const saveChatSession = async (session: ChatSession): Promise<void> => {
  try {
    await openDb()
    await (db as any).chatSessions.put(session)
  } catch (e) {
    console.warn('[ChatStorage] Failed to save session to db:', e)
  }
}

export const createNewChatSession = async (
  existingSessions: ChatSession[] = []
): Promise<{ session: ChatSession; isNew: boolean }> => {
  const emptySession = (existingSessions || []).find(
    (s) => (!s.messages || s.messages.length === 0) && (s.title === 'New Chat' || !s.title)
  )
  if (emptySession) {
    localStorage.setItem('lumina-active-session-id', emptySession.id)
    return { session: emptySession, isNew: false }
  }

  const newSession: ChatSession = {
    id: crypto.randomUUID(),
    title: 'New Chat',
    messages: [],
    timestamp: Date.now()
  }

  try {
    await openDb()
    await (db as any).chatSessions.add(newSession)
  } catch (e) {
    console.warn('[ChatStorage] Failed to save new session to db, falling back to localStorage:', e)
    const updated = [newSession, ...existingSessions]
    localStorage.setItem('lumina-chat-sessions', JSON.stringify(updated))
  }

  localStorage.setItem('lumina-active-session-id', newSession.id)
  return { session: newSession, isNew: true }
}

export const deleteChatSession = async (
  sessionId: string,
  currentSessions: ChatSession[]
): Promise<void> => {
  try {
    await openDb()
    await (db as any).chatSessions.delete(sessionId)
  } catch (e) {
    console.warn('[ChatStorage] Failed to delete session from db, falling back to localStorage:', e)
    const filtered = currentSessions.filter((s) => s.id !== sessionId)
    localStorage.setItem('lumina-chat-sessions', JSON.stringify(filtered))
  }
}

const GREETING_WORDS = new Set([
  'hi',
  'hey',
  'hello',
  'helo',
  'hii',
  'hiii',
  'yo',
  'sup',
  'hola',
  'salam',
  'salaam',
  'greetings',
  'lumina',
  'ai',
  'there',
  'ok',
  'okay',
  'k',
  'kk',
  'yes',
  'no',
  'yep',
  'nope',
  'sure',
  'thanks',
  'thank',
  'you',
  'thx',
  'ty',
  'test',
  'testing',
  'ping',
  'good',
  'morning',
  'afternoon',
  'evening',
  'night',
  'how',
  'are',
  'u',
  'whats',
  'up',
  'please'
])

/**
 * Returns true if a title or prompt is just a greeting/filler (e.g., "Hello", "Hello hello hello", "Hi Lumina", "New Chat").
 */
export const isGenericChatTitle = (raw?: string | null): boolean => {
  if (!raw || typeof raw !== 'string') return true
  const trimmed = raw.trim()
  if (!trimmed || trimmed.toLowerCase() === 'new chat') return true
  const words = trimmed
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
  if (words.length === 0) return true
  // If every word is a greeting/filler word (e.g. "hello hello hello", "hi lumina how are you"), it's generic
  return words.every((w) => GREETING_WORDS.has(w))
}

/**
 * Extracts referenced workspace entities (PDFs, notes, folders, code files) from session messages.
 */
export const extractSessionEntities = (messages: ChatMessage[]): string[] => {
  const found = new Set<string>()
  const mentionBracketRe = /@\[([^\]]+)\]/g
  const wikilinkRe = /\[\[(?:[^|\]]*\|)?([^\]]+)\]\]/g
  const fileExtRe = /\b([A-Za-z0-9_\-./]+\.(?:pdf|md|canvas|ts|tsx|js|jsx|py|rs|json|csv|docx?|txt))\b/gi

  for (const m of messages || []) {
    const content = typeof m.content === 'string' ? m.content : ''
    if (!content) continue

    let match: RegExpExecArray | null
    mentionBracketRe.lastIndex = 0
    while ((match = mentionBracketRe.exec(content)) !== null) {
      const name = match[1].trim()
      if (name && name.length <= 80) found.add(name)
      if (found.size >= 16) return Array.from(found)
    }

    wikilinkRe.lastIndex = 0
    while ((match = wikilinkRe.exec(content)) !== null) {
      const name = match[1].trim()
      if (name && name.length <= 80) found.add(name)
      if (found.size >= 16) return Array.from(found)
    }

    fileExtRe.lastIndex = 0
    while ((match = fileExtRe.exec(content)) !== null) {
      const name = match[1].trim()
      if (name && name.length <= 80 && !name.includes('://')) found.add(name)
      if (found.size >= 16) return Array.from(found)
    }
  }

  return Array.from(found)
}

/**
 * Builds a compact, token-efficient session memory digest of referenced files/PDFs
 * and earlier conversation topics so Lumina catches up reliably across long or resumed sessions.
 */
export const buildSessionContextDigest = (
  messages: ChatMessage[],
  recentWindowSize = 12
): { referencedEntities: string[]; contextSummary: string; searchIndex: string } => {
  const referencedEntities = extractSessionEntities(messages)
  const userMsgs = (messages || []).filter((m) => m.role === 'user' && typeof m.content === 'string' && m.content.trim())

  const olderMessages =
    messages.length > recentWindowSize ? messages.slice(0, messages.length - recentWindowSize) : []
  const olderUserTopics = olderMessages
    .filter((m) => m.role === 'user' && typeof m.content === 'string')
    .map((m) => m.content.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim())
    .filter((t) => t && !isGenericChatTitle(t))
    .slice(-5)
    .map((t) => (t.length > 90 ? `${t.slice(0, 90).trim()}…` : t))

  const parts: string[] = []
  if (referencedEntities.length > 0) {
    parts.push(`Referenced files/PDFs in this session: ${referencedEntities.slice(0, 12).join(', ')}.`)
  }
  if (olderUserTopics.length > 0) {
    parts.push(`Earlier topics discussed: ${olderUserTopics.map((t) => `"${t}"`).join('; ')}.`)
  }

  const contextSummary = parts.join(' ').slice(0, 650)

  // Compact pre-built search index (title will be prepended by caller)
  const searchChunks = [
    ...referencedEntities,
    ...userMsgs.slice(0, 8).map((m) => m.content.slice(0, 100))
  ]
  const searchIndex = searchChunks.join(' ').toLowerCase().replace(/\s+/g, ' ').slice(0, 600)

  return { referencedEntities, contextSummary, searchIndex }
}

export const generateSmartChatTitle = (
  rawPrompt: string,
  messages?: ChatMessage[]
): string => {
  // If messages are provided and rawPrompt is a generic greeting, scan for the first substantive user prompt
  let candidatePrompt = rawPrompt
  if (Array.isArray(messages) && messages.length > 0 && isGenericChatTitle(candidatePrompt)) {
    const substantive = messages.find(
      (m) => m.role === 'user' && typeof m.content === 'string' && !isGenericChatTitle(m.content)
    )
    if (substantive?.content) {
      candidatePrompt = substantive.content
    }
  }

  if (!candidatePrompt || typeof candidatePrompt !== 'string') return 'New Chat'
  if (isGenericChatTitle(candidatePrompt)) return 'New Chat'

  let text = candidatePrompt
    // Remove code blocks and inline backticks
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    // Unwrap @[Note Name] mentions cleanly
    .replace(/@\[([^\]]+)\]/g, '$1')
    // Unwrap wikilinks [[Title|Alias]] -> Alias or Title
    .replace(/\[\[(?:[^|\]]*\|)?([^\]]+)\]\]/g, '$1')
    // Remove @ prefix on bare mentions
    .replace(/@([a-zA-Z0-9_\-./]+)/g, '$1')
    // Remove URLs
    .replace(/https?:\/\/\S+/gi, '')
    // Remove markdown headers, quotes, and list bullets
    .replace(/^[#>\-\s*]+/gm, '')
    .replace(/\s+/g, ' ')
    .trim()

  // Strip common conversational filler prefixes
  const prefixRegex =
    /^(?:hey\s+(?:lumina|ai)\s*[,!.]?\s*|hi\s+(?:lumina|ai)?\s*[,!.]?\s*|hello\s+(?:lumina|ai)?\s*[,!.]?\s*|please\s+|can\s+you\s+(?:please\s+)?|could\s+you\s+(?:please\s+)?|would\s+you\s+(?:please\s+)?|i\s+(?:want|need)\s+(?:you\s+)?to\s+|help\s+me\s+(?:to\s+)?|tell\s+me\s+(?:about\s+)?|explain\s+(?:to\s+me\s+)?(?:about\s+)?|what\s+is\s+(?:the\s+)?|what\s+are\s+(?:the\s+)?|how\s+to\s+|how\s+do\s+i\s+|give\s+me\s+(?:a\s+|an\s+)?|show\s+me\s+(?:the\s+)?|write\s+(?:a\s+|an\s+)?|create\s+(?:a\s+|an\s+)?|make\s+(?:a\s+|an\s+)?|draft\s+(?:a\s+|an\s+)?|build\s+(?:a\s+|an\s+)?|go\s+create\s+(?:a\s+|an\s+)?|go\s+draft\s+(?:a\s+|an\s+)?)/i

  while (prefixRegex.test(text)) {
    text = text.replace(prefixRegex, '').trim()
  }

  // Strip trailing question/exclamation marks for cleaner sidebar readability
  text = text.replace(/[?!.]+$/, '').trim()

  // If stripping left nothing substantive, return 'New Chat' so a later turn can name it properly
  if (!text || isGenericChatTitle(text)) {
    return 'New Chat'
  }

  // Capitalize first character
  text = text.charAt(0).toUpperCase() + text.slice(1)

  // Truncate cleanly at word boundary up to 42 characters
  const MAX_LEN = 42
  if (text.length > MAX_LEN) {
    const cut = text.slice(0, MAX_LEN)
    const lastSpace = cut.lastIndexOf(' ')
    if (lastSpace > 18) {
      text = cut.slice(0, lastSpace).trim() + '…'
    } else {
      text = cut.trim() + '…'
    }
  }

  return text || 'New Chat'
}

export const renameChatSession = async (
  sessionId: string,
  newTitle: string,
  currentSessions: ChatSession[]
): Promise<SessionMutationResult> => {
  const cleanTitle = (newTitle || '').trim() || 'New Chat'
  let updatedSession: ChatSession | null = null
  const updated = currentSessions.map((s) => {
    if (s.id === sessionId) {
      updatedSession = { ...s, title: cleanTitle, isAutoTitle: false }
      return updatedSession
    }
    return s
  })

  if (updatedSession) {
    try {
      await openDb()
      await (db as any).chatSessions.put(updatedSession)
    } catch (e) {
      console.warn('[ChatStorage] Failed to rename session in db:', e)
      localStorage.setItem('lumina-chat-sessions', JSON.stringify(updated))
    }
  }

  return { sessions: updated, updatedSession }
}

export const togglePinChatSession = async (
  sessionId: string,
  currentSessions: ChatSession[]
): Promise<SessionMutationResult> => {
  let updatedSession: ChatSession | null = null
  const updated = currentSessions.map((s) => {
    if (s.id === sessionId) {
      updatedSession = { ...s, pinned: !s.pinned }
      return updatedSession
    }
    return s
  })

  if (updatedSession) {
    try {
      await openDb()
      await (db as any).chatSessions.put(updatedSession)
    } catch (e) {
      console.warn('[ChatStorage] Failed to toggle pin in db:', e)
      localStorage.setItem('lumina-chat-sessions', JSON.stringify(updated))
    }
  }

  return { sessions: updated, updatedSession }
}

export const duplicateChatSession = async (
  sessionId: string,
  currentSessions: ChatSession[]
): Promise<SessionMutationResult> => {
  const target = currentSessions.find((s) => s.id === sessionId)
  if (!target) return { sessions: currentSessions, newSession: null }

  const newSession: ChatSession = {
    ...target,
    id: crypto.randomUUID(),
    title: `${target.title || 'Chat'} (Copy)`,
    timestamp: Date.now(),
    pinned: false
  }

  const updated = [newSession, ...currentSessions]

  try {
    await openDb()
    await (db as any).chatSessions.add(newSession)
  } catch (e) {
    console.warn('[ChatStorage] Failed to duplicate session in db:', e)
    localStorage.setItem('lumina-chat-sessions', JSON.stringify(updated))
  }

  localStorage.setItem('lumina-active-session-id', newSession.id)
  return { sessions: updated, newSession }
}

export const clearChatSessionMessages = async (
  sessionId: string,
  currentSessions: ChatSession[]
): Promise<SessionMutationResult> => {
  let updatedSession: ChatSession | null = null
  const updated = currentSessions.map((s) => {
    if (s.id === sessionId) {
      updatedSession = { ...s, messages: [], timestamp: Date.now() }
      return updatedSession
    }
    return s
  })

  if (updatedSession) {
    try {
      await openDb()
      await (db as any).chatSessions.put(updatedSession)
    } catch (e) {
      console.warn('[ChatStorage] Failed to clear session messages in db:', e)
      localStorage.setItem('lumina-chat-sessions', JSON.stringify(updated))
    }
  }

  return { sessions: updated, updatedSession }
}

export const persistChatHistory = async (
  sessions: ChatSession[],
  activeSessionId: string | null,
  chatMessages: ChatMessage[]
): Promise<SessionMutationResult> => {
  if (!activeSessionId) return { sessions }

  let updatedSession: ChatSession | null = null
  const newSessions = sessions.map((s) => {
    if (s.id === activeSessionId) {
      let title = s.title
      const canAutoUpgradeTitle =
        s.isAutoTitle !== false && (!title || title === 'New Chat' || isGenericChatTitle(title))

      if (canAutoUpgradeTitle && chatMessages.length > 0) {
        const firstUserMsg = chatMessages.find((m) => m.role === 'user' && m.content)
        const smartTitle = generateSmartChatTitle(firstUserMsg?.content || '', chatMessages)
        if (smartTitle && smartTitle !== 'New Chat') {
          title = smartTitle
        }
      }

      const { referencedEntities, contextSummary, searchIndex } =
        buildSessionContextDigest(chatMessages)

      updatedSession = {
        ...s,
        messages: chatMessages,
        title: title || 'New Chat',
        isAutoTitle: s.isAutoTitle === false ? false : true,
        referencedEntities,
        contextSummary,
        searchIndex: `${(title || '').toLowerCase()} ${searchIndex}`.trim(),
        messageCount: chatMessages.length,
        timestamp: Date.now()
      }
      return updatedSession
    }
    return s
  })

  if (updatedSession) {
    try {
      await openDb()
      await (db as any).chatSessions.put(updatedSession)
    } catch (e) {
      console.warn('[ChatStorage] Failed to save chat history to db, falling back to localStorage:', e)
      localStorage.setItem('lumina-chat-sessions', JSON.stringify(newSessions))
    }
  }

  return { sessions: newSessions, updatedSession }
}
