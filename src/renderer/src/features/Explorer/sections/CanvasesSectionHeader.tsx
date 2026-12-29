/**
 * sections/CanvasesSectionHeader.tsx
 *
 * Collapsible section header for Lumina Canvas (.canvas) files in FileExplorer.
 * Supports click to collapse/expand, Alt+Click to focus only Canvases, and right-click
 * for section actions (New Canvas, Focus, Expand All).
 */
import React from 'react'
import { ChevronRight, Plus, Shapes } from 'lucide-react'
import { useI18n } from '../../../core/i18n'
import type { ExplorerSectionHeaderProps } from './types'

export const CanvasesSectionHeader: React.FC<ExplorerSectionHeaderProps> = React.memo(
  ({ count, collapsed, hasActiveItem = false, onToggle, onContextMenu }) => {
    const { t } = useI18n()
    return (
      <button
        type="button"
        className={`explorer-section-header is-canvases ${collapsed ? 'is-collapsed' : ''} ${
          hasActiveItem ? 'has-active-item' : ''
        }`}
        aria-expanded={!collapsed}
        data-lumina-tooltip={`${t('explorer.tab.canvas')} (${count})`}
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
        <span className="explorer-section-badge is-canvases" aria-hidden="true">
          <Shapes size={11} strokeWidth={2} />
        </span>
        <span className="explorer-section-label">{t('explorer.tab.canvas')}</span>
        {collapsed && hasActiveItem && (
          <span className="explorer-section-active-dot is-canvases" aria-label="Contains active tab" />
        )}
        <span
          role="button"
          tabIndex={-1}
          className="explorer-section-quick-add"
          data-lumina-tooltip={t('explorer.newCanvas')}
          aria-label={t('explorer.newCanvas')}
          onClick={(e) => {
            e.stopPropagation()
            window.dispatchEvent(new CustomEvent('trigger-new-canvas'))
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <Plus size={11} strokeWidth={2.2} />
        </span>
        <span className="explorer-section-count">{count}</span>
      </button>
    )
  }
)

CanvasesSectionHeader.displayName = 'CanvasesSectionHeader'
export default CanvasesSectionHeader
