import React, { useEffect, useState, useMemo } from 'react'
import {
  Plug,
  Plus,
  Trash2,
  Copy,
  Check,
  ChevronDown,
  ChevronRight,
  Power,
  Terminal,
  Globe,
  FolderOpen,
  RefreshCw,
  AlertCircle,
  Pencil,
  Layers,
  HelpCircle
} from 'lucide-react'
import Toggle from '../../components/toggle'
import { isReadOnlyMcpTool, useMcpStore } from './mcpStore'
import type { McpServerConfig, McpTransport } from './types'
import './css/mcp.css'

type McpSubTab = 'client' | 'server'

const GitHubIcon: React.FC<{ size?: number }> = ({ size = 13 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
    style={{ flexShrink: 0 }}
  >
    <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z" />
  </svg>
)

interface PresetTemplate {
  key: 'filesystem' | 'github' | 'fetch' | 'http'
  label: string
  name: string
  transport: McpTransport
  command?: string
  args: string[]
  env?: Record<string, string>
  url?: string
}

const PRESETS: PresetTemplate[] = [
  {
    key: 'filesystem',
    label: 'Filesystem',
    name: 'Filesystem',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-filesystem', '.']
  },
  {
    key: 'github',
    label: 'GitHub',
    name: 'GitHub',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-github'],
    env: { GITHUB_PERSONAL_ACCESS_TOKEN: '' }
  },
  {
    key: 'fetch',
    label: 'Fetch',
    name: 'Fetch',
    transport: 'stdio',
    command: 'uvx',
    args: ['mcp-server-fetch']
  },
  {
    key: 'http',
    label: 'HTTP Server',
    name: 'Remote MCP',
    transport: 'http',
    args: [],
    url: 'https://example.com/mcp'
  }
]

const AntigravityIcon: React.FC<{ size?: number }> = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M12 3L4.5 19.5C4.1 20.4 5 21.3 5.9 20.8L12 17.4L18.1 20.8C19 21.3 19.9 20.4 19.5 19.5L12 3Z"
      fill="currentColor"
    />
  </svg>
)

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

const CursorIcon: React.FC<{ size?: number }> = ({ size = 15 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M12 2.5L20.5 7.25V16.75L12 21.5L3.5 16.75V7.25L12 2.5Z"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
    <path d="M12 2.5V12M12 12L20.5 7.25M12 12L3.5 7.25M12 12V21.5" stroke="currentColor" strokeWidth="1.5" opacity="0.7" />
  </svg>
)

const WindsurfIcon: React.FC<{ size?: number }> = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M4 16.5C6.5 12 9 10 12 10C15 10 16.5 7.5 19 4.5C19.5 9.5 17 14 13.5 15.5C10.5 16.8 8 17.2 4 16.5Z"
      fill="currentColor"
    />
    <path
      d="M5 19.5C8.5 18 12 18 15.5 19.5C17.2 20.2 18.8 20.2 20 19.5"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
  </svg>
)

function renderHostAppIcon(appId: string) {
  switch (appId) {
    case 'antigravity':
      return <AntigravityIcon size={15} />
    case 'claude':
      return <ClaudeIcon size={15} />
    case 'cursor':
      return <CursorIcon size={15} />
    case 'windsurf':
      return <WindsurfIcon size={15} />
    default:
      return <Plug size={15} />
  }
}

function renderServerIcon(name: string, transport: McpTransport, size = 14) {
  const lower = name.toLowerCase()
  if (lower.includes('github')) return <GitHubIcon size={size} />
  if (lower.includes('file') || lower.includes('fs')) return <FolderOpen size={size} />
  if (lower.includes('fetch') || transport === 'http') return <Globe size={size} />
  return <Terminal size={size} />
}

function parseKeyValueLines(raw: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of raw.split('\n')) {
    const idx = line.indexOf('=')
    if (idx <= 0) continue
    const k = line.slice(0, idx).trim()
    const v = line.slice(idx + 1).trim()
    if (k) out[k] = v
  }
  return out
}

function formatKeyValueLines(map: Record<string, string>): string {
  return Object.entries(map || {})
    .map(([k, v]) => `${k}=${v}`)
    .join('\n')
}

