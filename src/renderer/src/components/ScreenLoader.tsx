import React, { useState, useEffect } from 'react'
import { useI18n } from '../core/i18n'
import { BrandLogo3D } from './BrandLogo3D'

export interface ScreenLoaderProps {
  /**
   * Primary status message displayed below the progress bar
   * @default 'Loading your notes...'
   */
  status?: string
  /**
   * Optional secondary descriptive or sub-stage message
   */
  subStatus?: string
  /**
   * Numeric progress from 0 to 100.
   * If omitted, a dynamic progressive simulation with live percentage is displayed.
   */
  progress?: number
  /**
   * Whether to show the progress bar and percentage
   * @default true
   */
  showProgress?: boolean
  /**
   * Whether to show the Obsidian-style expanding pulse wave rings
   * @default true
   */
  showPulse?: boolean
  /**
   * Whether to show the circular round accent spinner
   * @default true
   */
  showSpinner?: boolean
  /**
   * Whether to render as fixed full-screen overlay or inline container
   * @default true
   */
  fullscreen?: boolean
  /**
   * Brand title displayed above the progress bar
   * @default 'Lumina'
   */
  title?: string
  /**
   * Additional custom CSS classes
   */
  className?: string
  /**
   * Custom inline style overrides
   */
  style?: React.CSSProperties
}

export function ScreenLoader({
  status,
  subStatus,
  progress,
  showProgress = true,
  showPulse = true,
  showSpinner = true,
  fullscreen = true,
  title = 'Brinsharp',
  className = '',
  style
}: ScreenLoaderProps) {
  const { t } = useI18n()
  const resolvedDefaultStatus = status || t('loader.loadingNotes')
  const isExplicit = progress !== undefined
  const clampedExplicit = isExplicit ? Math.max(0, Math.min(100, Math.round(progress))) : null

  const [dynamicProgress, setDynamicProgress] = useState<number>(() => {
    if (typeof document !== 'undefined') {
      const el = document.getElementById('screen-loader-percent')
      const parsed = el ? parseInt(el.textContent || '', 10) : NaN
      if (!isNaN(parsed) && parsed > 0) return Math.min(parsed, 94)
    }
    return 18
  })
  const [dynamicStatus, setDynamicStatus] = useState<string>(resolvedDefaultStatus)

  useEffect(() => {
    if (isExplicit) return

    const stages = [
      {
        atMs: 250,
        target: 26,
        label: t('loader.opening')
      },
      {
        atMs: 1600,
        target: 48,
        label: t('loader.loadingNotes')
      },
      {
        atMs: 4200,
        target: 70,
        label: t('loader.preparingEditor')
      },
      {
        atMs: 8000,
        target: 86,
        label: t('loader.connectingGraph')
      },
      {
        atMs: 13000,
        target: 94,
        label: t('loader.finalizing')
      }
    ]

    let current = dynamicProgress
    let ticker: NodeJS.Timeout | null = null
    const stageTimeouts: NodeJS.Timeout[] = []

    const advanceTo = (target: number) => {
      if (ticker) clearInterval(ticker)
      ticker = setInterval(() => {
        if (current < target) {
          current += 1
          setDynamicProgress((prev) => Math.max(prev, current))
        } else {
          if (ticker) clearInterval(ticker)
          ticker = null
        }
      }, 35)
    }

    stages.forEach((stage) => {
      const t = setTimeout(() => {
        setDynamicStatus(stage.label)
        if (stage.target > current) {
          advanceTo(stage.target)
        }
      }, stage.atMs)
      stageTimeouts.push(t)
    })

    return () => {
      if (ticker) clearInterval(ticker)
      stageTimeouts.forEach((t) => clearTimeout(t))
    }
  }, [isExplicit])

  const activeProgress = isExplicit ? (clampedExplicit as number) : dynamicProgress
  const activeStatus = isExplicit ? resolvedDefaultStatus : dynamicStatus
  const activeSubStatus = subStatus

  const handleLoaderMouseDown = fullscreen
    ? (e: React.MouseEvent<HTMLDivElement>) => {
        if (e.button !== 0 || !e.altKey) return
        e.preventDefault()
        void import('@tauri-apps/api/window')
          .then(({ getCurrentWindow }) => getCurrentWindow().startDragging())
          .catch(() => {})
      }
    : undefined

  const handleLoaderDoubleClick = fullscreen
    ? (e: React.MouseEvent<HTMLDivElement>) => {
        if (e.button !== 0) return
        if ((e.target as HTMLElement | null)?.closest('[data-brand-logo-3d]')) return
        e.preventDefault()
        void import('@tauri-apps/api/window')
          .then(({ getCurrentWindow }) => getCurrentWindow().toggleMaximize())
          .catch(() => {})
      }
    : undefined

  return (
    <div
      className={`screen-loader-overlay ${fullscreen ? '' : 'inline-loader'} ${className}`.trim()}
      style={style}
      role="status"
      aria-live="polite"
      aria-label={`${title} Loading: ${activeStatus}`}
      data-testid="screen-loader"
      onMouseDown={handleLoaderMouseDown}
      onDoubleClick={handleLoaderDoubleClick}
    >
      {/* Ambient background glow */}
      <div className="screen-loader-ambient" aria-hidden="true" />

      {/* Emblem with pulse rings and circular spinner */}
      <div className="screen-loader-emblem-wrap">
        {showPulse && (
          <>
            <div className="screen-loader-pulse-ring ring-1" aria-hidden="true" />
            <div className="screen-loader-pulse-ring ring-2" aria-hidden="true" />
          </>
        )}

        {showSpinner && (
          <div className="screen-loader-spinner-ring" aria-hidden="true" data-testid="screen-loader-spinner" />
        )}

        <div className="screen-loader-emblem" aria-hidden="true">
          <BrandLogo3D alt="" />
        </div>
      </div>

      {/* Brand title - high-contrast solid crisp typography */}
      <div className="screen-loader-title">{title}</div>

      {/* Progress Bar and Status */}
      {showProgress && (
        <>
          <div
            className="screen-loader-bar-container"
            role="progressbar"
            aria-valuenow={activeProgress}
            aria-valuemin={0}
            aria-valuemax={100}
            data-testid="screen-loader-progressbar"
          >
            <div
              className="screen-loader-bar-fill"
              style={{
                width: `${activeProgress}%`
              }}
            />
          </div>

          <div className="screen-loader-footer">
            <span className="screen-loader-status" title={activeStatus}>
              {activeStatus}
            </span>
            <span className="screen-loader-percent">{activeProgress}%</span>
          </div>
        </>
      )}

      {activeSubStatus && (
        <div className="screen-loader-substatus" data-testid="screen-loader-substatus">
          {activeSubStatus}
        </div>
      )}
    </div>
  )
}

export default ScreenLoader
