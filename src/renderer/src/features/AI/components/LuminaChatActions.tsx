import React, { useState, useMemo } from 'react'
import {
  Copy,
  Check,
  ThumbsUp,
  ThumbsDown,
  ChevronDown,
  ChevronRight,
  Layers,
  Folder,
  RotateCcw
} from 'lucide-react'
import type { ChatMessage, WorkspaceReviewChange } from '../types/ai.types'
import { useAIStore } from '../tools/lumina'
import { getEntityIconForTarget } from './LuminaEntityMention'
import '../css/folderTree.css'

export interface ChatActionsProps {
  msg: ChatMessage
  index: number
  onCopy: (content: string) => void
  onRate: (index: number, rating: 'up' | 'down') => void
}

/**
 * ChatActions renders action buttons (copy response, rate thumbs up/down, message timestamp,
 * and interactive Workspace Changes folder/file tree with 1-click Open and Undo) beneath completed assistant responses.
 */
export const ChatActions: React.FC<ChatActionsProps> = ({
  msg,
  index,
  onCopy,
  onRate
}) => {
  const [copied, setCopied] = useState<boolean>(false)
  const initialReviewCount = Array.isArray(msg.reviewChanges) ? msg.reviewChanges.length : 0
  const [isReviewExpanded, setIsReviewExpanded] = useState<boolean>(initialReviewCount > 0 && initialReviewCount <= 5)
  const [revertedPaths, setRevertedPaths] = useState<Record<string, boolean>>({})
  const precedingUserTimestamp = useAIStore((state) => {
    const preceding = state.chatMessages[index - 1]
    return preceding?.role === 'user' ? preceding.timestamp : undefined
  })

  const handleCopyClick = () => {
    onCopy(msg.content)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const handleOpenChange = async (change: WorkspaceReviewChange) => {
    if (change.action === 'folder' || change.action === 'deleted') return
    try {
      const { useWorkspaceStore } = await import('../../../core/store/workspaceStore')
      const vs = (useWorkspaceStore as any).getState()
      const notes: any[] = vs.notes || vs.snippets || []
      const target =
        (change.noteId && notes.find((n) => n.id === change.noteId)) ||
        notes.find((n) => {
          const fullPath = [n.folderId, n.title].filter(Boolean).join('/').toLowerCase()
          return (
            fullPath === change.path.toLowerCase() ||
            String(n.title || '').toLowerCase() === (change.title || change.path).toLowerCase()
          )
        })
      if (target && vs.selectNote) {
        vs.selectNote(target.id)
      } else if (target && vs.setSelectedNote) {
        vs.setSelectedNote(target)
      }
    } catch (_) {}
  }

  const handleUndoChange = async (e: React.MouseEvent, change: WorkspaceReviewChange) => {
    e.stopPropagation()
    if (revertedPaths[change.path]) return
    try {
      const { useWorkspaceStore } = await import('../../../core/store/workspaceStore')
      const vs = (useWorkspaceStore as any).getState()
      const notes: any[] = vs.notes || vs.snippets || []
      const target =
        (change.noteId && notes.find((n) => n.id === change.noteId)) ||
        notes.find((n) => {
          const fullPath = [n.folderId, n.title].filter(Boolean).join('/').toLowerCase()
          return (
            fullPath === change.path.toLowerCase() ||
            String(n.title || '').toLowerCase() === (change.title || change.path).toLowerCase()
          )
        })

      if (change.action === 'deleted' && change.previousContent !== undefined) {
        const saveAction = vs.saveNote || vs.saveSnippet
        if (saveAction) {
          const fileName = change.title || change.path.split('/').pop() || 'Restored Note'
          const folderId =
            change.folderId ??
            (change.path.includes('/') ? change.path.slice(0, change.path.lastIndexOf('/')) : '')
          await saveAction({
            id: change.noteId || crypto.randomUUID(),
            title: fileName,
            folderId,
            code: change.previousContent,
            language: 'markdown',
            timestamp: Date.now()
          })
          setRevertedPaths((prev) => ({ ...prev, [change.path]: true }))
        }
      } else if (change.previousContent !== undefined && target) {
        const saveAction = vs.saveNote || vs.saveSnippet
        if (saveAction) {
          const restored = await saveAction({ ...target, code: change.previousContent })
          if (vs.selectedNote?.id === target.id && vs.setSelectedNote) {
            vs.setSelectedNote(restored || { ...target, code: change.previousContent })
          }
          setRevertedPaths((prev) => ({ ...prev, [change.path]: true }))
        }
      } else if (change.action === 'created' && target && vs.deleteNote) {
        await vs.deleteNote(target.id, true)
        setRevertedPaths((prev) => ({ ...prev, [change.path]: true }))
      }
    } catch (_) {}
  }

  const timeStr = msg?.timestamp
    ? new Date(msg.timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : ''
  const reviewChanges = Array.isArray(msg.reviewChanges) ? msg.reviewChanges : []
  const isDirectBadgeResponse = /<lumina-(?:health|audit|index)>/i.test(msg.content || '')
  const responseDuration = typeof msg.responseTimeMs === 'number'
    ? msg.responseTimeMs
    : isDirectBadgeResponse && msg.timestamp && precedingUserTimestamp
      ? Math.max(0, msg.timestamp - precedingUserTimestamp)
      : undefined
  const addedWords = reviewChanges.reduce((total, change) => total + (Number(change.addedWords) || 0), 0)
  const removedWords = reviewChanges.reduce((total, change) => total + (Number(change.removedWords) || 0), 0)
  const formatCompactCount = (count: number) => {
    if (count >= 1000) {
      const k = count / 1000
      return `${k >= 10 ? Math.round(k) : k.toFixed(1).replace(/\.0$/, '')}k`
    }
    return String(count)
  }

  const formatDuration = (duration?: number) => {
    if (!Number.isFinite(duration) || duration! < 0) return ''
    if (duration! < 1000) return `${Math.round(duration!)}ms`
    if (duration! < 60_000) return `${(duration! / 1000).toFixed(duration! < 10_000 ? 1 : 0)}s`
    const minutes = Math.floor(duration! / 60_000)
    const seconds = Math.floor((duration! % 60_000) / 1000)
    return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`
  }

  const actionLabel: Record<string, string> = {
    created: 'New',
    updated: 'Edited',
    deleted: 'Removed',
    renamed: 'Renamed',
    moved: 'Moved',
    folder: 'Folder'
  }

  const hasDuration = typeof responseDuration === 'number'
  const hasReview = reviewChanges.length > 0

  // Group reviewChanges into a folder/file tree matching LuminaFolderTree
  const reviewTree = useMemo(() => {
    const folderMap = new Map<
      string,
      { folderPath: string; folderChange?: WorkspaceReviewChange; files: WorkspaceReviewChange[] }
    >()
    const rootFiles: WorkspaceReviewChange[] = []

    for (const change of reviewChanges) {
      const cleanPath = String(change.path || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
      if (change.action === 'folder') {
        if (!folderMap.has(cleanPath)) {
          folderMap.set(cleanPath, { folderPath: cleanPath, folderChange: change, files: [] })
        } else {
          folderMap.get(cleanPath)!.folderChange = change
        }
        continue
      }

      const folderPath =
        change.folderId !== undefined
          ? String(change.folderId || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
          : cleanPath.includes('/')
            ? cleanPath.slice(0, cleanPath.lastIndexOf('/'))
            : ''

      if (folderPath) {
        if (!folderMap.has(folderPath)) {
          folderMap.set(folderPath, { folderPath, files: [] })
        }
        folderMap.get(folderPath)!.files.push(change)
      } else {
        rootFiles.push(change)
      }
    }

    return {
      folderGroups: Array.from(folderMap.values()),
      rootFiles
    }
  }, [reviewChanges])

  const folderCount = reviewTree.folderGroups.length
  const fileCount =
    reviewTree.rootFiles.length +
    reviewTree.folderGroups.reduce((sum, g) => sum + g.files.length, 0)

  const renderFileActionMeta = (change: WorkspaceReviewChange) => {
    const canUndo =
      change.previousContent !== undefined ||
      (change.action === 'created' && Boolean(change.noteId || change.title || change.path))
    const isReverted = Boolean(revertedPaths[change.path])
    const diffTooltip = [
      change.addedWords > 0 ? `+${change.addedWords} words` : '',
      change.removedWords > 0 ? `−${change.removedWords} words` : ''
    ]
      .filter(Boolean)
      .join(', ')

    return (
      <span className="lumina-folder-tree-line-meta">
        {(change.addedWords > 0 || change.removedWords > 0) && (
          <span className="lumina-folder-tree-diff" title={diffTooltip}>
            {change.addedWords > 0 && (
              <span className="lumina-folder-tree-diff-added">+{formatCompactCount(change.addedWords)}</span>
            )}
            {change.removedWords > 0 && (
              <span className="lumina-folder-tree-diff-removed">−{formatCompactCount(change.removedWords)}</span>
            )}
          </span>
        )}
        <span className={`lumina-folder-tree-action-badge action-${isReverted ? 'reverted' : change.action}`}>
          {isReverted ? 'Undone' : actionLabel[change.action] || 'Edited'}
        </span>
        {canUndo && (
          <button
            type="button"
            className="lumina-folder-tree-undo-btn"
            onClick={(e) => handleUndoChange(e, change)}
            disabled={isReverted}
            aria-label={isReverted ? 'Change reverted' : `Undo ${change.title || change.path}`}
            title={
              isReverted
                ? 'Change reverted'
                : `Undo ${(actionLabel[change.action] || 'change').toLowerCase()}`
            }
          >
            <RotateCcw size={10} />
            <span className="lumina-folder-tree-undo-label">{isReverted ? 'Undone' : 'Undo'}</span>
          </button>
        )}
      </span>
    )
  }

  const diffSummaryTooltip = [
    addedWords > 0 ? `${addedWords.toLocaleString()} words added` : '',
    removedWords > 0 ? `${removedWords.toLocaleString()} words removed` : ''
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <div className="chat-response-actions">
      {hasReview && (
        <div
          className={`lumina-folder-tree-card ${
            isReviewExpanded ? 'is-expanded' : 'is-collapsed'
          }`}
        >
          <button
            type="button"
            className="lumina-folder-tree-header"
            onClick={() => setIsReviewExpanded((prev) => !prev)}
            aria-expanded={isReviewExpanded}
          >
            <div className="lumina-folder-tree-title-group">
              <Layers size={12} className="lumina-folder-tree-icon" />
              <span className="lumina-folder-tree-main-title">Changes</span>
              <span className="lumina-folder-tree-stats">
                {folderCount > 0 && (
                  <span className="lumina-folder-tree-stat-folders">
                    {folderCount} {folderCount === 1 ? 'folder' : 'folders'}
                    {fileCount > 0 && <span className="lumina-folder-tree-sep">·</span>}
                  </span>
                )}
                {fileCount > 0 && (
                  <span className="lumina-folder-tree-stat-files">
                    {fileCount} {fileCount === 1 ? 'file' : 'files'}
                  </span>
                )}
              </span>
            </div>

            <div className="lumina-folder-tree-controls">
              {(addedWords > 0 || removedWords > 0) && (
                <span className="lumina-folder-tree-header-diff" title={diffSummaryTooltip}>
                  {addedWords > 0 && (
                    <span className="lumina-folder-tree-diff-added">+{formatCompactCount(addedWords)}</span>
                  )}
                  {removedWords > 0 && (
                    <span className="lumina-folder-tree-diff-removed">−{formatCompactCount(removedWords)}</span>
                  )}
                </span>
              )}
              {hasDuration && (
                <span className="lumina-folder-tree-duration">{formatDuration(responseDuration)}</span>
              )}
              <span className="lumina-folder-tree-chevron" aria-hidden="true">
                {isReviewExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              </span>
            </div>
          </button>

          {isReviewExpanded && (
            <div className="lumina-folder-tree-body seamless-scrollbar">
              {reviewTree.folderGroups.map((group, gIdx) => (
                <div
                  key={`rev-folder-${group.folderPath}-${gIdx}`}
                  className="lumina-folder-tree-group"
                >
                  <div className="lumina-folder-tree-line is-folder-row">
                    <span className="lumina-folder-tree-line-left">
                      <span className="lumina-folder-tree-node-item is-folder-item">
                        <Folder size={11} className="lumina-folder-tree-folder-icon" />
                        <span className="lumina-folder-tree-label is-folder" title={group.folderPath}>
                          {group.folderPath}
                        </span>
                      </span>
                    </span>
                    <span className="lumina-folder-tree-line-meta">
                      {group.files.length > 0 && (
                        <span className="lumina-folder-tree-folder-count">{group.files.length}</span>
                      )}
                      {group.folderChange && group.files.length === 0 && (
                        <span className="lumina-folder-tree-action-badge action-created">New</span>
                      )}
                    </span>
                  </div>

                  {group.files.length > 0 && (
                    <div className="lumina-folder-tree-children">
                      {group.files.map((change, fIdx) => {
                        const canOpen = change.action !== 'deleted'
                        const fileLabel =
                          change.title || change.path.split('/').pop() || change.path

                        return (
                          <div
                            key={`rev-file-${change.path}-${fIdx}`}
                            className={`lumina-folder-tree-line is-interactive is-child-row${
                              canOpen ? ' is-clickable-row' : ''
                            }`}
                            onClick={() => canOpen && handleOpenChange(change)}
                          >
                            <span className="lumina-folder-tree-line-left">
                              <span className="lumina-folder-tree-node-item">
                                <span className="lumina-folder-tree-file-icon-wrap">
                                  {getEntityIconForTarget(change.path, 11)}
                                </span>
                                <span
                                  className={`lumina-folder-tree-label is-file ${
                                    canOpen ? 'is-clickable' : ''
                                  }`}
                                  title={canOpen ? `Open ${change.path}` : change.path}
                                >
                                  {fileLabel}
                                </span>
                              </span>
                            </span>
                            {renderFileActionMeta(change)}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              ))}

              {reviewTree.rootFiles.map((change, rIdx) => {
                const canOpen = change.action !== 'deleted'
                const fileLabel = change.title || change.path

                return (
                  <div
                    key={`rev-root-${change.path}-${rIdx}`}
                    className={`lumina-folder-tree-line is-interactive${
                      canOpen ? ' is-clickable-row' : ''
                    }`}
                    onClick={() => canOpen && handleOpenChange(change)}
                  >
                    <span className="lumina-folder-tree-line-left">
                      <span className="lumina-folder-tree-node-item">
                        <span className="lumina-folder-tree-file-icon-wrap">
                          {getEntityIconForTarget(change.path, 11)}
                        </span>
                        <span
                          className={`lumina-folder-tree-label is-file ${
                            canOpen ? 'is-clickable' : ''
                          }`}
                          title={canOpen ? `Open ${change.path}` : change.path}
                        >
                          {fileLabel}
                        </span>
                      </span>
                    </span>
                    {renderFileActionMeta(change)}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}
      <div className="chat-response-footer">
        <div className="chat-action-buttons">
          <button
            type="button"
            className="chat-action-copy-btn"
            onClick={handleCopyClick}
            data-lumina-tooltip={copied ? 'Copied' : 'Copy'}
            aria-label={copied ? 'Copied' : 'Copy response'}
            style={copied ? { color: '#4ade80' } : undefined}
          >
            {copied ? <Check size={12} /> : <Copy size={12} />}
          </button>
          <button
            type="button"
            className={msg.rating === 'up' ? 'active' : ''}
            onClick={() => onRate(index, 'up')}
            data-lumina-tooltip="Helpful"
            aria-label="Helpful"
          >
            <ThumbsUp size={12} />
          </button>
          <button
            type="button"
            className={msg.rating === 'down' ? 'active' : ''}
            onClick={() => onRate(index, 'down')}
            data-lumina-tooltip="Not helpful"
            aria-label="Not helpful"
          >
            <ThumbsDown size={12} />
          </button>
        </div>
        <div className="chat-response-meta">
          {timeStr && (
            <span
              className="chat-response-time"
              data-lumina-tooltip={msg.timestamp ? new Date(msg.timestamp).toLocaleString() : undefined}
            >
              {timeStr}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

export const LuminaChatActions = ChatActions
export default ChatActions
