import React, { useState } from 'react'
import { Bot, CheckCircle2, Loader2, Play, Square, Trash2, AlertCircle } from 'lucide-react'
import { useSettingsStore } from '../../core/store/SettingStore'
import {
  DEFAULT_TELEGRAM_BOT_SETTINGS,
  startTelegramBot,
  stopTelegramBot,
  testTelegramBotConnection,
  useBotStore,
  type TelegramBotSettings
} from '../bot'
import { ApiKeyInput } from './components/ApiKeyInput'

const STATUS_META = {
  connected: { label: 'Connected', color: '#22c55e' },
  connecting: { label: 'Connecting…', color: '#f59e0b' },
  error: { label: 'Error', color: '#ef4444' },
  disconnected: { label: 'Offline', color: 'var(--text-muted)' }
} as const

/**
 * Settings → Bot
 * Modular Telegram Bot configuration persisted in `app_config.json`.
 */
export const SettingBot: React.FC = () => {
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

  const patchBot = (patch: Partial<TelegramBotSettings>) => {
    void updateSetting('telegramBot', { ...bot, ...patch })
  }

  const handleTest = async () => {
    setTesting(true)
    setTestResult(null)
    const res = await testTelegramBotConnection(bot.token)
    setTesting(false)
    if (res.ok) {
      setTestResult({
        ok: true,
        text: `Connected to @${res.username ?? res.firstName ?? 'bot'}`
      })
    } else {
      setTestResult({ ok: false, text: res.error || 'Connection failed.' })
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

  return (
    <div className="settings-pane" data-testid="settings-bot-pane">
      <div className="settings-pane-header">
        <div className="settings-pane-header-info">
          <h2 className="settings-pane-title">Bot</h2>
          <p className="settings-pane-subtitle">
            Connect your own Telegram bot to chat with Lumina and capture quick notes from your phone.
          </p>
        </div>
      </div>

      <section>
        <h3>Telegram Connection</h3>

        <div className="settings-row">
          <div className="row-info">
            <div className="row-label" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Bot size={14} />
              <span>Enable Telegram Bot</span>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  color: meta.color,
                  padding: '1px 7px',
                  borderRadius: 999,
                  background: 'color-mix(in srgb, currentColor 14%, transparent)'
                }}
                data-testid="bot-status-badge"
              >
                {status === 'connected' && botUsername ? `@${botUsername}` : meta.label}
              </span>
            </div>
            <div className="row-hint">
              Runs free long-polling while Lumina is open. No domain, webhook, or server needed.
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

        <div className="settings-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
          <div className="row-info">
            <div className="row-label">Bot API Token</div>
            <div className="row-hint">
              Open Telegram → search <strong>@BotFather</strong> → send <code>/newbot</code> → paste your token here.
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

        <div className="settings-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
          <div className="row-info">
            <div className="row-label">Allowed User IDs (Privacy Lock)</div>
            <div className="row-hint">
              Comma-separated Telegram user IDs allowed to use your bot. Send <code>/id</code> to your bot to find yours.
            </div>
          </div>
          <input
            type="text"
            className="settings-secret-input"
            placeholder="e.g. 123456789, 987654321 (recommended for privacy)"
            value={bot.allowedUserIds}
            onChange={(e) => patchBot({ allowedUserIds: e.target.value })}
            aria-label="Allowed Telegram User IDs"
          />
          {!bot.allowedUserIds.trim() && (
            <span style={{ fontSize: 11, color: '#f59e0b' }}>
              Recommended: paste your Telegram User ID here so only you can read/manage your notes.
            </span>
          )}
        </div>

        <div className="settings-row">
          <div className="row-info">
            <div className="row-label">AI Replies</div>
            <div className="row-hint">
              Answer regular messages using the active provider in Settings → AI Assistant.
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

        <div className="settings-row" style={{ justifyContent: 'flex-start', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="settings-action-btn"
            onClick={() => void handleTest()}
            disabled={testing || !bot.token.trim()}
          >
            {testing ? <Loader2 size={13} className="spin" /> : <CheckCircle2 size={13} />}
            <span>{testing ? 'Testing…' : 'Test Connection'}</span>
          </button>

          <button
            type="button"
            className="settings-action-btn"
            onClick={handleToggleRunning}
            disabled={!bot.token.trim() && status !== 'connected' && status !== 'connecting'}
          >
            {status === 'connected' || status === 'connecting' ? (
              <>
                <Square size={12} />
                <span>Stop Bot</span>
              </>
            ) : (
              <>
                <Play size={12} />
                <span>Connect Now</span>
              </>
            )}
          </button>

          {testResult && (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                fontSize: 12,
                color: testResult.ok ? '#22c55e' : '#ef4444'
              }}
            >
              {testResult.ok ? <CheckCircle2 size={13} /> : <AlertCircle size={13} />}
              {testResult.text}
            </span>
          )}
        </div>

        {lastError && (
          <div
            style={{
              marginTop: 8,
              fontSize: 12,
              color: '#ef4444',
              padding: '8px 10px',
              borderRadius: 8,
              background: 'color-mix(in srgb, #ef4444 10%, transparent)',
              border: '1px solid color-mix(in srgb, #ef4444 30%, transparent)'
            }}
          >
            {lastError}
          </div>
        )}
      </section>

      <section style={{ marginTop: 24 }}>
        <h3>Commands</h3>
        <div className="row-hint" style={{ lineHeight: 1.8 }}>
          <code>/start</code> or <code>/help</code> — Show commands<br />
          <code>/ping</code> — Check if Lumina is online<br />
          <code>/status</code> — Show active AI &amp; bot status<br />
          <code>/id</code> — Print your Telegram User ID for the privacy lock<br />
          <code>/note &lt;text&gt;</code> — Save a quick note into your workspace<br />
          <code>/search &lt;query&gt;</code> — Search notes in your vault<br />
          <code>/clear</code> — Reset chat memory
        </div>
      </section>

      <section style={{ marginTop: 24 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <h3 style={{ margin: 0 }}>Activity Log</h3>
          {logs.length > 0 && (
            <button type="button" className="settings-action-btn" onClick={clearLogs}>
              <Trash2 size={12} />
              <span>Clear</span>
            </button>
          )}
        </div>
        <div
          style={{
            maxHeight: 180,
            overflowY: 'auto',
            borderRadius: 8,
            border: '1px solid var(--border-dim)',
            background: 'var(--bg-app)',
            padding: 8,
            fontSize: 11.5,
            display: 'flex',
            flexDirection: 'column',
            gap: 4
          }}
        >
          {logs.length === 0 ? (
            <span style={{ color: 'var(--text-muted)' }}>No bot activity yet.</span>
          ) : (
            logs.map((entry) => (
              <div
                key={entry.id}
                style={{
                  display: 'flex',
                  gap: 8,
                  color:
                    entry.level === 'error'
                      ? '#ef4444'
                      : entry.level === 'in'
                        ? 'var(--text-accent)'
                        : 'var(--text-main)'
                }}
              >
                <span style={{ color: 'var(--text-muted)', flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>
                  {new Date(entry.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                </span>
                <span style={{ wordBreak: 'break-word' }}>{entry.text}</span>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  )
}

export default SettingBot
