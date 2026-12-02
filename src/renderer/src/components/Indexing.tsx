import React, { useState, useEffect } from 'react'
import { Check, X } from 'lucide-react'
import { PulseLoader } from './PulseLoader'
import { useSettingsStore } from '../core/store/SettingStore'
import '../core/notification/css/notification.css'

export interface IndexProgressStats {
  type?: string
  stage?: string
  progress?: number
  indexed?: number
  total?: number
  [key: string]: unknown
}

const Indexing: React.FC = () => {
  const notificationsEnabled = useSettingsStore((s) => s.settings.notificationsEnabled ?? true)
  const notifyOnWorkspaceEvents = useSettingsStore((s) => s.settings.notifyOnWorkspaceEvents ?? true)
  const notificationPosition = useSettingsStore((s) => s.settings.notificationPosition || 'bottom-center')
  const [stats, setStats] = useState<IndexProgressStats | null>(null)
  const [isVisible, setIsVisible] = useState<boolean>(false)

  useEffect(() => {
    if (!window.api?.onIndexProgress) return

    const unsubscribe = window.api.onIndexProgress((newStats: IndexProgressStats | null | undefined) => {
      // Ignore backup events — those are handled inline in the SettingDropdown
      if (newStats?.type === 'backup') return

      // Don't pop up the toast if the workspace is already up-to-date with 0 files to index
      if (newStats?.stage === 'up-to-date') {
        setIsVisible(false)
        setStats(null)
        return
      }

      // Only show when actual work begins (files found to process)
      if (newStats?.stage && ['starting', 'scanned', 'checking'].includes(newStats.stage)) {
        return
      }

      if (newStats) {
        setStats(newStats)
        setIsVisible(true)
      }
    })

    return () => {
      if (unsubscribe) unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (!stats || !isVisible) return

    const isComplete = (stats.progress ?? 0) >= 100 || stats.stage === 'completed'
    if (!isComplete) return

    const timer = setTimeout(() => {
      setIsVisible(false)
      setStats(null)
    }, 2500)

    return () => clearTimeout(timer)
  }, [stats, isVisible])

  if (!notificationsEnabled || !notifyOnWorkspaceEvents || !isVisible || !stats) return null

  const isComplete = (stats.progress ?? 0) >= 100 || stats.stage === 'completed'
  const safeProgress = Math.min(100, Math.max(0, stats.progress || 0))

  const handleClose = () => {
    setIsVisible(false)
    setStats(null)
  }

  return (
    <div
      className={`toast-notification toast-${isComplete ? 'success' : 'info'} toast-pos-${notificationPosition} indexing-toast ${isComplete ? 'complete' : ''}`}
      style={{ '--toast-duration': '2500ms' } as React.CSSProperties}
      role="status"
      aria-live="polite"
    >
      <span className="toast-status-icon" aria-hidden="true">
        {isComplete ? (
          <Check size={13} strokeWidth={2.75} />
        ) : (
          <PulseLoader size="xs" inline delayMs={0} message="" tone="current" />
        )}
      </span>

      <span className="toast-message" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
        <span>{isComplete ? 'Indexing complete' : 'Indexing…'}</span>
        <span
          style={{
            fontSize: '11px',
            color: 'var(--text-faint)',
            fontWeight: 400,
            fontVariantNumeric: 'tabular-nums'
          }}
        >
          {isComplete
            ? `Indexed ${stats.indexed || stats.total || 0} files.`
            : `Processed ${stats.indexed || 0} of ${stats.total || 0} files`}
        </span>
      </span>

      {!isComplete && (
        <span
          style={{
            fontSize: '11px',
            fontWeight: 600,
            color: 'var(--text-faint)',
            fontVariantNumeric: 'tabular-nums',
            flexShrink: 0
          }}
        >
          {Math.round(safeProgress)}%
        </span>
      )}

      <span className="toast-divider" aria-hidden="true" />
      <button
        type="button"
        className="toast-close-btn"
        onClick={handleClose}
        aria-label="Close notification"
      >
        <X size={12} />
      </button>

      {isComplete ? (
        <span className="toast-progress-bar" aria-hidden="true" />
      ) : (
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            left: 0,
            bottom: 0,
            height: '2px',
            width: `${safeProgress}%`,
            background: 'var(--text-accent)',
            opacity: 0.7,
            transition: 'width 200ms ease-out',
            pointerEvents: 'none'
          }}
        />
      )}
    </div>
  )
}

export default React.memo(Indexing)
