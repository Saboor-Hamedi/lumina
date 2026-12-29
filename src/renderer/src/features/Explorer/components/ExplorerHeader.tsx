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
import { SquarePen, Folder, ChevronRight } from 'lucide-react'
import { ExplorerWorkspaceMenu } from './ExplorerWorkspaceMenu'
import { useI18n } from '../../../core/i18n'

/** Grace period (ms) allowing pointer travel from Workspace button into the parallel flyout menu. */
const HOVER_CLOSE_DELAY_MS = 160

export interface ExplorerHeaderProps {
  setSidebarFocus?: (val: string | null) => void
  setCreating: (val: { type: 'file' | 'folder'; parentId?: string | null } | null) => void
  allSnippets: any[]
  lastClickedFolder?: string | null
  setExpandedFolders: (fn: (prev: Set<string>) => Set<string>) => void
  loadWorkspace: () => void
  isLoading?: boolean
  collapseAllFolders: () => void
}

export const ExplorerHeader: React.FC<ExplorerHeaderProps> = ({
  setSidebarFocus,
  setCreating,
  lastClickedFolder,
  setExpandedFolders,
  loadWorkspace,
  isLoading,
  collapseAllFolders
}) => {
  const { t } = useI18n()
  const [menuAnchor, setMenuAnchor] = useState<{ x: number; y: number } | null>(null)
  const menuBtnRef = useRef<HTMLButtonElement | null>(null)
  const closeTimerRef = useRef<number | null>(null)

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
        <button
          type="button"
          className="explorer-nav-action-btn"
          onClick={handleNewNote}
          aria-label="New Note"
        >
          <span className="explorer-nav-action-icon" aria-hidden="true">
            <SquarePen size={14} strokeWidth={1.85} />
          </span>
          <span className="explorer-nav-action-label">{t('explorer.newNote')}</span>
        </button>

        <button
          ref={menuBtnRef}
          type="button"
          className={`explorer-nav-action-btn ${menuAnchor ? 'is-open' : ''}`}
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
      </div>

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
