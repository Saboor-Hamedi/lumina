import React from 'react'
import { Type, RotateCcw } from 'lucide-react'
import { useSettingsStore } from '../../../core/store/SettingStore'
import { buildFontFamilyStack, useI18n } from '../../../core/i18n'
import { LuminaSlider } from '../../../components/atoms/LuminaSlider'
import SettingSelect, { type SettingSelectOption } from './SettingSelect'

const AGENT_FONT_OPTIONS: SettingSelectOption[] = [
  { value: 'System Default', label: 'Inherit Editor Font' },
  { value: 'Inter', label: 'Inter' },
  { value: 'Vazirmatn', label: 'Vazirmatn (Arabic / Persian / Clean)' },
  { value: 'Roboto', label: 'Roboto' },
  { value: 'JetBrains Mono', label: 'JetBrains Mono' },
  { value: 'Fira Code', label: 'Fira Code' }
]

export const AgentAppearanceSettingsSection: React.FC = React.memo(() => {
  const { t } = useI18n()
  const { settings, updateSetting, updateSettings } = useSettingsStore()

  const agentFontFamily = settings.agentFontFamily || 'System Default'
  const agentFontSize = Number(settings.agentFontSize) || 12
  const agentLineHeight = Number(settings.agentLineHeight) || 1.55

  const previewFontFamily =
    agentFontFamily && agentFontFamily !== 'System Default'
      ? buildFontFamilyStack(agentFontFamily, false)
      : 'var(--font-editor, Inter, system-ui, sans-serif)'

  const handleReset = () => {
    void updateSettings({
      agentFontFamily: 'System Default',
      agentFontSize: 12,
      agentLineHeight: 1.55
    })
  }

  return (
    <section className="ai-usage-settings-section" style={{ marginTop: '32px' }}>
      <div className="ai-usage-settings-head">
        <div className="ai-usage-settings-title-wrap">
          <Type size={14} className="ai-usage-settings-icon" />
          <h3>{t('agent.style.title')}</h3>
        </div>
        <button
          type="button"
          className="analytics-action-btn"
          onClick={handleReset}
          title={t('common.resetDefaults')}
        >
          <RotateCcw size={11} />
          <span>{t('common.resetDefaults')}</span>
        </button>
      </div>
      <p className="ai-usage-settings-hint">{t('agent.style.subtitle')}</p>

      <div className="settings-row">
        <div className="row-info">
          <div className="row-label">{t('agent.style.fontFamily')}</div>
          <div className="row-hint">{t('agent.style.fontFamilyHint')}</div>
        </div>
        <SettingSelect
          value={agentFontFamily}
          options={AGENT_FONT_OPTIONS}
          ariaLabel={t('agent.style.fontFamily')}
          onChange={(val) => updateSetting('agentFontFamily', val)}
        />
      </div>

      <div className="settings-row">
        <div className="row-info">
          <div className="row-label">{t('agent.style.fontSize')}</div>
          <div className="row-hint">{t('agent.style.fontSizeHint')}</div>
        </div>
        <div className="range-wrap">
          <LuminaSlider
            min={10}
            max={18}
            step={1}
            value={agentFontSize}
            onChange={(e) => {
              const val = parseInt(e.target.value, 10)
              if (!Number.isNaN(val) && val >= 10 && val <= 18) {
                updateSetting('agentFontSize', val)
              }
            }}
            aria-label={t('agent.style.fontSize')}
          />
          <span>{agentFontSize}px</span>
        </div>
      </div>

      <div className="settings-row">
        <div className="row-info">
          <div className="row-label">{t('agent.style.lineHeight')}</div>
          <div className="row-hint">{t('agent.style.lineHeightHint')}</div>
        </div>
        <div className="range-wrap">
          <LuminaSlider
            min={1.3}
            max={2.0}
            step={0.05}
            value={agentLineHeight}
            onChange={(e) => {
              const val = parseFloat(e.target.value)
              if (!Number.isNaN(val) && val >= 1.3 && val <= 2.0) {
                updateSetting('agentLineHeight', Number(val.toFixed(2)))
              }
            }}
            aria-label={t('agent.style.lineHeight')}
          />
          <span>{agentLineHeight.toFixed(2)}</span>
        </div>
      </div>

      <div
        className="ai-usage-breakdown-card"
        style={{
          fontFamily: previewFontFamily,
          fontSize: `${agentFontSize}px`,
          lineHeight: agentLineHeight
        }}
      >
        <div style={{ fontSize: `${agentFontSize + 2}px`, fontWeight: 700, color: 'var(--text-main)' }}>
          {t('agent.style.previewHeading')} ({agentFontSize + 2}px)
        </div>
        <div style={{ fontSize: `${agentFontSize}px`, fontWeight: 700, color: 'var(--text-main)' }}>
          {t('agent.style.previewSubheading')} ({agentFontSize}px)
        </div>
        <div style={{ fontSize: `${agentFontSize}px`, fontWeight: 400, color: 'var(--text-muted)' }}>
          {t('agent.style.previewBody')}
        </div>
      </div>
    </section>
  )
})

AgentAppearanceSettingsSection.displayName = 'AgentAppearanceSettingsSection'

export default AgentAppearanceSettingsSection
