import React, { useEffect, useMemo, useState } from 'react'
import {
  Globe,
  Play,
  Code2,
  Download,
  Folder,
  Check,
  Copy,
  ChevronDown,
  ChevronRight,
  Loader2,
  AlertCircle,
  Share2
} from 'lucide-react'
import ToolTip from '../../../components/atoms/ToolTip'
import { openInLuminaBrowser } from '../../links'
import '../css/siteBadge.css'

export interface SiteFileMeta {
  path: string
  lines?: number
  bytes?: number
}

export interface SiteBadgeData {
  slug?: string
  title?: string
  description?: string
  fileCount?: number
  totalBytes?: number
  totalLines?: number
  files?: SiteFileMeta[]
  bytes?: number
  isBuilding?: boolean
  error?: string
}

export interface LuminaSiteBadgeProps {
  content?: string
  isStreaming?: boolean
}

const LINES_PER_PAGE = 350

function formatSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return ''
  if (bytes < 1024) return `${bytes} B`
  return `${(bytes / 1024).toFixed(1)} KB`
}

function normalizeSiteFiles(raw: unknown): Array<{ path: string; content: string }> {
  const arr = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as any).files)
      ? (raw as any).files
      : []

  const out: Array<{ path: string; content: string }> = []
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue
    const path = typeof (item as any).name === 'string'
      ? (item as any).name
      : typeof (item as any).path === 'string'
        ? (item as any).path
        : ''
    const content = typeof (item as any).text === 'string'
      ? (item as any).text
      : typeof (item as any).content === 'string'
        ? (item as any).content
        : ''
    if (path) out.push({ path, content })
  }
  return out
}

