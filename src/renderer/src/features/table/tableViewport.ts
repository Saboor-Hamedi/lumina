import { Transaction } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'

/** Apply history transactions without scrolling to the restored caret. */
export function dispatchWithStableHistory(transactions: readonly Transaction[], view: EditorView): void {
  if (!transactions.some((tr) => tr.isUserEvent('undo') || tr.isUserEvent('redo') ||
    tr.isUserEvent('select.undo') || tr.isUserEvent('select.redo'))) {
    view.update(transactions)
    return
  }

  const parents: { element: HTMLElement; top: number; left: number }[] = []
  for (let el = view.dom.parentElement; el; el = el.parentElement) {
    if (el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth) {
      parents.push({ element: el, top: el.scrollTop, left: el.scrollLeft })
    }
  }
  const tables = Array.from(view.dom.querySelectorAll<HTMLElement>('.cm-atomic-table')).flatMap((table) => {
    const scroller = table.querySelector<HTMLElement>('.cm-table-scroll-container')
    if (!scroller || table.dataset.tableFrom === undefined) return []
    let from = Number(table.dataset.tableFrom)
    for (const tr of transactions) from = tr.changes.mapPos(from, 1)
    return [{ table, from, top: scroller.scrollTop, left: scroller.scrollLeft }]
  })
  let snapshot = view.scrollSnapshot()
  for (const tr of transactions) snapshot = snapshot.map(tr.changes) ?? snapshot
  const last = transactions[transactions.length - 1]
  view.update([...transactions, last.state.update({
    effects: snapshot,
    annotations: Transaction.addToHistory.of(false)
  })])

  const restoreParents = () => {
    for (const { element, top, left } of parents) {
      if (element.isConnected) {
        element.scrollTop = top
        element.scrollLeft = left
      }
    }
    const currentTables = Array.from(view.dom.querySelectorAll<HTMLElement>('.cm-atomic-table'))
    for (const saved of tables) {
      const table = saved.table.isConnected ? saved.table :
        currentTables.find((el) => Number(el.dataset.tableFrom) === saved.from)
      const scroller = table?.querySelector<HTMLElement>('.cm-table-scroll-container')
      if (scroller) {
        scroller.scrollTop = saved.top
        scroller.scrollLeft = saved.left
      }
    }
  }
  restoreParents()
  // Browser scroll anchoring may run after the widget is rebuilt.
  const cleanup = () => {
    window.removeEventListener('wheel', cancel)
    window.removeEventListener('pointerdown', cancel)
  }
  const cancel = () => { cancelAnimationFrame(frame); cleanup() }
  const frame = requestAnimationFrame(() => {
    cleanup()
    restoreParents()
  })
  window.addEventListener('wheel', cancel, { once: true, passive: true })
  window.addEventListener('pointerdown', cancel, { once: true })
}
