import React, { memo } from 'react'
import { Calendar } from 'lucide-react'
import ToolTip from '../../../components/atoms/ToolTip'
import { useI18n } from '../../../core/i18n'
import { useSettingsStore } from '../../../core/store/SettingStore'
import { useSidebarViewStore, toggleSidebarView } from '../sidebarViewStore'

export interface DailyNotesProps {
  isActivityBar?: boolean
  tooltipPosition?: 'left' | 'right' | 'bottom'
}

const DailyNotes: React.FC<DailyNotesProps> = memo(({ isActivityBar = false, tooltipPosition }) => {
  const { t } = useI18n()
  const isLeftOpen = useSettingsStore((s: any) => s.settings?.sidebar?.isLeftOpen ?? true)
  const activeActivityItem = useSidebarViewStore((s) => s.activeActivityItem)
  const isTemplatesActive = isLeftOpen && activeActivityItem === 'templates'

  const handleDailyNote = () => {
    toggleSidebarView('templates')
  }

  return (
    <ToolTip text={t('activity.dailyNote')} position={tooltipPosition ?? (isActivityBar ? 'right' : 'bottom')}>
      <button
        type="button"
        className={
          isActivityBar ? `activity-bar-btn ${isTemplatesActive ? 'active' : ''}` : 'new-note-btn'
        }
        onClick={handleDailyNote}
        style={isActivityBar ? undefined : { flex: 1, minWidth: 0, justifyContent: 'center' }}
        aria-label={t('activity.dailyNote')}
      >
        <Calendar size={isActivityBar ? 16 : 13} style={{ flexShrink: 0 }} />
        {!isActivityBar && (
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {t('activity.dailyNote')}
          </span>
        )}
      </button>
    </ToolTip>
  )
})

DailyNotes.displayName = 'DailyNotes'

export default DailyNotes
