/**
 * tableContainerDispatch.ts
 *
 * Model dispatch, rAF-coalesced diffing, row appending, and cell focus navigation
 * for the table container widget.
 */
import type { EditorView } from '@codemirror/view'
import { Transaction } from '@codemirror/state'
import { isolateHistory } from '@codemirror/commands'
import {
  getCellSource,
  readModelFromDom,
  serializeTable,
  type TableCellPosition,
  type TableModel
} from '../data/tableModel'
import { TABLE_CONFIG } from '../shared/tableConfig'
import {
  cellColIndex,
  cellRowIndex,
  findCurrentTableRange,
  getAllCells,
  placeCaretAtEnd,
  scrollCellIntoView
} from './tableContainerDom'

let pendingTableDispatch: { frame: number; view: EditorView; cell: HTMLElement } | null = null
let lastTableTypingCell: HTMLElement | null = null

export function flushPendingTableDispatch(): void {
  if (pendingTableDispatch) {
    const { frame, view, cell } = pendingTableDispatch
    cancelAnimationFrame(frame)
    pendingTableDispatch = null
    dispatchModelFromDomDirect(view, cell)
  }
}

export function dispatchModel(
  view: EditorView,
  wrap: HTMLElement,
  nextModel: TableModel,
  explicitFocusInfo: TableCellPosition | null = null
): void {
  flushPendingTableDispatch()
  const range = findCurrentTableRange(view, wrap)
  if (!range) return

  const activeEl = document.activeElement
  const wasInsideTable = wrap && wrap.contains(activeEl)
  let cellInfo = explicitFocusInfo
  if (!cellInfo && wasInsideTable && activeEl) {
    const cell = activeEl.closest('th, td')
    if (cell) {
      cellInfo = {
        isHeader: cell.tagName === 'TH',
        rowIdx: cellRowIndex(cell),
        colIdx: cellColIndex(cell)
      }
    }
  }

  const next = serializeTable(nextModel)
  if (view.state.sliceDoc(range.from, range.to) === next) return
  if (explicitFocusInfo) {
    ;(wrap as HTMLElement & { __clearSelectionVisuals?: () => void }).__clearSelectionVisuals?.()
  }
  lastTableTypingCell = null
  view.dispatch({
    changes: { from: range.from, to: range.to, insert: next },
    selection: { anchor: range.from },
    annotations: [Transaction.userEvent.of('input.table'), isolateHistory.of('full')]
  })

  if (cellInfo) {
    const fromPos = range.from
    view.requestMeasure({
      read: () => null,
      write: () => {
        const tables = Array.from(view.dom.querySelectorAll<HTMLElement>('.cm-atomic-table'))
        const target = wrap?.isConnected
          ? wrap
          : tables.find((table) => findCurrentTableRange(view, table)?.from === fromPos) ||
            tables[0]
        if (!target) return
        let targetTr: HTMLTableRowElement | null = null
        if (cellInfo.isHeader) {
          targetTr = target.querySelector<HTMLTableRowElement>('thead tr')
        } else {
          const bodyRows = target.querySelectorAll<HTMLTableRowElement>(
            'tbody tr:not(.cm-table-empty-row)'
          )
          if (bodyRows.length > 0) {
            const safeBodyIdx = Math.max(0, Math.min(cellInfo.rowIdx, bodyRows.length - 1))
            targetTr = bodyRows[safeBodyIdx]
          }
        }
        if (targetTr) {
          const cells = targetTr.querySelectorAll<HTMLElement>('.cm-atomic-table-cell-source')
          if (cells.length > 0) {
            const colIdx = Math.max(0, Math.min(cellInfo.colIdx, cells.length - 1))
            const targetCell = cells[colIdx]
            if (targetCell) {
              const scrollContainer = target.querySelector<HTMLElement>(
                '.cm-table-scroll-container'
              )
              if (scrollContainer) scrollCellIntoView(scrollContainer, targetCell)
              targetCell.focus({ preventScroll: true })
              placeCaretAtEnd(targetCell)
              const td = targetCell.closest<HTMLTableCellElement>('th, td')
              if (td) target.dispatchEvent(new CustomEvent('table-cell-activated', { detail: td }))
            }
          }
        }
      }
    })
  }
}

export function dispatchModelFromDom(
  view: EditorView,
  cell: HTMLElement,
  opts: { immediate?: boolean } = {}
): void {
  if (opts.immediate) {
    flushPendingTableDispatch()
    dispatchModelFromDomDirect(view, cell)
    return
  }

  if (pendingTableDispatch) {
    if (
      pendingTableDispatch.view !== view ||
      pendingTableDispatch.cell.closest('.cm-atomic-table') !== cell.closest('.cm-atomic-table')
    ) {
      flushPendingTableDispatch()
    } else {
      cancelAnimationFrame(pendingTableDispatch.frame)
    }
  }

  const frame = requestAnimationFrame(() => {
    if (pendingTableDispatch?.frame !== frame) return
    pendingTableDispatch = null
    dispatchModelFromDomDirect(view, cell)
  })

  pendingTableDispatch = { frame, view, cell }
}

