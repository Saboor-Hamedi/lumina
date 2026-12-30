/**
 * ExplorerHeader.tsx
 *
 * Minimal, borderless top navigation header for Lumina's File Explorer sidebar.
 *
 * Structure:
 * 1. "New Note" button — triggers inline note creation in the last clicked folder (or vault root).
 * 2. "Workspace" button — opens `ExplorerWorkspaceMenu` right beside the sidebar on hover
 *    (with click toggle fallback for touch/keyboard users).
 *
 * Hover-Bridge Pattern:
 * - Entering the "Workspace" button cancels any pending close timer and anchors the parallel
 *   `ExplorerWorkspaceMenu` at `(rect.right + 6, rect.top)`.
 * - Leaving either the button or the menu starts a 160ms grace timer (`HOVER_CLOSE_DELAY_MS`)
 *   so the user can cross the gap between the sidebar and the flyout menu without flicker.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { BarChart3, ChevronsDownUp, ChevronsUpDown, SquarePen, Folder, ChevronRight } from 'lucide-react'
import { ExplorerWorkspaceMenu } from './ExplorerWorkspaceMenu'
import { WorkspaceStat } from './WorkspaceStat'
import { useI18n } from '../../../core/i18n'
import ToolTip from '../../../components/atoms/ToolTip'

/** Grace period (ms) allowing pointer travel from Workspace button into the parallel flyout menu. */
const HOVER_CLOSE_DELAY_MS = 160

export interface ExplorerHeaderProps {
  setSidebarFocus?: (val: string | null) => void
  setCreating: (val: { type: 'file' | 'folder'; parentId?: string | null } | null) => void
  allSnippets: any[]
  lastClickedFolder?: string | null
  expandedFolders?: Set<string>
  allFolders?: string[]
  setExpandedFolders: (fn: (prev: Set<string>) => Set<string>) => void
  loadWorkspace: () => void
  isLoading?: boolean
  collapseAllFolders: () => void
}

