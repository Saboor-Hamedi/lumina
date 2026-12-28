/**
 * Project Structure Standard: features/Explorer/sections/CanvasCard.tsx
 * Pure vector SVG live canvas drawing thumbnail (`CanvasThumb`), sortable Canvas card
 * (`SortableCanvasCard`), and visual 2x2 collage Canvas folder card (`CanvasAlbumCard`).
 */
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Folder, LayoutDashboard, Trash2 } from 'lucide-react'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import type { Snippet } from '../../../core/editor/types'
import { parseCanvasPreview } from '../utils/canvasThumbnail'
import { useCanvasPreview } from '../../canvas/canvasLivePreview'

export function getCanvasRelPath(snippet: Snippet): string {
  const anyS = snippet as Snippet & { relativePath?: string }
  if (anyS.relativePath) return String(anyS.relativePath).replace(/\\/g, '/').replace(/^\.\//, '')
  return (snippet.folderId ? `${snippet.folderId}/${snippet.fileName}` : snippet.fileName || '')
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
}

export function getCanvasRawContent(snippet: Snippet): string {
  const anyS = snippet as Snippet & { code?: string; content?: string }
  return anyS.code || anyS.content || ''
}

export const CanvasThumb: React.FC<{ content?: string; canvasId?: string; compact?: boolean }> = React.memo(
  ({ content, canvasId, compact = false }) => {
    const liveContent = useCanvasPreview(canvasId, content)
    const model = useMemo(() => parseCanvasPreview(liveContent), [liveContent])

    if (model.isEmpty) {
      return (
        <div className="explorer-canvas-thumb-stage is-empty" aria-hidden="true">
          <LayoutDashboard size={compact ? 13 : 18} strokeWidth={1.5} />
        </div>
      )
    }

    return (
      <div className="explorer-canvas-thumb-stage" aria-hidden="true">
        <svg
          className="explorer-canvas-thumb-svg"
          viewBox={model.viewBox}
          preserveAspectRatio="xMidYMid meet"
        >
          {model.primitives.map((p, idx) => {
            if (p.kind === 'path') {
              return (
                <g key={idx} opacity={p.opacity}>
                  <polyline
                    points={p.points}
                    fill="none"
                    stroke={p.stroke}
                    strokeWidth={p.strokeWidth}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeDasharray={p.dash}
                    vectorEffect="non-scaling-stroke"
                  />
                  {p.arrowEnd && (
                    <circle
                      cx={p.arrowEnd.x}
                      cy={p.arrowEnd.y}
                      r={Math.max(2.5, p.strokeWidth * 1.1)}
                      fill={p.stroke}
                    />
                  )}
                </g>
              )
            }
            if (p.kind === 'text') {
              return (
                <text
                  key={idx}
                  x={p.x}
                  y={p.y}
                  fill={p.color}
                  fontSize={p.fontSize}
                  opacity={p.opacity}
                  fontFamily="Inter, system-ui, sans-serif"
                  fontWeight={500}
                >
                  {p.text}
                </text>
              )
            }
            if (p.kind === 'ellipse') {
              return (
                <ellipse
                  key={idx}
                  cx={p.x + p.w / 2}
                  cy={p.y + p.h / 2}
                  rx={p.w / 2}
                  ry={p.h / 2}
                  fill={p.fill}
                  stroke={p.stroke}
                  strokeWidth={p.strokeWidth}
                  strokeDasharray={p.dash}
                  opacity={p.opacity}
                  vectorEffect="non-scaling-stroke"
                />
              )
            }
            if (p.kind === 'diamond') {
              const cx = p.x + p.w / 2
              const cy = p.y + p.h / 2
              const pts = `${cx},${p.y} ${p.x + p.w},${cy} ${cx},${p.y + p.h} ${p.x},${cy}`
              return (
                <polygon
                  key={idx}
                  points={pts}
                  fill={p.fill}
                  stroke={p.stroke}
                  strokeWidth={p.strokeWidth}
                  strokeDasharray={p.dash}
                  opacity={p.opacity}
                  vectorEffect="non-scaling-stroke"
                />
              )
            }
            return (
              <rect
                key={idx}
                x={p.x}
                y={p.y}
                width={p.w}
                height={p.h}
                rx={p.rx}
                fill={p.fill}
                stroke={p.stroke}
                strokeWidth={p.strokeWidth}
                strokeDasharray={p.dash}
                opacity={p.opacity}
                vectorEffect="non-scaling-stroke"
              />
            )
          })}
        </svg>
      </div>
    )
  }
)
CanvasThumb.displayName = 'CanvasThumb'

export interface SortableCanvasCardProps {
  snippet: Snippet
  relPath: string
  index: number
  isActiveOpen: boolean
  isSelected: boolean
  isMultiSelectActive: boolean
  onCardClick: (e: React.MouseEvent, snippet: Snippet, relPath: string, index: number) => void
  onToggleSelect: (e: React.MouseEvent, relPath: string, index: number) => void
  onDelete: (e: React.MouseEvent, snippet: Snippet) => void
  onContextMenu: (e: React.MouseEvent, snippet: Snippet, relPath: string) => void
}

export const SortableCanvasCard: React.FC<SortableCanvasCardProps> = React.memo(
  ({
    snippet,
    relPath,
    index,
    isActiveOpen,
    isSelected,
    isMultiSelectActive,
    onCardClick,
    onToggleSelect,
    onDelete,
    onContextMenu
  }) => {
    const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
      id: relPath
    })

    const wasDraggingRef = useRef(false)
    useEffect(() => {
      if (isDragging) wasDraggingRef.current = true
    }, [isDragging])

    const displayName = (snippet.title || snippet.fileName || 'Canvas').replace(/\.canvas$/i, '')

    const style: React.CSSProperties = {
      transform: CSS.Transform.toString(transform),
      transition: transition || 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)'
    }

    return (
      <div
        ref={setNodeRef}
        style={style}
        className={`explorer-canvas-card ${isDragging ? 'is-placeholder' : ''} ${isSelected && !isDragging ? 'is-selected' : ''} ${isActiveOpen ? 'is-open' : ''} ${isMultiSelectActive ? 'is-multiselect-mode' : ''}`}
        data-lumina-tooltip={isDragging ? undefined : displayName}
        aria-label={displayName}
        aria-selected={isSelected}
        {...attributes}
        {...listeners}
        onPointerDown={(e) => {
          e.stopPropagation()
          listeners?.onPointerDown?.(e)
        }}
        onClick={(e) => {
          e.stopPropagation()
          if (wasDraggingRef.current) {
            wasDraggingRef.current = false
            return
          }
          onCardClick(e, snippet, relPath, index)
        }}
        onContextMenu={(e) => {
          e.preventDefault()
          e.stopPropagation()
          onContextMenu(e, snippet, relPath)
        }}
      >
        <div className="explorer-canvas-card-media">
          <CanvasThumb canvasId={snippet.id} content={getCanvasRawContent(snippet)} />

          {!isDragging && (
            <button
              type="button"
              className={`explorer-image-select-check ${isSelected ? 'is-checked' : ''}`}
              aria-label={isSelected ? 'Deselect canvas' : 'Select canvas'}
              data-lumina-tooltip={isSelected ? 'Deselect' : 'Select (Ctrl/Shift+Click)'}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation()
                onToggleSelect(e, relPath, index)
              }}
            >
              {isSelected && <Check size={10} strokeWidth={3} />}
            </button>
          )}

          {!isDragging && (
            <div
              className="explorer-image-card-actions"
              onPointerDown={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                className="explorer-image-card-btn is-delete"
                data-lumina-tooltip="Delete canvas"
                aria-label="Delete canvas"
                onClick={(e) => onDelete(e, snippet)}
              >
                <Trash2 size={10} />
              </button>
            </div>
          )}
        </div>

        <div className="explorer-pdf-card-title">{displayName}</div>
      </div>
    )
  }
)
SortableCanvasCard.displayName = 'SortableCanvasCard'

