import { readModelFromDom } from '../data/tableModel'
import { TABLE_CONFIG } from '../shared/tableConfig'
import type { TableModel } from '../data/tableModel'

type ResizeTarget = {
  type: 'column' | 'row'
  index?: number
  size: number
  cell?: HTMLTableCellElement
  row?: HTMLTableRowElement
}

const MIN_COLUMN_WIDTH = TABLE_CONFIG.minColumnWidth
const MIN_ROW_HEIGHT = TABLE_CONFIG.minRowHeight
const RESIZE_ZONE = TABLE_CONFIG.resizeGripZone + 2

/** Resolve a divider from either adjacent cell before selection handles the pointer. */
export function tableColumnDivider(target: Element, x: number, table: HTMLTableElement): HTMLTableCellElement | null {
  if (target.closest('button, input, textarea, select')) return null
  const cell = target.closest<HTMLTableCellElement>('th, td')
  if (!cell || cell.closest('table') !== table || cell.parentElement?.classList.contains('cm-table-empty-row')) return null
  const rect = cell.getBoundingClientRect()
  if (Math.abs(x - rect.right) <= RESIZE_ZONE) return cell
  const previous = cell.previousElementSibling as HTMLTableCellElement | null
  return previous && Math.abs(x - rect.left) <= RESIZE_ZONE ? previous : null
}

/** Read the available scrollport width, excluding padding and scrollbars. */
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
  const containerWidth = Math.max(minColW, getContainerContentWidth(scrollContainer))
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
  const lastIdx = widths.length - 1
  // Keep table flush to 100% width with zero right gap; pin columns 0..n-2 to exact px
  // and let the last column fill remaining space while honoring its minimum width.
  table.style.setProperty('table-layout', 'fixed', 'important')
  table.style.setProperty('width', '100%', 'important')
  table.style.setProperty('min-width', `${total}px`, 'important')
  table.style.setProperty('max-width', 'none', 'important')

  for (const row of table.querySelectorAll('tr')) {
    const cells = row.children
    for (let i = 0; i < cells.length; i++) {
      const w = widths[i]
      if (w == null) continue
      const cell = cells[i] as HTMLElement
      if (i === lastIdx) {
        cell.style.setProperty('width', 'auto', 'important')
        cell.style.setProperty('min-width', `${w}px`, 'important')
        cell.style.removeProperty('max-width')
      } else {
        cell.style.setProperty('width', `${w}px`, 'important')
        cell.style.setProperty('min-width', `${w}px`, 'important')
        cell.style.setProperty('max-width', `${w}px`, 'important')
      }
    }
  }
}

/**
 * Compute a new width vector for the entire table.
 *
 * - Dragging an interior divider (between column `i` and `i + 1`) transfers width
 *   between those two adjacent columns so dragging left actually GROWS the right
 *   column (keeping its right edge anchored) instead of just sliding it left.
 * - If the right column reaches MIN_COLUMN_WIDTH while dragging right, it stops
 *   shrinking and the table grows cleanly instead.
 * - Dragging the very last column's right edge resizes only the last column.
 */
function computeWidthVector(initialWidths: number[], columnIndex: number, delta: number): number[] {
  const n = initialWidths.length
  const next = [...initialWidths]
  if (columnIndex < 0 || columnIndex >= n) return next

  const d = Math.round(delta)

  // Very last column's right edge: resize only the last column cleanly.
  if (columnIndex === n - 1) {
    next[columnIndex] = Math.max(MIN_COLUMN_WIDTH, initialWidths[columnIndex] + d)
    return next
  }

  // Interior divider between column `i` and `i + 1`:
  const curInit = initialWidths[columnIndex]
  const adjInit = initialWidths[columnIndex + 1]

  if (d < 0) {
    // Dragging left: shrink column `i` and grow column `i + 1` by the exact same amount
    const actualDelta = Math.max(d, MIN_COLUMN_WIDTH - curInit)
    next[columnIndex] = curInit + actualDelta
    next[columnIndex + 1] = adjInit - actualDelta
  } else {
    // Dragging right: grow column `i` and shrink column `i + 1` down to MIN_COLUMN_WIDTH;
    // any overflow expands the table instead of crushing column `i + 1`.
    const maxShrinkAdj = Math.max(0, adjInit - MIN_COLUMN_WIDTH)
    const shrinkUsed = Math.min(d, maxShrinkAdj)
    next[columnIndex] = curInit + d
    next[columnIndex + 1] = adjInit - shrinkUsed
  }

  return next
}

