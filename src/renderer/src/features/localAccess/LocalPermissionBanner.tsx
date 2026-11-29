/**
 * Inline Local Access Approval Banner (`LocalPermissionBanner.tsx`)
 *
 * Mounted directly above the AI Composer card (`Composer.tsx`). Displays the
 * head of `useLocalPermissionStore.pendingQueue` with Allow Once / Allow Folder / Deny
 * buttons, sensitive-path warning badge, and queued request count.
 */
import React from 'react'
import { Shield, FolderOpen, Search, FileText, HardDrive, Check, X } from 'lucide-react'
import { useLocalPermissionStore } from './permissionGate'
import type { LocalAccessAction } from './types'
import './localAccess.css'

function actionLabel(action: LocalAccessAction): { text: string; icon: React.ReactNode } {
  switch (action) {
    case 'list_drives':
      return { text: 'List local drives', icon: <HardDrive size={12} /> }
    case 'list_dir':
      return { text: 'Browse folder', icon: <FolderOpen size={12} /> }
    case 'search_files':
      return { text: 'Search files', icon: <Search size={12} /> }
    case 'read_file':
      return { text: 'Read file', icon: <FileText size={12} /> }
  }
}

/**
 * Compact inline approval prompt shown above the AI composer whenever a local
 * filesystem tool requires explicit user approval under the active Local Permissions mode.
 */
export const LocalPermissionBanner: React.FC = () => {
  const pendingQueue = useLocalPermissionStore((s) => s.pendingQueue)
  const resolveCurrent = useLocalPermissionStore((s) => s.resolveCurrent)

  if (pendingQueue.length === 0) return null

  const current = pendingQueue[0].request
  const meta = actionLabel(current.action)

  return (
    <div className="lumina-local-perm-banner" role="alertdialog" aria-label="Local access permission">
      <div className="lumina-local-perm-top">
        <span className={`lumina-local-perm-icon ${current.isSensitive ? 'is-sensitive' : ''}`}>
          <Shield size={13} />
        </span>
        <div className="lumina-local-perm-text">
          <div className="lumina-local-perm-title">
            <span className="lumina-local-perm-action">
              {meta.icon}
              <span>{meta.text}</span>
            </span>
            {current.isSensitive && <span className="lumina-local-perm-tag">Sensitive</span>}
            {pendingQueue.length > 1 && (
              <span className="lumina-local-perm-queue">+{pendingQueue.length - 1} queued</span>
            )}
          </div>
          <div className="lumina-local-perm-path" title={current.path}>
            {current.path}
            {current.detail ? ` — ${current.detail}` : ''}
          </div>
        </div>
      </div>

      <div className="lumina-local-perm-actions">
        <button
          type="button"
          className="lumina-local-perm-btn is-allow"
          onClick={() => resolveCurrent('allow_once')}
        >
          <Check size={11} />
          <span>Allow Once</span>
        </button>

        {!current.isSensitive && current.action !== 'list_drives' && (
          <button
            type="button"
            className="lumina-local-perm-btn"
            onClick={() => resolveCurrent('allow_folder')}
            title={`Allow reads inside ${current.folderScope} for this session`}
          >
            <FolderOpen size={11} />
            <span>Allow Folder</span>
          </button>
        )}

        <button
          type="button"
          className="lumina-local-perm-btn is-deny"
          onClick={() => resolveCurrent('deny')}
        >
          <X size={11} />
          <span>Deny</span>
        </button>
      </div>
    </div>
  )
}

export default LocalPermissionBanner
