import { dispatchModel, flushPendingTableDispatch } from '../shared/tableShared'
import { readModelFromDom } from '../data/tableModel'
import type { EditorView } from '@codemirror/view'

export type CellRange = { minR: number; maxR: number; minC: number; maxC: number }
type GridWrap = HTMLElement & {
  __getGridSelection?: () => CellRange | null
  __setGridSelection?: (start: HTMLTableCellElement, end: HTMLTableCellElement) => void
  __getCellAt?: (row: number, col: number) => HTMLTableCellElement | null
  __clearSelectionVisuals?: () => void
}

// Parse spreadsheet TSV, including quoted tabs, newlines and escaped quotes.
export function parseTableClipboard(text: string): string[][] {
  const input = text.replace(/\r\n?/g, '\n')
  const rows: string[][] = []
  let row: string[] = [], value = '', quoted = false
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]
    if (quoted) {
      if (ch === '"' && input[i + 1] === '"') { value += '"'; i++ }
      else if (ch === '"') quoted = false
      else value += ch === '\n' ? ' ' : ch
    } else if (ch === '"' && value === '') quoted = true
    else if (ch === '\t' || ch === '\n') {
      row.push(value); value = ''
      if (ch === '\n') { rows.push(row); row = [] }
    } else value += ch
  }
  if (row.length || value || !rows.length || !input.endsWith('\n')) { row.push(value); rows.push(row) }
  return rows
}

function parseHtmlTable(html: string): string[][] | null {
  const table = new DOMParser().parseFromString(html, 'text/html').querySelector('table')
  if (!table) return null
  const rows: string[][] = []
  for (const [r, row] of Array.from(table.rows).entries()) {
    rows[r] ??= []
    let c = 0
    for (const cell of Array.from(row.cells)) {
      while (rows[r][c] !== undefined) c++
      const width = Math.max(1, cell.colSpan)
      const height = Math.max(1, cell.rowSpan)
      while (Array.from({ length: Math.min(width, 1001) }, (_, offset) => rows[r][c + offset]).some((value) => value !== undefined)) c++
      if (c + width > 1000 || (r + height) * (c + width) > 100000) throw new Error('Table too large')
      const value = (cell.textContent ?? '').replace(/\s+/g, ' ').trim()
      for (let y = 0; y < height; y++) {
        rows[r + y] ??= []
        for (let x = 0; x < width; x++) rows[r + y][c + x] = y === 0 && x === 0 ? value : ''
      }
      c += width
    }
  }
  return rows.length ? rows : null
}

function rejectLargePaste(event: ClipboardEvent, message = 'This paste is too large for the table.'): true {
  event.preventDefault(); event.stopPropagation()
  const notice = document.createElement('div')
  notice.className = 'cm-table-paste-notice'
  notice.setAttribute('role', 'alert')
  notice.textContent = message
  document.body.appendChild(notice)
  window.setTimeout(() => notice.remove(), 3500)
  return true
}

function cellAt(model: ReturnType<typeof readModelFromDom>, r: number, c: number): string {
  return r === -1 ? model.header[c] ?? '' : model.rows[r]?.[c] ?? ''
}

export async function copyTableRange(wrap: GridWrap, range: CellRange): Promise<boolean> {
  const lines: string[] = []
  const quote = (value: string) => /["\t\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
  for (let r = range.minR; r <= range.maxR; r++) {
    const cells: string[] = []
    for (let c = range.minC; c <= range.maxC; c++) {
      const cell = wrap.__getCellAt?.(r, c)
      cells.push(quote(cell?.dataset.raw ?? ''))
    }
    lines.push(cells.join('\t'))
  }
  const onlyCell = range.minR === range.maxR && range.minC === range.maxC
  const text = onlyCell ? wrap.__getCellAt?.(range.minR, range.minC)?.dataset.raw ?? '' : lines.join('\n')
  const onCopy = (event: ClipboardEvent) => {
    if (!event.clipboardData) return
    event.preventDefault()
    event.clipboardData.setData('text/plain', text)
  }
  document.addEventListener('copy', onCopy, { once: true })
  let copied = false
  try { copied = document.execCommand('copy') } catch { /* Try the clipboard API below. */ }
  document.removeEventListener('copy', onCopy)
  if (copied) return true
  try {
    if (!navigator.clipboard) return false
    await navigator.clipboard.writeText(text)
    return true
  } catch { return false }
}

export function updateSelectedTableCells(
  view: EditorView, wrap: GridWrap, range: CellRange, transform: (value: string) => string
): void {
  if (view.state.readOnly) return
  flushPendingTableDispatch()
  const model = readModelFromDom(wrap)
  const hiddenRows = new Set(Array.from(wrap.querySelectorAll<HTMLTableRowElement>('tbody tr.cm-table-column-filtered'), (row) => row.sectionRowIndex))
  let changed = false
  for (let r = Math.max(-1, range.minR); r <= Math.min(model.rows.length - 1, range.maxR); r++) {
    for (let c = Math.max(0, range.minC); c <= Math.min(model.header.length - 1, range.maxC); c++) {
      if (hiddenRows.has(r) || (model.options?.merges ?? []).some((m) =>
        r >= m.r && r < m.r + m.rows && c >= m.c && c < m.c + m.cols && (r !== m.r || c !== m.c))) continue
      const before = cellAt(model, r, c)
      const after = transform(before)
      if (before === after) continue
      if (r === -1) model.header[c] = after
      else model.rows[r][c] = after
      changed = true
    }
  }
  if (changed) {
    wrap.__clearSelectionVisuals?.()
    dispatchModel(view, wrap, model)
  }
}

export function showTableReplaceDialog(view: EditorView, wrap: GridWrap, range: CellRange): void {
  if (view.state.readOnly) return
  const dialog = document.createElement('dialog')
  dialog.className = 'cm-table-replace-dialog'
  const form = document.createElement('form')
  const title = document.createElement('h3')
  title.textContent = 'Replace in selected cells'
  form.appendChild(title)
  const field = (label: string) => {
    const wrapper = document.createElement('label')
    wrapper.textContent = label
    const input = document.createElement('input')
    input.type = 'text'
    wrapper.appendChild(input)
    form.appendChild(wrapper)
    return input
  }
  const find = field('Find')
  find.required = true
  const replacement = field('Replace with')
  const actions = document.createElement('div')
  const cancel = document.createElement('button')
  cancel.type = 'button'
  cancel.textContent = 'Cancel'
  cancel.addEventListener('click', () => dialog.close())
  const submit = document.createElement('button')
  submit.type = 'submit'
  submit.textContent = 'Replace all'
  actions.append(cancel, submit)
  form.appendChild(actions)
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    if (!find.value) return
    const search = find.value
    const next = replacement.value
    dialog.close()
    if (wrap.isConnected) updateSelectedTableCells(view, wrap, range, (value) => value.split(search).join(next))
  })
  dialog.addEventListener('close', () => {
    dialog.remove()
    if (wrap.isConnected) wrap.focus({ preventScroll: true })
  }, { once: true })
  dialog.appendChild(form)
  document.body.appendChild(dialog)
  dialog.showModal()
  find.focus()
}

