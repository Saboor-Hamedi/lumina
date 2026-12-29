import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  Code as CodeIcon,
  Copy,
  Check,
  ChevronDown,
  ChevronRight,
  Image as ImageIcon,
  Eye,
  Play,
  Shapes
} from 'lucide-react'
import hljs from '../../../core/code/hljsCore'
import { LuminaFolderTree, isAsciiTree } from './luminaFolderTree'
import { LuminaSiteBadge } from './LuminaSiteBadge'
import { ChatMathBlock } from './LuminaChatMath'
import { BLOCK_MATH_LANG } from '../utils/chatKatex'
import { useIsMarkdownStreaming } from './LuminaMessageContent'
import ToolTip from '../../../components/atoms/ToolTip'
import {
  renderMermaidToElement,
  applyMermaidFit,
  scheduleMermaidFit,
  copyMermaidAsImage,
  openMermaidLightbox,
  openMermaidInCanvas
} from '../../../core/mermaid'
import {
  createLinkWrapperElement,
  extractYouTubeId,
  openExternalUrl,
  openWebModal,
  parseGridLinkLine,
  type LinkCardColumns,
  type LinkWrapperItem
} from '../../links'
import '../../../assets/mermaid.css'
import '../css/chatCode.css'

const LINKS_CHAT_LANG_RE = /^(?:links?|links?-grid)(?:[-_\s]+(\d+))?$/i

let chatMermaidCounter = 0

const ChatMermaidBlock: React.FC<{ code: string }> = React.memo(({ code }) => {
  const isStreaming = useIsMarkdownStreaming()
  const [showSource, setShowSource] = useState(false)
  const [copiedImage, setCopiedImage] = useState(false)
  const [copiedCode, setCopiedCode] = useState(false)
  const [openedCanvas, setOpenedCanvas] = useState(false)
  const [themeTick, setThemeTick] = useState(0)
  const scrollWrapRef = useRef<HTMLDivElement | null>(null)
  const contentRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const onThemeChange = () => setThemeTick((t) => t + 1)
    window.addEventListener('theme-changed', onThemeChange)
    return () => window.removeEventListener('theme-changed', onThemeChange)
  }, [])

  useEffect(() => {
    if (showSource || isStreaming) return
    const contentEl = contentRef.current
    if (!contentEl || !code.trim()) return

    const timer = window.setTimeout(() => {
      const id = `chat-mermaid-${++chatMermaidCounter}`
      renderMermaidToElement(contentEl, code, id)
      scheduleMermaidFit(contentEl)
    }, 180)

    return () => window.clearTimeout(timer)
  }, [code, showSource, themeTick, isStreaming])

  useEffect(() => {
    if (showSource) return
    const scrollEl = scrollWrapRef.current
    const contentEl = contentRef.current
    if (!scrollEl || !contentEl || typeof ResizeObserver === 'undefined') return

    let fitRaf: number | null = null
    const observer = new ResizeObserver(() => {
      if (fitRaf !== null) cancelAnimationFrame(fitRaf)
      fitRaf = requestAnimationFrame(() => {
        fitRaf = null
        applyMermaidFit(contentEl)
      })
    })
    observer.observe(scrollEl)
    return () => {
      if (fitRaf !== null) cancelAnimationFrame(fitRaf)
      observer.disconnect()
    }
  }, [showSource])

  const handleCopyImage = async (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const svgEl = contentRef.current?.querySelector('svg') as SVGSVGElement | null
    if (!svgEl) return
    try {
      await copyMermaidAsImage(svgEl)
      setCopiedImage(true)
      setTimeout(() => setCopiedImage(false), 1500)
    } catch (err) {
      console.error('Failed to copy mermaid image:', err)
    }
  }

  const handleCopySyntax = async (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    try {
      await navigator.clipboard.writeText(code.trim())
      setCopiedCode(true)
      setTimeout(() => setCopiedCode(false), 1500)
    } catch (err) {
      console.error('Failed to copy mermaid syntax:', err)
    }
  }

  const handleOpenLightbox = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const svgEl = contentRef.current?.querySelector('svg') as SVGSVGElement | null
    if (svgEl) {
      openMermaidLightbox(svgEl, code)
    }
  }

  const handleOpenInCanvas = async (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const res = await openMermaidInCanvas(code)
    if (res.success) {
      setOpenedCanvas(true)
      setTimeout(() => setOpenedCanvas(false), 1500)
    }
  }

  return (
    <div className="cm-mermaid-widget" style={{ margin: '10px 0' }}>
      <div className="mermaid-widget-header" contentEditable={false}>
        <span className="mermaid-widget-lang-label">MERMAID</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <ToolTip text={showSource ? 'Show Preview' : 'View Code'} position="top">
            <div
              className="mermaid-edit-btn"
              onClick={(e) => {
                e.stopPropagation()
                setShowSource((prev) => !prev)
              }}
            >
              {showSource ? <Eye size={14} /> : <CodeIcon size={14} />}
            </div>
          </ToolTip>
          <ToolTip text="Copy Code" position="top">
            <div
              className="mermaid-edit-btn"
              style={{
                color: copiedCode ? '#4ade80' : undefined,
                borderColor: copiedCode ? '#4ade80' : undefined
              }}
              onClick={handleCopySyntax}
            >
              {copiedCode ? <Check size={14} /> : <Copy size={14} />}
            </div>
          </ToolTip>
          {!showSource && (
            <ToolTip text="Copy as Image" position="top">
              <div
                className="mermaid-edit-btn"
                style={{
                  color: copiedImage ? '#4ade80' : undefined,
                  borderColor: copiedImage ? '#4ade80' : undefined
                }}
                onClick={handleCopyImage}
              >
                {copiedImage ? <Check size={14} /> : <ImageIcon size={14} />}
              </div>
            </ToolTip>
          )}
          <ToolTip text="Open in Canvas" position="top">
            <div
              className="mermaid-edit-btn"
              style={{
                color: openedCanvas ? '#4ade80' : undefined,
                borderColor: openedCanvas ? '#4ade80' : undefined
              }}
              onClick={handleOpenInCanvas}
            >
              {openedCanvas ? <Check size={14} /> : <Shapes size={14} />}
            </div>
          </ToolTip>
        </div>
      </div>

      {showSource ? (
        <pre
          className="chat-code-pre"
          style={{
            margin: 0,
            padding: '12px 14px',
            textAlign: 'left',
            borderRadius: '0 0 8px 8px',
            overflowX: 'auto'
          }}
        >
          <code style={{ textAlign: 'left', display: 'block' }}>{code}</code>
        </pre>
      ) : (
        <div className="mermaid-widget-body" onClick={handleOpenLightbox}>
          <div ref={scrollWrapRef} className="mermaid-scroll-wrap">
            <div ref={contentRef} className="mermaid-content" />
          </div>
        </div>
      )}
    </div>
  )
})
ChatMermaidBlock.displayName = 'ChatMermaidBlock'

