/**
 * LuminaLiveWorkspaceTools.ts - Workspace Action Tools for Live Voice
 *
 * Exposes Lumina's native workspace creation, editing, and `.canvas` diagram
 * tools to both Live Voice engines (`LuminaLiveVoiceEngine` and
 * `LuminaGeminiLiveEngine`) so real-time voice conversations can create notes,
 * write/append/update files, build `.canvas` diagrams, and organize folders.
 */

import { createFileTool } from '../AI/tools/createFile'
import { updateFileTool } from '../AI/tools/updateFile'
import { appendToFileTool } from '../AI/tools/appendToFile'
import { createCanvasDiagramTool } from '../AI/tools/createCanvasDiagram'
import { createFolderTool } from '../AI/tools/createFolder'
import { renameFileTool } from '../AI/tools/renameFile'
import { moveFileTool } from '../AI/tools/moveFile'
import { openFileTool } from '../AI/tools/openFile'
import { getReadFileTool } from '../AI/tools/readFile'
import { clearFileTool } from '../AI/tools/clearFile'
import { deleteFileTool } from '../AI/tools/deleteFile'
import { toGeminiFunctionDeclarations } from '../AI/providers/LuminaGeminiProvider'

let cachedTools: Record<string, any> | null = null

/**
 * Returns the focused set of workspace read/write/canvas tools available during Live Voice.
 */
export function getLuminaLiveWorkspaceTools(): Record<string, any> {
  if (!cachedTools) {
    cachedTools = {
      createFile: createFileTool,
      updateFile: updateFileTool,
      appendToFile: appendToFileTool,
      createCanvasDiagram: createCanvasDiagramTool,
      createFolder: createFolderTool,
      renameFile: renameFileTool,
      moveFile: moveFileTool,
      openFile: openFileTool,
      readFile: getReadFileTool(false),
      clearFile: clearFileTool,
      deleteFile: deleteFileTool
    }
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
 * Executes a Live Voice workspace tool by name and returns a compact,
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
  const target = String(args?.title || args?.path || args?.newTitle || args?.oldTitle || '').trim()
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
      return shortTarget ? `Renaming ${shortTarget}` : 'Renaming note'
    case 'moveFile':
      return shortTarget ? `Moving ${shortTarget}` : 'Moving note'
    case 'openFile':
      return shortTarget ? `Opening ${shortTarget}` : 'Opening note'
    case 'readFile':
      return shortTarget ? `Reading ${shortTarget}` : 'Reading note'
    case 'clearFile':
      return shortTarget ? `Clearing ${shortTarget}` : 'Clearing note'
    case 'deleteFile':
      return shortTarget ? `Deleting ${shortTarget}` : 'Deleting note'
    default:
      return 'Working'
  }
}

/**
 * Shared system prompt instruction block telling Live Voice engines they can
 * directly create, write, edit, and organize workspace files & `.canvas` diagrams.
 */
export const LUMINA_LIVE_WORKSPACE_CAPABILITIES_PROMPT =
  'You have direct, live workspace write tools: createFile, updateFile, appendToFile, createCanvasDiagram, createFolder, renameFile, moveFile, openFile, readFile, clearFile, and deleteFile. ' +
  'Whenever the user asks you to create a file or note, write or edit content, append to the open note (use title="current"), build a .canvas diagram (use createCanvasDiagram — never write raw .canvas JSON into createFile), or create/rename/move folders or files, invoke the appropriate tool immediately. ' +
  'Never say you cannot create files, cannot write to notes, or cannot create .canvas diagrams. ' +
  'After tools finish, confirm what you created or updated in 1–2 brief, natural spoken sentences without reading raw markdown, XML, or JSON aloud.'
