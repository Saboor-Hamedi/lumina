/**
 * Table Data Model & Serialization Utilities
 */
import { TABLE_CONFIG } from '../shared/tableConfig'
import { encodeTableOptions, parseTableOptions, type TableOptions } from './tableOptions'

export type CellAlignment = '' | 'left' | 'center' | 'right'

export interface TableModel {
  header: string[]
  rows: string[][]
  alignments?: CellAlignment[]
  caption?: string
  columnWidths?: number[]
  rowHeights?: number[]
  headerHeight?: number
  options?: TableOptions
}

export interface TableCellPosition {
  isHeader: boolean
  rowIdx: number
  colIdx: number
}

interface TableDocumentState {
  doc: {
    lineAt(position: number): { text: string; number: number; from: number }
    line(number: number): { text: string }
    lines: number
  }
}

interface TableSyntaxNode {
  from: number
  to: number
  cursor(): {
    firstChild(): boolean
    nextSibling(): boolean
    name: string
    from: number
    to: number
    node: TableSyntaxNode
  }
}

export interface TableWidgetRange {
  from: number
  to: number
}

type TableDOMCell = HTMLElement & { dataset: DOMStringMap }

export function collectCells(state: TableDocumentState, rowNode: TableSyntaxNode): string[] {
  // Split the row's raw line on unescaped `|` rather than collecting
  // lezer `TableCell` nodes. lezer emits NO `TableCell` for an empty
  // cell, so a node-based count silently drops blank columns — which
  // is exactly what "Insert column left/right" creates. Counting cells
  // from the pipe-delimited text keeps blank columns (and their
  // positions) intact through the parse → serialize round-trip.
  return splitRowCells(state.doc.lineAt(rowNode.from).text)
}
export function splitRowCells(line: string): string[] {
  let s = line.trim()
  // Strip the optional outer pipes so they don't yield phantom empty
  // leading/trailing cells. Never strip a trailing pipe that is escaped (`\|`).
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|')) {
    let backslashes = 0
    for (let i = s.length - 2; i >= 0 && s[i] === '\\'; i--) backslashes++
    if (backslashes % 2 === 0) s = s.slice(0, -1)
  }
  const cells = []
  let buf = ''
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    // A backslash escapes the next char (e.g. `\|` is a literal pipe in
    // a GFM cell). Unescape `\|` back to `|` for our internal model,
    // but preserve backslashes for everything else so we don't lose data.
    if (ch === '\\' && i + 1 < s.length) {
      if (s[i + 1] === '|') {
        buf += '|'
      } else {
        buf += '\\' + s[i + 1]
      }
      i++
      continue
    }
    if (ch === '|') {
      cells.push(buf.trim())
      buf = ''
      continue
    }
    buf += ch
  }
  cells.push(buf.trim())
  return cells
}
export function parseTable(
  state: TableDocumentState,
  tableNode: TableSyntaxNode
): TableModel | null {
  const header = []
  const rows = []
  let delimiterLine = ''
  const cursor = tableNode.cursor()
  if (!cursor.firstChild()) return null
  do {
    if (cursor.name === 'TableHeader') {
      const line = state.doc.lineAt(cursor.from).text
      if (line.includes('|')) {
        header.push(...collectCells(state, cursor.node))
        // The delimiter row follows the header
        const headerLine = state.doc.lineAt(cursor.to)
        if (headerLine.number < state.doc.lines) {
          delimiterLine = state.doc.line(headerLine.number + 1).text
        }
      }
    } else if (cursor.name === 'TableRow') {
      const line = state.doc.lineAt(cursor.from).text
      if (line.includes('|')) {
        rows.push(collectCells(state, cursor.node))
      }
    }
    // TableDelimiter (per-row `|` and whole-line `|---|---|`) is ignored.
  } while (cursor.nextSibling())
  if (header.length === 0) return null

  const alignments: CellAlignment[] = []
  if (delimiterLine) {
    const delimiterCells = splitRowCells(delimiterLine)
    for (const cell of delimiterCells) {
      const s = cell.trim()
      if (s.startsWith(':') && s.endsWith(':')) alignments.push('center')
      else if (s.endsWith(':')) alignments.push('right')
      else if (s.startsWith(':')) alignments.push('left')
      else alignments.push('')
    }
  }
  // Pad alignments array if needed
  while (alignments.length < header.length) alignments.push('')

  let caption = ''
  let columnWidths: number[] = []
  let rowHeights: number[] = []
  let headerHeight: number | undefined
  let encodedOptions = ''
  const startLine = state.doc.lineAt(tableNode.from)
  for (
    let lineNumber = startLine.number - 1;
    lineNumber >= Math.max(1, startLine.number - 8);
    lineNumber -= 1
  ) {
    const prevLine = state.doc.line(lineNumber).text.trim()
    const titleMatch =
      prevLine.match(/^<!--\s*table:\s*(.*?)\s*-->$/i) || prevLine.match(/^Table:\s*(.+)$/i)
    if (titleMatch) caption = titleMatch[1].trim()
    const widthMatch = prevLine.match(/^<!--\s*table-widths:\s*([\d, ]+)\s*-->$/i)
    if (widthMatch)
      columnWidths = widthMatch[1]
        .split(',')
        .map((value) => Number(value.trim()))
        .filter(Number.isFinite)
    const heightMatch = prevLine.match(/^<!--\s*table-heights:\s*([\d, ]+)\s*-->$/i)
    const headerHeightMatch = prevLine.match(/^<!--\s*table-header-height:\s*(\d+)\s*-->$/i)
    const optionsMatch = prevLine.match(/^<!--\s*table-options:\s*(\S+)\s*-->$/i)
    if (optionsMatch) encodedOptions = optionsMatch[1]
    if (headerHeightMatch) headerHeight = Math.max(TABLE_CONFIG.minRowHeight, Number(headerHeightMatch[1]))
    if (heightMatch)
      rowHeights = heightMatch[1]
        .split(',')
        .map((value) => Number(value.trim()))
        .filter(Number.isFinite)
  }

  if (columnWidths.length > 0) {
    columnWidths = reconcileColumnWidths(columnWidths, header.length)
  }
  if (rowHeights.length > 0) {
    rowHeights = reconcileRowHeights(rowHeights, rows.length)
  }

  // Ensure all rows match the header cell count
  for (let r = 0; r < rows.length; r++) {
    while (rows[r].length < header.length) rows[r].push('')
  }

  return { header, rows, alignments, caption, columnWidths, rowHeights, headerHeight,
    options: encodedOptions ? parseTableOptions(encodedOptions, rows.length, header.length) : undefined }
}
// Escape cell content so it can't break the row's GFM structure: an
// unescaped `|` would split the cell into two columns, and a stray
// newline would terminate the table. A pipe that's already escaped
// (`\|` — e.g. round-tripping content the parser handed us) is left
// alone so serialize is idempotent.
function escapePipesOutsideCode(segment: string): string {
  const flat = segment.replace(/\r?\n/g, ' ')
  let out = ''
  let backslashes = 0
  for (let i = 0; i < flat.length; i++) {
    const ch = flat[i]
    if (ch === '\\') {
      backslashes++
      out += ch
      continue
    }
    if (ch === '|') {
      // Only leave `|` untouched when already escaped by an odd number of backslashes
      out += backslashes % 2 === 1 ? '|' : '\\|'
      backslashes = 0
      continue
    }
    backslashes = 0
    out += ch
  }
  return out
}