function dispatchModelFromDomDirect(view: EditorView, cell: HTMLElement): void {
  const wrap = cell.closest ? cell.closest('.cm-atomic-table') : null
  if (!wrap) return
  const range = findCurrentTableRange(view, wrap)
  if (!range) return
  const model = readModelFromDom(wrap as HTMLElement)
  const next = serializeTable(model)

  const oldText = view.state.sliceDoc(range.from, range.to)
  if (oldText === next) return

  let start = 0
  while (start < oldText.length && start < next.length && oldText[start] === next[start]) {
    start++
  }
  let endOld = oldText.length
  let endNext = next.length
  while (endOld > start && endNext > start && oldText[endOld - 1] === next[endNext - 1]) {
    endOld--
    endNext--
  }

  const newCellEdit = lastTableTypingCell !== cell
  lastTableTypingCell = cell
  view.dispatch({
    changes: {
      from: range.from + start,
      to: range.from + endOld,
      insert: next.substring(start, endNext)
    },
    selection: { anchor: range.from + start + next.substring(start, endNext).length },
    annotations: [
      Transaction.userEvent.of('input.type'),
      ...(newCellEdit ? [isolateHistory.of('before')] : [])
    ]
  })
}

export function appendRow(view: EditorView, wrap: HTMLElement, focusColIndex = 0): void {
  const model = readModelFromDom(wrap)
  model.rows.push(model.header.map(() => ''))
  dispatchModel(view, wrap, model, {
    isHeader: false,
    rowIdx: model.rows.length - 1,
    colIdx: focusColIndex
  })
}

export function moveCellFocus(
  view: EditorView,
  cell: HTMLTableCellElement,
  dir: number,
  opts: { appendOnOverflow?: boolean } = { appendOnOverflow: true }
): void {
  flushPendingTableDispatch()
  const wrap = cell.closest<HTMLElement>('.cm-atomic-table')
  if (!wrap) return
  const cells = getAllCells(wrap)
  const idx = cells.indexOf(cell)
  if (idx < 0) return
  const next = idx + dir
  if (next < 0) {
    const firstCellSource = getCellSource(cells[0])
    if (firstCellSource) {
      firstCellSource.focus({ preventScroll: true })
      const sel = firstCellSource.ownerDocument?.defaultView?.getSelection()
      if (sel) {
        const range = document.createRange()
        range.selectNodeContents(firstCellSource)
        range.collapse(true)
        sel.removeAllRanges()
        sel.addRange(range)
      }
    }
    return
  }
  if (next >= cells.length) {
    if (opts.appendOnOverflow) {
      const thead = wrap.querySelector<HTMLTableRowElement>('thead tr')
      const colCount = thead ? thead.querySelectorAll('th').length : 1
      const currentCol = cellColIndex(cell)
      const isLastCol = currentCol >= colCount - 1
      const focusCol =
        Math.abs(dir) === 1 || isLastCol
          ? 0
          : Math.max(0, currentCol >= 0 ? currentCol : idx % colCount)
      appendRow(view, wrap, focusCol)
    } else {
      const range = findCurrentTableRange(view, wrap)
      let targetPos = range
        ? range.to
        : view.posAtDOM(wrap) + TABLE_CONFIG.fallbackTablePositionOffset

      if (range) {
        if (
          targetPos < view.state.doc.length &&
          view.state.sliceDoc(targetPos, targetPos + 1) === '\n'
        ) {
          targetPos += 1
        } else if (targetPos === view.state.doc.length) {
          view.dispatch({ changes: { from: targetPos, insert: '\n' } })
          targetPos += 1
        }
      } else {
        targetPos = view.state.doc.length
      }
      view.dispatch({ selection: { anchor: targetPos } })
      view.focus()
    }
    return
  }
  const source = getCellSource(cells[next])
  if (!source) return
  const scrollContainer = wrap.querySelector<HTMLElement>('.cm-table-scroll-container')
  if (scrollContainer) {
    scrollCellIntoView(scrollContainer, source)
  }
  source.focus({ preventScroll: true })

  if (dir > 0) {
    const sel = source.ownerDocument?.defaultView?.getSelection()
    if (sel) {
      const range = document.createRange()
      range.selectNodeContents(source)
      range.collapse(true)
      sel.removeAllRanges()
      sel.addRange(range)
    }
  } else {
    placeCaretAtEnd(source)
  }
}
