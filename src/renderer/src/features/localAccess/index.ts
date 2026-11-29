/**
 * Lumina Local Computer Access (`features/localAccess/`)
 *
 * Isolated, strictly read-only module that lets Lumina AI browse local drives,
 * search filenames, preview small text files, and render clickable `<lumina-file>`
 * cards in chat — all gated by the user's Local Permissions setting and backed by
 * `src-tauri/src/commands/local_fs.rs`.
 */
export * from './types'
export {
  useLocalPermissionStore,
  requestLocalPermission
} from './permissionGate'
export { LocalPermissionBanner } from './LocalPermissionBanner'
export { LocalPermissionDropdown } from './LocalPermissionDropdown'
export { LocalFileBadge } from './LocalFileBadge'
export {
  browseLocalFolderTool,
  searchLocalDriveTool,
  readLocalFileTool,
  getLocalAccessTools
} from './tools'
