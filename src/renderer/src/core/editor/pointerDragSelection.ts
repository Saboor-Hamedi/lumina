import type { TransactionSpec } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'

type EditorViewWithDestroyed = EditorView & { isDestroyed?: boolean }

export interface PointerDragOptions {
  /** Custom dispatch wrapper (e.g. `safeDispatch` in wikilinkCaret.ts). Defaults to `view.dispatch`. */
  dispatch?: (view: EditorView, spec: TransactionSpec) => void
}

/**
 * Continues pointer drag-selection smoothly when a `mousedown` handler intercepts
 * and places/clamps the initial caret anchor (preventing CodeMirror's default drag tracker).
 *
 * Cleans up all window listeners automatically on `mouseup`, `blur`, button release, or view destroy.
 */
export function startPointerDragSelection(
  view: EditorView,
  anchor: number,
  options?: PointerDragOptions
): void {
  if (
    typeof window === 'undefined' ||
    typeof window.addEventListener !== 'function' ||
    typeof view.posAtCoords !== 'function'
  ) {
    return
  }

  const dispatchFn = options?.dispatch ?? ((v: EditorView, spec: TransactionSpec) => v.dispatch(spec))

  const cleanup = () => {
    window.removeEventListener('mousemove', onMouseMove)
    window.removeEventListener('mouseup', cleanup)
    window.removeEventListener('blur', cleanup)
  }

  const onMouseMove = (moveEvent: MouseEvent) => {
    if ((moveEvent.buttons & 1) === 0 || (view as EditorViewWithDestroyed).isDestroyed) {
      cleanup()
      return
    }
    try {
      const head = view.posAtCoords({ x: moveEvent.clientX, y: moveEvent.clientY }, false)
      if (typeof head !== 'number') return
      const current = view.state.selection?.main
      if (!current || current.anchor !== anchor || current.head !== head) {
        dispatchFn(view, {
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
