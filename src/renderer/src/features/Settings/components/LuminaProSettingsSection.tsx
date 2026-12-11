import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Check, ExternalLink, QrCode, RefreshCw, Sparkles, X } from 'lucide-react'
import SettingSelect from './SettingSelect'
import {
  createLuminaProCheckout,
  fetchLuminaProStatus,
  toUserFriendlyProError,
  type LuminaProStatus
} from '../../../core/luminaProClient'

interface LuminaProSettingsSectionProps {
  selectedModel: string
  onSelectModel: (modelId: string) => void
}

const LUMINA_MANAGED_MODELS = [
  { id: 'deepseek-chat', label: 'Lumina Fast (Default)' },
  { id: 'deepseek-reasoner', label: 'Lumina Reasoning' }
]

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M tokens`
  if (n >= 1_000) return `${Math.round(n / 1_000).toLocaleString()}K tokens`
  return `${n.toLocaleString()} tokens`
}

function tierBadgeInfo(status: LuminaProStatus | null): {
  label: string
  bg: string
  color: string
} {
  if (status?.isUnlimited || status?.isAdmin) {
    return {
      label: 'Admin · Unlimited',
      bg: 'rgba(139, 92, 246, 0.16)',
      color: '#a78bfa'
    }
  }
  if (status?.tier === 'pro' || status?.tier === 'enterprise') {
    return {
      label: 'Lumina Pro',
      bg: 'rgba(34, 197, 94, 0.16)',
      color: '#22c55e'
    }
  }
  if (status?.tier === 'free') {
    return {
      label: 'Free Account',
      bg: 'rgba(56, 189, 248, 0.14)',
      color: '#38bdf8'
    }
  }
  return {
    label: 'Guest Trial',
    bg: 'color-mix(in srgb, var(--text-main) 10%, transparent)',
    color: 'var(--text-muted)'
  }
}

/**
 * Managed Lumina AI Settings Section.
 *
 * Replaces the legacy DeepSeek BYOK input with Lumina's built-in managed AI:
 * - No API key required (Guest trial 20K, Signed-in 250K, Pro 5M/mo, Admin Unlimited)
 * - 1-click Polar.sh browser checkout + scannable phone QR code with automatic activation
 */
export const LuminaProSettingsSection: React.FC<LuminaProSettingsSectionProps> = ({
  selectedModel,
  onSelectModel
}) => {
  const [status, setStatus] = useState<LuminaProStatus | null>(null)
  const [loadingStatus, setLoadingStatus] = useState(false)
  const [startingCheckout, setStartingCheckout] = useState(false)
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const mountedRef = useRef(true)
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const refreshStatus = useCallback(async (silent = false) => {
    if (!silent) setLoadingStatus(true)
    try {
      const next = await fetchLuminaProStatus()
      if (!mountedRef.current) return
      setStatus(next)
      setErrorMsg(null)

      if (next.tier === 'pro' || next.tier === 'enterprise' || next.isUnlimited) {
        setCheckoutUrl((prev) => {
          if (prev) {
            window.dispatchEvent(
              new CustomEvent('show-toast', {
                detail: { message: 'Lumina Pro activated!', type: 'success', duration: 3000 }
              })
            )
          }
          return null
        })
      }
    } catch (err: any) {
      if (!mountedRef.current) return
      if (!silent) {
        setErrorMsg(
          toUserFriendlyProError(
            err,
            'Lumina AI is temporarily unavailable. Please try again in a moment.'
          )
        )
      }
    } finally {
      if (mountedRef.current && !silent) setLoadingStatus(false)
    }
  }, [])

  useEffect(() => {
    mountedRef.current = true
    void refreshStatus(false)
    return () => {
      mountedRef.current = false
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current)
        pollTimerRef.current = null
      }
    }
  }, [refreshStatus])

  // Poll every 2.5s + on window focus while a Polar checkout / QR code is open so
  // Lumina Pro activates automatically the instant payment completes.
  useEffect(() => {
    if (!checkoutUrl) {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current)
        pollTimerRef.current = null
      }
      return
    }
    const onFocus = () => void refreshStatus(true)
    window.addEventListener('focus', onFocus)
    pollTimerRef.current = setInterval(() => {
      void refreshStatus(true)
    }, 2500)
    return () => {
      window.removeEventListener('focus', onFocus)
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current)
        pollTimerRef.current = null
      }
    }
  }, [checkoutUrl, refreshStatus])

  const openCheckoutUrl = (url: string) => {
    const api = (window as any)?.api
    if (typeof api?.openExternal === 'function') {
      void Promise.resolve(api.openExternal(url)).catch(() => {
        window.open(url, '_blank', 'noopener,noreferrer')
      })
    } else {
      window.open(url, '_blank', 'noopener,noreferrer')
    }
  }

  const handleStartUpgrade = async (openBrowserImmediately: boolean) => {
    setErrorMsg(null)
    setStartingCheckout(true)
    try {
      const { checkoutUrl: url } = await createLuminaProCheckout(status?.email || undefined)
      if (!mountedRef.current) return
      setCheckoutUrl(url)
      if (openBrowserImmediately) {
        openCheckoutUrl(url)
      }
    } catch (err: any) {
      if (!mountedRef.current) return
      setErrorMsg(
        toUserFriendlyProError(
          err,
          'Checkout is temporarily unavailable. Please try again in a moment.'
        )
      )
    } finally {
      if (mountedRef.current) setStartingCheckout(false)
    }
  }

  const badge = tierBadgeInfo(status)
  const isProOrAdmin = Boolean(
    status?.isUnlimited || status?.isAdmin || status?.tier === 'pro' || status?.tier === 'enterprise'
  )
  const normalizedModel =
    selectedModel === 'deepseek-reasoner' ? 'deepseek-reasoner' : 'deepseek-chat'

  const balanceText = status?.isUnlimited
    ? 'Unlimited tokens'
    : typeof status?.tokensRemaining === 'number'
      ? `${formatTokens(status.tokensRemaining)} remaining`
      : 'Checking balance…'

  return (
    <section style={{ marginTop: '24px', animation: 'fadeIn 0.3s' }}>
      <h3>Lumina AI (Built-in)</h3>

      {/* Live Plan & Balance Row */}
      <div className="settings-row">
        <div className="row-info">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <div className="row-label">Plan &amp; Balance</div>
            <span
              style={{
                fontSize: '11px',
                fontWeight: 600,
                padding: '2px 8px',
                borderRadius: '999px',
                background: badge.bg,
                color: badge.color
              }}
            >
              {badge.label}
            </span>
          </div>
          <div className="row-hint">
            {balanceText} · Ready out of the box — no API key needed.
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
          <button
            type="button"
            onClick={() => void refreshStatus(false)}
            disabled={loadingStatus}
            className="settings-action-btn"
            title="Refresh Lumina AI balance"
          >
            <RefreshCw size={12} className={loadingStatus ? 'spin' : ''} />
            <span>{loadingStatus ? 'Checking…' : 'Refresh'}</span>
          </button>

          {!isProOrAdmin && (
            <>
              <button
                type="button"
                className="btn btn-secondary mcp-connect-btn"
                onClick={() => void handleStartUpgrade(false)}
                disabled={startingCheckout}
                title="Show QR code to pay on your phone"
              >
                <QrCode size={12} />
                <span>Scan QR</span>
              </button>
              <button
                type="button"
                className="btn btn-primary mcp-connect-btn"
                onClick={() => void handleStartUpgrade(true)}
                disabled={startingCheckout}
              >
                <Sparkles size={12} />
                <span>{startingCheckout ? 'Opening…' : 'Upgrade to Pro'}</span>
              </button>
            </>
          )}

          {isProOrAdmin && (
            <span
              className="btn btn-secondary mcp-connect-btn connected"
              style={{ cursor: 'default' }}
            >
              <Check size={12} />
              <span>Active</span>
            </span>
          )}
        </div>
      </div>

      {/* Interactive QR + Instant Activation Panel */}
      {checkoutUrl && !isProOrAdmin && (
        <div
          className="settings-row"
          style={{
            marginTop: '10px',
            padding: '14px 16px',
            borderRadius: '10px',
            border: '1px solid color-mix(in srgb, var(--text-accent) 35%, var(--border-dim))',
            background: 'color-mix(in srgb, var(--text-accent) 6%, var(--bg-app))',
            alignItems: 'center',
            gap: '16px'
          }}
        >
          <img
            src={`https://api.qrserver.com/v1/create-qr-code/?size=136x136&margin=6&data=${encodeURIComponent(checkoutUrl)}`}
            alt="Scan to upgrade to Lumina Pro"
            width={136}
            height={136}
            style={{
              borderRadius: '8px',
              background: '#ffffff',
              padding: '4px',
              flexShrink: 0
            }}
          />
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-main)' }}>
              Scan with your phone or complete checkout in browser
            </div>
            <div style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
              Waiting for payment confirmation… Lumina Pro will unlock automatically the moment
              checkout finishes — no license key to copy.
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '2px' }}>
              <button
                type="button"
                className="btn btn-primary mcp-connect-btn"
                onClick={() => openCheckoutUrl(checkoutUrl)}
              >
                <ExternalLink size={11} />
                <span>Open Checkout</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary mcp-connect-btn"
                onClick={() => setCheckoutUrl(null)}
              >
                <X size={11} />
                <span>Dismiss</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="settings-row">
          <div className="row-hint" role="alert" style={{ color: '#ef4444' }}>
            {errorMsg}
          </div>
        </div>
      )}

      {/* Branded Model Selector (hides underlying provider details) */}
      <div className="settings-row">
        <div className="row-info">
          <div className="row-label">Model</div>
          <div className="row-hint">
            Choose between fast everyday assistance or deeper reasoning.
          </div>
        </div>
        <SettingSelect
          value={normalizedModel}
          ariaLabel="Lumina AI Model"
          options={LUMINA_MANAGED_MODELS.map((m) => ({ value: m.id, label: m.label }))}
          onChange={(val) => onSelectModel(val)}
        />
      </div>
    </section>
  )
}

export default LuminaProSettingsSection
