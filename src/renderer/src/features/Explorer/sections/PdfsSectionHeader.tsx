/**
 * sections/PdfsSectionHeader.tsx
 *
 * Collapsible section header for PDF (.pdf) documents in FileExplorer.
 * Supports click to collapse/expand, Alt+Click to focus only PDFs, and right-click
 * for section actions (Import PDF, Focus, Expand All).
 */
import React from 'react'
import { BookOpen, ChevronRight } from 'lucide-react'
import type { ExplorerSectionHeaderProps } from './types'

export const PdfsSectionHeader: React.FC<ExplorerSectionHeaderProps> = React.memo(
  ({ count, collapsed, hasActiveItem = false, onToggle, onContextMenu }) => (
    <button
      type="button"
      className={`explorer-section-header is-pdfs ${collapsed ? 'is-collapsed' : ''} ${
        hasActiveItem ? 'has-active-item' : ''
      }`}
      aria-expanded={!collapsed}
      data-lumina-tooltip={`PDFs (${count}) · Alt+Click to focus · Right-click for actions`}
      onClick={(e) => {
        e.stopPropagation()
        onToggle(e)
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        e.stopPropagation()
        onContextMenu?.(e)
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <ChevronRight
        size={12}
        strokeWidth={2.2}
        className={`explorer-section-chevron ${collapsed ? '' : 'is-expanded'}`}
        aria-hidden="true"
      />
      <span className="explorer-section-badge is-pdfs" aria-hidden="true">
        <BookOpen size={11} strokeWidth={2} />
      </span>
      <span className="explorer-section-label">PDFs</span>
      {collapsed && hasActiveItem && (
        <span className="explorer-section-active-dot is-pdfs" aria-label="Contains active tab" />
      )}
      <span className="explorer-section-count">{count}</span>
    </button>
  )
)

PdfsSectionHeader.displayName = 'PdfsSectionHeader'
export default PdfsSectionHeader
