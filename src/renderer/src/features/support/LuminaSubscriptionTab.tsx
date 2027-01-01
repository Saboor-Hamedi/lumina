import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  ExternalLink,
  LogIn,
  LogOut,
  Mail,
  QrCode,
  RefreshCw,
  Settings2,
  Sparkles,
  X
} from 'lucide-react'
import {
  computeLuminaPercentRemaining,
  createLuminaProCheckout,
  createLuminaProPortalSession,
  fetchLuminaProStatus,
  getCachedLuminaProStatus,
  getDisplayPlanLabel,
  getStoredAuthEmail,
  sendLuminaEmailOtp,
  signOutLuminaAccount,
  toUserFriendlyProError,
  verifyLuminaEmailOtp,
  type LuminaProStatus
} from '../../core/luminaProClient'
import { openDonateUrl } from './utils/donateConfig'
import { generateQrMatrix } from './utils/qrCode'
import { useI18n } from '../../core/i18n'

interface LuminaSubscriptionTabProps {
  onCloseModal: () => void
}

/**
 * Subscription (Lumina Pro) tab inside `LuminaSupportModal`.
 * - Usage progress bar + percentage (no raw token numbers or internal admin badges)
 * - Clear Polar.sh checkout card with local SVG QR code (Card / Apple Pay / Google Pay)
 * - Passwordless email-only sign-in, logout, and automatic Pro restore
 */
