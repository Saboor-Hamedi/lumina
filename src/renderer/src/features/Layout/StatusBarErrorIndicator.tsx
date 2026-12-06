import React, { useState, useRef, useCallback, useEffect } from 'react'
import { AlertCircle, Copy, Check, X, ChevronDown, ChevronRight, FileCode2 } from 'lucide-react'
import { Popover } from '../../ui'
import ToolTip from '../../components/atoms/ToolTip'
import {
  useErrorStore,
  formatErrorForCopy,
  formatAllErrorsForCopy,
  type AppErrorEntry
} from '../../core/store/errorStore'

export const StatusBarErrorIndicator: React.FC = () => {
  const errors = useErrorStore((s) => s.errors)
  const lastErrorAt = useErrorStore((s) => s.lastErrorAt)
  const markAllRead = useErrorStore((s) => s.markAllRead)
  const removeError = useErrorStore((s) => s.removeError)

  const [isOpen, setIsOpen] = useState(false)
  const [anchorPos, setAnchorPos] = useState<{ bottom: number; left: number } | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({})
  const [isPulsing, setIsPulsing] = useState(false)
  const btnRef = useRef<HTMLButtonElement | null>(null)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const hasErrors = errors.length > 0
  const unreadCount = errors.reduce((acc, e) => acc + (e.unread ? 1 : 0), 0)

  useEffect(() => {
    if (!lastErrorAt) return
    setIsPulsing(true)
    const t = setTimeout(() => setIsPulsing(false), 1800)
    return () => clearTimeout(t)
  }, [lastErrorAt])

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    }
  }, [])

  const computeUpwardPosition = useCallback(() => {
    const el = btnRef.current
    if (!el || typeof window === 'undefined') return null
    const rect = el.getBoundingClientRect()
    const popoverWidth = 310
    const margin = 8
    const left = Math.max(margin, Math.min(window.innerWidth - popoverWidth - margin, rect.left))
    const bottom = Math.max(margin, window.innerHeight - rect.top + 8)
    return { bottom: Math.round(bottom), left: Math.round(left) }
  }, [])

  useEffect(() => {
    if (!isOpen) return
    const onResize = () => {
      const pos = computeUpwardPosition()
      if (pos) setAnchorPos(pos)
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [isOpen, computeUpwardPosition])

  const handleToggle = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation()
      const next = !isOpen
      if (next) {
        setAnchorPos(computeUpwardPosition())
      }
      setIsOpen(next)
      if (next && unreadCount > 0) {
        markAllRead()
      }
    },
    [isOpen, unreadCount, markAllRead, computeUpwardPosition]
  )

  const handleClose = useCallback(() => setIsOpen(false), [])

  const copyText = useCallback((text: string, id: string) => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).catch(() => {})
    }
    setCopiedId(id)
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    copyTimerRef.current = setTimeout(() => setCopiedId(null), 1600)
  }, [])

  const handleCopyOne = useCallback(
    (entry: AppErrorEntry) => {
      copyText(formatErrorForCopy(entry), entry.id)
    },
    [copyText]
  )

  const handleCopyAll = useCallback(() => {
    if (errors.length === 0) return
    copyText(
      errors.length === 1 ? formatErrorForCopy(errors[0]) : formatAllErrorsForCopy(errors),
      '__all__'
    )
  }, [errors, copyText])

  const toggleExpand = useCallback((id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }))
  }, [])

  return (
    <>
      <ToolTip
        text={
          hasErrors
            ? `${errors.length} ${errors.length === 1 ? 'error' : 'errors'} — Click to inspect`
            : 'No errors'
        }
        position="top"
      >
        <button
          ref={btnRef}
          type="button"
          className={`status-bar-btn status-bar-error-btn${hasErrors ? ' has-errors' : ''}${unreadCount > 0 ? ' has-unread' : ''}${isPulsing ? ' is-pulsing' : ''}${isOpen ? ' active' : ''}`}
          onClick={handleToggle}
          data-testid="status-bar-error-btn"
          aria-label={hasErrors ? `${errors.length} errors` : 'Errors'}
          aria-expanded={isOpen}
        >
          <span className="status-bar-error-icon-wrap">
            <AlertCircle size={13} />
            {hasErrors && (
              <span className="status-bar-error-badge" aria-hidden="true">
                {errors.length > 99 ? '99+' : errors.length}
              </span>
            )}
          </span>
        </button>
      </ToolTip>

      <Popover
        isOpen={isOpen}
        onClose={handleClose}
        anchorRef={btnRef}
        position={anchorPos ?? { bottom: 36, left: 12 }}
        className="status-bar-error-popover"
        role="dialog"
        ariaLabel="Error log"
      >
        <div className="sbe-top-row">
          <span className="sbe-title-badge">
            <AlertCircle size={12} className={hasErrors ? 'sbe-icon-danger' : 'sbe-icon-muted'} />
            <span>Error</span>
            {hasErrors && <span className="sbe-count-plain">{errors.length}</span>}
          </span>

          {hasErrors && (
            <button
              type="button"
              className="sbe-copy-btn"
              onClick={handleCopyAll}
              title="Copy error"
              aria-label="Copy error"
            >
              {copiedId === '__all__' ? <Check size={11} /> : <Copy size={11} />}
              <span>{copiedId === '__all__' ? 'Copied' : 'Copy'}</span>
            </button>
          )}
        </div>

        <div className="sbe-body">
          {!hasErrors ? (
            <div className="sbe-empty">No errors.</div>
          ) : (
            errors.map((entry, idx) => {
              const isExpanded = expandedIds[entry.id] ?? idx === 0
              const hasTrace = Boolean(entry.stack || entry.componentStack)
              return (
                <div key={entry.id} className="sbe-item">
                  <div className="sbe-item-top">
                    <div className="sbe-item-title-row">
                      <span className="sbe-error-name">{entry.name}:</span>{' '}
                      <span className="sbe-error-msg">{entry.message}</span>
                      {entry.count > 1 && <span className="sbe-repeat-badge">×{entry.count}</span>}
                    </div>

                    <div className="sbe-item-controls">
                      {errors.length > 1 && (
                        <button
                          type="button"
                          className="sbe-icon-btn"
                          onClick={() => handleCopyOne(entry)}
                          title="Copy this error"
                          aria-label="Copy this error"
                        >
                          {copiedId === entry.id ? <Check size={11} /> : <Copy size={11} />}
                        </button>
                      )}
                      <button
                        type="button"
                        className="sbe-icon-btn"
                        onClick={() => removeError(entry.id)}
                        title="Dismiss"
                        aria-label="Dismiss"
                      >
                        <X size={11} />
                      </button>
                    </div>
                  </div>

                  <div className="sbe-item-meta">
                    <span className="sbe-file" title={entry.fileName}>
                      <FileCode2 size={10} />
                      <span>{entry.fileName}</span>
                    </span>
                    <span className="sbe-source">{entry.source}</span>
                  </div>

                  {hasTrace && (
                    <div className="sbe-trace-wrap">
                      <button
                        type="button"
                        className="sbe-trace-toggle"
                        onClick={() => toggleExpand(entry.id)}
                      >
                        {isExpanded ? <ChevronDown size={10} /> : <ChevronRight size={10} />}
                        <span>Stack</span>
                      </button>
                      {isExpanded && (
                        <pre className="sbe-trace-code">
                          {entry.stack}
                          {entry.componentStack ? `\n\n${entry.componentStack}` : ''}
                        </pre>
                      )}
                    </div>
                  )}
                </div>
              )
            })
          )}
        </div>
      </Popover>
    </>
  )
}

export default StatusBarErrorIndicator
