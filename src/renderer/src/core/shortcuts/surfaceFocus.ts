/**
 * surfaceFocus.ts
 *
 * Spatial keyboard focus switcher across Lumina's 3 primary surfaces:
 * Editor, Lumina AI Dock, and Embedded Browser Dock (`Alt + ArrowLeft/Right`,
 * customizable in Settings → Keyboard Shortcuts).
 *
 * Computes the real left-to-right visual order matching each surface's flex
 * `order` and remembers/restores the user's cursor selection in both the
 * Editor and Lumina AI composer.
 */

import { useSettingsStore } from '../store/SettingStore'
import { useLuminaDockStore } from '../../features/AI/store/luminaDockStore'
import { useBrowserStore, type BrowserDockSide } from '../../features/browser/utils/browserStore'

export type FocusableSurface = 'editor' | 'lumina' | 'browser'

export const SURFACE_FOCUS_EVENT = 'lumina-surface-focus'

interface SavedTextSelection {
  start: number
  end: number
}

const savedSelections: Partial<Record<'editor' | 'lumina', SavedTextSelection>> = {}
let savedEditorRange: Range | null = null

function resolveBrowserFlexOrder(slot: BrowserDockSide, luminaSide: 'left' | 'right'): number {
  if (luminaSide === 'right') {
    if (slot === 'left') return 4
    if (slot === 'between') return 13
    return 22
  }
  if (slot === 'left') return 0
  if (slot === 'between') return 6
  return 15
}

/**
 * Returns all currently open surfaces sorted in their exact visual left-to-right order.
 */
export function getOrderedOpenSurfaces(): FocusableSurface[] {
  const luminaOpen = useLuminaDockStore.getState().isOpen
  const luminaSide: 'left' | 'right' =
    useSettingsStore.getState().settings?.luminaDockSide === 'left' ? 'left' : 'right'
  const browserState = useBrowserStore.getState()
  const browserOpen = browserState.isDockOpen

  const entries: Array<{ surface: FocusableSurface; order: number }> = [
    { surface: 'editor', order: 10 }
  ]

  if (luminaOpen) {
    entries.push({ surface: 'lumina', order: luminaSide === 'left' ? 2 : 18 })
  }

  if (browserOpen) {
    entries.push({
      surface: 'browser',
      order: resolveBrowserFlexOrder(browserState.dockSide, luminaSide)
    })
  }

  entries.sort((a, b) => a.order - b.order)
  return entries.map((e) => e.surface)
}

function resolveCurrentSurface(): FocusableSurface {
  if (typeof document === 'undefined') return 'editor'
  const stageAttr = document
    .querySelector('.lumina-backdrop-stage')
    ?.getAttribute('data-active-surface')

  // When a native child WebView (embedded browser) owns OS focus, `document.hasFocus()`
  // is false while `document.activeElement` in the main window may still point to a
  // previously focused Editor/Lumina element. Trust `data-active-surface` in that case.
  if (typeof document.hasFocus === 'function' && !document.hasFocus()) {
    if (stageAttr === 'browser' || stageAttr === 'lumina' || stageAttr === 'editor') {
      return stageAttr
    }
  }

  const activeEl = document.activeElement as HTMLElement | null
  if (activeEl?.closest?.('.lumina-browser-dock')) return 'browser'
  if (activeEl?.closest?.('.lumina-isolated-dock')) return 'lumina'

  if (stageAttr === 'browser' || stageAttr === 'lumina' || stageAttr === 'editor') {
    return stageAttr
  }
  return 'editor'
}

function saveCursorForSurface(surface: FocusableSurface): void {
  if (typeof document === 'undefined') return
  if (surface === 'lumina') {
    const textarea = document.querySelector(
      '.lumina-isolated-dock textarea'
    ) as HTMLTextAreaElement | null
    if (textarea) {
      savedSelections.lumina = {
        start: textarea.selectionStart ?? textarea.value.length,
        end: textarea.selectionEnd ?? textarea.value.length
      }
    }
    return
  }

  if (surface === 'editor') {
    const activeEl = document.activeElement as HTMLElement | null
    if (
      activeEl &&
      (activeEl instanceof HTMLTextAreaElement || activeEl instanceof HTMLInputElement) &&
      activeEl.closest('.lumina-backdrop-frame')
    ) {
      savedSelections.editor = {
        start: activeEl.selectionStart ?? activeEl.value.length,
        end: activeEl.selectionEnd ?? activeEl.value.length
      }
      return
    }
    const sel = window.getSelection()
    if (sel && sel.rangeCount > 0) {
      const range = sel.getRangeAt(0)
      const cmContent = document.querySelector('.lumina-backdrop-frame .cm-content')
      if (cmContent && cmContent.contains(range.startContainer)) {
        savedEditorRange = range.cloneRange()
      }
    }
  }
}

