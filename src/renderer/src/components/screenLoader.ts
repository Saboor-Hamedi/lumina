import luminaLogo from '../assets/logo.png'
import { t } from '../core/i18n'
import { bindBrandLogo3DClick, getBrandLogo3DMarkup } from './BrandLogo3D'

/**
 * Lumina Screen Loader Controller
 * Manages the Obsidian-style application boot loader, progress bar, and transitions.
 */

export interface ScreenLoaderOptions {
  minDuration?: number
  fadeDuration?: number
  status?: string
  subStatus?: string
  progress?: number
  onHidden?: () => void
}

let loaderElement: HTMLElement | null = null
let barFillElement: HTMLElement | null = null
let statusElement: HTMLElement | null = null
let percentElement: HTMLElement | null = null
let subStatusElement: HTMLElement | null = null
let isVisible = true
let currentProgress = 0
let currentStatus = 'Loading your notes...'
let startTime = Date.now()

/**
 * Cancels any early bootstrap inline simulation running in index.html
 */
const stopGlobalInlineTimer = (): void => {
  if (typeof window !== 'undefined') {
    const globalObj = window as unknown as {
      __LUMINA_SCREEN_LOADER__?: { stopSimulation?: () => void }
    }
    if (globalObj?.__LUMINA_SCREEN_LOADER__?.stopSimulation) {
      globalObj.__LUMINA_SCREEN_LOADER__.stopSimulation()
    }
  }
}

/**
 * Returns minimal monochrome SVG emblem markup for the subtle screen loader
 */
export const getEmblemSvgMarkup = (): string => getBrandLogo3DMarkup(luminaLogo)

const bindLoaderWindowGestures = (el: HTMLElement): void => {
  if (el.dataset.loaderGesturesBound === '1') return
  el.dataset.loaderGesturesBound = '1'

  el.addEventListener('mousedown', (e: MouseEvent) => {
    if (e.button !== 0 || !e.altKey) return
    e.preventDefault()
    void import('@tauri-apps/api/window')
      .then(({ getCurrentWindow }) => getCurrentWindow().startDragging())
      .catch(() => {})
  })

  el.addEventListener('dblclick', (e: MouseEvent) => {
    if (e.button !== 0) return
    if ((e.target as HTMLElement | null)?.closest('[data-brand-logo-3d]')) return
    e.preventDefault()
    void import('@tauri-apps/api/window')
      .then(({ getCurrentWindow }) => getCurrentWindow().toggleMaximize())
      .catch(() => {})
  })
}

/**
 * Ensures references to DOM elements are cached and valid
 */
const ensureElements = (): boolean => {
  if (typeof document === 'undefined') return false

  if (loaderElement && (!loaderElement.isConnected || !document.body.contains(loaderElement))) {
    loaderElement = null
    barFillElement = null
    statusElement = null
    percentElement = null
    subStatusElement = null
  }

  if (!loaderElement) {
    loaderElement = document.getElementById('screen-loader')
  }

  if (loaderElement) {
    bindLoaderWindowGestures(loaderElement)
    bindBrandLogo3DClick(loaderElement)
    barFillElement = document.getElementById('screen-loader-bar-fill')
    statusElement = document.getElementById('screen-loader-status')
    percentElement = document.getElementById('screen-loader-percent')
    subStatusElement = document.getElementById('screen-loader-substatus')

    // Read and preserve existing progress from DOM if higher
    if (percentElement && percentElement.textContent) {
      const parsed = parseInt(percentElement.textContent, 10)
      if (!isNaN(parsed) && parsed > currentProgress) {
        currentProgress = parsed
      }
    }
    return true
  }

  return false
}

let simTicker: ReturnType<typeof setInterval> | null = null
let simTimeouts: ReturnType<typeof setTimeout>[] = []

export const stopLoaderSimulation = (): void => {
  stopGlobalInlineTimer()
  if (simTicker) {
    clearInterval(simTicker)
    simTicker = null
  }
  simTimeouts.forEach((t) => clearTimeout(t))
  simTimeouts = []
}

export const startLoaderSimulation = (customStatus?: string, customSubStatus?: string): void => {
  stopLoaderSimulation()
  ensureElements()

  const initialStatus = customStatus || t('loader.opening')
  const initialSubStatus = customSubStatus !== undefined ? customSubStatus : ''

  // Never drop progress below existing DOM or current progress
  const startVal = Math.max(12, currentProgress)
  setScreenLoaderProgress(startVal, initialStatus, true)
  setScreenLoaderStatus(initialStatus, initialSubStatus)

  let targetProgress = startVal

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

  // Single unified monotonic ticker
  simTicker = setInterval(() => {
    if (currentProgress < targetProgress) {
      setScreenLoaderProgress(currentProgress + 1)
    }
  }, 35)

  stages.forEach((stage) => {
    const t = setTimeout(() => {
      setScreenLoaderStatus(stage.label, customSubStatus || '')
      if (stage.target > targetProgress) {
        targetProgress = stage.target
      }
    }, stage.atMs)
    simTimeouts.push(t)
  })
}

