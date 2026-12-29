/**
 * sections/ExplorerSectionMenu.tsx
 *
 * Right-click context menu for the 3 FileExplorer section headers
 * (Notes / Canvases / PDFs), rendered via Lumina's shared `ContextMenu`.
 */
import React, { useMemo } from 'react'
import {
  FilePlus2,
  FolderPlus,
  FoldVertical,
  Focus,
  Shapes,
  UnfoldVertical,
  Upload
} from 'lucide-react'
import ContextMenu, { type ContextMenuOption } from '../../modals/ContextMenu'
import { useI18n } from '../../../core/i18n'
import type { ExplorerSectionId } from './types'

export interface SectionContextMenuState {
  sectionId: ExplorerSectionId
  x: number
  y: number
}

export interface ExplorerSectionMenuProps {
  menu: SectionContextMenuState | null
  onClose: () => void
  onNewNote: () => void
  onNewFolder: () => void
  onCollapseAllFolders: () => void
  onFocusSection: (sectionId: ExplorerSectionId) => void
  onExpandAllSections: () => void
  onImportFiles?: () => void
}

export const ExplorerSectionMenu: React.FC<ExplorerSectionMenuProps> = React.memo(
  ({
    menu,
    onClose,
    onNewNote,
    onNewFolder,
    onCollapseAllFolders,
    onFocusSection,
    onExpandAllSections,
    onImportFiles
  }) => {
    const { t } = useI18n()
    const options = useMemo<ContextMenuOption[]>(() => {
      if (!menu) return []
      const items: ContextMenuOption[] = []

      if (menu.sectionId === 'notes') {
        items.push(
          {
            id: 'sec-new-note',
            label: t('explorer.newNote'),
            icon: <FilePlus2 size={14} />,
            onClick: onNewNote
          },
          {
            id: 'sec-new-folder',
            label: t('explorer.newFolder'),
            icon: <FolderPlus size={14} />,
            onClick: onNewFolder
          },
          {
            id: 'sec-collapse-folders',
            label: t('explorer.collapseAllFolders'),
            icon: <FoldVertical size={14} />,
            onClick: onCollapseAllFolders
          }
        )
      } else if (menu.sectionId === 'canvases') {
        items.push({
          id: 'sec-new-canvas',
          label: t('explorer.newCanvas'),
          icon: <Shapes size={14} />,
          onClick: () => window.dispatchEvent(new CustomEvent('trigger-new-canvas'))
        })
      } else if (menu.sectionId === 'pdfs' && onImportFiles) {
        items.push({
          id: 'sec-import-pdf',
          label: t('explorer.importPdfs'),
          icon: <Upload size={14} />,
          onClick: onImportFiles
        })
      }

      if (items.length > 0) {
        items.push({ id: 'sec-div', type: 'divider' })
      }

      const sectionName =
        menu.sectionId === 'canvases'
          ? t('explorer.tab.canvas')
          : menu.sectionId === 'pdfs'
            ? t('explorer.tab.pdf')
            : t('explorer.tab.notes')

      items.push(
        {
          id: 'sec-focus',
          label: sectionName,
          shortcut: 'Alt+Click',
          icon: <Focus size={14} />,
          onClick: () => onFocusSection(menu.sectionId)
        },
        {
          id: 'sec-expand-all',
          label: t('explorer.expandAllSections'),
          icon: <UnfoldVertical size={14} />,
          onClick: onExpandAllSections
        }
      )

      return items
    }, [
      menu,
      onCollapseAllFolders,
      onExpandAllSections,
      onFocusSection,
      onImportFiles,
      onNewFolder,
      onNewNote,
      t
    ])

    if (!menu) return null

    return <ContextMenu x={menu.x} y={menu.y} options={options} onClose={onClose} />
  }
)

ExplorerSectionMenu.displayName = 'ExplorerSectionMenu'
export default ExplorerSectionMenu
