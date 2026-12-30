import React, { useState, useCallback, useRef, useEffect } from 'react'
import { useDroppable, useDraggable } from '@dnd-kit/core'
import { ChevronRight, ChevronDown } from 'lucide-react'

/**
 * Option A: Soft solid 2-tone rounded folders (no wireframe outlines, no harsh yellow).
 */
const resolveFolderPalette = (name?: string, override?: string | null): { back: string; front: string; kind: 'default' | 'calendar' | 'code' | 'media' } => {
  if (override) return { back: override, front: override, kind: 'default' }
  const n = (name || '').toLowerCase().trim()
  if (/^(daily|calendar|journal|journals|diary|logs|agenda)$/.test(n)) {
    return { back: '#0891B2', front: '#22D3EE', kind: 'calendar' }
  }
  if (/^(src|code|lib|app|components|features|hooks|utils|modules|packages)$/.test(n)) {
    return { back: '#0284C7', front: '#38BDF8', kind: 'code' }
  }
  if (/^(docs|doc|notes|wiki|guides|reading|books)$/.test(n)) {
    return { back: '#3B82F6', front: '#60A5FA', kind: 'default' }
  }
  if (/^(images|image|img|media|assets|icons|photos|gallery|videos)$/.test(n)) {
    return { back: '#7C3AED', front: '#A78BFA', kind: 'media' }
  }
  if (/^(data|db|database|store|stores|models|schema|sql|json)$/.test(n)) {
    return { back: '#0D9488', front: '#2DD4BF', kind: 'default' }
  }
  if (/^(test|tests|__tests__|specs|e2e)$/.test(n)) {
    return { back: '#059669', front: '#34D399', kind: 'default' }
  }
  if (/^(canvas|draw|diagrams|boards)$/.test(n)) {
    return { back: '#4F46E5', front: '#818CF8', kind: 'default' }
  }
  if (/^(pdf|pdfs|papers|research)$/.test(n)) {
    return { back: '#E11D48', front: '#FB7185', kind: 'default' }
  }
  return { back: '#475569', front: '#64748B', kind: 'default' }
}

