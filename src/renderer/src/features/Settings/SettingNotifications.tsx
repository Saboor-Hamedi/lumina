import React, { useCallback } from 'react'
import { Bell } from 'lucide-react'
import {
  useSettingsStore,
  type NotificationPosition,
  type NotificationDuration
} from '../../core/store/SettingStore'
import Toggle from '../../components/toggle'

const DURATION_OPTIONS: Array<{ id: NotificationDuration; label: string; hint: string }> = [
  { id: 'short', label: 'Short', hint: '1.5s' },
  { id: 'medium', label: 'Medium', hint: '3s' },
  { id: 'long', label: 'Long', hint: '5s' }
]

const POSITION_OPTIONS: Array<{ id: NotificationPosition; label: string }> = [
  { id: 'top-left', label: 'Top Left' },
  { id: 'top-center', label: 'Top Center' },
  { id: 'top-right', label: 'Top Right' },
  { id: 'bottom-left', label: 'Bottom Left' },
  { id: 'bottom-center', label: 'Bottom Center' },
  { id: 'bottom-right', label: 'Bottom Right' }
]

/**
 * SettingNotifications Component
 * Controls global notification visibility, screen placement (6 anchor positions),
 * and per-category notification toggles.
 */
export const SettingNotifications: React.FC = () => {
  const { settings, updateSetting } = useSettingsStore()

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
          <h2 className="settings-pane-title">Notifications</h2>
          <p className="settings-pane-subtitle">
            Control when and where Lumina notifications appear.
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
          <span>Preview</span>
        </button>
      </div>

      {/* Master Toggle */}
      <section>
        <h3>General</h3>
        <div className="settings-row">
          <div className="row-info">
            <div className="row-label">Enable Notifications</div>
            <div className="row-hint">Show floating pill notifications across the workspace.</div>
          </div>
          <Toggle
            checked={enabled}
            onChange={(e) => updateSetting('notificationsEnabled', e.target.checked)}
          />
        </div>

        <div className="settings-row" style={{ opacity: enabled ? 1 : 0.45, pointerEvents: enabled ? 'auto' : 'none' }}>
          <div className="row-info">
            <div className="row-label">Display Duration</div>
            <div className="row-hint">How long each notification pill remains visible.</div>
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
                <span>{opt.label}</span>
                <span className="settings-segmented-hint">{opt.hint}</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Visual 6-Position Placement Picker */}
      <section style={{ marginTop: '24px', opacity: enabled ? 1 : 0.45, pointerEvents: enabled ? 'auto' : 'none' }}>
        <h3>Position</h3>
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
                <span className="settings-notif-pos-label">{opt.label}</span>
              </button>
            )
          })}
        </div>
      </section>

      {/* Saving & Save Notifications */}
      <section style={{ marginTop: '24px' }}>
        <h3>Saving</h3>
        <div className="settings-row">
          <div className="row-info">
            <div className="row-label">Auto-Save</div>
            <div className="row-hint">Save note changes automatically as you type.</div>
          </div>
          <Toggle
            checked={autoSave}
            onChange={(e) => updateSetting('autoSave', e.target.checked)}
          />
        </div>

        <div className="settings-row" style={{ opacity: enabled ? 1 : 0.45, pointerEvents: enabled ? 'auto' : 'none' }}>
          <div className="row-info">
            <div className="row-label">Save Notification</div>
            <div className="row-hint">Show a notification when saving notes with Ctrl + S.</div>
          </div>
          <Toggle
            checked={notifyOnNoteSave}
            onChange={(e) => updateSetting('notifyOnNoteSave', e.target.checked)}
          />
        </div>
      </section>

      {/* Per-Category Toggles */}
      <section style={{ marginTop: '24px', opacity: enabled ? 1 : 0.45, pointerEvents: enabled ? 'auto' : 'none' }}>
        <h3>Events</h3>
        <div className="settings-row">
          <div className="row-info">
            <div className="row-label">Settings Saved</div>
            <div className="row-hint">Confirm whenever you change any setting in Preferences.</div>
          </div>
          <Toggle
            checked={notifyOnSettingSave}
            onChange={(e) => updateSetting('notifyOnSettingSave', e.target.checked)}
          />
        </div>

        <div className="settings-row">
          <div className="row-info">
            <div className="row-label">App Updates</div>
            <div className="row-hint">Notify when a new Lumina release is available or ready to install.</div>
          </div>
          <Toggle
            checked={notifyOnUpdates}
            onChange={(e) => updateSetting('notifyOnUpdates', e.target.checked)}
          />
        </div>

        <div className="settings-row">
          <div className="row-info">
            <div className="row-label">Workspace &amp; Notes</div>
            <div className="row-hint">Notify on clipboard copies, exports, and workspace actions.</div>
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
