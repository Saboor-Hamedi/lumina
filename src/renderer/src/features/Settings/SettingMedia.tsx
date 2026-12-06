import React, { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useSettingsStore } from '../../core/store/SettingStore'
import { resolveLinkCardSettings } from '../links/linkCardConfig'
import Toggle from '../../components/toggle'
import SettingSelect, { type SettingSelectOption } from './components/SettingSelect'
import {
  BROWSER_SEARCH_ENGINES,
  useBrowserStore,
  type BrowserSearchEngine
} from '../browser'
import { useWorkspaceStore } from '../../core/store/workspaceStore'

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

const SEARCH_ENGINE_OPTIONS: SettingSelectOption[] = BROWSER_SEARCH_ENGINES.map((engine) => ({
  value: engine.id,
  label: engine.label
}))

/**
 * SettingMedia Component
 * Controls rich link preview cards, YouTube borderless cinema modal,
 * and Lumina's sandboxed in-app browser. Subscribes only to media keys
 * so changes apply instantaneously without reloading unrelated panes.
 */
export const SettingMedia: React.FC = () => {
  const browserSearchEngine = useBrowserStore((s) => s.searchEngine)
  const setBrowserSearchEngine = useBrowserStore((s) => s.setSearchEngine)
  const openBrowserTab = useWorkspaceStore((s) => s.openBrowserTab)
  const {
    linkCardsEnabled,
    linkCardStyle,
    linkCardWidth,
    linkCardSize,
    linkCardThumbnailPosition,
    linkCardColumns,
    linkCardShowDescription,
    youtubeOpenInModal,
    openLinksInApp,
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
      openLinksInApp: s.settings.openLinksInApp,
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
        youtubeOpenInModal,
        openLinksInApp
      }),
    [
      linkCardsEnabled,
      linkCardStyle,
      linkCardWidth,
      linkCardSize,
      linkCardThumbnailPosition,
      linkCardColumns,
      linkCardShowDescription,
      youtubeOpenInModal,
      openLinksInApp
    ]
  )

  return (
    <div className="settings-pane">
      <div className="settings-pane-header">
        <div className="settings-pane-header-info">
          <h2 className="settings-pane-title">Media</h2>
          <p className="settings-pane-subtitle">
            Customize rich link cards, YouTube playback, and Lumina&apos;s built-in browser.
          </p>
        </div>
      </div>

      {/* Link & YouTube Preview Cards */}
      <section>
        <h3>Link &amp; YouTube Cards</h3>

        <div className="settings-row">
          <div className="row-info">
            <div className="row-label">Rich Link Preview Cards</div>
            <div className="row-hint">
              Render standalone website and YouTube URLs as interactive cards in the editor.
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
              <div className="row-label">Link Style</div>
              <div className="row-hint">
                Choose between the ultra-tight Smart Strip, compact Card, or Minimal bar.
              </div>
            </div>
            <SettingSelect
              value={linkCardCfg.linkCardStyle}
              options={LINK_STYLE_OPTIONS}
              onChange={(val) => updateSetting('linkCardStyle', val)}
              ariaLabel="Link Style"
            />
          </div>

          <div className="settings-row">
            <div className="row-info">
              <div className="row-label">Grid Columns</div>
              <div className="row-hint">
                Arrange consecutive standalone links into 1, 2, or 3 side-by-side cards.
              </div>
            </div>
            <SettingSelect
              value={String(linkCardCfg.linkCardColumns)}
              options={GRID_COLUMN_OPTIONS}
              onChange={(val) => updateSetting('linkCardColumns', Number(val))}
              ariaLabel="Grid Columns"
            />
          </div>

          <div className="settings-row">
            <div className="row-info">
              <div className="row-label">Card Width</div>
              <div className="row-hint">Horizontal span of link cards across the editor.</div>
            </div>
            <SettingSelect
              value={linkCardCfg.linkCardWidth}
              options={CARD_WIDTH_OPTIONS}
              onChange={(val) => updateSetting('linkCardWidth', val)}
              ariaLabel="Card Width"
            />
          </div>

          <div className="settings-row">
            <div className="row-info">
              <div className="row-label">Card Size</div>
              <div className="row-hint">Vertical density and thumbnail scale.</div>
            </div>
            <SettingSelect
              value={linkCardCfg.linkCardSize}
              options={CARD_SIZE_OPTIONS}
              onChange={(val) => updateSetting('linkCardSize', val)}
              ariaLabel="Card Size"
            />
          </div>

          <div className="settings-row">
            <div className="row-info">
              <div className="row-label">Thumbnail Position</div>
              <div className="row-hint">
                Placement for website preview images and YouTube thumbnails.
              </div>
            </div>
            <SettingSelect
              value={linkCardCfg.linkCardThumbnailPosition}
              options={THUMBNAIL_POSITION_OPTIONS}
              onChange={(val) => updateSetting('linkCardThumbnailPosition', val)}
              ariaLabel="Thumbnail Position"
            />
          </div>

          <div className="settings-row">
            <div className="row-info">
              <div className="row-label">Show Description</div>
              <div className="row-hint">Display page summary or short path inside cards.</div>
            </div>
            <Toggle
              checked={linkCardCfg.linkCardShowDescription}
              onChange={(e) => updateSetting('linkCardShowDescription', e.target.checked)}
            />
          </div>
        </div>
      </section>

      {/* Playback & In-App Browser */}
      <section>
        <h3>Playback &amp; Browser</h3>

        <div className="settings-row">
          <div className="row-info">
            <div className="row-label">YouTube Borderless Player</div>
            <div className="row-hint">
              Open YouTube video links in an in-app 16:9 cinema modal instead of the browser.
            </div>
          </div>
          <Toggle
            checked={linkCardCfg.youtubeOpenInModal}
            onChange={(e) => updateSetting('youtubeOpenInModal', e.target.checked)}
          />
        </div>

        <div className="settings-row">
          <div className="row-info">
            <div className="row-label">Open Websites in Lumina Browser</div>
            <div className="row-hint">
              Open links from Notes and Lumina Chat as borderless tabs inside Lumina Browser.
            </div>
          </div>
          <Toggle
            checked={linkCardCfg.openLinksInApp}
            onChange={(e) => updateSetting('openLinksInApp', e.target.checked)}
          />
        </div>

        <div className="settings-row">
          <div className="row-info">
            <div className="row-label">Lumina Browser Search Engine</div>
            <div className="row-hint">
              Default search engine used when typing queries in the Lumina Browser omnibox.
            </div>
          </div>
          <SettingSelect
            value={browserSearchEngine}
            options={SEARCH_ENGINE_OPTIONS}
            onChange={(val) => setBrowserSearchEngine(val as BrowserSearchEngine)}
          />
        </div>

        <div className="settings-row">
          <div className="row-info">
            <div className="row-label">Launch Lumina Browser</div>
            <div className="row-hint">
              Open the multi-tab Lumina Browser workspace tab directly.
            </div>
          </div>
          <button
            type="button"
            className="settings-action-btn"
            onClick={() => {
              openBrowserTab()
              window.dispatchEvent(new CustomEvent('close-settings-modal'))
            }}
          >
            Open Browser
          </button>
        </div>
      </section>
    </div>
  )
}

export default React.memo(SettingMedia)
