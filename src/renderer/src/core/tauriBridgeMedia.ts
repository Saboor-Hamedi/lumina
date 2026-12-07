/**
 * tauriBridgeMedia.ts
 *
 * Settings/memory IPC, lazy-loaded document export & Google Drive backup pipelines,
 * Google OAuth/Gmail integration, Lumina MCP Server config, and OpenRouter OAuth.
 *
 * Project standard: please keep files under 700 lines (and never go beyond 800 lines).
 * Keep third-party integrations and lazy-loaded pipelines cleanly isolated here.
 */

import { invoke } from '@tauri-apps/api/core'
import {
  listEmails,
  getEmailDetails,
  sendEmail,
  modifyEmailLabels,
  trashEmail,
  getUnreadEmailCount,
  listEmailLabels,
  pickEmailAttachments,
  showEmailNotification
} from './gmailClient'

let exportEnginePromise: Promise<typeof import('../features/export/exportEngine')> | null = null
const loadExportEngine = () => (exportEnginePromise ??= import('../features/export/exportEngine'))

let googleDriveClientPromise: Promise<typeof import('./googleDriveClient')> | null = null
const loadGoogleDriveClient = () => (googleDriveClientPromise ??= import('./googleDriveClient'))

const batchProgressSubscribers = new Set<(p: any) => void>()
let batchProgressBridgeBound = false

export interface MediaBridgeDeps {
  settingsListeners: Set<(s: any) => void>
  emitBackupProgress: (data: any) => void
}

/** Builds settings, export, Google Drive backup, Gmail, MCP, and OpenRouter IPC methods for `window.api`. */
export function createMediaAndServicesBridge({
  settingsListeners,
  emitBackupProgress
}: MediaBridgeDeps) {
  return {
    // Settings & Theme
    getSetting: (key?: string) => invoke('get_setting', { key: key ?? null }),
    /** Persists a single setting key via Rust IPC and notifies renderer listeners. */
    saveSetting: async (key: string, value: any) => {
      const res = await invoke('save_setting', { key, value })
      settingsListeners.forEach((cb) => cb({ [key]: value }))
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('lumina-setting-saved', { detail: { keys: [key] } }))
      }
      return res
    },
    /** Batch-persists multiple setting keys via Rust IPC and notifies renderer listeners. */
    saveSettings: async (newSettings: Record<string, any>) => {
      const res = await invoke('save_settings', { newSettings })
      settingsListeners.forEach((cb) => cb(newSettings))
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('lumina-setting-saved', { detail: { keys: Object.keys(newSettings) } })
        )
      }
      return res
    },
    getTheme: () => invoke('get_setting', { key: 'theme' }),
    saveTheme: (theme: string) => invoke('save_setting', { key: 'theme', value: theme }),
    onSettingsChanged: (cb: (s: any) => void) => {
      settingsListeners.add(cb)
      return () => settingsListeners.delete(cb)
    },

    // AI User Memory
    loadMemory: () => invoke('load_memory'),
    saveMemory: (memory: any) => invoke('save_memory', { memory }),
    getUserMemory: () => invoke('load_memory'),
    saveUserMemory: (memory: any) => invoke('save_memory', { memory }),

    // Document Export Pipeline (lazy-loaded on first export / preview open)
    exportPreview: async (payload: any) => (await loadExportEngine()).exportPreview(payload),
    exportHTML: async (payload: any) => (await loadExportEngine()).exportHTML(payload),
    exportPDF: async (payload: any) => (await loadExportEngine()).exportPDF(payload),
    exportDocs: async (payload: any) => (await loadExportEngine()).exportDocs(payload),
    exportMarkdown: async (payload: any) => (await loadExportEngine()).exportMarkdown(payload),
    exportMarkdownBundle: async (payload: any) =>
      (await loadExportEngine()).exportMarkdownBundle(payload),
    exportZip: async (payload: any) => (await loadExportEngine()).exportZip(payload),
    exportText: async (payload: any) => (await loadExportEngine()).exportText(payload),
    exportBatch: async (payload: any) => (await loadExportEngine()).exportBatch(payload),
    exportCombined: async (payload: any) => (await loadExportEngine()).exportCombined(payload),
    /** Subscribes to batch export progress updates, lazily binding the export engine bridge once. */
    onBatchExportProgress: (callback: (p: any) => void) => {
      batchProgressSubscribers.add(callback)
      void loadExportEngine().then((mod) => {
        if (!batchProgressBridgeBound) {
          batchProgressBridgeBound = true
          mod.onBatchExportProgress((progress) => {
            batchProgressSubscribers.forEach((fn) => {
              try {
                fn(progress)
              } catch {}
            })
          })
        }
      })
      return () => {
        batchProgressSubscribers.delete(callback)
      }
    },

    // Direct Google Drive Push Pipeline (Single, Bulk Folder, and ZIP Backup)
    backupWorkspace: async (mode: 'zip' | 'folder' = 'zip') =>
      (await loadGoogleDriveClient()).backupWorkspaceToDrive(mode, emitBackupProgress),
    backupFile: async (note: any) =>
      (await loadGoogleDriveClient()).backupFileToDrive(note, emitBackupProgress),
    cancelBackup: async () => (await loadGoogleDriveClient()).cancelGoogleDriveBackup(),

    // Google OAuth & Gmail
    loginWithGoogle: (clientId: string) => invoke('login_with_google', { clientId }),
    getGoogleUser: () => invoke('get_google_user'),
    logoutFromGoogle: () => invoke('logout_from_google'),
    listEmails,
    getEmailDetails,
    sendEmail,
    modifyEmailLabels,
    trashEmail,
    getUnreadEmailCount,
    listEmailLabels,
    pickEmailAttachments,
    showEmailNotification,

    // Model Context Protocol (Lumina MCP Server)
    mcpGetConfig: () => invoke<any>('mcp_get_config'),
    mcpSaveConfig: (config: any) => invoke<any>('mcp_save_config', { config }),
    mcpGetServerSnippet: (readOnly?: boolean) =>
      invoke<any>('mcp_get_server_snippet', { readOnly: readOnly ?? null }),
    mcpListHostApps: () => invoke<any[]>('mcp_list_host_apps'),
    mcpInstallHostApp: (appId: string, readOnly?: boolean) =>
      invoke<any>('mcp_install_host_app', { appId, readOnly: readOnly ?? null }),
    mcpUninstallHostApp: (appId: string) => invoke<any>('mcp_uninstall_host_app', { appId }),
    mcpOpenHostAppDir: (appId: string) => invoke<boolean>('mcp_open_host_app_dir', { appId }),

    // OpenRouter OAuth 2.0 PKCE
    openRouterOAuthLogin: () =>
      invoke<{ ok: boolean; key?: string | null; cancelled: boolean; error?: string | null }>(
        'openrouter_oauth_login'
      ),
    openRouterOAuthCancel: () => invoke<boolean>('openrouter_oauth_cancel')
  }
}
