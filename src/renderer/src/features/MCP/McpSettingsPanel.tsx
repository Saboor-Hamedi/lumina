import React, { useEffect, useState } from 'react'
import {
  Plug,
  Copy,
  Check,
  ChevronDown,
  ChevronRight,
  RefreshCw,
  HelpCircle
} from 'lucide-react'
import Toggle from '../../components/toggle'
import { Tooltip } from '../../ui/Tooltip'
import { useMcpStore } from './mcpStore'
import type { McpHostAppStatus } from './types'
import { useI18n } from '../../core/i18n'
import './css/mcp.css'

const ClaudeIcon: React.FC<{ size?: number }> = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M12 2.5V21.5M2.5 12H21.5M5.3 5.3L18.7 18.7M18.7 5.3L5.3 18.7"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
    />
  </svg>
)

const AntigravityIcon: React.FC<{ size?: number }> = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M12 3L4.5 19.5C4.1 20.4 5 21.3 5.9 20.8L12 17.4L18.1 20.8C19 21.3 19.9 20.4 19.5 19.5L12 3Z"
      fill="currentColor"
    />
  </svg>
)

const CodexIcon: React.FC<{ size?: number }> = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.9" />
    <path
      d="M9 9.25L6.5 12L9 14.75M15 9.25L17.5 12L15 14.75M13 8.5L11 15.5"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
)

function renderHostAppIcon(appId: string) {
  switch (appId) {
    case 'claude':
      return <ClaudeIcon size={15} />
    case 'antigravity':
      return <AntigravityIcon size={15} />
    case 'codex':
      return <CodexIcon size={15} />
    default:
      return <Plug size={15} />
  }
}

function renderHostAppTooltip(app: McpHostAppStatus, readOnly: boolean) {
  const detailsByApp: Record<string, { summary: string; tip: string }> = {
    claude: {
      summary:
        'Syncs Claude Desktop (Chat) and Claude Code (~/.claude.json) so Claude can read, search, and explore your active Brinsharp workspace.',
      tip: 'Restart Claude Desktop or open a new chat after connecting. Workspace switches sync live.'
    },
    antigravity: {
      summary:
        'Registers Brinsharp in Antigravity MCP config so agents can search notes, inspect tags, and traverse your Knowledge Graph.',
      tip: 'Start a new Antigravity session after connecting. Workspace switches sync automatically.'
    },
    codex: {
      summary:
        'Adds [mcp_servers.lumina] to Codex config.toml so Codex CLI and Codex App can query your Brinsharp workspace directly.',
      tip: 'Restart Codex or open a new thread after connecting. Workspace switches sync live.'
    }
  }

  const info = detailsByApp[app.id] || {
    summary: `Connects ${app.name} to your active Brinsharp workspace over local MCP.`,
    tip: 'Restart the app after connecting.'
  }

  const statusText = app.connected ? 'Connected' : app.detected ? 'Detected' : 'Not detected'
  const statusClass = app.connected ? 'is-connected' : app.detected ? 'is-detected' : ''

  return (
    <div className="mcp-info-tooltip">
      <div className="mcp-info-tooltip-head">
        <strong>{app.name} MCP</strong>
        <span className={`mcp-info-tooltip-status ${statusClass}`}>{statusText}</span>
      </div>
      <p className="mcp-info-tooltip-desc">{info.summary}</p>
      <div className="mcp-info-tooltip-meta">
        <span>Access: {readOnly ? 'Read-Only' : 'Read & Write'}</span>
        <span>•</span>
        <span>Click icon to open config</span>
      </div>
      <code className="mcp-info-tooltip-path">{app.configPath}</code>
      <p className="mcp-info-tooltip-tip">{info.tip}</p>
    </div>
  )
}