const MaterialFolderIcon: React.FC<{ isOpen: boolean; color?: string | null; size?: number; name?: string }> = ({
  isOpen,
  color,
  size = 15,
  name
}) => {
  const { back, front, kind } = resolveFolderPalette(name, color)
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      style={{ display: 'block', flexShrink: 0 }}
      aria-hidden="true"
    >
      {/* Back tab */}
      <path
        d="M2 6.8A2.8 2.8 0 0 1 4.8 4h3.9a2.4 2.4 0 0 1 1.7.7l1 1a1.8 1.8 0 0 0 1.3.5h6.5A2.8 2.8 0 0 1 22 9v8.2a2.8 2.8 0 0 1-2.8 2.8H4.8A2.8 2.8 0 0 1 2 17.2V6.8Z"
        fill={back}
      />
      {/* Front flap (distinct 2-tone depth, slightly tilted open when expanded) */}
      {isOpen ? (
        <path
          d="M2.2 10.2h19.6a1.4 1.4 0 0 1 1.36 1.73l-1.36 5.6A3 3 0 0 1 18.88 20H5.12a3 3 0 0 1-2.92-2.47l-1.36-5.6A1.4 1.4 0 0 1 2.2 10.2Z"
          fill={front}
        />
      ) : (
        <path
          d="M2 9.4A1.6 1.6 0 0 1 3.6 7.8h16.8A1.6 1.6 0 0 1 22 9.4v7.8a2.8 2.8 0 0 1-2.8 2.8H4.8A2.8 2.8 0 0 1 2 17.2V9.4Z"
          fill={front}
        />
      )}
      {/* Subtle minimal category cut-out */}
      {kind === 'calendar' && (
        <>
          <circle cx="9" cy="14" r="1.1" fill="#FFFFFF" fillOpacity="0.88" />
          <circle cx="12" cy="14" r="1.1" fill="#FFFFFF" fillOpacity="0.88" />
          <circle cx="15" cy="14" r="1.1" fill="#FFFFFF" fillOpacity="0.6" />
        </>
      )}
      {kind === 'code' && (
        <path
          d="m10.1 12.1-2 1.9 2 1.9m3.8-3.8 2 1.9-2 1.9"
          fill="none"
          stroke="#FFFFFF"
          strokeOpacity="0.86"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {kind === 'media' && (
        <>
          <circle cx="9.6" cy="12.5" r="1.1" fill="#FFFFFF" fillOpacity="0.85" />
          <path
            d="m7.6 16.4 2.7-2.4 2 1.8 1.6-1.4 2.5 2Z"
            fill="#FFFFFF"
            fillOpacity="0.72"
          />
        </>
      )}
    </svg>
  )
}
import ToolTip from '../../../components/atoms/ToolTip'
import { useWorkspaceStore } from '../../../core/store/workspaceStore'
import { countExplorerPerfRender } from '../utils/explorerPerf'

export interface DroppableFolderItemProps {
  item: {
    id: string
    name: string
    count?: number
    [key: string]: any
  }
  isExpanded: boolean
  onToggle: (id: string, e?: React.MouseEvent) => void
  onSelect?: (id: string, e?: React.MouseEvent) => void
  onContextMenu: (id: string, e: React.MouseEvent) => void
  folderColor?: string | null
  isRenaming?: boolean
  renameValue?: string
  setRenameValue?: (val: string) => void
  submitRename: (val: string) => void
  cancelRename: () => void
  isActive?: boolean
  searchQuery?: string
  isPinned?: boolean
  onTogglePin?: (id: string) => void
  isExternalOver?: boolean
  onExternalDragEnter?: (e: React.DragEvent) => void
  onExternalDragOver?: (e: React.DragEvent) => void
  onExternalDrop?: (e: React.DragEvent) => void
}

const DroppableFolderItemComponent: React.FC<DroppableFolderItemProps> = ({
  item,
  isExpanded,
  onToggle,
  onSelect,
  onContextMenu,
  folderColor,
  isRenaming,
  renameValue = '',
  submitRename,
  cancelRename,
  isActive,
  searchQuery,
  isExternalOver,
  onExternalDragEnter,
  onExternalDragOver,
  onExternalDrop
}) => {
  countExplorerPerfRender('FolderRow', item?.id)
  const { isOver, setNodeRef: setDroppableRef } = useDroppable({ id: `folder-${item.id}` })

  const getFolderTooltipContent = useCallback(() => {
    const allSnippets = (useWorkspaceStore.getState() as any).notes || []
    const targetFolderId = (item.id || '').replace(/\\/g, '/')
    const folderSnippets = allSnippets.filter((s: any) => {
      const sFolder = (s.folderId || '').replace(/\\/g, '/')
      return sFolder === targetFolderId || sFolder.startsWith(targetFolderId + '/')
    })
    const noteCount = folderSnippets.length
    const totalWords = folderSnippets.reduce((acc: number, s: any) => {
      const raw = s.code || s.content || s.body || ''
      return acc + (raw.trim() ? raw.trim().split(/\s+/).length : 0)
    }, 0)

    const previewList = folderSnippets.slice(0, 5)
    const remainingCount = noteCount - previewList.length

    return (
      <div className="tooltip-card-preview tooltip-folder-preview">
        <div className="tooltip-card-header">
          <span className="tooltip-card-title">{item.name}</span>
          <span className="tooltip-folder-badge">
            {noteCount} {noteCount === 1 ? 'Note' : 'Notes'}
          </span>
        </div>

        <div className="tooltip-folder-wordcount">
          {totalWords.toLocaleString()} {totalWords === 1 ? 'word' : 'words'} total
        </div>

        {previewList.length > 0 && (
          <div className="tooltip-folder-snippets">
            {previewList.map((snip: any) => (
              <div key={snip.id} className="tooltip-folder-snippet-row">
                <span className="tooltip-folder-snippet-dot" />
                <span className="tooltip-folder-snippet-name">{snip.title}</span>
              </div>
            ))}
            {remainingCount > 0 && (
              <div className="tooltip-folder-more">+{remainingCount} more notes...</div>
            )}
          </div>
        )}
      </div>
    )
  }, [item.id, item.name])

  const highlightText = (text: string, query?: string) => {
    if (!query || !text) return text
    const q = query.toLowerCase()
    const idx = text.toLowerCase().indexOf(q)
    if (idx === -1) return text
    return (
      <>
        {text.substring(0, idx)}
        <mark className="palette-match">{text.substring(idx, idx + query.length)}</mark>
        {text.substring(idx + query.length)}
      </>
    )
  }

  const {
    attributes,
    listeners,
    setNodeRef: setDraggableRef,
    isDragging
  } = useDraggable({
    id: `drag-folder-${item.id}`,
    data: {
      type: 'folder',
      item
    }
  })

  const wasDraggingRef = useRef(false)
  useEffect(() => {
    if (isDragging) {
      wasDraggingRef.current = true
    }
  }, [isDragging])

  return (
    <div
      ref={setDroppableRef}
      className="folder-tree-item"
      data-folder-id={item.id}
      style={{
        position: 'relative',
        opacity: isDragging ? 0.5 : 1
      }}
      onDragEnter={onExternalDragEnter}
      onDragOver={onExternalDragOver}
      onDrop={onExternalDrop}
    >
      <div
        ref={setDraggableRef}
        className={`folder-tree-main ${isOver || isExternalOver ? 'folder-over' : ''} ${isActive ? 'active' : ''}`}
        style={{
          cursor: 'pointer',
          userSelect: 'none'
        }}
        {...attributes}
        {...listeners}
        onClick={(e) => {
          if (wasDraggingRef.current) {
            wasDraggingRef.current = false
            return
          }
          if (e.button !== 0) return
          if (!isRenaming) {
            if (onSelect) {
              onSelect(item.id, e)
            }
            // A plain click on the folder row should behave like its chevron.
            // Modifier clicks remain selection-only for range/multi-select.
            if (!e.ctrlKey && !e.metaKey && !e.shiftKey) onToggle(item.id, e)
          }
        }}
        onDoubleClick={(e) => {
          if (e.button !== 0) return
          if (!isRenaming) onToggle(item.id, e)
        }}
        onContextMenu={(e) => {
          e.preventDefault()
          e.stopPropagation()
          onContextMenu(item.id, e)
        }}
      >
        <span
          className="folder-chevron-btn"
          onClick={(e) => {
            e.stopPropagation()
            if (!isRenaming) onToggle(item.id, e)
          }}
          title={isExpanded ? 'Collapse Folder' : 'Expand Folder'}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 16,
            height: 16,
            flexShrink: 0,
            cursor: 'pointer',
            borderRadius: '4px'
          }}
        >
          <ChevronRight
            size={12}
            className={`folder-chevron ${isExpanded ? 'expanded' : ''}`}
          />
        </span>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            color: folderColor || undefined,
            padding: '2px 0',
            flex: 1,
            minWidth: 0,
            overflow: 'hidden'
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 15, height: 15, flexShrink: 0 }}>
            <MaterialFolderIcon
              isOpen={isExpanded}
              color={folderColor}
              size={15}
              name={item.name}
            />
          </span>
          {isRenaming ? (
            <input
              autoFocus
              className="inline-create-input"
              defaultValue={renameValue}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  e.stopPropagation()
                  submitRename((e.target as HTMLInputElement).value)
                  ;(e.target as HTMLInputElement).blur()
                }
                if (e.key === 'Escape') {
                  e.preventDefault()
                  e.stopPropagation()
                  cancelRename()
                }
              }}
              onBlur={(e) => submitRename((e.target as HTMLInputElement).value)}
              onClick={(e) => e.stopPropagation()}
            />
          ) : (
            <ToolTip text={getFolderTooltipContent} disabled={isDragging} position="right" delay={100}>
              <span
                className="folder-name"
                style={{
                  flex: 1,
                  minWidth: 0,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  display: 'block'
                }}
              >
                {highlightText(item.name, searchQuery)}
              </span>
            </ToolTip>
          )}
        </div>
        <div className="item-meta-right">
          {!isExpanded && !isRenaming && item.count !== undefined && item.count > 0 && (
            <span className="folder-item-count">
              {item.count}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

function areFolderPropsEqual(
  prev: Readonly<DroppableFolderItemProps>,
  next: Readonly<DroppableFolderItemProps>
): boolean {
  return (
    prev.item.id === next.item.id &&
    prev.item.name === next.item.name &&
    prev.item.count === next.item.count &&
    prev.isExpanded === next.isExpanded &&
    prev.isActive === next.isActive &&
    prev.searchQuery === next.searchQuery &&
    prev.folderColor === next.folderColor &&
    prev.isRenaming === next.isRenaming &&
    prev.renameValue === next.renameValue &&
    prev.isPinned === next.isPinned &&
    prev.isExternalOver === next.isExternalOver
  )
}

export const DroppableFolderItem = React.memo(DroppableFolderItemComponent, areFolderPropsEqual)

DroppableFolderItem.displayName = 'DroppableFolderItem'

export default DroppableFolderItem
