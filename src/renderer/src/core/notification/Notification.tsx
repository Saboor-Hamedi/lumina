/**
 * ============================================================================
 * Lumina Toast Notification Component (`Notification.tsx`)
 * ============================================================================
 * Minimal floating pill notification — bottom-center, theme-native, unobtrusive.
 * ============================================================================
 */

import React, { useEffect, useState, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Check, XCircle, AlertTriangle, Info, X } from 'lucide-react'
import { useSettingStore } from '../store/SettingStore'
import type { ToastItem } from './hooks/useNotification'
import './css/notification.css'

export interface NotificationProps {
  toast?: ToastItem | null
  onClose?: () => void
}

export const Notification: React.FC<NotificationProps> = ({ toast, onClose }) => {
  const notificationsEnabled = useSettingStore((s) => s.settings.notificationsEnabled ?? true)
  const notificationPosition = useSettingStore(
    (s) => s.settings.notificationPosition || 'bottom-center'
  )
  const notificationDuration = useSettingStore(
    (s) => s.settings.notificationDuration || 'medium'
  )
  const durationMs =
    notificationDuration === 'short' ? 1500 : notificationDuration === 'long' ? 4500 : 3000
  const [activeToast, setActiveToast] = useState<ToastItem | null>(toast || null)
  const [isVisible, setIsVisible] = useState<boolean>(Boolean(toast))
  const [isExiting, setIsExiting] = useState<boolean>(false)
  const exitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (toast) {
      if (exitTimerRef.current) {
        clearTimeout(exitTimerRef.current)
        exitTimerRef.current = null
      }
      setActiveToast(toast)
      setIsVisible(true)
      setIsExiting(false)
    } else if (activeToast && isVisible && !isExiting) {
      setIsExiting(true)
      exitTimerRef.current = setTimeout(() => {
        setIsVisible(false)
        setActiveToast(null)
        setIsExiting(false)
        exitTimerRef.current = null
      }, 190)
    }
  }, [toast])

  useEffect(() => {
    return () => {
      if (exitTimerRef.current) {
        clearTimeout(exitTimerRef.current)
      }
    }
  }, [])

  const handleClose = () => {
    setIsExiting(true)
    setTimeout(() => {
      setIsVisible(false)
      setActiveToast(null)
      setIsExiting(false)
      onClose?.()
    }, 190)
  }

  if (!notificationsEnabled || !activeToast || !isVisible) return null

  const renderIcon = () => {
    switch (activeToast.type) {
      case 'success':
        return <Check size={13} strokeWidth={2.75} />
      case 'error':
        return <XCircle size={13} strokeWidth={2.25} />
      case 'warning':
        return <AlertTriangle size={13} strokeWidth={2.25} />
      default:
        return <Info size={13} strokeWidth={2.25} />
    }
  }

  const effectiveDuration = activeToast.duration ?? durationMs
  const progressDurationMs = Math.max(600, effectiveDuration - 160)

  return createPortal(
    <div
      className={`toast-notification toast-${activeToast.type || 'info'} toast-pos-${notificationPosition}${isExiting ? ' toast-exiting' : ''}`}
      style={{ '--toast-duration': `${progressDurationMs}ms` } as React.CSSProperties}
      role="status"
      aria-live="polite"
    >
      <span className="toast-status-icon" aria-hidden="true">
        {renderIcon()}
      </span>
      <span className="toast-message">{activeToast.message}</span>
      {activeToast.action && (
        <button
          type="button"
          className="toast-action-btn"
          onClick={() => {
            activeToast.action?.onClick()
            handleClose()
          }}
        >
          {activeToast.action.label}
        </button>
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
      <span
        key={activeToast.id ?? `${activeToast.message}-${activeToast.type}`}
        className="toast-progress-bar"
        aria-hidden="true"
      />
    </div>,
    document.body
  )
}

export default Notification
