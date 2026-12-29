import React, { useState } from 'react'
import { SlidersHorizontal, Share2, RotateCcw } from 'lucide-react'
import { useSettingsStore } from '../../core/store/SettingStore'
import Toggle from '../../components/toggle'
import { LuminaSlider } from '../../components/atoms/LuminaSlider'
import { useI18n } from '../../core/i18n'

type AdvancedSubTab = 'system' | 'graph'

/**
 * SettingAdvanced Component
 * Displays system-level settings, graph visualization properties,
 * and developer tooling, with a fixed sticky update bar at the bottom.
 */
export const SettingAdvanced: React.FC = () => {
  const { settings, updateSetting, resetToDefaults } = useSettingsStore()
  const { t } = useI18n()
  const [activeSubTab, setActiveSubTab] = useState<AdvancedSubTab>('system')
  const isMac = typeof navigator !== 'undefined' && navigator.userAgent.toLowerCase().includes('mac')

  const formatShortcutKey = (keyString: string) => {
    if (!isMac) return keyString
    return keyString.replace(/Ctrl/g, '⌘').replace(/Shift/g, '⇧').replace(/Alt/g, '⌥')
  }

  return (
    <div className="settings-pane">
      <div className="settings-pane-header">
        <div className="settings-pane-header-info">
          <h2 className="settings-pane-title">{t('settings.adv.title')}</h2>
          <p className="settings-pane-subtitle">
            {t('settings.adv.subtitle')}
          </p>
        </div>
      </div>

      {/* Segmented Sub-tabs */}
      <div className="settings-subtabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'system'}
          className={`settings-subtab ${activeSubTab === 'system' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('system')}
        >
          <SlidersHorizontal size={13} />
          <span>{t('settings.adv.subtab.system')}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'graph'}
          className={`settings-subtab ${activeSubTab === 'graph' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('graph')}
        >
          <Share2 size={13} />
          <span>{t('settings.adv.subtab.graph')}</span>
        </button>
      </div>

      <div className="settings-pane-content-grow">
        {/* System & Developer Options */}
        <div style={{ display: activeSubTab === 'system' ? 'block' : 'none' }}>
          <section>
            <h3>{t('settings.adv.section.system')}</h3>

            <div className="settings-row">
              <div className="row-info">
                <div className="row-label">{t('settings.adv.launchStartup')}</div>
                <div className="row-hint">{t('settings.adv.launchStartupHint')}</div>
              </div>
              <Toggle
                checked={settings.launchOnStartup === true}
                onChange={(e) => updateSetting('launchOnStartup', e.target.checked)}
              />
            </div>

            <div className="settings-row">
              <div className="row-info">
                <div className="row-label">{t('settings.adv.globalSpotlight')}</div>
                <div className="row-hint">
                  {t('settings.adv.globalSpotlightHint')}
                </div>
              </div>
              <span className="shortcut-keycaps-group">
                {formatShortcutKey('Ctrl+Space')
                  .split('+')
                  .map((k, idx) => (
                    <kbd key={idx} className="shortcut-kbd">
                      {k}
                    </kbd>
                  ))}
              </span>
            </div>
          </section>

          <section style={{ marginTop: '28px' }}>
            <h3>{t('settings.adv.section.dev')}</h3>
            <div className="settings-row">
              <div className="row-info">
                <div className="row-label">{t('settings.adv.devTools')}</div>
                <div className="row-hint">{t('settings.adv.devToolsHint')}</div>
              </div>
              <Toggle
                checked={settings.enableDevTools ?? true}
                onChange={(e) => updateSetting('enableDevTools', e.target.checked)}
              />
            </div>

            <div className="settings-row">
              <div className="row-info">
                <div className="row-label">{t('settings.adv.resetTitle')}</div>
                <div className="row-hint">
                  {t('settings.adv.resetHint')}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void resetToDefaults()}
              >
                <RotateCcw size={12} />
                <span>{t('settings.adv.resetBtn')}</span>
              </button>
            </div>
          </section>
        </div>

        {/* Graph Visualization Options */}
        <div style={{ display: activeSubTab === 'graph' ? 'block' : 'none' }}>
          <section>
            <h3>{t('settings.adv.section.graph')}</h3>
            <div className="settings-row">
              <div className="row-info">
                <div className="row-label">{t('settings.adv.nodeSize')}</div>
                <div className="row-hint">{t('settings.adv.nodeSizeHint')}</div>
              </div>
              <div className="range-wrap">
                <LuminaSlider
                  min={0.5}
                  max={2.0}
                  step={0.1}
                  value={settings.graphNodeSize || 1.5}
                  onChange={(e) => {
                    updateSetting('graphNodeSize', parseFloat(e.target.value))
                  }}
                  aria-label="Graph node size"
                />
              </div>
            </div>

            <div className="settings-row">
              <div className="row-info">
                <div className="row-label">{t('settings.adv.showNodeTexts')}</div>
                <div className="row-hint">{t('settings.adv.showNodeTextsHint')}</div>
              </div>
              <Toggle
                checked={settings.graphShowTexts !== false && (settings.graphShowTexts as unknown) !== 'false'}
                onChange={(e) => updateSetting('graphShowTexts', e.target.checked)}
              />
            </div>

            <div className="settings-row">
              <div className="row-info">
                <div className="row-label">{t('settings.adv.graphAccent')}</div>
                <div className="row-hint">{t('settings.adv.graphAccentHint')}</div>
              </div>
              <div className="color-picker-row" style={{ display: 'flex', gap: '12px' }}>
                {['#40bafa', '#14b8a6', '#f59e0b', '#ec4899', '#8b5cf6'].map((color) => {
                  const isSelected =
                    (settings.graphNodeColor || '#40bafa').toLowerCase() === color.toLowerCase()
                  return (
                    <div
                      key={color}
                      onClick={() => updateSetting('graphNodeColor', color.toLowerCase())}
                      style={{
                        width: '28px',
                        height: '28px',
                        borderRadius: '50%',
                        background: color,
                        cursor: 'pointer',
                        border: isSelected ? '3px solid #ffffff' : '3px solid transparent',
                        boxShadow: '0 2px 5px rgba(0,0,0,0.2)',
                        transition: 'all 0.2s ease',
                        opacity: isSelected ? 1 : 0.6,
                        transform: isSelected ? 'scale(1.1)' : 'scale(1)'
                      }}
                    />
                  )
                })}
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}

export default React.memo(SettingAdvanced)
