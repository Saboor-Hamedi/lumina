/**
 * Project Structure Standard: features/Explorer/sections/AlbumCard.tsx
 * Apple Photos / Eagle-inspired visual Album Card with dynamic 1/2/4-tile thumbnail collage,
 * drag-onto-album drop target, inline rename, and inline "New Album" creation card.
 */
import React, { useEffect, useRef, useState } from 'react'
import { Folder } from 'lucide-react'
import { useI18n } from '../../../core/i18n'
import { ImageThumb } from './ImageCard'

export interface AlbumCardProps {
  name: string
  previewPaths: string[]
  count: number
  isRenaming?: boolean
  onOpen: (name: string) => void
  onCommitRename?: (oldName: string, newName: string) => void
  onCancelRename?: () => void
  onContextMenu: (e: React.MouseEvent, name: string) => void
}

export const AlbumCard: React.FC<AlbumCardProps> = React.memo(
  ({
    name,
    previewPaths,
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

    const tiles = previewPaths.slice(0, 4)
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
        data-image-album-drop={name}
        data-lumina-tooltip={`${name} (${count})`}
        aria-label={`Album ${name}, ${count} items`}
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
            tiles.map((relPath) => (
              <div key={relPath} className="explorer-album-collage-cell">
                <ImageThumb relPath={relPath} />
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
AlbumCard.displayName = 'AlbumCard'

export interface NewAlbumCardProps {
  onCreate: (name: string) => void
  onCancel: () => void
}

export const NewAlbumCard: React.FC<NewAlbumCardProps> = ({ onCreate, onCancel }) => {
  const { t } = useI18n()
  const [name, setName] = useState('')
  const submittedRef = useRef(false)

  const commit = () => {
    if (submittedRef.current) return
    submittedRef.current = true
    const trimmed = name.trim()
    if (trimmed) onCreate(trimmed)
    else onCancel()
  }

  return (
    <div className="explorer-album-card is-creating" onClick={(e) => e.stopPropagation()}>
      <div className="explorer-album-collage is-empty">
        <span className="explorer-album-empty-icon" aria-hidden="true">
          <Folder size={18} strokeWidth={1.6} />
        </span>
      </div>
      <div className="explorer-album-meta">
        <input
          type="text"
          autoFocus
          className="explorer-album-rename-input"
          placeholder={t('explorer.albumNamePlaceholder')}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Enter') {
              e.preventDefault()
              commit()
            } else if (e.key === 'Escape') {
              e.preventDefault()
              submittedRef.current = true
              onCancel()
            }
          }}
          onBlur={commit}
        />
      </div>
    </div>
  )
}
