import React from 'react'
import {
  RefreshCw,
  Download,
  ArrowUpCircle,
  ExternalLink,
  Sparkles
} from 'lucide-react'
import { useUpdateStore } from '../../core/store/UpdateSetting'
import { useWorkspaceStore } from '../../core/store/workspaceStore'
import { useAppVersion } from './hook/useAppVersion'
import { PulseLoader } from '../../components/PulseLoader'
import { useI18n } from '../../core/i18n'

/**
 * SettingUpdate Component
 * Clean Islands UI settings panel for checking, downloading,
 * and installing Lumina desktop application updates.
 */
export const SettingUpdate: React.FC = () => {
  const { status, progress, updateInfo, error, download, install, check } = useUpdateStore()
  const { t } = useI18n()
  const appVersion = useAppVersion()

  const isChecking = status === 'checking'
  const isDownloading = status === 'downloading'
  const isReady = status === 'ready'
  const isAvailable = status === 'available'
  const isUpToDate = status === 'not-available' || status === 'idle'
  const isError = status === 'error'

  const handleAction = () => {
    if (isAvailable) {
      download()
    } else if (isReady) {
      install()
    } else {
      check()
    }
  }

  const handleOpenReleases = () => {
    window.open('https://github.com/Saboor-Hamedi/brinsharp/releases', '_blank', 'noopener,noreferrer')
  }

  const formatBytes = (bytes?: number) => {
    if (!bytes || bytes <= 0) return '0 MB'
    const mb = bytes / (1024 * 1024)
    return `${mb.toFixed(1)} MB`
  }

  const errorMessage =
    typeof error === 'string'
      ? error
      : error?.message || 'Could not reach update server. Check your internet connection.'

  return (
    <div className="settings-pane">
      <div className="settings-pane-header">
        <div className="settings-pane-header-info">
          <h2 className="settings-pane-title">{t('settings.update.title')}</h2>
          <p className="settings-pane-subtitle">
            {t('settings.update.subtitle')}
          </p>
        </div>
      </div>

      <section style={{ marginBottom: '20px' }}>
        <div className="settings-row">
          <div className="row-info">
            <div className="row-label" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span>Brinsharp Desktop</span>
              <span className="value-badge">v{appVersion || '2.1.1'}</span>
            </div>
            <div className="row-hint">
              {isChecking && t('settings.update.checking')}
              {isAvailable && t('settings.update.available', { version: updateInfo?.version || 'new' })}
              {isDownloading &&
                `Downloading update... ${Math.round(progress?.percent || 0)}% (${formatBytes(progress?.transferred)} of ${formatBytes(progress?.total)})`}
              {isReady && t('settings.update.ready')}
              {isError && errorMessage}
              {isUpToDate && !isChecking && t('settings.update.upToDate')}
            </div>
          </div>

          <button
            type="button"
            className="btn btn-primary"
            onClick={handleAction}
            disabled={isChecking || isDownloading}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              minWidth: '140px',
              height: '30px',
              minHeight: '30px',
              maxHeight: '30px',
              padding: '0 14px',
              fontSize: '12px',
              fontWeight: 600,
              boxSizing: 'border-box',
              flexShrink: 0
            }}
          >
            {isChecking ? (
              <>
                <PulseLoader size="xs" inline delayMs={0} message="" tone="current" />
                <span>{t('settings.update.checkingBtn')}</span>
              </>
            ) : isDownloading ? (
              <>
                <Download size={13} />
                <span>{Math.round(progress?.percent || 0)}%</span>
              </>
            ) : isReady ? (
              <>
                <ArrowUpCircle size={13} />
                <span>{t('settings.update.restartBtn')}</span>
              </>
            ) : isAvailable ? (
              <>
                <Download size={13} />
                <span>{t('settings.update.downloadBtn', { version: updateInfo?.version || 'Update' })}</span>
              </>
            ) : (
              <>
                <RefreshCw size={13} />
                <span>{t('settings.update.checkBtn')}</span>
              </>
            )}
          </button>
        </div>

        <div className="settings-row">
          <div className="row-info">
            <div className="row-label">{t('settings.update.releaseNotes')}</div>
            <div className="row-hint">{t('settings.update.releaseNotesHint')}</div>
          </div>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                useWorkspaceStore.getState().openReleaseNotesTab()
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                height: '30px',
                padding: '0 12px',
                fontSize: '12px'
              }}
            >
              <Sparkles size={12} />
              <span>{t('settings.update.whatsNew')}</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleOpenReleases}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                height: '30px',
                padding: '0 12px',
                fontSize: '12px'
              }}
            >
              <ExternalLink size={12} />
              <span>{t('settings.update.viewGithub')}</span>
            </button>
          </div>
        </div>
      </section>
    </div>
  )
}

export default React.memo(SettingUpdate)