interface ChatDemoSitePayload {
  slug: string
  title: string
  description?: string
  fileCount?: number
}

const ChatDemoSiteBlock: React.FC<{ payload: ChatDemoSitePayload }> = React.memo(({ payload }) => {
  const serialized = useMemo(() => JSON.stringify({ ...payload, isBuilding: false }), [payload])
  return <LuminaSiteBadge content={serialized} isStreaming={false} />
})
ChatDemoSiteBlock.displayName = 'ChatDemoSiteBlock'

export const ChatLinkGridBlock: React.FC<{ items: LinkWrapperItem[]; columns: LinkCardColumns }> = React.memo(
  ({ items, columns }) => {
    const hostRef = useRef<HTMLDivElement | null>(null)
    const itemsKey = useMemo(
      () => `${columns}|${items.map((i) => `${i.url}\0${i.label ?? ''}\0${i.youtubeId ?? ''}`).join('\n')}`,
      [items, columns]
    )
    const latestRef = useRef({ items, columns })
    latestRef.current = { items, columns }

    useEffect(() => {
      const host = hostRef.current
      if (!host) return
      host.innerHTML = ''
      const el = createLinkWrapperElement(latestRef.current)
      host.appendChild(el)
      return () => {
        host.innerHTML = ''
      }
    }, [itemsKey])

    return <div ref={hostRef} className="chat-links-grid-host" />
  }
)

function escapeCodeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export interface ChatPreBlockProps {
  children?: React.ReactNode
  [key: string]: unknown
}

/**
 * ChatPreBlock renders code blocks with syntax highlighting, language badges, line counters,
 * quick clipboard copy, and automatically extracts folder structure trees into LuminaFolderTree.
 */
const LARGE_CODE_CHAR_LIMIT = 8000
const LARGE_CODE_LINE_LIMIT = 220
const COLLAPSE_LINE_THRESHOLD = 60