export function escapeCell(text: string): string {
  const parts = text.split(/(`[^`\n]+`)/)
  for (let i = 0; i < parts.length; i++) {
    if (i % 2 === 0) {
      parts[i] = escapePipesOutsideCode(parts[i])
    } else {
      parts[i] = parts[i].replace(/\r?\n/g, ' ')
    }
  }
  return parts.join('')
}
export function serializeTable(model: TableModel): string {
  assertTableModel(model, 'serialize table')
  const columnCount = model.header.length
  const lines = []

  if (model.caption && model.caption.trim()) {
    lines.push(`<!-- table: ${model.caption.trim()} -->`)
  }
  if (model.columnWidths?.length) {
    lines.push(
      `<!-- table-widths: ${model.columnWidths.map((width) => Math.round(width)).join(', ')} -->`
    )
  }
  if (model.rowHeights?.length) {
    lines.push(
      `<!-- table-heights: ${model.rowHeights.map((height) => Math.round(height)).join(', ')} -->`
    )
  }
  if (model.headerHeight) lines.push(`<!-- table-header-height: ${Math.round(model.headerHeight)} -->`)
  const options = encodeTableOptions(model.options)
  if (options) lines.push(`<!-- table-options: ${options} -->`)

  lines.push('| ' + model.header.map(escapeCell).join(' | ') + ' |')

  const delimiterRow = []
  for (let c = 0; c < columnCount; c++) {
    const align = model.alignments?.[c] || ''
    if (align === 'center') delimiterRow.push(':---:')
    else if (align === 'right') delimiterRow.push('---:')
    else if (align === 'left') delimiterRow.push(':---')
    else delimiterRow.push('---')
  }
  lines.push('| ' + delimiterRow.join(' | ') + ' |')

  for (const row of model.rows) {
    const padded = []
    for (let c = 0; c < columnCount; c++) padded.push(escapeCell(row[c] ?? ''))
    lines.push('| ' + padded.join(' | ') + ' |')
  }
  return lines.join('\n')
}
export function reconcileColumnWidths(
  widths: number[] | undefined,
  colCount: number,
  defaultWidth: number = TABLE_CONFIG.reconciledColumnWidth
): number[] {
  const out = Array.isArray(widths) ? [...widths] : []
  while (out.length < colCount) out.push(defaultWidth)
  if (out.length > colCount) out.length = colCount
  return out
}

export function reconcileRowHeights(
  heights: number[] | undefined,
  rowCount: number,
  defaultHeight: number = TABLE_CONFIG.defaultRowHeight
): number[] {
  const out = Array.isArray(heights) ? [...heights] : []
  while (out.length < rowCount) out.push(defaultHeight)
  if (out.length > rowCount) out.length = rowCount
  return out
}

export function assertTableIntegrity(
  wrap: HTMLElement | null | undefined,
  operation = 'read table model'
): {
  table: HTMLTableElement
  thead: HTMLTableSectionElement
  tbody: HTMLTableSectionElement
  headerRow: HTMLTableRowElement
} {
  const table = wrap?.querySelector?.('table')
  const thead = table?.querySelector('thead')
  const tbody = table?.querySelector('tbody')
  const headerRow = thead?.querySelector('tr')
  const position = wrap?.dataset?.tableFrom ?? 'unknown'
  if (!wrap || !table || !thead || !tbody || !headerRow) {
    throw new Error(`Cannot ${operation}: table DOM is malformed (table position: ${position})`)
  }
  const headerCount = headerRow.querySelectorAll('th').length
  if (headerCount === 0) {
    throw new Error(`Cannot ${operation}: table has no header cells (table position: ${position})`)
  }
  const malformedRow = Array.from(tbody.querySelectorAll('tr:not(.cm-table-empty-row)')).find(
    (row) => row.querySelectorAll('td').length !== headerCount
  )
  if (malformedRow) {
    const rowIndex = Array.from(tbody.querySelectorAll('tr:not(.cm-table-empty-row)')).indexOf(
      malformedRow
    )
    throw new Error(
      `Cannot ${operation}: row ${rowIndex} has ${malformedRow.querySelectorAll('td').length} cells; expected ${headerCount} (table position: ${position})`
    )
  }
  return { table, thead, tbody, headerRow }
}

export function assertTableModel(model: TableModel, operation = 'process table model'): void {
  if (!model || !Array.isArray(model.header) || !Array.isArray(model.rows)) {
    throw new Error(`Cannot ${operation}: header and rows must be arrays`)
  }
  for (let rowIndex = 0; rowIndex < model.rows.length; rowIndex += 1) {
    if (!Array.isArray(model.rows[rowIndex])) {
      throw new Error(`Cannot ${operation}: row ${rowIndex} is not an array`)
    }
  }
}

export function readModelFromDom(wrap: HTMLElement): TableModel {
  const { thead, tbody } = assertTableIntegrity(wrap)
  const headerCells = Array.from(thead.querySelectorAll('th'))
  const header = headerCells.map(readCellSource)
  const alignments: CellAlignment[] = headerCells.map((th) => {
    if (th.style.textAlign === 'center') return 'center'
    if (th.style.textAlign === 'right') return 'right'
    if (th.style.textAlign === 'left') return 'left'
    return ''
  })
  const rows = Array.from(tbody.querySelectorAll('tr:not(.cm-table-empty-row)')).map((tr) =>
    Array.from(tr.querySelectorAll('td')).map(readCellSource)
  )
  const titleInput = wrap.querySelector<HTMLInputElement>('.cm-table-ui-title-input')
  const caption = titleInput ? titleInput.value.trim() : wrap.dataset.caption || ''

  let columnWidths: number[] = []
  const widthData = wrap.dataset.columnWidths || ''
  if (widthData) {
    const raw = widthData
      .split(',')
      .map((value) => Number(value.trim()))
      .filter(Number.isFinite)
    if (raw.length > 0) {
      columnWidths = reconcileColumnWidths(raw, header.length)
      wrap.dataset.columnWidths = columnWidths.join(',')
    }
  }

  let rowHeights: number[] = []
  const heightData = wrap.dataset.rowHeights || ''
  if (heightData) {
    const raw = heightData
      .split(',')
      .map((value) => Number(value.trim()))
      .filter(Number.isFinite)
    if (raw.length > 0) {
      rowHeights = reconcileRowHeights(raw, rows.length)
      wrap.dataset.rowHeights = rowHeights.join(',')
    }
  }

  const headerHeight = Number(wrap.dataset.headerHeight) || undefined
  const encoded = wrap.dataset.tableOptions || ''
  return { header, rows, alignments, caption, columnWidths, rowHeights, headerHeight,
    options: encoded ? parseTableOptions(encoded, rows.length, header.length) : undefined }
}
// A cell's raw markdown lives in `dataset.raw` — the source of truth
// that `readModelFromDom` reads when serializing the table back to
// markdown. The inner `.cm-atomic-table-cell-source` element displays
// an escape-stripped view of that raw text so RSS-ingested cells
// don't show `\.` / `\(` / `\-` style literal backslashes in the
// reader; the input handler pulls innerText back to dataset.raw on
// every keystroke (any escapes the user types get preserved there,
// but won't round-trip back through stripEscapes on re-render —
// acceptable tradeoff because the escapes are typically ingestion
// artifacts users don't want to preserve anyway).
export function readCellSource(cell: TableDOMCell): string {
  if (cell.dataset.raw !== undefined && cell.dataset.raw !== null) {
    return cell.dataset.raw.trim()
  }
  const source = cell.querySelector('.cm-atomic-table-cell-source')
  return (source ? source.textContent : '').trim()
}
export function getCellSource(cell: TableDOMCell): HTMLElement | null {
  return cell.querySelector('.cm-atomic-table-cell-source')
}

/**
 * Robustly parses any raw markdown table string into a clean table model.
 */
export function serializeTableOnly(model: TableModel): string {
  assertTableModel(model, 'serialize table source')
  const columnCount = model.header.length
  const lines = []

  lines.push('| ' + model.header.map(escapeCell).join(' | ') + ' |')

  const delimiterRow = []
  for (let c = 0; c < columnCount; c++) {
    const align = model.alignments?.[c] || ''
    if (align === 'center') delimiterRow.push(':---:')
    else if (align === 'right') delimiterRow.push('---:')
    else if (align === 'left') delimiterRow.push(':---')
    else delimiterRow.push('---')
  }
  lines.push('| ' + delimiterRow.join(' | ') + ' |')

  for (const row of model.rows) {
    const padded = []
    for (let c = 0; c < columnCount; c++) padded.push(escapeCell(row[c] ?? ''))
    lines.push('| ' + padded.join(' | ') + ' |')
  }
  return lines.join('\n')
}

export function parseMarkdownTableText(markdown: string, defaultCaption = ''): TableModel | null {
  const lines = markdown
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
  if (lines.length === 0) return null

  let caption = defaultCaption || ''
  let startIdx = 0
  if (lines[0].match(/^<!--\s*table:\s*(.*?)\s*-->$/i) || lines[0].match(/^Table:\s*(.+)$/i)) {
    const m = lines[0].match(/^<!--\s*table:\s*(.*?)\s*-->$/i) || lines[0].match(/^Table:\s*(.+)$/i)
    if (m) caption = m[1].trim()
    startIdx = 1
  }

  if (startIdx >= lines.length) return null

  const headerLine = lines[startIdx]
  const header = splitRowCells(headerLine)
  if (header.length === 0) return null

  let alignments: CellAlignment[] = Array(header.length).fill('')
  let delimiterIdx = startIdx + 1
  if (delimiterIdx < lines.length && lines[delimiterIdx].includes('-')) {
    const delimCells = splitRowCells(lines[delimiterIdx])
    alignments = delimCells.map((s) => {
      const t = s.trim()
      if (t.startsWith(':') && t.endsWith(':')) return 'center'
      if (t.endsWith(':')) return 'right'
      if (t.startsWith(':')) return 'left'
      return ''
    })
    while (alignments.length < header.length) alignments.push('')
    startIdx = delimiterIdx + 1
  } else {
    startIdx = startIdx + 1
  }

  const rows = []
  for (let i = startIdx; i < lines.length; i++) {
    if (!lines[i].includes('|')) continue
    const cells = splitRowCells(lines[i])
    while (cells.length < header.length) cells.push('')
    rows.push(cells.slice(0, header.length))
  }

  return { header, rows, alignments, caption }
}
