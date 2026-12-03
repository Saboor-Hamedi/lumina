import React, { useMemo, useState } from 'react'
import {
  Check,
  Circle,
  Loader2,
  AlertCircle,
  ChevronDown,
  ChevronRight,
  ListChecks,
  Play
} from 'lucide-react'
import {
  normalizePlanState,
  getPlanProgress,
  buildPlanContinuationPrompt,
  type LuminaPlanState
} from '../tools/updatePlan'
import { LuminaFolderTree } from './luminaFolderTree'
import '../css/planBadge.css'

export interface LuminaPlanBadgeProps {
  content: string
  isStreaming?: boolean
}

function parsePlanContent(raw: string): LuminaPlanState | null {
  const trimmed = (raw || '').trim()
  if (!trimmed) return null
  try {
    const parsed = JSON.parse(trimmed)
    return normalizePlanState(parsed)
  } catch {
    return null
  }
}

export const LuminaPlanBadge: React.FC<LuminaPlanBadgeProps> = React.memo(
  ({ content, isStreaming = false }) => {
    const plan = useMemo(() => parsePlanContent(content), [content])
    const [isExpanded, setIsExpanded] = useState(true)
    const [isResuming, setIsResuming] = useState(false)

    if (!plan) return null

    const progress = getPlanProgress(plan)
    const pct = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0
    const isPausedIncomplete = !isStreaming && !progress.isComplete
    const treeLineCount = plan.folderTree
      ? plan.folderTree.split('\n').filter((l) => l.trim()).length
      : 0

    const handleContinue = async (e: React.MouseEvent) => {
      e.stopPropagation()
      if (isResuming) return
      setIsResuming(true)
      try {
        const { useAIStore } = await import('../tools/lumina')
        const store = (useAIStore as any).getState()
        if (store?.isChatLoading) return
        const prompt = buildPlanContinuationPrompt(plan)
        await store?.sendChatMessage?.(prompt, [], 'Standard', [], {
          displayMessage: 'Continue'
        })
      } catch (err) {
        console.error('[LuminaPlanBadge] Failed to continue plan:', err)
      } finally {
        setIsResuming(false)
      }
    }

    return (
      <div
        className={`lumina-plan-card ${progress.isComplete ? 'is-complete' : ''} ${
          isPausedIncomplete ? 'is-paused' : ''
        }`}
      >
        <div
          className="lumina-plan-header"
          onClick={() => setIsExpanded((prev) => !prev)}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              setIsExpanded((prev) => !prev)
            }
          }}
        >
          <div className="lumina-plan-title-group">
            <span className="lumina-plan-header-icon">
              {progress.isComplete ? (
                <Check size={13} strokeWidth={2.5} />
              ) : isPausedIncomplete ? (
                <AlertCircle size={13} />
              ) : (
                <ListChecks size={13} />
              )}
            </span>
            <span className="lumina-plan-title">{plan.title}</span>
          </div>

          <div className="lumina-plan-header-right">
            <span className="lumina-plan-counter">
              {progress.done}/{progress.total}
            </span>
            <span className="lumina-plan-chevron">
              {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            </span>
          </div>
        </div>

        <div className="lumina-plan-progress-track" aria-hidden="true">
          <div className="lumina-plan-progress-fill" style={{ width: `${pct}%` }} />
        </div>

        {isExpanded && (
          <div className="lumina-plan-body">
            {plan.folderTree && (
              <div className="lumina-plan-tree-wrap">
                <LuminaFolderTree
                  content={plan.folderTree}
                  title="Planned Folder Structure"
                  defaultExpanded={treeLineCount <= 14}
                />
              </div>
            )}

            <ul className="lumina-plan-steps">
              {plan.steps.map((step) => {
                const effectiveStatus =
                  !isStreaming && step.status === 'in_progress' ? 'pending' : step.status
                return (
                  <li
                    key={step.id}
                    className={`lumina-plan-step is-${effectiveStatus}`}
                  >
                    <span className="lumina-plan-step-icon" aria-hidden="true">
                      {effectiveStatus === 'done' ? (
                        <Check size={11} strokeWidth={2.75} />
                      ) : effectiveStatus === 'in_progress' ? (
                        <Loader2 size={12} className="lumina-plan-spin" />
                      ) : effectiveStatus === 'failed' ? (
                        <AlertCircle size={12} />
                      ) : (
                        <Circle size={11} />
                      )}
                    </span>
                    <div className="lumina-plan-step-content">
                      <span className="lumina-plan-step-title">{step.title}</span>
                      {step.detail && (
                        <span className="lumina-plan-step-detail">{step.detail}</span>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>

            {plan.note && <div className="lumina-plan-note">{plan.note}</div>}

            {isPausedIncomplete && (
              <div className="lumina-plan-resume-bar">
                <span className="lumina-plan-resume-text">
                  {progress.failed > 0
                    ? `Paused · ${progress.failed} failed, ${progress.remaining} left`
                    : `Paused · ${progress.remaining} ${
                        progress.remaining === 1 ? 'step' : 'steps'
                      } remaining`}
                </span>
                <button
                  type="button"
                  className="lumina-plan-continue-btn"
                  onClick={handleContinue}
                  disabled={isResuming}
                >
                  {isResuming ? (
                    <Loader2 size={11} className="lumina-plan-spin" />
                  ) : (
                    <Play size={11} fill="currentColor" />
                  )}
                  <span>{isResuming ? 'Resuming...' : 'Continue'}</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    )
  }
)

LuminaPlanBadge.displayName = 'LuminaPlanBadge'
export default LuminaPlanBadge
