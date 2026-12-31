/**
 * =============================================================================
 * tableFooter.js — Table footer bar
 * =============================================================================
 * Shows:  [word count]  [rows · cols]
 * Clean, no badge backgrounds — just text metadata.
 * =============================================================================
 */

/**
 * Builds the .cm-table-ui-footer bar DOM.
 *
 * @param {object} model  - parsed table model
 * @returns {HTMLElement}
 */
export function createTableFooterDOM(model: TableModel): HTMLDivElement {
  const footer = document.createElement('div')
  footer.className = 'cm-table-ui-footer'
  footer.contentEditable = 'false'

  // Left: word count
  const wordSpan = document.createElement('span')
  wordSpan.className = 'cm-table-ui-footer-words'
  wordSpan.textContent = formatWords(countWords(model))
  footer.appendChild(wordSpan)

  // Live selection summary (shown only when 2+ cells are selected)
  const statsSpan = document.createElement('span')
  statsSpan.className = 'cm-table-ui-footer-stats'
  statsSpan.setAttribute('aria-live', 'polite')
  statsSpan.hidden = true
  footer.appendChild(statsSpan)

  // Spacer
  const spacer = document.createElement('span')
  spacer.className = 'cm-table-ui-footer-spacer'
  footer.appendChild(spacer)

  // Right: row × col count
  const countSpan = document.createElement('span')
  countSpan.className = 'cm-table-ui-footer-count'
  const rowCount = model.rows ? model.rows.length : 0
  const colCount = model.header ? model.header.length : 0
  countSpan.textContent = formatCount(rowCount, colCount)
  footer.appendChild(countSpan)

  return footer
}

/**
 * Updates footer stats in-place after model changes.
 * @param {HTMLElement} dom   - the .cm-atomic-table wrapper
 * @param {object} model
 */
export function updateTableFooterCount(dom: HTMLElement, model: TableModel): void {
  const rowCount = model.rows ? model.rows.length : 0
  const colCount = model.header ? model.header.length : 0

  const countSpan = dom.querySelector('.cm-table-ui-footer-count')
  if (countSpan) countSpan.textContent = formatCount(rowCount, colCount)

  const wordSpan = dom.querySelector('.cm-table-ui-footer-words')
  if (wordSpan) wordSpan.textContent = formatWords(countWords(model))
}

function parseNumericCell(raw: string): number | null {
  const cleaned = raw.trim().replace(/^[$€£¥]\s*/, '').replace(/,/g, '')
  if (!cleaned) return null
  const n = Number(cleaned)
  return Number.isFinite(n) ? n : null
}

function formatStatNumber(n: number): string {
  if (Math.abs(n) >= 1e9 || (n !== 0 && Math.abs(n) < 1e-4)) return n.toPrecision(4)
  return Number.isInteger(n) ? n.toLocaleString() : Number(n.toFixed(2)).toLocaleString()
}

/**
 * Updates live selection summary (Count / Sum / Avg) in the footer when 2+ cells are selected.
 */
export function updateTableFooterSelectionStats(
  dom: HTMLElement,
  cells: Iterable<HTMLTableCellElement>
): void {
  const statsSpan = dom.querySelector<HTMLElement>('.cm-table-ui-footer-stats')
  if (!statsSpan) return
  const list = Array.from(cells)
  if (list.length < 2) {
    statsSpan.hidden = true
    statsSpan.textContent = ''
    return
  }

  let nonEmpty = 0
  const nums: number[] = []
  for (const cell of list) {
    const source = cell.querySelector<HTMLElement>('.cm-atomic-table-cell-source')
    const raw = (source?.dataset.formulaValue ?? cell.dataset.raw ?? source?.textContent ?? '').trim()
    if (!raw) continue
    nonEmpty++
    const n = parseNumericCell(raw)
    if (n !== null) nums.push(n)
  }

  if (nums.length > 0) {
    const sum = nums.reduce((a, b) => a + b, 0)
    const avg = sum / nums.length
    statsSpan.textContent = `Count ${nums.length} · Sum ${formatStatNumber(sum)} · Avg ${formatStatNumber(avg)}`
  } else {
    statsSpan.textContent = `${list.length} selected${nonEmpty ? ` · ${nonEmpty} filled` : ''}`
  }
  statsSpan.hidden = false
}

// ─── helpers ─────────────────────────────────────────────────────────────────

function formatCount(rowCount: number, colCount: number): string {
  return `${rowCount} ${rowCount === 1 ? 'row' : 'rows'} · ${colCount} ${colCount === 1 ? 'col' : 'cols'}`
}

function formatWords(n: number): string {
  return `${n} ${n === 1 ? 'word' : 'words'}`
}

/**
 * Counts total words across all header and body cells.
 * @param {object} model
 * @returns {number}
 */
function countWords(model: TableModel): number {
  let n = 0
  const count = (str: string) => {
    if (!str) return
    const trimmed = str.trim()
    if (trimmed) n += trimmed.split(/\s+/).length
  }
  if (model.header) model.header.forEach(count)
  if (model.rows) model.rows.forEach((row) => row.forEach(count))
  return n
}
import type { TableModel } from '../data/tableModel'
import type { EditorView } from '@codemirror/view'
import { readModelFromDom } from '../data/tableModel'
import { dispatchModel, flushPendingTableDispatch } from '../shared/tableShared'
import { spliceTableOptions } from '../data/tableOptions'

export function addTableFooterActions(footer: HTMLElement, wrap: HTMLElement, view: EditorView): void {
  if (view.state.readOnly) return
  const actions = document.createElement('div'); actions.className = 'cm-table-footer-actions'
  for (const axis of ['row', 'column'] as const) {
    const button = document.createElement('button'); button.type = 'button'
    button.textContent = axis === 'row' ? '+ Row' : '+ Column'
    button.setAttribute('aria-label', `Add ${axis}`)
    button.addEventListener('click', () => {
      if (!wrap.isConnected) return
      flushPendingTableDispatch()
      const model = readModelFromDom(wrap)
      if (axis === 'row') {
        spliceTableOptions(model.options, 'row', model.rows.length, 0, 1)
        model.rows.push(model.header.map(() => ''))
        if (model.rowHeights?.length) model.rowHeights.push(28)
        dispatchModel(view, wrap, model, { isHeader: false, rowIdx: model.rows.length - 1, colIdx: 0 })
      } else {
        const col = model.header.length
        spliceTableOptions(model.options, 'column', col, 0, 1)
        model.alignments ??= Array(col).fill('')
        model.header.push(''); model.alignments.push('')
        model.rows.forEach((row) => row.push(''))
        if (model.columnWidths?.length) model.columnWidths.push(110)
        dispatchModel(view, wrap, model, { isHeader: true, rowIdx: 0, colIdx: col })
        requestAnimationFrame(() => {
          const scroller = wrap.querySelector<HTMLElement>('.cm-table-scroll-container')
          if (scroller && scroller.scrollWidth > scroller.clientWidth) {
            scroller.scrollTo({ left: scroller.scrollWidth, behavior: 'smooth' })
          }
        })
      }
    })
    actions.appendChild(button)
  }
  footer.appendChild(actions)
}