export const ChatPreBlock: React.FC<ChatPreBlockProps> = React.memo(({ children, ...props }) => {
  const isStreaming = useIsMarkdownStreaming()
  const [copied, setCopied] = useState<boolean>(false)
  const [userExpanded, setUserExpanded] = useState<boolean | null>(null)
  const [runningHtml, setRunningHtml] = useState<boolean>(false)

  let codeString = ''
  let className = ''
  let codeMeta = ''

  if (React.isValidElement(children)) {
    const childProps = children.props as any
    className = childProps?.className || ''
    codeString = String(childProps?.children || '')
    codeMeta = String(childProps?.node?.data?.meta || '').trim()
  } else if (typeof children === 'string') {
    codeString = children
  } else if (Array.isArray(children)) {
    codeString = children
      .map((c) => (React.isValidElement(c) ? (c.props as any)?.children : c))
      .join('')
  } else {
    codeString = String(children || '')
  }

  codeString = codeString.replace(/\n$/, '')
  const match = /language-([a-zA-Z0-9-]+)/.exec(className)
  const lang = match ? match[1] : 'text'
  const isMermaid = lang.toLowerCase() === 'mermaid'
  const isDelete = lang.startsWith('lumina-delete')
  const isTree = !isMermaid && (lang === 'lumina-tree' || lang === 'tree' || isAsciiTree(codeString))
  const lineCount = codeString ? codeString.split('\n').length : 0

  const parsedDemoSite = useMemo<ChatDemoSitePayload | null>(() => {
    if (lang !== 'site' && lang !== 'demo-site') return null
    try {
      const obj = JSON.parse(codeString.trim())
      if (obj && typeof obj.slug === 'string' && typeof obj.title === 'string') {
        return {
          slug: obj.slug,
          title: obj.title,
          description: typeof obj.description === 'string' ? obj.description : undefined,
          fileCount: typeof obj.fileCount === 'number' ? obj.fileCount : undefined
        }
      }
    } catch {
      // ignore malformed site payload
    }
    return null
  }, [lang, codeString])

  const parsedChatLinks = useMemo<{ items: LinkWrapperItem[]; columns: LinkCardColumns } | null>(() => {
    const linksLangMatch = LINKS_CHAT_LANG_RE.exec(lang)
    if (!linksLangMatch) return null
    const items: LinkWrapperItem[] = []
    let explicitCols: LinkCardColumns | undefined
    if (linksLangMatch[1]) {
      const n = parseInt(linksLangMatch[1], 10)
      explicitCols = Math.min(3, Math.max(1, Number.isFinite(n) ? n : 1)) as LinkCardColumns
    } else if (/^\d+$/.test(codeMeta)) {
      const n = parseInt(codeMeta, 10)
      explicitCols = Math.min(3, Math.max(1, Number.isFinite(n) ? n : 1)) as LinkCardColumns
    }
    const rawLines = codeString.split(/\r?\n/)
    for (let i = 0; i < rawLines.length; i++) {
      const trimmed = rawLines[i].trim()
      if (!trimmed) continue
      // Support ` ```links 2 ` where react-markdown puts `2` into meta or first line
      if (i === 0 && !explicitCols && /^\d+$/.test(trimmed)) {
        const n = parseInt(trimmed, 10)
        explicitCols = Math.min(3, Math.max(1, Number.isFinite(n) ? n : 1)) as LinkCardColumns
        continue
      }
      const parsed = parseGridLinkLine(trimmed)
      if (parsed) {
        items.push({ ...parsed, youtubeId: extractYouTubeId(parsed.url) })
      }
    }
    if (items.length === 0) return null
    const hasYouTube = items.some((it) => Boolean(it.youtubeId))
    const columns: LinkCardColumns =
      explicitCols ?? (hasYouTube ? 1 : (Math.min(2, Math.max(1, items.length)) as LinkCardColumns))
    return { items, columns }
  }, [lang, codeMeta, codeString])

  const isLargeCode =
    codeString.length > LARGE_CODE_CHAR_LIMIT || lineCount > LARGE_CODE_LINE_LIMIT
  const isCollapsed = userExpanded !== null ? !userExpanded : lineCount > COLLAPSE_LINE_THRESHOLD
  const isRunnableHtml =
    lang.toLowerCase() === 'html' &&
    (/<!doctype\s+html/i.test(codeString) || /<html[\s>]/i.test(codeString))

  const highlightedHtml = useMemo(() => {
    if (lang === BLOCK_MATH_LANG || isMermaid || isTree || isDelete || parsedChatLinks || parsedDemoSite || isCollapsed) return ''
    // Skip expensive synchronous hljs tokenization during active streaming or on huge code blocks
    // so the main thread never freezes while typing or scrolling.
    if (isStreaming || isLargeCode) {
      return escapeCodeHtml(codeString)
    }
    try {
      if (lang && lang !== 'text' && hljs.getLanguage(lang)) {
        return hljs.highlight(codeString, { language: lang }).value
      }
      if (lang === 'markdown') {
        return hljs.highlight(codeString, { language: 'markdown' }).value
      }
      return hljs.highlightAuto(codeString).value
    } catch {
      return escapeCodeHtml(codeString)
    }
  }, [codeString, lang, isMermaid, isTree, isDelete, parsedChatLinks, parsedDemoSite, isCollapsed, isLargeCode, isStreaming])

  const handleRunHtmlInBrowser = async (e: React.MouseEvent) => {
    e.stopPropagation()
    const api = (window as any).api
    if (!api?.saveDemoSite || !api?.getDemoSitePreviewUrl) return
    setRunningHtml(true)
    try {
      const titleMatch = codeString.match(/<title[^>]*>([^<]+)<\/title>/i)
      const title = titleMatch ? titleMatch[1].trim().slice(0, 60) : 'HTML Preview'
      const slug =
        title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 48) || 'html-preview'
      const saved = await api.saveDemoSite({
        slug,
        title,
        description: 'Live HTML preview from chat',
        files: [{ path: 'index.html', content: codeString }]
      })
      const url = saved?.previewUrl || (await api.getDemoSitePreviewUrl(saved.slug))
      if (url && !openWebModal(url, title)) openExternalUrl(url)
    } catch (err) {
      console.error('Failed to run HTML preview:', err)
    } finally {
      setRunningHtml(false)
    }
  }

  if (lang === BLOCK_MATH_LANG) {
    return <ChatMathBlock latex={codeString} />
  }

  if (isMermaid) {
    return <ChatMermaidBlock code={codeString} />
  }

  if (parsedDemoSite) {
    return <ChatDemoSiteBlock payload={parsedDemoSite} />
  }

  if (parsedChatLinks) {
    return <ChatLinkGridBlock items={parsedChatLinks.items} columns={parsedChatLinks.columns} />
  }

  if (isTree) {
    return <LuminaFolderTree rawCode={codeString} />
  }

  const displayTag = lang.toUpperCase()

  return (
    <div className="chat-code-block">
      <div className="chat-code-header">
        <div className="chat-code-header-left">
          <CodeIcon size={11} style={{ color: 'var(--text-faint)', opacity: 0.8 }} />
          <span className="chat-code-tag">{displayTag}</span>
          <span className="chat-code-stats">
            {lineCount} {lineCount === 1 ? 'line' : 'lines'}
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          {isRunnableHtml && (
            <button
              className="chat-code-copy-btn"
              onClick={handleRunHtmlInBrowser}
              disabled={runningHtml}
              title="Open preview"
              style={{
                background: 'var(--accent-color, #6366f1)',
                color: '#fff',
                borderColor: 'transparent'
              }}
            >
              <Play size={10} fill="currentColor" />
              <span>{runningHtml ? 'Opening...' : 'Run'}</span>
            </button>
          )}
          {!isDelete && lineCount > 24 && (
            <button
              className="chat-code-copy-btn"
              onClick={(e) => {
                e.stopPropagation()
                setUserExpanded(isCollapsed)
              }}
              title={isCollapsed ? 'Expand code' : 'Collapse code'}
            >
              {isCollapsed ? <ChevronRight size={11} /> : <ChevronDown size={11} />}
              <span>{isCollapsed ? 'Show' : 'Hide'}</span>
            </button>
          )}
          {!isDelete && (
            <button
              className="chat-code-copy-btn"
              onClick={async (e) => {
                e.stopPropagation()
                try {
                  await navigator.clipboard.writeText(codeString)
                  setCopied(true)
                  setTimeout(() => setCopied(false), 2000)
                } catch (err) {
                  console.error('Failed to copy: ', err)
                }
              }}
              title="Copy code"
            >
              {copied ? (
                <span className="copied-text">
                  <Check size={11} strokeWidth={3} /> COPIED
                </span>
              ) : (
                <>
                  <Copy size={11} />
                  <span>Copy</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
      {!isDelete && !isCollapsed && (
        <pre className="chat-code-pre seamless-scrollbar" style={{ contain: 'content' }}>
          <code
            className={`hljs language-${lang === 'text' ? 'markdown' : lang}`}
            dangerouslySetInnerHTML={{ __html: highlightedHtml }}
          />
        </pre>
      )}
    </div>
  )
})

export default ChatPreBlock