export const ExplorerHeader: React.FC<ExplorerHeaderProps> = ({
  setSidebarFocus,
  setCreating,
  lastClickedFolder,
  expandedFolders,
  allFolders = [],
  setExpandedFolders,
  loadWorkspace,
  isLoading,
  collapseAllFolders
}) => {
  const { t } = useI18n()
  const [menuAnchor, setMenuAnchor] = useState<{ x: number; y: number } | null>(null)
  const [isStatsOpen, setIsStatsOpen] = useState(false)
  const menuBtnRef = useRef<HTMLButtonElement | null>(null)
  const statsBtnRef = useRef<HTMLButtonElement | null>(null)
  const closeTimerRef = useRef<number | null>(null)

  const hasExpandedFolder = Boolean(expandedFolders && expandedFolders.size > 0)
  const collapseTooltip = hasExpandedFolder
    ? t('explorer.collapseAllFolders')
    : t('explorer.expandAllSections')

  const cancelScheduledClose = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }, [])

  const scheduleClose = useCallback(() => {
    cancelScheduledClose()
    closeTimerRef.current = window.setTimeout(() => {
      setMenuAnchor(null)
      closeTimerRef.current = null
    }, HOVER_CLOSE_DELAY_MS)
  }, [cancelScheduledClose])

  const openWorkspaceMenu = useCallback(() => {
    cancelScheduledClose()
    const rect = menuBtnRef.current?.getBoundingClientRect()
    if (!rect) return
    setMenuAnchor({ x: Math.round(rect.right + 6), y: Math.round(rect.top) })
  }, [cancelScheduledClose])

  const closeWorkspaceMenu = useCallback(() => {
    cancelScheduledClose()
    setMenuAnchor(null)
  }, [cancelScheduledClose])

  useEffect(() => {
    return () => cancelScheduledClose()
  }, [cancelScheduledClose])

  const handleNewNote = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation()
      closeWorkspaceMenu()
      const targetParent = lastClickedFolder || ''
      setCreating({ type: 'file', parentId: targetParent })
      if (targetParent) {
        setExpandedFolders((prev) => new Set(prev).add(targetParent))
      }
    },
    [closeWorkspaceMenu, lastClickedFolder, setCreating, setExpandedFolders]
  )

  const handleToggleWorkspaceMenu = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation()
      cancelScheduledClose()
      setMenuAnchor((prev) => {
        if (prev) return null
        const rect = menuBtnRef.current?.getBoundingClientRect()
        if (!rect) return null
        return { x: Math.round(rect.right + 6), y: Math.round(rect.top) }
      })
    },
    [cancelScheduledClose]
  )

  const handleNewFolder = useCallback(() => {
    const targetParent = lastClickedFolder || null
    setCreating({ type: 'folder', parentId: targetParent })
    if (targetParent) {
      setExpandedFolders((prev) => new Set(prev).add(targetParent))
    }
  }, [lastClickedFolder, setCreating, setExpandedFolders])

  return (
    <div
      className="explorer-header-container"
      onClick={(e) => {
        e.stopPropagation()
        if (setSidebarFocus) setSidebarFocus(null)
      }}
      onPointerDown={(e) => {
        e.stopPropagation()
        if (setSidebarFocus) setSidebarFocus(null)
      }}
    >
      {/* Borderless sidebar action buttons */}
      <div className="explorer-primary-action-wrap">
        <div style={{ display: 'flex', alignItems: 'center', width: '100%', gap: '2px' }}>
          <button
            type="button"
            className="explorer-nav-action-btn is-new-note"
            style={{ flex: 1, minWidth: 0 }}
            onClick={handleNewNote}
            aria-label="New Note"
          >
            <span className="explorer-nav-action-icon" aria-hidden="true">
              <SquarePen size={14} strokeWidth={1.85} />
            </span>
            <span className="explorer-nav-action-label">{t('explorer.newNote')}</span>
          </button>

          <ToolTip text={collapseTooltip} position="bottom">
            <button
              type="button"
              className="explorer-nav-action-btn"
              style={{ width: '26px', padding: 0, justifyContent: 'center', flexShrink: 0, opacity: hasExpandedFolder ? 0.7 : 1 }}
              onClick={(e) => {
                e.stopPropagation()
                closeWorkspaceMenu()
                if (hasExpandedFolder) {
                  collapseAllFolders()
                } else {
                  setExpandedFolders(() => new Set(allFolders))
                  window.dispatchEvent(new CustomEvent('lumina-expand-all-sections'))
                }
              }}
              aria-label={collapseTooltip}
            >
              {hasExpandedFolder ? (
                <ChevronsDownUp size={13} strokeWidth={1.9} />
              ) : (
                <ChevronsUpDown size={13} strokeWidth={1.9} />
              )}
            </button>
          </ToolTip>
        </div>

        <button
          ref={menuBtnRef}
          type="button"
          className={`explorer-nav-action-btn is-workspace ${menuAnchor ? 'is-open' : ''}`}
          onMouseEnter={openWorkspaceMenu}
          onMouseLeave={scheduleClose}
          onClick={handleToggleWorkspaceMenu}
          aria-label="Workspace actions"
          aria-haspopup="menu"
          aria-expanded={Boolean(menuAnchor)}
        >
          <span className="explorer-nav-action-icon" aria-hidden="true">
            <Folder size={14} strokeWidth={1.85} />
          </span>
          <span className="explorer-nav-action-label">{t('settings.tab.workspace')}</span>
          <ChevronRight size={13} className="explorer-nav-action-chevron" aria-hidden="true" />
        </button>

        <button
          ref={statsBtnRef}
          type="button"
          className={`explorer-nav-action-btn is-stats ${isStatsOpen ? 'is-open' : ''}`}
          onClick={(e) => {
            e.stopPropagation()
            closeWorkspaceMenu()
            setIsStatsOpen((prev) => !prev)
          }}
          aria-label={t('stats.title')}
          aria-expanded={isStatsOpen}
        >
          <span className="explorer-nav-action-icon" aria-hidden="true">
            <BarChart3 size={14} strokeWidth={1.85} />
          </span>
          <span className="explorer-nav-action-label">{t('stats.title')}</span>
        </button>
      </div>

      <WorkspaceStat
        isOpen={isStatsOpen}
        onClose={() => setIsStatsOpen(false)}
        anchorRef={statsBtnRef}
      />

      <ExplorerWorkspaceMenu
        anchor={menuAnchor}
        isLoading={isLoading}
        onClose={closeWorkspaceMenu}
        onMouseEnter={cancelScheduledClose}
        onMouseLeave={scheduleClose}
        onNewFolder={handleNewFolder}
        onRefresh={loadWorkspace}
        onCollapseAll={collapseAllFolders}
      />
    </div>
  )
}

export default React.memo(ExplorerHeader)
