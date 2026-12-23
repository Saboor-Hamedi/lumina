/**
 * tauriBridge.ts
 *
 * Main entry point for the Lumina Native Tauri 2.0 API Bridge (`window.api`).
 * Composes 4 domain-focused sibling modules while preserving 100% of public exports:
 *
 * - `tauriBridgeWorkspace.ts` — Notes/folders CRUD, assets, local FS, Rayon search, Brain, and PDF FTS5
 * - `tauriBridgeBrowser.ts`   — Embedded/floating native WebView browser, SQLite history, and demo sites
 * - `tauriBridgeMedia.ts`     — Settings, memory, lazy export & Google Drive pipelines, Gmail, MCP, OpenRouter
 * - `tauriBridgeSystem.ts`    — Window controls, ConPTY terminal, global hotkeys, and GitHub auto-updater
 *
 * Project standard: please keep files under 700 lines (and never go beyond 800 lines).
 * Add new IPC wrappers to the matching domain module rather than growing this entry file.
 */

import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { createWorkspaceBridge, normalizeBinaryAsset } from './tauriBridgeWorkspace'
import { createBrowserBridge } from './tauriBridgeBrowser'
import { createMediaAndServicesBridge } from './tauriBridgeMedia'
import {
  createSystemBridge,
  markWindowResizing,
  setWindowBackgroundColor,
  minimizeWindow,
  toggleMaximizeWindow,
  closeWindow
} from './tauriBridgeSystem'

export {
  markWindowResizing,
  setWindowBackgroundColor,
  normalizeBinaryAsset,
  minimizeWindow,
  toggleMaximizeWindow,
  closeWindow
}

const isTauriRuntime = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

/** Safely invokes a Tauri Rust command when running in the desktop runtime, returning null in browser mode. */
export async function invokeNative(cmd: string, args: Record<string, any> = {}): Promise<any> {
  if (isTauriRuntime) {
    return invoke(cmd, args)
  }
  return null
}

/**
 * Initializes `window.api` by composing all domain IPC bridges and binding
 * top-level Tauri runtime listeners (`workspace:updated`, `backup:progress`, auto-update).
 */
export function initTauriBridge(): void {
  if (typeof window === 'undefined') return
  // If window.api is already injected (e.g., unit test mocks), preserve it
  if ((window as any).api && !isTauriRuntime) return

  const settingsListeners = new Set<(s: any) => void>()
  const workspaceListeners = new Set<() => void>()
  const indexProgressListeners = new Set<(data: any) => void>()
  const updateListeners = new Set<(payload: { status: string; data?: any }) => void>()

  /** Broadcasts workspace filesystem changes to all registered renderer subscribers. */
  const notifyWorkspaceUpdated = () => {
    workspaceListeners.forEach((cb) => {
      try {
        cb()
      } catch {}
    })
  }

  /** Broadcasts indexing and backup progress events to all registered progress listeners. */
  const emitProgress = (data: any) => {
    indexProgressListeners.forEach((cb) => {
      try {
        cb(data)
      } catch {}
    })
  }

  /** Broadcasts app updater lifecycle events (`checking`, `available`, `downloading`, `ready`, `error`). */
  const notifyUpdateStatus = (status: string, data?: any) => {
    updateListeners.forEach((cb) => {
      try {
        cb({ status, data })
      } catch {}
    })
  }

  if (isTauriRuntime) {
    listen('workspace:updated', () => {
      notifyWorkspaceUpdated()
    }).catch(() => {})

    listen<string[]>('assets:updated', (event) => {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('lumina-assets-updated', {
            detail: { existingAssets: Array.isArray(event.payload) ? event.payload : undefined }
          })
        )
      }
    }).catch(() => {})

    listen<any>('backup:progress', (event) => {
      emitProgress(event.payload)
    }).catch(() => {})
  }

  const tauriApi = {
    ...createWorkspaceBridge({
      isTauriRuntime,
      workspaceListeners,
      indexProgressListeners,
      notifyWorkspaceUpdated,
      emitIndexProgress: emitProgress
    }),
    ...createBrowserBridge(),
    ...createMediaAndServicesBridge({
      settingsListeners,
      emitBackupProgress: emitProgress
    }),
    ...createSystemBridge({
      updateListeners,
      notifyUpdateStatus
    })
  }

  ;(window as any).api = tauriApi

  // Clean up any stray native browser views and run a silent background update check after boot
  if (isTauriRuntime) {
    void invoke('browser_close_all').catch(() => {})
    window.addEventListener('beforeunload', () => {
      void invoke('browser_close_all').catch(() => {})
    })
    setTimeout(() => {
      void tauriApi.checkForUpdates()
    }, 3500)
  }
}

export const isTauri = isTauriRuntime
export default invokeNative
