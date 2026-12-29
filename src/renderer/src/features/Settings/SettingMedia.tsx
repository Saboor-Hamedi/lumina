import React, { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useSettingsStore } from '../../core/store/SettingStore'
import { resolveLinkCardSettings } from '../links/linkCardConfig'
import Toggle from '../../components/toggle'
import SettingSelect, { type SettingSelectOption } from './components/SettingSelect'
import { useI18n } from '../../core/i18n'

const LINK_STYLE_OPTIONS: SettingSelectOption[] = [
  { value: 'strip', label: 'Smart Strip (Default)' },
  { value: 'card', label: 'Compact Card' },
  { value: 'minimal', label: 'Minimal Bar' }
]

const GRID_COLUMN_OPTIONS: SettingSelectOption[] = [
  { value: '1', label: '1 Column (Full-Width Strips)' },
  { value: '2', label: '2 Columns' },
  { value: '3', label: '3 Columns (Max)' }
]

const CARD_WIDTH_OPTIONS: SettingSelectOption[] = [
  { value: 'full', label: 'Full Width (100%)' },
  { value: 'medium', label: 'Medium (680px)' },
  { value: 'compact', label: 'Compact (520px)' }
]

const CARD_SIZE_OPTIONS: SettingSelectOption[] = [
  { value: 'compact', label: 'Compact' },
  { value: 'default', label: 'Default' },
  { value: 'large', label: 'Large' }
]

const THUMBNAIL_POSITION_OPTIONS: SettingSelectOption[] = [
  { value: 'right', label: 'Right (Default)' },
  { value: 'left', label: 'Left' },
  { value: 'hidden', label: 'Hidden' }
]

/**
 * SettingMedia Component
 * Controls rich link preview cards and the YouTube borderless cinema modal.
 * Subscribes only to media keys so changes apply instantaneously without reloading unrelated panes.
 */
