/**
 * LuminaLiveWorkspaceContext.ts - Zero-Latency Workspace & Notes Context for Live Voice
 *
 * Builds a compact, always-fresh snapshot of the user's Lumina workspace directly
 * from `useWorkspaceStore` (in-memory, 0ms disk overhead) so both Universal Live
 * Voice (DeepSeek / OpenAI / Claude / Ollama) and Gemini Live always know:
 *   - Which note the user currently has open (including unsaved editor drafts)
 *   - Other open tabs and workspace folders
 *   - The full catalog of note titles in the workspace
 *   - Relevant note excerpts matching what the user just asked about
 */

import {
  useWorkspaceStore,
  isVirtualTabId,
  type WorkspaceNote
} from '../../core/store/workspaceStore'
import {
  formatPdfHitsForPrompt,
  isPdfSnippetOrPath,
  resolvePdfRelativePath,
  searchPdfIndex
} from '../media/pdf'

const ACTIVE_NOTE_MAX_CHARS = 1400
const MATCHED_NOTE_MAX_CHARS = 600
const MAX_CATALOG_NOTES = 25
const MAX_FOLDERS = 16
const PDF_LIVE_HIT_LIMIT = 3
const PDF_LIVE_HIT_MAX_CHARS = 450

const CASUAL_CHITCHAT_RE =
  /^(?:hi|hey|hello|yo|good\s+(?:morning|afternoon|evening)|thanks?|thank\s+you|ok(?:ay)?|got\s+it|cool|nice|great|awesome|sure|yes|no|bye|goodbye|see\s+you)[\s!.,?]*$/i

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'what', 'about',
  'your', 'note', 'notes', 'file', 'files', 'workspace', 'folder', 'please',
  'tell', 'show', 'read', 'find', 'search', 'can', 'you', 'how', 'are', 'was',
  'were', 'will', 'would', 'could', 'should', 'into', 'there', 'their', 'they',
  'them', 'then', 'than', 'just', 'like', 'some', 'more', 'very', 'much', 'does'
])

function getNoteDisplayPath(note: WorkspaceNote): string {
  const title = (note.title || note.fileName || 'Untitled').trim()
  const folder = (note.folderId || '').trim()
  return folder ? `${folder}/${title}` : title
}

function getLiveNoteContent(note: WorkspaceNote, drafts: Record<string, string>): string {
  const raw = drafts[note.id] ?? note.code ?? ''
  return typeof raw === 'string' ? raw.trim() : ''
}

function resolveActiveNote(): WorkspaceNote | null {
  const ws = useWorkspaceStore.getState()
  const notes = ws.notes || []
  const focusedPane = ws.focusedPane
  const paneActiveId = focusedPane ? ws.panes?.[focusedPane]?.activeTabId : null

  const candidateIds = [paneActiveId, ws.activeTabId, ws.selectedNote?.id]
  for (const id of candidateIds) {
    if (id && !isVirtualTabId(id)) {
      const found = notes.find((n) => n.id === id)
      if (found) return found
    }
  }
  return ws.selectedNote && !isVirtualTabId(ws.selectedNote.id) ? ws.selectedNote : null
}

function extractQueryKeywords(query: string): string[] {
  return query
    .toLowerCase()
    .replace(/[^a-z0-9\u00c0-\u024f\u0600-\u06ff\u4e00-\u9fff\s_-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w))
    .slice(0, 8)
}

