/**
 * Local Access Permission Gate & Session Store (`permissionGate.ts`)
 *
 * Coordinates user approval between AI tool calls (`tools.ts`) and the inline
 * Composer approval banner (`LocalPermissionBanner.tsx`):
 * - Maintains a FIFO `pendingQueue` of Promise resolvers so concurrent tool calls
 *   prompt cleanly one at a time.
 * - Tracks session-scoped `allowedFolders` (revokable in 1 click from the Composer dropdown).
 * - Records a bounded `auditLog` (last 10 actions) of allowed/denied local accesses.
 * - Flags sensitive system/credential paths so even Auto/Default always require confirmation.
 */
import { create } from 'zustand'
import { useSettingsStore } from '../../core/store/SettingStore'
import {
  DEFAULT_LOCAL_PERMISSION_MODE,
  type LocalAccessAction,
  type LocalPermissionDecision,
  type LocalPermissionMode,
  type LocalPermissionRequest
} from './LuminaLocalTypes'

interface PendingGateEntry {
  request: LocalPermissionRequest
  resolve: (decision: LocalPermissionDecision) => void
}

export interface LocalAccessAuditEntry {
  id: string
  action: LocalAccessAction
  path: string
  allowed: boolean
  timestamp: number
}

interface LocalPermissionStoreState {
  pendingQueue: PendingGateEntry[]
  allowedFolders: string[]
  auditLog: LocalAccessAuditEntry[]
  enqueue: (entry: PendingGateEntry) => void
  resolveCurrent: (decision: LocalPermissionDecision) => void
  recordAudit: (entry: Omit<LocalAccessAuditEntry, 'id' | 'timestamp'>) => void
  revokeFolder: (folder: string) => void
  clearSessionFolders: () => void
}

/** Normalizes slashes and casing so folder comparisons work consistently across Windows, macOS, and Linux. */
function normalizePathKey(raw: string): string {
  const trimmed = raw.trim().replace(/\\/g, '/')
  if (trimmed === '/') return '/'
  return trimmed.replace(/\/+$/, '').toLowerCase()
}

/** Computes the parent folder saved when the user clicks "Allow Folder" for the session. */
function deriveFolderScope(action: LocalAccessAction, rawPath: string): string {
  const clean = rawPath.trim()
  if (!clean || action === 'list_drives') return 'This PC'
  if (action === 'read_file') {
    const lastSep = Math.max(clean.lastIndexOf('\\'), clean.lastIndexOf('/'))
    if (lastSep > 2) return clean.slice(0, lastSep)
    if (lastSep === 2 && clean[1] === ':') return clean.slice(0, 3)
    if (lastSep === 0 && clean.startsWith('/')) return '/'
  }
  return clean
}

/** Flags OS/system/credential paths that must always prompt in Default & Auto modes. */
function isSensitivePath(rawPath: string): boolean {
  const lower = rawPath.replace(/\\/g, '/').toLowerCase()
  const sensitivePatterns = [
    '/windows/',
    '/program files',
    '/appdata/',
    '/etc/',
    '/system/',
    '/.ssh',
    '/.aws',
    '/.gnupg',
    '/.config/',
    '.env',
    'secret',
    'password',
    'token',
    'keychain',
    'credential'
  ]
  return sensitivePatterns.some((p) => lower.includes(p))
}

function isPathWithinAllowedFolders(rawPath: string, allowedFolders: string[]): boolean {
  const target = normalizePathKey(rawPath)
  if (!target) return false
  return allowedFolders.some((folder) => {
    const base = normalizePathKey(folder)
    if (!base) return false
    if (base === '/') return target.startsWith('/')
    return target === base || target.startsWith(`${base}/`)
  })
}

export const useLocalPermissionStore = create<LocalPermissionStoreState>((set, get) => ({
  pendingQueue: [],
  allowedFolders: [],
  auditLog: [],
  enqueue: (entry) =>
    set((state) => ({
      pendingQueue: [...state.pendingQueue, entry]
    })),
  resolveCurrent: (decision) => {
    const queue = get().pendingQueue
    if (queue.length === 0) return
    const [current, ...rest] = queue
    if (decision === 'allow_folder' && current.request.folderScope) {
      const scope = current.request.folderScope
      set((state) => ({
        pendingQueue: rest,
        allowedFolders: state.allowedFolders.includes(scope)
          ? state.allowedFolders
          : [...state.allowedFolders, scope]
      }))
    } else {
      set({ pendingQueue: rest })
    }
    current.resolve(decision)
  },
  recordAudit: (entry) =>
    set((state) => ({
      auditLog: [
        { ...entry, id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, timestamp: Date.now() },
        ...state.auditLog
      ].slice(0, 10)
    })),
  revokeFolder: (folder) =>
    set((state) => ({
      allowedFolders: state.allowedFolders.filter((f) => f !== folder)
    })),
  clearSessionFolders: () => set({ allowedFolders: [] })
}))

let reqCounter = 0

/**
 * Evaluates the user's configured Local Permissions policy (`review` | `default` | `auto` | `turbo`)
 * and pauses on an interactive approval prompt whenever approval is required.
 */
export async function requestLocalPermission(params: {
  action: LocalAccessAction
  path: string
  detail?: string
}): Promise<{ allowed: boolean; mode: LocalPermissionMode; reason?: string }> {
  const settings = useSettingsStore.getState().settings
  const mode: LocalPermissionMode =
    (settings.localPermissions as LocalPermissionMode) || DEFAULT_LOCAL_PERMISSION_MODE

  const sensitive = isSensitivePath(params.path)
  const store = useLocalPermissionStore.getState()

  // Turbo: run immediately (Rust backend still enforces hard secret/system denylist)
  if (mode === 'turbo') {
    store.recordAudit({ action: params.action, path: params.path || 'This PC', allowed: true })
    return { allowed: true, mode }
  }

  // Auto: allow non-sensitive read-only operations automatically; prompt on sensitive paths
  if (mode === 'auto' && !sensitive) {
    store.recordAudit({ action: params.action, path: params.path || 'This PC', allowed: true })
    return { allowed: true, mode }
  }

  // Default: allow if user already granted this folder for the current session (and not sensitive)
  if (
    mode === 'default' &&
    !sensitive &&
    (params.action === 'list_drives' ||
      isPathWithinAllowedFolders(params.path, store.allowedFolders))
  ) {
    store.recordAudit({ action: params.action, path: params.path || 'This PC', allowed: true })
    return { allowed: true, mode }
  }

  // Request Review (always prompts) or Default/Auto when approval is needed
  const request: LocalPermissionRequest = {
    id: `lperm-${Date.now()}-${++reqCounter}`,
    action: params.action,
    path: params.path || 'This PC',
    detail: params.detail,
    isSensitive: sensitive,
    folderScope: deriveFolderScope(params.action, params.path),
    createdAt: Date.now()
  }

  const decision = await new Promise<LocalPermissionDecision>((resolve) => {
    useLocalPermissionStore.getState().enqueue({ request, resolve })
  })

  if (decision === 'deny') {
    store.recordAudit({ action: params.action, path: request.path, allowed: false })
    return {
      allowed: false,
      mode,
      reason: `User denied local access to "${request.path}".`
    }
  }

  store.recordAudit({ action: params.action, path: request.path, allowed: true })
  return { allowed: true, mode }
}