export const SettingMedia: React.FC = () => {
  const { t } = useI18n()
  const {
    linkCardsEnabled,
    linkCardStyle,
    linkCardWidth,
    linkCardSize,
    linkCardThumbnailPosition,
    linkCardColumns,
    linkCardShowDescription,
    youtubeOpenInModal,
    updateSetting
  } = useSettingsStore(
    useShallow((s) => ({
      linkCardsEnabled: s.settings.linkCardsEnabled,
      linkCardStyle: s.settings.linkCardStyle,
      linkCardWidth: s.settings.linkCardWidth,
      linkCardSize: s.settings.linkCardSize,
      linkCardThumbnailPosition: s.settings.linkCardThumbnailPosition,
      linkCardColumns: s.settings.linkCardColumns,
      linkCardShowDescription: s.settings.linkCardShowDescription,
      youtubeOpenInModal: s.settings.youtubeOpenInModal,
      updateSetting: s.updateSetting
    }))
  )

  const linkCardCfg = useMemo(
    () =>
      resolveLinkCardSettings({
        linkCardsEnabled,
        linkCardStyle,
        linkCardWidth,
        linkCardSize,
        linkCardThumbnailPosition,
        linkCardColumns,
        linkCardShowDescription,
        youtubeOpenInModal
      }),
    [
      linkCardsEnabled,
      linkCardStyle,
      linkCardWidth,
      linkCardSize,
      linkCardThumbnailPosition,
      linkCardColumns,
      linkCardShowDescription,
      youtubeOpenInModal
    ]
  )

  return (
    <div className="settings-pane">
      <div className="settings-pane-header">
        <div className="settings-pane-header-info">
          <h2 className="settings-pane-title">{t('settings.media.title')}</h2>
          <p className="settings-pane-subtitle">
            {t('settings.media.subtitle')}
          </p>
        </div>
      </div>

      {/* Link & YouTube Preview Cards */}
      <section>
        <h3>{t('settings.media.section.cards')}</h3>

        <div className="settings-row">
          <div className="row-info">
            <div className="row-label">{t('settings.media.richCards')}</div>
            <div className="row-hint">
              {t('settings.media.richCardsHint')}
            </div>
          </div>
          <Toggle
            checked={linkCardCfg.linkCardsEnabled}
            onChange={(e) => updateSetting('linkCardsEnabled', e.target.checked)}
          />
        </div>

        <div
          style={{
            opacity: linkCardCfg.linkCardsEnabled ? 1 : 0.45,
            pointerEvents: linkCardCfg.linkCardsEnabled ? 'auto' : 'none'
          }}
        >
          <div className="settings-row">
            <div className="row-info">
              <div className="row-label">{t('settings.media.linkStyle')}</div>
              <div className="row-hint">
                {t('settings.media.linkStyleHint')}
              </div>
            </div>
            <SettingSelect
              value={linkCardCfg.linkCardStyle}
              options={LINK_STYLE_OPTIONS}
              onChange={(val) => updateSetting('linkCardStyle', val)}
              ariaLabel={t('settings.media.linkStyle')}
            />
          </div>

          <div className="settings-row">
            <div className="row-info">
              <div className="row-label">{t('settings.media.gridColumns')}</div>
              <div className="row-hint">
                {t('settings.media.gridColumnsHint')}
              </div>
            </div>
            <SettingSelect
              value={String(linkCardCfg.linkCardColumns)}
              options={GRID_COLUMN_OPTIONS}
              onChange={(val) => updateSetting('linkCardColumns', Number(val))}
              ariaLabel={t('settings.media.gridColumns')}
            />
          </div>

          <div className="settings-row">
            <div className="row-info">
              <div className="row-label">{t('settings.media.cardWidth')}</div>
              <div className="row-hint">{t('settings.media.cardWidthHint')}</div>
            </div>
            <SettingSelect
              value={linkCardCfg.linkCardWidth}
              options={CARD_WIDTH_OPTIONS}
              onChange={(val) => updateSetting('linkCardWidth', val)}
              ariaLabel={t('settings.media.cardWidth')}
            />
          </div>

          <div className="settings-row">
            <div className="row-info">
              <div className="row-label">{t('settings.media.cardSize')}</div>
              <div className="row-hint">{t('settings.media.cardSizeHint')}</div>
            </div>
            <SettingSelect
              value={linkCardCfg.linkCardSize}
              options={CARD_SIZE_OPTIONS}
              onChange={(val) => updateSetting('linkCardSize', val)}
              ariaLabel={t('settings.media.cardSize')}
            />
          </div>

          <div className="settings-row">
            <div className="row-info">
              <div className="row-label">{t('settings.media.thumbPos')}</div>
              <div className="row-hint">
                {t('settings.media.thumbPosHint')}
              </div>
            </div>
            <SettingSelect
              value={linkCardCfg.linkCardThumbnailPosition}
              options={THUMBNAIL_POSITION_OPTIONS}
              onChange={(val) => updateSetting('linkCardThumbnailPosition', val)}
              ariaLabel={t('settings.media.thumbPos')}
            />
          </div>

          <div className="settings-row">
            <div className="row-info">
              <div className="row-label">{t('settings.media.showDesc')}</div>
              <div className="row-hint">{t('settings.media.showDescHint')}</div>
            </div>
            <Toggle
              checked={linkCardCfg.linkCardShowDescription}
              onChange={(e) => updateSetting('linkCardShowDescription', e.target.checked)}
            />
          </div>
        </div>
      </section>

      {/* Playback */}
      <section>
        <h3>{t('settings.media.section.playback')}</h3>

        <div className="settings-row">
          <div className="row-info">
            <div className="row-label">{t('settings.media.ytModal')}</div>
            <div className="row-hint">
              {t('settings.media.ytModalHint')}
            </div>
          </div>
          <Toggle
            checked={linkCardCfg.youtubeOpenInModal}
            onChange={(e) => updateSetting('youtubeOpenInModal', e.target.checked)}
          />
        </div>
      </section>
    </div>
  )
}

export default React.memo(SettingMedia)