const McpSettingsPanelInner: React.FC = () => {
  const { t } = useI18n()
  const {
    config,
    hostApps,
    busyHostAppId,
    snippet,
    hydrated,
    hydrate,
    setLocalServerReadOnly,
    refreshSnippet,
    refreshHostApps,
    installHostApp,
    uninstallHostApp
  } = useMcpStore()

  const [showManualJson, setShowManualJson] = useState(false)
  const [copiedSnippet, setCopiedSnippet] = useState(false)

  useEffect(() => {
    if (!hydrated) {
      void hydrate()
    } else {
      if (!snippet) void refreshSnippet()
      if (hostApps.length === 0) void refreshHostApps()
    }
  }, [hydrated, hydrate, snippet, refreshSnippet, hostApps.length, refreshHostApps])

  const handleCopySnippet = async () => {
    if (!snippet?.configJson) return
    try {
      await navigator.clipboard.writeText(snippet.configJson)
      setCopiedSnippet(true)
      window.dispatchEvent(
        new CustomEvent('show-toast', {
          detail: { message: 'MCP server config copied', type: 'success', duration: 1600 }
        })
      )
      setTimeout(() => setCopiedSnippet(false), 1800)
    } catch {
      // ignore
    }
  }

  const handleOpenAppDir = async (appId: string) => {
    const api = (window as any).api
    if (!api?.mcpOpenHostAppDir) return
    try {
      await api.mcpOpenHostAppDir(appId)
    } catch (err: any) {
      window.dispatchEvent(
        new CustomEvent('show-toast', {
          detail: {
            message: typeof err === 'string' ? err : err?.message || 'Config folder not found yet',
            type: 'info',
            duration: 2400
          }
        })
      )
    }
  }

  return (
    <div className="settings-pane">
      <div className="settings-pane-header">
        <div className="settings-pane-header-info">
          <h2 className="settings-pane-title">{t('settings.mcp.title')}</h2>
          <p className="settings-pane-subtitle">
            {t('settings.mcp.subtitle')}
          </p>
        </div>
      </div>

      <div className="settings-pane-content-grow">
        <section>
          <h3>{t('settings.mcp.aiApps')}</h3>

          {hostApps.map((app) => {
            const isBusy = busyHostAppId === app.id
            return (
              <div key={app.id} className="settings-row mcp-host-row">
                <div className="mcp-host-left">
                  <div className={`mcp-app-avatar mcp-app-${app.id}`}>
                    {renderHostAppIcon(app.id)}
                  </div>
                  <div className="row-info">
                    <div className="mcp-server-title-line">
                      <span className="row-label">{app.name}</span>
                      {!app.connected && app.detected && <span className="mcp-tag">{t('settings.mcp.detected')}</span>}
                    </div>
                  </div>
                </div>
                <div className="mcp-host-actions">
                  <Tooltip
                    position="left"
                    maxWidth={290}
                    delay={120}
                    text={() => renderHostAppTooltip(app, config.localServer.readOnly)}
                  >
                    <button
                      type="button"
                      className="mcp-help-btn"
                      onClick={() => void handleOpenAppDir(app.id)}
                      aria-label={`Open ${app.name} config folder`}
                    >
                      <HelpCircle size={13} />
                    </button>
                  </Tooltip>
                  <button
                    type="button"
                    className={`btn mcp-connect-btn ${app.connected ? 'btn-secondary connected' : 'btn-primary'}`}
                    disabled={isBusy}
                    title={app.connected ? `Disconnect ${app.name}` : `Connect ${app.name}`}
                    onClick={() =>
                      app.connected
                        ? void uninstallHostApp(app.id)
                        : void installHostApp(app.id)
                    }
                  >
                    {isBusy ? (
                      <RefreshCw size={11} className="mcp-spin" />
                    ) : app.connected ? (
                      <Check size={11} />
                    ) : (
                      <Plug size={11} />
                    )}
                    <span>
                      {isBusy
                        ? t('settings.mcp.saving')
                        : app.connected
                          ? t('settings.mcp.connected')
                          : t('settings.mcp.connect')}
                    </span>
                  </button>
                </div>
              </div>
            )
          })}

          <h3 style={{ marginTop: '22px' }}>{t('settings.mcp.safety')}</h3>

          <div className="settings-row">
            <div className="row-info">
              <div className="row-label">
                {t('settings.mcp.allowWrite')}
                <span className="mcp-tag" style={{ marginLeft: 8 }}>
                  {config.localServer.readOnly ? t('settings.mcp.readOnly') : t('settings.mcp.readWrite')}
                </span>
              </div>
              <div className="row-hint">
                {config.localServer.readOnly
                  ? t('settings.mcp.readOnlyHint')
                  : t('settings.mcp.readWriteHint')}
              </div>
            </div>
            <Toggle
              checked={!config.localServer.readOnly}
              onChange={(e) => void setLocalServerReadOnly(!e.target.checked)}
            />
          </div>

          <div style={{ marginTop: '14px' }}>
            <button
              type="button"
              className="mcp-tools-toggle"
              onClick={() => setShowManualJson((v) => !v)}
            >
              {showManualJson ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              <span>{t('settings.mcp.manualSetup')}</span>
            </button>

            {showManualJson && (
              <div className="mcp-snippet-card">
                <div className="mcp-snippet-head">
                  <span>{t('settings.mcp.configJson')}</span>
                  <button
                    type="button"
                    className="btn btn-secondary mcp-connect-btn"
                    onClick={handleCopySnippet}
                    disabled={!snippet}
                  >
                    {copiedSnippet ? <Check size={11} /> : <Copy size={11} />}
                    <span>{copiedSnippet ? t('common.copied') : t('settings.mcp.copy')}</span>
                  </button>
                </div>
                <pre className="mcp-snippet-code">
                  {snippet?.configJson || t('settings.mcp.loadingConfig')}
                </pre>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}

export const McpSettingsPanel = React.memo(McpSettingsPanelInner)
