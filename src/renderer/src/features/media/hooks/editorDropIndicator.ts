/**
 * Shared Live Editor Drop Placeholder & Smooth Edge Auto-Scroll (`editorDropIndicator.ts`)
 *
 * Used by Sidebar Images, Column Grid tiles, Standalone Images, and Grouped Carousels
 * so dragging an image anywhere across a note (even across thousands of paragraphs)
 * always shows a crisp line-snapped drop placeholder and smoothly auto-scrolls near
 * the top/bottom edges of `.editor-scroller`.
 */

import type { EditorView } from '@codemirror/view'

let indicatorEl: HTMLDivElement | null = null
let pillEl: HTMLSpanElement | null = null
let autoScrollRaf: number | null = null
let activeScroller: HTMLElement | null = null
let activeScrollDelta = 0

function stopAutoScroll(): void {
  if (autoScrollRaf !== null) {
    cancelAnimationFrame(autoScrollRaf)
    autoScrollRaf = null
  }
  activeScroller = null
  activeScrollDelta = 0
}

function tickAutoScroll(): void {
  if (!activeScroller || activeScrollDelta === 0) {
    autoScrollRaf = null
    return
  }
  activeScroller.scrollTop += activeScrollDelta
  autoScrollRaf = requestAnimationFrame(tickAutoScroll)
}

function updateEdgeAutoScroll(editorEl: HTMLElement, clientY: number): void {
  const scroller =
    (editorEl.closest('.editor-scroller') as HTMLElement | null) ||
    (editorEl.querySelector('.cm-scroller') as HTMLElement | null) ||
    editorEl
  const rect = scroller.getBoundingClientRect()
  const edgeZone = 58
  let delta = 0
  if (clientY < rect.top + edgeZone) {
    const ratio = Math.min(1, Math.max(0, (rect.top + edgeZone - clientY) / edgeZone))
    delta = -Math.round(4 + ratio * 18)
  } else if (clientY > rect.bottom - edgeZone) {
    const ratio = Math.min(1, Math.max(0, (clientY - (rect.bottom - edgeZone)) / edgeZone))
    delta = Math.round(4 + ratio * 18)
  }

  if (delta === 0) {
    stopAutoScroll()
    return
  }
  activeScroller = scroller
  activeScrollDelta = delta
  if (autoScrollRaf === null) {
    autoScrollRaf = requestAnimationFrame(tickAutoScroll)
  }
}

export function updateEditorDropIndicator(
  editorEl: HTMLElement,
  clientY: number,
  label = 'Drop image here'
): void {
  updateEdgeAutoScroll(editorEl, clientY)

  const contentEl = (editorEl.querySelector('.cm-content') as HTMLElement | null) || editorEl
  const rect = contentEl.getBoundingClientRect()
  if (rect.width <= 0) return

  const lines = contentEl.querySelectorAll<HTMLElement>('.cm-line')
  let indicatorY = Math.max(rect.top + 8, Math.min(clientY, rect.bottom - 8))
  if (lines.length > 0) {
    let snapped = false
    for (let i = 0; i < lines.length; i++) {
      const lr = lines[i].getBoundingClientRect()
      if (clientY >= lr.top && clientY <= lr.bottom) {
        indicatorY = clientY < lr.top + lr.height / 2 ? lr.top : lr.bottom
        snapped = true
        break
      }
    }
    if (!snapped) {
      const firstR = lines[0].getBoundingClientRect()
      const lastR = lines[lines.length - 1].getBoundingClientRect()
      if (clientY < firstR.top) indicatorY = firstR.top
      else if (clientY > lastR.bottom) indicatorY = lastR.bottom + 4
    }
  }

  if (!indicatorEl) {
    indicatorEl = document.createElement('div')
    indicatorEl.className = 'lumina-editor-image-drop-indicator'
    pillEl = document.createElement('span')
    pillEl.className = 'lumina-editor-image-drop-pill'
    indicatorEl.appendChild(pillEl)
    document.body.appendChild(indicatorEl)
  }
  if (pillEl && pillEl.textContent !== label) {
    pillEl.textContent = label
  }
  indicatorEl.style.left = `${rect.left}px`
  indicatorEl.style.width = `${rect.width}px`
  indicatorEl.style.top = `${indicatorY}px`
}

export function clearEditorDropIndicator(): void {
  stopAutoScroll()
  if (indicatorEl) {
    indicatorEl.remove()
    indicatorEl = null
    pillEl = null
  }
}

/**
 * Resolves a clean paragraph/line boundary offset in `view` for a viewport drop coordinate
 * so dropped images never split text mid-sentence.
 */
export function resolveEditorLineDropPos(
  view: EditorView,
  clientX: number,
  clientY: number
): { pos: number; beforeLine: boolean } {
  const doc = view.state.doc
  const contentRect = view.contentDOM.getBoundingClientRect()
  const clampedX =
    contentRect.width > 16
      ? Math.max(contentRect.left + 8, Math.min(clientX, contentRect.right - 8))
      : clientX

  // First check actual document content bounds (not `.cm-content` bottom padding!)
  // so dropping in the empty area below the last line always appends cleanly at the bottom.
  try {
    const firstBlock = view.lineBlockAt(0)
    const lastBlock = view.lineBlockAt(doc.length)
    const firstTop = view.documentTop + firstBlock.top
    const lastBottom = view.documentTop + lastBlock.bottom
    if (clientY >= lastBottom - 2) {
      return { pos: doc.length, beforeLine: false }
    }
    if (clientY <= firstTop + 2) {
      return { pos: 0, beforeLine: true }
    }
  } catch {
    // Fall through to posAtCoords
  }

  const coordsPos =
    view.posAtCoords({ x: clientX, y: clientY }) ??
    view.posAtCoords({ x: clampedX, y: clientY })
  if (coordsPos !== null) {
    const line = doc.lineAt(Math.max(0, Math.min(coordsPos, doc.length)))
    try {
      const block = view.lineBlockAt(line.from)
      const domTop = view.documentTop + block.top
      const inTopHalf = clientY < domTop + block.height / 2
      return { pos: inTopHalf ? line.from : line.to, beforeLine: inTopHalf }
    } catch {
      return { pos: line.to, beforeLine: false }
    }
  }

  return clientY >= contentRect.top + contentRect.height / 2
    ? { pos: doc.length, beforeLine: false }
    : { pos: 0, beforeLine: true }
}
