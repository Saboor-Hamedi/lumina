import { createFileTool } from './createFile'
import { getReadFileTool } from './readFile'
import { openFileTool } from './openFile'
import { updateFileTool } from './updateFile'
import { appendToFileTool } from './appendToFile'
import { renameFileTool } from './renameFile'
import { deleteFileTool } from './deleteFile'
import { moveFileTool } from './moveFile'
import { createFolderTool } from './createFolder'
import { renameFolderTool } from './renameFolder'
import { deleteFolderTool } from './deleteFolder'
import { moveFolderTool } from './moveFolder'
import { checkFileTool } from './checkFile'
import { grepWorkspaceTool } from './grepWorkspace'
import { clearFileTool } from './clearFile'
import { readBrainFileTool } from './readBrainFile'
import { luminaDiagnoseSystemTool, diagnoseSystemTool } from './luminaDiagnoseSystem'
import { auditWikilinksTool } from './auditWikilinks'
import { luminaQueryIndexTool, queryIndexTool } from './luminaQueryIndex'
import { undoChangesTool } from './undoChanges'
import { luminWebSearchTool as webSearchTool } from './luminWebSearch'
import { searchPdfTool } from './searchPdf'
import { createCanvasDiagramTool } from './createCanvasDiagram'
import {
  createDemoWebsiteTool,
  writeSiteFileTool,
  readSiteFilesTool,
  patchSiteFileTool
} from './createDemoWebsite'
import { draftEmailTool } from './draftEmail'
import { updatePlanTool } from './updatePlan'
import { listWorkspaceImagesTool, organizeImagesTool, createGifTool } from './organizeImages'
import {
  confirmWorkspaceChange,
  type WorkspaceChangeAction
} from './confirmWorkspaceChange'
import { getLocalAccessTools } from '../../localAccess'
import { saveMemoryTool, updateMemoryTool, forgetMemoryTool } from '../../../core/ai/memory'

export {
  luminaDiagnoseSystemTool,
  diagnoseSystemTool,
  auditWikilinksTool,
  luminaQueryIndexTool,
  queryIndexTool,
  grepWorkspaceTool,
  webSearchTool,
  searchPdfTool,
  createCanvasDiagramTool,
  createDemoWebsiteTool,
  writeSiteFileTool,
  readSiteFilesTool,
  patchSiteFileTool,
  draftEmailTool,
  updatePlanTool,
  listWorkspaceImagesTool,
  organizeImagesTool,
  createGifTool
}

function formatWriteTarget(args: Record<string, any> = {}): string {
  const folder = typeof args.folder === 'string' ? args.folder.trim() : ''
  const title =
    args.title ||
    args.name ||
    args.filePath ||
    args.path ||
    args.newName ||
    args.oldTitle ||
    args.oldName ||
    args.slug ||
    'workspace item'
  return folder && typeof title === 'string' && !title.includes('/')
    ? `${folder}/${title}`
    : String(title)
}

/**
 * Wraps a workspace write tool with Lumina's unified 4-tier permission policy
 * (`default` | `review` | `auto` | `turbo`). Zero-overhead pass-through unless
 * the active mode requires confirmation (e.g. `review`).
 */
function withWritePermission(tool: any, action: WorkspaceChangeAction): any {
  if (!tool || typeof tool.execute !== 'function') return tool
  return {
    ...tool,
    execute: async (args: Record<string, any>, ...rest: any[]) => {
      const target = formatWriteTarget(args)
      const confirmed = await confirmWorkspaceChange(
        action,
        target,
        `Requesting permission to ${action} "${target}" in your workspace.`
      )
      if (!confirmed) {
        return {
          success: false,
          cancelled: true,
          error: `User declined permission to ${action} "${target}".`
        }
      }
      return tool.execute(args, ...rest)
    }
  }
}

export const getAITools = (blockReadFile?: boolean, allowOpenFile: boolean = false): Record<string, any> => {
  const tools: Record<string, any> = {
    updatePlan: updatePlanTool,
    createFile: withWritePermission(createFileTool, 'create'),
    createCanvasDiagram: withWritePermission(createCanvasDiagramTool, 'create'),
    writeSiteFile: withWritePermission(writeSiteFileTool, 'create'),
    readSiteFiles: readSiteFilesTool,
    patchSiteFile: withWritePermission(patchSiteFileTool, 'update'),
    createDemoWebsite: withWritePermission(createDemoWebsiteTool, 'create'),
    draftEmail: draftEmailTool,
    listWorkspaceImages: listWorkspaceImagesTool,
    organizeImages: organizeImagesTool,
    createGif: createGifTool,
    ...getLocalAccessTools(),
    readFile: getReadFileTool(blockReadFile),
    checkFile: checkFileTool,
    grepWorkspace: grepWorkspaceTool,
    searchPdf: searchPdfTool,
    webSearch: webSearchTool,
    // Expose one public tool name: advertising both aliases makes some models
    // execute the same diagnostics twice. The legacy name remains understood
    // by the stream parser for old model responses.
    diagnoseSystem: luminaDiagnoseSystemTool,
    auditWikilinks: auditWikilinksTool,
    luminaQueryIndex: luminaQueryIndexTool,
    queryIndex: queryIndexTool,
    readBrainFile: readBrainFileTool,
    saveMemory: saveMemoryTool,
    updateMemory: updateMemoryTool,
    forgetMemory: forgetMemoryTool,
    forgeMemory: forgetMemoryTool,
    clearFile: clearFileTool,
    updateFile: withWritePermission(updateFileTool, 'update'),
    appendToFile: withWritePermission(appendToFileTool, 'append'),
    renameFile: withWritePermission(renameFileTool, 'rename'),
    deleteFile: deleteFileTool,
    createFolder: withWritePermission(createFolderTool, 'create'),
    renameFolder: withWritePermission(renameFolderTool, 'rename'),
    deleteFolder: deleteFolderTool,
    moveFolder: withWritePermission(moveFolderTool, 'move'),
    moveFile: withWritePermission(moveFileTool, 'move'),
    undoChanges: undoChangesTool
  }

  if (allowOpenFile) {
    tools.openFile = openFileTool
  }

  return tools
}

export const getMemoryTools = (): Record<string, any> => {
  return {
    webSearch: webSearchTool,
    writeSiteFile: withWritePermission(writeSiteFileTool, 'create'),
    readSiteFiles: readSiteFilesTool,
    patchSiteFile: withWritePermission(patchSiteFileTool, 'update'),
    createDemoWebsite: withWritePermission(createDemoWebsiteTool, 'create'),
    draftEmail: draftEmailTool,
    listWorkspaceImages: listWorkspaceImagesTool,
    organizeImages: organizeImagesTool,
    createGif: createGifTool,
    ...getLocalAccessTools(),
    saveMemory: saveMemoryTool,
    updateMemory: updateMemoryTool,
    forgetMemory: forgetMemoryTool,
    forgeMemory: forgetMemoryTool
  }
}
