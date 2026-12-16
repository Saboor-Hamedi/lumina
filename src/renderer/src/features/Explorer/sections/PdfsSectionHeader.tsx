/**
 * sections/PdfsSectionHeader.tsx
 *
 * Collapsible section header for PDF (.pdf) documents in FileExplorer.
 */
import React from 'react'
import { BookOpen, ChevronRight } from 'lucide-react'
import type { ExplorerSectionHeaderProps } from './types'

export const PdfsSectionHeader: React.FC<ExplorerSectionHeaderProps> = React.memo(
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
      <BookOpen size={12} strokeWidth={1.85} className="explorer-section-icon is-pdfs" aria-hidden="true" />
      <span className="explorer-section-label">PDFs</span>
      <span className="explorer-section-count">{count}</span>
    </button>
  )
)

PdfsSectionHeader.displayName = 'PdfsSectionHeader'
export default PdfsSectionHeader
