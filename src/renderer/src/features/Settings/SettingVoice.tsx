import React, { useEffect } from 'react'
import { Download, Loader2, Trash2 } from 'lucide-react'
import Toggle from '../../components/toggle'
import { useSettingsStore } from '../../core/store/SettingStore'
import { hasLuminaProAuth } from '../../core/luminaProClient'
import { formatBytes, useHexVoiceStore } from '../voice/hooks/hexVoice'
import { useI18n } from '../../core/i18n'

export const SettingVoice: React.FC = () => {
  const { settings, updateSetting } = useSettingsStore()
  const { t } = useI18n()

  const status = useHexVoiceStore((s) => s.status)
  const loading = useHexVoiceStore((s) => s.loading)
  const busy = useHexVoiceStore((s) => s.busy)
  const progressMsg = useHexVoiceStore((s) => s.progressMsg)
  const progressPct = useHexVoiceStore((s) => s.progressPct)
  const error = useHexVoiceStore((s) => s.error)
  const refreshStatus = useHexVoiceStore((s) => s.refreshStatus)
  const install = useHexVoiceStore((s) => s.install)
  const uninstall = useHexVoiceStore((s) => s.uninstall)

  useEffect(() => {
    if (!busy) {
      void refreshStatus(true)
    }
  }, [busy, refreshStatus])

  const hasCloudFallback = Boolean(
    hasLuminaProAuth() ||
      settings.deepSeekKey?.trim() ||
      settings.openaiKey?.trim() ||
      settings.geminiKey?.trim()
  )

  const statusText = loading && !status
    ? 'Checking...'
    : status?.managed
      ? `Installed in Brinsharp${status.version ? ` (${status.version})` : ''} · ${formatBytes(status.sizeBytes)}`
      : status?.systemFound
        ? `Ready (system copy${status.version ? ` ${status.version}` : ''})`
        : 'Not installed'

  return (
    <div className="settings-pane">
      <div className="settings-pane-header">
        <div className="settings-pane-header-info">
          <h2 className="settings-pane-title">{t('settings.voice.title')}</h2>
          <p className="settings-pane-subtitle">
            {t('settings.voice.subtitle')}
          </p>
        </div>
      </div>

      <section>
        <h3>{t('settings.voice.section.local')}</h3>

        <div className="settings-row">
          <div className="row-info">
            <div className="row-label">{t('settings.voice.engineStatus')}</div>
            <div className="row-hint">
              {progressMsg || error || `${statusText} · Free & offline. Uninstall only removes Brinsharp's copy.`}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
            {!status?.managed ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void install()}
                disabled={busy !== null || (loading && !status)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '5px 10px',
                  fontSize: '12px',
                  height: '28px',
                  whiteSpace: 'nowrap'
                }}
              >
                {busy === 'install' ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} />}
                {busy === 'install'
                  ? progressPct !== null
                    ? `${progressPct}%`
                    : t('settings.voice.installing')
                  : status?.systemFound
                    ? t('settings.voice.installCopy')
                    : t('settings.voice.install')}
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void uninstall()}
                disabled={busy !== null || (loading && !status)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '5px 10px',
                  fontSize: '12px',
                  height: '28px',
                  color: '#f87171',
                  whiteSpace: 'nowrap'
                }}
              >
                {busy === 'uninstall' ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                {busy === 'uninstall' ? t('settings.voice.removing') : t('settings.voice.uninstall')}
              </button>
            )}
          </div>
        </div>

        {busy === 'install' && (
          <div
            style={{
              height: '3px',
              width: '100%',
              borderRadius: '999px',
              background: 'rgba(255, 255, 255, 0.08)',
              overflow: 'hidden',
              margin: '0 0 8px'
            }}
            aria-label="Download progress"
          >
            <div
              style={{
                height: '100%',
                width: `${Math.max(4, progressPct ?? 4)}%`,
                background: 'var(--accent-color, #3b82f6)',
                borderRadius: '999px',
                transition: 'width 200ms ease'
              }}
            />
          </div>
        )}

        <div className="settings-row">
          <div className="row-info">
            <div className="row-label">{t('settings.voice.useLocal')}</div>
            <div className="row-hint">{t('settings.voice.useLocalHint')}</div>
          </div>
          <Toggle
            checked={Boolean(settings.useHexVoice)}
            onChange={(e) => updateSetting('useHexVoice', e.target.checked)}
          />
        </div>
      </section>

      <section style={{ marginTop: '20px' }}>
        <h3>{t('settings.voice.section.dictation')}</h3>

        <div className="settings-row">
          <div className="row-info">
            <div className="row-label">{t('settings.voice.aiFallback')}</div>
            <div className="row-hint">{t('settings.voice.aiFallbackHint')}</div>
          </div>
          <span style={{ fontSize: '12px', opacity: 0.85, flexShrink: 0, color: hasCloudFallback ? '#4ade80' : '#f87171' }}>
            {hasCloudFallback ? t('settings.voice.ready') : t('settings.voice.notConfigured')}
          </span>
        </div>

        <div className="settings-row">
          <div className="row-info">
            <div className="row-label">{t('settings.ai.reviewVoice')}</div>
            <div className="row-hint">{t('settings.voice.reviewVoiceHint')}</div>
          </div>
          <Toggle
            checked={!(settings.voiceAutoSend ?? false)}
            onChange={(e) => updateSetting('voiceAutoSend', !e.target.checked)}
          />
        </div>
      </section>
    </div>
  )
}

export default React.memo(SettingVoice)
