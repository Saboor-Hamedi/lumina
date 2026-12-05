import { EditorView } from '@codemirror/view'
import type { Extension } from '@codemirror/state'

/**
 * =========================================================================================
 * Empty Line & Line Selection Fix Hook (`useEmptyLine.ts`)
 * =========================================================================================
 *
 * Purpose:
 * Prevents full-width rectangular selection backgrounds when double-clicking on empty lines or
 * past the end of headings/paragraphs, and ensures triple-clicks select strictly the line content
 * (line.from to line.to) without capturing the trailing newline (\n) which spills onto next lines.
 * Ensures clicks in the empty trailing space of a line clamp to line.to rather than jumping to next line.
 * =========================================================================================
 */
/**
 * Continues pointer drag-selection smoothly when a mousedown handler intercepts
 * and clamps the initial caret anchor (e.g., clicking in trailing space at the end of a line).
 */
function startPointerDragSelection(view: EditorView, anchor: number): void {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return

  const cleanup = () => {
    window.removeEventListener('mousemove', onMouseMove)
    window.removeEventListener('mouseup', cleanup)
    window.removeEventListener('blur', cleanup)
  }

  const onMouseMove = (moveEvent: MouseEvent) => {
    if ((moveEvent.buttons & 1) === 0 || (view as EditorView & { isDestroyed?: boolean }).isDestroyed) {
      cleanup()
      return
    }
    try {
      const head = view.posAtCoords({ x: moveEvent.clientX, y: moveEvent.clientY }, false)
      if (typeof head !== 'number') return
      const current = view.state.selection.main
      if (current.anchor !== anchor || current.head !== head) {
        view.dispatch({
          selection: { anchor, head },
          scrollIntoView: true,
          userEvent: 'select.pointer'
        })
      }
    } catch {
      cleanup()
    }
  }

  window.addEventListener('mousemove', onMouseMove)
  window.addEventListener('mouseup', cleanup, { once: true })
  window.addEventListener('blur', cleanup, { once: true })
}

export const emptyLineSelectionFix: Extension = EditorView.domEventHandlers({
  mousedown(e: MouseEvent, view: EditorView) {
    if (e.button !== 0) return false
    const target = e.target as HTMLElement | null
    if (!target || target.closest('.cm-atomic-table') || target.closest('.cm-button')) return false

    const lineEl = target.closest('.cm-line') as HTMLElement | null

    // Handle triple-click on mousedown BEFORE CodeMirror's default handler selects the trailing
    // newline (`line.to + 1`), eliminating the whitespace-select-then-deselect flash.
    if (e.detail === 3) {
      try {
        const rawPos =
          lineEl && typeof view.posAtDOM === 'function'
            ? view.posAtDOM(lineEl)
            : view.posAtCoords({ x: e.clientX, y: e.clientY })
        if (typeof rawPos !== 'number' || rawPos < 0) return false

        const line = view.state.doc.lineAt(rawPos)
        e.preventDefault()
        view.focus()
        view.dispatch({
          selection: { anchor: line.from, head: line.to },
          userEvent: 'select.pointer'
        })
        return true
      } catch {
        return false
      }
    }

    // Only handle primary button single clicks below
    if (e.detail > 1) return false
    if (!lineEl) return false

    try {
      const pos = view.posAtCoords({ x: e.clientX, y: e.clientY })
      if (typeof pos !== 'number') return false

      const domPos = typeof view.posAtDOM === 'function' ? view.posAtDOM(lineEl) : -1
      if (typeof domPos !== 'number' || domPos < 0) return false

      const line = view.state.doc.lineAt(domPos)

      // If clicked inside this line element but the coordinates resolved past line.to
      // (into the next line/paragraph), clamp the cursor to line.to AND preserve drag-selection!
      if (pos > line.to) {
        const anchor = e.shiftKey ? view.state.selection.main.anchor : line.to
        e.preventDefault()
        view.focus()
        view.dispatch({
          selection: { anchor, head: line.to },
          userEvent: 'select.pointer'
        })
        startPointerDragSelection(view, anchor)
        return true
      }
    } catch {
      return false
    }

    return false
  },

  dblclick(e: MouseEvent, view: EditorView) {
    try {
      const pos = view.posAtCoords({ x: e.clientX, y: e.clientY })
      if (typeof pos !== 'number') return false

      const line = view.state.doc.lineAt(pos)
      // 1. If the line is empty whitespace, collapse caret to line.from
      if (line.text.trim().length === 0) {
        e.preventDefault()
        view.dispatch({
          selection: { anchor: line.from }
        })
        return true
      }

      // 2. If double-clicking past the text on the line, simply place the caret at line.to without selecting full block
      if (pos >= line.to) {
        e.preventDefault()
        view.dispatch({
          selection: { anchor: line.to }
        })
        return true
      }
    } catch {
      return false
    }

    return false
  },

  click(e: MouseEvent) {
    // Triple-click is already handled cleanly on mousedown; suppress stray default click handling
    if (e.detail === 3) {
      e.preventDefault()
      return true
    }
    return false
  }
})

export default emptyLineSelectionFix
