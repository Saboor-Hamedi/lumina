/**
 * Project Structure Standard: features/Explorer/sections/ImageCard.tsx
 * Viewport-lazy `ImageThumb` (IntersectionObserver) and `@dnd-kit/sortable` `SortableImageCard`
 * with Apple Photos-style corner selection circle (click to multi-select without inserting,
 * Ctrl/Cmd+Click toggle, Shift+Click range select).
 */
import React, { useEffect, useRef, useState } from 'react'
import { Check, Copy, Eye, Image as ImageIcon, Play, Trash2 } from 'lucide-react'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { getCachedAssetUrl, resolveLocalAssetUrl } from '../../media/hooks/imageExtension'
import { VIDEO_EXT_RE, type WorkspaceImageItem } from '../utils/imageCollections'

export const ImageThumb: React.FC<{ relPath: string; onPlayVideo?: () => void }> = React.memo(
  ({ relPath, onPlayVideo }) => {
  const [src, setSrc] = useState<string | null>(() => getCachedAssetUrl(relPath) || null)
  const hostRef = useRef<HTMLSpanElement | null>(null)

  useEffect(() => {
    const cached = getCachedAssetUrl(relPath)
    if (cached) {
      if (src !== cached) setSrc(cached)
      return
    }
    const el = hostRef.current
    if (!el || typeof IntersectionObserver === 'undefined') {
      let active = true
      void resolveLocalAssetUrl(relPath)
        .then((resolved) => {
          if (active && resolved) setSrc(resolved)
        })
        .catch(() => {})
      return () => {
        active = false
      }
    }

    let active = true
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return
        observer.disconnect()
        void resolveLocalAssetUrl(relPath)
          .then((resolved) => {
            if (active && resolved) setSrc(resolved)
          })
          .catch(() => {})
      },
      { rootMargin: '240px' }
    )
    observer.observe(el)
    return () => {
      active = false
      observer.disconnect()
    }
  }, [relPath, src])

  if (!src) {
    return (
      <span ref={hostRef} className="explorer-image-thumb-fallback" aria-hidden="true">
        <ImageIcon size={12} />
      </span>
    )
  }

  const isVideo = VIDEO_EXT_RE.test(relPath)
  const isGif = /\.gif$/i.test(relPath)

  if (isVideo) {
    return (
      <>
        <video
          src={src}
          muted
          preload="metadata"
          playsInline
          draggable={false}
          className="explorer-image-thumb"
        />
        {onPlayVideo ? (
          <button
            type="button"
            className="explorer-video-play-pill"
            data-lumina-tooltip="Play video"
            aria-label="Play video"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation()
              onPlayVideo()
            }}
          >
            <Play size={11} fill="currentColor" strokeWidth={0} />
          </button>
        ) : (
          <span className="explorer-media-kind-badge" aria-hidden="true">
            ▶
          </span>
        )}
      </>
    )
  }

  return (
    <>
      <img
        src={src}
        alt=""
        loading="eager"
        decoding="sync"
        draggable={false}
        onDragStart={(e) => e.preventDefault()}
        onError={() => {
          void resolveLocalAssetUrl(relPath).then((fresh) => {
            if (fresh && fresh !== src) setSrc(fresh)
          })
        }}
        className="explorer-image-thumb"
      />
      {isGif && (
        <span className="explorer-media-kind-badge" aria-hidden="true">
          GIF
        </span>
      )}
    </>
  )
})
ImageThumb.displayName = 'ImageThumb'

export interface SortableImageCardProps {
  item: WorkspaceImageItem
  displayName?: string
  index: number
  isSelected: boolean
  isMultiSelectActive: boolean
  isRenaming?: boolean
  onCardClick: (e: React.MouseEvent, item: WorkspaceImageItem, index: number) => void
  onToggleSelect: (e: React.MouseEvent, item: WorkspaceImageItem, index: number) => void
  onOpenLightbox: (index: number) => void
  onCommitRename?: (relPath: string, newName: string) => void
  onCancelRename?: () => void
  onCopyMarkdown: (e: React.MouseEvent, item: WorkspaceImageItem) => void
  onDeleteAsset: (e: React.MouseEvent, item: WorkspaceImageItem) => void
  onContextMenu: (e: React.MouseEvent, item: WorkspaceImageItem, index: number) => void
}

