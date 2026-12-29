import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import { LuminaSlider } from '../../components/atoms/LuminaSlider'
import { Heart, Coffee, QrCode, ExternalLink, X, Check, Copy, Sparkles } from 'lucide-react'
import { LuminaSubscriptionTab } from './LuminaSubscriptionTab'
import {
  DONATE_MIN_AMOUNT,
  DONATE_MAX_AMOUNT,
  DONATE_DEFAULT_AMOUNT,
  DONATE_PRESETS,
  SUPPORT_PILLARS,
  clampDonateAmount,
  parseDonateInput,
  buildPayPalUrl,
  buildBuyMeACoffeeUrl,
  buildSaweriaUrl,
  openDonateUrl
} from './utils/donateConfig'
import { generateQrMatrix } from './utils/qrCode'
import { useI18n } from '../../core/i18n'
import './css/support.css'

export type SupportModalTab = 'donate' | 'subscription'

export interface LuminaSupportModalProps {
  isOpen: boolean
  onClose: () => void
  initialTab?: SupportModalTab
}
export type DonateModalProps = LuminaSupportModalProps

type DonateProvider = 'paypal' | 'bmc' | 'saweria'

function getProviderUrl(provider: DonateProvider, amount: number): string {
  switch (provider) {
    case 'paypal':
      return buildPayPalUrl(amount)
    case 'bmc':
      return buildBuyMeACoffeeUrl()
    case 'saweria':
      return buildSaweriaUrl()
  }
}

function getProviderLabel(provider: DonateProvider, amount?: number): string {
  switch (provider) {
    case 'paypal':
      return amount !== undefined ? `PayPal ($${amount})` : 'PayPal'
    case 'bmc':
      return 'Buy Me a Coffee'
    case 'saweria':
      return 'Saweria (QRIS)'
  }
}

const QR_CAPTIONS: Record<DonateProvider, string> = {
  paypal:
    'Scan with your phone camera to donate quickly with Apple Pay, Google Pay, or the PayPal app.',
  bmc: 'Scan with your phone camera to support via Buy Me a Coffee using card, Apple Pay, or Google Pay.',
  saweria:
    'Scan with your phone Camera (not bank scanner) to open Saweria & pay via QRIS (BCA, Mandiri, GoPay, OVO, DANA).'
}