function restoreMainWindowFocusIfNeeded(fromSurface: FocusableSurface): void {
  if (fromSurface !== 'browser') return
  const api = (window as any).api
  if (api && typeof api.browserFocusMain === 'function') {
    void api.browserFocusMain().catch(() => {})
  }
}

export function focusSurface(
  target: FocusableSurface,
  fromSurface: FocusableSurface = resolveCurrentSurface()
): void {
  if (typeof document === 'undefined') return

  window.dispatchEvent(new CustomEvent(SURFACE_FOCUS_EVENT, { detail: { surface: target } }))

  if (target === 'browser') {
    const browserState = useBrowserStore.getState()
    const activeTab = browserState.tabs.find((t) => t.id === browserState.activeTabId)
    const api = (window as any).api
    if (activeTab?.url && api && typeof api.browserFocusActive === 'function') {
      const activeEl = document.activeElement as HTMLElement | null
      if (activeEl && !activeEl.closest?.('.lumina-browser-dock')) {
        activeEl.blur()
      }
      void api.browserFocusActive().catch(() => {})
      return
    }
    const input = (document.querySelector('.lumina-browser-home-input') ||
      document.querySelector('.lumina-browser-omnibox-input')) as HTMLInputElement | null
    input?.focus({ preventScroll: true })
    return
  }

  restoreMainWindowFocusIfNeeded(fromSurface)

  const applyDomFocus = () => {
    if (target === 'lumina') {
      const textarea = document.querySelector(
        '.lumina-isolated-dock textarea'
      ) as HTMLTextAreaElement | null
      if (textarea) {
        textarea.focus({ preventScroll: true })
        const saved = savedSelections.lumina
        if (saved) {
          const len = textarea.value.length
          textarea.setSelectionRange(Math.min(saved.start, len), Math.min(saved.end, len))
        }
      }
      return
    }

    // Target: editor (CodeMirror 6 remembers its exact selection on focus(); restore DOM range if needed)
    const cmContent = document.querySelector(
      '.lumina-backdrop-frame .cm-content'
    ) as HTMLElement | null
    if (cmContent) {
      cmContent.focus({ preventScroll: true })
      if (savedEditorRange && cmContent.contains(savedEditorRange.startContainer)) {
        try {
          const sel = window.getSelection()
          if (sel) {
            sel.removeAllRanges()
            sel.addRange(savedEditorRange)
          }
        } catch {
          // Ignore stale range if document changed
        }
      }
      return
    }

    const fallbackInput = document.querySelector(
      '.lumina-backdrop-frame textarea, .lumina-backdrop-frame [contenteditable="true"]'
    ) as HTMLElement | null
    fallbackInput?.focus({ preventScroll: true })
  }

  applyDomFocus()
  if (fromSurface === 'browser') {
    // Re-apply once main window HWND regains focus from child WebView2
    setTimeout(applyDomFocus, 25)
  }
}

export function switchSurfaceFocus(
  direction: 'left' | 'right',
  explicitCurrent?: FocusableSurface
): boolean {
  const ordered = getOrderedOpenSurfaces()
  if (ordered.length <= 1) return false

  const current = explicitCurrent ?? resolveCurrentSurface()
  saveCursorForSurface(current)

  const idx = ordered.indexOf(current)
  const safeIdx = idx === -1 ? 0 : idx
  const nextIdx =
    direction === 'left'
      ? (safeIdx - 1 + ordered.length) % ordered.length
      : (safeIdx + 1) % ordered.length
  const nextSurface = ordered[nextIdx]
  if (!nextSurface || nextSurface === current) return false

  focusSurface(nextSurface, current)
  return true
}
