import { useEffect, useRef } from 'react'
import { KeyboardShortcutHandlers, ShortcutMap } from './types'
import { DEFAULT_SHORTCUTS, buildShortcutGroups, SHORTCUT_DISPLAY_GROUPS } from './defaultShortcuts'
import { useSettingsStore } from '../store/SettingStore'
import { useLuminaDockStore } from '../../features/AI/store/luminaDockStore'
import { useBrowserStore } from '../../features/browser/utils/browserStore'
import { switchSurfaceFocus } from './surfaceFocus'

export { buildShortcutGroups, SHORTCUT_DISPLAY_GROUPS }

/**
 * Robust Global Stack-Based Escape Handler (Engineering Std #5)
 * Handles modals, palettes, and overlays in correct LIFO order.
 */
type EscapeHandler = (e: KeyboardEvent) => boolean | void
const escapeHandlers: EscapeHandler[] = []
const blockedZenEscapeEvents = new WeakSet<KeyboardEvent>()

/**
 * Registers a LIFO Escape handler on the global stack so modals/popovers close
 * one layer at a time without accidentally exiting Zen Mode.
 */
export function registerEscapeHandler(handler: EscapeHandler): () => void {
  escapeHandlers.push(handler)
  return () => {
    const idx = escapeHandlers.lastIndexOf(handler)
    if (idx !== -1) {
      escapeHandlers.splice(idx, 1)
    }
  }
}

export function useEscapeKeyHandler(handler: () => boolean, active = true): void {
  const handlerRef = useRef(handler)
  handlerRef.current = handler

  useEffect(() => {
    if (!active) return undefined
    return registerEscapeHandler(() => handlerRef.current())
  }, [active])
}

export const ZEN_ESCAPE_BLOCKING_SELECTORS = [
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[aria-modal="true"]',
  '[role="menu"]',
  '[role="listbox"]',
  '.modal-overlay',
  '.icon-modal-overlay',
  '.notification-wrapper',
  '.shortcut-modal-overlay',
  '.inline-lumina-overlay',
  '.inline-lumina-modal',
  '.voice-capsule-container',
  '.mermaid-lightbox-overlay.show',
  '.image-lightbox-overlay.show',
  '.cm-wiki-hover',
  '.wikilink-hover-card',
  '.hover-preview-card',
  '.context-menu',
  '.native-dropdown-menu',
  '.setting-dropdown-menu',
  '.calender-dropdown-menu',
  '.bc-dropdown-card',
  '.bc-outline-dropdown-card',
  '.lumina-analytics-dropdown',
  '.lumina-session-menu',
  '.studio-dropdown-menu',
  '.lumina-term-profile-dropdown',
  '.vault-stats-popover',
  '.email-dropdown-container',
  '.accent-dropdown-menu',
  '.lumina-canvas-shapes-menu',
  '.lumina-canvas-selection-toolbar',
  '.vs-find-part',
  '.editor-slash-palette',
  '.slash-menu-container',
  '.mention-menu-container',
  '.cm-tooltip-autocomplete',
  '.cm-image-widget-wrapper.is-source-mode',
  '.cm-table-cell-selected',
  '.cm-atomic-table-menu-backdrop',
  '.lumina-recorder-panel',
  '.lumina-recorder-preview',
  '.lumina-recorder-countdown',
  '.lumina-backdrop-popover'
].join(', ')

function isElementVisible(el: Element): boolean {
  if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true') {
    return false
  }
  if (el.closest('[hidden], [aria-hidden="true"]')) {
    return false
  }
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const style = window.getComputedStyle(el)
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false
    }
  }
  return true
}

function isBlockingEditableControl(el: HTMLElement | null): boolean {
  if (!el) return false
  if (el.closest('.xterm, .lumina-terminal, .xterm-helper-textarea')) {
    return true
  }
  const tag = el.tagName?.toUpperCase()
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true
  }
  if (el.isContentEditable || Boolean(el.closest('[contenteditable="true"]'))) {
    if (el.closest('.cm-atomic-table-cell-source, .cm-atomic-table')) {
      return true
    }
    if (el.closest('.cm-content')) {
      return false
    }
    return true
  }
  return false
}

export function hasOpenEscapeConsumer(e?: KeyboardEvent): boolean {
  if (typeof document === 'undefined') return false

  if (typeof window !== 'undefined' && (window as any).__isRecordingShortcut) {
    return true
  }

  const recorderNodes = document.querySelectorAll(
    '.shortcut-recording, .shortcut-inline-input, .shortcut-modal-overlay'
  )
  for (let i = 0; i < recorderNodes.length; i++) {
    if (isElementVisible(recorderNodes[i])) {
      return true
    }
  }

  if (isBlockingEditableControl(document.activeElement as HTMLElement | null)) {
    return true
  }
  if (e?.target instanceof HTMLElement && isBlockingEditableControl(e.target)) {
    return true
  }

  const blockingOverlays = document.querySelectorAll(ZEN_ESCAPE_BLOCKING_SELECTORS)
  for (let i = 0; i < blockingOverlays.length; i++) {
    if (isElementVisible(blockingOverlays[i])) {
      return true
    }
  }

  return false
}

const isRecordingShortcutActive = (): boolean =>
  Boolean(
    (window as any).__isRecordingShortcut ||
      document.querySelector('.shortcut-recording, .shortcut-inline-input, .shortcut-modal-overlay')
  )

