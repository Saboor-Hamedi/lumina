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
  onToggleSection?: (sectionId: ExplorerSectionId) => void
}

export const ExplorerSectionRow: React.FC<ExplorerSectionRowProps> = React.memo(
  ({ id, count, collapsed, isSubsequent, onToggleSection }) => {
    const handleToggle = useCallback(() => {
      onToggleSection?.(id)
    }, [id, onToggleSection])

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
          <CanvasesSectionHeader count={count} collapsed={collapsed} onToggle={handleToggle} />
        ) : id === 'pdfs' ? (
          <PdfsSectionHeader count={count} collapsed={collapsed} onToggle={handleToggle} />
        ) : (
          <NotesSectionHeader count={count} collapsed={collapsed} onToggle={handleToggle} />
        )}
      </div>
    )
  }
)

ExplorerSectionRow.displayName = 'ExplorerSectionRow'
export default ExplorerSectionRow
