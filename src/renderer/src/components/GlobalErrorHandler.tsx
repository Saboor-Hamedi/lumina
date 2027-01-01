/**
 * ============================================================================
 * Lumina Non-Blocking Error Boundary (`GlobalErrorHandler.tsx`)
 * ============================================================================
 *
 * Isolates rendering faults to the specific pane/component that threw,
 * forwards full diagnostics (exact error, file, stack) to `useErrorStore`
 * (surfaced via the StatusBar error icon), and never covers the rest of Lumina
 * with a blocking modal or full-screen overlay.
 * ============================================================================
 */

import React, { Component, ReactNode, ErrorInfo } from 'react'
import {
  useErrorStore,
  sanitizeErrorPath,
  formatErrorForCopy,
  type AppErrorEntry
} from '../core/store/errorStore'

export interface GlobalErrorHandlerProps {
  children?: ReactNode
  isRoot?: boolean
  source?: string
  fallback?: (error: Error | null, reset: () => void) => ReactNode
  onReset?: () => void
}

export interface GlobalErrorHandlerState {
  hasError: boolean
  error: Error | null
  errorInfo: ErrorInfo | null
  entry: AppErrorEntry | null
  errorCount: number
  copied: boolean
}

const CHUNK_RELOAD_STORAGE_KEY = 'lumina_chunk_reload_at'
const CHUNK_RELOAD_COOLDOWN_MS = 15_000

const isChunkLoadError = (error: Error | null): boolean => {
  if (!error) return false
  const msg = (error.message || '').toLowerCase()
  return (
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('loading chunk') ||
    msg.includes('chunkloaderror') ||
    msg.includes('dynamically imported module')
  )
}

const tryAutoRecoverChunkError = (): boolean => {
  if (typeof window === 'undefined' || typeof sessionStorage === 'undefined') return false
  try {
    const last = Number(sessionStorage.getItem(CHUNK_RELOAD_STORAGE_KEY) || '0')
    const now = Date.now()
    if (now - last > CHUNK_RELOAD_COOLDOWN_MS) {
      sessionStorage.setItem(CHUNK_RELOAD_STORAGE_KEY, String(now))
      window.location.reload()
      return true
    }
  } catch {
    // ignore storage errors
  }
  return false
}

export class GlobalErrorHandler extends Component<
  GlobalErrorHandlerProps,
  GlobalErrorHandlerState
> {
  private resetTimeoutRef: ReturnType<typeof setTimeout> | null = null
  private copyTimeoutRef: ReturnType<typeof setTimeout> | null = null

  constructor(props: GlobalErrorHandlerProps) {
    super(props)
    this.state = {
      hasError: false,
      error: null,
      errorInfo: null,
      entry: null,
      errorCount: 0,
      copied: false
    }
  }

  static getDerivedStateFromError(error: Error): Partial<GlobalErrorHandlerState> {
    return {
      hasError: true,
      error
    }
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    if (this.props.isRoot && typeof document !== 'undefined') {
      document.getElementById('screen-loader')?.remove()
    }
    const isChunk = isChunkLoadError(error)

    if (isChunk && tryAutoRecoverChunkError()) {
      return
    }

    const sanitizedStack = sanitizeErrorPath(error?.stack || '')
    const sanitizedComponentStack = sanitizeErrorPath(errorInfo?.componentStack || '')

    const entry = useErrorStore.getState().reportError({
      name: error?.name || 'Error',
      message: error?.message || 'Unknown render error',
      stack: sanitizedStack,
      componentStack: sanitizedComponentStack,
      source: this.props.source || (this.props.isRoot ? 'Root' : 'View')
    })

    console.error('[GlobalErrorHandler] Component error:', {
      id: entry.id,
      name: entry.name,
      message: entry.message,
      fileName: entry.fileName,
      stack: error?.stack,
      componentStack: errorInfo?.componentStack
    })

    if ((window as any).api?.logError) {
      try {
        const res = (window as any).api.logError({
          message: entry.message,
          stack: sanitizedStack || 'No stack trace',
          componentStack: sanitizedComponentStack || 'No component stack',
          timestamp: entry.timestamp,
          errorId: entry.id,
          isRoot: Boolean(this.props.isRoot),
          isChunkLoadError: isChunk,
          retryCount: this.state.errorCount + 1
        })
        if (res && typeof res.catch === 'function') {
          res.catch(() => {})
        }
      } catch {
        // ignore IPC logging failures
      }
    }

    this.setState((prev) => ({
      error,
      errorInfo,
      entry,
      errorCount: prev.errorCount + 1
    }))
  }

  componentDidMount(): void {
    // Global window error / unhandledrejection / Vite HMR listeners are installed once in errorStore.ts
  }

  componentWillUnmount(): void {
    if (this.resetTimeoutRef) clearTimeout(this.resetTimeoutRef)
    if (this.copyTimeoutRef) clearTimeout(this.copyTimeoutRef)
  }

  handleReset = (): void => {
    if (this.resetTimeoutRef) clearTimeout(this.resetTimeoutRef)

    this.setState({
      hasError: false,
      error: null,
      errorInfo: null,
      entry: null,
      copied: false
    })

    this.resetTimeoutRef = setTimeout(() => {
      try {
        this.props.onReset?.()
      } catch (e) {
        console.error('[GlobalErrorHandler] onReset callback failed:', e)
      }
      this.resetTimeoutRef = null
    }, 100)
  }

  handleReload = (): void => {
    try {
      if (typeof window.location?.reload === 'function') {
        window.location.reload()
      }
    } catch (e) {
      console.error('[GlobalErrorHandler] Failed to reload window:', e)
    }
  }

  handleCopyError = (): void => {
    const { entry, error, errorInfo } = this.state
    const text = entry
      ? formatErrorForCopy(entry)
      : `${error?.name || 'Error'}: ${error?.message || 'Unknown error'}\n${sanitizeErrorPath(error?.stack || '')}${errorInfo?.componentStack ? `\n\n${sanitizeErrorPath(errorInfo.componentStack)}` : ''}`

    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).catch(() => {})
    }

    this.setState({ copied: true })
    if (this.copyTimeoutRef) clearTimeout(this.copyTimeoutRef)
    this.copyTimeoutRef = setTimeout(() => {
      this.setState({ copied: false })
    }, 1500)
  }

  render(): ReactNode {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback(this.state.error, this.handleReset)
      }
      // Errors are surfaced exclusively in the StatusBar error icon & popover —
      // never render error UI over the canvas, editor, or any other part of Lumina.
      return null
    }

    return this.props.children
  }
}

export default GlobalErrorHandler
