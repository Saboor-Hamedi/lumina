import React, { useCallback } from 'react'
import { Bell } from 'lucide-react'
import {
  useSettingsStore,
  type NotificationPosition,
  type NotificationDuration
} from '../../core/store/SettingStore'
import Toggle from '../../components/toggle'
import { useI18n, type TranslationKey } from '../../core/i18n'

const DURATION_OPTIONS: Array<{ id: NotificationDuration; labelKey: TranslationKey; hint: string }> = [
  { id: 'short', labelKey: 'settings.notif.short', hint: '1.5s' },
  { id: 'medium', labelKey: 'settings.notif.medium', hint: '3s' },
  { id: 'long', labelKey: 'settings.notif.long', hint: '5s' }
]

const POSITION_OPTIONS: Array<{ id: NotificationPosition; labelKey: TranslationKey }> = [
  { id: 'top-left', labelKey: 'settings.notif.pos.topLeft' },
  { id: 'top-center', labelKey: 'settings.notif.pos.topCenter' },
  { id: 'top-right', labelKey: 'settings.notif.pos.topRight' },
  { id: 'bottom-left', labelKey: 'settings.notif.pos.bottomLeft' },
  { id: 'bottom-center', labelKey: 'settings.notif.pos.bottomCenter' },
  { id: 'bottom-right', labelKey: 'settings.notif.pos.bottomRight' }
]

/**
 * SettingNotifications Component
 * Controls global notification visibility, screen placement (6 anchor positions),
 * and per-category notification toggles.
 */
