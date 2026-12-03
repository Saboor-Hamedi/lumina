import React, { useState, useEffect, useRef } from 'react'
import { Check, ChevronDown, ChevronRight, ExternalLink, RefreshCw, X } from 'lucide-react'
import SettingSelect from './SettingSelect'

interface OpenRouterSettingsSectionProps {
  apiKey: string | null
  selectedModel: string
  models: { id: string; name: string }[]
  loadingModels: boolean
  modelError: string | null
  onApiKeyChange: (next: string | null) => void
  onSelectModel: (modelId: string) => void
  onRefreshModels: (key: string) => void
}

/**
 * Dedicated OpenRouter configuration section for AI Assistant settings.
 * Supports one-click OAuth 2.0 PKCE sign-in (no manual key copy-paste)
 * with an optional collapsible manual API key input for advanced users.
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
  const [showManualKey, setShowManualKey] = useState(false)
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
        onRefreshModels(res.key)
        window.dispatchEvent(
          new CustomEvent('show-toast', {
            detail: {
              message: 'Connected to OpenRouter',
              type: 'success',
              duration: 2400
            }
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

  return (
    <section style={{ marginTop: '24px', animation: 'fadeIn 0.3s' }}>
      <h3>OpenRouter</h3>

      <div className="settings-row">
        <div className="row-info">
          <div className="row-label">OpenRouter Account</div>
          <div className="row-hint">
            Access free models, Claude, GPT, and Gemini with one sign-in.
          </div>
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
                <span>Waiting for browser…</span>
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
              <span>Sign in with OpenRouter</span>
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

      <div className="settings-row">
        <div className="row-info">
          <div className="row-label">Model</div>
        </div>
        <div className="settings-model-controls">
          <SettingSelect
            value={selectedModel}
            ariaLabel="OpenRouter Model"
            options={models.map((model) => ({ value: model.id, label: model.name }))}
            onChange={onSelectModel}
            disabled={!models.length}
          />
          <button
            type="button"
            onClick={() => onRefreshModels(apiKey || '')}
            disabled={loadingModels}
            className="settings-action-btn"
            title="Refresh models from OpenRouter"
          >
            <RefreshCw size={12} className={loadingModels ? 'spin' : ''} />
            <span>{loadingModels ? 'Loading…' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {modelError && (
        <div className="settings-row">
          <div className="row-hint" role="status">
            {modelError}. The saved catalog is still available.
          </div>
        </div>
      )}

      <div style={{ marginTop: '10px' }}>
        <button
          type="button"
          className="mcp-tools-toggle"
          onClick={() => setShowManualKey((v) => !v)}
        >
          {showManualKey ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          <span>Or enter API key manually</span>
        </button>

        {showManualKey && (
          <div className="settings-row" style={{ marginTop: '8px' }}>
            <div className="row-info">
              <div className="row-label">API Key</div>
              <div className="row-hint">
                Starts with sk-or-v1-... from{' '}
                <a
                  href="https://openrouter.ai/keys"
                  target="_blank"
                  rel="noreferrer"
                  style={{ color: 'var(--text-accent)' }}
                >
                  openrouter.ai/keys
                </a>
              </div>
            </div>
            <div className="settings-secret-field">
              <input
                type="password"
                className="settings-secret-input"
                value={apiKey || ''}
                onChange={(e) => onApiKeyChange(e.target.value.trim() || null)}
                placeholder="sk-or-v1-..."
                aria-label="OpenRouter API key"
                spellCheck={false}
                autoComplete="off"
              />
            </div>
          </div>
        )}
      </div>
    </section>
  )
}

export default OpenRouterSettingsSection