export const SortableImageCard: React.FC<SortableImageCardProps> = React.memo(
  ({
    item,
    displayName,
    index,
    isSelected,
    isMultiSelectActive,
    isRenaming = false,
    onCardClick,
    onToggleSelect,
    onOpenLightbox,
    onCommitRename,
    onCancelRename,
    onCopyMarkdown,
    onDeleteAsset,
    onContextMenu
  }) => {
    const label = (displayName || item.alt || item.name).trim()
    const [draft, setDraft] = useState(label)
    const renameInputRef = useRef<HTMLInputElement | null>(null)
    useEffect(() => {
      if (isRenaming) {
        setDraft(label)
        requestAnimationFrame(() => {
          renameInputRef.current?.focus()
          renameInputRef.current?.select()
        })
      }
    }, [isRenaming, label])
    const {
      attributes,
      listeners,
      setNodeRef,
      transform,
      transition,
      isDragging
    } = useSortable({ id: item.relPath })

    const wasDraggingRef = useRef(false)
    useEffect(() => {
      if (isDragging) wasDraggingRef.current = true
    }, [isDragging])

    const style: React.CSSProperties = {
      transform: CSS.Transform.toString(transform),
      transition: transition || 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)'
    }

    return (
      <div
        ref={setNodeRef}
        style={style}
        className={`explorer-image-card ${isDragging ? 'is-placeholder' : ''} ${isSelected && !isDragging ? 'is-selected' : ''} ${isMultiSelectActive ? 'is-multiselect-mode' : ''}`}
        data-lumina-tooltip={isDragging || isRenaming ? undefined : label}
        aria-label={label}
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
          onCardClick(e, item, index)
        }}
        onContextMenu={(e) => {
          e.preventDefault()
          e.stopPropagation()
          onContextMenu(e, item, index)
        }}
      >
        <div className="explorer-image-card-media">
          <ImageThumb
            relPath={item.relPath}
            onPlayVideo={VIDEO_EXT_RE.test(item.relPath) ? () => onOpenLightbox(index) : undefined}
          />

          {!isDragging && (
            <button
              type="button"
              className={`explorer-image-select-check ${isSelected ? 'is-checked' : ''}`}
              aria-label={isSelected ? 'Deselect image' : 'Select image'}
              data-lumina-tooltip={isSelected ? 'Deselect' : 'Select (Ctrl/Shift+Click)'}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation()
                onToggleSelect(e, item, index)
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
                className="explorer-image-card-btn"
                data-lumina-tooltip={VIDEO_EXT_RE.test(item.relPath) ? 'Play video' : 'Preview image'}
                aria-label={VIDEO_EXT_RE.test(item.relPath) ? 'Play video' : 'Preview image'}
                onClick={(e) => {
                  e.stopPropagation()
                  onOpenLightbox(index)
                }}
              >
                {VIDEO_EXT_RE.test(item.relPath) ? <Play size={10} /> : <Eye size={10} />}
              </button>
              <button
                type="button"
                className="explorer-image-card-btn"
                data-lumina-tooltip="Copy Markdown"
                aria-label="Copy image Markdown"
                onClick={(e) => onCopyMarkdown(e, item)}
              >
                <Copy size={10} />
              </button>
              <button
                type="button"
                className="explorer-image-card-btn is-delete"
                data-lumina-tooltip="Delete from assets"
                aria-label="Delete image from assets"
                onClick={(e) => onDeleteAsset(e, item)}
              >
                <Trash2 size={10} />
              </button>
            </div>
          )}
        </div>
        {isRenaming && (
          <div
            style={{ padding: '4px' }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            <input
              ref={renameInputRef}
              type="text"
              className="explorer-album-rename-input"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation()
                if (e.key === 'Enter') {
                  e.preventDefault()
                  onCommitRename?.(item.relPath, draft)
                } else if (e.key === 'Escape') {
                  e.preventDefault()
                  onCancelRename?.()
                }
              }}
              onBlur={() => onCommitRename?.(item.relPath, draft)}
            />
          </div>
        )}
      </div>
    )
  }
)
SortableImageCard.displayName = 'SortableImageCard'
