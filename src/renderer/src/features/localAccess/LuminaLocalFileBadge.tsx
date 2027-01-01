/**
 * Compact Single-Row Local File Badge (`LocalFileBadge.tsx`)
 *
 * Renders `<lumina-file>` blocks emitted by Lumina AI when it finds local documents
 * (PDF, Excel, Word, EPUB, images, etc.) on the user's drives.
 *
 * Lightweight by design:
 * - Zero document parser/viewer dependencies; clicking a row opens the file in
 *   the OS default app (`local_open_file`), and the folder icon highlights it
 *   in Explorer/Finder (`local_reveal_in_folder`).
 * - Rust backend enforces secret-path and executable-extension blocks on open.
 */
import React, { useMemo, useState } from 'react'
import { ExternalLink, FolderOpen } from 'lucide-react'
import './LuminaLocalAccess.css'

export interface LocalFileBadgeItem {
  path: string
  name: string
  size?: string
  isDir?: boolean
}

function basenameOf(rawPath: string): string {
  const cleaned = rawPath.replace(/[\\/]+$/, '')
  const parts = cleaned.split(/[\\/]/)
  return parts[parts.length - 1] || rawPath
}

function parentFolderOf(rawPath: string): string {
  const cleaned = rawPath.replace(/[\\/]+$/, '')
  const idx = Math.max(cleaned.lastIndexOf('\\'), cleaned.lastIndexOf('/'))
  if (idx <= 0) return ''
  return cleaned.slice(0, idx)
}

/** Maps a file extension to a compact badge label and CSS color tone (`is-pdf`, `is-sheet`, etc.). */
function getFileTypeMeta(name: string, isDir?: boolean): { label: string; tone: string } {
  if (isDir) return { label: 'DIR', tone: 'dir' }
  const dot = name.lastIndexOf('.')
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
  if (ext === 'pdf') return { label: 'PDF', tone: 'pdf' }
  if (ext === 'xlsx' || ext === 'xls' || ext === 'csv' || ext === 'ods') {
    return { label: ext.toUpperCase(), tone: 'sheet' }
  }
  if (ext === 'docx' || ext === 'doc' || ext === 'rtf' || ext === 'odt') {
    return { label: ext.toUpperCase(), tone: 'doc' }
  }
  if (ext === 'pptx' || ext === 'ppt' || ext === 'key') {
    return { label: ext.toUpperCase(), tone: 'slide' }
  }
  if (ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'webp' || ext === 'gif' || ext === 'svg') {
    return { label: ext.toUpperCase(), tone: 'image' }
  }
  if (ext === 'zip' || ext === 'rar' || ext === '7z' || ext === 'tar' || ext === 'gz') {
    return { label: ext.toUpperCase(), tone: 'archive' }
  }
  if (ext === 'epub' || ext === 'mobi' || ext === 'azw3') {
    return { label: ext.toUpperCase(), tone: 'book' }
  }
  if (ext) return { label: ext.slice(0, 4).toUpperCase(), tone: 'generic' }
  return { label: 'FILE', tone: 'generic' }
}

/**
 * Parses the payload inside `<lumina-file>...</lumina-file>`.
 * Accepts a single JSON object, a JSON array, `{ files: [...] }`, or a plain `path | size` line fallback.
 */
function parseLocalFileItems(raw: string): LocalFileBadgeItem[] {
  const trimmed = (raw || '').trim()
  if (!trimmed) return []

  const normalizeOne = (obj: any): LocalFileBadgeItem | null => {
    if (!obj || typeof obj !== 'object') return null
    const path = String(obj.path || '').trim()
    if (!path) return null
    const name = String(obj.name || '').trim() || basenameOf(path)
    const size = obj.size !== undefined && obj.size !== null ? String(obj.size).trim() : undefined
    return { path, name, size: size || undefined, isDir: Boolean(obj.isDir) }
  }

  try {
    const parsed = JSON.parse(trimmed)
    if (Array.isArray(parsed)) {
      return parsed.map(normalizeOne).filter((x): x is LocalFileBadgeItem => x !== null)
    }
    if (parsed && Array.isArray(parsed.files)) {
      return parsed.files
        .map(normalizeOne)
        .filter((x: LocalFileBadgeItem | null): x is LocalFileBadgeItem => x !== null)
    }
    const single = normalizeOne(parsed)
    return single ? [single] : []
  } catch {
    // Tolerant fallback: one path per line (optionally "path | size")
    const out: LocalFileBadgeItem[] = []
    for (const line of trimmed.split('\n')) {
      const clean = line.trim()
      if (!clean) continue
      const [rawPath, rawSize] = clean.split('|').map((s) => s.trim())
      if (rawPath && (rawPath.includes('\\') || rawPath.includes('/'))) {
        out.push({
          path: rawPath,
          name: basenameOf(rawPath),
          size: rawSize || undefined
        })
      }
    }
    return out
  }
}

export const LuminaLocalFileBadge: React.FC<{ content: string }> = React.memo(({ content }) => {
  const items = useMemo(() => parseLocalFileItems(content), [content])
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  if (items.length === 0) return null

  const handleOpen = async (item: LocalFileBadgeItem) => {
    setErrorMsg(null)
    const api = (window as any).api
    if (!api?.localOpenFile) {
      setErrorMsg('Restart Brinsharp once to enable opening local files.')
      return
    }
    try {
      await api.localOpenFile(item.path)
    } catch (err: any) {
      setErrorMsg(err?.message || String(err))
    }
  }

  const handleReveal = async (e: React.MouseEvent, item: LocalFileBadgeItem) => {
    e.stopPropagation()
    setErrorMsg(null)
    const api = (window as any).api
    if (!api?.localRevealInFolder) {
      setErrorMsg('Restart Brinsharp once to enable revealing folders.')
      return
    }
    try {
      await api.localRevealInFolder(item.path)
    } catch (err: any) {
      setErrorMsg(err?.message || String(err))
    }
  }

  return (
    <div className="lumina-local-file-list">
      {items.map((item, idx) => {
        const typeMeta = getFileTypeMeta(item.name, item.isDir)
        const folder = parentFolderOf(item.path)
        const subtitle = [item.size, folder].filter(Boolean).join(' · ')
        return (
          <div
            key={`${item.path}-${idx}`}
            className="lumina-local-file-row"
            role="button"
            tabIndex={0}
            title={`Open ${item.name}`}
            onClick={() => void handleOpen(item)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                void handleOpen(item)
              }
            }}
          >
            <span className={`lumina-local-file-ext is-${typeMeta.tone}`}>{typeMeta.label}</span>
            <div className="lumina-local-file-info">
              <div className="lumina-local-file-name">{item.name}</div>
              {subtitle && <div className="lumina-local-file-meta">{subtitle}</div>}
            </div>
            <div className="lumina-local-file-actions">
              <button
                type="button"
                className="lumina-local-file-btn"
                title="Show in folder"
                aria-label="Show in folder"
                onClick={(e) => void handleReveal(e, item)}
              >
                <FolderOpen size={13} />
              </button>
              <button
                type="button"
                className="lumina-local-file-btn"
                title="Open file"
                aria-label="Open file"
                onClick={(e) => {
                  e.stopPropagation()
                  void handleOpen(item)
                }}
              >
                <ExternalLink size={13} />
              </button>
            </div>
          </div>
        )
      })}
      {errorMsg && <div className="lumina-local-file-error">{errorMsg}</div>}
    </div>
  )
})

LuminaLocalFileBadge.displayName = 'LuminaLocalFileBadge'
export const LocalFileBadge = LuminaLocalFileBadge
export default LuminaLocalFileBadge
