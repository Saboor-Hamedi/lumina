import { calculateTableFormulas, columnName, describeFormulaError, isTableFormula } from '../data/tableFormula'
import { encodeTableOptions, type ColumnType, type ColorRule } from '../data/tableOptions'
import { readModelFromDom, type TableModel } from '../data/tableModel'
import { dispatchModel, openTableLink } from '../shared/tableShared'
import type { EditorView } from '@codemirror/view'
import { setupFormulaRangePicking } from '../data/tableFormulaInteraction'

const matchesRule = (raw: string, rule: ColorRule) => {
  if (rule.operator === 'contains') return raw.toLowerCase().includes(rule.value.toLowerCase())
  if (rule.operator === 'eq') return raw.toLowerCase() === rule.value.toLowerCase()
  if (!raw.trim() || !rule.value.trim()) return false
  const a = Number(raw), b = Number(rule.value)
  return Number.isFinite(a) && Number.isFinite(b) && (rule.operator === 'gt' ? a > b : a < b)
}

const presentationSignatures = new WeakMap<HTMLElement, string>()

export function applyTablePresentation(wrap: HTMLElement, model: TableModel): void {
  const table = wrap.querySelector('table')
  if (!table) return
  const hasFormulas = model.rows.some((row) => row.some(isTableFormula))
  const encoded = encodeTableOptions(model.options)
  const needsValues = hasFormulas || Boolean(model.options?.rules?.length || model.options?.types?.some((t) => t !== 'text'))
  const signature = `${model.header.length}:${model.rows.length}:${encoded}:${needsValues ? JSON.stringify(model.rows) : ''}`
  if (presentationSignatures.get(wrap) === signature && !model.options?.merges?.length) return
  presentationSignatures.set(wrap, signature)
  if (encoded) wrap.dataset.tableOptions = encoded
  else delete wrap.dataset.tableOptions
  wrap.classList.toggle('cm-table-freeze-first-col', Boolean(model.options?.freezeFirstColumn))
  const rows = Array.from(table.tBodies[0]?.rows ?? []).filter((row) => !row.classList.contains('cm-table-empty-row'))
  const headers = Array.from(table.tHead?.rows[0]?.cells ?? [])
  const formulas = hasFormulas ? calculateTableFormulas(model) : new Map<string, string>()
  const types = model.options?.types ?? []
  const rules = model.options?.rules ?? []
  headers.forEach((cell, c) => {
    cell.dataset.columnLabel = columnName(c)
    cell.scope = 'col'
    cell.querySelector('.cm-atomic-table-cell-source')?.setAttribute('aria-label', `Column ${columnName(c)} name`)
  })
  rows.forEach((row, r) => Array.from(row.cells).forEach((cell, c) => {
    if (c === 0) cell.dataset.rowLabel = String(r + 1)
    const raw = model.rows[r]?.[c] ?? ''
    const type: ColumnType = types[c] ?? 'text'
    const source = cell.querySelector<HTMLElement>('.cm-atomic-table-cell-source')
    cell.rowSpan = 1; cell.colSpan = 1
    cell.classList.remove('cm-table-merged-covered', 'cm-table-merged-anchor', 'is-checkbox-cell', 'is-invalid-cell')
    delete cell.dataset.ruleColor
    delete cell.dataset.mergeAnchor
    if (source) {
      source.setAttribute('aria-label', `Cell ${columnName(c)}${r + 1}, ${type}`)
      const formula = formulas.get(`${r}:${c}`)
      if (formula !== undefined) source.dataset.formulaValue = formula
      else delete source.dataset.formulaValue
      const error = formula ? describeFormulaError(formula, raw) : ''
      if (error) {
        source.dataset.formulaError = 'true'
        source.setAttribute('data-lumina-tooltip', error)
      } else if (source.dataset.formulaError) {
        delete source.dataset.formulaError
        source.removeAttribute('data-lumina-tooltip')
      }
    }
    const invalid = raw && !isTableFormula(raw) && (type === 'number' ? !Number.isFinite(Number(raw))
      : type === 'date' ? !/^\d{4}-\d{2}-\d{2}$/.test(raw) || !Number.isFinite(Date.parse(raw))
      : type === 'link' ? !/^https?:\/\//i.test(raw) : false)
    cell.classList.toggle('is-invalid-cell', Boolean(invalid))
    const rule = rules.find((rule) => rule.column === c && matchesRule(formulas.get(`${r}:${c}`) ?? raw, rule))
    if (rule) cell.dataset.ruleColor = rule.color
    let checkbox = cell.querySelector<HTMLButtonElement>(':scope > .cm-table-checkbox')
    if (type === 'checkbox' && !isTableFormula(raw)) {
      if (!checkbox) {
        checkbox = document.createElement('button')
        checkbox.type = 'button'; checkbox.className = 'cm-table-checkbox'; checkbox.setAttribute('role', 'checkbox')
        cell.appendChild(checkbox)
      }
      const checked = /^(true|yes|1|checked)$/i.test(raw)
      checkbox.setAttribute('aria-checked', String(checked))
      checkbox.setAttribute('aria-label', `Cell ${columnName(c)}${r + 1}`)
      checkbox.textContent = checked ? '✓' : ''
      cell.classList.add('is-checkbox-cell')
    } else checkbox?.remove()
    let link = cell.querySelector<HTMLButtonElement>(':scope > .cm-table-open-link')
    if (type === 'link' && /^https?:\/\//i.test(raw)) {
      if (!link) {
        link = document.createElement('button'); link.type = 'button'; link.className = 'cm-table-open-link'
        link.textContent = '↗'; link.setAttribute('aria-label', 'Open web link'); cell.appendChild(link)
      }
    } else link?.remove()
  }))
  for (const merge of model.options?.merges ?? []) {
    const anchor = rows[merge.r]?.cells[merge.c]
    if (!anchor) continue
    anchor.rowSpan = merge.rows; anchor.colSpan = merge.cols
    anchor.classList.add('cm-table-merged-anchor')
    if (model.columnWidths?.length) {
      const width = model.columnWidths.slice(merge.c, merge.c + merge.cols).reduce((a, b) => a + b, 0)
      if (width) for (const property of ['width', 'min-width', 'max-width']) anchor.style.setProperty(property, width + 'px', 'important')
    }
    for (let r = merge.r; r < merge.r + merge.rows; r++) for (let c = merge.c; c < merge.c + merge.cols; c++) {
      const cell = rows[r]?.cells[c]
      if (cell && cell !== anchor) { cell.classList.add('cm-table-merged-covered'); cell.dataset.mergeAnchor = `${merge.r}:${merge.c}` }
    }
  }
  applyTableFilter(wrap, model)
}

export function applyTableFilter(wrap: HTMLElement, model?: TableModel): void {
  const column = Number(wrap.dataset.filterColumn ?? -1)
  const query = (wrap.dataset.filterQuery ?? '').toLowerCase()
  const rows = Array.from(wrap.querySelectorAll<HTMLTableRowElement>('tbody tr:not(.cm-table-empty-row)'))
  const visible = rows.map((row) => {
    const cell = row.cells[column]
    const value = cell?.querySelector<HTMLElement>('[data-formula-value]')?.dataset.formulaValue ?? cell?.dataset.raw ?? ''
    return column < 0 || !query || value.toLowerCase().includes(query)
  })
  const options = model?.options ?? (wrap.dataset.tableOptions ? readModelFromDom(wrap).options : undefined)
  for (const merge of options?.merges ?? []) {
    if (visible.slice(merge.r, merge.r + merge.rows).some(Boolean)) {
      for (let r = merge.r; r < merge.r + merge.rows; r++) visible[r] = true
    }
  }
  rows.forEach((row, r) => row.classList.toggle('cm-table-column-filtered', !visible[r]))
  wrap.dispatchEvent(new Event('table-filter-updated'))
}

export function setupTablePresentationActions(wrap: HTMLElement, view: EditorView): () => void {
  const cleanupPicking = view.state.readOnly ? () => {} : setupFormulaRangePicking(wrap)
  const cleanupSheet = () => {}
  const change = (event: MouseEvent) => {
    if (!(event.target instanceof Element)) return
    const link = event.target.closest('.cm-table-open-link')
    if (link) {
      event.preventDefault(); event.stopPropagation()
      const raw = link.closest<HTMLTableCellElement>('td')?.dataset.raw
      if (raw && /^https?:\/\//i.test(raw)) openTableLink(view, raw)
      return
    }
    const anchor = event.target.closest<HTMLAnchorElement>('a[href]')
    if (anchor && (event.ctrlKey || event.metaKey)) {
      const href = anchor.getAttribute('href') || ''
      if (/^(https?:|mailto:)/i.test(href)) {
        event.preventDefault()
        event.stopPropagation()
        openTableLink(view, href)
        return
      }
    }
    if (view.state.readOnly) return
    const button = event.target.closest<HTMLButtonElement>('.cm-table-checkbox')
    if (!button) return
    event.preventDefault(); event.stopPropagation()
    const cell = button.closest<HTMLTableCellElement>('td')!
    const row = cell.parentElement as HTMLTableRowElement
    const model = readModelFromDom(wrap)
    if (!model.rows[row.sectionRowIndex]) return
    model.rows[row.sectionRowIndex][cell.cellIndex] = button.getAttribute('aria-checked') === 'true' ? 'FALSE' : 'TRUE'
    dispatchModel(view, wrap, model)
  }
  wrap.addEventListener('click', change)
  return () => { cleanupPicking(); cleanupSheet(); wrap.removeEventListener('click', change) }
}
