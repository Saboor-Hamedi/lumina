import React, { useCallback, useEffect, useState } from 'react'
import { Sparkles } from 'lucide-react'
import ToolTip from '../../components/atoms/ToolTip'
import LuminaSupportModal from '../support/LuminaSupportModal'
import { useI18n } from '../../core/i18n'
import {
  computeLuminaPercentRemaining,
  fetchLuminaProStatus,
  getCachedLuminaProStatus,
  getDisplayPlanLabel,
  LUMINA_PRO_QUOTA_EVENT,
  LUMINA_PRO_STATUS_EVENT,
  type LuminaProStatus
} from '../../core/luminaProClient'

/**
 * Compact clickable footer indicator (`Guest` / `Free` / `Pro`).
 * Never exposes internal admin labels; clicking opens the Support & Subscription
 * modal directly on the Subscription tab (with progress bar, percent, Polar checkout,
 * and email sign-in / logout).
 */
const StatusBarPlanButton: React.FC = () => {
  const { t } = useI18n()
  const [status, setStatus] = useState<LuminaProStatus | null>(() => getCachedLuminaProStatus())
  const [isOpen, setIsOpen] = useState(false)

  useEffect(() => {
    let active = true

    const refresh = () => {
      void fetchLuminaProStatus()
        .then((next) => {
          if (active) setStatus(next)
        })
        .catch(() => {
          // Stay silent in footer if offline or temporarily unreachable
        })
    }

    // Slight delay so initial editor paint stays instant
    const timer = setTimeout(refresh, 600)

    const onStatusUpdate = (e: Event) => {
      const detail = (e as CustomEvent<LuminaProStatus | null>)?.detail
      if (detail) {
        setStatus(detail)
      } else {
        refresh()
      }
    }

    const onQuotaEvent = () => refresh()
    const onOpenSubscription = () => setIsOpen(true)

    window.addEventListener(LUMINA_PRO_STATUS_EVENT, onStatusUpdate)
    window.addEventListener(LUMINA_PRO_QUOTA_EVENT, onQuotaEvent)
    window.addEventListener('open-lumina-subscription', onOpenSubscription)
    window.addEventListener('online', refresh)

    return () => {
      active = false
      clearTimeout(timer)
      window.removeEventListener(LUMINA_PRO_STATUS_EVENT, onStatusUpdate)
      window.removeEventListener(LUMINA_PRO_QUOTA_EVENT, onQuotaEvent)
      window.removeEventListener('open-lumina-subscription', onOpenSubscription)
      window.removeEventListener('online', refresh)
    }
  }, [])

  const handleOpen = useCallback((e: React.MouseEvent) => {
    e.stopPropagation()
    setIsOpen((prev) => !prev)
  }, [])

  const handleClose = useCallback(() => {
    setIsOpen(false)
  }, [])

  const label = getDisplayPlanLabel(status)
  const pct = computeLuminaPercentRemaining(status)
  const isPro = label === 'Pro'
  const tooltipText = status
    ? t('statusbar.planTooltip', { plan: label, pct })
    : t('statusbar.planTooltipDefault')

  return (
    <>
      <ToolTip text={tooltipText} position="top">
        <button
          type="button"
          className={`status-bar-btn${isOpen ? ' active' : ''}`}
          onClick={handleOpen}
          data-testid="status-bar-plan-btn"
          aria-haspopup="dialog"
          aria-expanded={isOpen}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            color: isPro ? '#22c55e' : undefined
          }}
        >
          <Sparkles size={11} />
          <span>{label}</span>
        </button>
      </ToolTip>

      <LuminaSupportModal isOpen={isOpen} onClose={handleClose} initialTab="subscription" />
    </>
  )
}

export default React.memo(StatusBarPlanButton)
