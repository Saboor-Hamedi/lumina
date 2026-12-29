import React from 'react'
import { useSettingsStore } from '../../core/store/SettingStore'
import Toggle from '../../components/toggle'
import { useI18n } from '../../core/i18n'

/**
 * SettingMeta Component
 * Streamlined, minimalist settings for configuring the editor Meta menu.
 */
export const SettingMeta: React.FC = () => {
  const settings = useSettingsStore((s) => s.settings)
  const updateSetting = useSettingsStore((s) => s.updateSetting)
  const { t } = useI18n()

  const isEnabled = settings.inlineMetadata !== false

  return (
    <div className="settings-pane">
      <div className="settings-pane-header">
        <div className="settings-pane-header-info">
          <h2 className="settings-pane-title">{t('settings.meta.title')}</h2>
          <p className="settings-pane-subtitle">
            {t('settings.meta.subtitle')}
          </p>
        </div>
      </div>

      <div className="settings-section">
        <section>
          <h3>{t('settings.meta.section.general')}</h3>
          <div className="settings-row">
            <div className="row-info">
              <div className="row-label">{t('settings.meta.enable')}</div>
              <div className="row-hint">{t('settings.meta.enableHint')}</div>
            </div>
            <Toggle
              checked={isEnabled}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => updateSetting('inlineMetadata', e.target.checked)}
            />
          </div>
        </section>
      </div>
    </div>
  )
}

export default React.memo(SettingMeta)
