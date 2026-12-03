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
import { getLocalAccessTools } from '../../localAccess'
import { getMcpTools } from '../../MCP'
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
  draftEmailTool
}

export const getAITools = (blockReadFile?: boolean, allowOpenFile: boolean = false): Record<string, any> => {
  const tools: Record<string, any> = {
    createFile: createFileTool,
    createCanvasDiagram: createCanvasDiagramTool,
    writeSiteFile: writeSiteFileTool,
    readSiteFiles: readSiteFilesTool,
    patchSiteFile: patchSiteFileTool,
    createDemoWebsite: createDemoWebsiteTool,
    draftEmail: draftEmailTool,
    ...getLocalAccessTools(),
    ...getMcpTools(),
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
    updateFile: updateFileTool,
    appendToFile: appendToFileTool,
    renameFile: renameFileTool,
    deleteFile: deleteFileTool,
    createFolder: createFolderTool,
    renameFolder: renameFolderTool,
    deleteFolder: deleteFolderTool,
    moveFolder: moveFolderTool,
    moveFile: moveFileTool,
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
    writeSiteFile: writeSiteFileTool,
    readSiteFiles: readSiteFilesTool,
    patchSiteFile: patchSiteFileTool,
    createDemoWebsite: createDemoWebsiteTool,
    draftEmail: draftEmailTool,
    ...getLocalAccessTools(),
    ...getMcpTools(),
    saveMemory: saveMemoryTool,
    updateMemory: updateMemoryTool,
    forgetMemory: forgetMemoryTool,
    forgeMemory: forgetMemoryTool
  }
}
