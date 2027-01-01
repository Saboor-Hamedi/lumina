import React, { useState, useMemo, useEffect, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import {
  RotateCcw,
  Download,
  Check,
  Activity,
  Settings,
  X
} from 'lucide-react'
import { useAIStore } from '../tools/lumina'
import { useI18n } from '../../../core/i18n'
import ToolTip from '../../../components/atoms/ToolTip'
import {
  maybeAutoResetMonthlyPremiumUsage,
  usePremiumUsageStatus
} from '../utils/usageSubscription'

export function formatAnalyticsTime(ms: number = 0): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0.0s'
  if (ms < 1000) return `${Math.round(ms)}ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`
  const mins = Math.floor(ms / 60_000)
  const secs = Math.round((ms % 60_000) / 1000)
  return `${mins}m ${secs}s`
}

export function formatAnalyticsCost(usd: number = 0): string {
  if (!Number.isFinite(usd) || usd <= 0) return '$0.0000'
  if (usd < 0.0001) return '< $0.0001'
  return `$${usd.toFixed(4)}`
}

export interface LuminaAnalyticsDropdownProps {
  onClose: () => void
  anchorRef?: React.RefObject<HTMLElement | null>
  placement?: 'bottom-end' | 'top-start'
}

export const LuminaAnalyticsDropdown: React.FC<LuminaAnalyticsDropdownProps> = ({
  onClose,
  anchorRef,
  placement = 'bottom-end'
}) => {
  const { t } = useI18n()
  const dropdownRef = useRef<HTMLDivElement | null>(null)
  const { aiUsageStats, resetAIUsage } = useAIStore()
  const { status, isPremium, resetDateLabel } = usePremiumUsageStatus()

  const [confirmReset, setConfirmReset] = useState<boolean>(false)
  const [copiedReport, setCopiedReport] = useState<boolean>(false)
  const [coords, setCoords] = useState<{ top?: number; bottom?: number; left: number }>({
    top: 44,
    left: 12
  })

  useEffect(() => {
    maybeAutoResetMonthlyPremiumUsage(status, resetAIUsage)
  }, [status, resetAIUsage])

  const stats = aiUsageStats || {
    totalTokens: 0,
    promptTokens: 0,
    completionTokens: 0,
    totalTimeMs: 0,
    totalCostUSD: 0,
    totalPrompts: 0
  }

  const promptPct = useMemo(() => {
    if (!stats.totalTokens) return 0
    return Math.round((stats.promptTokens / stats.totalTokens) * 100)
  }, [stats.promptTokens, stats.totalTokens])

  const completionPct = stats.totalTokens > 0 ? 100 - promptPct : 0

  const avgLatency = useMemo(() => {
    if (!stats.totalPrompts || !stats.totalTimeMs) return '0.0s'
    return formatAnalyticsTime(stats.totalTimeMs / stats.totalPrompts)
  }, [stats.totalPrompts, stats.totalTimeMs])

  useLayoutEffect(() => {
    const updatePosition = () => {
      const vw = document.documentElement.clientWidth || window.innerWidth
      const vh = document.documentElement.clientHeight || window.innerHeight
      const menuW = dropdownRef.current?.offsetWidth || 304
      const menuH = dropdownRef.current?.offsetHeight || 256
      const margin = 8
      const anchor = anchorRef?.current

      if (anchor) {
        const rect = anchor.getBoundingClientRect()
        if (placement === 'top-start') {
          const left = Math.max(margin, Math.min(rect.left, vw - menuW - margin))
          const bottom = Math.max(margin, Math.min(vh - rect.top + 6, vh - menuH - margin))
          setCoords({ bottom: Math.round(bottom), left: Math.round(left) })
          return
        }
        const left = Math.max(margin, Math.min(rect.right - menuW, vw - menuW - margin))
        const preferredTop = rect.bottom + 6
        const top =
          preferredTop + menuH > vh - margin
            ? Math.max(margin, rect.top - menuH - 6)
            : Math.max(margin, preferredTop)
        setCoords({ top: Math.round(top), left: Math.round(left) })
        return
      }

      setCoords({ top: 48, left: Math.max(margin, vw - menuW - 12) })
    }

    updatePosition()
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    return () => {
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
    }
  }, [anchorRef, placement])

  // Close when clicking outside or pressing Escape
  useEffect(() => {
    const handleOutsideClick = (e: PointerEvent) => {
      const target = e.target as Node | null
      if (!target) return
      if (dropdownRef.current?.contains(target)) return
      if (anchorRef?.current?.contains(target)) return
      onClose()
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('pointerdown', handleOutsideClick, true)
    document.addEventListener('keydown', handleKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', handleOutsideClick, true)
      document.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [anchorRef, onClose])

  const handleReset = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (isPremium) return
    if (!confirmReset) {
      setConfirmReset(true)
      setTimeout(() => setConfirmReset(false), 3000)
      return
    }
    resetAIUsage()
    setConfirmReset(false)
  }

  const handleExport = (e: React.MouseEvent) => {
    e.stopPropagation()
    const report = {
      app: 'Brinsharp AI Telemetry',
      timestamp: new Date().toISOString(),
      metrics: {
        totalTokens: stats.totalTokens,
        promptTokens: stats.promptTokens,
        completionTokens: stats.completionTokens,
        totalPrompts: stats.totalPrompts,
        totalTimeMs: stats.totalTimeMs,
        totalCostUSD: stats.totalCostUSD,
        avgLatency
      }
    }
    navigator.clipboard?.writeText(JSON.stringify(report, null, 2))
    setCopiedReport(true)
    setTimeout(() => setCopiedReport(false), 2000)
  }

  const handleOpenSettings = (e: React.MouseEvent) => {
    e.stopPropagation()
    onClose()
    window.dispatchEvent(new CustomEvent('open-ai-settings', { detail: { section: 'usage' } }))
  }

  if (typeof document === 'undefined') return null

  return createPortal(
    <div
      ref={dropdownRef}
      className="lumina-analytics-dropdown"
      role="dialog"
      aria-label={t('analytics.title')}
      style={{
        left: `${coords.left}px`,
        ...(coords.bottom !== undefined ? { bottom: `${coords.bottom}px` } : { top: `${coords.top}px` })
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="analytics-dropdown-header">
        <div className="analytics-header-left">
          <Activity size={13} className="analytics-header-icon" />
          <span className="analytics-header-title">{t('analytics.title')}</span>
        </div>
        <div className="analytics-header-actions">
          <ToolTip text={t('analytics.openSettingsTooltip')} position="bottom">
            <button
              type="button"
              className="analytics-close-btn"
              onClick={handleOpenSettings}
              aria-label={t('analytics.openSettings')}
            >
              <Settings size={12} />
            </button>
          </ToolTip>
          <button
            type="button"
            className="analytics-close-btn"
            onClick={onClose}
            aria-label={t('common.close')}
          >
            <X size={12} />
          </button>
        </div>
      </div>

      <div className="analytics-metrics-grid">
        <div className="analytics-metric-card">
          <span className="analytics-metric-label">{t('analytics.totalTokens')}</span>
          <span className="analytics-metric-value">{stats.totalTokens.toLocaleString()}</span>
        </div>

        <div className="analytics-metric-card">
          <span className="analytics-metric-label">{t('analytics.avgLatency')}</span>
          <span className="analytics-metric-value">{avgLatency}</span>
        </div>

        <div className="analytics-metric-card">
          <span className="analytics-metric-label">{t('analytics.estCost')}</span>
          <span className="analytics-metric-value">{formatAnalyticsCost(stats.totalCostUSD)}</span>
        </div>

        <div className="analytics-metric-card">
          <span className="analytics-metric-label">{t('analytics.prompts')}</span>
          <span className="analytics-metric-value">{stats.totalPrompts.toLocaleString()}</span>
        </div>
      </div>

      <div className="analytics-bar-section">
        <div className="analytics-bar-labels">
          <span>
            {t('analytics.promptShare')}: {promptPct}%
          </span>
          <span>
            {t('analytics.completionShare')}: {completionPct}%
          </span>
        </div>
        <div className="analytics-progress-bar">
          {stats.totalTokens > 0 && (
            <>
              <div className="analytics-progress-prompt" style={{ width: `${promptPct}%` }} />
              <div className="analytics-progress-completion" style={{ width: `${completionPct}%` }} />
            </>
          )}
        </div>
      </div>

      {isPremium && (
        <div className="analytics-auto-reset-note">
          {resetDateLabel
            ? t('analytics.autoResetOnDate', { date: resetDateLabel })
            : t('analytics.autoResetMonthly')}
        </div>
      )}

      <div className="analytics-dropdown-footer">
        <div className="analytics-footer-left">
          <button
            type="button"
            className="analytics-action-btn"
            onClick={handleExport}
            title={t('analytics.exportTooltip')}
          >
            {copiedReport ? <Check size={11} color="#22c55e" /> : <Download size={11} />}
            <span>{copiedReport ? t('common.copied') : t('analytics.exportJson')}</span>
          </button>

          {!isPremium && (
            <button
              type="button"
              className={`analytics-action-btn ${confirmReset ? 'confirm-reset' : ''}`}
              onClick={handleReset}
              title={t('analytics.resetTooltip')}
            >
              <RotateCcw size={11} />
              <span>{confirmReset ? t('analytics.confirmReset') : t('analytics.reset')}</span>
            </button>
          )}
        </div>

        <button
          type="button"
          className="analytics-action-btn analytics-settings-btn"
          onClick={handleOpenSettings}
        >
          <Settings size={11} />
          <span>{t('analytics.settings')}</span>
        </button>
      </div>
    </div>,
    document.body
  )
}

export default LuminaAnalyticsDropdown
