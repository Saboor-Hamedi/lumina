import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  Check,
  ExternalLink,
  LogIn,
  LogOut,
  Mail,
  QrCode,
  RefreshCw,
  Sparkles,
  X
} from 'lucide-react'
import SettingSelect from './SettingSelect'
import { useI18n } from '../../../core/i18n'
import {
  computeLuminaPercentRemaining,
  createLuminaProCheckout,
  fetchLuminaProStatus,
  getDisplayPlanLabel,
  getStoredAuthEmail,
  sendLuminaEmailOtp,
  signOutLuminaAccount,
  toUserFriendlyProError,
  verifyLuminaEmailOtp,
  type LuminaProStatus
} from '../../../core/luminaProClient'

interface LuminaProSettingsSectionProps {
  selectedModel: string
  onSelectModel: (modelId: string) => void
}

const LUMINA_MANAGED_MODELS = [
  { id: 'deepseek-chat', label: 'Brinsharp Fast (Default)' },
  { id: 'deepseek-reasoner', label: 'Brinsharp Reasoning' }
]

/**
 * Managed Lumina AI Settings Section.
 *
 * - Visual usage progress bar + percentage (no raw token numbers or internal badges)
 * - Clear Polar.sh checkout card (Card / Apple Pay / Google Pay + optional Phone QR)
 * - Passwordless Email OTP sign-in, logout, and automatic Pro subscription restore
 */
