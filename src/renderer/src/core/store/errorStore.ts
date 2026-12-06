import { create } from 'zustand'

export interface AppErrorEntry {
  id: string
  name: string
  message: string
  fileName: string
  stack: string
  componentStack: string
  source: string
  timestamp: number
  unread: boolean
  count: number
}

export interface ReportErrorInput {
  name?: string
  message: string
  fileName?: string
  stack?: string
  componentStack?: string
  source?: string
}

const MAX_STORED_ERRORS = 50

/** Sanitize sensitive user filesystem paths from stack traces for privacy */
export const sanitizeErrorPath = (str: string): string => {
  if (!str) return ''
  return str
    .replace(/(?:[a-zA-Z]:\\(?:Users|home)\\[^\\]+)/gi, (match) => {
      const parts = match.split('\\')
      return `${parts[0]}\\Users\\<user>`
    })
    .replace(/(?:\/(?:Users|home)\/[^/]+)/gi, '/Users/<user>')
}

/** Extract the most relevant filename:line:col from a stack trace or fallback filename */
export const extractFileFromStack = (stack?: string, fallbackFile?: string): string => {
  if (fallbackFile && fallbackFile.trim()) {
    return sanitizeErrorPath(fallbackFile.trim()).replace(/^https?:\/\/[^/]+\//, '')
  }
  if (!stack) return 'Unknown file'

  const lines = stack.split('\n')
  for (const rawLine of lines) {
    const line = rawLine.trim()
    // Match "(path/to/file.ext:line:col)" or "at path/to/file.ext:line:col"
    const parenMatch = line.match(/\(([^()]+:\d+:\d+)\)/)
    const bareMatch = line.match(/at\s+([^\s()]+:\d+:\d+)/)
    const candidate = parenMatch?.[1] || bareMatch?.[1]
    if (candidate && !candidate.startsWith('<anonymous')) {
      const cleaned = sanitizeErrorPath(candidate)
        .replace(/^https?:\/\/[^/]+\//, '')
        .replace(/\?t=\d+/, '')
      return cleaned
    }
  }
  return 'Unknown file'
}

export const formatErrorForCopy = (entry: AppErrorEntry): string => {
  const parts = [
    `${entry.name}: ${entry.message}`,
    `File   : ${entry.fileName}`,
    `Source : ${entry.source}`,
    `Time   : ${new Date(entry.timestamp).toISOString()}`,
    entry.count > 1 ? `Count  : ${entry.count}` : '',
    entry.stack ? `\nStack Trace:\n${entry.stack}` : '',
    entry.componentStack ? `\nComponent Stack:\n${entry.componentStack}` : ''
  ]
  return parts.filter(Boolean).join('\n')
}

export const formatAllErrorsForCopy = (entries: AppErrorEntry[]): string => {
  return entries.map((e, i) => `--- Error #${i + 1} ---\n${formatErrorForCopy(e)}`).join('\n\n')
}

interface ErrorStoreState {
  errors: AppErrorEntry[]
  lastErrorAt: number
  reportError: (input: ReportErrorInput) => AppErrorEntry
  markAllRead: () => void
  removeError: (id: string) => void
  clearErrors: () => void
}

export const useErrorStore = create<ErrorStoreState>((set) => ({
  errors: [],
  lastErrorAt: 0,

  reportError: (input) => {
    const now = Date.now()
    const name = input.name || 'Error'
    const message = input.message || 'Unknown error'
    const stack = sanitizeErrorPath(input.stack || '')
    const componentStack = sanitizeErrorPath(input.componentStack || '')
    const fileName = extractFileFromStack(stack, input.fileName)
    const source = input.source || 'App'

    const entry: AppErrorEntry = {
      id: `ERR-${now.toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      name,
      message,
      fileName,
      stack,
      componentStack,
      source,
      timestamp: now,
      unread: true,
      count: 1
    }

    set((state) => {
      // Collapse consecutive duplicate errors (same name + message + fileName)
      const existingIdx = state.errors.findIndex(
        (e) => e.name === name && e.message === message && e.fileName === fileName
      )
      if (existingIdx !== -1) {
        const updated = [...state.errors]
        const prev = updated[existingIdx]
        updated.splice(existingIdx, 1)
        updated.unshift({
          ...prev,
          stack: stack || prev.stack,
          componentStack: componentStack || prev.componentStack,
          timestamp: now,
          unread: true,
          count: prev.count + 1
        })
        return { errors: updated, lastErrorAt: now }
      }

      return {
        errors: [entry, ...state.errors].slice(0, MAX_STORED_ERRORS),
        lastErrorAt: now
      }
    })

    return entry
  },

  markAllRead: () =>
    set((state) => ({
      errors: state.errors.map((e) => (e.unread ? { ...e, unread: false } : e))
    })),

  removeError: (id) =>
    set((state) => ({
      errors: state.errors.filter((e) => e.id !== id)
    })),

  clearErrors: () => set({ errors: [], lastErrorAt: 0 })
}))

// Global singleton hooks so runtime, promise, and Vite HMR errors always reach the StatusBar
let globalListenersInstalled = false

export const installGlobalErrorListeners = (): void => {
  if (globalListenersInstalled || typeof window === 'undefined') return
  globalListenersInstalled = true

  window.addEventListener(
    'error',
    (event: ErrorEvent) => {
      const msg = event.message || event.error?.message || ''
      if (
        !msg ||
        msg.includes('ResizeObserver') ||
        msg.includes('Script error.') ||
        msg.includes('AbortError')
      ) {
        return
      }
      const fileLoc = event.filename
        ? `${event.filename}${event.lineno ? `:${event.lineno}${event.colno ? `:${event.colno}` : ''}` : ''}`
        : undefined
      useErrorStore.getState().reportError({
        name: event.error?.name || 'Error',
        message: msg,
        fileName: fileLoc,
        stack: event.error?.stack || '',
        source: 'Runtime'
      })
    },
    true
  )

  window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
    const reason = event.reason
    const errorMsg =
      reason instanceof Error
        ? reason.message
        : typeof reason === 'string'
          ? reason
          : 'Unhandled promise rejection'

    if (
      errorMsg.includes('AbortError') ||
      errorMsg.includes('ResizeObserver') ||
      errorMsg.includes('cancelled')
    ) {
      return
    }

    useErrorStore.getState().reportError({
      name: reason instanceof Error ? reason.name : 'UnhandledRejection',
      message: errorMsg,
      stack: reason instanceof Error ? reason.stack || '' : '',
      source: 'Promise'
    })
  })

  // Capture Vite HMR / compile errors in dev mode (since hmr.overlay is disabled)
  if (import.meta.hot) {
    import.meta.hot.on('vite:error', (payload: any) => {
      const err = payload?.err
      if (!err) return
      const loc = err.loc
        ? `${err.loc.file || err.id || 'Unknown file'}:${err.loc.line}:${err.loc.column}`
        : err.id || 'Vite HMR'
      useErrorStore.getState().reportError({
        name: err.plugin ? `Vite (${err.plugin})` : 'CompileError',
        message: err.message || 'Module transform failed',
        fileName: loc,
        stack: err.frame ? `${err.frame}\n${err.stack || ''}` : err.stack || '',
        source: 'Vite'
      })
    })
  }
}

installGlobalErrorListeners()
