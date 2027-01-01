import React, { useState, useMemo, useRef, useEffect } from 'react'
import { Book, Search, FileText, ChevronDown, Folder, X, Keyboard, Code2, Sparkles, Layers, Download } from 'lucide-react'

interface DocItem {
  path: string
  name: string
  formattedTitle: string
}

export interface DocSidebarProps {
  docs: Record<string, unknown>
  selectedDoc: string | null | undefined
  setSelectedDoc: (docPath: string) => void
  isOpen?: boolean
}

const formatDocTitle = (name: string): string => {
  const customTitles: Record<string, string> = {
    introduction: 'Introduction',
    installation: 'Installation',
    shortcuts: 'Keyboard Shortcuts',
    'how-to-ask-lumina': 'Prompt Engineering',
    'pdf-and-ai-canvas': 'Smart PDFs & Canvas',
    'knowledge-graph': 'Knowledge Graph',
    'images-and-media': 'Images & Media',
    links: 'Smart Links & Previews',
    'zen-mode-and-command-palette': 'Zen Mode & Command Palette',
    'backdrop-and-recorder': 'Backdrop & Screen Recorder',
    'telegram-bot': 'Telegram Bot',
    terminal: 'Terminal',
    language: 'Multi-Language Support',
    purpose: 'About Brinsharp',
    'quick-start': 'Quick Start Guide',
    '01-basic-syntax': '1. Basic Syntax',
    '02-code-and-syntax': '2. Code & Syntax Highlighting',
    '03-tables-and-tasklists': '3. Tables & Task Lists',
    '04-mermaid-diagrams': '4. Mermaid Diagrams',
    '05-math-and-html': '5. Math & HTML Support',
    '06-admonitions-and-advanced': '6. Callouts & Admonitions',
    '07-best-practices': '7. Best Practices & Cheat Sheet'
  }
  const key = name.toLowerCase()
  if (customTitles[key]) return customTitles[key]
  return name
    .replace(/^[0-9]+-/, '')
    .replace(/-/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
}

const formatFolderName = (folder: string): string => {
  const customFolderNames: Record<string, string> = {
    technical: 'Technical',
    references: 'Learning Markdown',
    reference: 'Learning Markdown',
    guides: 'Guides & Tutorials',
    tutorials: 'Tutorials',
    faq: 'FAQ',
    api: 'API Reference'
  }
  const key = folder.toLowerCase()
  if (customFolderNames[key]) return customFolderNames[key]
  return folder
    .replace(/^[0-9]+-/, '')
    .replace(/-/g, ' ')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
}

const getDocIcon = (path: string, name: string): React.ReactElement => {
  const lower = name.toLowerCase()
  if (lower === 'installation') {
    return <Download size={13} style={{ marginRight: '8px', opacity: 0.85, color: 'var(--text-accent)' }} />
  }
  if (lower.includes('how-to-ask-lumina')) {
    return <Sparkles size={13} style={{ marginRight: '8px', opacity: 0.85, color: 'var(--text-accent)' }} />
  }
  if (lower.includes('pdf-and-ai-canvas')) {
    return <Layers size={13} style={{ marginRight: '8px', opacity: 0.85, color: 'var(--text-accent)' }} />
  }
  if (lower.includes('shortcut')) {
    return <Keyboard size={13} style={{ marginRight: '8px', opacity: 0.7 }} />
  }
  if (lower.includes('purpose') || path.includes('technical')) {
    return <Code2 size={13} style={{ marginRight: '8px', opacity: 0.75, color: 'var(--text-accent)' }} />
  }
  if (path.includes('references/') || path.includes('reference/')) {
    return <FileText size={13} style={{ marginRight: '8px', opacity: 0.75 }} />
  }
  return <Book size={13} style={{ marginRight: '8px', opacity: 0.7 }} />
}

const FOLDER_ORDER = ['technical', 'references', 'reference', 'guides', 'tutorials', 'faq', 'api']

const GENERAL_DOC_ORDER = [
  'introduction',
  'installation',
  'shortcuts',
  'how-to-ask-lumina',
  'pdf-and-ai-canvas',
  'knowledge-graph',
  'images-and-media',
  'links',
  'zen-mode-and-command-palette',
  'backdrop-and-recorder',
  'telegram-bot',
  'terminal',
  'language'
]

const getGeneralDocRank = (name: string): number => {
  const idx = GENERAL_DOC_ORDER.indexOf(name.toLowerCase())
  return idx === -1 ? GENERAL_DOC_ORDER.length : idx
}

const DocSidebar: React.FC<DocSidebarProps> = ({ docs, selectedDoc, setSelectedDoc, isOpen = true }) => {
  const [searchQuery, setSearchQuery] = useState('')
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({})
  const activeItemRef = useRef<HTMLButtonElement | null>(null)
  const scrollContainerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const el = activeItemRef.current
    const container = scrollContainerRef.current
    if (!el || !container) return
    const elTop = el.offsetTop
    const elBottom = elTop + el.offsetHeight
    const containerTop = container.scrollTop
    const containerBottom = containerTop + container.clientHeight

    if (elTop < containerTop) {
      container.scrollTo({ top: elTop - 8, behavior: 'smooth' })
    } else if (elBottom > containerBottom) {
      container.scrollTo({ top: elBottom - container.clientHeight + 8, behavior: 'smooth' })
    }
  }, [selectedDoc])

  const toggleFolder = (folderKey: string): void => {
    setCollapsedFolders((prev) => ({
      ...prev,
      [folderKey]: !prev[folderKey]
    }))
  }

  const { generalDocs, folderSections, totalResults } = useMemo(() => {
    const general: DocItem[] = []
    const sections: Record<string, DocItem[]> = {}
    const query = searchQuery.toLowerCase().trim()
    const ignoredFiles = ['refrences.md', 'lumina.md', 'scope.md', 'changelog.md', 'purpose.md', 'skill.md']

    Object.keys(docs)
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
      .forEach((path) => {
        if (path.startsWith('specs/') || path.startsWith('technical/')) return
        const parts = path.split('/')
        const filename = parts[parts.length - 1]
        if (ignoredFiles.includes(filename.toLowerCase())) return

        const name = filename.replace(/\.md$/, '')
        const formattedTitle = formatDocTitle(name)

        if (
          query &&
          !name.toLowerCase().includes(query) &&
          !formattedTitle.toLowerCase().includes(query) &&
          !path.toLowerCase().includes(query)
        ) {
          return
        }

        if (filename.toLowerCase() === 'purpose.md' || parts[0].toLowerCase() === 'technical') {
          const folderKey = 'technical'
          if (!sections[folderKey]) {
            sections[folderKey] = []
          }
          sections[folderKey].push({ path, name, formattedTitle })
        } else if (parts.length > 1) {
          const folderKey = parts[0]
          if (!sections[folderKey]) {
            sections[folderKey] = []
          }
          sections[folderKey].push({ path, name, formattedTitle })
        } else {
          general.push({ path, name, formattedTitle })
        }
      })

    general.sort((a, b) => {
      const rankDiff = getGeneralDocRank(a.name) - getGeneralDocRank(b.name)
      if (rankDiff !== 0) return rankDiff
      return a.formattedTitle.localeCompare(b.formattedTitle, undefined, { numeric: true, sensitivity: 'base' })
    })

    let count = general.length
    for (const key in sections) {
      count += sections[key].length
    }

    return { generalDocs: general, folderSections: sections, totalResults: count }
  }, [docs, searchQuery])

  const sortedFolderEntries = useMemo(() => {
    return Object.entries(folderSections).sort(([a], [b]) => {
      const idxA = FOLDER_ORDER.indexOf(a.toLowerCase())
      const idxB = FOLDER_ORDER.indexOf(b.toLowerCase())
      if (idxA !== -1 && idxB !== -1) return idxA - idxB
      if (idxA !== -1) return -1
      if (idxB !== -1) return 1
      return a.localeCompare(b)
    })
  }, [folderSections])

  return (
    <div className={`docs-sidebar ${isOpen ? '' : 'closed'}`}>
      <div className="docs-sidebar-header">
        <div className="docs-search-wrapper">
          <Search size={13} className="docs-search-icon" />
          <input
            type="text"
            className="docs-search-input"
            placeholder="Search documentation..."
            aria-label="Search documentation"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button
              type="button"
              className="docs-search-clear"
              onClick={() => setSearchQuery('')}
              title="Clear search"
              aria-label="Clear search"
            >
              <X size={12} />
            </button>
          )}
        </div>
      </div>

      <div ref={scrollContainerRef} className="docs-sidebar-scrollable">
        {generalDocs.length > 0 && (
          <div className="docs-sidebar-group">
            <div className="docs-sidebar-group-title">
              <span>General</span>
            </div>
            <div className="docs-sidebar-group-items">
              {generalDocs.map(({ path, name, formattedTitle }) => (
                <button
                  key={path}
                  type="button"
                  ref={selectedDoc === path ? activeItemRef : null}
                  className={`docs-sidebar-item ${selectedDoc === path ? 'active' : ''}`}
                  onClick={() => setSelectedDoc(path)}
                  aria-current={selectedDoc === path ? 'page' : undefined}
                >
                  {getDocIcon(path, name)}
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {formattedTitle}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {sortedFolderEntries.map(([folderKey, items]) => {
          const isCollapsed = Boolean(collapsedFolders[folderKey])
          return (
            <div className="docs-sidebar-group" key={folderKey}>
              <button
                type="button"
                className="docs-sidebar-folder"
                onClick={() => toggleFolder(folderKey)}
                aria-label={`Toggle ${formatFolderName(folderKey)}`}
                aria-expanded={!isCollapsed || Boolean(searchQuery)}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
                  <Folder size={14} style={{ color: 'var(--text-accent)', flexShrink: 0 }} />
                  <span style={{ whiteSpace: 'nowrap', fontSize: '12px', fontWeight: 600, flexShrink: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {formatFolderName(folderKey)}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                  <span
                    style={{
                      fontSize: '10px',
                      opacity: 0.6,
                      fontWeight: 700,
                      padding: '1px 5px',
                      borderRadius: '2px',
                      background: 'var(--bg-active, rgba(127, 127, 127, 0.12))'
                    }}
                  >
                    {items.length}
                  </span>
                  <ChevronDown
                    size={13}
                    className={`docs-folder-chevron ${isCollapsed && !searchQuery ? 'collapsed' : ''}`}
                  />
                </div>
              </button>

              {(!isCollapsed || searchQuery) && (
                <div className="docs-sidebar-subitems-wrap">
                  {items.map(({ path, name, formattedTitle }) => (
                    <button
                      key={path}
                      type="button"
                      className={`docs-sidebar-item docs-sidebar-subitem ${selectedDoc === path ? 'active' : ''}`}
                      onClick={() => setSelectedDoc(path)}
                      aria-current={selectedDoc === path ? 'page' : undefined}
                    >
                      {getDocIcon(path, name)}
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0, flex: 1 }}>
                        {formattedTitle}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )
        })}

        {totalResults === 0 && (
          <div
            style={{
              padding: '24px 16px',
              textAlign: 'center',
              color: 'var(--text-faint)',
              fontSize: '12px'
            }}
          >
            No documents found matching "{searchQuery}".
          </div>
        )}
      </div>
    </div>
  )
}

export default React.memo(DocSidebar)
