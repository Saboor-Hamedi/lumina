/**
 * sections/ImagesSection.tsx
 *
 * Collapsible 4th section ("Images") in the File Explorer sidebar matching
 * Notes, Canvases, and PDFs. Lists saved workspace images from `.lumina/assets/`
 * with live thumbnails, click-to-open Lightbox carousel, drag-and-drop into the
 * editor, copy Markdown, and delete.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronRight, Copy, Eye, Image as ImageIcon, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { invoke } from '@tauri-apps/api/core'
import {
  getCachedAssetUrl,
  invalidateAssetCache,
  markAssetDeleted,
  reconcileWorkspaceAssets,
  resolveLocalAssetUrl
} from '../../media/hooks/imageExtension'
import { openImageLightbox } from '../../../core/mermaid/imageLightbox'

const IMAGE_EXT_RE = /\.(?:png|jpe?g|webp|gif|svg|avif|bmp)$/i
const COLLAPSED_KEY = 'lumina:explorer-images-collapsed'

interface WorkspaceImageItem {
  relPath: string
  name: string
  alt: string
}

function toImageItem(rawPath: string): WorkspaceImageItem | null {
  const norm = rawPath.replace(/\\/g, '/').replace(/^\.\//, '')
  if (!IMAGE_EXT_RE.test(norm)) return null
  if (!norm.startsWith('.lumina/assets/') && !norm.startsWith('assets/')) return null
  const name = norm.split('/').pop() || norm
  const alt = name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() || 'Image'
  return { relPath: norm, name, alt }
}

const ImageThumb: React.FC<{ relPath: string }> = React.memo(({ relPath }) => {
  const [src, setSrc] = useState<string | null>(() => getCachedAssetUrl(relPath) || null)

  useEffect(() => {
    let active = true
    if (src) return
    void resolveLocalAssetUrl(relPath)
      .then((resolved) => {
        if (active && resolved) setSrc(resolved)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [relPath, src])

  if (!src) {
    return (
      <span className="explorer-image-thumb-fallback" aria-hidden="true">
        <ImageIcon size={12} />
      </span>
    )
  }

  return <img src={src} alt="" loading="eager" decoding="async" className="explorer-image-thumb" />
})
ImageThumb.displayName = 'ImageThumb'

export const ImagesSection: React.FC = React.memo(() => {
  const [items, setItems] = useState<WorkspaceImageItem[]>([])
  const [loading, setLoading] = useState(false)
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(COLLAPSED_KEY) === '1'
    } catch {
      return false
    }
  })

  const refresh = useCallback(async () => {
    const isTauri = Boolean(
      (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__
    )
    if (!isTauri) return
    setLoading(true)
    try {
      const files = await invoke<string[]>('list_workspace_files')
      const next = (files || [])
        .map(toImageItem)
        .filter((item): item is WorkspaceImageItem => item !== null)
        .sort((a, b) => b.name.localeCompare(a.name))
      setItems(next)
      reconcileWorkspaceAssets(next.map((it) => it.relPath))
    } catch {
      // Keep previous list on transient error
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
    const onAssetsUpdated = (e: Event) => {
      const existingAssets = (e as CustomEvent<{ existingAssets?: string[] }>)?.detail?.existingAssets
      if (Array.isArray(existingAssets)) {
        reconcileWorkspaceAssets(existingAssets)
      }
      void refresh()
    }
    const onWindowFocus = () => {
      void refresh()
    }
    window.addEventListener('lumina-assets-updated', onAssetsUpdated)
    window.addEventListener('workspace-switched', onAssetsUpdated)
    window.addEventListener('focus', onWindowFocus)
    return () => {
      window.removeEventListener('lumina-assets-updated', onAssetsUpdated)
      window.removeEventListener('workspace-switched', onAssetsUpdated)
      window.removeEventListener('focus', onWindowFocus)
    }
  }, [refresh])

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev
      try {
        window.localStorage.setItem(COLLAPSED_KEY, next ? '1' : '0')
      } catch {
        // ignore
      }
      if (!next) void refresh()
      return next
    })
  }

  const handleCopyMarkdown = (e: React.MouseEvent, item: WorkspaceImageItem) => {
    e.stopPropagation()
    const md = `![${item.alt}](${item.relPath})`
    void navigator.clipboard?.writeText(md).then(() => {
      window.dispatchEvent(
        new CustomEvent('show-toast', {
          detail: { message: 'Image Markdown copied', type: 'success', duration: 1500 }
        })
      )
    })
  }

  const handleDeleteAsset = (e: React.MouseEvent, item: WorkspaceImageItem) => {
    e.stopPropagation()
    const api = (window as unknown as { api?: { deleteAsset?: (p: string) => Promise<void> } }).api
    if (!api?.deleteAsset) return
    void api
      .deleteAsset(item.relPath)
      .then(() => {
        markAssetDeleted(item.relPath)
        setItems((prev) => prev.filter((x) => x.relPath !== item.relPath))
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err || 'Failed to delete image')
        window.dispatchEvent(
          new CustomEvent('show-toast', {
            detail: { message: msg, type: 'error', duration: 2800 }
          })
        )
      })
  }

  const handleImportImages = useCallback(async (e: React.MouseEvent) => {
    e.stopPropagation()
    const api = (window as unknown as {
      api?: {
        pickImportFilesDialog?: () => Promise<string[]>
        saveImageFromPath?: (p: string) => Promise<string>
        importExternalPaths?: (paths: string[], target?: string) => Promise<unknown>
      }
    }).api
    if (!api?.pickImportFilesDialog) return
    try {
      const picked = (await api.pickImportFilesDialog()) || []
      const imgPaths = picked.filter((p) => IMAGE_EXT_RE.test(p))
      if (imgPaths.length === 0) return
      let imported = 0
      if (api.saveImageFromPath) {
        for (const p of imgPaths) {
          try {
            const rel = await api.saveImageFromPath(p)
            if (rel) {
              invalidateAssetCache(rel)
              imported += 1
            }
          } catch {
            // Skip unreadable image
          }
        }
      } else if (api.importExternalPaths) {
        await api.importExternalPaths(imgPaths, '')
        imported = imgPaths.length
      }
      if (imported > 0) {
        window.dispatchEvent(new CustomEvent('lumina-assets-updated'))
        window.dispatchEvent(
          new CustomEvent('show-toast', {
            detail: {
              message: `Imported ${imported} image${imported === 1 ? '' : 's'}`,
              type: 'success',
              duration: 1800
            }
          })
        )
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err || 'Failed to import image')
      window.dispatchEvent(
        new CustomEvent('show-toast', { detail: { message: msg, type: 'error', duration: 2600 } })
      )
    }
  }, [])

  const pointerDraggedRef = useRef(false)

  const handleInsertIntoEditor = useCallback((item: WorkspaceImageItem, clientX?: number, clientY?: number) => {
    window.dispatchEvent(
      new CustomEvent('lumina-insert-image', {
        detail: {
          relPath: item.relPath,
          alt: item.alt,
          ...(typeof clientX === 'number' && typeof clientY === 'number' ? { clientX, clientY } : {})
        }
      })
    )
  }, [])

  const handlePointerDragStart = useCallback(
    (e: React.PointerEvent<HTMLDivElement>, item: WorkspaceImageItem) => {
      if (e.button !== 0) return
      if ((e.target as HTMLElement | null)?.closest('button')) return
      const startX = e.clientX
      const startY = e.clientY
      let dragging = false
      let ghost: HTMLElement | null = null
      let activeGridTarget: HTMLElement | null = null

      const clearHighlight = () => {
        if (activeGridTarget) {
          activeGridTarget.classList.remove('is-grid-drop-target')
          activeGridTarget = null
        }
      }

      const onMove = (ev: PointerEvent) => {
        if (!dragging && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return
        if (!dragging) {
          dragging = true
          pointerDraggedRef.current = true
          document.body.style.cursor = 'grabbing'
          ghost = document.createElement('div')
          ghost.style.cssText =
            'position:fixed;pointer-events:none;z-index:999999;display:inline-flex;align-items:center;gap:6px;padding:4px 10px 4px 6px;border-radius:999px;background:rgba(16,18,24,0.88);border:1px solid rgba(255,255,255,0.18);color:#fff;font-size:11px;font-weight:500;box-shadow:0 8px 24px rgba(0,0,0,0.35);white-space:nowrap;'
          const thumbSrc = getCachedAssetUrl(item.relPath)
          if (thumbSrc) {
            const img = document.createElement('img')
            img.src = thumbSrc
            img.style.cssText = 'width:18px;height:18px;border-radius:4px;object-fit:cover;display:block;'
            ghost.appendChild(img)
          }
          const lbl = document.createElement('span')
          lbl.textContent = item.name
          ghost.appendChild(lbl)
          document.body.appendChild(ghost)
        }
        if (ghost) {
          ghost.style.left = `${ev.clientX + 10}px`
          ghost.style.top = `${ev.clientY + 10}px`
        }
        clearHighlight()
        const hit = document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null
        const gridEl = hit?.closest('.cm-image-grid') as HTMLElement | null
        if (gridEl) {
          activeGridTarget = gridEl
          gridEl.classList.add('is-grid-drop-target')
        }
      }

      const onUp = (ev: PointerEvent) => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onUp)
        clearHighlight()
        document.body.style.cursor = ''
        if (ghost) {
          ghost.remove()
          ghost = null
        }
        if (dragging) {
          window.setTimeout(() => {
            pointerDraggedRef.current = false
          }, 40)
          const hit = document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null
          const gridEl = hit?.closest('.cm-image-grid') as HTMLElement | null
          if (gridEl) {
            gridEl.dispatchEvent(
              new CustomEvent('lumina-sidebar-image-drop', {
                detail: { relPath: item.relPath, alt: item.alt }
              })
            )
            return
          }
          const editorHit = hit?.closest('.cm-editor, .editor-scroller')
          if (editorHit) {
            handleInsertIntoEditor(item, ev.clientX, ev.clientY)
          }
        }
      }

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
    },
    [handleInsertIntoEditor]
  )

  const handleOpenLightbox = useCallback(
    (index: number) => {
      const target = items[index]
      if (!target) return
      const initialSrc = getCachedAssetUrl(target.relPath) || ''
      const lightboxItems = items.map((it) => ({
        src: getCachedAssetUrl(it.relPath) || '',
        title: it.name,
        resolveSrc: () => resolveLocalAssetUrl(it.relPath)
      }))
      openImageLightbox(initialSrc, {
        title: target.name,
        items: lightboxItems,
        initialIndex: index
      })
    },
    [items]
  )

  return (
    <div className="explorer-images-section">
      <button
        type="button"
        className={`explorer-section-header is-images ${collapsed ? 'is-collapsed' : ''}`}
        aria-expanded={!collapsed}
        data-lumina-tooltip={`Images (${items.length}) · Click to preview · Drag into editor`}
        onClick={(e) => {
          e.stopPropagation()
          toggleCollapsed()
        }}
      >
        <ChevronRight
          size={12}
          strokeWidth={2.2}
          className={`explorer-section-chevron ${collapsed ? '' : 'is-expanded'}`}
          aria-hidden="true"
        />
        <span className="explorer-section-badge is-images" aria-hidden="true">
          <ImageIcon size={11} strokeWidth={2} />
        </span>
        <span className="explorer-section-label">Images</span>
        <span
          role="button"
          tabIndex={-1}
          className="explorer-section-quick-add"
          data-lumina-tooltip="Import image…"
          aria-label="Import image"
          onClick={(e) => void handleImportImages(e)}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <Plus size={11} strokeWidth={2.2} />
        </span>
        <span
          role="button"
          tabIndex={-1}
          className="explorer-section-quick-add"
          data-lumina-tooltip="Refresh images"
          aria-label="Refresh images"
          onClick={(e) => {
            e.stopPropagation()
            void refresh()
          }}
        >
          <RefreshCw size={10} strokeWidth={2.2} className={loading ? 'animate-spin' : ''} />
        </span>
        <span className="explorer-section-count">{items.length}</span>
      </button>

      {!collapsed && (
        <div className="explorer-images-list seamless-scrollbar">
          {items.length === 0 ? (
            <div className="explorer-images-empty">
              No saved images yet. Save one from any link card.
            </div>
          ) : (
            items.map((item, idx) => (
              <div
                key={item.relPath}
                className="explorer-image-row"
                data-lumina-tooltip={`${item.name} · Click to insert at cursor · Drag into editor`}
                aria-label={item.name}
                onPointerDown={(e) => handlePointerDragStart(e, item)}
                onClick={() => {
                  if (pointerDraggedRef.current) return
                  handleInsertIntoEditor(item)
                }}
              >
                <ImageThumb relPath={item.relPath} />
                <span className="explorer-image-name">{item.name}</span>
                <span className="explorer-image-actions">
                  <button
                    type="button"
                    className="explorer-image-action-btn"
                    data-lumina-tooltip="Preview image"
                    aria-label="Preview image"
                    onClick={(e) => {
                      e.stopPropagation()
                      handleOpenLightbox(idx)
                    }}
                  >
                    <Eye size={11} />
                  </button>
                  <button
                    type="button"
                    className="explorer-image-action-btn"
                    data-lumina-tooltip="Copy Markdown"
                    aria-label="Copy image Markdown"
                    onClick={(e) => handleCopyMarkdown(e, item)}
                  >
                    <Copy size={11} />
                  </button>
                  <button
                    type="button"
                    className="explorer-image-action-btn is-delete"
                    data-lumina-tooltip="Delete from assets"
                    aria-label="Delete image from assets"
                    onClick={(e) => handleDeleteAsset(e, item)}
                  >
                    <Trash2 size={11} />
                  </button>
                </span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  )
})

ImagesSection.displayName = 'ImagesSection'
export default ImagesSection
