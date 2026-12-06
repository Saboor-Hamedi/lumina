import React, { useState, useEffect, useMemo, useRef } from 'react'
import { Check, ExternalLink, RefreshCw, Search, Sparkles, X } from 'lucide-react'
import ApiKeyInput from './ApiKeyInput'

interface OpenRouterModelOption {
  id: string
  name: string
  isFree?: boolean
  contextLength?: number
}

interface OpenRouterSettingsSectionProps {
  apiKey: string | null
  selectedModel: string
  models: OpenRouterModelOption[]
  loadingModels: boolean
  modelError: string | null
  onApiKeyChange: (next: string | null) => void
  onSelectModel: (modelId: string) => void
  onRefreshModels: (key: string, forceRefresh?: boolean) => void
}

function formatContextLength(ctx?: number): string {
  if (!ctx || ctx <= 0) return ''
  if (ctx >= 1_000_000) return `${(ctx / 1_000_000).toFixed(ctx % 1_000_000 === 0 ? 0 : 1)}M`
  if (ctx >= 1_000) return `${Math.round(ctx / 1_000)}K`
  return String(ctx)
}

function isFreeModelOption(m: OpenRouterModelOption): boolean {
  return Boolean(
    m.isFree ||
      m.id.endsWith(':free') ||
      m.id === 'openrouter/free' ||
      m.id.startsWith('stealth/') ||
      /\bfree\b/i.test(m.name)
  )
}

/**
 * Clean, minimal OpenRouter settings section:
 * - OAuth sign-in or direct Bring-Your-Own-Key (`sk-or-v1-...`).
 * - Single-layer, fixed-height, multi-token model search (zero layout shift/shrinking).
 * - Instant custom model ID selection (e.g. `stealth/tinsel-alpha`).
 */