export const LuminaProSettingsSection: React.FC<LuminaProSettingsSectionProps> = ({
  selectedModel,
  onSelectModel
}) => {
  const { t } = useI18n()
  const [status, setStatus] = useState<LuminaProStatus | null>(null)
  const [loadingStatus, setLoadingStatus] = useState(false)
  const [startingCheckout, setStartingCheckout] = useState(false)
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  // Email-only sign-in / restore state
  const [showSignIn, setShowSignIn] = useState(false)
  const [emailInput, setEmailInput] = useState('')
  const [otpSentTo, setOtpSentTo] = useState<string | null>(null)
  const [otpCode, setOtpCode] = useState('')
  const [authBusy, setAuthBusy] = useState(false)
  const [authMsg, setAuthMsg] = useState<string | null>(null)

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
                detail: { message: 'Brinsharp Pro activated!', type: 'success', duration: 3000 }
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
            'Brinsharp AI is temporarily unavailable. Please try again in a moment.'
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

  // Poll every 2.5s + on window focus while checkout / QR is open for instant activation.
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
      const accountEmail = status?.email || getStoredAuthEmail() || undefined
      const { checkoutUrl: url } = await createLuminaProCheckout(accountEmail)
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

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = emailInput.trim().toLowerCase()
    if (!trimmed) return
    setAuthBusy(true)
    setErrorMsg(null)
    setAuthMsg(null)
    try {
      const res = await sendLuminaEmailOtp(trimmed)
      if (!mountedRef.current) return
      setOtpSentTo(res.email)
      setAuthMsg(`We sent a verification code to ${res.email}.`)
    } catch (err: any) {
      if (!mountedRef.current) return
      setErrorMsg(
        toUserFriendlyProError(
          err,
          'Could not send sign-in code right now. Please try again shortly.'
        )
      )
    } finally {
      if (mountedRef.current) setAuthBusy(false)
    }
  }

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!otpSentTo || !otpCode.trim()) return
    setAuthBusy(true)
    setErrorMsg(null)
    setAuthMsg(null)
    try {
      const res = await verifyLuminaEmailOtp(otpSentTo, otpCode)
      if (!mountedRef.current) return
      setShowSignIn(false)
      setOtpSentTo(null)
      setOtpCode('')
      setEmailInput('')
      window.dispatchEvent(
        new CustomEvent('show-toast', {
          detail: {
            message: res.restoredPro
              ? `Signed in as ${res.email} — Brinsharp Pro restored`
              : `Signed in as ${res.email}`,
            type: 'success',
            duration: 3000
          }
        })
      )
      await refreshStatus(false)
    } catch (err: any) {
      if (!mountedRef.current) return
      setErrorMsg(
        toUserFriendlyProError(
          err,
          'Invalid or expired code. Please check your email and try again.'
        )
      )
    } finally {
      if (mountedRef.current) setAuthBusy(false)
    }
  }

  const handleLogout = async () => {
    signOutLuminaAccount()
    setCheckoutUrl(null)
    setOtpSentTo(null)
    setOtpCode('')
    setAuthMsg(null)
    setErrorMsg(null)
    window.dispatchEvent(
      new CustomEvent('show-toast', {
        detail: { message: 'Signed out of Brinsharp AI', type: 'info', duration: 2200 }
      })
    )
    await refreshStatus(false)
  }

  const isProActive = Boolean(
    status?.isUnlimited || status?.isAdmin || status?.tier === 'pro' || status?.tier === 'enterprise'
  )
  const planLabel = getDisplayPlanLabel(status)
  const percentRemaining = computeLuminaPercentRemaining(status)
  const signedInEmail = status?.email || getStoredAuthEmail()
  const normalizedModel =
    selectedModel === 'deepseek-reasoner' ? 'deepseek-reasoner' : 'deepseek-chat'

  const barColor =
    percentRemaining <= 10
      ? '#ef4444'
      : percentRemaining <= 25
        ? '#f59e0b'
        : isProActive
          ? '#22c55e'
          : 'var(--text-accent)'

  return (
    <section style={{ marginTop: '24px', animation: 'fadeIn 0.3s' }}>
      <h3>Brinsharp AI (Built-in)</h3>

      {/* Usage Progress Bar + Refresh */}
      <div className="settings-row" style={{ alignItems: 'center' }}>
        <div className="row-info" style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
            <div className="row-label">
              {planLabel === 'Pro'
                ? t('sub.plan.pro')
                : planLabel === 'Free'
                  ? t('sub.plan.free')
                  : t('sub.plan.guest')}
            </div>
            <span
              style={{
                fontSize: '12px',
                fontWeight: 600,
                color: 'var(--text-main)',
                fontVariantNumeric: 'tabular-nums'
              }}
            >
              {status ? t('sub.remainingPct', { pct: percentRemaining }) : t('common.checking')}
            </span>
          </div>

          <div
            style={{
              marginTop: '8px',
              width: '100%',
              height: '6px',
              borderRadius: '999px',
              background: 'color-mix(in srgb, var(--text-main) 12%, transparent)',
              overflow: 'hidden'
            }}
            role="progressbar"
            aria-valuenow={percentRemaining}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Brinsharp AI remaining usage"
          >
            <div
              style={{
                width: `${percentRemaining}%`,
                height: '100%',
                borderRadius: '999px',
                background: barColor,
                transition: 'width 0.35s ease'
              }}
            />
          </div>

          <div className="row-hint" style={{ marginTop: '6px' }}>
            {t('sub.readyOutOfBox')}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0, marginLeft: '12px' }}>
          <button
            type="button"
            onClick={() => void refreshStatus(false)}
            disabled={loadingStatus}
            className="settings-action-btn"
            title="Refresh Brinsharp AI balance"
          >
            <RefreshCw size={12} className={loadingStatus ? 'spin' : ''} />
            <span>{loadingStatus ? t('common.checking') : t('common.refresh')}</span>
          </button>

          {isProActive && (
            <span
              className="btn btn-secondary mcp-connect-btn connected"
              style={{ cursor: 'default' }}
            >
              <Check size={12} />
              <span>{t('sub.active')}</span>
            </span>
          )}
        </div>
      </div>

      {/* Clear Payment & Upgrade Card (shown when not on Pro) */}
      {!isProActive && (
        <div
          style={{
            marginTop: '10px',
            padding: '14px 16px',
            borderRadius: '10px',
            border: '1px solid color-mix(in srgb, var(--text-accent) 28%, var(--border-dim))',
            background: 'color-mix(in srgb, var(--text-accent) 5%, var(--bg-app))',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: '200px' }}>
              <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-main)' }}>
                {t('sub.upgradeTitle')}
              </div>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.5, marginTop: '2px' }}>
                {t('sub.upgradeDesc')}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
              <button
                type="button"
                className="btn btn-primary mcp-connect-btn"
                onClick={() => void handleStartUpgrade(true)}
                disabled={startingCheckout}
              >
                <Sparkles size={12} />
                <span>{startingCheckout ? t('sub.opening') : t('sub.upgradeBrowser')}</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary mcp-connect-btn"
                onClick={() => void handleStartUpgrade(false)}
                disabled={startingCheckout}
                title="Show QR code to pay on your phone"
              >
                <QrCode size={12} />
                <span>{t('sub.payOnPhone')}</span>
              </button>
            </div>
          </div>

          {checkoutUrl && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '14px',
                paddingTop: '10px',
                borderTop: '1px solid var(--border-dim)'
              }}
            >
              <img
                src={`https://api.qrserver.com/v1/create-qr-code/?size=128x128&margin=6&data=${encodeURIComponent(checkoutUrl)}`}
                alt="Scan to pay on your phone"
                width={128}
                height={128}
                style={{
                  borderRadius: '8px',
                  background: '#ffffff',
                  padding: '4px',
                  flexShrink: 0
                }}
              />
              <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <div style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--text-main)' }}>
                  {t('sub.scanToPay')}
                </div>
                <div style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.45 }}>
                  {t('sub.scanToPayHint')}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '2px' }}>
                  <button
                    type="button"
                    className="btn btn-secondary mcp-connect-btn"
                    onClick={() => openCheckoutUrl(checkoutUrl)}
                  >
                    <ExternalLink size={11} />
                    <span>{t('sub.openCheckoutLink')}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary mcp-connect-btn"
                    onClick={() => setCheckoutUrl(null)}
                  >
                    <X size={11} />
                    <span>{t('sub.hideQr')}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Email-Only Account (Sign In / Restore / Logout) */}
      <div className="settings-row" style={{ marginTop: '12px' }}>
        <div className="row-info">
          <div className="row-label">{t('sub.accountEmail')}</div>
          <div className="row-hint">
            {signedInEmail
              ? t('sub.signedInAs', { email: signedInEmail })
              : t('sub.signInSettingsHint')}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
          {signedInEmail ? (
            <button
              type="button"
              className="settings-action-btn"
              onClick={() => void handleLogout()}
              title="Sign out of this account on this device"
            >
              <LogOut size={12} />
              <span>{t('sub.logout')}</span>
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-secondary mcp-connect-btn"
              onClick={() => {
                setShowSignIn((prev) => !prev)
                setErrorMsg(null)
                setAuthMsg(null)
              }}
            >
              <LogIn size={12} />
              <span>{showSignIn ? t('common.cancel') : t('sub.signInWithEmail')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Passwordless Email OTP Form */}
      {!signedInEmail && showSignIn && (
        <div
          style={{
            marginTop: '8px',
            padding: '12px 14px',
            borderRadius: '8px',
            border: '1px solid var(--border-dim)',
            background: 'color-mix(in srgb, var(--text-main) 3%, transparent)',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px'
          }}
        >
          {!otpSentTo ? (
            <form
              onSubmit={handleSendOtp}
              style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}
            >
              <input
                type="email"
                required
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="you@example.com"
                aria-label="Account email"
                className="settings-secret-input"
                style={{ flex: 1, minWidth: '180px' }}
                disabled={authBusy}
              />
              <button
                type="submit"
                className="btn btn-primary mcp-connect-btn"
                disabled={authBusy || !emailInput.trim()}
              >
                <Mail size={12} />
                <span>{authBusy ? t('sub.sending') : t('sub.sendCode')}</span>
              </button>
            </form>
          ) : (
            <form
              onSubmit={handleVerifyOtp}
              style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}
            >
              <input
                type="text"
                inputMode="numeric"
                required
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D+/g, '').slice(0, 8))}
                placeholder={t('sub.enterCode')}
                aria-label={t('sub.verificationCode')}
                className="settings-secret-input"
                style={{ flex: 1, minWidth: '160px', letterSpacing: '0.12em' }}
                disabled={authBusy}
              />
              <button
                type="submit"
                className="btn btn-primary mcp-connect-btn"
                disabled={authBusy || otpCode.trim().length < 6}
              >
                <Check size={12} />
                <span>{authBusy ? t('sub.verifying') : t('sub.verifySignIn')}</span>
              </button>
              <button
                type="button"
                className="settings-action-btn"
                onClick={() => {
                  setOtpSentTo(null)
                  setOtpCode('')
                  setAuthMsg(null)
                }}
                disabled={authBusy}
              >
                <span>{t('sub.changeEmail')}</span>
              </button>
            </form>
          )}
          {authMsg && (
            <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{authMsg}</div>
          )}
        </div>
      )}

      {errorMsg && (
        <div
          style={{
            marginTop: '8px',
            fontSize: '12px',
            color: '#f87171',
            padding: '8px 10px',
            borderRadius: '6px',
            background: 'rgba(248, 113, 113, 0.1)'
          }}
        >
          {errorMsg}
        </div>
      )}

      {/* Managed Model Selector */}
      <div className="settings-row" style={{ marginTop: '12px' }}>
        <div className="row-info">
          <div className="row-label">{t('sub.aiModel')}</div>
          <div className="row-hint">
            {t('sub.aiModelHint')}
          </div>
        </div>
        <SettingSelect
          value={normalizedModel}
          onChange={onSelectModel}
          ariaLabel="Brinsharp AI model"
          options={LUMINA_MANAGED_MODELS.map((m) => ({ value: m.id, label: m.label }))}
        />
      </div>
    </section>
  )
}
