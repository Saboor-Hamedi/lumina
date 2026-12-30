/**
 * ============================================================================
 * NoteNumbers Component
 * ============================================================================
 * Clean, interactive counter badge for the File Explorer header.
 * Displays live note count or filtered search tally, and opens the
 * Vault Details inspector card on click.
 * ============================================================================
 */

import React, { useState, useRef } from 'react'
import { BarChart3 } from 'lucide-react'
import ToolTip from '../../../components/atoms/ToolTip'
import { useI18n } from '../../../core/i18n'
import WorkspaceStat from './WorkspaceStat'

export interface NoteNumbersProps {
  count?: number
  total?: number
  isQueryActive?: boolean
}

export const NoteNumbers: React.FC<NoteNumbersProps> = ({ count = 0, total, isQueryActive }) => {
  const { t } = useI18n()
  const [isStatsOpen, setIsStatsOpen] = useState(false)
  const badgeRef = useRef<HTMLButtonElement | null>(null)

  if (count === undefined && total === undefined) return null

  const text =
    isQueryActive && total !== undefined
      ? `${count} / ${total} ${t('explorer.tab.notes')}`
      : count === 1
        ? t('explorer.noteCountSingle', { count })
        : t('explorer.noteCountPlural', { count })

  return (
    <div className="relative inline-block" style={{ position: 'relative' }}>
      <ToolTip text={t('explorer.viewWorkspaceDetails')} position="bottom">
        <button
          ref={badgeRef}
          type="button"
          className={`explorer-note-numbers ${isQueryActive ? 'is-searching' : ''}`}
          onClick={(e) => {
            e.stopPropagation()
            setIsStatsOpen((prev) => !prev)
          }}
          style={{
            background: 'transparent',
            border: 'none',
            padding: '2px 6px',
            borderRadius: '4px',
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            fontSize: '11px',
            color: isStatsOpen ? 'var(--text-main, #f8fafc)' : 'var(--text-muted, #94a3b8)',
            transition: 'color 0.15s ease, background-color 0.15s ease'
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.color = 'var(--text-main, #f8fafc)'
            e.currentTarget.style.background = 'color-mix(in srgb, var(--text-main) 6%, transparent)'
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.color = isStatsOpen
              ? 'var(--text-main, #f8fafc)'
              : 'var(--text-muted, #94a3b8)'
            e.currentTarget.style.background = 'transparent'
          }}
          aria-label={t('explorer.viewWorkspaceDetails')}
          aria-expanded={isStatsOpen}
        >
          <BarChart3 size={11} strokeWidth={2} style={{ opacity: 0.8, flexShrink: 0 }} />
          <span>{text}</span>
        </button>
      </ToolTip>

      <WorkspaceStat
        isOpen={isStatsOpen}
        onClose={() => setIsStatsOpen(false)}
        anchorRef={badgeRef}
      />
    </div>
  )
}

export default React.memo(NoteNumbers)
