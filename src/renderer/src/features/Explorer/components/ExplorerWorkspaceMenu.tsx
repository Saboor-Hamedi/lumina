/**
 * ExplorerWorkspaceMenu.tsx
 *
 * Parallel flyout menu anchored beside the left FileExplorer sidebar.
 *
 * Architecture:
 * - Reuses Lumina's shared `ContextMenu` portal component (`features/modals/ContextMenu.tsx`)
 *   with `hideBackdrop` enabled so hover handoff between `ExplorerHeader`'s "Workspace" button
 *   and this menu works smoothly without pointer interception.
 * - Exposes vault/workspace commands (New Folder, New Canvas, Refresh Explorer, Collapse All,
 *   Lumina AI, Knowledge Graph, Terminal, Themes) without cluttering the sidebar header.
 */
import React, { useMemo } from 'react'
import {
  FolderPlus,
  Shapes,
  RefreshCw,
  FoldVertical,
  Sparkles,
  Network,
  Terminal,
  Palette
} from 'lucide-react'
import ContextMenu, { type ContextMenuOption } from '../../modals/ContextMenu'
import { useI18n } from '../../../core/i18n'

export interface ExplorerWorkspaceMenuProps {
  /** Viewport coordinates (right edge of the sidebar + gap) when open; null when closed. */
  anchor: { x: number; y: number } | null
  isLoading?: boolean
  onClose: () => void
  /** Hover-bridge handlers shared with ExplorerHeader to prevent flicker across the gap. */
  onMouseEnter?: React.MouseEventHandler<HTMLDivElement>
  onMouseLeave?: React.MouseEventHandler<HTMLDivElement>
  onNewFolder: () => void
  onRefresh: () => void
  onCollapseAll: () => void
}

export const ExplorerWorkspaceMenu: React.FC<ExplorerWorkspaceMenuProps> = ({
  anchor,
  isLoading,
  onClose,
  onMouseEnter,
  onMouseLeave,
  onNewFolder,
  onRefresh,
  onCollapseAll
}) => {
  const { t } = useI18n()
  const options = useMemo<ContextMenuOption[]>(
    () => [
      {
        id: 'new-folder',
        label: t('explorer.newFolder'),
        icon: <FolderPlus size={14} />,
        onClick: onNewFolder
      },
      {
        id: 'new-canvas',
        label: t('explorer.newCanvas'),
        icon: <Shapes size={14} />,
        onClick: () => window.dispatchEvent(new CustomEvent('trigger-new-canvas'))
      },
      { id: 'div-1', type: 'divider' },
      {
        id: 'refresh-explorer',
        label: isLoading ? t('explorer.refreshing') : t('explorer.refreshExplorer'),
        icon: <RefreshCw size={14} />,
        disabled: Boolean(isLoading),
        onClick: onRefresh
      },
      {
        id: 'collapse-all',
        label: t('explorer.collapseAllFolders'),
        icon: <FoldVertical size={14} />,
        onClick: onCollapseAll
      },
      { id: 'div-2', type: 'divider' },
      {
        id: 'open-lumina-ai',
        label: 'Brinsharp AI',
        icon: <Sparkles size={14} />,
        onClick: () => window.dispatchEvent(new CustomEvent('open-ai-chat'))
      },
      {
        id: 'open-graph',
        label: 'Knowledge Graph',
        icon: <Network size={14} />,
        onClick: () => window.dispatchEvent(new CustomEvent('open-graph-tab'))
      },
      {
        id: 'toggle-terminal',
        label: 'Terminal',
        icon: <Terminal size={14} />,
        onClick: () => window.dispatchEvent(new CustomEvent('toggle-terminal'))
      },
      {
        id: 'open-themes',
        label: t('settings.look.themeGallery'),
        icon: <Palette size={14} />,
        onClick: () => window.dispatchEvent(new CustomEvent('open-theme-modal'))
      }
    ],
    [isLoading, onCollapseAll, onNewFolder, onRefresh, t]
  )

  if (!anchor) return null

  return (
    <ContextMenu
      x={anchor.x}
      y={anchor.y}
      options={options}
      onClose={onClose}
      hideBackdrop
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    />
  )
}

export default React.memo(ExplorerWorkspaceMenu)
