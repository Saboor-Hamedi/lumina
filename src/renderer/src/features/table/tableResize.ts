import { readModelFromDom } from './tableModel'
import { TABLE_CONFIG } from './tableConfig'
import type { TableModel } from './tableModel'

type ResizeTarget = {
  type: 'column' | 'row'
  index?: number
  size: number
  cell?: HTMLTableCellElement
  row?: HTMLTableRowElement
}

const MIN_COLUMN_WIDTH = TABLE_CONFIG.minColumnWidth
const MIN_ROW_HEIGHT = TABLE_CONFIG.minRowHeight
const RESIZE_ZONE = TABLE_CONFIG.resizeGripZone

/**
 * Read the scroll container's *content-box* width, excluding scrollbar
 * gutters. With `scrollbar-gutter: stable both-edges`, this value is
 * invariant across overflow transitions — safe to cache for a drag.
 */
function getContainerContentWidth(scrollContainer: HTMLElement | null): number {
  if (!scrollContainer) return 0
  const cs = getComputedStyle(scrollContainer)
  const padL = parseFloat(cs.paddingLeft) || 0
  const padR = parseFloat(cs.paddingRight) || 0
  return scrollContainer.clientWidth - padL - padR
}

/**
 * After deleting columns, scale the remaining widths proportionally so
 * they still fill the container exactly — no blank gap on the right.
 *
 * @param {number[]} widths  - remaining widths (already spliced)
 * @param {Element}  wrap    - the .cm-atomic-table element
 * @param {number}   minColW - minimum per-column width (default MIN_COLUMN_WIDTH)
 * @returns {number[]} new widths that sum to containerWidth
 */
export function redistributeColumnWidths(
  widths: number[],
  wrap: HTMLElement,
  minColW = MIN_COLUMN_WIDTH
): number[] {
  if (!widths?.length) return widths
  const scrollContainer = wrap?.querySelector<HTMLElement>('.cm-table-scroll-container')
  const containerWidth = getContainerContentWidth(scrollContainer)
  if (!containerWidth) return widths

  const total = widths.reduce((s, w) => s + w, 0)
  if (total === containerWidth) return widths // already perfect

  const scale = containerWidth / (total || 1)
  const next: number[] = []
  let distributed = 0
  for (let i = 0; i < widths.length - 1; i++) {
    const w = Math.max(minColW, Math.round(widths[i] * scale))
    next.push(w)
    distributed += w
  }
  // Give the remainder (positive or negative rounding error) to the last column
  next.push(Math.max(minColW, containerWidth - distributed))
  return next
}

/**
 * Apply a width vector to a table and keep its outer width equal to the
 * sum of its columns.
 */
function applyWidths(table: HTMLTableElement, widths: number[]): void {
  const total = widths.reduce((s, w) => s + w, 0)
  table.style.setProperty('width', `${total}px`, 'important')
  table.style.setProperty('min-width', `${total}px`, 'important')

  for (const row of table.querySelectorAll('tr')) {
    const cells = row.children
    for (let i = 0; i < cells.length; i++) {
      const w = widths[i]
      if (w == null) continue
      const cell = cells[i] as HTMLElement
      cell.style.setProperty('width', `${w}px`, 'important')
      cell.style.setProperty('min-width', `${w}px`, 'important')
      cell.style.setProperty('max-width', `${w}px`, 'important')
    }
  }
}

/**
 * Compute a new width vector for the entire table.
 *
 * Normal drag (columnIndex ≥ 0):
 *   Pair-wise resize — dragging column `columnIndex`'s right border
 *   steals space from/gives space to column `columnIndex + 1`.
 *   `widths[columnIndex] + widths[columnIndex + 1]` is conserved, so
 *   the table's total width stays fixed and unrelated columns do not move.
 *   The slack-fill is intentionally skipped here so
 *   only the two adjacent columns change — no other column moves.
 *
 */
function computeWidthVector(initialWidths: number[], columnIndex: number, delta: number): number[] {
  const n = initialWidths.length
  const next = [...initialWidths]

  if (columnIndex >= 0 && columnIndex < n) {
    const rightNeighbor = columnIndex + 1

    if (rightNeighbor < n) {
      // ── Pair-wise resize ──────────────────────────────────────────
      // Moving the divider between column[i] and column[i+1] keeps
      // their combined width constant → total stays unchanged.
      const pairTotal = initialWidths[columnIndex] + initialWidths[rightNeighbor]
      let newLeft = Math.round(initialWidths[columnIndex] + delta)
      // Clamp so neither column falls below MIN_COLUMN_WIDTH
      newLeft = Math.max(MIN_COLUMN_WIDTH, Math.min(pairTotal - MIN_COLUMN_WIDTH, newLeft))
      next[columnIndex] = newLeft
      next[rightNeighbor] = pairTotal - newLeft
      // ── IMPORTANT: do NOT run the slack-fill below for pair-wise. ─
      // The pair conserves the total; running the slack-fill would
      // also move other columns and create the "last column jumps"
      // symptom the user sees.
      return next
    }

    // Only-column or last-column edge — just clamp (graceful fallback).
    next[columnIndex] = Math.max(MIN_COLUMN_WIDTH, Math.round(initialWidths[columnIndex] + delta))
    return next
  }

  return next
}

