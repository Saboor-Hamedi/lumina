/**
 * Project Structure Standard: features/Explorer/sections/ImagesBulkBar.tsx
 * Floating bottom bulk-action bar shown whenever 1+ images are multi-selected.
 * Includes a crisp "Move to Album" popover (move into any existing album, move out to root,
 * or create a brand-new album from the selected images in one step), Select All, Insert, and Delete.
 */
import React, { useEffect, useRef, useState } from 'react'
import { CheckSquare, Folder, FolderInput, FolderPlus, Plus, Trash2, X } from 'lucide-react'

export interface ImagesBulkBarProps {
  selectedCount: number
  totalVisibleCount: number
  albumNames: string[]
  albumCounts?: Record<string, number>
  activeAlbum: string | null
  insertLabel?: string
  onSelectAll: () => void
  onMoveToAlbum: (albumName: string) => void
  onCreateAlbumAndMove: (albumName: string) => void
  onMoveOutToRoot: () => void
  onInsertAll: () => void
  onDeleteAll: () => void
  onClear: () => void
}

export const ImagesBulkBar: React.FC<ImagesBulkBarProps> = ({
  selectedCount,
  totalVisibleCount,
  albumNames,
  albumCounts,
  activeAlbum,
  insertLabel = 'Insert into Note',
  onSelectAll,
  onMoveToAlbum,
  onCreateAlbumAndMove,
  onMoveOutToRoot,
  onInsertAll,
  onDeleteAll,
  onClear
}) => {
  const [menuOpen, setMenuOpen] = useState(false)
  const [creatingNew, setCreatingNew] = useState(false)
  const [newName, setNewName] = useState('')
  const wrapRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!menuOpen) return
    const onDocDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setMenuOpen(false)
        setCreatingNew(false)
        setNewName('')
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false)
        setCreatingNew(false)
      }
    }
    document.addEventListener('mousedown', onDocDown)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDocDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [menuOpen])

  const commitNewAlbum = () => {
    const trimmed = newName.trim()
    if (trimmed) {
      onCreateAlbumAndMove(trimmed)
      setMenuOpen(false)
      setCreatingNew(false)
      setNewName('')
    }
  }

  return (
    <div
      ref={wrapRef}
      className="explorer-images-bulk-bar"
      onClick={(e) => e.stopPropagation()}
    >
      {menuOpen && (
        <div className="explorer-bulk-album-popover" role="menu">
          <div className="explorer-bulk-popover-title">
            Move {selectedCount} {selectedCount === 1 ? 'item' : 'items'} to…
          </div>

          <div className="explorer-bulk-popover-list">
            {albumNames
              .filter((n) => n !== activeAlbum)
              .map((name) => (
                <button
                  key={name}
                  type="button"
                  className="explorer-bulk-popover-item"
                  onClick={() => {
                    onMoveToAlbum(name)
                    setMenuOpen(false)
                  }}
                >
                  <Folder size={12} />
                  <span className="explorer-bulk-popover-item-name">{name}</span>
                  {albumCounts && typeof albumCounts[name] === 'number' && (
                    <span className="explorer-bulk-popover-item-count">{albumCounts[name]}</span>
                  )}
                </button>
              ))}

            {activeAlbum && (
              <button
                type="button"
                className="explorer-bulk-popover-item"
                onClick={() => {
                  onMoveOutToRoot()
                  setMenuOpen(false)
                }}
              >
                <X size={12} />
                <span>Remove from &ldquo;{activeAlbum}&rdquo;</span>
              </button>
            )}
          </div>

          <div className="explorer-bulk-popover-divider" />

          {creatingNew ? (
            <div className="explorer-bulk-popover-create">
              <input
                type="text"
                autoFocus
                className="explorer-album-rename-input"
                placeholder="New album name…"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  e.stopPropagation()
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    commitNewAlbum()
                  } else if (e.key === 'Escape') {
                    setCreatingNew(false)
                    setNewName('')
                  }
                }}
              />
              <button
                type="button"
                className="explorer-bulk-popover-create-btn"
                onClick={commitNewAlbum}
              >
                Move
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="explorer-bulk-popover-item is-accent"
              onClick={() => setCreatingNew(true)}
            >
              <FolderPlus size={12} />
              <span>New album from selection…</span>
            </button>
          )}
        </div>
      )}

      <div className="explorer-images-bulk-left">
        <span className="explorer-images-bulk-count">{selectedCount}</span>
        {selectedCount < totalVisibleCount && (
          <button
            type="button"
            className="explorer-images-bulk-link"
            data-lumina-tooltip="Select all in current view"
            onClick={onSelectAll}
          >
            <CheckSquare size={11} />
            <span>All</span>
          </button>
        )}
      </div>

      <div className="explorer-images-bulk-actions">
        <button
          type="button"
          className={`explorer-images-bulk-btn is-primary ${menuOpen ? 'is-active' : ''}`}
          data-lumina-tooltip="Move selected to an album"
          onClick={() => setMenuOpen((v) => !v)}
        >
          <FolderInput size={11} />
          <span>Move</span>
        </button>
        <button
          type="button"
          className="explorer-images-bulk-btn"
          data-lumina-tooltip={insertLabel}
          onClick={onInsertAll}
        >
          <Plus size={11} />
        </button>
        <button
          type="button"
          className="explorer-images-bulk-btn is-danger"
          data-lumina-tooltip="Delete selected permanently"
          onClick={onDeleteAll}
        >
          <Trash2 size={11} />
        </button>
        <button
          type="button"
          className="explorer-images-bulk-btn"
          data-lumina-tooltip="Clear selection (Esc)"
          onClick={onClear}
        >
          <X size={11} />
        </button>
      </div>
    </div>
  )
}
