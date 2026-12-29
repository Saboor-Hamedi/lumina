/**
 * sections/NotesSectionHeader.tsx
 *
 * Collapsible section header for Markdown notes (.md) and folders in FileExplorer.
 * Supports click to collapse/expand, Alt+Click to focus only Notes, and right-click
 * for section actions (New Note, New Folder, Collapse All Folders, Focus).
 */
import React from 'react'
import { ChevronRight, FileText, Plus } from 'lucide-react'
import { useI18n } from '../../../core/i18n'
import type { ExplorerSectionHeaderProps } from './types'

export const NotesSectionHeader: React.FC<ExplorerSectionHeaderProps> = React.memo(
  ({ count, collapsed, hasActiveItem = false, onToggle, onContextMenu }) => {
    const { t } = useI18n()
    return (
      <button
        type="button"
        className={`explorer-section-header is-notes ${collapsed ? 'is-collapsed' : ''} ${
          hasActiveItem ? 'has-active-item' : ''
        }`}
        aria-expanded={!collapsed}
        data-lumina-tooltip={`${t('explorer.tab.notes')} (${count})`}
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
        <span className="explorer-section-badge is-notes" aria-hidden="true">
          <FileText size={11} strokeWidth={2} />
        </span>
        <span className="explorer-section-label">{t('explorer.tab.notes')}</span>
        {collapsed && hasActiveItem && (
          <span className="explorer-section-active-dot is-notes" aria-label="Contains active tab" />
        )}
        <span
          role="button"
          tabIndex={-1}
          className="explorer-section-quick-add"
          data-lumina-tooltip={t('explorer.newNote')}
          aria-label={t('explorer.newNote')}
          onClick={(e) => {
            e.stopPropagation()
            window.dispatchEvent(new CustomEvent('trigger-new-note'))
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

NotesSectionHeader.displayName = 'NotesSectionHeader'
export default NotesSectionHeader