function findMatchingNotes(
  query: string,
  notes: WorkspaceNote[],
  drafts: Record<string, string>,
  excludeId?: string | null
): Array<{ note: WorkspaceNote; excerpt: string }> {
  const keywords = extractQueryKeywords(query)
  if (keywords.length === 0) return []

  const scored: Array<{ note: WorkspaceNote; score: number; content: string }> = []

  for (const note of notes) {
    if (excludeId && note.id === excludeId) continue
    const titleLower = (note.title || note.fileName || '').toLowerCase()
    const folderLower = (note.folderId || '').toLowerCase()
    const tagsLower = (note.tags || '').toLowerCase()
    const content = getLiveNoteContent(note, drafts)
    const contentLower = content.slice(0, 6000).toLowerCase()

    let score = 0
    for (const kw of keywords) {
      if (titleLower.includes(kw)) score += 6
      if (tagsLower.includes(kw)) score += 4
      if (folderLower.includes(kw)) score += 3
      if (contentLower.includes(kw)) score += 2
    }

    if (score >= 4) {
      scored.push({ note, score, content })
    }
  }

  scored.sort((a, b) => b.score - a.score)

  return scored.slice(0, 1).map(({ note, content }) => {
    // Center excerpt around the first matching keyword if possible
    const lower = content.toLowerCase()
    let startIdx = 0
    for (const kw of keywords) {
      const pos = lower.indexOf(kw)
      if (pos > 200) {
        startIdx = Math.max(0, pos - 220)
        break
      }
    }
    const slice = content.slice(startIdx, startIdx + MATCHED_NOTE_MAX_CHARS)
    const prefix = startIdx > 0 ? '…' : ''
    const suffix = startIdx + MATCHED_NOTE_MAX_CHARS < content.length ? '…' : ''
    return { note, excerpt: `${prefix}${slice}${suffix}` }
  })
}

/**
 * Builds a concise, high-signal workspace & active-note context block for Live Voice.
 * Pass `userQuery` on each turn to dynamically pull in matching notes from the workspace.
 */
export function buildLuminaLiveWorkspaceContext(userQuery?: string): string {
  const ws = useWorkspaceStore.getState()
  const notes = ws.notes || []
  const folders = ws.folders || []
  const drafts = ws.drafts || {}
  const activeNote = resolveActiveNote()

  // Fast ultra-low-token path for casual greetings/acks (saves ~95% context tokens)
  if (userQuery && CASUAL_CHITCHAT_RE.test(userQuery.trim())) {
    const activeLabel = activeNote ? ` | Active: "${getNoteDisplayPath(activeNote)}"` : ''
    return `WORKSPACE: ${notes.length} notes, ${folders.length} folders${activeLabel}`
  }

  const sections: string[] = []

  // 1. High-level workspace overview
  const folderList = folders.slice(0, MAX_FOLDERS).join(', ')
  sections.push(
    `WORKSPACE: ${notes.length} notes, ${folders.length} folders` +
      (folderList ? ` (${folderList})` : '')
  )

  // 2. Currently open / active note (with live unsaved edits; keyword-windowed if long)
  if (activeNote && !isPdfSnippetOrPath(activeNote)) {
    const body = getLiveNoteContent(activeNote, drafts)
    let trimmedBody = body || '(empty note)'
    if (body.length > ACTIVE_NOTE_MAX_CHARS) {
      let startIdx = 0
      if (userQuery) {
        const lower = body.toLowerCase()
        for (const kw of extractQueryKeywords(userQuery)) {
          const pos = lower.indexOf(kw)
          if (pos > 240) {
            startIdx = Math.max(0, pos - 240)
            break
          }
        }
      }
      const prefix = startIdx > 0 ? '…' : ''
      const suffix =
        startIdx + ACTIVE_NOTE_MAX_CHARS < body.length
          ? `\n…[truncated, ${body.length} chars total]`
          : ''
      trimmedBody = `${prefix}${body.slice(startIdx, startIdx + ACTIVE_NOTE_MAX_CHARS)}${suffix}`
    }
    const tags = activeNote.tags ? ` | Tags: ${activeNote.tags}` : ''
    sections.push(
      `OPEN NOTE: "${getNoteDisplayPath(activeNote)}"${tags}\n---\n${trimmedBody}\n---`
    )
  } else if (activeNote && isPdfSnippetOrPath(activeNote)) {
    sections.push(`OPEN PDF: "${getNoteDisplayPath(activeNote)}"`)
  } else {
    sections.push('OPEN NOTE: None')
  }

  // 3. Other open tab titles only (zero body tokens)
  const openTabIds = (ws.openTabs || []).filter(
    (id) => !isVirtualTabId(id) && id !== activeNote?.id
  )
  if (openTabIds.length > 0) {
    const tabTitles = openTabIds
      .slice(0, 6)
      .map((id) => notes.find((n) => n.id === id))
      .filter((n): n is WorkspaceNote => Boolean(n))
      .map((n) => getNoteDisplayPath(n))
    if (tabTitles.length > 0) {
      sections.push(`OTHER OPEN TABS: ${tabTitles.join(', ')}`)
    }
  }

  // 4. Query-matched notes from the workspace (when answering a specific spoken turn)
  if (userQuery && userQuery.trim().length > 2) {
    const matches = findMatchingNotes(userQuery, notes, drafts, activeNote?.id)
    if (matches.length > 0) {
      const matchBlock = matches
        .map(
          ({ note, excerpt }) =>
            `### ${getNoteDisplayPath(note)}\n${excerpt || '(empty note)'}`
        )
        .join('\n\n')
      sections.push(`RELEVANT WORKSPACE NOTES FOR THIS QUESTION:\n${matchBlock}`)
    }
  }

  // 5. Compact catalog of workspace notes so Lumina knows what exists
  if (notes.length > 0) {
    const sorted = [...notes].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
    const catalog = sorted
      .slice(0, MAX_CATALOG_NOTES)
      .map((n) => getNoteDisplayPath(n))
      .join(' | ')
    const extra = notes.length > MAX_CATALOG_NOTES ? ` (+${notes.length - MAX_CATALOG_NOTES} more)` : ''
    sections.push(`WORKSPACE NOTE INDEX: ${catalog}${extra}`)
  }

  return sections.join('\n\n')
}