/**
 * Initializes or binds to the screen loader in the DOM
 */
export const initScreenLoader = (options?: ScreenLoaderOptions): HTMLElement | null => {
  if (typeof document === 'undefined') return null
  startTime = Date.now()
  stopGlobalInlineTimer()

  let switchingName = ''
  try {
    switchingName = sessionStorage.getItem('lumina_switching_workspace') || ''
    if (switchingName) {
      sessionStorage.removeItem('lumina_switching_workspace')
    }
  } catch {
    // Ignore storage access errors
  }

  const resolvedStatus =
    options?.status || (switchingName ? `Opening ${switchingName}…` : undefined)

  if (ensureElements() && loaderElement) {
    if (resolvedStatus) setScreenLoaderStatus(resolvedStatus, options?.subStatus)
    if (options?.progress !== undefined) {
      stopLoaderSimulation()
      setScreenLoaderProgress(options.progress, undefined, true)
    }
    return loaderElement
  }

  // Create dynamically if not present in HTML
  loaderElement = document.createElement('div')
  loaderElement.id = 'screen-loader'
  loaderElement.className = 'screen-loader-overlay'
  loaderElement.setAttribute('role', 'status')
  loaderElement.setAttribute('aria-live', 'polite')

  loaderElement.innerHTML = `
    <div class="screen-loader-content">
      ${getEmblemSvgMarkup()}
      <div class="screen-loader-pulse-slot">
        <div class="lumina-pulse-loader size-md" aria-hidden="true">
          <span class="lumina-pulse-emblem">
            <span class="lumina-pulse-ring ring-1"></span>
            <span class="lumina-pulse-ring ring-2"></span>
            <span class="lumina-pulse-dot"></span>
          </span>
        </div>
      </div>
      <div class="screen-loader-bar-container" style="display: none" aria-hidden="true">
        <div class="screen-loader-bar-fill" id="screen-loader-bar-fill" style="width: 18%"></div>
      </div>
      <div class="screen-loader-footer">
        <span class="screen-loader-status" id="screen-loader-status">${options?.status || 'Opening workspace…'}</span>
        <span class="screen-loader-percent" id="screen-loader-percent" aria-hidden="true"></span>
      </div>
      <div class="screen-loader-substatus" id="screen-loader-substatus">${options?.subStatus || ''}</div>
    </div>
  `

  document.body.prepend(loaderElement)
  ensureElements()
  isVisible = true

  if (options?.progress !== undefined) {
    setScreenLoaderProgress(options.progress, undefined, true)
  } else {
    startLoaderSimulation(options?.status, options?.subStatus)
  }

  return loaderElement
}

/**
 * Updates the screen loader progress bar and percentage display.
 * Enforces strictly monotonic progress unless forced.
 */
export const setScreenLoaderProgress = (
  progress: number,
  statusText?: string,
  force = false
): void => {
  const target = Math.max(0, Math.min(100, Math.round(progress)))

  // Monotonicity check: progress must never decrease unless explicitly forced
  if (!force && target < currentProgress) {
    if (statusText) setScreenLoaderStatus(statusText)
    return
  }

  currentProgress = target
  stopGlobalInlineTimer()
  ensureElements()

  if (barFillElement) {
    barFillElement.style.width = `${currentProgress}%`
  }

  if (percentElement) {
    percentElement.textContent = `${currentProgress}%`
  }

  if (statusText) {
    setScreenLoaderStatus(statusText)
  }
}

/**
 * Updates the status text displayed below the progress bar
 */
export const setScreenLoaderStatus = (statusText: string, subStatusText?: string): void => {
  currentStatus = statusText
  ensureElements()

  if (statusElement) {
    statusElement.textContent = statusText
  }

  if (subStatusText !== undefined && subStatusElement) {
    subStatusElement.textContent = subStatusText
  }
}

/**
 * Gracefully hides and fades out the screen loader with an Obsidian-style transition
 */
