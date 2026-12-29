/**
 * sections/PdfsSectionHeader.tsx
 *
 * Collapsible section header for PDF (.pdf) documents in FileExplorer.
 * Supports click to collapse/expand, Alt+Click to focus only PDFs, and right-click
 * for section actions (Import PDF, Focus, Expand All).
 */
import React from 'react'
import { BookOpen, ChevronRight, Plus } from 'lucide-react'
import type { ExplorerSectionHeaderProps } from './types'
import { useI18n } from '../../../core/i18n'
import { useWorkspaceStore } from '../../../core/store/workspaceStore'
import { enqueueManyPdfs, isPdfSnippetOrPath, resolvePdfRelativePath } from '../../media/pdf'

export const PdfsSectionHeader: React.FC<ExplorerSectionHeaderProps> = React.memo(
  ({ count, collapsed, hasActiveItem = false, onToggle, onContextMenu }) => {
    const { t } = useI18n()
    return (
      <button
        type="button"
        className={`explorer-section-header is-pdfs ${collapsed ? 'is-collapsed' : ''} ${
          hasActiveItem ? 'has-active-item' : ''
        }`}
        aria-expanded={!collapsed}
        data-lumina-tooltip={`${t('explorer.tab.pdf')} (${count})`}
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
        <span className="explorer-section-label">{t('explorer.tab.pdf')}</span>
        {collapsed && hasActiveItem && (
          <span className="explorer-section-active-dot is-pdfs" aria-label="Contains active tab" />
        )}
        <span
          role="button"
          tabIndex={-1}
          className="explorer-section-quick-add"
          data-lumina-tooltip={t('explorer.importPdfs')}
          aria-label={t('explorer.importPdfs')}
          onClick={(e) => {
            e.stopPropagation()
            void (async () => {
              const api = (window as any).api
              const paths: string[] = (await (api?.pickImportFilesDialog?.() ?? api?.pickImportFiles?.())) || []
              if (paths.length === 0 || !api?.importExternalPaths) return
              const res = await api.importExternalPaths(paths, '')
              await useWorkspaceStore.getState().loadWorkspace()
              const ids: string[] = res?.importedNoteIds || res?.importedSnippetIds || []
              if (ids.length > 0) {
                const allNotes = useWorkspaceStore.getState().notes || []
                const pdfPaths = ids
                  .map((id) => allNotes.find((n: any) => n.id === id))
                  .filter((n: any) => isPdfSnippetOrPath(n))
                  .map((n: any) => resolvePdfRelativePath(n))
                  .filter(Boolean)
                if (pdfPaths.length > 0) void enqueueManyPdfs(pdfPaths)
                const first = allNotes.find((n: any) => n.id === ids[0])
                if (first) useWorkspaceStore.getState().setSelectedNote(first)
              }
            })()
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

PdfsSectionHeader.displayName = 'PdfsSectionHeader'
export default PdfsSectionHeader