function parseArgsString(raw: string): string[] {
  const args: string[] = []
  let current = ''
  let quote: '"' | "'" | null = null

  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]
    if (quote) {
      if (ch === '\\' && quote === '"' && i + 1 < raw.length && (raw[i + 1] === '"' || raw[i + 1] === '\\')) {
        current += raw[i + 1]
        i += 1
      } else if (ch === quote) {
        quote = null
      } else {
        current += ch
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch
    } else if (/\s/.test(ch)) {
      if (current.length > 0) {
        args.push(current)
        current = ''
      }
    } else {
      current += ch
    }
  }
  if (current.length > 0) {
    args.push(current)
  }
  return args
}

function formatArgsString(args: string[]): string {
  return (args || [])
    .map((a) => (/\s/.test(a) ? `"${a.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"` : a))
    .join(' ')
}

function slugifyId(name: string, existingIds: Set<string>): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 24) || `mcp-${Date.now().toString(36)}`
  if (!existingIds.has(base)) return base
  let suffix = 2
  while (existingIds.has(`${base}-${suffix}`)) {
    suffix += 1
  }
  return `${base}-${suffix}`
}

const McpSettingsPanelInner: React.FC = () => {
  const {
    config,
    statuses,
    connectingIds,
    hostApps,
    busyHostAppId,
    snippet,
    hydrated,
    hydrate,
    upsertServer,
    removeServer,
    connectServer,
    disconnectServer,
    setLocalServerReadOnly,
    refreshSnippet,
    refreshHostApps,
    installHostApp,
    uninstallHostApp
  } = useMcpStore()

  const [activeSubTab, setActiveSubTab] = useState<McpSubTab>('server')
  const [showAddForm, setShowAddForm] = useState(false)
  const [showManualJson, setShowManualJson] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [transport, setTransport] = useState<McpTransport>('stdio')
  const [command, setCommand] = useState('npx')
  const [argsText, setArgsText] = useState('')
  const [cwd, setCwd] = useState('')
  const [envText, setEnvText] = useState('')
  const [url, setUrl] = useState('')
  const [headersText, setHeadersText] = useState('')
  const [autoConnect, setAutoConnect] = useState(true)
  const [expandedTools, setExpandedTools] = useState<Record<string, boolean>>({})
  const [copiedSnippet, setCopiedSnippet] = useState(false)

  useEffect(() => {
    if (!hydrated) {
      void hydrate()
    } else {
      if (!snippet) void refreshSnippet()
      if (hostApps.length === 0) void refreshHostApps()
    }
  }, [hydrated, hydrate, snippet, refreshSnippet, hostApps.length, refreshHostApps])

  const connectedCount = useMemo(
    () => Object.values(statuses).filter((s) => s.connected).length,
    [statuses]
  )
  const totalToolsCount = useMemo(
    () =>
      Object.values(statuses).reduce(
        (acc, s) => acc + (s.connected ? s.tools?.length || 0 : 0),
        0
      ),
    [statuses]
  )

  const resetForm = () => {
    setEditingId(null)
    setName('')
    setTransport('stdio')
    setCommand('npx')
    setArgsText('')
    setCwd('')
    setEnvText('')
    setUrl('')
    setHeadersText('')
    setAutoConnect(true)
  }

  const applyPreset = (preset: PresetTemplate) => {
    setShowAddForm(true)
    setEditingId(null)
    setName(preset.name)
    setTransport(preset.transport)
    setCommand(preset.command || 'npx')
    setArgsText(formatArgsString(preset.args))
    setCwd('')
    setEnvText(formatKeyValueLines(preset.env || {}))
    setUrl(preset.url || '')
    setHeadersText('')
    setAutoConnect(true)
  }

  const startEdit = (srv: McpServerConfig) => {
    setShowAddForm(true)
    setEditingId(srv.id)
    setName(srv.name)
    setTransport(srv.transport)
    setCommand(srv.command || '')
    setArgsText(formatArgsString(srv.args || []))
    setCwd(srv.cwd || '')
    setEnvText(formatKeyValueLines(srv.env || {}))
    setUrl(srv.url || '')
    setHeadersText(formatKeyValueLines(srv.headers || {}))
    setAutoConnect(srv.autoConnect)
  }

  const handleSaveServer = async (e: React.FormEvent) => {
    e.preventDefault()
    const cleanName = name.trim()
    if (!cleanName) return

    const existingServer = editingId ? config.servers.find((s) => s.id === editingId) : undefined
    const existingIds = new Set(config.servers.map((s) => s.id))
    const id = editingId || slugifyId(cleanName, existingIds)
    const parsedArgs = parseArgsString(argsText.trim())
    const trimmedCwd = cwd.trim()

    const server: McpServerConfig = {
      id,
      name: cleanName,
      transport,
      enabled: existingServer ? existingServer.enabled : true,
      autoConnect,
      command: transport === 'stdio' ? command.trim() : undefined,
      args: transport === 'stdio' ? parsedArgs : [],
      cwd: transport === 'stdio' && trimmedCwd ? trimmedCwd : undefined,
      env: transport === 'stdio' ? parseKeyValueLines(envText) : {},
      url: transport === 'http' ? url.trim() : undefined,
      headers: transport === 'http' ? parseKeyValueLines(headersText) : {}
    }

    await upsertServer(server)
    resetForm()
    setShowAddForm(false)
  }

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
      {/* Standard Lumina Pane Header */}
      <div className="settings-pane-header">
        <div className="settings-pane-header-info">
          <h2 className="settings-pane-title">Apps</h2>
          <p className="settings-pane-subtitle">
            Connect AI apps to your Lumina workspace, or add extra tools for Lumina AI.
          </p>
        </div>
        {connectedCount > 0 && (
          <div className="settings-pane-actions">
            <span className="mcp-status-pill">
              <span className="mcp-dot online" />
              <span>
                {connectedCount} active · {totalToolsCount} tools
              </span>
            </span>
          </div>
        )}
      </div>

      {/* Standard Lumina Segmented Sub-tabs */}
      <div className="settings-subtabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'server'}
          className={`settings-subtab ${activeSubTab === 'server' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('server')}
        >
          <Layers size={13} />
          <span>Service</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === 'client'}
          className={`settings-subtab ${activeSubTab === 'client' ? 'active' : ''}`}
          onClick={() => setActiveSubTab('client')}
        >
          <Plug size={13} />
          <span>External Tools</span>
        </button>
      </div>

      <div className="settings-pane-content-grow">
        {/* TAB 1: MCP CLIENT */}
        {activeSubTab === 'client' && (
          <section>
            <div className="mcp-section-bar">
              <h3>Connected Servers</h3>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  if (showAddForm) {
                    resetForm()
                    setShowAddForm(false)
                  } else {
                    resetForm()
                    setShowAddForm(true)
                  }
                }}
              >
                <Plus size={12} />
                <span>{showAddForm ? 'Close' : 'Add Server'}</span>
              </button>
            </div>

            {/* Quick Presets with Proper Icons */}
            <div className="mcp-presets-row">
              <span className="mcp-presets-label">Templates</span>
              {PRESETS.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  className="mcp-preset-chip"
                  onClick={() => applyPreset(p)}
                >
                  {renderServerIcon(p.name, p.transport, 12)}
                  <span>{p.label}</span>
                </button>
              ))}
            </div>

            {/* Add / Edit Form */}
            {showAddForm && (
              <form className="mcp-form" onSubmit={handleSaveServer}>
                <div className="mcp-form-grid">
                  <div className="mcp-field">
                    <label className="mcp-field-label">Server Name</label>
                    <input
                      type="text"
                      className="settings-secret-input mcp-input"
                      placeholder="e.g. GitHub, Filesystem"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      required
                    />
                  </div>

                  <div className="mcp-field">
                    <label className="mcp-field-label">Transport</label>
                    <div className="mcp-transport-group">
                      <button
                        type="button"
                        className={`mcp-transport-btn ${transport === 'stdio' ? 'active' : ''}`}
                        onClick={() => setTransport('stdio')}
                      >
                        <Terminal size={12} />
                        <span>Stdio</span>
                      </button>
                      <button
                        type="button"
                        className={`mcp-transport-btn ${transport === 'http' ? 'active' : ''}`}
                        onClick={() => setTransport('http')}
                      >
                        <Globe size={12} />
                        <span>HTTP</span>
                      </button>
                    </div>
                  </div>
                </div>

                {transport === 'stdio' ? (
                  <>
                    <div className="mcp-form-grid">
                      <div className="mcp-field">
                        <label className="mcp-field-label">Command</label>
                        <input
                          type="text"
                          className="settings-secret-input mcp-input"
                          placeholder="npx, uvx, node, python"
                          value={command}
                          onChange={(e) => setCommand(e.target.value)}
                          required
                        />
                      </div>
                      <div className="mcp-field">
                        <label className="mcp-field-label">Arguments</label>
                        <input
                          type="text"
                          className="settings-secret-input mcp-input"
                          placeholder="-y @modelcontextprotocol/server-github"
                          value={argsText}
                          onChange={(e) => setArgsText(e.target.value)}
                        />
                      </div>
                    </div>
                    <div className="mcp-field">
                      <label className="mcp-field-label">
                        Working Directory <span className="mcp-muted-note">(optional)</span>
                      </label>
                      <input
                        type="text"
                        className="settings-secret-input mcp-input"
                        placeholder="Defaults to system directory"
                        value={cwd}
                        onChange={(e) => setCwd(e.target.value)}
                      />
                    </div>
                    <div className="mcp-field">
                      <label className="mcp-field-label">
                        Environment Variables <span className="mcp-muted-note">(optional, KEY=VALUE per line)</span>
                      </label>
                      <textarea
                        className="mcp-textarea"
                        rows={2}
                        placeholder="GITHUB_PERSONAL_ACCESS_TOKEN=ghp_..."
                        value={envText}
                        onChange={(e) => setEnvText(e.target.value)}
                        spellCheck={false}
                      />
                    </div>
                  </>
                ) : (
                  <>
                    <div className="mcp-field">
                      <label className="mcp-field-label">Endpoint URL</label>
                      <input
                        type="url"
                        className="settings-secret-input mcp-input"
                        placeholder="https://your-mcp-server.example/mcp"
                        value={url}
                        onChange={(e) => setUrl(e.target.value)}
                        required
                      />
                    </div>
                    <div className="mcp-field">
                      <label className="mcp-field-label">
                        Headers <span className="mcp-muted-note">(optional, Header=Value per line)</span>
                      </label>
                      <textarea
                        className="mcp-textarea"
                        rows={2}
                        placeholder="Authorization=Bearer ..."
                        value={headersText}
                        onChange={(e) => setHeadersText(e.target.value)}
                        spellCheck={false}
                      />
                    </div>
                  </>
                )}

                <div className="mcp-form-footer">
                  <div className="mcp-toggle-inline">
                    <Toggle
                      checked={autoConnect}
                      onChange={(e) => setAutoConnect(e.target.checked)}
                    />
                    <span className="mcp-toggle-label">Auto-connect on startup</span>
                  </div>
                  <div className="mcp-form-actions">
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => {
                        resetForm()
                        setShowAddForm(false)
                      }}
                    >
                      Cancel
                    </button>
                    <button type="submit" className="btn btn-primary">
                      {editingId ? 'Save Changes' : 'Save Server'}
                    </button>
                  </div>
                </div>
              </form>
            )}

            {/* Server List — Lumina standard grouped rows */}
            {config.servers.length === 0 ? (
              <div className="settings-row mcp-empty-row">
                <div className="row-info">
                  <div className="row-label">No MCP servers configured</div>
                  <div className="row-hint">
                    Pick a template above or click Add Server. Read-only tools run automatically; write tools ask for approval in chat.
                  </div>
                </div>
              </div>
            ) : (
              <div className="mcp-server-list">
                {config.servers.map((srv) => {
                  const st = statuses[srv.id]
                  const isConnecting = !!connectingIds[srv.id]
                  const isConnected = !!st?.connected
                  const tools = st?.tools || []
                  const isExpanded = !!expandedTools[srv.id]

                  return (
                    <div key={srv.id} className="mcp-server-card">
                      <div className="mcp-server-row">
                        <div className="mcp-server-left">
                          <div className={`mcp-server-icon ${isConnected ? 'connected' : ''}`}>
                            {renderServerIcon(srv.name, srv.transport, 14)}
                          </div>
                          <div className="row-info">
                            <div className="mcp-server-title-line">
                              <span className="row-label">{srv.name}</span>
                              <span className="mcp-tag">{srv.transport.toUpperCase()}</span>
                              {isConnected && (
                                <span className="mcp-tag ok">{tools.length} tools</span>
                              )}
                            </div>
                            <div className="row-hint mcp-endpoint-text">
                              {srv.transport === 'stdio'
                                ? `${srv.command || ''} ${(srv.args || []).join(' ')}`.trim()
                                : srv.url || ''}
                            </div>
                          </div>
                        </div>

                        <div className="mcp-server-controls">
                          <button
                            type="button"
                            className={`btn mcp-connect-btn ${isConnected ? 'btn-secondary connected' : 'btn-primary'}`}
                            disabled={isConnecting}
                            onClick={() =>
                              isConnected
                                ? void disconnectServer(srv.id)
                                : void connectServer(srv.id)
                            }
                            title={isConnected ? `Disconnect ${srv.name}` : `Connect ${srv.name}`}
                          >
                            {isConnecting ? (
                              <RefreshCw size={11} className="mcp-spin" />
                            ) : isConnected ? (
                              <Check size={11} />
                            ) : (
                              <Power size={11} />
                            )}
                            <span>
                              {isConnecting ? 'Connecting...' : isConnected ? 'Connected' : 'Connect'}
                            </span>
                          </button>
                          <button
                            type="button"
                            className="mcp-icon-btn"
                            onClick={() => startEdit(srv)}
                            title="Edit server"
                            aria-label={`Edit ${srv.name}`}
                          >
                            <Pencil size={12} />
                          </button>
                          <button
                            type="button"
                            className="mcp-icon-btn danger"
                            onClick={() => void removeServer(srv.id)}
                            title="Remove server"
                            aria-label={`Remove ${srv.name}`}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>

                      {st?.error && (
                        <div className="mcp-server-error">
                          <AlertCircle size={12} />
                          <span>{st.error}</span>
                        </div>
                      )}

                      {isConnected && tools.length > 0 && (
                        <div className="mcp-tools-section">
                          <button
                            type="button"
                            className="mcp-tools-toggle"
                            onClick={() =>
                              setExpandedTools((prev) => ({ ...prev, [srv.id]: !prev[srv.id] }))
                            }
                          >
                            {isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                            <span>
                              {isExpanded ? 'Hide' : 'View'} {tools.length} discovered tool
                              {tools.length === 1 ? '' : 's'}
                            </span>
                          </button>
                          {isExpanded && (
                            <div className="mcp-tools-grid">
                              {tools.map((t) => {
                                const ro = isReadOnlyMcpTool(t)
                                return (
                                  <div key={t.name} className="mcp-tool-item">
                                    <div className="mcp-tool-item-head">
                                      <code>{t.name}</code>
                                      <span className={`mcp-access-tag ${ro ? 'read' : 'write'}`}>
                                        {ro ? 'Read' : 'Approval'}
                                      </span>
                                    </div>
                                    {t.description && (
                                      <div className="mcp-tool-item-desc">{t.description}</div>
                                    )}
                                  </div>
                                )
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        )}

        {/* TAB 2: SERVICE (ONE-CLICK AI APPS) */}
        {activeSubTab === 'server' && (
          <section>
            <h3>AI Apps</h3>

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
                        {!app.connected && app.detected && <span className="mcp-tag">Detected</span>}
                      </div>
                    </div>
                  </div>
                  <div className="mcp-host-actions">
                    <button
                      type="button"
                      className="mcp-help-btn"
                      onClick={() => void handleOpenAppDir(app.id)}
                      title={`Open config folder (${app.configPath})`}
                      aria-label={`Open ${app.name} config folder`}
                    >
                      <HelpCircle size={13} />
                    </button>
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
                        {isBusy ? 'Saving...' : app.connected ? 'Connected' : 'Connect'}
                      </span>
                    </button>
                  </div>
                </div>
              )
            })}

            <h3 style={{ marginTop: '22px' }}>Safety</h3>

            <div className="settings-row">
              <div className="row-info">
                <div className="row-label">Read-Only Mode</div>
                <div className="row-hint">
                  Connected apps can read and search your notes, but cannot edit or create files.
                </div>
              </div>
              <Toggle
                checked={config.localServer.readOnly}
                onChange={(e) => void setLocalServerReadOnly(e.target.checked)}
              />
            </div>

            <div style={{ marginTop: '14px' }}>
              <button
                type="button"
                className="mcp-tools-toggle"
                onClick={() => setShowManualJson((v) => !v)}
              >
                {showManualJson ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                <span>Manual setup (JSON)</span>
              </button>

              {showManualJson && (
                <div className="mcp-snippet-card">
                  <div className="mcp-snippet-head">
                    <span>Config JSON</span>
                    <button
                      type="button"
                      className="btn btn-secondary mcp-connect-btn"
                      onClick={handleCopySnippet}
                      disabled={!snippet}
                    >
                      {copiedSnippet ? <Check size={11} /> : <Copy size={11} />}
                      <span>{copiedSnippet ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <pre className="mcp-snippet-code">
                    {snippet?.configJson || 'Loading configuration...'}
                  </pre>
                </div>
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  )
}

export const McpSettingsPanel = React.memo(McpSettingsPanelInner)
