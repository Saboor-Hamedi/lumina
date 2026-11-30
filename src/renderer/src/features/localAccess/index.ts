/**
 * Lumina Local Computer Access (`features/localAccess/`)
 *
 * Isolated, strictly read-only module that lets Lumina AI browse local drives,
 * search filenames, preview small text files, and render clickable `<lumina-file>`
 * cards in chat — all gated by the user's Local Permissions setting and backed by
 * `src-tauri/src/commands/local_fs.rs`.
 */
export * from './LuminaLocalTypes'
export {
  useLocalPermissionStore,
  requestLocalPermission
} from './LuminaPermissionGate'
export { LuminaLocalPermissionBanner, LocalPermissionBanner } from './LuminaLocalPermissionBanner'
export { LuminaLocalPermissionDropdown, LocalPermissionDropdown } from './LuminaLocalPermissionDropdown'
export { LuminaLocalFileBadge, LocalFileBadge } from './LuminaLocalFileBadge'
export {
  browseLocalFolderTool,
  searchLocalDriveTool,
  readLocalFileTool,
  getLocalAccessTools
} from './LuminaLocalTools'
