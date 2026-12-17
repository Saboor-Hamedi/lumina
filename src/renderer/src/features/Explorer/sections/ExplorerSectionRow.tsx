/**
 * sections/ExplorerSectionRow.tsx
 *
 * Virtualized section-row dispatcher rendered by `ExplorerVirtuosoList`.
 * Delegates each section (`notes`, `canvases`, `pdfs`) to its own dedicated header file.
 */
import React, { useCallback } from 'react'
import { NotesSectionHeader } from './NotesSectionHeader'
import { CanvasesSectionHeader } from './CanvasesSectionHeader'
import { PdfsSectionHeader } from './PdfsSectionHeader'
import type { ExplorerSectionId } from './types'

export interface ExplorerSectionRowProps {
  id: ExplorerSectionId
  count: number
  collapsed: boolean
  isSubsequent: boolean
  hasActiveItem?: boolean
  onToggleSection?: (sectionId: ExplorerSectionId, e?: React.MouseEvent) => void
  onSectionContextMenu?: (sectionId: ExplorerSectionId, e: React.MouseEvent) => void
}

export const ExplorerSectionRow: React.FC<ExplorerSectionRowProps> = React.memo(
  ({
    id,
    count,
    collapsed,
    isSubsequent,
    hasActiveItem = false,
    onToggleSection,
    onSectionContextMenu
  }) => {
    const handleToggle = useCallback(
      (e: React.MouseEvent) => {
        onToggleSection?.(id, e)
      },
      [id, onToggleSection]
    )

    const handleContextMenu = useCallback(
      (e: React.MouseEvent) => {
        onSectionContextMenu?.(id, e)
      },
      [id, onSectionContextMenu]
    )

    return (
      <div
        className={`explorer-section-row is-${id} ${isSubsequent ? 'is-subsequent' : ''}`}
        style={{
          boxSizing: 'border-box',
          contain: 'layout style',
          transform: 'translateZ(0)'
        }}
      >
        {id === 'canvases' ? (
          <CanvasesSectionHeader
            count={count}
            collapsed={collapsed}
            hasActiveItem={hasActiveItem}
            onToggle={handleToggle}
            onContextMenu={handleContextMenu}
          />
        ) : id === 'pdfs' ? (
          <PdfsSectionHeader
            count={count}
            collapsed={collapsed}
            hasActiveItem={hasActiveItem}
            onToggle={handleToggle}
            onContextMenu={handleContextMenu}
          />
        ) : (
          <NotesSectionHeader
            count={count}
            collapsed={collapsed}
            hasActiveItem={hasActiveItem}
            onToggle={handleToggle}
            onContextMenu={handleContextMenu}
          />
        )}
      </div>
    )
  }
)

ExplorerSectionRow.displayName = 'ExplorerSectionRow'
export default ExplorerSectionRow
