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

const ACTIVE_NOTE_MAX_CHARS = 3600
const OPEN_TAB_PREVIEW_CHARS = 360
const MATCHED_NOTE_MAX_CHARS = 1200
const MAX_CATALOG_NOTES = 70
const MAX_FOLDERS = 30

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

  return scored.slice(0, 2).map(({ note, content }) => {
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

  const sections: string[] = []

  // 1. High-level workspace overview
  const folderList = folders.slice(0, MAX_FOLDERS).join(', ')
  sections.push(
    `LUMINA WORKSPACE OVERVIEW: ${notes.length} notes across ${folders.length} folders.` +
      (folderList ? `\nFolders: ${folderList}` : '')
  )

  // 2. Currently open / active note (with live unsaved edits)
  if (activeNote) {
    const body = getLiveNoteContent(activeNote, drafts)
    const trimmedBody =
      body.length > ACTIVE_NOTE_MAX_CHARS
        ? `${body.slice(0, ACTIVE_NOTE_MAX_CHARS)}\n…[truncated, ${body.length} chars total]`
        : body || '(empty note)'
    const tags = activeNote.tags ? ` | Tags: ${activeNote.tags}` : ''
    sections.push(
      `CURRENTLY OPEN NOTE: "${getNoteDisplayPath(activeNote)}"${tags}\n---\n${trimmedBody}\n---`
    )
  } else {
    sections.push('CURRENTLY OPEN NOTE: None (user is on Lumina Chat or Graph view).')
  }

  // 3. Other open tabs (compact previews)
  const openTabIds = (ws.openTabs || []).filter(
    (id) => !isVirtualTabId(id) && id !== activeNote?.id
  )
  if (openTabIds.length > 0) {
    const tabSnippets = openTabIds
      .slice(0, 3)
      .map((id) => notes.find((n) => n.id === id))
      .filter((n): n is WorkspaceNote => Boolean(n))
      .map((n) => {
        const preview = getLiveNoteContent(n, drafts)
          .replace(/\s+/g, ' ')
          .slice(0, OPEN_TAB_PREVIEW_CHARS)
        return `- ${getNoteDisplayPath(n)}${preview ? `: ${preview}` : ''}`
      })
    if (tabSnippets.length > 0) {
      sections.push(`OTHER OPEN TABS:\n${tabSnippets.join('\n')}`)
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