export const hideScreenLoader = (options?: ScreenLoaderOptions): Promise<void> => {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') {
      isVisible = false
      resolve()
      return
    }

    stopLoaderSimulation()
    stopGlobalInlineTimer()
    ensureElements()

    if (!loaderElement) {
      isVisible = false
      resolve()
      return
    }

    // Monotonically advance to 100% and show "Ready"
    setScreenLoaderProgress(100, options?.status || 'Ready', true)

    const minDuration = options?.minDuration ?? 200
    const elapsed = Date.now() - startTime
    const waitTime = Math.max(0, minDuration - elapsed)

    setTimeout(() => {
      if (!loaderElement) {
        isVisible = false
        resolve()
        return
      }

      loaderElement.classList.add('screen-loader-fade-out')
      const fadeDuration = options?.fadeDuration ?? 380

      setTimeout(() => {
        if (loaderElement) {
          loaderElement.style.display = 'none'
          if (loaderElement.parentNode) {
            loaderElement.parentNode.removeChild(loaderElement)
          }
          loaderElement = null
          barFillElement = null
          statusElement = null
          percentElement = null
          subStatusElement = null
        }
        isVisible = false
        options?.onHidden?.()
        resolve()
      }, fadeDuration)
    }, waitTime)
  })
}

/**
 * Shows the screen loader (creating it if needed)
 */
export const showScreenLoader = (options?: ScreenLoaderOptions): HTMLElement | null => {
  startTime = Date.now()
  const el = initScreenLoader(options)
  if (el) {
    el.classList.remove('screen-loader-fade-out')
    el.style.display = 'flex'
    isVisible = true
    if (options?.progress !== undefined) {
      setScreenLoaderProgress(options.progress, undefined, true)
    }
    if (options?.status) {
      setScreenLoaderStatus(options.status, options.subStatus)
    }
  }
  return el
}

/**
 * Checks if the screen loader is currently visible
 */
export const isScreenLoaderVisible = (): boolean => isVisible

/**
 * Returns current loading progress
 */
export const getScreenLoaderProgress = (): number => currentProgress

/**
 * Returns current status text
 */
export const getScreenLoaderStatus = (): string => currentStatus

export const resetScreenLoader = (): void => {
  stopLoaderSimulation()
  stopGlobalInlineTimer()
  if (loaderElement && loaderElement.parentNode) {
    loaderElement.parentNode.removeChild(loaderElement)
  }
  loaderElement = null
  barFillElement = null
  statusElement = null
  percentElement = null
  subStatusElement = null
  isVisible = false
  currentProgress = 0
  currentStatus = 'Loading your notes...'
  startTime = Date.now()
}

let pulseLoaderElement: HTMLElement | null = null

export const showPulseLoader = (
  message = 'Wait a second…',
  container?: HTMLElement | null
): HTMLElement | null => {
  if (typeof document === 'undefined') return null
  hidePulseLoader()

  const el = document.createElement('div')
  el.className = 'lumina-pulse-loader size-sm'
  el.setAttribute('role', 'status')
  el.setAttribute('aria-live', 'polite')
  el.setAttribute('aria-label', message)
  el.innerHTML = `
    <span class="lumina-pulse-emblem" aria-hidden="true">
      <span class="lumina-pulse-ring ring-1"></span>
      <span class="lumina-pulse-ring ring-2"></span>
      <span class="lumina-pulse-dot"></span>
    </span>
    <span class="lumina-pulse-message"></span>
  `
  const msgEl = el.querySelector('.lumina-pulse-message')
  if (msgEl) msgEl.textContent = message

  if (!container) {
    el.style.position = 'fixed'
    el.style.inset = '0'
    el.style.zIndex = '9998'
    el.style.pointerEvents = 'none'
  }
  ;(container || document.body).appendChild(el)
  pulseLoaderElement = el
  return el
}

export const hidePulseLoader = (): void => {
  if (pulseLoaderElement && pulseLoaderElement.parentNode) {
    pulseLoaderElement.parentNode.removeChild(pulseLoaderElement)
  }
  pulseLoaderElement = null
}

export const screenLoader = {
  init: initScreenLoader,
  show: showScreenLoader,
  hide: hideScreenLoader,
  showPulse: showPulseLoader,
  hidePulse: hidePulseLoader,
  setProgress: setScreenLoaderProgress,
  setStatus: setScreenLoaderStatus,
  isVisible: isScreenLoaderVisible,
  getProgress: getScreenLoaderProgress,
  getStatus: getScreenLoaderStatus,
  reset: resetScreenLoader
}

// Attach to window for dev inspection and early bootstrap hooks
if (typeof window !== 'undefined') {
  (window as unknown as { screenLoader?: typeof screenLoader }).screenLoader = screenLoader
}

export default screenLoader
