import React, { useMemo, useState } from 'react'
import { Folder, FolderOpen, Trash2, ArrowUpRight, Search, X } from 'lucide-react'
import { useSettingsStore } from '../../core/store/SettingStore'
import {
  useWorkspace,
  formatWorkspacePath,
  getWorkspaceSourceLabel
} from './hook/useWorkspace'
import { useI18n } from '../../core/i18n'
import '../Layout/WorkspaceSwitcher.css'

const MAX_VISIBLE_RECENT = 4

/**
 * SettingWorkspace Component
 * Sleek, clean workspace path manager sharing the DRY `useWorkspace` hook.
 */
export const SettingWorkspace: React.FC = () => {
  const { settings } = useSettingsStore()
  const { t } = useI18n()
  const [filterQuery, setFilterQuery] = useState('')
  const {
    currentWorkspace,
    otherWorkspaces,
    isSwitching,
    handleSwitchWorkspace,
    handleOpenWorkspaceByPath,
    handleRemoveRecentWorkspace,
    handleOpenFolder
  } = useWorkspace()

  const filteredWorkspaces = useMemo(() => {
    const q = filterQuery.trim().toLowerCase()
    if (!q) return otherWorkspaces
    return otherWorkspaces.filter(
      (ws) =>
        ws.name.toLowerCase().includes(q) ||
        ws.path.toLowerCase().includes(q) ||
        (ws.source && ws.source.toLowerCase().includes(q))
    )
  }, [otherWorkspaces, filterQuery])

  const currentWorkspacePath =
    currentWorkspace?.path ||
    settings.workspacePath ||
    settings.vaultPath ||
    t('settings.workspace.noWorkspace')
  const currentSourceLabel = getWorkspaceSourceLabel(currentWorkspace?.source)

  return (
    <div className="settings-pane">
      <div className="settings-pane-header">
        <div className="settings-pane-header-info">
          <h2 className="settings-pane-title">{t('settings.workspace.title')}</h2>
          <p className="settings-pane-subtitle">
            {t('settings.workspace.subtitle')}
          </p>
        </div>
      </div>

      <section>
        <h3>{t('settings.workspace.storageLocation')}</h3>
        <div className="setting-block workspace-storage-card">
          <div className="row-info" style={{ marginBottom: '12px' }}>
            <div className="row-label" style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
              <span>{t('settings.workspace.activeWorkspace')}</span>
              {currentSourceLabel && (
                <span className={`ws-switcher-badge is-${currentWorkspace?.source || 'lumina'}`}>
                  {currentSourceLabel}
                </span>
              )}
            </div>
            <div className="row-hint">
              {t('settings.workspace.activeHint')}
            </div>
          </div>

          <div className="vault-path-display">
            <Folder size={15} className="vault-icon" />
            <span className="path-text" title={currentWorkspacePath}>
              {currentWorkspacePath}
            </span>
          </div>

          <div className="vault-actions">
            <button
              className="btn btn-secondary"
              onClick={() => handleOpenFolder()}
              type="button"
              disabled={isSwitching}
            >
              {t('settings.workspace.openExplorer')}
            </button>
            <button
              className="btn btn-primary"
              onClick={handleSwitchWorkspace}
              type="button"
              disabled={isSwitching}
            >
              {t('settings.workspace.changeLocation')}
            </button>
          </div>
        </div>
      </section>

      {otherWorkspaces.length > 0 && (
        <section style={{ marginTop: '20px' }}>
          <div className="ws-settings-section-head">
            <h3>
              <span>{t('settings.workspace.recentWorkspaces')}</span>
              {otherWorkspaces.length > MAX_VISIBLE_RECENT && (
                <span className="ws-switcher-count-pill">{otherWorkspaces.length}</span>
              )}
            </h3>
            {otherWorkspaces.length > MAX_VISIBLE_RECENT && (
              <div className="ws-settings-search-wrap">
                <Search size={11} className="ws-switcher-search-icon" aria-hidden="true" />
                <input
                  type="text"
                  className="ws-switcher-search-input"
                  value={filterQuery}
                  onChange={(e) => setFilterQuery(e.target.value)}
                  placeholder={t('settings.workspace.filterPlaceholder')}
                  aria-label="Filter recent workspaces"
                />
                {filterQuery && (
                  <button
                    type="button"
                    className="ws-switcher-search-clear"
                    aria-label="Clear filter"
                    onClick={() => setFilterQuery('')}
                  >
                    <X size={10} />
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="setting-block" style={{ padding: '6px' }}>
            <div
              className={`ws-settings-recent-list${filteredWorkspaces.length > MAX_VISIBLE_RECENT ? ' is-scrollable' : ''}`}
            >
              {filteredWorkspaces.length === 0 ? (
                <div className="ws-switcher-empty">{t('settings.workspace.noMatching')}</div>
              ) : (
                filteredWorkspaces.map((ws) => {
                  const sourceLabel = getWorkspaceSourceLabel(ws.source)
                  return (
                    <div
                      key={ws.path}
                      className={`ws-settings-recent-row${!ws.exists ? ' is-missing' : ''}`}
                    >
                      <div className="ws-settings-recent-main">
                        <span className="ws-settings-recent-icon" aria-hidden="true">
                          <FolderOpen size={14} />
                        </span>
                        <div className="ws-settings-recent-info">
                          <div className="ws-settings-recent-title">
                            <span className="ws-settings-recent-name">{ws.name}</span>
                            {sourceLabel && (
                              <span className={`ws-switcher-badge is-${ws.source}`}>
                                {sourceLabel}
                              </span>
                            )}
                            {!ws.exists && <span className="ws-switcher-missing-tag">{t('settings.workspace.missing')}</span>}
                          </div>
                          <div className="ws-settings-recent-path" title={ws.path}>
                            {formatWorkspacePath(ws.path, 58)}
                          </div>
                        </div>
                      </div>
                      <div className="ws-settings-recent-actions">
                        <button
                          type="button"
                          className="btn btn-secondary ws-settings-open-btn"
                          disabled={!ws.exists || isSwitching}
                          onClick={() => void handleOpenWorkspaceByPath(ws.path, ws.name)}
                        >
                          <span>{t('common.open')}</span>
                          <ArrowUpRight size={12} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary ws-settings-remove-btn"
                          title="Remove from recent workspaces"
                          aria-label={`Remove ${ws.name} from recent workspaces`}
                          onClick={() => void handleRemoveRecentWorkspace(ws.path)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  )
}

export default React.memo(SettingWorkspace)