export const LuminaSiteBadge: React.FC<LuminaSiteBadgeProps> = React.memo(
  ({ content = '', isStreaming = false }) => {
    const [showCode, setShowCode] = useState(false)
    const [busy, setBusy] = useState<'preview' | 'zip' | 'load' | 'share' | null>(null)
    const [downloaded, setDownloaded] = useState(false)
    const [sharedUrl, setSharedUrl] = useState<string | null>(null)
    const [copiedShareUrl, setCopiedShareUrl] = useState(false)
    const [copiedFile, setCopiedFile] = useState(false)
    const [errMsg, setErrMsg] = useState<string | null>(null)
    const [loadedFiles, setLoadedFiles] = useState<Array<{ path: string; content: string }> | null>(null)
    const [activeFileIdx, setActiveFileIdx] = useState(0)
    const [visibleLineLimit, setVisibleLineLimit] = useState(LINES_PER_PAGE)

    const data: SiteBadgeData = useMemo(() => {
      if (!content) return { isBuilding: isStreaming, title: 'Web Canvas' }
      try {
        const parsed = JSON.parse(content.trim())
        if (parsed && typeof parsed === 'object') {
          return {
            slug: typeof parsed.slug === 'string' ? parsed.slug : undefined,
            title: typeof parsed.title === 'string' ? parsed.title : 'Web Canvas',
            description: typeof parsed.description === 'string' ? parsed.description : undefined,
            fileCount: typeof parsed.fileCount === 'number' ? parsed.fileCount : undefined,
            totalBytes: typeof parsed.totalBytes === 'number' ? parsed.totalBytes : undefined,
            totalLines: typeof parsed.totalLines === 'number' ? parsed.totalLines : undefined,
            files: Array.isArray(parsed.files) ? parsed.files : undefined,
            bytes: typeof parsed.bytes === 'number' ? parsed.bytes : undefined,
            isBuilding: Boolean(parsed.isBuilding),
            error: typeof parsed.error === 'string' ? parsed.error : undefined
          }
        }
      } catch {
        // Ignore partial JSON during stream
      }
      return { isBuilding: isStreaming, title: 'Web Canvas' }
    }, [content, isStreaming])

    const isBuilding = Boolean(data.isBuilding)
    const hasError = Boolean(data.error)

    // Reset cached files if slug changes
    useEffect(() => {
      setLoadedFiles(null)
    }, [data.slug])

    // Lazily fetch source files from disk ONLY when the user opens Code
    useEffect(() => {
      if (!showCode || isBuilding || !data.slug || loadedFiles !== null) return
      let cancelled = false
      setBusy('load')
      setErrMsg(null)
      const api = (window as any).api
      if (!api?.readDemoSiteFiles) {
        setBusy(null)
        setErrMsg('Restart Lumina to inspect site source files.')
        return
      }
      Promise.resolve(api.readDemoSiteFiles(data.slug))
        .then((res: unknown) => {
          if (cancelled) return
          const list = normalizeSiteFiles(res)
          setLoadedFiles(list)
          setActiveFileIdx(0)
          setVisibleLineLimit(LINES_PER_PAGE)
        })
        .catch((e: any) => {
          if (!cancelled) setErrMsg(e?.message || 'Could not load site files.')
        })
        .finally(() => {
          if (!cancelled) setBusy(null)
        })
      return () => {
        cancelled = true
      }
    }, [showCode, isBuilding, data.slug, loadedFiles])

    const activeFile = loadedFiles?.[activeFileIdx] ?? null
    const { visibleText, totalFileLines, hasMoreLines } = useMemo(() => {
      if (!activeFile) return { visibleText: '', totalFileLines: 0, hasMoreLines: false }
      const lines = activeFile.content.split('\n')
      const total = lines.length
      if (total <= visibleLineLimit) {
        return { visibleText: activeFile.content, totalFileLines: total, hasMoreLines: false }
      }
      return {
        visibleText: lines.slice(0, visibleLineLimit).join('\n'),
        totalFileLines: total,
        hasMoreLines: true
      }
    }, [activeFile, visibleLineLimit])

    const handleRunPreview = async (e: React.MouseEvent) => {
      e.stopPropagation()
      if (isBuilding || !data.slug) return
      setErrMsg(null)
      setBusy('preview')
      try {
        const api = (window as any).api
        if (!api?.getDemoSitePreviewUrl) {
          setErrMsg('Restart Lumina to enable local website preview.')
          return
        }
        const url = await api.getDemoSitePreviewUrl(data.slug)
        if (url) openInLuminaBrowser(url, data.title || 'Web Canvas')
      } catch (err: any) {
        setErrMsg(err?.message || 'Could not launch website preview.')
      } finally {
        setBusy(null)
      }
    }

    const handleDownloadZip = async (e: React.MouseEvent) => {
      e.stopPropagation()
      if (isBuilding || !data.slug) return
      setErrMsg(null)
      setBusy('zip')
      try {
        const api = (window as any).api
        if (!api?.downloadDemoSiteZip) {
          setErrMsg('Restart Lumina to enable ZIP download.')
          return
        }
        const res = await api.downloadDemoSiteZip(data.slug)
        if (res?.success) {
          setDownloaded(true)
          setTimeout(() => setDownloaded(false), 2200)
        }
      } catch (err: any) {
        setErrMsg(err?.message || 'Could not export website ZIP.')
      } finally {
        setBusy(null)
      }
    }

    const handleOpenFolder = (e: React.MouseEvent) => {
      e.stopPropagation()
      if (!data.slug) return
      const api = (window as any).api
      if (api?.openDemoSiteFolder) {
        void Promise.resolve(api.openDemoSiteFolder(data.slug)).catch(() => {})
      }
    }

    const handleShareSite = async (e: React.MouseEvent) => {
      e.stopPropagation()
      if (isBuilding || !data.slug) return
      setErrMsg(null)
      if (sharedUrl) {
        try {
          await navigator.clipboard.writeText(sharedUrl)
          setCopiedShareUrl(true)
          setTimeout(() => setCopiedShareUrl(false), 2200)
        } catch {
          // ignore clipboard error
        }
        return
      }
      setBusy('share')
      try {
        const api = (window as any).api
        if (!api?.publishDemoSite) {
          setErrMsg('Share publishing is unavailable.')
          return
        }
        const res = await api.publishDemoSite(data.slug, data.title)
        if (res?.url) {
          setSharedUrl(res.url)
          try {
            await navigator.clipboard.writeText(res.url)
            setCopiedShareUrl(true)
            setTimeout(() => setCopiedShareUrl(false), 2600)
          } catch {
            // ignore clipboard error
          }
        }
      } catch (err: any) {
        setErrMsg(err?.message || 'Could not publish website link.')
      } finally {
        setBusy(null)
      }
    }

    const handleToggleCode = (e: React.MouseEvent) => {
      e.stopPropagation()
      if (isBuilding || !data.slug) return
      setShowCode((prev) => !prev)
    }

    const handleCopyActiveFile = async (e: React.MouseEvent) => {
      e.stopPropagation()
      if (!activeFile) return
      try {
        await navigator.clipboard.writeText(activeFile.content)
        setCopiedFile(true)
        setTimeout(() => setCopiedFile(false), 1800)
      } catch {
        // ignore clipboard failure
      }
    }

    const statsText = useMemo(() => {
      if (isBuilding) {
        const kb = formatSize(data.bytes)
        return kb ? `Building · ${kb}` : 'Building...'
      }
      const parts: string[] = []
      if (typeof data.fileCount === 'number' && data.fileCount > 0) {
        parts.push(`${data.fileCount} ${data.fileCount === 1 ? 'file' : 'files'}`)
      }
      if (typeof data.totalLines === 'number' && data.totalLines > 0) {
        parts.push(`${data.totalLines} lines`)
      }
      return parts.join(' · ')
    }, [isBuilding, data.bytes, data.fileCount, data.totalLines])

    return (
      <div
        className={`lumina-site-card ${isBuilding ? 'is-building' : 'is-ready'} ${showCode ? 'is-expanded' : 'is-collapsed'}`}
      >
        <div
          className="lumina-site-header"
          onClick={isBuilding || hasError ? undefined : handleRunPreview}
          title={
            hasError
              ? data.error
              : isBuilding
                ? 'Building web canvas...'
                : 'Click to open in Lumina Browser'
          }
        >
          <div className="lumina-site-left">
            <span className={`lumina-site-icon ${isBuilding ? 'is-spinning' : ''}`}>
              {hasError ? (
                <AlertCircle size={12} />
              ) : isBuilding ? (
                <Loader2 size={12} />
              ) : (
                <Globe size={12} />
              )}
            </span>
            <span className="lumina-site-title">{data.title || 'Web Canvas'}</span>
            {statsText && <span className="lumina-site-stats">{statsText}</span>}
            {hasError && <span className="lumina-site-error-inline">{data.error}</span>}
          </div>

          {!isBuilding && !hasError && data.slug && (
            <div className="lumina-site-controls" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="lumina-site-action is-primary"
                onClick={handleRunPreview}
                disabled={busy === 'preview'}
              >
                <Play size={10} fill="currentColor" />
                <span>{busy === 'preview' ? 'Opening' : 'Run'}</span>
              </button>

              <button
                type="button"
                className={`lumina-site-action ${showCode ? 'is-active' : ''}`}
                onClick={handleToggleCode}
              >
                <Code2 size={11} />
                <span>Code</span>
                {showCode ? <ChevronDown size={10} /> : <ChevronRight size={10} />}
              </button>

              <ToolTip
                text={
                  copiedShareUrl
                    ? 'Link copied!'
                    : sharedUrl
                      ? `Copy link (${sharedUrl})`
                      : 'Publish & Share Link'
                }
                position="top"
              >
                <button
                  type="button"
                  className={`lumina-site-action ${copiedShareUrl ? 'is-primary' : ''} ${sharedUrl ? '' : 'is-icon'}`}
                  onClick={handleShareSite}
                  disabled={busy === 'share'}
                  aria-label="Publish & Share Link"
                >
                  {busy === 'share' ? (
                    <Loader2 size={11} className="is-spinning" />
                  ) : copiedShareUrl ? (
                    <>
                      <Check size={11} />
                      <span>Copied</span>
                    </>
                  ) : (
                    <Share2 size={11} />
                  )}
                </button>
              </ToolTip>

              <ToolTip text={downloaded ? 'ZIP Saved' : 'Download ZIP'} position="top">
                <button
                  type="button"
                  className="lumina-site-action is-icon"
                  onClick={handleDownloadZip}
                  disabled={busy === 'zip'}
                  aria-label="Download ZIP"
                >
                  {downloaded ? <Check size={11} /> : <Download size={11} />}
                </button>
              </ToolTip>

              <ToolTip text="Open Folder" position="top">
                <button
                  type="button"
                  className="lumina-site-action is-icon"
                  onClick={handleOpenFolder}
                  aria-label="Open Site Folder"
                >
                  <Folder size={11} />
                </button>
              </ToolTip>
            </div>
          )}
        </div>

        {showCode && (
          <div className="lumina-site-code-drawer">
            <div className="lumina-site-file-tabs">
              <div className="lumina-site-tabs-scroll">
                {(loadedFiles ?? []).map((f, idx) => (
                  <button
                    key={f.path}
                    type="button"
                    className={`lumina-site-file-tab ${idx === activeFileIdx ? 'is-active' : ''}`}
                    onClick={() => {
                      setActiveFileIdx(idx)
                      setVisibleLineLimit(LINES_PER_PAGE)
                    }}
                  >
                    {f.path}
                  </button>
                ))}
              </div>
              {activeFile && (
                <div className="lumina-site-file-meta">
                  <span>{totalFileLines} lines</span>
                  <button
                    type="button"
                    className="lumina-site-action"
                    onClick={handleCopyActiveFile}
                  >
                    {copiedFile ? <Check size={10} /> : <Copy size={10} />}
                    <span>{copiedFile ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              )}
            </div>

            {busy === 'load' ? (
              <div className="lumina-site-code-loading">
                <Loader2 size={12} className="is-spinning" />
                <span>Loading source...</span>
              </div>
            ) : activeFile ? (
              <>
                <pre className="lumina-site-code-pre seamless-scrollbar">
                  <code>{visibleText}</code>
                </pre>
                {hasMoreLines && (
                  <div className="lumina-site-load-more">
                    <button
                      type="button"
                      className="lumina-site-action"
                      onClick={() => setVisibleLineLimit((n) => n + LINES_PER_PAGE)}
                    >
                      Show more ({totalFileLines - visibleLineLimit} lines remaining)
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div className="lumina-site-code-loading">No source files found.</div>
            )}
          </div>
        )}

        {errMsg && <div className="lumina-site-error-bar">{errMsg}</div>}
      </div>
    )
  }
)

LuminaSiteBadge.displayName = 'LuminaSiteBadge'
export default LuminaSiteBadge