export const OpenRouterSettingsSection: React.FC<OpenRouterSettingsSectionProps> = ({
  apiKey,
  selectedModel,
  models,
  loadingModels,
  modelError,
  onApiKeyChange,
  onSelectModel,
  onRefreshModels
}) => {
  const [signingIn, setSigningIn] = useState(false)
  const [authError, setAuthError] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [freeOnly, setFreeOnly] = useState(false)
  const mountedRef = useRef(true)
  const signingInRef = useRef(false)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (signingInRef.current) {
        const api = (window as any)?.api
        if (api?.openRouterOAuthCancel) {
          void api.openRouterOAuthCancel()
        }
      }
    }
  }, [])

  const handleOAuthSignIn = async () => {
    const api = (window as any)?.api
    if (!api?.openRouterOAuthLogin) {
      setAuthError('Browser sign-in is only available in the desktop app.')
      return
    }
    setAuthError(null)
    setSigningIn(true)
    signingInRef.current = true
    try {
      const res = await api.openRouterOAuthLogin()
      if (!mountedRef.current) return
      if (res?.ok && res?.key) {
        onApiKeyChange(res.key)
        onRefreshModels(res.key, true)
        window.dispatchEvent(
          new CustomEvent('show-toast', {
            detail: { message: 'Connected to OpenRouter', type: 'success', duration: 2400 }
          })
        )
      } else if (!res?.cancelled) {
        setAuthError(res?.error || 'Could not complete OpenRouter sign-in.')
      }
    } catch (err: any) {
      if (!mountedRef.current) return
      setAuthError(typeof err === 'string' ? err : err?.message || 'Sign-in failed.')
    } finally {
      signingInRef.current = false
      if (mountedRef.current) setSigningIn(false)
    }
  }

  const handleCancelSignIn = async () => {
    const api = (window as any)?.api
    if (api?.openRouterOAuthCancel) {
      try {
        await api.openRouterOAuthCancel()
      } catch {
        // ignore
      }
    }
    signingInRef.current = false
    setSigningIn(false)
  }

  const handleDisconnect = () => {
    setAuthError(null)
    onApiKeyChange(null)
  }

  const isConnected = Boolean(apiKey?.trim())
  const trimmedSearch = searchQuery.trim()

  // Robust multi-token ranked search across model ID & name
  const filteredModels = useMemo(() => {
    const tokens = trimmedSearch
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean)

    const scored: Array<{ model: OpenRouterModelOption; score: number }> = []
    for (const m of models) {
      if (freeOnly && !isFreeModelOption(m)) continue
      if (tokens.length === 0) {
        scored.push({ model: m, score: m.id === selectedModel ? 1000 : 0 })
        continue
      }
      const idLower = m.id.toLowerCase()
      const nameLower = m.name.toLowerCase()
      const haystack = `${idLower} ${nameLower}`
      if (!tokens.every((t) => haystack.includes(t))) continue

      let score = 0
      const fullQuery = tokens.join(' ')
      if (idLower === fullQuery) score += 500
      else if (idLower.startsWith(fullQuery)) score += 300
      else if (nameLower.startsWith(fullQuery)) score += 200
      if (m.id === selectedModel) score += 100
      if (isFreeModelOption(m)) score += 20
      scored.push({ model: m, score })
    }

    scored.sort((a, b) => b.score - a.score)
    return scored.slice(0, 60).map((s) => s.model)
  }, [models, trimmedSearch, freeOnly, selectedModel])

  const exactMatchExists = useMemo(() => {
    if (!trimmedSearch) return true
    const lower = trimmedSearch.toLowerCase()
    return models.some((m) => m.id.toLowerCase() === lower)
  }, [models, trimmedSearch])

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && trimmedSearch) {
      e.preventDefault()
      if (filteredModels.length > 0) {
        onSelectModel(filteredModels[0].id)
      } else {
        onSelectModel(trimmedSearch)
      }
    }
  }

  return (
    <section style={{ marginTop: '24px', animation: 'fadeIn 0.3s' }}>
      <h3>OpenRouter Configuration</h3>

      {/* Identical API Key row & placement as DeepSeek / OpenAI / Claude / Gemini */}
      <div className="settings-row">
        <div className="row-info">
          <div className="row-label">Connect an AI (optional)</div>
          <div className="row-hint">
            Paste your key here (starts with sk-or-v1-...){' '}
            <a
              href="https://openrouter.ai/keys"
              target="_blank"
              rel="noreferrer"
              style={{ color: 'var(--text-accent)' }}
            >
              Where do I find this?
            </a>
          </div>
        </div>
        <ApiKeyInput
          value={apiKey || ''}
          onChange={onApiKeyChange}
          placeholder="sk-or-v1-..."
          ariaLabel="OpenRouter API key"
        />
      </div>

      {/* OAuth quick connect */}
      <div className="settings-row">
        <div className="row-info">
          <div className="row-label">OpenRouter Sign-In</div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
          {isConnected ? (
            <button
              type="button"
              className="btn btn-secondary mcp-connect-btn connected"
              onClick={handleDisconnect}
              title="Disconnect OpenRouter"
            >
              <Check size={11} />
              <span>Connected</span>
            </button>
          ) : signingIn ? (
            <>
              <button type="button" className="btn btn-secondary mcp-connect-btn" disabled>
                <RefreshCw size={11} className="mcp-spin" />
                <span>Waiting…</span>
              </button>
              <button
                type="button"
                className="mcp-icon-btn"
                onClick={() => void handleCancelSignIn()}
                title="Cancel sign-in"
                aria-label="Cancel OpenRouter sign-in"
              >
                <X size={12} />
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn btn-primary mcp-connect-btn"
              onClick={() => void handleOAuthSignIn()}
            >
              <ExternalLink size={11} />
              <span>Sign in</span>
            </button>
          )}
        </div>
      </div>

      {authError && (
        <div className="settings-row">
          <div className="row-hint" role="alert" style={{ color: '#ef4444' }}>
            {authError}
          </div>
        </div>
      )}

      {/* Model Search & Fixed-Height Picker */}
      <div
        className="settings-row"
        style={{ alignItems: 'stretch', flexDirection: 'column', gap: '8px' }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px'
          }}
        >
          <div className="row-label">Model</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <button
              type="button"
              className="settings-action-btn"
              onClick={() => setFreeOnly((v) => !v)}
              style={
                freeOnly
                  ? {
                      borderColor: 'var(--text-accent)',
                      color: 'var(--text-accent)',
                      background: 'color-mix(in srgb, var(--text-accent) 12%, transparent)'
                    }
                  : undefined
              }
            >
              <Sparkles size={11} />
              <span>Free</span>
            </button>
            <button
              type="button"
              onClick={() => onRefreshModels(apiKey || '', true)}
              disabled={loadingModels}
              className="settings-action-btn"
              title="Refresh models"
            >
              <RefreshCw size={11} className={loadingModels ? 'spin' : ''} />
              <span>{loadingModels ? 'Loading…' : 'Refresh'}</span>
            </button>
          </div>
        </div>

        {/* Single-layer search input matching settings-secret-input-wrap */}
        <div className="settings-secret-input-wrap" style={{ width: '100%' }}>
          <Search
            size={13}
            style={{
              marginLeft: '10px',
              opacity: 0.55,
              flexShrink: 0,
              pointerEvents: 'none'
            }}
          />
          <input
            type="text"
            className="settings-secret-input"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder="Search models or paste ID (e.g. stealth/tinsel-alpha)"
            aria-label="Search OpenRouter models"
            spellCheck={false}
          />
          {searchQuery && (
            <div className="settings-secret-actions">
              <button
                type="button"
                className="settings-secret-icon-btn"
                onClick={() => setSearchQuery('')}
                aria-label="Clear model search"
              >
                <X size={12} />
              </button>
            </div>
          )}
        </div>

        {/* Fixed-height list — never shrinks or shifts layout while typing */}
        <div
          role="listbox"
          aria-label="OpenRouter Model List"
          style={{
            width: '100%',
            height: '220px',
            flexShrink: 0,
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: '2px',
            padding: '4px',
            borderRadius: '8px',
            border: '1px solid var(--border-dim)',
            background: 'color-mix(in srgb, var(--text-main) 2%, var(--bg-app))'
          }}
        >
          {trimmedSearch && !exactMatchExists && (
            <button
              type="button"
              onClick={() => onSelectModel(trimmedSearch)}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                width: '100%',
                padding: '7px 9px',
                borderRadius: '6px',
                border: '1px dashed color-mix(in srgb, var(--text-accent) 60%, transparent)',
                background: 'color-mix(in srgb, var(--text-accent) 8%, transparent)',
                color: 'var(--text-main)',
                fontSize: '12px',
                cursor: 'pointer',
                textAlign: 'left',
                flexShrink: 0
              }}
            >
              <span>
                Use <strong>{trimmedSearch}</strong>
              </span>
              <span style={{ color: 'var(--text-accent)', fontWeight: 600, fontSize: '11px' }}>
                Select
              </span>
            </button>
          )}

          {filteredModels.length === 0 && !trimmedSearch ? (
            <div style={{ padding: '18px', textAlign: 'center', fontSize: '12px', opacity: 0.6 }}>
              No models loaded. Click Refresh.
            </div>
          ) : (
            filteredModels.map((model) => {
              const isSelected = model.id === selectedModel
              const free = isFreeModelOption(model)
              const ctx = formatContextLength(model.contextLength)
              return (
                <button
                  key={model.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => onSelectModel(model.id)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px',
                    padding: '6px 9px',
                    borderRadius: '6px',
                    border: 'none',
                    background: isSelected
                      ? 'color-mix(in srgb, var(--text-accent) 14%, transparent)'
                      : 'transparent',
                    color: 'var(--text-main)',
                    fontSize: '12px',
                    cursor: 'pointer',
                    textAlign: 'left',
                    flexShrink: 0
                  }}
                >
                  <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: '1px' }}>
                    <span
                      style={{
                        fontWeight: isSelected ? 600 : 500,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis'
                      }}
                    >
                      {model.name}
                    </span>
                    <span
                      style={{
                        fontSize: '10.5px',
                        opacity: 0.58,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis'
                      }}
                    >
                      {model.id}
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0 }}>
                    {ctx && (
                      <span
                        style={{
                          fontSize: '10px',
                          padding: '1px 5px',
                          borderRadius: '4px',
                          background: 'color-mix(in srgb, var(--text-main) 8%, transparent)',
                          opacity: 0.72
                        }}
                      >
                        {ctx}
                      </span>
                    )}
                    {free && (
                      <span
                        style={{
                          fontSize: '10px',
                          padding: '1px 5px',
                          borderRadius: '4px',
                          background: 'rgba(34, 197, 94, 0.14)',
                          color: '#22c55e',
                          fontWeight: 600
                        }}
                      >
                        Free
                      </span>
                    )}
                    {isSelected && <Check size={13} style={{ color: 'var(--text-accent)' }} />}
                  </div>
                </button>
              )
            })
          )}
        </div>
      </div>

      {modelError && (
        <div className="settings-row">
          <div className="row-hint" role="status">
            {modelError}
          </div>
        </div>
      )}
    </section>
  )
}

export default OpenRouterSettingsSection
