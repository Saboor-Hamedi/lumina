/**
 * Project Structure Standard: features/Explorer/sections/PdfCard.tsx
 * Viewport-lazy first-page PDF thumbnail renderer (`PdfThumb`), sortable PDF card
 * (`SortablePdfCard`), and visual PDF album card (`PdfAlbumCard`).
 */
import React, { useEffect, useRef, useState } from 'react'
import { Check, FileText, Folder, Trash2 } from 'lucide-react'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import type { Snippet } from '../../../core/editor/types'

const MAX_PDF_THUMB_CACHE = 24
const MAX_PDF_THUMB_BYTES = 25 * 1024 * 1024 // Skip inline thumbnail for >25 MB PDFs to keep RAM & FPS rock-solid
const pdfThumbBlobCache = new Map<string, string>()
const pdfThumbFailed = new Set<string>()
const pdfThumbPending = new Map<string, Promise<string | null>>()

export function getPdfRelPath(snippet: Snippet): string {
  const anyS = snippet as Snippet & { relativePath?: string }
  if (anyS.relativePath) return String(anyS.relativePath).replace(/\\/g, '/').replace(/^\.\//, '')
  return (snippet.folderId ? `${snippet.folderId}/${snippet.fileName}` : snippet.fileName || '')
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
}

async function resolvePdfThumbBlobUrl(relPath: string): Promise<string | null> {
  if (!relPath || pdfThumbFailed.has(relPath)) return null
  const hit = pdfThumbBlobCache.get(relPath)
  if (hit) {
    pdfThumbBlobCache.delete(relPath)
    pdfThumbBlobCache.set(relPath, hit)
    return hit
  }
  const existing = pdfThumbPending.get(relPath)
  if (existing) return existing

  const task = (async () => {
    try {
      const api = (window as unknown as { api?: { readAsset?: (p: string) => Promise<any> } }).api
      if (!api?.readAsset) return null
      const asset = await api.readAsset(relPath)
      let blob: Blob | null = null
      if (asset?.buffer) {
        if (asset.buffer.byteLength > MAX_PDF_THUMB_BYTES) {
          pdfThumbFailed.add(relPath)
          return null
        }
        blob = new Blob([asset.buffer], { type: 'application/pdf' })
      } else if (asset?.base64) {
        if (asset.base64.length * 0.75 > MAX_PDF_THUMB_BYTES) {
          pdfThumbFailed.add(relPath)
          return null
        }
        const binary = atob(asset.base64)
        const bytes = new Uint8Array(binary.length)
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
        blob = new Blob([bytes], { type: 'application/pdf' })
      }
      if (!blob || blob.size === 0) {
        pdfThumbFailed.add(relPath)
        return null
      }
      const url = URL.createObjectURL(blob)
      while (pdfThumbBlobCache.size >= MAX_PDF_THUMB_CACHE) {
        const oldestKey = pdfThumbBlobCache.keys().next().value
        if (oldestKey === undefined) break
        const oldestUrl = pdfThumbBlobCache.get(oldestKey)
        pdfThumbBlobCache.delete(oldestKey)
        if (oldestUrl) {
          try {
            URL.revokeObjectURL(oldestUrl)
          } catch {
            // Ignore revoke error
          }
        }
      }
      pdfThumbBlobCache.set(relPath, url)
      return url
    } catch {
      pdfThumbFailed.add(relPath)
      return null
    } finally {
      pdfThumbPending.delete(relPath)
    }
  })()

  pdfThumbPending.set(relPath, task)
  return task
}

export const PdfThumb: React.FC<{ relPath: string; title: string; compact?: boolean }> = React.memo(
  ({ relPath, title, compact = false }) => {
    const [blobUrl, setBlobUrl] = useState<string | null>(
      () => pdfThumbBlobCache.get(relPath) || null
    )
    const [hasEntered, setHasEntered] = useState<boolean>(() => pdfThumbBlobCache.has(relPath))
    const hostRef = useRef<HTMLDivElement | null>(null)

    useEffect(() => {
      if (!relPath) return
      const cached = pdfThumbBlobCache.get(relPath)
      if (cached) {
        setBlobUrl(cached)
        setHasEntered(true)
        return
      }
      const el = hostRef.current
      if (!el || typeof IntersectionObserver === 'undefined') {
        setHasEntered(true)
        let active = true
        void resolvePdfThumbBlobUrl(relPath).then((url) => {
          if (active && url) setBlobUrl(url)
        })
        return () => {
          active = false
        }
      }

      let active = true
      const obs = new IntersectionObserver(
        (entries) => {
          if (!entries.some((e) => e.isIntersecting)) return
          // One-shot activation: stays mounted across tab switches (display: none -> flex)
          // so PDF thumbnails NEVER flash or reload when switching tabs!
          obs.disconnect()
          setHasEntered(true)
          void resolvePdfThumbBlobUrl(relPath).then((url) => {
            if (active && url) setBlobUrl(url)
          })
        },
        { rootMargin: '220px' }
      )
      obs.observe(el)
      return () => {
        active = false
        obs.disconnect()
      }
    }, [relPath])

    return (
      <div ref={hostRef} className="explorer-pdf-thumb-stage">
        {blobUrl && hasEntered ? (
          <iframe
            src={`${blobUrl}#page=1&toolbar=0&navpanes=0&scrollbar=0&statusbar=0&messages=0&view=FitH`}
            title={title}
            tabIndex={-1}
            loading="lazy"
            scrolling="no"
            className={`explorer-pdf-thumb-iframe ${compact ? 'is-compact' : ''}`}
          />
        ) : (
          <div className="explorer-pdf-thumb-fallback" aria-hidden="true">
            <FileText size={compact ? 14 : 20} strokeWidth={1.5} />
            {!compact && <span className="explorer-pdf-badge-label">PDF</span>}
          </div>
        )}
      </div>
    )
  }
)
PdfThumb.displayName = 'PdfThumb'

export interface SortablePdfCardProps {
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

export const SortablePdfCard: React.FC<SortablePdfCardProps> = React.memo(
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
    const {
      attributes,
      listeners,
      setNodeRef,
      transform,
      transition,
      isDragging
    } = useSortable({ id: relPath })

    const wasDraggingRef = useRef(false)
    useEffect(() => {
      if (isDragging) wasDraggingRef.current = true
    }, [isDragging])

    const displayName = (snippet.title || snippet.fileName || 'Document').replace(/\.pdf$/i, '')

    const style: React.CSSProperties = {
      transform: CSS.Transform.toString(transform),
      transition: transition || 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)'
    }

    return (
      <div
        ref={setNodeRef}
        style={style}
        className={`explorer-pdf-card ${isDragging ? 'is-placeholder' : ''} ${isSelected && !isDragging ? 'is-selected' : ''} ${isActiveOpen ? 'is-open' : ''} ${isMultiSelectActive ? 'is-multiselect-mode' : ''}`}
        data-lumina-tooltip={isDragging ? undefined : `${displayName}.pdf`}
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
        <div className="explorer-pdf-card-media">
          <PdfThumb relPath={relPath} title={displayName} />

          {!isDragging && (
            <button
              type="button"
              className={`explorer-image-select-check ${isSelected ? 'is-checked' : ''}`}
              aria-label={isSelected ? 'Deselect PDF' : 'Select PDF'}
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
                data-lumina-tooltip="Delete PDF"
                aria-label="Delete PDF"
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
SortablePdfCard.displayName = 'SortablePdfCard'

export interface PdfAlbumCardProps {
  name: string
  previewPaths: string[]
  count: number
  isRenaming?: boolean
  onOpen: (name: string) => void
  onCommitRename?: (oldName: string, newName: string) => void
  onCancelRename?: () => void
  onContextMenu: (e: React.MouseEvent, name: string) => void
}

export const PdfAlbumCard: React.FC<PdfAlbumCardProps> = React.memo(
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
        data-pdf-album-drop={name}
        data-lumina-tooltip={`${name} (${count})`}
        aria-label={`PDF folder ${name}, ${count} documents`}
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
                <PdfThumb relPath={relPath} title={name} compact />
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
PdfAlbumCard.displayName = 'PdfAlbumCard'
