/**
 * sections/NotesSectionHeader.tsx
 *
 * Collapsible section header for Markdown notes (.md) and folders in FileExplorer.
 */
import React from 'react'
import { ChevronRight, FileText } from 'lucide-react'
import type { ExplorerSectionHeaderProps } from './types'

export const NotesSectionHeader: React.FC<ExplorerSectionHeaderProps> = React.memo(
  ({ count, collapsed, onToggle }) => (
    <button
      type="button"
      className={`explorer-section-header ${collapsed ? 'is-collapsed' : ''}`}
      aria-expanded={!collapsed}
      onClick={(e) => {
        e.stopPropagation()
        onToggle()
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <ChevronRight
        size={12}
        strokeWidth={2}
        className={`explorer-section-chevron ${collapsed ? '' : 'is-expanded'}`}
        aria-hidden="true"
      />
      <FileText size={12} strokeWidth={1.85} className="explorer-section-icon is-notes" aria-hidden="true" />
      <span className="explorer-section-label">Notes</span>
      <span className="explorer-section-count">{count}</span>
    </button>
  )
)

NotesSectionHeader.displayName = 'NotesSectionHeader'
export default NotesSectionHeader
