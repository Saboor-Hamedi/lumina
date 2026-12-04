import React, { useState, useMemo } from 'react'
import {
  Layers,
  Folder,
  RefreshCw,
  Trash2,
  Check,
  ChevronDown,
  ChevronRight
} from 'lucide-react'
import { PulseLoader } from '../../../components/PulseLoader'
import { openNoteInEditor } from './LuminaChatLink'
import { getEntityIconForTarget } from './LuminaEntityMention'
import { LuminaTimer } from './LuminaTimer'
import { parseActivityItems, buildActivityTree } from '../services/activityParser'
import '../css/folderTree.css'

export interface ActivityCardProps {
  rawContent: string
  isStreaming?: boolean
}

/**
 * ActivityCard renders atomic workspace tool mutations (<lumina-activity>)
 * using the unified LuminaFolderTree visual card with branch lines, folder/file icons, and diff counters.
 */
export const ActivityCard: React.FC<ActivityCardProps> = React.memo(({ rawContent, isStreaming = false }) => {
  const [isExpanded, setIsExpanded] = useState<boolean>(true)

  const items = useMemo(() => parseActivityItems(rawContent), [rawContent])
  const mutationItems = useMemo(() => items.filter((i: any) => i.action !== 'read'), [items])
  const treeNodes = useMemo(() => buildActivityTree(mutationItems), [mutationItems])

  if (mutationItems.length === 0) {
    return null
  }

  const folderCount = treeNodes.folderGroups.length + treeNodes.rootItems.filter((i: any) => i.type === 'folder').length
  const fileItems = mutationItems.filter((i: any) => i.type === 'file')
  const fileCount = fileItems.filter((i: any) => i.action === 'create' && !i.isActive).length
  const updateCount = fileItems.filter((i: any) => i.action === 'update' && !i.isActive).length
  const deleteCount = fileItems.filter((i: any) => i.action === 'delete' && !i.isActive).length
  const renameCount = fileItems.filter((i: any) => i.action === 'rename').length
  const hasActive = isStreaming && mutationItems.some((i: any) => i.isActive)

  let headerTitle = 'Working...'
  if (hasActive) {
    const activeItem = mutationItems.find((i: any) => i.isActive)
    if (activeItem) {
      headerTitle = activeItem.type === 'folder'
        ? `Creating folder '${activeItem.target}'...`
        : `Drafting '${activeItem.target}'...`
    } else {
      headerTitle = 'Working...'
    }
  }

  let completedSummary = 'Folder Structure'
  if (folderCount === 0) {
    if (fileCount > 0 && updateCount > 0) {
      completedSummary = `Created ${fileCount}, updated ${updateCount} ${updateCount === 1 ? 'note' : 'notes'}`
    } else if (fileCount > 0) {
      completedSummary = `Created ${fileCount} ${fileCount === 1 ? 'note' : 'notes'}`
    } else if (updateCount > 0) {
      completedSummary = `Updated ${updateCount} ${updateCount === 1 ? 'note' : 'notes'}`
    } else if (deleteCount > 0) {
      completedSummary = `Deleted ${deleteCount} ${deleteCount === 1 ? 'note' : 'notes'}`
    } else if (renameCount > 0) {
      completedSummary = `Renamed ${renameCount} ${renameCount === 1 ? 'note' : 'notes'}`
    } else {
      completedSummary = 'Workspace Activity'
    }
  }

  const statsParts: string[] = []
  if (folderCount > 0) {
    statsParts.push(`${folderCount} ${folderCount === 1 ? 'folder' : 'folders'}`)
  }
  if (fileItems.length > 0) {
    statsParts.push(`${fileItems.length} ${fileItems.length === 1 ? 'file' : 'files'}`)
  }

  const actionTag: Record<string, string> = {
    create: 'New',
    update: 'Edited',
    delete: 'Removed',
    rename: 'Renamed',
    move: 'Moved'
  }

  return (
    <div
      className={`lumina-folder-tree-card lumina-activity-card ${
        isExpanded ? 'is-expanded expanded' : 'is-collapsed collapsed'
      }`}
    >
      <div className="lumina-folder-tree-header" onClick={() => setIsExpanded((prev) => !prev)}>
        <div className="lumina-folder-tree-title-group">
          {hasActive ? (
            <PulseLoader size="xs" inline delayMs={0} message="" className="lumina-folder-tree-icon" />
          ) : (
            <Layers size={12} className="lumina-folder-tree-icon" />
          )}
          <span className="lumina-folder-tree-main-title">
            {hasActive ? headerTitle : completedSummary}
          </span>
          {statsParts.length > 0 && (
            <span className="lumina-folder-tree-stats">{statsParts.join(' · ')}</span>
          )}
        </div>
        <div className="lumina-folder-tree-controls">
          {hasActive && (
            <span className="lumina-activity-badge streaming">
              <LuminaTimer isRunning={hasActive} />
            </span>
          )}
          <span className="lumina-folder-tree-chevron">
            {isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </span>
        </div>
      </div>

      {isExpanded && (
        <div className="lumina-folder-tree-body seamless-scrollbar">
          {/* Folders and their nested children */}
          {treeNodes.folderGroups.map(({ folder, children }: any, gIdx: number) => {
            const cleanFolderTarget = String(folder.target || '').replace(/\/+$/, '')

            return (
              <div key={`fg-${gIdx}`} className="lumina-folder-tree-group">
                <div
                  className="lumina-folder-tree-line is-folder-row is-clickable-row"
                  onClick={() => openNoteInEditor(`folder:${cleanFolderTarget}`)}
                >
                  <span className="lumina-folder-tree-line-left">
                    <span className="lumina-folder-tree-node-item is-folder-item">
                      <Folder size={11} className="lumina-folder-tree-folder-icon" />
                      <span className="lumina-folder-tree-label is-folder is-clickable">
                        {cleanFolderTarget}
                      </span>
                    </span>
                  </span>
                  <span className="lumina-folder-tree-line-meta">
                    {children.length > 0 && (
                      <span className="lumina-folder-tree-folder-count">{children.length}</span>
                    )}
                    {folder.isActive && isStreaming ? (
                      <span className="thinking-dot-pulse" style={{ width: 5, height: 5 }} />
                    ) : (
                      <Check size={11} style={{ color: '#4ade80', opacity: 0.75 }} />
                    )}
                  </span>
                </div>

                {children.length > 0 && (
                  <div className="lumina-folder-tree-children">
                    {children.map((child: any, cIdx: number) => {
                      const canOpen = !child.isActive && child.action !== 'delete'

                      return (
                        <div
                          key={`c-${gIdx}-${cIdx}`}
                          className={`lumina-folder-tree-line is-interactive is-child-row${
                            canOpen ? ' is-clickable-row' : ''
                          }`}
                          onClick={() => canOpen && openNoteInEditor(child.target, cleanFolderTarget)}
                        >
                          <span className="lumina-folder-tree-line-left">
                            <span className="lumina-folder-tree-node-item">
                              {child.action === 'rename' ? (
                                <RefreshCw size={11} className="lumina-folder-tree-file-icon" />
                              ) : child.action === 'delete' ? (
                                <Trash2 size={11} style={{ color: '#f87171', flexShrink: 0 }} />
                              ) : (
                                <span className="lumina-folder-tree-file-icon-wrap">
                                  {getEntityIconForTarget(`${cleanFolderTarget}/${child.target}`, 11)}
                                </span>
                              )}
                              <span
                                className={`lumina-folder-tree-label is-file ${canOpen ? 'is-clickable' : ''}`}
                                title={canOpen ? `Click to open ${child.target} in editor` : undefined}
                              >
                                {child.isActive && isStreaming
                                  ? `Drafting '${child.target}'...`
                                  : child.target}
                              </span>
                            </span>
                          </span>
                          <span className="lumina-folder-tree-line-meta">
                            {(child.added > 0 || child.removed > 0) && (
                              <span className="lumina-folder-tree-diff">
                                {child.added > 0 && (
                                  <span className="lumina-folder-tree-diff-added">+{child.added}</span>
                                )}
                                {child.removed > 0 && (
                                  <span className="lumina-folder-tree-diff-removed">−{child.removed}</span>
                                )}
                              </span>
                            )}
                            {child.action && actionTag[child.action] && (
                              <span className={`lumina-folder-tree-action-badge action-${child.action}d`}>
                                {actionTag[child.action]}
                              </span>
                            )}
                            {child.isActive && isStreaming ? (
                              <span className="thinking-dot-pulse" style={{ width: 5, height: 5 }} />
                            ) : (
                              <Check size={11} style={{ color: '#4ade80', opacity: 0.75 }} />
                            )}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}

          {/* Root files */}
          {treeNodes.rootItems.map((item: any, rIdx: number) => {
            const isFolder = item.type === 'folder'
            const canOpen = !isFolder && !item.isActive && item.action !== 'delete'

            return (
              <div
                key={`root-${rIdx}`}
                className={`lumina-folder-tree-line is-interactive${
                  canOpen ? ' is-clickable-row' : ''
                }`}
                onClick={() => canOpen && openNoteInEditor(item.target)}
              >
                <span className="lumina-folder-tree-line-left">
                  <span className="lumina-folder-tree-node-item">
                    {item.action === 'rename' ? (
                      <RefreshCw size={11} className="lumina-folder-tree-file-icon" />
                    ) : item.action === 'delete' ? (
                      <Trash2 size={11} style={{ color: '#f87171', flexShrink: 0 }} />
                    ) : isFolder ? (
                      <Folder size={11} className="lumina-folder-tree-folder-icon" />
                    ) : (
                      <span className="lumina-folder-tree-file-icon-wrap">
                        {getEntityIconForTarget(item.target, 11)}
                      </span>
                    )}
                    <span
                      className={`lumina-folder-tree-label ${
                        isFolder ? 'is-folder' : `is-file ${canOpen ? 'is-clickable' : ''}`
                      }`}
                      title={canOpen ? `Click to open ${item.target} in editor` : undefined}
                    >
                      {item.isActive && isStreaming
                        ? `Drafting '${item.target}'...`
                        : isFolder
                          ? String(item.target || '').replace(/\/+$/, '')
                          : item.target}
                    </span>
                  </span>
                </span>
                <span className="lumina-folder-tree-line-meta">
                  {(item.added > 0 || item.removed > 0) && (
                    <span className="lumina-folder-tree-diff">
                      {item.added > 0 && (
                        <span className="lumina-folder-tree-diff-added">+{item.added}</span>
                      )}
                      {item.removed > 0 && (
                        <span className="lumina-folder-tree-diff-removed">−{item.removed}</span>
                      )}
                    </span>
                  )}
                  {item.action && actionTag[item.action] && (
                    <span className={`lumina-folder-tree-action-badge action-${item.action}d`}>
                      {actionTag[item.action]}
                    </span>
                  )}
                  {item.isActive && isStreaming ? (
                    <span className="thinking-dot-pulse" style={{ width: 5, height: 5 }} />
                  ) : (
                    <Check size={11} style={{ color: '#4ade80', opacity: 0.75 }} />
                  )}
                </span>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
})

export const LuminaActivityCard = ActivityCard
export default ActivityCard
