/**
 * Shared types & permission tier definitions for `features/localAccess/`.
 *
 * Permission tiers (stored in `SettingStore.settings.localPermissions`):
 * - `review`  (Request Review): prompt on every local access command.
 * - `default` (Default):        allow drive listing & session-approved folders; prompt otherwise.
 * - `auto`    (Auto):           allow non-sensitive reads automatically; prompt on sensitive paths.
 * - `turbo`   (Turbo):          run without UI prompts (Rust secret/system denylist still enforced).
 */

/** Active permission mode selected in the Composer Local Permissions dropdown. */
export type LocalPermissionMode = 'review' | 'default' | 'auto' | 'turbo'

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
    value: 'review',
    label: 'Request Review',
    description: 'Every command requires approval.'
  },
  {
    value: 'default',
    label: 'Default',
    description: 'Ask before sensitive operations.'
  },
  {
    value: 'auto',
    label: 'Auto',
    description: 'Automatically decide if commands run.'
  },
  {
    value: 'turbo',
    label: 'Turbo',
    description: 'Run all commands without restrictions.'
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