export function setupTableColResizing(
  wrap: HTMLElement,
  onCommit: ((model: TableModel) => void) | null = null
) {
  const table = wrap?.querySelector('table')
  if (!table) return () => {}

  let highlighted: HTMLElement[] = []
  let highlightTarget: HTMLElement | null = null
  const clearHighlight = () => {
    highlighted.forEach((el) => el.classList.remove('cm-table-resize-column-active', 'cm-table-resize-row-active'))
    highlighted = []
    highlightTarget = null
  }

  let resizeType: 'column' | 'row' | null = null
  let resizeIndex = -1
  let startCoordinate = 0
  let startSize = 0
  let activeRow: HTMLTableRowElement | null = null

  // ── Drag-session state (frozen at mousedown) ───────────────────────
  let frozenInitialWidths: number[] = [] // column widths at drag start
  let latestWidths: number[] | null = null // last applied vector, for commit
  let latestCoordinate: number | null = null

  const getResizeTarget = (event: MouseEvent): ResizeTarget | null => {
    const rows = Array.from(table.querySelectorAll<HTMLTableRowElement>('tr:not(.cm-table-empty-row)'))
    for (const row of rows) {
      const rr = row.getBoundingClientRect()
      if (event.clientY < rr.top - RESIZE_ZONE || event.clientY > rr.bottom + RESIZE_ZONE) continue
      const cells = Array.from(row.querySelectorAll<HTMLTableCellElement>('th, td'))
      // Stop at cells.length - 1: the last cell's RIGHT edge is the
      // outer table wall (fixed frame) — it must never be a resize grip.
      for (let i = 0; i < cells.length - 1; i++) {
        const rect = cells[i].getBoundingClientRect()
        if (Math.abs(event.clientX - rect.right) <= RESIZE_ZONE) {
          return { type: 'column', index: i, size: rect.width, cell: cells[i] }
        }
      }
    }
    for (const row of rows) {
      const rect = row.getBoundingClientRect()
      if (
        Math.abs(event.clientY - rect.bottom) <= RESIZE_ZONE &&
        event.clientX >= rect.left - RESIZE_ZONE &&
        event.clientX <= rect.right + RESIZE_ZONE
      ) {
        return { type: 'row', row, size: rect.height }
      }
    }
    return null
  }

  const onMouseMove = (event: MouseEvent): void => {
    if (resizeType) return
    const eventTarget = event.target
    if (!(eventTarget instanceof Element)) return
    const target = eventTarget.closest('.cm-table-scroll-container') ? getResizeTarget(event) : null
    wrap.style.cursor = target ? (target.type === 'column' ? 'col-resize' : 'row-resize') : ''
    const next = target?.cell ?? target?.row ?? null
    if (next === highlightTarget) return
    clearHighlight()
    highlightTarget = next
    if (next && target) {
      highlighted = target.type === 'column' && target.index !== undefined
        ? Array.from(table.querySelectorAll<HTMLElement>(`tr > :nth-child(${target.index + 1})`))
        : [next]
      highlighted.forEach((el) => el.classList.add(`cm-table-resize-${target.type}-active`))
    }
  }

  const onMouseDown = (event: MouseEvent): void => {
    const eventTarget = event.target
    if (!(eventTarget instanceof Element)) return
    if (event.button !== 0 || !eventTarget.closest('.cm-table-scroll-container')) return
    const target = getResizeTarget(event)
    if (!target) return

    if (target.type === 'column') {
      const targetIndex = target.index ?? -1
      const cell =
        target.cell ||
        table.querySelector<HTMLTableCellElement>(`thead th:nth-child(${targetIndex + 1})`)
      if (!cell) return
      target.size = cell.getBoundingClientRect().width

      // Keep the rendered widths as the drag baseline. Scaling them to
      // the container here shifts the divider before the pointer moves
      // whenever the table is narrower than the editor pane.
      frozenInitialWidths = Array.from(table.querySelectorAll<HTMLTableCellElement>('thead th')).map((th) =>
        Math.round(th.getBoundingClientRect().width)
      )
      latestWidths = [...frozenInitialWidths]
    } else if (target.row) {
      target.size = target.row.getBoundingClientRect().height
    } else {
      return
    }

    event.preventDefault()
    event.stopPropagation()
    resizeType = target.type
    resizeIndex = target.index ?? -1
    activeRow = target.row || null
    startCoordinate = resizeType === 'column' ? event.clientX : event.clientY
    latestCoordinate = startCoordinate
    startSize = target.size

    wrap.classList.add('is-resizing-table')
    document.body.classList.add('is-global-resizing')
    document.body.style.cursor = resizeType === 'column' ? 'col-resize' : 'row-resize'
  }

  let rafId: number | null = null
  let hasAppliedDrag = false
  const applyPendingDrag = () => {
    if (!resizeType || latestCoordinate == null) return
    hasAppliedDrag = true
    const delta = latestCoordinate - startCoordinate

    if (resizeType === 'column') {
      const widths = computeWidthVector(frozenInitialWidths, resizeIndex, delta)
      latestWidths = widths
      applyWidths(table, widths)

    } else if (activeRow) {
      const nextSize = Math.max(MIN_ROW_HEIGHT, startSize + delta)
      activeRow.style.height = `${nextSize}px`
      for (const cell of activeRow.children) {
        if (cell instanceof HTMLElement) cell.style.height = `${nextSize}px`
      }

    }
  }

  const onDrag = (event: MouseEvent): void => {
    if (!resizeType) return
    latestCoordinate = resizeType === 'column' ? event.clientX : event.clientY
    if (rafId) return
    rafId = requestAnimationFrame(() => {
      rafId = null
      applyPendingDrag()
    })
  }

  const onMouseUp = () => {
    if (!resizeType) return
    // Flush any pending rAF so the final widths land before commit.
    if (rafId) {
      cancelAnimationFrame(rafId)
      rafId = null
    }
    const moved = latestCoordinate !== startCoordinate
    if (moved || hasAppliedDrag) applyPendingDrag()

    if (moved && resizeType === 'column' && latestWidths) {
      // Persist the FINAL vector — not a re-measurement from the DOM.
      // Re-measuring via getBoundingClientRect() can return fractional
      // widths that disagree with `latestWidths` after CSS rounding,
      // reintroducing the gap on reload.
      const integerWidths = latestWidths.map((w) => Math.round(w))
      wrap.dataset.columnWidths = integerWidths.join(',')
      const model = readModelFromDom(wrap)
      model.columnWidths = integerWidths
      onCommit?.(model)
    } else if (moved && resizeType === 'row' && activeRow) {
      if (activeRow.parentElement?.tagName === 'THEAD') {
        const height = Math.round(activeRow.getBoundingClientRect().height)
        wrap.dataset.headerHeight = String(height)
        const model = readModelFromDom(wrap)
        model.headerHeight = height
        onCommit?.(model)
      } else {
      const rows = Array.from(table.querySelectorAll('tbody tr:not(.cm-table-empty-row)'))
      const heights = rows.map((row) => Math.round(row.getBoundingClientRect().height))
      wrap.dataset.rowHeights = heights.join(',')
      const model = readModelFromDom(wrap)
      model.rowHeights = heights
      onCommit?.(model)
      }
    }

    resizeType = null
    resizeIndex = -1
    activeRow = null
    frozenInitialWidths = []
    latestWidths = null
    latestCoordinate = null
    hasAppliedDrag = false
    wrap.classList.remove('is-resizing-table')
    document.body.classList.remove('is-global-resizing')
    document.body.style.cursor = ''
    wrap.style.cursor = ''
    clearHighlight()
  }

  wrap.addEventListener('mousemove', onMouseMove)
  wrap.addEventListener('mousedown', onMouseDown)
  wrap.addEventListener('mouseleave', clearHighlight)
  window.addEventListener('mousemove', onDrag)
  window.addEventListener('mouseup', onMouseUp)
  window.addEventListener('blur', onMouseUp)

  return () => {
    wrap.removeEventListener('mousemove', onMouseMove)
    wrap.removeEventListener('mousedown', onMouseDown)
    window.removeEventListener('mousemove', onDrag)
    window.removeEventListener('mouseup', onMouseUp)
    window.removeEventListener('blur', onMouseUp)
    if (rafId) cancelAnimationFrame(rafId)
    wrap.removeEventListener('mouseleave', clearHighlight)
    clearHighlight()
    if (resizeType) {
      wrap.classList.remove('is-resizing-table')
      document.body.classList.remove('is-global-resizing')
      document.body.style.cursor = ''
      wrap.style.cursor = ''
    }
  }
}