export function setupTableColResizing(
  wrap: HTMLElement,
  onCommit: ((model: TableModel) => void) | null = null
) {
  const table = wrap?.querySelector('table')
  if (!table) return () => {}

  let resizeType: 'column' | 'row' | null = null
  let resizeIndex = -1
  let startCoordinate = 0
  let startSize = 0
  let activeRow: HTMLTableRowElement | null = null

  // ── Drag-session state (frozen at mousedown) ───────────────────────
  let frozenInitialWidths: number[] = [] // column widths at drag start
  let latestWidths: number[] | null = null // last applied vector, for commit
  let latestCoordinate: number | null = null
  table.querySelectorAll<HTMLElement>('.cm-table-column-resize-edge').forEach((edge) => edge.remove())
  table.querySelectorAll<HTMLTableCellElement>('thead th').forEach((header) => {
    const edge = document.createElement('div')
    edge.className = 'cm-table-column-resize-edge'
    edge.setAttribute('aria-hidden', 'true')
    header.appendChild(edge)
  })
  const syncResizeEdges = () => {
    const headers = Array.from(table.querySelectorAll<HTMLTableCellElement>('thead th'))
    headers.forEach((header) => {
      if (header.querySelector(':scope > .cm-table-column-resize-edge')) return
      const edge = document.createElement('div')
      edge.className = 'cm-table-column-resize-edge'
      edge.setAttribute('aria-hidden', 'true')
      header.appendChild(edge)
    })
  }
  wrap.addEventListener('table-model-updated', syncResizeEdges)

  const setResizeCursor = (type: 'column' | 'row' | null) => {
    wrap.classList.toggle('is-column-resize-hover', type === 'column')
    wrap.classList.toggle('is-row-resize-hover', type === 'row')
    wrap.style.cursor = type === 'column' ? 'col-resize' : type === 'row' ? 'row-resize' : ''
  }

  const getResizeTarget = (event: MouseEvent): ResizeTarget | null => {
    const target = event.target
    if (!(target instanceof Element)) return null
    if (target.closest('button, input, textarea, select')) return null
    const cell = target.closest<HTMLTableCellElement>('th, td')
    if (!cell || cell.closest('table') !== table) return null
    const row = cell.parentElement as HTMLTableRowElement
    if (row.classList.contains('cm-table-empty-row')) return null
    const divider = tableColumnDivider(target, event.clientX, table)
    if (divider) {
      return { type: 'column', index: divider.cellIndex, size: divider.getBoundingClientRect().width, cell: divider }
    }
    const rowRect = row.getBoundingClientRect()
    if (Math.abs(event.clientY - rowRect.bottom) <= RESIZE_ZONE) {
      return { type: 'row', row, size: rowRect.height }
    }
    const previousRow = row.previousElementSibling as HTMLTableRowElement | null
    if (previousRow && Math.abs(event.clientY - rowRect.top) <= RESIZE_ZONE) {
      return { type: 'row', row: previousRow, size: previousRow.getBoundingClientRect().height }
    }
    return null
  }

  const onMouseMove = (event: MouseEvent): void => {
    if (resizeType) return
    const eventTarget = event.target
    if (!(eventTarget instanceof Element)) return
    const target = eventTarget.closest('.cm-table-scroll-container') ? getResizeTarget(event) : null
    setResizeCursor(target?.type ?? null)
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
    target.cell?.classList.add('cm-table-resizing-column')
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
      const scrollContainer = wrap.querySelector<HTMLElement>('.cm-table-scroll-container')
      const prevScrollLeft = scrollContainer?.scrollLeft ?? 0
      const widths = computeWidthVector(frozenInitialWidths, resizeIndex, delta)
      latestWidths = widths
      applyWidths(table, widths)
      if (scrollContainer && prevScrollLeft > 0) {
        const maxScroll = Math.max(0, scrollContainer.scrollWidth - scrollContainer.clientWidth)
        scrollContainer.scrollLeft = Math.min(prevScrollLeft, maxScroll)
      }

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
    table.querySelector('.cm-table-resizing-column')?.classList.remove('cm-table-resizing-column')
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
    setResizeCursor(null)
    table.querySelector('.cm-table-resizing-column')?.classList.remove('cm-table-resizing-column')
  }

  const measureAutoFitWidth = (colIndex: number): number => {
    const scrollContainer = wrap.querySelector<HTMLElement>('.cm-table-scroll-container')
    const maxAutoWidth = Math.max(420, Math.round(getContainerContentWidth(scrollContainer) * 0.65))
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    let best = MIN_COLUMN_WIDTH + 24

    const measureCellText = (cell: HTMLTableCellElement, isHeader: boolean) => {
      if (cell.classList.contains('cm-table-merged-covered') || cell.colSpan > 1) return
      const source = cell.querySelector<HTMLElement>('.cm-atomic-table-cell-source')
      const text = (source?.dataset.formulaValue ?? source?.textContent ?? cell.textContent ?? '').trim()
      if (!text) return
      const cs = getComputedStyle(source ?? cell)
      if (ctx) {
        ctx.font = `${cs.fontWeight || (isHeader ? '600' : '400')} ${cs.fontSize || '14px'} ${cs.fontFamily || 'sans-serif'}`
      }
      const lines = text.split(/\r?\n/)
      let widest = 0
      for (const line of lines) {
        const w = ctx ? ctx.measureText(line).width : line.length * 8.5
        if (w > widest) widest = w
      }
      // Account for cell padding + header grip/sort controls
      const extra = isHeader ? 62 : 28
      best = Math.max(best, Math.ceil(widest + extra))
    }

    const headCell = table.tHead?.rows[0]?.cells[colIndex]
    if (headCell) measureCellText(headCell, true)

    const bodyRows = table.tBodies[0]?.rows ?? []
    const limit = Math.min(bodyRows.length, 500)
    for (let r = 0; r < limit; r++) {
      const row = bodyRows[r]
      if (row.classList.contains('cm-table-empty-row') || row.classList.contains('cm-table-column-filtered')) continue
      const cell = row.cells[colIndex]
      if (cell) measureCellText(cell, false)
    }

    return Math.max(MIN_COLUMN_WIDTH, Math.min(maxAutoWidth, best))
  }

  const onDoubleClick = (event: MouseEvent): void => {
    if (!onCommit) return
    const eventTarget = event.target
    if (!(eventTarget instanceof Element) || !eventTarget.closest('.cm-table-scroll-container')) return
    const divider = tableColumnDivider(eventTarget, event.clientX, table)
    if (!divider) return

    event.preventDefault()
    event.stopPropagation()

    const colIndex = divider.cellIndex
    const headers = Array.from(table.querySelectorAll<HTMLTableCellElement>('thead th'))
    if (colIndex < 0 || colIndex >= headers.length) return

    const widths = headers.map((th) => Math.max(MIN_COLUMN_WIDTH, Math.round(th.getBoundingClientRect().width)))
    widths[colIndex] = measureAutoFitWidth(colIndex)
    applyWidths(table, widths)
    wrap.dataset.columnWidths = widths.join(',')
    const model = readModelFromDom(wrap)
    model.columnWidths = widths
    onCommit(model)
  }

  wrap.addEventListener('mousemove', onMouseMove)
  wrap.addEventListener('mousedown', onMouseDown)
  wrap.addEventListener('dblclick', onDoubleClick)
  const onMouseLeave = () => {
    if (!resizeType) setResizeCursor(null)
  }
  wrap.addEventListener('mouseleave', onMouseLeave)
  window.addEventListener('mousemove', onDrag)
  window.addEventListener('mouseup', onMouseUp)
  window.addEventListener('blur', onMouseUp)

  return () => {
    wrap.removeEventListener('mousemove', onMouseMove)
    wrap.removeEventListener('mousedown', onMouseDown)
    wrap.removeEventListener('dblclick', onDoubleClick)
    window.removeEventListener('mousemove', onDrag)
    window.removeEventListener('mouseup', onMouseUp)
    window.removeEventListener('blur', onMouseUp)
    if (rafId) cancelAnimationFrame(rafId)
    wrap.removeEventListener('mouseleave', onMouseLeave)
    wrap.removeEventListener('table-model-updated', syncResizeEdges)
    table.querySelectorAll('.cm-table-column-resize-edge').forEach((edge) => edge.remove())
    setResizeCursor(null)
    if (resizeType) {
      wrap.classList.remove('is-resizing-table')
      document.body.classList.remove('is-global-resizing')
      document.body.style.cursor = ''
      wrap.style.cursor = ''
    }
  }
}
