/**
 * CommandPalettePreview.tsx
 *
 * Right-hand details and note preview column for the universal Command Palette.
 * Renders command details, setting metadata & options, lazy note previews, or empty state.
 */
import React from 'react'
import { FileText, Search } from 'lucide-react'
import type { Settings as AppSettings } from '../../core/store/SettingStore'
import { useI18n } from '../../core/i18n'
import type { PaletteItem } from './commandPaletteTypes'

const PreviewCommandPalette = React.lazy(() =>
  import('./PreviewCommandPalette').then((m) => ({ default: m.PreviewCommandPalette }))
)

export interface CommandPalettePreviewProps {
  selectedItem: PaletteItem | null
  previewContent: string | null
  isPreviewReady: boolean
  settingsSnapshot: AppSettings
  onClose: () => void
  widthPercent: number
}

const PlainPreviewFallback: React.FC<{ content: string }> = ({ content }) => (
  <div
    className="preview-body seamless-scrollbar"
    style={{
      padding: '12px 16px',
      fontSize: '12.5px',
      lineHeight: 1.6,
      color: 'var(--text-muted)',
      whiteSpace: 'pre-wrap',
      overflow: 'hidden'
    }}
  >
    {content.slice(0, 800)}
  </div>
)

export const CommandPalettePreview: React.FC<CommandPalettePreviewProps> = React.memo(
  ({ selectedItem, previewContent, isPreviewReady, settingsSnapshot, onClose, widthPercent }) => {
    const { t } = useI18n()

    return (
      <div
        className="palette-preview-col"
        style={{
          width: `${widthPercent}%`,
          height: '100%',
          maxHeight: '100%',
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden'
        }}
      >
        {selectedItem?.matchType === 'command' && selectedItem.command ? (
          <div className="command-details-preview">
            <div className="command-details-header">
              <div className="command-details-badge-row">
                <span className="command-details-cat">{selectedItem.command.category}</span>
                {selectedItem.command.shortcut && (
                  <div className="palette-shortcut" style={{ marginLeft: 'auto' }}>
                    {selectedItem.command.shortcut.split('+').map((key, i) => (
                      <kbd key={i}>{key.trim()}</kbd>
                    ))}
                  </div>
                )}
              </div>
              <div className="command-details-title">{selectedItem.command.title}</div>
            </div>
            <div className="command-details-desc">
              Run <strong>{selectedItem.command.title}</strong> directly from the command palette.
            </div>
            <div style={{ marginTop: 'auto', fontSize: '10.5px', opacity: 0.6 }}>
              Press <kbd>↵ Enter</kbd> to execute command
            </div>
          </div>
        ) : selectedItem?.matchType === 'setting' && selectedItem.settingDef ? (
          (() => {
            const curVal = selectedItem.settingDef.getValue(settingsSnapshot)
            const displayVal = selectedItem.settingDef.formatValue
              ? selectedItem.settingDef.formatValue(curVal)
              : String(curVal)
            return (
              <div className="command-details-preview">
                <div className="command-details-header">
                  <div className="command-details-badge-row">
                    <span className="command-details-cat">{selectedItem.settingDef.category}</span>
                    <span className="setting-value-badge" style={{ marginLeft: 'auto' }}>
                      {t('palette.current')} {displayVal}
                    </span>
                  </div>
                  <div className="command-details-title">{selectedItem.settingDef.title}</div>
                </div>
                <div className="command-details-desc">{selectedItem.settingDef.description}</div>
                {selectedItem.settingDef.options && (
                  <div style={{ marginTop: '8px' }}>
                    <div
                      style={{
                        fontSize: '10.5px',
                        fontWeight: 600,
                        color: 'var(--text-muted)',
                        marginBottom: '4px'
                      }}
                    >
                      {t('palette.availableOptions')}
                    </div>
                    <div className="command-details-options-list">
                      {selectedItem.settingDef.options.map((opt) => (
                        <div key={opt.value} className="command-details-option-item">
                          <span>{opt.label}</span>
                          {opt.value === curVal && (
                            <span
                              style={{
                                color: 'var(--accent-color)',
                                fontSize: '10.5px',
                                fontWeight: 600
                              }}
                            >
                              {t('palette.active')}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                <div style={{ marginTop: 'auto', fontSize: '10.5px', opacity: 0.6 }}>
                  {selectedItem.settingDef.type === 'boolean'
                    ? 'Press ↵ Enter to toggle value'
                    : selectedItem.settingDef.type === 'enum'
                      ? 'Press ↵ Enter to select an option'
                      : selectedItem.settingDef.type === 'number'
                        ? 'Press ↵ Enter to enter a new value'
                        : 'Press ↵ Enter to configure in Settings'}
                </div>
              </div>
            )
          })()
        ) : previewContent ? (
          <div className="palette-note-preview-shell">
            <div className="palette-note-preview-header">
              <FileText size={13} className="palette-note-preview-icon" />
              <span className="palette-note-preview-title">
                {selectedItem?.title || selectedItem?.fileName || 'Untitled'}
              </span>
              {selectedItem?.folderId && (
                <span className="palette-note-preview-folder">{selectedItem.folderId}</span>
              )}
            </div>
            {isPreviewReady ? (
              <React.Suspense fallback={<PlainPreviewFallback content={previewContent} />}>
                <PreviewCommandPalette content={previewContent} onClose={onClose} />
              </React.Suspense>
            ) : (
              <PlainPreviewFallback content={previewContent} />
            )}
          </div>
        ) : (
          <div className="palette-empty-preview">
            <div className="palette-empty-icon-wrap">
              <Search size={18} />
            </div>
            <div className="palette-empty-title">{t('palette.noPreview')}</div>
            <p className="palette-empty-subtitle">{t('palette.selectToPreview')}</p>
          </div>
        )}
      </div>
    )
  }
)

CommandPalettePreview.displayName = 'CommandPalettePreview'
