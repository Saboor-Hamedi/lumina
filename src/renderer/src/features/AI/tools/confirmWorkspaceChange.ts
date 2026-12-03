import { requestToolApproval, useAIApprovalStore } from '../safety'
import { useSettingsStore } from '../../../core/store/SettingStore'
import {
  DEFAULT_LOCAL_PERMISSION_MODE,
  type LocalPermissionMode
} from '../../localAccess/LuminaLocalTypes'

export type WorkspaceChangeAction =
  | 'create'
  | 'update'
  | 'append'
  | 'move'
  | 'rename'
  | 'replace'
  | 'clear'
  | 'delete'

const ACTION_LABELS: Record<WorkspaceChangeAction, string> = {
  create: 'Approve Create',
  update: 'Approve Edit',
  append: 'Approve Append',
  move: 'Approve Move',
  rename: 'Approve Rename',
  replace: 'Approve Full Replacement',
  clear: 'Approve Clear File',
  delete: 'Approve Deletion'
}

const DESTRUCTIVE_ACTIONS = new Set<WorkspaceChangeAction>(['delete', 'clear'])
const SENSITIVE_WRITE_ACTIONS = new Set<WorkspaceChangeAction>(['delete', 'clear', 'replace'])

/**
 * Evaluates Lumina's unified 4-tier permission policy (`default` | `review` | `auto` | `turbo`)
 * for workspace writes, moves, renames, replacements, clears, and deletions:
 * - `turbo`:   never prompts — full autonomy for all writes and searches.
 * - `auto`:    runs routine edits & full replacements automatically; prompts only on delete/clear.
 * - `default`: runs routine edits automatically; prompts on full replace, clear, and delete.
 * - `review`:  prompts for approval on every write/mutation.
 */
export function getActivePermissionMode(): LocalPermissionMode {
  try {
    const mode = useSettingsStore.getState().settings?.localPermissions as LocalPermissionMode
    if (mode === 'default' || mode === 'review' || mode === 'auto' || mode === 'turbo') {
      return mode
    }
  } catch {
    // Fallback to default
  }
  return DEFAULT_LOCAL_PERMISSION_MODE
}

export async function confirmWorkspaceChange(
  action: WorkspaceChangeAction,
  target: string,
  details: string
): Promise<boolean> {
  const mode = getActivePermissionMode()

  // Turbo: full autonomy — no approval prompts for any workspace or local operation.
  if (mode === 'turbo') {
    return true
  }

  // Auto: auto-approve routine edits and replacements; only prompt on destructive delete/clear.
  if (mode === 'auto' && !DESTRUCTIVE_ACTIONS.has(action)) {
    return true
  }

  // Default: auto-approve routine writes; prompt on full replace, clear, and delete.
  if (mode === 'default' && !SENSITIVE_WRITE_ACTIONS.has(action)) {
    return true
  }

  // Request Review (all actions) or Default/Auto when confirmation is required:
  try {
    if (useAIApprovalStore.getState().mountedCardCount > 0) {
      return await requestToolApproval({
        toolName: action,
        actionLabel: ACTION_LABELS[action] || 'Approve Workspace Change',
        target,
        details,
        riskLevel: DESTRUCTIVE_ACTIONS.has(action) ? 'high' : 'medium'
      })
    }
    const confirm = (window as any).api?.confirmWorkspaceChange
    if (typeof confirm !== 'function') return true
    return Boolean(
      await confirm({
        action,
        target: String(target).slice(0, 300),
        details: String(details).slice(0, 500)
      })
    )
  } catch (error) {
    console.warn('[AIWorkspaceChange] Confirmation could not be shown:', error)
    return false
  }
}
