import React, { useMemo } from 'react'
import { Folder, GitBranch, Sparkles, Tag } from 'lucide-react'
import type { GraphNode } from './graphs'
import { extractNoteExcerpt } from './utils/graphAnalytics'

export interface GraphHoverCardProps {
  node: GraphNode | null
  snippet?: {
    id: string
    title?: string
    code?: string
    folderId?: string
    tags?: string[] | string
    timestamp?: number
  } | null
}

const GraphHoverCard: React.FC<GraphHoverCardProps> = React.memo(({ node, snippet }) => {
  const excerpt = useMemo(() => {
    if (!snippet?.code) return ''
    return extractNoteExcerpt(snippet.code, 155)
  }, [snippet?.code])

  if (!node) return null

  const title = (node.label || node.title || node.name || node.id || '').replace(/[*"']/g, '')
  const linkCount = node.linkCount || 0
  const isGhost = node.group === 'ghost'
  const isTag = node.group === 'tag'
  const isMention = node.group === 'mention'
  const isHub = !isGhost && (node.pageRank ?? 0) >= 0.7 && linkCount >= 2
  const folder = node.folder || snippet?.folderId || ''
  const clusterLabel = node.clusterLabel || ''
  const clusterColor = node.clusterColor || ''
  const footerHint = isGhost
    ? 'Click to create note with backlinks'
    : 'Click Open · Alt+Click Focus · Shift+Click Path'

  return (
    <div className="graph-hover-card" role="status" aria-live="polite">
      <div className="graph-hover-card-header">
        <span className="graph-hover-card-title">{title}</span>
        {isHub && (
          <span className="graph-hover-badge is-hub">
            <Sparkles size={10} />
            <span>Hub</span>
          </span>
        )}
        {isGhost && <span className="graph-hover-badge">Unresolved</span>}
        {isTag && <span className="graph-hover-badge">Tag</span>}
        {isMention && <span className="graph-hover-badge">Mention</span>}
      </div>

      {(folder || clusterLabel || node.primaryTag) && (
        <div className="graph-hover-meta-row">
          {folder && (
            <span className="graph-hover-pill">
              <Folder size={10} />
              <span>{folder}</span>
            </span>
          )}
          {clusterLabel && clusterLabel !== title && (
            <span className="graph-hover-pill">
              {clusterColor && (
                <span className="graph-hover-dot" style={{ background: clusterColor }} />
              )}
              <span>{clusterLabel}</span>
            </span>
          )}
          {node.primaryTag && (
            <span className="graph-hover-pill">
              <Tag size={10} />
              <span>#{node.primaryTag}</span>
            </span>
          )}
        </div>
      )}

      {excerpt && <p className="graph-hover-excerpt">{excerpt}</p>}

      <div className="graph-hover-footer">
        <span className="graph-hover-stat">
          <GitBranch size={10} />
          <span>
            {linkCount} {linkCount === 1 ? 'link' : 'links'}
          </span>
        </span>
        <span className="graph-hover-hint">{footerHint}</span>
      </div>
    </div>
  )
})

GraphHoverCard.displayName = 'GraphHoverCard'

export default GraphHoverCard