export const LuminaSubscriptionTab: React.FC<LuminaSubscriptionTabProps> = ({ onCloseModal }) => {
  const { t } = useI18n()
  const [status, setStatus] = useState<LuminaProStatus | null>(() => getCachedLuminaProStatus())
  const [loadingStatus, setLoadingStatus] = useState(false)
  const [startingCheckout, setStartingCheckout] = useState(false)
  const [openingPortal, setOpeningPortal] = useState(false)
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const [showSignIn, setShowSignIn] = useState(false)
  const [emailInput, setEmailInput] = useState('')
  const [otpSentTo, setOtpSentTo] = useState<string | null>(null)
  const [otpCode, setOtpCode] = useState('')
  const [resendCooldown, setResendCooldown] = useState(0)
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

  // Poll every 2.5s + on window focus while checkout / QR is open (auto-stops after 10 min)
  useEffect(() => {
    if (!checkoutUrl) {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current)
        pollTimerRef.current = null
      }
      return
    }
    const startedAt = Date.now()
    const onFocus = () => void refreshStatus(true)
    window.addEventListener('focus', onFocus)
    pollTimerRef.current = setInterval(() => {
      if (Date.now() - startedAt > 10 * 60 * 1000) {
        if (pollTimerRef.current) {
          clearInterval(pollTimerRef.current)
          pollTimerRef.current = null
        }
        return
      }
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

  useEffect(() => {
    if (resendCooldown <= 0) return
    const timer = setTimeout(() => setResendCooldown((s) => Math.max(0, s - 1)), 1000)
    return () => clearTimeout(timer)
  }, [resendCooldown])

  const handleStartUpgrade = async (openBrowserImmediately: boolean) => {
    setErrorMsg(null)
    setStartingCheckout(true)
    try {
      const accountEmail = status?.email || getStoredAuthEmail() || undefined
      const { checkoutUrl: url } = await createLuminaProCheckout(accountEmail)
      if (!mountedRef.current) return
      setCheckoutUrl(url)
      if (openBrowserImmediately) {
        await openDonateUrl(url)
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
      setResendCooldown(30)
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

  const handleOpenPortal = async () => {
    setErrorMsg(null)
    setOpeningPortal(true)
    try {
      const accountEmail = status?.email || getStoredAuthEmail() || undefined
      const { portalUrl } = await createLuminaProPortalSession(accountEmail)
      if (!mountedRef.current) return
      await openDonateUrl(portalUrl)
    } catch (err: any) {
      if (!mountedRef.current) return
      setErrorMsg(
        toUserFriendlyProError(
          err,
          'Billing portal is temporarily unavailable. Please try again in a moment.'
        )
      )
    } finally {
      if (mountedRef.current) setOpeningPortal(false)
    }
  }

  const handleOpenAiSettings = () => {
    onCloseModal()
    window.dispatchEvent(new CustomEvent('open-ai-settings'))
  }

  const isProActive = Boolean(
    status?.isUnlimited || status?.isAdmin || status?.tier === 'pro' || status?.tier === 'enterprise'
  )
  const planLabel = getDisplayPlanLabel(status)
  const percentRemaining = computeLuminaPercentRemaining(status)
  const signedInEmail = status?.email || getStoredAuthEmail()

  const barColor =
    percentRemaining <= 10
      ? '#ef4444'
      : percentRemaining <= 25
        ? '#f59e0b'
        : isProActive
          ? '#22c55e'
          : 'var(--text-accent)'

  const qrMatrix = useMemo(
    () => (checkoutUrl ? generateQrMatrix(checkoutUrl) : null),
    [checkoutUrl]
  )

  return (
    <div
      className="donate-islands-body support-subscription-stack"
      data-testid="support-subscription-panel"
    >
      {/* Top Hero Banner: QR backdrop when Pay on Phone is active, or Plan & Progress */}
      <section className="donate-island support-qr-hero">
        {checkoutUrl && qrMatrix && !isProActive ? (
          <>
            <div className="support-qr-hero-stage">
              <div className="donate-qr-frame support-qr-tile">
                <svg
                  className="donate-qr-svg"
                  viewBox={`-3 -3 ${qrMatrix.size + 6} ${qrMatrix.size + 6}`}
                  width="124"
                  height="124"
                  role="img"
                  aria-label="QR code for Brinsharp Pro checkout"
                >
                  <rect
                    x="-3"
                    y="-3"
                    width={qrMatrix.size + 6}
                    height={qrMatrix.size + 6}
                    rx="2"
                    fill="#ffffff"
                  />
                  {qrMatrix.modules.map((row, r) =>
                    row.map((dark, c) =>
                      dark ? (
                        <rect
                          key={`${r}-${c}`}
                          x={c}
                          y={r}
                          width="1.02"
                          height="1.02"
                          fill="#11131a"
                        />
                      ) : null
                    )
                  )}
                </svg>
              </div>
            </div>
            <div className="support-qr-hero-meta" style={{ textAlign: 'center' }}>
              <div className="sub-plan-title">{t('sub.scanToPay')}</div>
              <div className="sub-plan-hint">
                {t('sub.scanToPayHint')}
              </div>
              <div className="sub-upgrade-btns" style={{ justifyContent: 'center', marginTop: '4px' }}>
                <button
                  type="button"
                  className="sub-btn sub-btn-secondary"
                  onClick={() => void openDonateUrl(checkoutUrl)}
                >
                  <ExternalLink size={12} />
                  <span>{t('sub.openLink')}</span>
                </button>
                <button
                  type="button"
                  className="sub-btn sub-btn-ghost"
                  onClick={() => setCheckoutUrl(null)}
                >
                  <X size={12} />
                  <span>{t('sub.hideQr')}</span>
                </button>
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="sub-usage-header">
              <div>
                <div className="sub-plan-title">
                  {planLabel === 'Pro'
                    ? t('sub.plan.pro')
                    : planLabel === 'Free'
                      ? t('sub.plan.free')
                      : t('sub.plan.guest')}
                </div>
                <div className="sub-plan-hint">
                  {t('sub.planHint')}
                </div>
              </div>

              <div className="sub-usage-actions">
                <button
                  type="button"
                  className="sub-btn sub-btn-ghost"
                  onClick={() => void refreshStatus(false)}
                  disabled={loadingStatus}
                  title="Refresh usage"
                >
                  <RefreshCw size={12} className={loadingStatus ? 'spin' : ''} />
                </button>
                <button
                  type="button"
                  className="sub-btn sub-btn-ghost"
                  onClick={handleOpenAiSettings}
                  title="Open AI Assistant Settings"
                >
                  <Settings2 size={12} />
                </button>
              </div>
            </div>

            <div className="sub-progress-block">
              <div className="sub-progress-meta">
                <span>{t('sub.remainingCapacity')}</span>
                <strong data-testid="sub-percent-remaining">
                  {status ? `${percentRemaining}%` : t('common.checking')}
                </strong>
              </div>
              <div
                className="sub-progress-track"
                role="progressbar"
                aria-valuenow={percentRemaining}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Brinsharp AI remaining capacity"
              >
                <div
                  className="sub-progress-fill"
                  style={{ width: `${percentRemaining}%`, background: barColor }}
                />
              </div>
            </div>

            {!isProActive ? (
              <div className="sub-upgrade-btns" style={{ marginTop: '2px' }}>
                <button
                  type="button"
                  className="sub-btn sub-btn-primary"
                  style={{ flex: 1, justifyContent: 'center' }}
                  onClick={() => void handleStartUpgrade(true)}
                  disabled={startingCheckout}
                  data-testid="sub-upgrade-browser-btn"
                >
                  <Sparkles size={13} />
                  <span>{startingCheckout ? t('sub.opening') : t('sub.upgradeBrowser')}</span>
                </button>
                <button
                  type="button"
                  className="sub-btn sub-btn-secondary"
                  onClick={() => void handleStartUpgrade(false)}
                  disabled={startingCheckout}
                  data-testid="sub-upgrade-qr-btn"
                >
                  <QrCode size={13} />
                  <span>{t('sub.payOnPhone')}</span>
                </button>
              </div>
            ) : (
              <div className="sub-active-row" style={{ justifyContent: 'space-between', marginTop: '2px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Check size={14} className="sub-active-icon" />
                  <span>{t('sub.proActive')}</span>
                </div>
                {!status?.isAdmin && (
                  <button
                    type="button"
                    className="sub-btn sub-btn-secondary"
                    onClick={() => void handleOpenPortal()}
                    disabled={openingPortal}
                    data-testid="sub-manage-billing-btn"
                  >
                    <ExternalLink size={12} />
                    <span>{openingPortal ? t('sub.opening') : t('sub.manageBilling')}</span>
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </section>

      {/* Bottom Pinned Account Email Row (Sign In / Logout / Restore) */}
      <section className="donate-island sub-account-card">
        <div className="sub-account-row">
          <div className="sub-account-info">
            <div className="sub-plan-title">{t('sub.accountEmail')}</div>
            <div className="sub-plan-hint">
              {signedInEmail
                ? t('sub.signedInAs', { email: signedInEmail })
                : t('sub.signInHint')}
            </div>
          </div>

          {signedInEmail ? (
            <button
              type="button"
              className="sub-btn sub-btn-secondary"
              onClick={() => void handleLogout()}
              data-testid="sub-logout-btn"
            >
              <LogOut size={12} />
              <span>{t('sub.logout')}</span>
            </button>
          ) : (
            <button
              type="button"
              className="sub-btn sub-btn-secondary"
              onClick={() => {
                setShowSignIn((prev) => !prev)
                setErrorMsg(null)
                setAuthMsg(null)
              }}
              data-testid="sub-signin-toggle-btn"
            >
              <LogIn size={12} />
              <span>{showSignIn ? t('common.cancel') : t('sub.signInWithEmail')}</span>
            </button>
          )}
        </div>

        {!signedInEmail && showSignIn && (
          <div className="sub-otp-box">
            {!otpSentTo ? (
              <form onSubmit={handleSendOtp} className="sub-otp-form">
                <input
                  type="email"
                  required
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder="you@example.com"
                  aria-label={t('sub.accountEmail')}
                  className="sub-otp-input"
                  disabled={authBusy}
                />
                <button
                  type="submit"
                  className="sub-btn sub-btn-primary"
                  disabled={authBusy || !emailInput.trim()}
                >
                  <Mail size={12} />
                  <span>{authBusy ? t('sub.sending') : t('sub.sendCode')}</span>
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp} className="sub-otp-form">
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D+/g, '').slice(0, 8))}
                  placeholder={t('sub.verificationCode')}
                  aria-label={t('sub.verificationCode')}
                  className="sub-otp-input sub-otp-code"
                  disabled={authBusy}
                />
                <button
                  type="submit"
                  className="sub-btn sub-btn-primary"
                  disabled={authBusy || otpCode.trim().length < 6}
                >
                  <Check size={12} />
                  <span>{authBusy ? t('sub.verifying') : t('sub.verify')}</span>
                </button>
                <button
                  type="button"
                  className="sub-btn sub-btn-ghost"
                  onClick={() => {
                    if (!otpSentTo || resendCooldown > 0 || authBusy) return
                    setAuthBusy(true)
                    setErrorMsg(null)
                    void sendLuminaEmailOtp(otpSentTo)
                      .then(() => {
                        if (!mountedRef.current) return
                        setResendCooldown(30)
                        setAuthMsg(`Sent a fresh code to ${otpSentTo}.`)
                      })
                      .catch((err) => {
                        if (!mountedRef.current) return
                        setErrorMsg(
                          toUserFriendlyProError(
                            err,
                            'Could not resend code right now. Please try again shortly.'
                          )
                        )
                      })
                      .finally(() => {
                        if (mountedRef.current) setAuthBusy(false)
                      })
                  }}
                  disabled={authBusy || resendCooldown > 0}
                >
                  <span>{resendCooldown > 0 ? `${t('sub.resend')} (${resendCooldown}s)` : t('sub.resend')}</span>
                </button>
                <button
                  type="button"
                  className="sub-btn sub-btn-ghost"
                  onClick={() => {
                    setOtpSentTo(null)
                    setOtpCode('')
                    setAuthMsg(null)
                  }}
                  disabled={authBusy}
                >
                  <span>{t('common.back')}</span>
                </button>
              </form>
            )}
            {authMsg && <div className="sub-plan-hint">{authMsg}</div>}
          </div>
        )}

        {errorMsg && <div className="sub-error-banner">{errorMsg}</div>}
      </section>
    </div>
  )
}
