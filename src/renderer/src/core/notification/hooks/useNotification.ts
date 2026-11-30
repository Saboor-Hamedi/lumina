import { useState, useCallback, useRef, useEffect } from 'react'
import { useSettingStore } from '../../store/SettingStore'

export type ToastType = 'success' | 'error' | 'info' | 'warning'

const DURATION_MS_MAP: Record<string, number> = {
  short: 1500,
  medium: 3000,
  long: 4500
}

export interface ToastItem {
  id?: number
  message: string
  type: ToastType
  duration?: number
  action?: {
    label: string
    onClick: () => void
  }
}

export interface UseNotificationReturn {
  toast: ToastItem | null
  showToast: (
    message: string,
    type?: ToastType,
    duration?: number,
    action?: ToastItem['action']
  ) => void
  clearToast: () => void
}

export const useNotification = (): UseNotificationReturn => {
  const [toast, setToast] = useState<ToastItem | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  /**
   * Displays a toast notification respecting the user's configured duration.
   */
  const showToast = useCallback(
    (
      message: string,
      type: ToastType = 'info',
      duration?: number,
      action?: ToastItem['action']
    ) => {
      if (timerRef.current) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
      const pref = useSettingStore.getState().settings.notificationDuration || 'medium'
      const resolvedDuration = typeof duration === 'number' ? duration : DURATION_MS_MAP[pref] || 3000
      setToast({ id: Date.now(), message, type, duration: resolvedDuration, action })
      timerRef.current = setTimeout(() => {
        setToast(null)
        timerRef.current = null
      }, resolvedDuration)
    },
    []
  )

  /**
   * Clears the current toast notification.
   */
  const clearToast = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    setToast(null)
  }, [])

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current)
      }
    }
  }, [])

  return { toast, showToast, clearToast }
}

export const useToast = useNotification
export default useNotification