const isMacPlatform = (): boolean =>
  typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || navigator.userAgent)

const handleGlobalKeyDown = (e: KeyboardEvent): void => {
  // On Windows/Linux, an un-prevented bare Alt keydown/keyup activates the
  // native menu-bar focus mode and steals focus from the document, causing the
  // next Alt press or shortcut (e.g. Ctrl+P) to be swallowed on the first press.
  // Skip on macOS so Option-key diacritic composition remains untouched.
  if (
    !isMacPlatform() &&
    e.key === 'Alt' &&
    !e.ctrlKey &&
    !e.metaKey &&
    !isRecordingShortcutActive()
  ) {
    e.preventDefault()
    return
  }

  if (e.key === 'Escape' || e.key === 'Esc') {
    // Shortcut recorders own Escape while they are active.
    if (isRecordingShortcutActive()) {
      blockedZenEscapeEvents.add(e)
      return
    }

    // 1. Check topmost ephemeral hover cards first
    const hoverCard = document.querySelector('.cm-wiki-hover, .wikilink-hover-card, .hover-preview-card')
    if (hoverCard) {
      blockedZenEscapeEvents.add(e)
      e.preventDefault()
      e.stopPropagation()
      e.stopImmediatePropagation()
      window.dispatchEvent(new CustomEvent('close-hover-card'))
      hoverCard.remove()
      return
    }

    // 2. Lightboxes (Mermaid or Image Lightbox)
    const lightbox = document.querySelector('.mermaid-lightbox-overlay.show, .image-lightbox-overlay.show')
    if (lightbox) {
      blockedZenEscapeEvents.add(e)
      e.preventDefault()
      e.stopPropagation()
      e.stopImmediatePropagation()
      window.dispatchEvent(new CustomEvent('close-lightbox'))
      return
    }

    // 3. Process registered stack-based handlers in strict LIFO order
    let handledByStack = false
    for (let i = escapeHandlers.length - 1; i >= 0; i--) {
      const handler = escapeHandlers[i]
      const handled = handler(e)
      if (handled) {
        handledByStack = true
        blockedZenEscapeEvents.add(e)
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        break
      }
    }

    // Snapshot pre-dispatch open overlays before bubble-phase handlers mutate/close them
    if (!handledByStack && (e.isComposing || e.keyCode === 229 || hasOpenEscapeConsumer(e))) {
      blockedZenEscapeEvents.add(e)
    }
  }
}

const handleZenModeEscapeBubble = (e: KeyboardEvent): void => {
  if (e.key !== 'Escape' && e.key !== 'Esc') return
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
  if (e.isComposing || e.keyCode === 229) return
  if (e.defaultPrevented || blockedZenEscapeEvents.has(e)) return
  if (hasOpenEscapeConsumer(e)) return

  const settingsState = useSettingsStore.getState()
  if (settingsState.settings?.zenMode?.enabled === true) {
    e.preventDefault()
    e.stopPropagation()
    void settingsState.exitZenMode()
  }
}

const handleGlobalKeyUp = (e: KeyboardEvent): void => {
  if (
    !isMacPlatform() &&
    e.key === 'Alt' &&
    !e.ctrlKey &&
    !e.metaKey &&
    !isRecordingShortcutActive()
  ) {
    e.preventDefault()
  }
}

// Single singleton listener for shortcuts forwarded from embedded Lumina Browser WebViews
// so multiple mounted `useKeyboardShortcuts` hooks never fire `switchSurfaceFocus` / `nudgeDockWidth`
// multiple times for a single keypress.
let browserShortcutListenerInitialized = false
function ensureBrowserShortcutListener(): void {
  if (browserShortcutListenerInitialized) return
  if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) return
  browserShortcutListenerInitialized = true
  void import('@tauri-apps/api/event')
    .then(async ({ listen }) => {
      await listen<{ action?: string }>('lumina-browser:shortcut', (ev) => {
        const action = ev.payload?.action
        if (action === 'resize-left' || action === 'resize-right') {
          const dir: 'left' | 'right' = action === 'resize-left' ? 'left' : 'right'
          useBrowserStore.getState().nudgeDockWidth(dir, 16)
        } else if (action === 'focus-left' || action === 'focus-right') {
          const dir: 'left' | 'right' = action === 'focus-left' ? 'left' : 'right'
          switchSurfaceFocus(dir, 'browser')
        } else if (action === 'toggle-browser') {
          useBrowserStore.getState().toggleDock()
        }
      })
    })
    .catch(() => {
      browserShortcutListenerInitialized = false
    })
}

// Single singleton listeners for Escape stack + bare Alt guard (capture) and Zen Mode fallback exit (bubble)
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', handleGlobalKeyDown, { capture: true })
  window.addEventListener('keyup', handleGlobalKeyUp, { capture: true })
  window.addEventListener('keydown', handleZenModeEscapeBubble, false)
  ensureBrowserShortcutListener()
}

/**
 * Checks if a KeyboardEvent matches a given shortcut key combination string.
 * Example shortcut strings: "Ctrl + S", "Ctrl + Shift + F", "Shift + Alt + V", "Win + Shift + ."
 */
