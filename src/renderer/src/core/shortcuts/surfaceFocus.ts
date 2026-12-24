/**
 * surfaceFocus.ts
 *
 * Spatial keyboard focus switcher between Lumina's primary surfaces:
 * Editor and Lumina AI Dock (`Alt + ArrowLeft/Right`, customizable in
 * Settings → Keyboard Shortcuts).
 */

import { useSettingsStore } from '../store/SettingStore'
import { useLuminaDockStore } from '../../features/AI/store/luminaDockStore'

export type FocusableSurface = 'editor' | 'lumina'

export const SURFACE_FOCUS_EVENT = 'lumina-surface-focus'

interface SavedTextSelection {
  start: number
  end: number
}

const savedSelections: Partial<Record<'editor' | 'lumina', SavedTextSelection>> = {}
let savedEditorRange: Range | null = null

/**
 * Returns all currently open surfaces sorted in their exact visual left-to-right order.
 */
export function getOrderedOpenSurfaces(): FocusableSurface[] {
  const luminaOpen = useLuminaDockStore.getState().isOpen
  const luminaSide: 'left' | 'right' =
    useSettingsStore.getState().settings?.luminaDockSide === 'left' ? 'left' : 'right'

  const entries: Array<{ surface: FocusableSurface; order: number }> = [
    { surface: 'editor', order: 10 }
  ]

  if (luminaOpen) {
    entries.push({ surface: 'lumina', order: luminaSide === 'left' ? 2 : 18 })
  }

  entries.sort((a, b) => a.order - b.order)
  return entries.map((e) => e.surface)
}

function resolveCurrentSurface(): FocusableSurface {
  if (typeof document === 'undefined') return 'editor'
  const activeEl = document.activeElement as HTMLElement | null
  if (activeEl?.closest?.('.lumina-isolated-dock')) return 'lumina'
  const stageAttr = document
    .querySelector('.lumina-backdrop-stage')
    ?.getAttribute('data-active-surface')
  if (stageAttr === 'lumina' || stageAttr === 'editor') {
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

export function focusSurface(target: FocusableSurface): void {
  if (typeof document === 'undefined') return

  window.dispatchEvent(new CustomEvent(SURFACE_FOCUS_EVENT, { detail: { surface: target } }))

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

  focusSurface(nextSurface)
  return true
}