export function pasteTableGrid(view: EditorView, wrap: GridWrap, event: ClipboardEvent): boolean {
  if (view.state.readOnly || !event.clipboardData || event.clipboardData.files.length) return false
  const text = event.clipboardData.getData('text/plain')
  const html = event.clipboardData.getData('text/html')
  const hasHtmlTable = /<table[\s>]/i.test(html)
  const selection = wrap.__getGridSelection?.() ?? null
  const target = event.target instanceof Element ? event.target.closest<HTMLTableCellElement>('th, td') : null
  if (!selection && !/[\t\r\n]/.test(text) && !hasHtmlTable) return false
  if (!selection && !target) return false
  const row = target?.parentElement as HTMLTableRowElement | null
  const startR = selection?.minR ?? (target?.tagName === 'TH' ? -1 : row?.sectionRowIndex ?? 0)
  const startC = selection?.minC ?? target?.cellIndex ?? 0
  if (text.length > 8000000 || (hasHtmlTable && html.length > 8000000)) return rejectLargePaste(event)
  let grid: string[][]
  try {
    const htmlGrid = hasHtmlTable && !text.includes('\t') ? parseHtmlTable(html) : null
    grid = htmlGrid ?? (/[\t\r\n]/.test(text) ? parseTableClipboard(text) : [[text]])
  } catch { return rejectLargePaste(event) }
  const width = grid.reduce((max, line) => Math.max(max, line.length), 0)
  // Reject oversized pastes before changing the document.
  if (!width || grid.length * width > 100000 || startC + width > 1000 ||
    (width === 1 && grid.length === 1 && selection &&
      (selection.maxR - selection.minR + 1) * (selection.maxC - selection.minC + 1) > 100000)) {
    return rejectLargePaste(event)
  }
  event.preventDefault()
  event.stopPropagation()
  flushPendingTableDispatch()
  const model = readModelFromDom(wrap)
  if (model.options?.merges?.length || wrap.dataset.filterQuery) {
    return rejectLargePaste(event, 'Clear the filter and split merged cells before pasting a range.')
  }
  const fill = grid.length === 1 && width === 1 && selection &&
    (selection.maxR > selection.minR || selection.maxC > selection.minC)
  const height = fill ? selection.maxR - startR + 1 : grid.length
  const columns = fill ? selection.maxC - startC + 1 : width
  if ((Math.max(model.rows.length, startR + height) + 1) * Math.max(model.header.length, startC + columns) > 100000) {
    return rejectLargePaste(event)
  }
  const requiredCols = startC + columns
  while (model.header.length < requiredCols) {
    model.header.push('')
    model.alignments?.push('')
    model.columnWidths?.push(110)
  }
  for (const line of model.rows) while (line.length < model.header.length) line.push('')
  const requiredRows = Math.max(0, startR + height)
  while (model.rows.length < requiredRows) {
    model.rows.push(Array(model.header.length).fill(''))
    model.rowHeights?.push(28)
  }
  for (let r = 0; r < height; r++) for (let c = 0; c < columns; c++) {
    const value = fill ? grid[0][0] : grid[r]?.[c] ?? ''
    if (startR + r === -1) model.header[startC + c] = value
    else model.rows[startR + r][startC + c] = value
  }
  if (document.activeElement instanceof HTMLElement && wrap.contains(document.activeElement)) {
    document.activeElement.blur()
    wrap.focus({ preventScroll: true })
  }
  dispatchModel(view, wrap, model)
  requestAnimationFrame(() => {
    if (!wrap.isConnected) return
    const first = wrap.__getCellAt?.(startR, startC)
    const last = wrap.__getCellAt?.(startR + height - 1, startC + columns - 1)
    if (first && last) wrap.__setGridSelection?.(first, last)
  })
  return true
}