export function matchesShortcut(e: KeyboardEvent, shortcutStr: string): boolean {
  if (!shortcutStr || shortcutStr === 'disabled') return false

  const parts = shortcutStr
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean)

  let reqCtrl = false
  let reqShift = false
  let reqAlt = false
  let reqMeta = false
  let reqKey = ''

  for (const part of parts) {
    const p = part.toLowerCase()
    if (p === 'ctrl' || p === 'control' || p === 'cntl' || p === 'ctl' || p === 'cmd' || p === 'command') {
      reqCtrl = true
    } else if (p === 'shift') reqShift = true
    else if (p === 'alt' || p === 'option') reqAlt = true
    else if (p === 'win' || p === 'meta' || p === 'super') reqMeta = true
    else reqKey = part
  }

  // Platform-aware modifier mapping:
  // On macOS, primary modifier ("Ctrl" / "Cmd") maps to Command (metaKey) and "Win" maps to Control (ctrlKey).
  // On Windows & Linux, primary modifier maps to Control (ctrlKey) and "Win"/"Super" maps to Meta (metaKey).
  const isMac = isMacPlatform()
  const wantsCtrlKey = isMac ? reqMeta : reqCtrl
  const wantsMetaKey = isMac ? reqCtrl : reqMeta

  if (Boolean(wantsCtrlKey) !== Boolean(e.ctrlKey)) return false
  if (Boolean(wantsMetaKey) !== Boolean(e.metaKey)) return false

  // Main key matching
  const targetKey = reqKey.toLowerCase()
  const eventKey = e.key.toLowerCase()

  // For slash or question mark:
  // Note: On standard US layouts, '?' is Shift + '/'.
  // If targetKey is '?', it requires shift (either explicit 'Shift + ?' or implied by '?').
  // If targetKey is '/', it should only match without shift unless reqShift is explicitly true.
  const isTargetSlashOrQuestion = targetKey === '/' || targetKey === '?'
  if (isTargetSlashOrQuestion) {
    const isEventSlashOrQuestion =
      eventKey === '/' ||
      eventKey === '?' ||
      e.code === 'Slash' ||
      e.code === 'NumpadDivide' ||
      eventKey === 'divide'
    if (!isEventSlashOrQuestion) return false

    const expectsShift = reqShift || targetKey === '?'
    if (expectsShift !== Boolean(e.shiftKey)) return false
    if (Boolean(reqAlt) !== Boolean(e.altKey)) return false
    return true
  }

  // Dedicated robust semicolon matching (handles ':' shifted key and Semicolon code)
  const isSemicolonTarget = targetKey === ';' || targetKey === ':' || targetKey === 'semicolon'
  if (isSemicolonTarget) {
    const isSemicolonEvent =
      eventKey === ';' ||
      eventKey === ':' ||
      e.code === 'Semicolon' ||
      e.keyCode === 186 ||
      e.keyCode === 59
    if (!isSemicolonEvent) return false
    if (Boolean(reqShift) !== Boolean(e.shiftKey)) return false
    if (Boolean(reqAlt) !== Boolean(e.altKey)) return false
    return true
  }

  if (Boolean(reqShift) !== Boolean(e.shiftKey)) return false
  if (Boolean(reqAlt) !== Boolean(e.altKey)) return false

  if (targetKey === 'space' || targetKey === ' ') {
    return e.code === 'Space' || eventKey === ' ' || eventKey === 'space'
  }
  if (targetKey === 'tab') {
    return e.key === 'Tab' || e.code === 'Tab'
  }
  if (targetKey === 'backspace') {
    return eventKey === 'backspace' || e.code === 'Backspace'
  }
  if (targetKey === 'delete') {
    return eventKey === 'delete' || e.code === 'Delete'
  }
  if (targetKey === 'enter') {
    return eventKey === 'enter' || e.code === 'Enter' || e.code === 'NumpadEnter'
  }
  if (targetKey === 'up' || targetKey === 'arrowup') {
    return eventKey === 'arrowup' || e.code === 'ArrowUp'
  }
  if (targetKey === 'down' || targetKey === 'arrowdown') {
    return eventKey === 'arrowdown' || e.code === 'ArrowDown'
  }
  if (targetKey === 'left' || targetKey === 'arrowleft') {
    return eventKey === 'arrowleft' || e.code === 'ArrowLeft'
  }
  if (targetKey === 'right' || targetKey === 'arrowright') {
    return eventKey === 'arrowright' || e.code === 'ArrowRight'
  }
  if (targetKey === '.') {
    return eventKey === '.' || eventKey === '>' || e.code === 'Period'
  }
  if (targetKey === ',') {
    return eventKey === ',' || eventKey === '<' || e.code === 'Comma'
  }
  if (targetKey === '\\') {
    return eventKey === '\\' || eventKey === '|' || e.code === 'Backslash'
  }
  if (targetKey === '`') {
    return eventKey === '`' || eventKey === '~' || e.code === 'Backquote'
  }
  if (targetKey === '-') {
    return eventKey === '-' || eventKey === '_' || e.code === 'Minus'
  }
  if (targetKey === '=') {
    return eventKey === '=' || eventKey === '+' || e.code === 'Equal'
  }
  if (targetKey === '[') {
    return eventKey === '[' || eventKey === '{' || e.code === 'BracketLeft'
  }
  if (targetKey === ']') {
    return eventKey === ']' || eventKey === '}' || e.code === 'BracketRight'
  }
  if (targetKey === "'") {
    return eventKey === "'" || eventKey === '"' || e.code === 'Quote'
  }

  // Alphabetic / numeric / other keys
  if (eventKey === targetKey) return true
  if (e.code.toLowerCase() === `key${targetKey}`) return true
  if (e.code.toLowerCase() === `digit${targetKey}`) return true

  return false
}

