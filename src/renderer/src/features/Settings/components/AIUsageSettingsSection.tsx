import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Activity, Check, Download, RotateCcw } from 'lucide-react'
import { useAIStore } from '../../AI/tools/lumina'
import { useI18n } from '../../../core/i18n'
import {
  formatAnalyticsCost,
  formatAnalyticsTime
} from '../../AI/components/LuminaAnalyticsDropdown'
import {
  maybeAutoResetMonthlyPremiumUsage,
  usePremiumUsageStatus
} from '../../AI/utils/usageSubscription'
import './aiUsageSettings.css'

export const AIUsageSettingsSection: React.FC = React.memo(() => {
  const { t } = useI18n()
  const sectionRef = useRef<HTMLElement | null>(null)
  const { aiUsageStats, resetAIUsage } = useAIStore()
  const { status, isPremium, resetDateLabel } = usePremiumUsageStatus()

  const [confirmReset, setConfirmReset] = useState(false)
  const [copiedReport, setCopiedReport] = useState(false)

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

  const avgTokensPerPrompt = useMemo(() => {
    if (!stats.totalPrompts || !stats.totalTokens) return 0
    return Math.round(stats.totalTokens / stats.totalPrompts)
  }, [stats.totalPrompts, stats.totalTokens])

  const avgCostPerPrompt = useMemo(() => {
    if (!stats.totalPrompts || !stats.totalCostUSD) return 0
    return stats.totalCostUSD / stats.totalPrompts
  }, [stats.totalPrompts, stats.totalCostUSD])

  useEffect(() => {
    const scrollIfRequested = (event: Event) => {
      const detail = (event as CustomEvent<{ section?: string }>).detail
      if (detail?.section === 'usage') {
        requestAnimationFrame(() => {
          sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        })
      }
    }
    window.addEventListener('open-ai-settings', scrollIfRequested)
    return () => window.removeEventListener('open-ai-settings', scrollIfRequested)
  }, [])

  useEffect(() => {
    if (
      typeof window !== 'undefined' &&
      (window as any).__luminaPendingAISettingsSection === 'usage'
    ) {
      ;(window as any).__luminaPendingAISettingsSection = null
      requestAnimationFrame(() => {
        sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      })
    }
  }, [])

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

  return (
    <section
      ref={sectionRef}
      id="settings-ai-usage"
      className="ai-usage-settings-section"
      style={{ marginTop: '32px' }}
    >
      <div className="ai-usage-settings-head">
        <div className="ai-usage-settings-title-wrap">
          <Activity size={14} className="ai-usage-settings-icon" />
          <h3>{t('analytics.title')}</h3>
        </div>
      </div>
      <p className="ai-usage-settings-hint">{t('analytics.settingsSubtitle')}</p>

      <div className="ai-usage-kpi-grid">
        <div className="ai-usage-kpi-card">
          <span className="ai-usage-kpi-label">{t('analytics.totalTokens')}</span>
          <span className="ai-usage-kpi-value">{stats.totalTokens.toLocaleString()}</span>
        </div>
        <div className="ai-usage-kpi-card">
          <span className="ai-usage-kpi-label">{t('analytics.prompts')}</span>
          <span className="ai-usage-kpi-value">{stats.totalPrompts.toLocaleString()}</span>
        </div>
        <div className="ai-usage-kpi-card">
          <span className="ai-usage-kpi-label">{t('analytics.avgLatency')}</span>
          <span className="ai-usage-kpi-value">{avgLatency}</span>
        </div>
        <div className="ai-usage-kpi-card">
          <span className="ai-usage-kpi-label">{t('analytics.estCost')}</span>
          <span className="ai-usage-kpi-value">{formatAnalyticsCost(stats.totalCostUSD)}</span>
        </div>
      </div>

      <div className="ai-usage-breakdown-card">
        <div className="ai-usage-bar-labels">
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

        <div className="ai-usage-detail-grid">
          <div className="ai-usage-detail-row">
            <span>{t('analytics.avgTokensPerPrompt')}</span>
            <strong>{avgTokensPerPrompt.toLocaleString()}</strong>
          </div>
          <div className="ai-usage-detail-row">
            <span>{t('analytics.avgCostPerPrompt')}</span>
            <strong>{formatAnalyticsCost(avgCostPerPrompt)}</strong>
          </div>
          <div className="ai-usage-detail-row">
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

      <div className="ai-usage-actions-row">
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
      </div>
    </section>
  )
})

AIUsageSettingsSection.displayName = 'AIUsageSettingsSection'

export default AIUsageSettingsSection
