/**
 * Shared types & permission tier definitions for Lumina AI (local access + workspace writes).
 *
 * Permission tiers (stored in `SettingStore.settings.localPermissions`):
 * - `default` (Default):        routine workspace writes & session-approved folders run; ask before sensitive/destructive actions.
 * - `review`  (Request Review): ask approval before every local access and workspace write.
 * - `auto`    (Auto):           run non-sensitive searches and edits automatically; ask before deletions/sensitive paths.
 * - `turbo`   (Turbo):          full autonomy — search and write anywhere without UI approval prompts.
 */

/** Active permission mode selected in the Composer Permissions dropdown. */
export type LocalPermissionMode = 'default' | 'review' | 'auto' | 'turbo'

/** Strictly read-only local filesystem operations exposed to Lumina AI. */
export type LocalAccessAction = 'list_drives' | 'list_dir' | 'search_files' | 'read_file'

/** User choice returned from `LocalPermissionBanner` when a prompt is shown. */
export type LocalPermissionDecision = 'allow_once' | 'allow_folder' | 'deny'

export interface LocalPermissionOption {
  value: LocalPermissionMode
  label: string
  description: string
}

export const DEFAULT_LOCAL_PERMISSION_MODE: LocalPermissionMode = 'default'

/** Ordered options rendered in `LocalPermissionDropdown` and Settings. */
export const LOCAL_PERMISSION_OPTIONS: LocalPermissionOption[] = [
  {
    value: 'default',
    label: 'Default',
    description: 'Ask before sensitive or destructive actions.'
  },
  {
    value: 'review',
    label: 'Request Review',
    description: 'Ask approval for every search and file write.'
  },
  {
    value: 'auto',
    label: 'Auto',
    description: 'Auto-run searches and edits; ask before deleting.'
  },
  {
    value: 'turbo',
    label: 'Turbo',
    description: 'Full autonomy — search and write without prompts.'
  }
]

export interface LocalPermissionRequest {
  id: string
  action: LocalAccessAction
  path: string
  detail?: string
  isSensitive: boolean
  folderScope: string
  createdAt: number
}

export interface LocalFsEntry {
  name: string
  path: string
  isDir: boolean
  size: number
  modifiedMs: number
}

export interface LocalListDirResult {
  path: string
  entries: LocalFsEntry[]
  truncated: boolean
  totalEntries: number
}

export interface LocalSearchResult {
  root: string
  query: string
  matches: LocalFsEntry[]
  truncated: boolean
  scannedDirs: number
}

export interface LocalReadFileResult {
  path: string
  content: string
  totalBytes: number
  truncated: boolean
}
