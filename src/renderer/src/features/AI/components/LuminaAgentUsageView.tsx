/**
 * LuminaAgentUsageView.tsx
 *
 * Full-width inline Usage & Analytics view rendered strictly inside the agent
 * panel (works identically whether docked left, docked right, or in modal mode).
 * Never overflows off-screen or collides with the header or composer.
 */
import React, { useEffect, useMemo, useState } from 'react'
import { Activity, ArrowLeft, Check, Download, RotateCcw, Settings } from 'lucide-react'
import { useAIStore } from '../tools/lumina'
import { useI18n } from '../../../core/i18n'
import {
  formatAnalyticsCost,
  formatAnalyticsTime
} from './LuminaAnalyticsDropdown'
import {
  maybeAutoResetMonthlyPremiumUsage,
  usePremiumUsageStatus
} from '../utils/usageSubscription'

export interface LuminaAgentUsageViewProps {
  onClose: () => void
}

export const LuminaAgentUsageView: React.FC<LuminaAgentUsageViewProps> = React.memo(
  ({ onClose }) => {
    const { t } = useI18n()
    const { aiUsageStats, resetAIUsage } = useAIStore()
    const { status, isPremium, resetDateLabel } = usePremiumUsageStatus()

    const [confirmReset, setConfirmReset] = useState(false)
    const [copiedReport, setCopiedReport] = useState(false)

    useEffect(() => {
      maybeAutoResetMonthlyPremiumUsage(status, resetAIUsage)
    }, [status, resetAIUsage])

    useEffect(() => {
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          onClose()
        }
      }
      document.addEventListener('keydown', onKeyDown, true)
      return () => document.removeEventListener('keydown', onKeyDown, true)
    }, [onClose])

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

    const avgTokensPerPrompt = useMemo(() => {
      if (!stats.totalPrompts || !stats.totalTokens) return 0
      return Math.round(stats.totalTokens / stats.totalPrompts)
    }, [stats.totalPrompts, stats.totalTokens])

    const avgCostPerPrompt = useMemo(() => {
      if (!stats.totalPrompts || !stats.totalCostUSD) return 0
      return stats.totalCostUSD / stats.totalPrompts
    }, [stats.totalPrompts, stats.totalCostUSD])

    const handleExport = () => {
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
          avgLatency,
          avgTokensPerPrompt,
          avgCostPerPrompt
        }
      }
      navigator.clipboard?.writeText(JSON.stringify(report, null, 2))
      setCopiedReport(true)
      setTimeout(() => setCopiedReport(false), 2000)
    }

    const handleReset = () => {
      if (isPremium) return
      if (!confirmReset) {
        setConfirmReset(true)
        setTimeout(() => setConfirmReset(false), 3000)
        return
      }
      resetAIUsage()
      setConfirmReset(false)
    }

    const handleOpenSettings = () => {
      onClose()
      window.dispatchEvent(new CustomEvent('open-ai-settings', { detail: { section: 'usage' } }))
    }

    return (
      <div
        className="lumina-agent-usage-view seamless-scrollbar"
        role="region"
        aria-label={t('analytics.title')}
      >
        <div className="lumina-agent-usage-view-head">
          <button
            type="button"
            className="lumina-agent-usage-back-btn"
            onClick={onClose}
            aria-label={t('common.back')}
          >
            <ArrowLeft size={14} />
            <span>{t('common.back')}</span>
          </button>

          <div className="lumina-agent-usage-view-title">
            <Activity size={13} className="analytics-header-icon" />
            <span>{t('analytics.title')}</span>
          </div>
        </div>

        <p className="lumina-agent-usage-view-hint">{t('analytics.settingsSubtitle')}</p>

        <div className="analytics-metrics-grid">
          <div className="analytics-metric-card">
            <span className="analytics-metric-label">{t('analytics.totalTokens')}</span>
            <span className="analytics-metric-value">{stats.totalTokens.toLocaleString()}</span>
          </div>
          <div className="analytics-metric-card">
            <span className="analytics-metric-label">{t('analytics.prompts')}</span>
            <span className="analytics-metric-value">{stats.totalPrompts.toLocaleString()}</span>
          </div>
          <div className="analytics-metric-card">
            <span className="analytics-metric-label">{t('analytics.avgLatency')}</span>
            <span className="analytics-metric-value">{avgLatency}</span>
          </div>
          <div className="analytics-metric-card">
            <span className="analytics-metric-label">{t('analytics.estCost')}</span>
            <span className="analytics-metric-value">{formatAnalyticsCost(stats.totalCostUSD)}</span>
          </div>
        </div>

        <div className="lumina-agent-usage-breakdown">
          <div className="analytics-bar-labels">
            <span>
              {t('analytics.promptShare')}: {stats.promptTokens.toLocaleString()} ({promptPct}%)
            </span>
            <span>
              {t('analytics.completionShare')}: {stats.completionTokens.toLocaleString()} ({completionPct}%)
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

          <div className="lumina-agent-usage-detail-list">
            <div className="lumina-agent-usage-detail-row">
              <span>{t('analytics.avgTokensPerPrompt')}</span>
              <strong>{avgTokensPerPrompt.toLocaleString()}</strong>
            </div>
            <div className="lumina-agent-usage-detail-row">
              <span>{t('analytics.avgCostPerPrompt')}</span>
              <strong>{formatAnalyticsCost(avgCostPerPrompt)}</strong>
            </div>
            <div className="lumina-agent-usage-detail-row">
              <span>{t('analytics.totalTime')}</span>
              <strong>{formatAnalyticsTime(stats.totalTimeMs)}</strong>
            </div>
          </div>
        </div>

        {isPremium && (
          <div className="analytics-auto-reset-note">
            {resetDateLabel
              ? t('analytics.autoResetOnDate', { date: resetDateLabel })
              : t('analytics.autoResetMonthly')}
          </div>
        )}

        <div className="lumina-agent-usage-view-actions">
          <button
            type="button"
            className="analytics-action-btn"
            onClick={handleExport}
            title={t('analytics.exportTooltip')}
          >
            {copiedReport ? <Check size={12} color="#22c55e" /> : <Download size={12} />}
            <span>{copiedReport ? t('common.copied') : t('analytics.exportJson')}</span>
          </button>

          {!isPremium && (
            <button
              type="button"
              className={`analytics-action-btn ${confirmReset ? 'confirm-reset' : ''}`}
              onClick={handleReset}
              title={t('analytics.resetTooltip')}
            >
              <RotateCcw size={12} />
              <span>{confirmReset ? t('analytics.confirmReset') : t('analytics.reset')}</span>
            </button>
          )}

          <button
            type="button"
            className="analytics-action-btn analytics-settings-btn"
            onClick={handleOpenSettings}
          >
            <Settings size={12} />
            <span>{t('analytics.settings')}</span>
          </button>
        </div>
      </div>
    )
  }
)

LuminaAgentUsageView.displayName = 'LuminaAgentUsageView'

export default LuminaAgentUsageView
