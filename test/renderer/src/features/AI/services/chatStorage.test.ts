import { describe, it, expect } from 'vitest'
import {
  isGenericChatTitle,
  generateSmartChatTitle,
  buildSessionContextDigest,
  persistChatHistory
} from '../../../../../../src/renderer/src/features/AI/services/chatStorage'
import type { ChatMessage, ChatSession } from '../../../../../../src/renderer/src/features/AI/types/ai.types'

describe('chatStorage — smart naming, lightweight index, and session memory', () => {
  it('detects greetings and repeated filler prompts as generic titles', () => {
    expect(isGenericChatTitle('New Chat')).toBe(true)
    expect(isGenericChatTitle('hello')).toBe(true)
    expect(isGenericChatTitle('hello hello hello')).toBe(true)
    expect(isGenericChatTitle('Hi Lumina, how are you?')).toBe(true)
    expect(isGenericChatTitle('Summarize Q3_Report.pdf')).toBe(false)
  })

  it('skips initial greetings and generates a crisp title from the first substantive message', () => {
    const messages: ChatMessage[] = [
      { id: '1', role: 'user', content: 'hello hello' },
      { id: '2', role: 'assistant', content: 'Hi! How can I help?' },
      { id: '3', role: 'user', content: 'Can you please summarize @[Q3_Report.pdf] and list key risks?' }
    ]

    expect(generateSmartChatTitle('hello hello')).toBe('New Chat')
    expect(generateSmartChatTitle('hello hello', messages)).toBe('Summarize Q3_Report.pdf and list key risks')
  })

  it('upgrades generic titles automatically on persistChatHistory while respecting manual renames', async () => {
    const initialSession: ChatSession = {
      id: 's-1',
      title: 'Hello',
      messages: [],
      timestamp: Date.now()
    }

    const messages: ChatMessage[] = [
      { id: '1', role: 'user', content: 'hello' },
      { id: '2', role: 'assistant', content: 'Hi there!' },
      { id: '3', role: 'user', content: 'Fix auth token refresh in architecture.md' }
    ]

    const { updatedSession } = await persistChatHistory([initialSession], 's-1', messages)
    expect(updatedSession?.title).toBe('Fix auth token refresh in architecture.md')
    expect(updatedSession?.referencedEntities).toContain('architecture.md')
    expect(updatedSession?.searchIndex).toContain('architecture.md')

    // Manual rename should not be overwritten
    const manuallyRenamed: ChatSession = {
      ...initialSession,
      title: 'Hello',
      isAutoTitle: false
    }
    const { updatedSession: kept } = await persistChatHistory([manuallyRenamed], 's-1', messages)
    expect(kept?.title).toBe('Hello')
  })

  it('builds a compact session context digest capturing PDFs and earlier topics', () => {
    const messages: ChatMessage[] = []
    for (let i = 0; i < 16; i++) {
      messages.push({
        id: `u-${i}`,
        role: 'user',
        content: i === 0 ? 'Analyze @[Quarterly_Report.pdf] revenue trends' : `Follow up question ${i} on notes.md`
      })
      messages.push({
        id: `a-${i}`,
        role: 'assistant',
        content: `Answer ${i}`
      })
    }

    const digest = buildSessionContextDigest(messages, 12)
    expect(digest.referencedEntities).toContain('Quarterly_Report.pdf')
    expect(digest.referencedEntities).toContain('notes.md')
    expect(digest.contextSummary).toContain('Quarterly_Report.pdf')
    expect(digest.contextSummary).toContain('Earlier topics discussed:')
  })
})