export const SettingNotifications: React.FC = () => {
  const { settings, updateSetting } = useSettingsStore()
  const { t } = useI18n()

  const enabled = settings.notificationsEnabled ?? true
  const position: NotificationPosition = settings.notificationPosition || 'bottom-center'
  const duration: NotificationDuration = settings.notificationDuration || 'medium'
  const autoSave = settings.autoSave ?? true
  const notifyOnNoteSave = settings.notifyOnNoteSave ?? true
  const notifyOnSettingSave = settings.notifyOnSettingSave ?? true
  const notifyOnUpdates = settings.notifyOnUpdates ?? true
  const notifyOnWorkspaceEvents = settings.notifyOnWorkspaceEvents ?? true

  const handlePreview = useCallback(() => {
    window.dispatchEvent(
      new CustomEvent('show-toast', {
        detail: {
          message: 'Notification preview',
          type: 'info',
          duration: 2000
        }
      })
    )
  }, [])

  return (
    <div className="settings-pane">
      <div className="settings-pane-header">
        <div className="settings-pane-header-info">
          <h2 className="settings-pane-title">{t('settings.notif.title')}</h2>
          <p className="settings-pane-subtitle">
            {t('settings.notif.subtitle')}
          </p>
        </div>
        <button
          type="button"
          className="settings-action-btn"
          onClick={handlePreview}
          disabled={!enabled}
          title="Preview notification at current position"
        >
          <Bell size={12} />
          <span>{t('settings.notif.preview')}</span>
        </button>
      </div>

      {/* Master Toggle */}
      <section>
        <h3>{t('settings.notif.section.general')}</h3>
        <div className="settings-row">
          <div className="row-info">
            <div className="row-label">{t('settings.notif.enable')}</div>
            <div className="row-hint">{t('settings.notif.enableHint')}</div>
          </div>
          <Toggle
            checked={enabled}
            onChange={(e) => updateSetting('notificationsEnabled', e.target.checked)}
          />
        </div>

        <div className="settings-row" style={{ opacity: enabled ? 1 : 0.45, pointerEvents: enabled ? 'auto' : 'none' }}>
          <div className="row-info">
            <div className="row-label">{t('settings.notif.duration')}</div>
            <div className="row-hint">{t('settings.notif.durationHint')}</div>
          </div>
          <div className="settings-segmented-control" role="radiogroup" aria-label="Notification duration">
            {DURATION_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={duration === opt.id}
                className={`settings-segmented-btn${duration === opt.id ? ' active' : ''}`}
                onClick={() => updateSetting('notificationDuration', opt.id)}
              >
                <span>{t(opt.labelKey)}</span>
                <span className="settings-segmented-hint">{opt.hint}</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Visual 6-Position Placement Picker */}
      <section style={{ marginTop: '24px', opacity: enabled ? 1 : 0.45, pointerEvents: enabled ? 'auto' : 'none' }}>
        <h3>{t('settings.notif.section.position')}</h3>
        <div className="settings-notif-pos-grid" role="radiogroup" aria-label="Notification position">
          {POSITION_OPTIONS.map((opt) => {
            const isSelected = position === opt.id
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                className={`settings-notif-pos-card${isSelected ? ' active' : ''}`}
                onClick={() => updateSetting('notificationPosition', opt.id)}
              >
                <span className={`settings-notif-pos-preview pos-${opt.id}`} aria-hidden="true">
                  <span className="settings-notif-win-bar">
                    <span className="settings-notif-win-dots">
                      <span />
                      <span />
                      <span />
                    </span>
                  </span>
                  <span className="settings-notif-win-body">
                    <span className="settings-notif-win-side">
                      <span />
                      <span />
                    </span>
                    <span className="settings-notif-win-editor">
                      <span className="line-head" />
                      <span className="line-text" />
                    </span>
                  </span>
                  <span className="settings-notif-pos-pill">
                    <span className="settings-notif-pos-pill-dot" />
                    <span className="settings-notif-pos-pill-bar" />
                  </span>
                </span>
                <span className="settings-notif-pos-label">{t(opt.labelKey)}</span>
              </button>
            )
          })}
        </div>
      </section>

      {/* Saving & Save Notifications */}
      <section style={{ marginTop: '24px' }}>
        <h3>{t('settings.notif.section.saving')}</h3>
        <div className="settings-row">
          <div className="row-info">
            <div className="row-label">{t('settings.notif.autoSave')}</div>
            <div className="row-hint">{t('settings.notif.autoSaveHint')}</div>
          </div>
          <Toggle
            checked={autoSave}
            onChange={(e) => updateSetting('autoSave', e.target.checked)}
          />
        </div>

        <div className="settings-row" style={{ opacity: enabled ? 1 : 0.45, pointerEvents: enabled ? 'auto' : 'none' }}>
          <div className="row-info">
            <div className="row-label">{t('settings.notif.saveNotif')}</div>
            <div className="row-hint">{t('settings.notif.saveNotifHint')}</div>
          </div>
          <Toggle
            checked={notifyOnNoteSave}
            onChange={(e) => updateSetting('notifyOnNoteSave', e.target.checked)}
          />
        </div>
      </section>

      {/* Per-Category Toggles */}
      <section style={{ marginTop: '24px', opacity: enabled ? 1 : 0.45, pointerEvents: enabled ? 'auto' : 'none' }}>
        <h3>{t('settings.notif.section.events')}</h3>
        <div className="settings-row">
          <div className="row-info">
            <div className="row-label">{t('settings.notif.settingsSaved')}</div>
            <div className="row-hint">{t('settings.notif.settingsSavedHint')}</div>
          </div>
          <Toggle
            checked={notifyOnSettingSave}
            onChange={(e) => updateSetting('notifyOnSettingSave', e.target.checked)}
          />
        </div>

        <div className="settings-row">
          <div className="row-info">
            <div className="row-label">{t('settings.notif.appUpdates')}</div>
            <div className="row-hint">{t('settings.notif.appUpdatesHint')}</div>
          </div>
          <Toggle
            checked={notifyOnUpdates}
            onChange={(e) => updateSetting('notifyOnUpdates', e.target.checked)}
          />
        </div>

        <div className="settings-row">
          <div className="row-info">
            <div className="row-label">{t('settings.notif.workspaceNotes')}</div>
            <div className="row-hint">{t('settings.notif.workspaceNotesHint')}</div>
          </div>
          <Toggle
            checked={notifyOnWorkspaceEvents}
            onChange={(e) => updateSetting('notifyOnWorkspaceEvents', e.target.checked)}
          />
        </div>
      </section>
    </div>
  )
}

export default React.memo(SettingNotifications)
