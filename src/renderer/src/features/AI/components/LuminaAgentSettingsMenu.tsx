/**
 * LuminaAgentSettingsMenu.tsx
 *
 * Subtle top-right Settings menu for the Lumina AI Agent header.
 * Consolidates New Chat, Models & API Keys, Usage & Analytics (as an inline
 * submenu so it never drops over the composer), Clear Messages, and Delete Session.
 */
import React, { useState, useRef, useMemo, useEffect } from 'react'
import {
  Settings,
  Plus,
  KeyRound,
  BarChart3,
  Eraser,
  Trash2,
  ChevronRight,
  ChevronLeft,
  Download,
  Check,
  RotateCcw
} from 'lucide-react'
import ToolTip from '../../../components/atoms/ToolTip'
import { Popover } from '../../../ui'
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

export interface LuminaAgentSettingsMenuProps {
  hasMessages: boolean
  activeSessionId: string | null
  isWorkbenchOpen: boolean
  onNewChat: () => void
  onToggleAnalytics: () => void
  onClearMessages: () => void
  onDeleteSession: () => void
}

export const LuminaAgentSettingsMenu: React.FC<LuminaAgentSettingsMenuProps> = React.memo(
  ({
    hasMessages,
    activeSessionId,
    isWorkbenchOpen,
    onNewChat,
    onToggleAnalytics,
    onClearMessages,
    onDeleteSession
  }) => {
    const { t } = useI18n()
    const [isOpen, setIsOpen] = useState(false)
    const [view, setView] = useState<'main' | 'usage'>('main')
    const [confirmReset, setConfirmReset] = useState(false)
    const [copiedReport, setCopiedReport] = useState(false)
    const anchorRef = useRef<HTMLDivElement | null>(null)

    const { aiUsageStats, resetAIUsage } = useAIStore()
    const { status, isPremium, resetDateLabel } = usePremiumUsageStatus()

    const stats = aiUsageStats || {
      totalTokens: 0,
      promptTokens: 0,
      completionTokens: 0,
      totalTimeMs: 0,
      totalCostUSD: 0,
      totalPrompts: 0
    }

    useEffect(() => {
      maybeAutoResetMonthlyPremiumUsage(status, resetAIUsage)
    }, [status, resetAIUsage])

    useEffect(() => {
      if (!isOpen) {
        setView('main')
        setConfirmReset(false)
      }
    }, [isOpen])

    // Sync external toggle requests straight into the submenu
    useEffect(() => {
      if (isWorkbenchOpen) {
        setIsOpen(true)
        setView('usage')
      }
    }, [isWorkbenchOpen])

    const promptPct = useMemo(() => {
      if (!stats.totalTokens) return 0
      return Math.round((stats.promptTokens / stats.totalTokens) * 100)
    }, [stats.promptTokens, stats.totalTokens])

    const completionPct = stats.totalTokens > 0 ? 100 - promptPct : 0

    const avgLatency = useMemo(() => {
      if (!stats.totalPrompts || !stats.totalTimeMs) return '0.0s'
      return formatAnalyticsTime(stats.totalTimeMs / stats.totalPrompts)
    }, [stats.totalPrompts, stats.totalTimeMs])

    const closeAll = () => {
      setIsOpen(false)
      setView('main')
      if (isWorkbenchOpen) onToggleAnalytics()
    }

    const openModelsAndKeys = (e: React.MouseEvent) => {
      e.stopPropagation()
      closeAll()
      window.dispatchEvent(new CustomEvent('open-ai-settings'))
    }

    const openUsageSettings = (e: React.MouseEvent) => {
      e.stopPropagation()
      closeAll()
      window.dispatchEvent(new CustomEvent('open-ai-settings', { detail: { section: 'usage' } }))
    }

    const handleExport = (e: React.MouseEvent) => {
      e.stopPropagation()
      const report = {
        app: 'Lumina AI Telemetry',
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

    return (
      <div ref={anchorRef} style={{ position: 'relative', display: 'inline-flex' }}>
        <ToolTip text="Agent Settings" position="bottom">
          <button
            type="button"
            className={`session-header-btn ${isOpen ? 'active' : ''}`}
            onClick={(e) => {
              e.stopPropagation()
              setIsOpen((prev) => {
                const next = !prev
                if (!next && isWorkbenchOpen) onToggleAnalytics()
                return next
              })
            }}
            aria-label="Agent Settings"
            aria-expanded={isOpen}
          >
            <Settings size={14} />
          </button>
        </ToolTip>

        <Popover
          isOpen={isOpen}
          onClose={closeAll}
          anchorRef={anchorRef}
          placement="bottom-end"
          className={`activity-bar-help-popover lumina-agent-settings-popover${view === 'usage' ? ' is-usage-submenu' : ''}`}
          role="menu"
        >
          {view === 'main' ? (
            <>
              <button
                type="button"
                role="menuitem"
                className="activity-bar-help-item"
                onClick={(e) => {
                  e.stopPropagation()
                  closeAll()
                  onNewChat()
                }}
              >
                <Plus size={13} />
                <span>New Chat</span>
              </button>

              <button
                type="button"
                role="menuitem"
                className="activity-bar-help-item"
                onClick={openModelsAndKeys}
              >
                <KeyRound size={13} />
                <span>Models &amp; API Keys</span>
              </button>

              <button
                type="button"
                role="menuitem"
                className="activity-bar-help-item lumina-agent-submenu-trigger"
                onClick={(e) => {
                  e.stopPropagation()
                  setView('usage')
                }}
              >
                <BarChart3 size={13} />
                <span style={{ flex: 1 }}>{t('analytics.title')}</span>
                <ChevronRight size={13} style={{ opacity: 0.65 }} />
              </button>

              {(hasMessages || activeSessionId) && (
                <div className="lumina-agent-settings-divider" role="separator" />
              )}

              {hasMessages && (
                <button
                  type="button"
                  role="menuitem"
                  className="activity-bar-help-item"
                  onClick={(e) => {
                    e.stopPropagation()
                    closeAll()
                    onClearMessages()
                  }}
                >
                  <Eraser size={13} />
                  <span>Clear Messages</span>
                </button>
              )}

              {activeSessionId && (
                <button
                  type="button"
                  role="menuitem"
                  className="activity-bar-help-item is-danger"
                  onClick={(e) => {
                    e.stopPropagation()
                    closeAll()
                    onDeleteSession()
                  }}
                >
                  <Trash2 size={13} />
                  <span>Delete Session</span>
                </button>
              )}
            </>
          ) : (
            <div className="lumina-agent-usage-submenu" onClick={(e) => e.stopPropagation()}>
              <div className="lumina-agent-usage-head">
                <button
                  type="button"
                  className="analytics-close-btn"
                  onClick={(e) => {
                    e.stopPropagation()
                    setView('main')
                  }}
                  aria-label={t('common.back')}
                >
                  <ChevronLeft size={14} />
                </button>
                <span className="analytics-header-title">{t('analytics.title')}</span>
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
                  onClick={openUsageSettings}
                >
                  <Settings size={11} />
                  <span>{t('analytics.settings')}</span>
                </button>
              </div>
            </div>
          )}
        </Popover>
      </div>
    )
  }
)
LuminaAgentSettingsMenu.displayName = 'LuminaAgentSettingsMenu'

export default LuminaAgentSettingsMenu
