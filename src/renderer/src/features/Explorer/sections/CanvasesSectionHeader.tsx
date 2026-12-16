/**
 * sections/CanvasesSectionHeader.tsx
 *
 * Collapsible section header for Lumina Canvas (.canvas) files in FileExplorer.
 */
import React from 'react'
import { ChevronRight, Shapes } from 'lucide-react'
import type { ExplorerSectionHeaderProps } from './types'

export const CanvasesSectionHeader: React.FC<ExplorerSectionHeaderProps> = React.memo(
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
      <Shapes size={12} strokeWidth={1.85} className="explorer-section-icon is-canvases" aria-hidden="true" />
      <span className="explorer-section-label">Canvases</span>
      <span className="explorer-section-count">{count}</span>
    </button>
  )
)

CanvasesSectionHeader.displayName = 'CanvasesSectionHeader'
export default CanvasesSectionHeader