/**
 * Builds a compact snapshot of the currently active editor note for silent
 * mid-session context updates (e.g., when switching tabs during Gemini Live).
 */
export function buildLuminaLiveActiveNoteSnapshot(): {
  noteId: string
  text: string
} | null {
  const ws = useWorkspaceStore.getState()
  const activeNote = resolveActiveNote()
  if (!activeNote) return null

  const drafts = ws.drafts || {}
  const content = getLiveNoteContent(activeNote, drafts)
  const trimmed =
    content.length > ACTIVE_NOTE_MAX_CHARS
      ? `${content.slice(0, ACTIVE_NOTE_MAX_CHARS)}\n…[truncated]`
      : content
  const path = getNoteDisplayPath(activeNote)
  const tags = activeNote.tags ? ` | Tags: ${activeNote.tags}` : ''

  return {
    noteId: activeNote.id,
    text:
      `[Silent Workspace Context Update — do not reply until the user speaks]\n` +
      `The user just switched to note: "${path}"${tags}.\n` +
      `Current content:\n${trimmed || '(empty note)'}`
  }
}

async function fetchPdfExcerptsForLive(
  note: WorkspaceNote,
  userQuery?: string,
  limit: number = PDF_LIVE_HIT_LIMIT
): Promise<string> {
  const relPath = resolvePdfRelativePath(note)
  if (!relPath) return ''
  const query = (userQuery || '').trim() || note.title || 'summary overview introduction abstract'
  try {
    let hits = await searchPdfIndex(query, { relativePath: relPath, limit })
    if (hits.length === 0 && query !== 'summary overview introduction abstract') {
      hits = await searchPdfIndex('summary overview introduction abstract', {
        relativePath: relPath,
        limit
      })
    }
    return formatPdfHitsForPrompt(hits, PDF_LIVE_HIT_MAX_CHARS)
  } catch {
    return ''
  }
}

