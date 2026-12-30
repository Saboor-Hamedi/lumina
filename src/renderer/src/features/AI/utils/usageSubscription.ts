/**
 * usageSubscription.ts
 *
 * Safe, zero-error helpers for Premium vs. non-Premium usage behavior.
 * - Detects Pro/Enterprise/Unlimited/Admin plans from cached Lumina Pro status
 *   (backed by Supabase + Polar.sh).
 * - Automatically rolls over local usage counters once per billing month for
 *   Premium users, never throwing when offline or unconfigured.
 * - Never touches or hides the manual Reset action for non-Premium users.
 */
import { useEffect, useState } from 'react'
import {
  getCachedLuminaProStatus,
  LUMINA_PRO_STATUS_EVENT,
  type LuminaProStatus
} from '../../../core/luminaProClient'

const LAST_RESET_PERIOD_KEY = 'lumina_ai_usage_reset_period'

export function isPremiumUsagePlan(status: LuminaProStatus | null | undefined): boolean {
  if (!status) return false
  return Boolean(
    status.tier === 'pro' ||
      status.tier === 'enterprise' ||
      status.isUnlimited ||
      status.isAdmin
  )
}

function getCurrentPeriodKey(status: LuminaProStatus | null | undefined): string {
  if (status?.currentPeriodEnd && typeof status.currentPeriodEnd === 'string') {
    const d = new Date(status.currentPeriodEnd)
    if (!Number.isNaN(d.getTime())) {
      return `period:${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
    }
  }
  const now = new Date()
  return `month:${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`
}

/**
 * Silently checks whether a Premium user has entered a new billing month and
 * resets local counters if so. Never throws and never affects non-Premium users.
 */
export function maybeAutoResetMonthlyPremiumUsage(
  status: LuminaProStatus | null | undefined,
  resetFn: () => void
): boolean {
  try {
    if (!isPremiumUsagePlan(status)) return false
    if (typeof window === 'undefined' || !window.localStorage) return false
    const currentKey = getCurrentPeriodKey(status)
    const lastKey = window.localStorage.getItem(LAST_RESET_PERIOD_KEY)
    if (!lastKey) {
      window.localStorage.setItem(LAST_RESET_PERIOD_KEY, currentKey)
      return false
    }
    if (lastKey !== currentKey) {
      resetFn()
      window.localStorage.setItem(LAST_RESET_PERIOD_KEY, currentKey)
      return true
    }
  } catch {
    // Never disrupt UI if storage or status is unavailable
  }
  return false
}

export function getUsageResetDateLabel(status: LuminaProStatus | null | undefined): string | null {
  try {
    if (!status?.currentPeriodEnd) return null
    const d = new Date(status.currentPeriodEnd)
    if (Number.isNaN(d.getTime())) return null
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  } catch {
    return null
  }
}

export function usePremiumUsageStatus(): {
  status: LuminaProStatus | null
  isPremium: boolean
  resetDateLabel: string | null
} {
  const [status, setStatus] = useState<LuminaProStatus | null>(() => {
    try {
      return getCachedLuminaProStatus()
    } catch {
      return null
    }
  })

  useEffect(() => {
    const onStatusUpdate = (e: Event) => {
      try {
        const next = (e as CustomEvent<LuminaProStatus | null>).detail ?? getCachedLuminaProStatus()
        setStatus(next)
      } catch {
        // ignore errors safely
      }
    }
    window.addEventListener(LUMINA_PRO_STATUS_EVENT, onStatusUpdate)
    return () => window.removeEventListener(LUMINA_PRO_STATUS_EVENT, onStatusUpdate)
  }, [])

  return {
    status,
    isPremium: isPremiumUsagePlan(status),
    resetDateLabel: getUsageResetDateLabel(status)
  }
}