/**
 * Returns current shortcut key string for a given shortcut ID from settings or defaults.
 */
export function getActiveShortcutKey(id: string, customShortcuts?: ShortcutMap): string {
  if (customShortcuts && customShortcuts[id]) {
    // If the saved shortcut is the old deprecated default 'Ctrl + Shift + /', migrate to new default
    if (id === 'canvasDrawer' && customShortcuts[id] === 'Ctrl + Shift + /') {
      return 'Ctrl + Shift + ;'
    }
    return customShortcuts[id]
  }
  const def = DEFAULT_SHORTCUTS.find((s) => s.id === id)
  return def ? def.defaultKey : ''
}

export const useKeyboardShortcuts = (shortcuts: KeyboardShortcutHandlers): void => {
  const shortcutsRef = useRef<KeyboardShortcutHandlers>(shortcuts)

  useEffect(() => {
    shortcutsRef.current = shortcuts
  }, [shortcuts])

  // Escape stack registration
  useEffect(() => {
    if (!shortcuts.onEscape) return

    const wrappedHandler: EscapeHandler = (e) => {
      if (shortcutsRef.current.onEscape) {
        return shortcutsRef.current.onEscape(e) ?? true
      }
      return false
    }

    escapeHandlers.push(wrappedHandler)

    return () => {
      const index = escapeHandlers.indexOf(wrappedHandler)
      if (index !== -1) {
        escapeHandlers.splice(index, 1)
      }
    }
  }, [!shortcuts.onEscape])

  // Dynamic Keydown shortcuts listener
  useEffect(() => {
    let glideRafId: number | null = null
    let glideDir: 'left' | 'right' | null = null
    let glideTarget: 'lumina' | 'browser' = 'lumina'
    let glideLastTs = 0
    let glideDelayTimer: ReturnType<typeof setTimeout> | null = null
    const GLIDE_PX_PER_SEC = 520

    const resolveResizeTarget = (): 'lumina' | 'browser' => {
      const browserOpen = useBrowserStore.getState().isDockOpen
      const luminaOpen = useLuminaDockStore.getState().isOpen
      const surface =
        typeof document !== 'undefined'
          ? document.querySelector('.lumina-backdrop-stage')?.getAttribute('data-active-surface')
          : null
      if (browserOpen && (surface === 'browser' || !luminaOpen)) {
        return 'browser'
      }
      return 'lumina'
    }

    const stopDockResizeGlide = (): void => {
      if (glideDelayTimer) {
        clearTimeout(glideDelayTimer)
        glideDelayTimer = null
      }
      if (glideRafId !== null) {
        cancelAnimationFrame(glideRafId)
        glideRafId = null
      }
      glideDir = null
      useLuminaDockStore.getState().settleKeyboardResize()
      useBrowserStore.getState().settleKeyboardResize()
    }

    const startDockResizeGlide = (dir: 'left' | 'right', target: 'lumina' | 'browser'): void => {
      if (
        glideDir === dir &&
        glideTarget === target &&
        (glideRafId !== null || glideDelayTimer !== null)
      ) {
        return
      }
      stopDockResizeGlide()
      glideDir = dir
      glideTarget = target
      // Short 130ms grace before continuous 60fps glide so single taps feel crisp & animated
      glideDelayTimer = setTimeout(() => {
        glideDelayTimer = null
        if (glideDir !== dir) return
        if (target === 'browser') {
          useBrowserStore.getState().setKeyboardResizing(true)
        } else {
          useLuminaDockStore.getState().setKeyboardResizing(true)
        }
        glideLastTs = performance.now()
        const tick = (now: number) => {
          if (glideDir !== dir) return
          const dt = Math.min(0.05, Math.max(0.004, (now - glideLastTs) / 1000))
          glideLastTs = now
          const step = Math.max(1, Math.round(GLIDE_PX_PER_SEC * dt))
          if (target === 'browser') {
            const browser = useBrowserStore.getState()
            const beforeOpen = browser.isDockOpen
            browser.nudgeDockWidth(dir, step)
            if (beforeOpen && !useBrowserStore.getState().isDockOpen) {
              stopDockResizeGlide()
              return
            }
          } else {
            const dock = useLuminaDockStore.getState()
            const beforeOpen = dock.isOpen
            dock.nudgeWidth(dir, step)
            if (beforeOpen && !useLuminaDockStore.getState().isOpen) {
              // Just crossed close threshold -> let the 240ms CSS curtain glide finish smoothly
              stopDockResizeGlide()
              return
            }
          }
          glideRafId = requestAnimationFrame(tick)
        }
        glideRafId = requestAnimationFrame(tick)
      }, 130)
    }

    const handleKeyUp = (e: KeyboardEvent): void => {
      if (
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight' ||
        e.key === 'Alt' ||
        e.key === 'Shift'
      ) {
        stopDockResizeGlide()
      }
    }

    ensureBrowserShortcutListener()

    const handleOtherKeys = (e: KeyboardEvent): void => {
      // Never trigger any shortcut if user is currently recording a new shortcut
      if (
        (window as any).__isRecordingShortcut ||
        document.querySelector('.shortcut-recording, .shortcut-inline-input, .shortcut-modal-overlay') ||
        (document.activeElement as HTMLElement)?.closest?.('.shortcut-inline-container, .shortcut-modal')
      ) {
        return
      }

      // Canvas Focus Lock: keep all input strictly inside the Canvas (block opening anything outside)
      if ((window as any).__luminaCanvasFocusLocked) {
        const isMetaEsc =
          (e.ctrlKey || e.metaKey) &&
          ['p', 'k', ',', 'n', 'o', 'j', 'b', 'f', 't', '\\'].includes(e.key.toLowerCase())
        if (isMetaEsc) {
          e.preventDefault()
          e.stopPropagation()
          e.stopImmediatePropagation()
        }
        return
      }

      // Always block WebView2/Chromium's native Print dialog on Ctrl+P / Cmd+P
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'p') {
        e.preventDefault()
      }

      const userShortcuts = useSettingsStore.getState().settings.shortcuts || {}
      const getKey = (id: string): string => getActiveShortcutKey(id, userShortcuts)

      // Switch focus left/right across open surfaces (Editor ↔ Lumina AI ↔ Browser)
      // while preserving cursor position (default: Alt + Left / Right; customizable in Settings)
      const isFocusSurfaceLeft = matchesShortcut(e, getKey('focusSurfaceLeft'))
      const isFocusSurfaceRight =
        !isFocusSurfaceLeft && matchesShortcut(e, getKey('focusSurfaceRight'))
      if (isFocusSurfaceLeft || isFocusSurfaceRight) {
        const dir: 'left' | 'right' = isFocusSurfaceLeft ? 'left' : 'right'
        if (switchSurfaceFocus(dir)) {
          e.preventDefault()
          e.stopPropagation()
          e.stopImmediatePropagation()
          return
        }
      }

      // Smooth 60fps hold-to-resize / open / close for focused Dock (Lumina AI or Lumina Browser)
      // (default: Shift + Alt + Left / Right; Shift + Option on macOS)
      const isResizeLeft = matchesShortcut(e, getKey('resizeLuminaLeft'))
      const isResizeRight = !isResizeLeft && matchesShortcut(e, getKey('resizeLuminaRight'))
      if (isResizeLeft || isResizeRight) {
        const dir: 'left' | 'right' = isResizeLeft ? 'left' : 'right'
        const target = resolveResizeTarget()

        if (target === 'browser') {
          const browser = useBrowserStore.getState()
          const wasOpen = browser.isDockOpen
          if (!e.repeat) {
            const handled = browser.nudgeDockWidth(dir)
            if (handled) {
              if (wasOpen && useBrowserStore.getState().isDockOpen) {
                startDockResizeGlide(dir, 'browser')
              }
              e.preventDefault()
              e.stopPropagation()
              e.stopImmediatePropagation()
              return
            }
          } else {
            if (useBrowserStore.getState().isDockOpen) {
              startDockResizeGlide(dir, 'browser')
            }
            e.preventDefault()
            e.stopPropagation()
            e.stopImmediatePropagation()
            return
          }
        } else {
          const dock = useLuminaDockStore.getState()
          const wasOpen = dock.isOpen

          if (!e.repeat) {
            const handled = dock.nudgeWidth(dir)
            if (handled) {
              if (wasOpen && useLuminaDockStore.getState().isOpen) {
                startDockResizeGlide(dir, 'lumina')
              }
              e.preventDefault()
              e.stopPropagation()
              e.stopImmediatePropagation()
              return
            }
          } else {
            if (useLuminaDockStore.getState().isOpen) {
              startDockResizeGlide(dir, 'lumina')
            }
            e.preventDefault()
            e.stopPropagation()
            e.stopImmediatePropagation()
            return
          }
        }
      }

      // Prevent keyboard auto-repeat from triggering other actions repeatedly
      if (e.repeat) return

      // When focus is inside the terminal, pass through all typing and keys to the shell,
      // only intercepting global shell-escape shortcuts (Ctrl+J, Ctrl+,, Ctrl+P, Ctrl+Shift+P).
      const isInsideTerminal = !!(document.activeElement as HTMLElement)?.closest?.('.xterm, .lumina-terminal, .xterm-helper-textarea')
      if (isInsideTerminal) {
        if (matchesShortcut(e, getKey('toggleTerminal')) && shortcutsRef.current.onToggleTerminal) {
          e.preventDefault()
          e.stopPropagation()
          shortcutsRef.current.onToggleTerminal()
          return
        }
        const termSettingsKey = getKey('settings') || 'Ctrl + ,'
        const termQuickKey = getKey('quickSearch') || 'Ctrl + P'
        const termCmdKey =
          userShortcuts['commandPalette'] || userShortcuts['commandMode'] || 'Ctrl + Shift + P'
        if (matchesShortcut(e, termSettingsKey) && shortcutsRef.current.onToggleSettings) {
          e.preventDefault()
          e.stopPropagation()
          e.stopImmediatePropagation()
          shortcutsRef.current.onToggleSettings()
          return
        }
        if (matchesShortcut(e, termQuickKey) && shortcutsRef.current.onTogglePalette) {
          e.preventDefault()
          e.stopPropagation()
          e.stopImmediatePropagation()
          shortcutsRef.current.onTogglePalette()
          return
        }
        if (
          matchesShortcut(e, termCmdKey) &&
          (shortcutsRef.current.onTogglePaletteCommandMode ||
            shortcutsRef.current.onToggleCommandPalette)
        ) {
          e.preventDefault()
          e.stopPropagation()
          e.stopImmediatePropagation()
          if (shortcutsRef.current.onTogglePaletteCommandMode) {
            shortcutsRef.current.onTogglePaletteCommandMode()
          } else {
            shortcutsRef.current.onToggleCommandPalette?.()
          }
          return
        }
        return
      }

      // Tab Navigation (Ctrl+Tab / Ctrl+Shift+Tab)
      if (matchesShortcut(e, getKey('previousTab')) && shortcutsRef.current.onPreviousTab) {
        e.preventDefault()
        e.stopPropagation()
        shortcutsRef.current.onPreviousTab()
        return
      }
      if (matchesShortcut(e, getKey('nextTab')) && shortcutsRef.current.onNextTab) {
        e.preventDefault()
        e.stopPropagation()
        shortcutsRef.current.onNextTab()
        return
      }

      // Direct Tab Navigation (Ctrl+1 through Ctrl+9)
      const isPrimary = (e.ctrlKey || e.metaKey) && !e.altKey
      if (isPrimary && !e.shiftKey && e.key >= '1' && e.key <= '9' && shortcutsRef.current.onSelectTabByIndex) {
        const tabIndex = parseInt(e.key, 10) - 1
        e.preventDefault()
        e.stopPropagation()
        shortcutsRef.current.onSelectTabByIndex(tabIndex)
        return
      }

      // Global Search
      if (matchesShortcut(e, getKey('globalSearch')) && shortcutsRef.current.onGlobalSearch) {
        e.preventDefault()
        e.stopPropagation()
        shortcutsRef.current.onGlobalSearch()
        return
      }

      // Focus Breadcrumbs
      if (matchesShortcut(e, getKey('focusBreadcrumbs'))) {
        e.preventDefault()
        e.stopPropagation()
        if (shortcutsRef.current.onFocusBreadcrumbs) {
          shortcutsRef.current.onFocusBreadcrumbs()
        } else {
          window.dispatchEvent(new CustomEvent('focus-breadcrumbs'))
        }
        return
      }

      // Change Note / Tab Icon
      if (matchesShortcut(e, getKey('changeIcon')) && shortcutsRef.current.onChangeIcon) {
        e.preventDefault()
        e.stopPropagation()
        shortcutsRef.current.onChangeIcon()
        return
      }

      // Save
      if (matchesShortcut(e, getKey('save')) && shortcutsRef.current.onSave) {
        e.preventDefault()
        shortcutsRef.current.onSave()
        return
      }

      // Quick Search (Palette — Ctrl+P on Windows/Linux, Cmd+P on macOS)
      if (matchesShortcut(e, getKey('quickSearch')) && shortcutsRef.current.onTogglePalette) {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        shortcutsRef.current.onTogglePalette()
        return
      }

      // Zen Mode (Ctrl + .)
      if (matchesShortcut(e, getKey('zenMode'))) {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        const now = Date.now()
        const last = (window as any).__lastZenDispatch || 0
        if (now - last < 400) return
        ;(window as any).__lastZenDispatch = now

        if (shortcutsRef.current.onToggleZenMode) {
          shortcutsRef.current.onToggleZenMode()
        } else {
          useSettingsStore.getState().toggleZenMode()
        }
        return
      }

      // Command Mode Palette (Ctrl+Shift+P on Windows/Linux, Cmd+Shift+P on macOS)
      // Only intercept on the shortcut owner that actually provides a command-palette handler,
      // and stopImmediatePropagation so CommandPalette's input onKeyDown never double-toggles.
      const commandModeKey =
        userShortcuts['commandPalette'] || userShortcuts['commandMode'] || 'Ctrl + Shift + P'
      const hasCommandPaletteHandler = Boolean(
        shortcutsRef.current.onTogglePaletteCommandMode ||
          shortcutsRef.current.onToggleCommandPalette
      )
      if (hasCommandPaletteHandler && matchesShortcut(e, commandModeKey)) {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        if (shortcutsRef.current.onTogglePaletteCommandMode) {
          shortcutsRef.current.onTogglePaletteCommandMode()
        } else if (shortcutsRef.current.onToggleCommandPalette) {
          shortcutsRef.current.onToggleCommandPalette()
        }
        return
      }

      // Open File
      if (matchesShortcut(e, getKey('openFile')) && shortcutsRef.current.onOpenFile) {
        e.preventDefault()
        shortcutsRef.current.onOpenFile()
        return
      }

      // Global Floating Live Voice Window (replaces Spotlight)
      if (matchesShortcut(e, getKey('spotlight'))) {
        e.preventDefault()
        e.stopPropagation()
        void import('@tauri-apps/api/core')
          .then(({ invoke }) => invoke('toggle_live_voice_window'))
          .catch(() => {
            window.dispatchEvent(new CustomEvent('toggle-live-voice'))
          })
        return
      }

      // Settings (Ctrl + , / Cmd + ,) — works from any focused surface
      const settingsKey = getKey('settings') || 'Ctrl + ,'
      if (matchesShortcut(e, settingsKey) && shortcutsRef.current.onToggleSettings) {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        shortcutsRef.current.onToggleSettings()
        return
      }

      // New Note
      if (matchesShortcut(e, getKey('newNote')) && shortcutsRef.current.onNew) {
        e.preventDefault()
        shortcutsRef.current.onNew()
        return
      }

      // New Folder
      if (matchesShortcut(e, getKey('newFolder')) && shortcutsRef.current.onNewFolder) {
        e.preventDefault()
        shortcutsRef.current.onNewFolder()
        return
      }

      // Block native WebView2/Chromium "Find Previous" (Ctrl+Shift+G) globally so it never opens
      // the browser find bar (Canvas uses Ctrl+Shift+G for Ungroup Selection).
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'g') {
        e.preventDefault()
        return
      }

      // Open Docs (Ctrl+Alt+D — leaves Ctrl+D free for Canvas Duplicate and Ctrl+Shift+D for Delete Note)
      const docsKey = getKey('openDocs') || 'Ctrl + Alt + D'
      if (matchesShortcut(e, docsKey) && shortcutsRef.current.onOpenDocs) {
        e.preventDefault()
        shortcutsRef.current.onOpenDocs()
        return
      }

      // Spatial Canvas Tab (Ctrl + Shift + ;)
      const isSemicolonCode =
        e.code === 'Semicolon' ||
        e.key === ';' ||
        e.key === ':' ||
        e.keyCode === 186 ||
        e.keyCode === 59
      const isDirectCanvasDefault =
        (e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && isSemicolonCode
      const matchesCustom =
        matchesShortcut(e, getKey('canvasDrawer')) || matchesShortcut(e, getKey('canvas'))

      if (isDirectCanvasDefault || matchesCustom) {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        const now = Date.now()
        if ((window as any).__lastCanvasDispatch && now - (window as any).__lastCanvasDispatch < 300) {
          return
        }
        ;(window as any).__lastCanvasDispatch = now
        if (shortcutsRef.current.onToggleCanvas) {
          shortcutsRef.current.onToggleCanvas()
        } else if (shortcutsRef.current.onToggleCanvasDrawer) {
          shortcutsRef.current.onToggleCanvasDrawer()
        } else {
          window.dispatchEvent(new CustomEvent('open-canvas-tab'))
        }
        return
      }

      // Keyboard Shortcuts Dialog (Ctrl + / or Ctrl + ? / Cmd + ? on macOS)
      const shortcutsBinding = getKey('shortcuts')
      const isCtrlQuestion =
        shortcutsBinding === 'Ctrl + /' &&
        (matchesShortcut(e, 'Ctrl + Shift + /') || matchesShortcut(e, 'Ctrl + Shift + ?'))
      if ((matchesShortcut(e, shortcutsBinding) || isCtrlQuestion) && shortcutsRef.current.onOpenShortcuts) {
        e.preventDefault()
        e.stopPropagation()
        shortcutsRef.current.onOpenShortcuts()
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => {
            window.dispatchEvent(new CustomEvent('focus-shortcuts-search'))
          })
        } else {
          window.dispatchEvent(new CustomEvent('focus-shortcuts-search'))
        }
        return
      }

      // Toggle Theme
      if (matchesShortcut(e, getKey('toggleTheme')) && shortcutsRef.current.onToggleTheme) {
        e.preventDefault()
        shortcutsRef.current.onToggleTheme()
        return
      }

      // Delete Note
      if (matchesShortcut(e, getKey('deleteNote')) && shortcutsRef.current.onDelete) {
        e.preventDefault()
        shortcutsRef.current.onDelete()
        return
      }

      // Reveal in Explorer
      if (matchesShortcut(e, getKey('revealInExplorer')) && shortcutsRef.current.onRevealInExplorer) {
        e.preventDefault()
        e.stopPropagation()
        shortcutsRef.current.onRevealInExplorer()
        return
      }

      // Rename
      if (matchesShortcut(e, getKey('rename')) && shortcutsRef.current.onRename) {
        e.preventDefault()
        e.stopPropagation()
        shortcutsRef.current.onRename()
        return
      }

      // Toggle Inspector
      if (matchesShortcut(e, getKey('toggleInspector')) && shortcutsRef.current.onToggleInspector) {
        e.preventDefault()
        e.stopPropagation()
        shortcutsRef.current.onToggleInspector()
        return
      }

      // Toggle the right sidebar directly to its outline pane.
      if (matchesShortcut(e, getKey('toggleOutline')) && shortcutsRef.current.onToggleOutline) {
        e.preventDefault()
        e.stopPropagation()
        shortcutsRef.current.onToggleOutline()
        return
      }

      // Graph View
      if (matchesShortcut(e, getKey('graphView')) && shortcutsRef.current.onToggleGraph) {
        e.preventDefault()
        shortcutsRef.current.onToggleGraph()
        return
      }

      // Local Graph (Alt + G or custom)
      if (matchesShortcut(e, getKey('localGraph'))) {
        e.preventDefault()
        e.stopPropagation()
        if (shortcutsRef.current.onToggleLocalGraph) {
          shortcutsRef.current.onToggleLocalGraph()
        } else {
          window.dispatchEvent(new CustomEvent('toggle-local-graph'))
        }
        return
      }

      // Close Tab
      if (matchesShortcut(e, getKey('closeTab')) && shortcutsRef.current.onCloseTab) {
        e.preventDefault()
        e.stopPropagation()
        shortcutsRef.current.onCloseTab()
        return
      }

      // Close Window
      if (matchesShortcut(e, getKey('closeWindow')) && shortcutsRef.current.onCloseWindow) {
        e.preventDefault()
        e.stopPropagation()
        shortcutsRef.current.onCloseWindow()
        return
      }

      // Close the App (Quit)
      if (matchesShortcut(e, getKey('quitApp')) && shortcutsRef.current.onQuitApp) {
        e.preventDefault()
        e.stopPropagation()
        shortcutsRef.current.onQuitApp()
        return
      }

      // AI Chat
      if (matchesShortcut(e, getKey('aiChat')) && shortcutsRef.current.onToggleAIChat) {
        e.preventDefault()
        e.stopPropagation()
        shortcutsRef.current.onToggleAIChat()
        return
      }

      // Toggle Lumina Browser (default: Shift + Alt + \; customizable in Settings → Shortcuts)
      if (matchesShortcut(e, getKey('toggleBrowser'))) {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        const now = Date.now()
        const win = window as unknown as { __lastBrowserToggleDispatch?: number }
        if (win.__lastBrowserToggleDispatch && now - win.__lastBrowserToggleDispatch < 250) {
          return
        }
        win.__lastBrowserToggleDispatch = now
        useBrowserStore.getState().toggleDock()
        return
      }

      // Split Editor (Vertical / Horizontal)
      if (matchesShortcut(e, getKey('splitVertical'))) {
        e.preventDefault()
        e.stopPropagation()
        window.dispatchEvent(new CustomEvent('split-editor', { detail: { direction: 'vertical' } }))
        return
      }
      if (matchesShortcut(e, getKey('splitHorizontal'))) {
        e.preventDefault()
        e.stopPropagation()
        window.dispatchEvent(new CustomEvent('split-editor', { detail: { direction: 'horizontal' } }))
        return
      }

      // Voice Dictation
      if (matchesShortcut(e, getKey('voiceDictation'))) {
        e.preventDefault()
        e.stopPropagation()
        const now = Date.now()
        if (window.__lastVoiceToggleDispatch && now - window.__lastVoiceToggleDispatch < 450) {
          return
        }
        window.__lastVoiceToggleDispatch = now
        window.dispatchEvent(new CustomEvent('toggle-voice-dictation'))
        return
      }

      // Live Voice (works anywhere: Editor, Lumina Chat, Graph, Zen Mode)
      if (matchesShortcut(e, getKey('liveVoice'))) {
        e.preventDefault()
        e.stopPropagation()
        const now = Date.now()
        const win = window as unknown as { __lastLiveVoiceToggleDispatch?: number }
        if (win.__lastLiveVoiceToggleDispatch && now - win.__lastLiveVoiceToggleDispatch < 450) {
          return
        }
        win.__lastLiveVoiceToggleDispatch = now
        window.dispatchEvent(new CustomEvent('toggle-live-voice'))
        return
      }

      // Switch Workspace (customizable in Settings -> Shortcuts, default Ctrl + Alt + W)
      if (matchesShortcut(e, getKey('switchWorkspace'))) {
        e.preventDefault()
        e.stopPropagation()
        window.dispatchEvent(new CustomEvent('toggle-workspace-switcher'))
        return
      }

      // Lumina Screen Recorder (default Ctrl + Shift + R)
      if (matchesShortcut(e, getKey('toggleRecorder'))) {
        e.preventDefault()
        e.stopPropagation()
        window.dispatchEvent(new CustomEvent('toggle-lumina-recorder'))
        return
      }

      // App Backdrop Frame (default Ctrl + Alt + B)
      if (matchesShortcut(e, getKey('toggleBackdrop'))) {
        e.preventDefault()
        e.stopPropagation()
        window.dispatchEvent(new CustomEvent('toggle-app-backdrop'))
        return
      }

      // Toggle Left Sidebar
      if (matchesShortcut(e, getKey('toggleSidebar')) && shortcutsRef.current.onToggleSidebar) {
        e.preventDefault()
        shortcutsRef.current.onToggleSidebar()
        return
      }

      // Toggle Terminal (Ctrl+J or configured shortcut)
      const isPrimaryMod = (e.ctrlKey || e.metaKey) && !e.altKey
      const isDirectCtrlJ = isPrimaryMod && !e.shiftKey && (e.key === 'j' || e.key === 'J' || e.code === 'KeyJ')
      const isDirectBacktick = isPrimaryMod && !e.shiftKey && (e.key === '`' || e.code === 'Backquote')
      const isTerminalKey =
        isDirectCtrlJ ||
        isDirectBacktick ||
        matchesShortcut(e, getKey('toggleTerminal')) ||
        matchesShortcut(e, 'Ctrl + J') ||
        matchesShortcut(e, 'Ctrl + `') ||
        matchesShortcut(e, "Ctrl + '")
      if (isTerminalKey && shortcutsRef.current.onToggleTerminal) {
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        shortcutsRef.current.onToggleTerminal()
        return
      }

      // Inline AI
      if (matchesShortcut(e, getKey('inlineAI')) && shortcutsRef.current.onInlineAI) {
        e.preventDefault()
        e.stopPropagation()
        const handled = shortcutsRef.current.onInlineAI()
        if (handled) {
          e.stopPropagation()
        }
        return
      }
    }

    window.addEventListener('keydown', handleOtherKeys, { capture: true })
    window.addEventListener('keyup', handleKeyUp, { capture: true })
    window.addEventListener('blur', stopDockResizeGlide)
    return () => {
      stopDockResizeGlide()
      window.removeEventListener('keydown', handleOtherKeys, { capture: true })
      window.removeEventListener('keyup', handleKeyUp, { capture: true })
      window.removeEventListener('blur', stopDockResizeGlide)
    }
  }, [])
}

export default useKeyboardShortcuts