/**
 * Async workspace context builder for Live Voice that ALSO extracts token-budgeted
 * page-cited content (`[p. X]`) from the currently open PDF or query-matched PDFs.
 */
export async function buildLuminaLiveWorkspaceContextAsync(userQuery?: string): Promise<string> {
  const baseContext = buildLuminaLiveWorkspaceContext(userQuery)
  if (userQuery && CASUAL_CHITCHAT_RE.test(userQuery.trim())) {
    return baseContext
  }

  const ws = useWorkspaceStore.getState()
  const notes = ws.notes || []
  const activeNote = resolveActiveNote()

  const pdfBlocks: string[] = []

  // 1. Currently open PDF document — inject top 3 compact page excerpts (~1350 chars max)
  if (activeNote && isPdfSnippetOrPath(activeNote)) {
    const excerpts = await fetchPdfExcerptsForLive(activeNote, userQuery, PDF_LIVE_HIT_LIMIT)
    const path = getNoteDisplayPath(activeNote)
    pdfBlocks.push(
      excerpts
        ? `OPEN PDF EXCERPTS ("${path}"):\n${excerpts}\n(Cite page numbers as "page X" when speaking.)`
        : `OPEN PDF ("${path}"): No extractable text indexed yet.`
    )
  }

  // 2. If user explicitly asked about another PDF in the workspace, pull top 2 excerpts
  if (userQuery && userQuery.trim().length > 2) {
    const qLower = userQuery.toLowerCase()
    const pdfNotes = notes.filter(
      (n) => isPdfSnippetOrPath(n) && (!activeNote || n.id !== activeNote.id)
    )
    const mentionedPdf = pdfNotes.find((n) => {
      const base = (n.title || n.fileName || '').replace(/\.pdf$/i, '').toLowerCase()
      return base.length >= 3 && qLower.includes(base)
    })
    if (mentionedPdf) {
      const excerpts = await fetchPdfExcerptsForLive(mentionedPdf, userQuery, 2)
      if (excerpts) {
        pdfBlocks.push(`MATCHED PDF ("${getNoteDisplayPath(mentionedPdf)}"):\n${excerpts}`)
      }
    } else if (/\bpdf\b|paper|document|page/i.test(qLower) && pdfNotes.length > 0 && !(activeNote && isPdfSnippetOrPath(activeNote))) {
      try {
        const hits = await searchPdfIndex(userQuery.trim(), { limit: 2 })
        const formatted = formatPdfHitsForPrompt(hits, PDF_LIVE_HIT_MAX_CHARS)
        if (formatted) {
          pdfBlocks.push(`RELEVANT PDF EXCERPTS:\n${formatted}`)
        }
      } catch {
        // ignore search errors
      }
    }
  }

  if (pdfBlocks.length === 0) return baseContext
  return baseContext ? `${baseContext}\n\n${pdfBlocks.join('\n\n')}` : pdfBlocks.join('\n\n')
}

/**
 * Async version of `buildLuminaLiveActiveNoteSnapshot` that reads real PDF
 * page excerpts when the user switches to a PDF tab mid-session.
 */
export async function buildLuminaLiveActiveNoteSnapshotAsync(): Promise<{
  noteId: string
  text: string
} | null> {
  const activeNote = resolveActiveNote()
  if (!activeNote) return null

  if (isPdfSnippetOrPath(activeNote)) {
    const path = getNoteDisplayPath(activeNote)
    const excerpts = await fetchPdfExcerptsForLive(activeNote, undefined, 8)
    return {
      noteId: activeNote.id,
      text:
        `[Silent Workspace Context Update — do not reply until the user speaks]\n` +
        `The user just switched to PDF document: "${path}".\n` +
        (excerpts
          ? `Extracted PDF pages:\n${excerpts}`
          : 'No extractable text indexed yet for this PDF.')
    }
  }

  return buildLuminaLiveActiveNoteSnapshot()
}
