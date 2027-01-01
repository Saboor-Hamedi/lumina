import React, { useState } from 'react'
import { Palette, Type, MousePointer, RotateCcw } from 'lucide-react'
import { getTheme } from '../theme/hooks/themeDefinitions'
import { useSettingsStore } from '../../core/store/SettingStore'
import { useFontSettings } from '../../core/hooks/useFontSettings'
import { SUPPORTED_LANGUAGES, useI18n, type AppLanguage } from '../../core/i18n'
import Toggle from '../../components/toggle'
import { LuminaSlider } from '../../components/atoms/LuminaSlider'
import { ColorPicker } from '../../components/ColorPicker'
import SettingSelect, { type SettingSelectOption } from './components/SettingSelect'
import { BackdropSettingsSection } from '../backdrop'

const FONT_FAMILY_OPTIONS: SettingSelectOption[] = [
  { value: 'Inter', label: 'Inter' },
  { value: 'Vazirmatn', label: 'Vazirmatn (Arabic / Persian / Clean)' },
  { value: 'Roboto', label: 'Roboto' },
  { value: 'JetBrains Mono', label: 'JetBrains Mono (Default)' },
  { value: 'Fira Code', label: 'Fira Code' },
  { value: 'System Default', label: 'System Default' }
]

const CARET_STYLE_OPTIONS: SettingSelectOption[] = [
  { value: 'smooth', label: 'Smooth Line' },
  { value: 'block', label: 'Block' },
  { value: 'sharp', label: 'Sharp Line' }
]

const LANGUAGE_OPTIONS: SettingSelectOption[] = SUPPORTED_LANGUAGES.map((l) => ({
  value: l.code,
  label: l.nativeName === l.englishName ? l.nativeName : `${l.nativeName} (${l.englishName})`
}))

export interface InlineColorPickerProps {
  value?: string
  defaultColor: string
  onChange: (color: string) => void
  onReset: () => void
  ariaLabel: string
}

export const InlineColorPicker: React.FC<InlineColorPickerProps> = ({
  value,
  defaultColor,
  onChange,
  onReset,
  ariaLabel
}) => (
  <div style={{ width: '204px' }}>
    <ColorPicker
      value={value}
      defaultColor={defaultColor}
      onCommit={onChange}
      onReset={onReset}
      ariaLabel={ariaLabel}
    />
  </div>
)

export interface SettingLookAndFeelProps {
  onOpenTheme?: () => void
}

type LookSubTab = 'appearance' | 'typography' | 'cursor'

