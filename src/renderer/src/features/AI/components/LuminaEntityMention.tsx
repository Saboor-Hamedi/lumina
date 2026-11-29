import React, { useMemo, useState, useRef, useEffect } from 'react'
import { createPortal } from 'react-dom'
import {
  Folder,
  FileText,
  FileCode,
  FileJson,
  Image as ImageIcon,
  BookText,
  Network,
  LayoutDashboard,
  Database,
  Terminal,
  Brain,
  ExternalLink
} from 'lucide-react'
// @ts-ignore
import { getSnippetIcon, ChromePdfIcon } from '../../Icons/FileIcon'
import {
  resolveWorkspaceEntity,
  navigateToWorkspaceEntity,
  stripLeadingEntityEmoji,
  type ResolvedWorkspaceEntity,
  type WorkspaceEntityType
} from '../services/entityResolver'
import '../css/chatMentions.css'

export interface LuminaEntityMentionProps {
  target?: string
  label?: React.ReactNode
  entity?: ResolvedWorkspaceEntity
  contextFolder?: string
  preferFolder?: boolean
  prefixAt?: boolean
  showChildCount?: boolean
  variant?: 'inline' | 'list-item' | 'folder-entry' | 'preview'
  className?: string
  onClick?: (entity: ResolvedWorkspaceEntity, e: React.MouseEvent) => void
}

/**
 * Renders the appropriate Lucide / workspace icon for a resolved entity.
 * Uses actual workspace metadata (`type`, `customIcon`, `color`, `language`, `extension`).
 */
export const renderResolvedEntityIcon = (
  entity: ResolvedWorkspaceEntity,
  size: number = 12
): React.ReactNode => {
  const colorStyle = entity.color ? { color: entity.color } : undefined

  if (entity.type === 'folder') {
    return (
      <Folder
        size={size}
        className="chat-mention-icon folder-icon"
        style={colorStyle}
      />
    )
  }

  if (entity.type === 'brain') {
    return <Brain size={size} className="chat-mention-icon brain-icon" />
  }

  if (entity.type === 'image') {
    return (
      <ImageIcon
        size={size}
        className="chat-mention-icon image-icon"
        style={colorStyle}
      />
    )
  }

  if (entity.type === 'pdf') {
    return (
      <ChromePdfIcon
        size={size}
        className="chat-mention-icon pdf-icon"
      />
    )
  }

  if (entity.type === 'diagram') {
    const isCanvas =
      entity.extension === 'canvas' ||
      entity.language === 'canvas' ||
      entity.displayName.toLowerCase().endsWith('.canvas')
    const DiagramIcon = isCanvas ? LayoutDashboard : Network
    return (
      <DiagramIcon
        size={size}
        className="chat-mention-icon diagram-icon"
        style={colorStyle}
      />
    )
  }

  if (entity.type === 'code') {
    if (entity.snippet?.customIcon) {
      return getSnippetIcon(entity.snippet, size, 'chat-mention-icon code-icon', entity.color)
    }
    const ext = (entity.extension || '').toLowerCase()
    if (ext === 'sql' || entity.language === 'sql') {
      return <Database size={size} className="chat-mention-icon code-icon" style={colorStyle} />
    }
    if (ext === 'json' || ext === 'yaml' || ext === 'yml' || ext === 'toml') {
      return <FileJson size={size} className="chat-mention-icon code-icon" style={colorStyle} />
    }
    if (ext === 'sh' || ext === 'bash' || ext === 'zsh' || ext === 'ps1') {
      return <Terminal size={size} className="chat-mention-icon code-icon" style={colorStyle} />
    }
    return <FileCode size={size} className="chat-mention-icon code-icon" style={colorStyle} />
  }

  if (entity.type === 'external') {
    return <ExternalLink size={size - 1} className="chat-mention-icon external-icon" />
  }

  if (entity.snippet?.customIcon) {
    return getSnippetIcon(entity.snippet, size, 'chat-mention-icon file-icon', entity.color)
  }

  return (
    <FileText
      size={size}
      className={`chat-mention-icon file-icon ${!entity.exists ? 'unresolved-icon' : ''}`}
      style={colorStyle}
    />
  )
}

