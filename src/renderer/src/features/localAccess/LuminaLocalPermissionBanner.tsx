/**
 * Inline Local Access Approval Banner (`LuminaLocalPermissionBanner.tsx`)
 *
 * Mounted directly above the AI Composer card (`Composer.tsx`). Displays the
 * head of `useLocalPermissionStore.pendingQueue` with high-contrast, easy-to-hit
 * Allow Once / Allow Folder / Deny buttons and instant keyboard shortcuts:
 * - `Enter`       → Allow Once
 * - `Shift+Enter` → Allow Folder (when non-sensitive)
 * - `Esc`         → Deny
 */
import React, { useEffect } from 'react'
import { Shield, FolderOpen, Search, FileText, HardDrive, Check, X } from 'lucide-react'
import { useLocalPermissionStore } from './LuminaPermissionGate'
import type { LocalAccessAction } from './LuminaLocalTypes'
import './LuminaLocalAccess.css'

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

export const LuminaLocalPermissionBanner: React.FC = () => {
  const pendingQueue = useLocalPermissionStore((s) => s.pendingQueue)
  const resolveCurrent = useLocalPermissionStore((s) => s.resolveCurrent)

  const current = pendingQueue[0]?.request ?? null
  const canAllowFolder = Boolean(current && !current.isSensitive && current.action !== 'list_drives')

  // Instant keyboard approval (with 180ms grace period after prompt submission so Enter never misfires)
  useEffect(() => {
    if (!current) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (Date.now() - current.createdAt < 180) return
      // Don't hijack typing if the user is actively composing text in an input/textarea/editor
      const active = document.activeElement as HTMLElement | null
      if (
        active &&
        (active.tagName === 'TEXTAREA' || active.tagName === 'INPUT' || active.isContentEditable)
      ) {
        const val = 'value' in active ? String((active as HTMLInputElement).value || '').trim() : ''
        if (val.length > 0 && e.key !== 'Escape') return
      }

      if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault()
        e.stopPropagation()
        if (e.shiftKey && canAllowFolder) {
          resolveCurrent('allow_folder')
        } else {
          resolveCurrent('allow_once')
        }
      } else if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        resolveCurrent('deny')
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [current, canAllowFolder, resolveCurrent])

  if (!current) return null

  const meta = actionLabel(current.action)

  return (
    <div
      className={`lumina-local-perm-banner ${current.isSensitive ? 'is-sensitive' : ''}`}
      role="alertdialog"
      aria-label="Local access permission"
    >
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
          title="Allow this request (Enter)"
        >
          <Check size={12} strokeWidth={2.5} />
          <span>Allow</span>
          <kbd className="lumina-local-perm-kbd">↵</kbd>
        </button>

        {canAllowFolder && (
          <button
            type="button"
            className="lumina-local-perm-btn is-folder"
            onClick={() => resolveCurrent('allow_folder')}
            title={`Allow reads inside ${current.folderScope} for this session (Shift+Enter)`}
          >
            <FolderOpen size={12} />
            <span>Allow Folder</span>
          </button>
        )}

        <button
          type="button"
          className="lumina-local-perm-btn is-deny"
          onClick={() => resolveCurrent('deny')}
          title="Deny request (Esc)"
        >
          <X size={12} />
          <span>Deny</span>
          <kbd className="lumina-local-perm-kbd">Esc</kbd>
        </button>
      </div>
    </div>
  )
}

export const LocalPermissionBanner = LuminaLocalPermissionBanner
export default LuminaLocalPermissionBanner
