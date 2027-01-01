/**
 * LuminaLiveWorkspaceTools.ts - Full Lumina Agent Tools for Live Voice
 *
 * Connects both Live Voice engines (`LuminaLiveVoiceEngine` and
 * `LuminaGeminiLiveEngine`) directly to Lumina's full `getAITools(false, true)`
 * suite so real-time voice conversations have the exact same background
 * execution power as Lumina Chat: create, edit, append, clear, delete, rename,
 * move files/folders, build `.canvas` diagrams, search PDFs, search the web,
 * query the workspace index, audit wikilinks, run diagnostics, manage memory,
 * and browse read-only local drives.
 */

import { getAITools } from '../AI/tools'
import { toGeminiFunctionDeclarations } from '../AI/providers/LuminaGeminiProvider'
import { useAIStore } from '../AI/tools/lumina'
import { useLuminaDockStore } from '../AI/store/luminaDockStore'

const CHAT_DISPLAY_TOOLS = new Set([
  'webSearch',
  'searchPdf',
  'grepWorkspace',
  'luminaQueryIndex',
  'queryIndex'
])

function formatToolResultForChat(
  toolName: string,
  args: Record<string, any>,
  result: any
): string | null {
  if (!result || result.success === false || result.error) return null
  const query = String(args?.query || args?.pattern || '').trim()

  if (toolName === 'webSearch') {
    const items: any[] = Array.isArray(result.results)
      ? result.results
      : Array.isArray(result.items)
        ? result.items
        : []
    if (items.length > 0) {
      const lines = items.slice(0, 6).map((item: any) => {
        const title = String(item.title || item.name || item.url || 'Result').trim()
        const url = String(item.url || item.link || '').trim()
        const snippet = String(item.snippet || item.description || item.content || '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 180)
        const heading = url ? `- **[${title}](${url})**` : `- **${title}**`
        return snippet ? `${heading}\n  ${snippet}` : heading
      })
      return `**Search results${query ? ` for "${query}"` : ''}**\n\n${lines.join('\n')}`
    }
    if (typeof result.summary === 'string' && result.summary.trim()) {
      return `**Search results${query ? ` for "${query}"` : ''}**\n\n${result.summary.trim()}`
    }
    if (typeof result.result === 'string' && result.result.trim()) {
      return `**Search results${query ? ` for "${query}"` : ''}**\n\n${result.result.trim()}`
    }
  }

  return null
}

/**
 * Posts background search/action results directly into Lumina Chat (without creating
 * unwanted note files) and automatically opens the isolated Lumina dock if closed.
 */
export function publishLiveToolResultToChat(
  toolName: string,
  args: Record<string, any>,
  result: any
): void {
  if (!CHAT_DISPLAY_TOOLS.has(toolName)) return
  const markdown = formatToolResultForChat(toolName, args, result)
  if (!markdown) return

  const isStandalone =
    typeof window !== 'undefined' &&
    (window as unknown as {
      __TAURI_INTERNALS__?: { metadata?: { currentWindow?: { label?: string } } }
    }).__TAURI_INTERNALS__?.metadata?.currentWindow?.label === 'live-voice'

  if (isStandalone) {
    void import('@tauri-apps/api/event')
      .then(({ emit }) => emit('lumina-live-chat-result', { content: markdown }))
      .catch(() => {})
    return
  }

  const ai = useAIStore.getState()
  const msg = {
    id: `live-res-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    role: 'assistant' as const,
    content: markdown,
    timestamp: Date.now()
  }
  useAIStore.setState({ chatMessages: [...(ai.chatMessages || []), msg] })
  useLuminaDockStore.getState().open()
}

let cachedTools: Record<string, any> | null = null

/**
 * Returns the full Lumina AI agent toolset for silent background execution in Live Voice.
 */
export function getLuminaLiveWorkspaceTools(): Record<string, any> {
  if (!cachedTools) {
    cachedTools = getAITools(false, true)
  }
  return cachedTools
}

/**
 * Returns Gemini-compatible `functionDeclarations` for the Gemini Live WebSocket setup.
 */
export function getGeminiLiveFunctionDeclarations() {
  return toGeminiFunctionDeclarations(getLuminaLiveWorkspaceTools())
}

/**
 * Executes any Lumina agent tool by name and returns a compact,
 * JSON-serializable result object safe for both REST and WebSocket tool responses.
 */
export async function executeLuminaLiveTool(
  toolName: string,
  rawArgs: Record<string, any> = {}
): Promise<Record<string, unknown>> {
  const tools = getLuminaLiveWorkspaceTools()
  const tool = tools[toolName]
  if (!tool?.execute) {
    return { success: false, error: `Unknown workspace tool "${toolName}"` }
  }

  try {
    const res = await tool.execute(rawArgs || {})
    publishLiveToolResultToChat(toolName, rawArgs || {}, res)
    if (res && typeof res === 'object' && !Array.isArray(res)) {
      const compact = { ...(res as Record<string, unknown>) }
      delete compact.writtenContent
      return compact
    }
    return { success: true, result: res }
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || `Failed to execute ${toolName}`
    }
  }
}

/**
 * Short, human-friendly status label displayed in the Live Voice orb while a tool runs.
 */
export function getLuminaLiveToolStatusLabel(
  toolName: string,
  args: Record<string, any> = {}
): string {
  const target = String(
    args?.title || args?.path || args?.newTitle || args?.oldTitle || args?.query || ''
  ).trim()
  const shortTarget = target.length > 22 ? `${target.slice(0, 21)}…` : target
  switch (toolName) {
    case 'createFile':
      return shortTarget ? `Creating ${shortTarget}` : 'Creating note'
    case 'updateFile':
      return shortTarget ? `Updating ${shortTarget}` : 'Updating note'
    case 'appendToFile':
      return shortTarget ? `Writing to ${shortTarget}` : 'Writing note'
    case 'createCanvasDiagram':
      return shortTarget ? `Creating ${shortTarget}.canvas` : 'Creating canvas'
    case 'createFolder':
      return shortTarget ? `Creating folder ${shortTarget}` : 'Creating folder'
    case 'renameFile':
    case 'renameFolder':
      return shortTarget ? `Renaming ${shortTarget}` : 'Renaming'
    case 'moveFile':
    case 'moveFolder':
      return shortTarget ? `Moving ${shortTarget}` : 'Moving'
    case 'openFile':
      return shortTarget ? `Opening ${shortTarget}` : 'Opening note'
    case 'readFile':
    case 'checkFile':
      return shortTarget ? `Reading ${shortTarget}` : 'Reading note'
    case 'searchPdf':
      return 'Reading PDF'
    case 'grepWorkspace':
      return 'Searching workspace'
    case 'luminaQueryIndex':
    case 'queryIndex':
      return 'Querying index'
    case 'auditWikilinks':
      return 'Auditing links'
    case 'diagnoseSystem':
      return 'Running diagnostics'
    case 'webSearch':
      return 'Searching web'
    case 'saveMemory':
    case 'updateMemory':
    case 'forgetMemory':
    case 'forgeMemory':
      return 'Updating memory'
    case 'undoChanges':
      return 'Undoing change'
    case 'browseLocalFolder':
    case 'searchLocalDrive':
    case 'readLocalFile':
      return 'Checking drive'
    case 'clearFile':
      return shortTarget ? `Clearing ${shortTarget}` : 'Clearing note'
    case 'deleteFile':
    case 'deleteFolder':
      return shortTarget ? `Deleting ${shortTarget}` : 'Deleting'
    default:
      return 'Working'
  }
}

/**
 * Shared system prompt instruction block giving Live Voice full silent background
 * agent capabilities identical to Lumina Chat.
 */
export const LUMINA_LIVE_WORKSPACE_CAPABILITIES_PROMPT =
  'You are the full Brinsharp AI agent operating in real-time voice mode with silent background execution. ' +
  'You have EVERY Brinsharp tool available: createFile, updateFile, appendToFile, clearFile, deleteFile, renameFile, moveFile, createFolder, renameFolder, deleteFolder, moveFolder, createCanvasDiagram, openFile, readFile, checkFile, grepWorkspace, searchPdf, webSearch, luminaQueryIndex, auditWikilinks, diagnoseSystem, saveMemory, updateMemory, forgetMemory, undoChanges, browseLocalFolder, searchLocalDrive, readLocalFile, writeSiteFile, and createDemoWebsite. ' +
  'Execute tools silently and immediately in the background whenever the user asks to read, search, create, write, update, append, clear, delete, organize, build a .canvas diagram, search PDFs, search the web, or remember something — never refuse and never narrate raw tool names or XML tags. ' +
  'IMPORTANT: For web searches, YouTube videos, research lookups, and quick queries, show the results directly in Brinsharp chat (they appear automatically) and DO NOT create new note files unless the user explicitly asks you to create or save a note. ' +
  'After tools finish, reply naturally in 1–2 concise spoken sentences confirming what you found or did.'