/**
 * Helper used by `LuminaChatMessageRow` and `LuminaMention` to resolve an icon by target string or snippet.
 */
export const getEntityIconForTarget = (
  targetOrSnippet: string | any,
  size: number = 12
): React.ReactNode => {
  if (targetOrSnippet && typeof targetOrSnippet === 'object') {
    if (targetOrSnippet.isFolder || targetOrSnippet.itemType === 'folder') {
      return <Folder size={size} className="chat-mention-icon folder-icon" />
    }
    if (targetOrSnippet.isBrain) {
      return <Brain size={size} className="chat-mention-icon brain-icon" />
    }
    const resolved = resolveWorkspaceEntity(
      targetOrSnippet.id || targetOrSnippet.title || targetOrSnippet.name,
      targetOrSnippet.title || targetOrSnippet.name
    )
    return renderResolvedEntityIcon(resolved, size)
  }

  const resolved = resolveWorkspaceEntity(String(targetOrSnippet || ''))
  return renderResolvedEntityIcon(resolved, size)
}

const getEntityTypeLabel = (type: WorkspaceEntityType): string => {
  switch (type) {
    case 'folder':
      return 'Folder'
    case 'pdf':
      return 'PDF'
    case 'image':
      return 'Image'
    case 'diagram':
      return 'Diagram'
    case 'code':
      return 'Code'
    case 'brain':
      return 'Guide'
    case 'note':
      return 'Note'
    default:
      return 'Reference'
  }
}

const extractTextFromReactNode = (node: React.ReactNode): string => {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(extractTextFromReactNode).join('')
  if (React.isValidElement(node)) {
    return extractTextFromReactNode((node.props as any)?.children)
  }
  return ''
}

/**
 * LuminaEntityMention
 * Reusable, theme-aware workspace entity renderer for inline mentions, wikilinks,
 * folder entries, and structured file lists in AI responses.
 */
