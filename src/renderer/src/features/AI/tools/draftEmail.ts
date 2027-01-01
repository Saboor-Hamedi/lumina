import { tool } from 'ai'
import { z } from 'zod'
import { luminaMemory } from '../../../core/ai/memory/luminaMemory'

const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/

/**
 * Looks up a saved contact email in `luminaMemory` by recipient name or keyword.
 */
export async function findEmailInMemory(nameOrQuery?: string): Promise<string | null> {
  const query = (nameOrQuery || '').trim().toLowerCase()
  if (!query) return null

  try {
    const mem = await luminaMemory.getMemory()
    const facts = Array.isArray(mem?.facts) ? mem.facts : []
    const tokens = query.split(/\s+/).filter((t) => t.length >= 2)

    for (const item of facts) {
      const text = typeof item === 'string' ? item : item?.text || ''
      const emailMatch = text.match(EMAIL_RE)
      if (!emailMatch) continue
      const lower = text.toLowerCase()
      if (lower.includes(query) || (tokens.length > 0 && tokens.every((t) => lower.includes(t)))) {
        return emailMatch[0]
      }
    }
  } catch {
    // ignore memory read failure
  }
  return null
}

/**
 * Persists a contact's email address to `luminaMemory` so future email drafts
 * automatically resolve the address without asking again.
 */
export async function saveContactEmailToMemory(
  email: string,
  recipientName?: string
): Promise<void> {
  const cleanEmail = (email || '').trim()
  if (!EMAIL_RE.test(cleanEmail)) return

  const cleanName = (recipientName || '').trim()
  const fact = cleanName
    ? `Contact email for ${cleanName}: ${cleanEmail}`
    : `Contact email: ${cleanEmail}`

  try {
    await luminaMemory.saveFact({
      fact,
      category: 'facts'
    })
  } catch {
    // ignore memory write failure
  }
}

export interface EmailDraftPayload {
  to: string
  recipientName?: string
  cc?: string
  subject: string
  body: string
  resolvedFromMemory?: boolean
  isBuilding?: boolean
  error?: string
}

/**
 * AI tool for drafting an email inline inside Lumina Chat.
 * NEVER auto-sends: renders an editable, borderless email card + modal with a single Send button.
 */
export const draftEmailTool = tool({
  description:
    'Draft an email for the user inside an editable inline Brinsharp Email card with a Send button. ' +
    'Automatically checks Brinsharp memory for the recipient email if only a name is given, and saves new contact emails to memory. ' +
    'NEVER sends automatically — the user reviews, edits, and clicks Send.',
  inputSchema: z.object({
    to: z
      .string()
      .optional()
      .describe('Recipient email address (or name if address is unknown — will be looked up in memory).'),
    recipientName: z
      .string()
      .optional()
      .describe('Recipient name (e.g. "Sarah") used to look up or remember their email address.'),
    cc: z.string().optional().describe('Optional CC email address(es).'),
    subject: z.string().describe('Clear, concise email subject line.'),
    body: z.string().describe('Plain-text email body (paragraphs separated by blank lines).')
  }),
  execute: async ({ to, recipientName, cc, subject, body }) => {
    let resolvedTo = (to || '').trim()
    let resolvedFromMemory = false

    const looksLikeEmail = EMAIL_RE.test(resolvedTo)
    if (!looksLikeEmail) {
      const lookupQuery = recipientName?.trim() || resolvedTo
      const fromMemory = await findEmailInMemory(lookupQuery)
      if (fromMemory) {
        resolvedTo = fromMemory
        resolvedFromMemory = true
      } else if (!resolvedTo.includes('@')) {
        // Leave `to` empty so user can type it directly in the editable card
        resolvedTo = ''
      }
    } else {
      // Valid email explicitly supplied — remember it for future drafts
      await saveContactEmailToMemory(resolvedTo, recipientName)
    }

    const payload: EmailDraftPayload = {
      to: resolvedTo,
      recipientName: recipientName?.trim() || undefined,
      cc: cc?.trim() || undefined,
      subject: (subject || '').trim() || '(No Subject)',
      body: (body || '').trim(),
      resolvedFromMemory,
      isBuilding: false
    }

    return {
      success: true,
      ...payload,
      note: resolvedTo
        ? resolvedFromMemory
          ? `Found ${resolvedTo} in memory. Draft ready for user review and Send.`
          : `Draft ready for ${resolvedTo}. User can edit and click Send.`
        : 'No saved email found in memory for this recipient. Draft ready — user can enter the recipient email and click Send.'
    }
  }
})
