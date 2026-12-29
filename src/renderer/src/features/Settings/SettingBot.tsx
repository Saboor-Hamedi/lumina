import React, { useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Clock,
  Loader2,
  Play,
  ShieldCheck,
  Square,
  Trash2
} from 'lucide-react'
import { useSettingsStore } from '../../core/store/SettingStore'
import {
  DEFAULT_TELEGRAM_BOT_SETTINGS,
  parseAllowedUserIds,
  startTelegramBot,
  stopTelegramBot,
  testTelegramBotConnection,
  useBotStore,
  type TelegramBotSettings
} from '../bot'
import { ApiKeyInput } from './components/ApiKeyInput'
import { useI18n } from '../../core/i18n'
import './css/settingBot.css'

const STATUS_META = {
  connected: { label: 'Connected', color: '#22c55e' },
  connecting: { label: 'Connecting…', color: '#f59e0b' },
  error: { label: 'Error', color: '#ef4444' },
  disconnected: { label: 'Offline', color: 'var(--text-muted)' }
} as const

/**
 * Settings → Bot
 * Clean, spacious Telegram Bot configuration persisted in `app_config.json`.
 */
export const SettingBot: React.FC = () => {
  const { t } = useI18n()
  const rawBot = useSettingsStore((s) => s.settings.telegramBot as TelegramBotSettings | undefined)
  const updateSetting = useSettingsStore((s) => s.updateSetting)
  const bot: TelegramBotSettings = { ...DEFAULT_TELEGRAM_BOT_SETTINGS, ...(rawBot ?? {}) }

  const status = useBotStore((s) => s.status)
  const botUsername = useBotStore((s) => s.botUsername)
  const lastError = useBotStore((s) => s.lastError)
  const logs = useBotStore((s) => s.logs)
  const clearLogs = useBotStore((s) => s.clearLogs)

  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null)
  const [showCommands, setShowCommands] = useState(false)
  const [showLogs, setShowLogs] = useState(false)

  const patchBot = (patch: Partial<TelegramBotSettings>) => {
    void updateSetting('telegramBot', { ...bot, ...patch })
  }

  const handleTest = async () => {
    if (!bot.token.trim()) return
    setTesting(true)
    setTestResult(null)
    try {
      const res = await testTelegramBotConnection(bot.token)
      if (res.ok) {
        setTestResult({
          ok: true,
          text: `Verified @${res.username ?? res.firstName ?? 'bot'}`
        })
      } else {
        setTestResult({ ok: false, text: res.error || 'Connection failed.' })
      }
    } catch (err) {
      setTestResult({ ok: false, text: err instanceof Error ? err.message : 'Network error.' })
    } finally {
      setTesting(false)
    }
  }

  const handleToggleRunning = () => {
    if (status === 'connected' || status === 'connecting') {
      stopTelegramBot()
      patchBot({ enabled: false })
    } else {
      const next = { ...bot, enabled: true }
      void updateSetting('telegramBot', next)
      void startTelegramBot(next)
    }
  }

  const meta = STATUS_META[status]
  const isRunning = status === 'connected' || status === 'connecting'
  const allowedCount = parseAllowedUserIds(bot.allowedUserIds || '').size
  const hasAllowlist = allowedCount > 0
  const lockActive = Boolean(bot.strictPrivacyLock) && !hasAllowlist
  const remindersCount = (bot.reminders ?? []).length
  const privacyLabel = lockActive ? 'Blocking' : hasAllowlist ? `Locked (${allowedCount})` : 'Open'
  const privacyColor = lockActive ? '#f59e0b' : hasAllowlist ? '#22c55e' : 'var(--text-muted)'

  return (
    <div className="settings-pane bot-settings-pane" data-testid="settings-bot-pane">
      {/* Header with primary Test & Connect actions at the top */}
      <div className="bot-header-row">
        <div className="bot-title-group">
          <div className="bot-title-line">
            <h2 className="settings-pane-title" style={{ margin: 0 }}>
              {t('settings.bot.title')}
            </h2>
            <span
              className="bot-status-pill"
              style={{ color: meta.color }}
              data-testid="bot-status-badge"
            >
              <span className="bot-status-dot" />
              {status === 'connected' && botUsername ? `@${botUsername}` : meta.label}
            </span>
          </div>
          <p className="settings-pane-subtitle" style={{ margin: 0 }}>
            {t('settings.bot.subtitle')}
          </p>
        </div>

        <div className="bot-top-actions">
          <button
            type="button"
            className="bot-btn"
            onClick={() => void handleTest()}
            disabled={testing || !bot.token.trim()}
            data-testid="bot-test-btn"
          >
            {testing ? <Loader2 size={13} className="spin" /> : <CheckCircle2 size={13} />}
            <span>{testing ? t('settings.bot.testing') : t('settings.bot.test')}</span>
          </button>

          <button
            type="button"
            className={`bot-btn ${isRunning ? 'bot-btn-danger' : 'bot-btn-primary'}`}
            onClick={handleToggleRunning}
            disabled={!bot.token.trim() && !isRunning}
            data-testid="bot-connect-btn"
          >
            {isRunning ? (
              <>
                <Square size={12} />
                <span>{t('settings.bot.stop')}</span>
              </>
            ) : (
              <>
                <Play size={12} />
                <span>{t('settings.bot.connect')}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {testResult && (
        <div className={`bot-feedback-banner ${testResult.ok ? 'ok' : 'error'}`} role="status">
          {testResult.ok ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}
          <span>{testResult.text}</span>
        </div>
      )}

      {lastError && !testResult?.text && (
        <div className="bot-feedback-banner error" role="alert">
          <AlertCircle size={14} />
          <span>{lastError}</span>
        </div>
      )}

      {/* Compact at-a-glance status strip */}
      <div className="bot-stats-strip">
        <div className="bot-stat-chip">
          <span className="bot-stat-label">{t('settings.bot.privacy')}</span>
          <span className="bot-stat-value" style={{ color: privacyColor }}>
            {privacyLabel}
          </span>
        </div>
        <div className="bot-stat-chip">
          <span className="bot-stat-label">{t('settings.bot.reminders')}</span>
          <span className="bot-stat-value">
            {remindersCount === 0 ? t('settings.bot.none') : `${remindersCount} active`}
          </span>
        </div>
      </div>

      {/* Connection card */}
      <section className="bot-card">
        {/* <h3 className="bot-card-title">Connection</h3> */}

        <div className="bot-row">
          <div className="bot-row-info">
            <div className="bot-row-label">{t('settings.bot.autoConnect')}</div>
            <div className="bot-row-hint">
              {t('settings.bot.autoConnectHint')}
            </div>
          </div>
          <label className="lumina-switch">
            <input
              type="checkbox"
              checked={bot.enabled}
              onChange={(e) => patchBot({ enabled: e.target.checked })}
              aria-label="Enable Telegram Bot"
            />
            <span className="lumina-switch-slider" />
          </label>
        </div>

        <div className="bot-row bot-row-stack">
          <div className="bot-row-info">
            <div className="bot-row-label">{t('settings.bot.apiToken')}</div>
            <div className="bot-row-hint">
              Create via <strong>@BotFather</strong> → <code>/newbot</code>. Encrypted at rest (
              <code>enc:v1:</code>).
            </div>
          </div>
          <ApiKeyInput
            value={bot.token}
            onChange={(val) => {
              setTestResult(null)
              patchBot({ token: val ?? '' })
            }}
            placeholder="123456789:AAH..."
            ariaLabel="Telegram Bot API Token"
          />
        </div>

        <div className="bot-row bot-row-stack">
          <div className="bot-row-info">
            <div className="bot-row-label">{t('settings.bot.allowedUsers')}</div>
            <div className="bot-row-hint">
              Comma-separated numeric Telegram IDs. Send <code>/id</code> to your bot to find yours.
            </div>
          </div>
          <input
            type="text"
            className="bot-input"
            placeholder="e.g. 123456789"
            value={bot.allowedUserIds}
            onChange={(e) => patchBot({ allowedUserIds: e.target.value })}
            aria-label="Allowed Telegram User IDs"
          />
        </div>
      </section>

      {/* Behavior & Privacy card */}
      <section className="bot-card">
        <h3 className="bot-card-title">{t('settings.bot.section.behavior')}</h3>

        <div className="bot-row">
          <div className="bot-row-info">
            <div className="bot-row-label">{t('settings.bot.aiReplies')}</div>
            <div className="bot-row-hint">
              {t('settings.bot.aiRepliesHint')}
            </div>
          </div>
          <label className="lumina-switch">
            <input
              type="checkbox"
              checked={bot.aiReplies}
              onChange={(e) => patchBot({ aiReplies: e.target.checked })}
              aria-label="Enable AI Replies"
            />
            <span className="lumina-switch-slider" />
          </label>
        </div>

        <div className="bot-row">
          <div className="bot-row-info">
            <div className="bot-row-label">
              <ShieldCheck
                size={14}
                style={{
                  color: lockActive ? '#f59e0b' : hasAllowlist ? '#22c55e' : 'var(--text-muted)'
                }}
              />
              <span>{t('settings.bot.strictPrivacy')}</span>
            </div>
            <div className="bot-row-hint">
              {lockActive
                ? 'Blocking deletes, PC files & uploads until an Allowed User ID is added.'
                : 'Optional: block destructive tools & file access when Allowed User IDs is empty.'}
            </div>
          </div>
          <label className="lumina-switch">
            <input
              type="checkbox"
              checked={Boolean(bot.strictPrivacyLock)}
              onChange={(e) => patchBot({ strictPrivacyLock: e.target.checked })}
              aria-label="Strict Privacy Lock"
            />
            <span className="lumina-switch-slider" />
          </label>
        </div>

        <div className="bot-row">
          <div className="bot-row-info">
            <div className="bot-row-label">
              <Clock size={14} style={{ color: 'var(--text-muted)' }} />
              <span>{t('settings.bot.dailyDigest')}</span>
            </div>
            <div className="bot-row-hint">
              {t('settings.bot.dailyDigestHint')}
            </div>
          </div>
          <div className="bot-digest-controls">
            <input
              type="time"
              className="bot-time-input"
              value={bot.dailyDigestTime || '09:00'}
              disabled={!bot.dailyDigestEnabled}
              onChange={(e) => patchBot({ dailyDigestTime: e.target.value || '09:00' })}
              aria-label="Daily Digest Time"
            />
            <label className="lumina-switch">
              <input
                type="checkbox"
                checked={Boolean(bot.dailyDigestEnabled)}
                onChange={(e) => patchBot({ dailyDigestEnabled: e.target.checked })}
                aria-label="Enable Daily Workspace Digest"
              />
              <span className="lumina-switch-slider" />
            </label>
          </div>
        </div>
      </section>

      {/* Collapsible reference & logs */}
      <div className="bot-disclosures">
        <button
          type="button"
          className="bot-disclosure-trigger"
          onClick={() => setShowCommands((v) => !v)}
        >
          <ChevronRight
            size={14}
            style={{
              transform: showCommands ? 'rotate(90deg)' : 'none',
              transition: 'transform 140ms ease'
            }}
          />
          <span>{t('settings.bot.commandsTitle')}</span>
        </button>

        {showCommands && (
          <div className="bot-disclosure-body bot-cmd-grid">
            <code>/search &lt;q&gt;</code>
            <span>Search notes with one-tap Read, Preview, Open &amp; Delete</span>
            <code>/recent</code>
            <span>Show latest notes with quick-action buttons</span>
            <code>/note &lt;text&gt;</code>
            <span>Save a quick note to your workspace</span>
            <code>/remind &lt;when&gt; &lt;msg&gt;</code>
            <span>
              Schedule reminders (<code>10m</code>, <code>09:00</code>, <code>daily 09:00</code>)
            </span>
            <code>/reminders</code>
            <span>List active scheduled reminders</span>
            <code>/digest</code>
            <span>Send today&apos;s workspace summary now</span>
            <code>/status</code>
            <span>Show AI, privacy lock, and reminder status</span>
            <code>/id</code>
            <span>Print your Telegram User ID for Allowed User IDs</span>
            <code>/clear</code>
            <span>Reset conversation memory for this chat</span>
            <code>Photo / PDF / Voice</code>
            <span>
              Saves to <code>.lumina/assets/</code>; add a caption to file into any note
            </span>
          </div>
        )}

        <div className="bot-disclosure-header">
          <button
            type="button"
            className="bot-disclosure-trigger"
            onClick={() => setShowLogs((v) => !v)}
          >
            <ChevronRight
              size={14}
              style={{
                transform: showLogs ? 'rotate(90deg)' : 'none',
                transition: 'transform 140ms ease'
              }}
            />
            <span>{t('settings.bot.activityLog')}</span>
            {logs.length > 0 && (
              <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 500 }}>
                ({logs.length})
              </span>
            )}
          </button>
          {showLogs && logs.length > 0 && (
            <button
              type="button"
              className="bot-btn"
              style={{ height: 26, padding: '0 9px' }}
              onClick={clearLogs}
            >
              <Trash2 size={12} />
              <span>{t('common.clear')}</span>
            </button>
          )}
        </div>

        {showLogs && (
          <div className="bot-disclosure-body bot-log-list">
            {logs.length === 0 ? (
              <span>{t('settings.bot.noActivity')}</span>
            ) : (
              logs.map((entry) => (
                <div
                  key={entry.id}
                  className="bot-log-entry"
                  style={{
                    color:
                      entry.level === 'error'
                        ? '#ef4444'
                        : entry.level === 'in'
                          ? 'var(--text-accent)'
                          : 'var(--text-main)'
                  }}
                >
                  <span className="bot-log-time">
                    {new Date(entry.timestamp).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit'
                    })}
                  </span>
                  <span style={{ wordBreak: 'break-word' }}>{entry.text}</span>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export default SettingBot