export const LuminaEntityMention: React.FC<LuminaEntityMentionProps> = React.memo(
  ({
    target,
    label,
    entity: propEntity,
    contextFolder,
    preferFolder,
    prefixAt = false,
    showChildCount = false,
    variant = 'inline',
    className = '',
    onClick
  }) => {
    const labelText = useMemo(() => extractTextFromReactNode(label), [label])

    const entity = useMemo(() => {
      if (propEntity) return propEntity
      return resolveWorkspaceEntity(target || labelText, labelText || undefined, {
        contextFolder,
        preferFolder
      })
    }, [propEntity, target, labelText, contextFolder, preferFolder])

    const cleanDisplay = useMemo(() => {
      const base = stripLeadingEntityEmoji(labelText || entity.displayName)
      if (prefixAt) {
        return base.replace(/^@/, '')
      }
      return base || entity.displayName
    }, [labelText, entity.displayName, prefixAt])

    const tooltipTitle = useMemo(() => {
      const typeLabel = getEntityTypeLabel(entity.type)
      if (!entity.exists) {
        return `${typeLabel}: ${entity.relativePath || cleanDisplay}`
      }
      if (entity.type === 'folder') {
        const countSuffix =
          typeof entity.childCount === 'number'
            ? ` (${entity.childCount} ${entity.childCount === 1 ? 'item' : 'items'})`
            : ''
        return `Open folder: ${entity.relativePath}${countSuffix}`
      }
      return `Open ${typeLabel.toLowerCase()}: ${entity.relativePath || cleanDisplay}`
    }, [entity, cleanDisplay])

    const [hoverCoords, setHoverCoords] = useState<{ top: number; left: number; above: boolean } | null>(null)
    const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const chipRef = useRef<HTMLSpanElement | null>(null)

    useEffect(() => {
      return () => {
        if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current)
      }
    }, [])

    const previewExcerpt = useMemo(() => {
      if (!entity.exists) return ''
      if (entity.type === 'folder') {
        const count = typeof entity.childCount === 'number' ? entity.childCount : 0
        return `${count} ${count === 1 ? 'item' : 'items'} in folder`
      }
      const rawCode = String(entity.snippet?.code || '').trim()
      if (!rawCode) return ''
      // Strip frontmatter & markdown noise for a crisp plain-text snippet
      const stripped = rawCode
        .replace(/^---[\s\S]*?---\s*/, '')
        .replace(/[#*_`~>\[\]]+/g, '')
        .replace(/\s+/g, ' ')
        .trim()
      return stripped.length > 140 ? `${stripped.slice(0, 140).trim()}…` : stripped
    }, [entity])

    const handleMouseEnter = () => {
      if (!entity.exists || variant !== 'inline') return
      if (!previewExcerpt && !entity.relativePath) return
      if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current)
      hoverTimerRef.current = setTimeout(() => {
        if (!chipRef.current) return
        const rect = chipRef.current.getBoundingClientRect()
        const above = rect.top > 130
        const left = Math.max(12, Math.min(window.innerWidth - 260, rect.left))
        setHoverCoords({
          top: above ? rect.top - 8 : rect.bottom + 8,
          left,
          above
        })
      }, 280)
    }

    const handleMouseLeave = () => {
      if (hoverTimerRef.current) {
        clearTimeout(hoverTimerRef.current)
        hoverTimerRef.current = null
      }
      setHoverCoords(null)
    }

    const handleClick = (e: React.MouseEvent) => {
      e.preventDefault()
      e.stopPropagation()
      handleMouseLeave()
      const freshEntity =
        !entity.exists && (target || labelText)
          ? resolveWorkspaceEntity(target || labelText, labelText || undefined, {
              contextFolder,
              preferFolder
            })
          : entity
      if (onClick) {
        onClick(freshEntity, e)
        return
      }
      navigateToWorkspaceEntity(freshEntity, contextFolder)
    }

    const iconSize = entity.type === 'folder' ? 11 : 11.5

    return (
      <>
      <span
        ref={chipRef}
        className={[
          'mention-chip',
          'chat-wikilink-chip',
          'chat-entity-mention',
          `entity-type-${entity.type}`,
          `entity-variant-${variant}`,
          entity.exists ? 'is-resolved' : 'is-unresolved',
          prefixAt ? 'chat-user-mention-pill' : '',
          className
        ]
          .filter(Boolean)
          .join(' ')}
        data-entity-type={entity.type}
        data-entity-path={entity.relativePath}
        data-entity-resolved={String(entity.exists)}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onClick={handleClick}
        title={tooltipTitle}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            navigateToWorkspaceEntity(entity, contextFolder)
          }
        }}
      >
        <span className="chat-mention-icon-wrapper">
          {renderResolvedEntityIcon(entity, iconSize)}
        </span>
        <span className="chat-user-mention-text chat-entity-mention-text">
          {prefixAt ? `@${cleanDisplay}` : cleanDisplay}
        </span>
        {showChildCount && entity.type === 'folder' && typeof entity.childCount === 'number' && (
          <span className="chat-entity-child-count">{entity.childCount}</span>
        )}
      </span>
      {hoverCoords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className={`chat-mention-preview-card${hoverCoords.above ? ' is-above' : ''}`}
            style={{ top: `${hoverCoords.top}px`, left: `${hoverCoords.left}px` }}
            role="tooltip"
          >
            <div className="chat-mention-preview-header">
              <span className="chat-mention-preview-icon">{renderResolvedEntityIcon(entity, 13)}</span>
              <span className="chat-mention-preview-title">{cleanDisplay}</span>
              <span className="chat-mention-preview-type">{getEntityTypeLabel(entity.type)}</span>
            </div>
            {entity.relativePath && (
              <div className="chat-mention-preview-path">{entity.relativePath}</div>
            )}
            {previewExcerpt && (
              <div className="chat-mention-preview-excerpt">{previewExcerpt}</div>
            )}
          </div>,
          document.body
        )}
      </>
    )
  }
)

export default LuminaEntityMention