export const LuminaSupportModal: React.FC<LuminaSupportModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'donate'
}) => {
  const { t } = useI18n()
  const [activeTab, setActiveTab] = useState<SupportModalTab>(initialTab)
  const [amount, setAmount] = useState<number>(DONATE_DEFAULT_AMOUNT)
  const menuRef = useRef<HTMLDivElement>(null)
  const [inputValue, setInputValue] = useState<string>(String(DONATE_DEFAULT_AMOUNT))
  const [validationHint, setValidationHint] = useState<string | null>(null)
  const [openedProvider, setOpenedProvider] = useState<DonateProvider | null>(null)
  const [copiedProvider, setCopiedProvider] = useState<DonateProvider | null>(null)
  const [qrProvider, setQrProvider] = useState<DonateProvider>('paypal')

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab)
    } else {
      setOpenedProvider(null)
      setCopiedProvider(null)
      setValidationHint(null)
    }
  }, [isOpen, initialTab])

  useEffect(() => {
    if (!isOpen) return
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null
      if (!target) return
      if (menuRef.current?.contains(target)) return
      if (
        target.closest('[data-testid="status-bar-donate-btn"]') ||
        target.closest('[data-testid="status-bar-plan-btn"]')
      ) {
        return
      }
      onClose()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [isOpen, onClose])

  useEffect(() => {
    if (!copiedProvider) return
    const timer = window.setTimeout(() => setCopiedProvider(null), 1800)
    return () => window.clearTimeout(timer)
  }, [copiedProvider])

  const selectPreset = useCallback((value: number) => {
    const safe = clampDonateAmount(value)
    setAmount(safe)
    setInputValue(String(safe))
    setValidationHint(null)
  }, [])

  const handleInputChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value
    const sanitized = raw.replace(/[^0-9]/g, '')
    setInputValue(sanitized)

    const parsed = parseDonateInput(sanitized)
    if (parsed === null) {
      setValidationHint(`Enter an amount between $${DONATE_MIN_AMOUNT} and $${DONATE_MAX_AMOUNT}`)
      return
    }

    if (parsed < DONATE_MIN_AMOUNT) {
      setValidationHint(`Minimum donation is $${DONATE_MIN_AMOUNT}`)
      setAmount(DONATE_MIN_AMOUNT)
    } else if (parsed > DONATE_MAX_AMOUNT) {
      setValidationHint(`Maximum donation is $${DONATE_MAX_AMOUNT}`)
      setAmount(DONATE_MAX_AMOUNT)
    } else {
      setValidationHint(null)
      setAmount(Math.round(parsed))
    }
  }, [])

  const handleInputBlur = useCallback(() => {
    const parsed = parseDonateInput(inputValue)
    const clamped = parsed === null ? DONATE_MIN_AMOUNT : clampDonateAmount(parsed)
    setAmount(clamped)
    setInputValue(String(clamped))
    setValidationHint(null)
  }, [inputValue])

  const handleSliderChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const next = clampDonateAmount(Number(e.target.value))
    setAmount(next)
    setInputValue(String(next))
    setValidationHint(null)
  }, [])

  const getSafeAmount = useCallback(() => {
    const parsed = parseDonateInput(inputValue)
    return parsed === null ? amount : clampDonateAmount(parsed)
  }, [amount, inputValue])

  const handleOpenProvider = useCallback(
    async (provider: DonateProvider) => {
      const safeAmount = getSafeAmount()
      if (provider === 'paypal') {
        setAmount(safeAmount)
        setInputValue(String(safeAmount))
        setValidationHint(null)
      }
      const url = getProviderUrl(provider, safeAmount)
      setOpenedProvider(provider)
      await openDonateUrl(url)
    },
    [getSafeAmount]
  )

  const handleCopyLink = useCallback(
    async (provider: DonateProvider) => {
      const url = getProviderUrl(provider, getSafeAmount())
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(url)
        }
      } catch {
        // Fallback ignored in restricted contexts
      }
      setCopiedProvider(provider)
    },
    [getSafeAmount]
  )

  const qrUrl = useMemo(() => getProviderUrl(qrProvider, amount), [qrProvider, amount])
  const qrMatrix = useMemo(() => generateQrMatrix(qrUrl), [qrUrl])

  const sliderProgress =
    ((amount - DONATE_MIN_AMOUNT) / (DONATE_MAX_AMOUNT - DONATE_MIN_AMOUNT)) * 100

  const coffeeCount = Math.max(1, Math.round(amount / 5))

  const actionItems = useMemo(
    () => [
      {
        id: 'paypal' as const,
        label: t('support.donateViaPaypal', { amount }),
        meta: 'paypal.me/saboor10',
        className: 'donate-action-paypal',
        icon: <Heart size={15} />,
        testId: 'donate-paypal-btn',
        copyTestId: 'donate-copy-paypal',
        copyAria: 'Copy PayPal donation link'
      },
      {
        id: 'bmc' as const,
        label: 'Buy Me a Coffee',
        meta: 'buymeacoffee.com/saboorhamedi',
        className: 'donate-action-bmc',
        icon: <Coffee size={15} />,
        testId: 'donate-bmc-btn',
        copyTestId: 'donate-copy-bmc',
        copyAria: 'Copy Buy Me a Coffee link'
      },
      {
        id: 'saweria' as const,
        label: 'Saweria · QRIS / ID Banks',
        meta: 'BCA, Mandiri, GoPay, OVO, DANA',
        className: 'donate-action-saweria',
        icon: <QrCode size={15} />,
        testId: 'donate-saweria-btn',
        copyTestId: 'donate-copy-saweria',
        copyAria: 'Copy Saweria donation link'
      }
    ],
    [amount, t]
  )

  if (!isOpen) return null

  return createPortal(
    <div
      ref={menuRef}
      role="dialog"
      aria-labelledby="lumina-donate-title"
      aria-describedby="lumina-donate-desc"
      className="donate-modal support-statusbar-menu"
      data-testid="support-statusbar-menu"
    >
      {/* Clean Minimal Header Strip (tabs + close only) */}
      <div className="donate-shell-header">
        <span id="lumina-donate-title" className="support-sr-only">
          {t('support.title')}
        </span>
        <div className="support-mode-tabs" role="tablist" aria-label="Support mode">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'subscription'}
            className={`support-mode-tab${activeTab === 'subscription' ? ' is-active' : ''}`}
            onClick={() => setActiveTab('subscription')}
            data-testid="support-tab-subscription"
          >
            <Sparkles size={11} />
            <span>{t('support.tab.subscription')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'donate'}
            className={`support-mode-tab${activeTab === 'donate' ? ' is-active' : ''}`}
            onClick={() => setActiveTab('donate')}
            data-testid="support-tab-donate"
          >
            <Heart size={11} />
            <span>{t('support.tab.donate')}</span>
          </button>
        </div>
        <button
          type="button"
          className="donate-close-btn"
          onClick={onClose}
          aria-label={t('support.closeDialog')}
          data-testid="donate-close-btn"
        >
          <X size={14} />
        </button>
      </div>

      {/* Fixed-Height Scroll Body (keeps exact same height across both tabs) */}
      <div className="support-menu-viewport">
      {activeTab === 'subscription' ? (
        <LuminaSubscriptionTab onCloseModal={onClose} />
      ) : (
      <div className="donate-islands-body">
        {/* Hero Top Banner: Prominent QR Backdrop + Provider Switcher */}
        <section className="donate-island donate-island-qr support-qr-hero" data-testid="donate-qr-panel">
          <div className="support-qr-hero-stage">
            <div className="donate-qr-frame support-qr-tile">
              <svg
                className="donate-qr-svg"
                viewBox={`-3 -3 ${qrMatrix.size + 6} ${qrMatrix.size + 6}`}
                width="124"
                height="124"
                role="img"
                aria-label={`QR code for ${getProviderLabel(qrProvider, amount)}`}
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

          <div className="donate-qr-meta support-qr-hero-meta">
            <p id="lumina-donate-desc" className="donate-subtitle" style={{ textAlign: 'center' }}>
              {t('support.scanSubtitle')}
            </p>
            <div className="donate-qr-tabs support-qr-hero-tabs" role="tablist" aria-label="QR link provider">
                <button
                  type="button"
                  role="tab"
                  aria-selected={qrProvider === 'paypal'}
                  className={`donate-qr-tab${qrProvider === 'paypal' ? ' is-active' : ''}`}
                  onClick={() => setQrProvider('paypal')}
                  data-testid="donate-qr-tab-paypal"
                >
                  PayPal (${amount})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={qrProvider === 'bmc'}
                  className={`donate-qr-tab${qrProvider === 'bmc' ? ' is-active' : ''}`}
                  onClick={() => setQrProvider('bmc')}
                  data-testid="donate-qr-tab-bmc"
                >
                  Buy Me a Coffee
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={qrProvider === 'saweria'}
                  className={`donate-qr-tab${qrProvider === 'saweria' ? ' is-active' : ''}`}
                  onClick={() => setQrProvider('saweria')}
                  data-testid="donate-qr-tab-saweria"
                >
                  QRIS / ID
                </button>
              </div>

              <p className="donate-qr-caption">
                {qrProvider === 'paypal'
                  ? t('support.qr.paypal')
                  : qrProvider === 'bmc'
                    ? t('support.qr.bmc')
                    : t('support.qr.saweria')}
              </p>

              <ul className="donate-pillars">
                {SUPPORT_PILLARS.map((pillar) => (
                  <li key={pillar.id} className="donate-pillar-item">
                    <span className="donate-pillar-dot" aria-hidden="true" />
                    <span className="donate-pillar-text">{pillar.title}</span>
                  </li>
                ))}
              </ul>

              <span className="donate-qr-url" data-testid="donate-qr-url">
                {qrUrl.replace(/^https:\/\//, '')}
              </span>
          </div>
        </section>

        {/* Island 2: Amount Picker + Direct Donate Actions */}
        <section className="donate-island donate-island-pay">
          <div className="donate-amount-section">
            <div className="donate-amount-header">
              <span className="donate-section-label">{t('support.chooseAmount')}</span>
              <span className="donate-coffee-equiv">
                ≈ {coffeeCount} {coffeeCount === 1 ? t('support.coffee') : t('support.coffees')}
              </span>
            </div>

            <div className="donate-presets" role="group" aria-label="Preset donation amounts">
              {DONATE_PRESETS.map((preset) => {
                const isSelected = amount === preset && !validationHint
                return (
                  <button
                    key={preset}
                    type="button"
                    className={`donate-preset-btn${isSelected ? ' is-selected' : ''}`}
                    onClick={() => selectPreset(preset)}
                    aria-pressed={isSelected}
                    data-testid={`donate-preset-${preset}`}
                  >
                    ${preset}
                  </button>
                )
              })}
            </div>

            <div className="donate-custom-row">
              <label className="donate-custom-input-wrap" htmlFor="lumina-donate-custom-amount">
                <span className="donate-currency-prefix" aria-hidden="true">
                  $
                </span>
                <input
                  id="lumina-donate-custom-amount"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  className="donate-custom-input"
                  value={inputValue}
                  onChange={handleInputChange}
                  onBlur={handleInputBlur}
                  aria-label="Custom donation amount in USD"
                  placeholder={String(DONATE_MIN_AMOUNT)}
                  data-testid="donate-custom-input"
                />
                <span className="donate-currency-suffix">USD</span>
              </label>

              <div className="donate-slider-wrap">
                <LuminaSlider
                  min={DONATE_MIN_AMOUNT}
                  max={DONATE_MAX_AMOUNT}
                  step={1}
                  value={amount}
                  onChange={handleSliderChange}
                  aria-label="Donation amount slider"
                  data-testid="donate-amount-slider"
                />
                <div className="donate-slider-bounds" aria-hidden="true">
                  <span>${DONATE_MIN_AMOUNT}</span>
                  <span>${DONATE_MAX_AMOUNT}</span>
                </div>
              </div>
            </div>

            {validationHint && (
              <p
                className="donate-validation-hint"
                role="status"
                data-testid="donate-validation-hint"
              >
                {validationHint}
              </p>
            )}
          </div>

          <div className="donate-actions">
            {actionItems.map((item) => (
              <div key={item.id} className="donate-action-row">
                <button
                  type="button"
                  className={`donate-action-btn ${item.className}`}
                  onClick={() => handleOpenProvider(item.id)}
                  data-testid={item.testId}
                >
                  <span className="donate-action-main">
                    {item.icon}
                    <span>{item.label}</span>
                  </span>
                  <span className="donate-action-meta">
                    <span>{item.meta}</span>
                    <ExternalLink size={12} />
                  </span>
                </button>
                <button
                  type="button"
                  className={`donate-copy-btn${copiedProvider === item.id ? ' is-copied' : ''}`}
                  onClick={() => handleCopyLink(item.id)}
                  aria-label={item.copyAria}
                  title={copiedProvider === item.id ? t('common.copied') : item.copyAria}
                  data-testid={item.copyTestId}
                >
                  {copiedProvider === item.id ? <Check size={14} /> : <Copy size={14} />}
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>
      )}
      </div>

      {/* Shell Footer Strip */}
      <div className="donate-footer">
        {activeTab === 'subscription' ? (
          <span className="donate-footer-note">
            {t('support.footerSub')}
          </span>
        ) : openedProvider ? (
          <span className="donate-thank-you" role="status" data-testid="donate-thank-you">
            <Check size={13} />
            <span>
              {t('support.thankYou', { provider: getProviderLabel(openedProvider) })}
            </span>
          </span>
        ) : copiedProvider ? (
          <span className="donate-thank-you" role="status" data-testid="donate-copied-status">
            <Check size={13} />
            <span>
              {t('support.copiedLink', { provider: getProviderLabel(copiedProvider, amount) })}
            </span>
          </span>
        ) : (
          <span className="donate-footer-note">
            {t('support.footerDonate', { min: DONATE_MIN_AMOUNT, max: DONATE_MAX_AMOUNT })}
          </span>
        )}
      </div>
    </div>,
    document.body
  )
}

export const DonateModal = LuminaSupportModal
export default React.memo(LuminaSupportModal)