export interface CanvasAlbumCardProps {
  name: string
  previewContents: Array<{ relPath: string; canvasId?: string; content?: string }>
  count: number
  isRenaming?: boolean
  onOpen: (name: string) => void
  onCommitRename?: (oldName: string, newName: string) => void
  onCancelRename?: () => void
  onContextMenu: (e: React.MouseEvent, name: string) => void
}

export const CanvasAlbumCard: React.FC<CanvasAlbumCardProps> = React.memo(
  ({
    name,
    previewContents,
    count,
    isRenaming = false,
    onOpen,
    onCommitRename,
    onCancelRename,
    onContextMenu
  }) => {
    const [draft, setDraft] = useState(name)
    const inputRef = useRef<HTMLInputElement | null>(null)

    useEffect(() => {
      if (isRenaming) {
        setDraft(name)
        requestAnimationFrame(() => {
          inputRef.current?.focus()
          inputRef.current?.select()
        })
      }
    }, [isRenaming, name])

    const tiles = previewContents.slice(0, 4)
    const layoutClass =
      tiles.length === 0
        ? 'is-empty'
        : tiles.length === 1
          ? 'is-single'
          : tiles.length === 2
            ? 'is-pair'
            : 'is-collage'

    return (
      <div
        role="button"
        tabIndex={0}
        className="explorer-album-card"
        data-canvas-album-drop={name}
        data-lumina-tooltip={`${name} (${count})`}
        aria-label={`Canvas folder ${name}, ${count} canvases`}
        onClick={(e) => {
          e.stopPropagation()
          if (!isRenaming) onOpen(name)
        }}
        onKeyDown={(e) => {
          if (!isRenaming && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault()
            onOpen(name)
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault()
          e.stopPropagation()
          onContextMenu(e, name)
        }}
      >
        <div className={`explorer-album-collage ${layoutClass}`}>
          {tiles.length === 0 ? (
            <span className="explorer-album-empty-icon" aria-hidden="true">
              <Folder size={18} strokeWidth={1.6} />
            </span>
          ) : (
            tiles.map((t) => (
              <div key={t.relPath} className="explorer-album-collage-cell">
                <CanvasThumb canvasId={t.canvasId} content={t.content} compact />
              </div>
            ))
          )}
        </div>

        <div className="explorer-album-meta">
          {isRenaming ? (
            <input
              ref={inputRef}
              type="text"
              className="explorer-album-rename-input"
              value={draft}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation()
                if (e.key === 'Enter') {
                  e.preventDefault()
                  onCommitRename?.(name, draft)
                } else if (e.key === 'Escape') {
                  e.preventDefault()
                  onCancelRename?.()
                }
              }}
              onBlur={() => onCommitRename?.(name, draft)}
            />
          ) : (
            <>
              <span className="explorer-album-name">{name}</span>
              <span className="explorer-album-count">{count}</span>
            </>
          )}
        </div>
      </div>
    )
  }
)
CanvasAlbumCard.displayName = 'CanvasAlbumCard'