export const SettingLookAndFeel: React.FC<SettingLookAndFeelProps> = ({ onOpenTheme }) => {
  const { language, setLanguage, t } = useI18n()
  const { settings, updateSetting, resetToDefaults } = useSettingsStore()
  const currentThemeAccent = getTheme(settings.theme || 'light').colors['--text-accent'] || '#0284c7'
  const themeColors = getTheme(settings.theme || 'light').colors
  const currentCaretDefault = themeColors['--caret-color'] || currentThemeAccent
  const [activeSubTab, setActiveSubTab] = useState<LookSubTab>('appearance')

  const {
    caretWidth,
    caretColor,
    caretStyle,
    updateCaretWidth,
    updateCaretColor,
    updateCaretStyle,
    editorFontFamily,
    editorFontSize,
    updateEditorFontFamily,
    updateEditorFontSize,
    themeAccentColor,
    updateThemeAccentColor
  } = useFontSettings()

  const handleOpenTheme = () => {
    if (onOpenTheme) {
      onOpenTheme()
    }
  }

  const currentFontSize = parseInt(
    String((settings as any).fontSize ?? editorFontSize ?? 12),
    10
  )
  const currentCaretWidth = parseInt(String(caretWidth || 2), 10)

  return (
    <div className="settings-pane">
      <div className="settings-pane-header">
        <div className="settings-pane-header-info">
          <h2 className="settings-pane-title">{t('settings.look.title')}</h2>
          <p className="settings-pane-subtitle">
            {t('settings.look.subtitle')}
          </p>
        </div>
        <div className="settings-pane-actions">
          <button
            type="button"
            className="shortcuts-reset-all-btn"
            onClick={() => void resetToDefaults()}
            data-lumina-tooltip={t('common.resetDefaults')}
          >
            <RotateCcw size={12} />
            <span>{t('common.resetDefaults')}</span>
          </button>
        </div>
      </div>

      {/* Segmented Sub-tabs */}
      <div className="settings-subtabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'appearance'}
          className={`settings-subtab ${activeSubTab === 'appearance' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('appearance')}
        >
          <Palette size={13} />
          <span>{t('settings.look.subtab.appearance')}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'typography'}
          className={`settings-subtab ${activeSubTab === 'typography' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('typography')}
        >
          <Type size={13} />
          <span>{t('settings.look.subtab.typography')}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'cursor'}
          className={`settings-subtab ${activeSubTab === 'cursor' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('cursor')}
        >
          <MousePointer size={13} />
          <span>{t('settings.look.subtab.cursor')}</span>
        </button>
      </div>

      {/* ── Sub-Tab 1: Appearance & Accent ── */}
      <div style={{ display: activeSubTab === 'appearance' ? 'block' : 'none' }}>
        <section>
          <h3>{t('settings.look.section.appearance')}</h3>
          <div className="settings-row">
            <div className="row-info">
              <div className="row-label">{t('language.label')}</div>
              <div className="row-hint">{t('language.hint')}</div>
            </div>
            <SettingSelect
              value={language}
              options={LANGUAGE_OPTIONS}
              ariaLabel={t('language.label')}
              onChange={(val) => setLanguage(val as AppLanguage)}
            />
          </div>

          <div className="settings-row">
            <div className="row-info">
              <div className="row-label">{t('settings.look.baseTheme')}</div>
              <div className="row-hint">{t('settings.look.baseThemeHint')}</div>
            </div>
            <button className="btn btn-secondary" onClick={handleOpenTheme} type="button">
              <Palette size={13} style={{ color: 'var(--text-accent)' }} />
              <span>{t('settings.look.themeGallery')}</span>
            </button>
          </div>

          <div className="settings-row">
            <div className="row-info">
              <div className="row-label">{t('settings.look.accentColor')}</div>
              <div className="row-hint">{t('settings.look.accentColorHint')}</div>
            </div>
            <div className="caret-color-controls">
              <InlineColorPicker
                value={themeAccentColor}
                defaultColor={currentThemeAccent}
                onChange={updateThemeAccentColor}
                onReset={() => updateThemeAccentColor('')}
                ariaLabel="Theme accent color picker"
              />
            </div>
          </div>

          <div className="settings-row">
            <div className="row-info">
              <div className="row-label">Animated Logo</div>
              <div className="row-hint">
                Smoothly rotate the logo on the loading screen and title bar.
              </div>
            </div>
            <Toggle
              checked={settings.animatedBrandLogo !== false}
              onCheckedChange={(checked) => void updateSetting('animatedBrandLogo', checked)}
              ariaLabel="Animated Logo"
            />
          </div>
        </section>
      </div>

      {/* ── Sub-Tab 2: Typography & Fonts ── */}
      <div style={{ display: activeSubTab === 'typography' ? 'block' : 'none' }}>
        <section>
          <h3>{t('settings.look.section.typography')}</h3>
          <div className="settings-row">
            <div className="row-info">
              <div className="row-label">{t('settings.look.fontFamily')}</div>
              <div className="row-hint">{t('settings.look.fontFamilyHint')}</div>
            </div>
            <SettingSelect
              value={editorFontFamily || settings.fontFamily || 'Inter'}
              options={FONT_FAMILY_OPTIONS}
              onChange={(val) => {
                updateSetting('fontFamily', val)
                updateEditorFontFamily(val)
              }}
              ariaLabel={t('settings.look.fontFamily')}
            />
          </div>

          <div className="settings-row">
            <div className="row-info">
              <div className="row-label">{t('settings.look.fontSize')}</div>
              <div className="row-hint">{t('settings.look.fontSizeHint')}</div>
            </div>
            <div className="range-wrap">
              <LuminaSlider
                min={12}
                max={28}
                step={1}
                value={currentFontSize}
                onChange={(e) => {
                  const val = parseInt(e.target.value, 10)
                  updateSetting('fontSize', val)
                  updateEditorFontSize(val)
                }}
                aria-label="Font size slider"
              />
              <span>{currentFontSize}px</span>
            </div>
          </div>
        </section>
      </div>

      {/* ── Sub-Tab 3: Cursor & Sound ── */}
      <div style={{ display: activeSubTab === 'cursor' ? 'block' : 'none' }}>
        <section>
          <h3>{t('settings.look.section.caret')}</h3>
          <div className="settings-row">
            <div className="row-info">
              <div className="row-label">{t('settings.look.caretStyle')}</div>
              <div className="row-hint">{t('settings.look.caretStyleHint')}</div>
            </div>
            <SettingSelect
              value={caretStyle || 'smooth'}
              options={CARET_STYLE_OPTIONS}
              onChange={(val) => updateCaretStyle(val)}
              ariaLabel={t('settings.look.caretStyle')}
            />
          </div>

          <div className="settings-row">
            <div className="row-info">
              <div className="row-label">{t('settings.look.caretWidth')}</div>
              <div className="row-hint">{t('settings.look.caretWidthHint')}</div>
            </div>
            <div className="range-wrap">
              <LuminaSlider
                min={1}
                max={10}
                step={1}
                value={currentCaretWidth}
                onChange={(e) => {
                  const value = parseInt(e.target.value, 10)
                  if (!isNaN(value) && value >= 1 && value <= 10) {
                    updateCaretWidth(value)
                  }
                }}
                aria-label="Caret width slider"
              />
              <span>{currentCaretWidth}px</span>
            </div>
          </div>

          <div className="settings-row">
            <div className="row-info">
              <div className="row-label">{t('settings.look.caretColor')}</div>
              <div className="row-hint">{t('settings.look.caretColorHint')}</div>
            </div>
            <div className="caret-color-controls">
              <InlineColorPicker
                value={caretColor}
                defaultColor={currentCaretDefault}
                onChange={updateCaretColor}
                onReset={() => updateCaretColor('')}
                ariaLabel="Caret color picker"
              />
            </div>
          </div>
        </section>

        <section style={{ marginTop: '28px' }}>
          <h3>{t('settings.look.section.interface')}</h3>

          <div className="settings-row">
            <div className="row-info">
              <div className="row-label">{t('settings.look.typeSound')}</div>
              <div className="row-hint">{t('settings.look.typeSoundHint')}</div>
            </div>
            <Toggle
              checked={settings.typeSound || false}
              onChange={(e) => updateSetting('typeSound', e.target.checked)}
            />
          </div>

          {settings.typeSound && (
            <div className="settings-row" style={{ animation: 'fadeIn 0.2s ease-out' }}>
              <div className="row-info">
                <div className="row-label">{t('settings.look.typeVolume')}</div>
                <div className="row-hint">{t('settings.look.typeVolumeHint')}</div>
              </div>
              <div className="range-wrap">
                <LuminaSlider
                  min={0}
                  max={100}
                  step={1}
                  value={settings.typeSoundVolume ?? 50}
                  onChange={(e) => updateSetting('typeSoundVolume', parseInt(e.target.value, 10))}
                  aria-label="Typing volume slider"
                />
                <span>{settings.typeSoundVolume ?? 50}%</span>
              </div>
            </div>
          )}
        </section>

        <BackdropSettingsSection />
      </div>
    </div>
  )
}

export default React.memo(SettingLookAndFeel)
