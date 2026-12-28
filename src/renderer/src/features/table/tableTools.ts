import { readModelFromDom } from './tableModel'
import { dispatchModel, flushPendingTableDispatch } from './tableShared'
import { applyTableFilter } from './tablePresentation'
import { columnName } from './tableFormula'
import type { CellRange } from './tableGrid'
import type { ColumnType, ColorRule } from './tableOptions'
import type { EditorView } from '@codemirror/view'

function makeDialog(title: string) {
  const dialog = document.createElement('dialog')
  dialog.className = 'cm-table-replace-dialog'
  const form = document.createElement('form')
  const heading = document.createElement('h3'); heading.textContent = title; form.appendChild(heading)
  const error = document.createElement('span'); error.setAttribute('role', 'status')
  const field = (label: string, input: HTMLElement) => {
    const wrapper = document.createElement('label'); wrapper.textContent = label; wrapper.appendChild(input); form.appendChild(wrapper)
  }
  const select = (values: [string, string][]) => {
    const el = document.createElement('select')
    values.forEach(([value, label]) => { const option = document.createElement('option'); option.value = value; option.textContent = label; el.appendChild(option) })
    return el
  }
  const actions = document.createElement('div')
  const cancel = document.createElement('button'); cancel.type = 'button'; cancel.textContent = 'Cancel'; cancel.onclick = () => dialog.close()
  const save = document.createElement('button'); save.type = 'submit'; save.textContent = 'Apply'
  const show = (apply: () => boolean, extra?: HTMLButtonElement) => {
    form.appendChild(error)
    if (extra) actions.appendChild(extra)
    actions.append(cancel, save); form.appendChild(actions); dialog.appendChild(form); document.body.appendChild(dialog)
    form.onsubmit = (event) => { event.preventDefault(); if (apply()) dialog.close() }
    dialog.addEventListener('close', () => dialog.remove(), { once: true })
    dialog.showModal()
  }
  return { dialog, form, field, select, error, show }
}

export function openTableFilter(wrap: HTMLElement): void {
  const model = readModelFromDom(wrap)
  const ui = makeDialog('Filter rows')
  const column = ui.select(model.header.map((name, c) => [String(c), `${columnName(c)} · ${name || 'Untitled'}`]))
  const query = document.createElement('input'); query.placeholder = 'Search text'
  column.value = wrap.dataset.filterColumn ?? '0'; query.value = wrap.dataset.filterQuery ?? ''
  ui.field('Column', column); ui.field('Contains', query)
  const clear = document.createElement('button'); clear.type = 'button'; clear.textContent = 'Clear filter'
  clear.onclick = () => { delete wrap.dataset.filterColumn; delete wrap.dataset.filterQuery; applyTableFilter(wrap); ui.dialog.close() }
  ui.show(() => { wrap.dataset.filterColumn = column.value; wrap.dataset.filterQuery = query.value.trim(); applyTableFilter(wrap); return true }, clear)
}

export function showTableFormulaHelp(): void {
  const ui = makeDialog('Table formulas')
  const help = document.createElement('p')
  help.textContent = 'Type a formula into any cell, starting with =. A1 refers to the first cell below the header. Try =SUM(A1:A3), =AVERAGE(B1:B3), =MIN(A1:A3), =MAX(A1:A3), or =A1+B1. Click a result to edit its formula.'
  ui.form.appendChild(help)
  ui.show(() => true)
  const submit = ui.form.querySelector<HTMLButtonElement>('button[type="submit"]')
  if (submit) submit.textContent = 'Done'
}

export function openColumnSettings(view: EditorView, wrap: HTMLElement, column: number): void {
  if (view.state.readOnly) return
  const model = readModelFromDom(wrap)
  const ui = makeDialog(`Column ${columnName(column)} settings`)
  const type = ui.select([['text', 'Text'], ['number', 'Number'], ['date', 'Date (YYYY-MM-DD)'], ['checkbox', 'Checkbox'], ['link', 'Web link']])
  type.value = model.options?.types?.[column] ?? 'text'
  const rule = model.options?.rules?.find((item) => item.column === column)
  const operator = ui.select([['', 'No rule'], ['gt', 'Greater than'], ['lt', 'Less than'], ['eq', 'Equals'], ['contains', 'Contains']])
  const value = document.createElement('input'); value.value = rule?.value ?? ''
  const color = ui.select([['green', 'Green'], ['amber', 'Amber'], ['red', 'Red']])
  operator.value = rule?.operator ?? ''; color.value = rule?.color ?? 'green'
  ui.field('Column type', type); ui.field('Highlight when', operator); ui.field('Value', value); ui.field('Color', color)
  ui.show(() => {
    if (operator.value && !value.value.trim()) { ui.error.textContent = 'Enter a value for the rule.'; return false }
    if (!wrap.isConnected) return false
    flushPendingTableDispatch()
    const next = readModelFromDom(wrap); next.options ??= {}
    next.options.types = Array.from({ length: next.header.length }, (_, c) => c === column ? type.value as ColumnType : next.options?.types?.[c] ?? 'text')
    next.options.rules = (next.options.rules ?? []).filter((item) => item.column !== column)
    if (operator.value) next.options.rules.push({ column, operator: operator.value as ColorRule['operator'], value: value.value.trim(), color: color.value as ColorRule['color'] })
    dispatchModel(view, wrap, next)
    return true
  })
}

export function mergeTableCells(view: EditorView, wrap: HTMLElement, range: CellRange, split = false): void {
  if (view.state.readOnly) return
  const model = readModelFromDom(wrap); model.options ??= {}
  const merges = model.options.merges ?? []
  const intersects = (m: { r: number; c: number; rows: number; cols: number }) =>
    m.r <= range.maxR && m.r + m.rows > range.minR && m.c <= range.maxC && m.c + m.cols > range.minC
  if (split) model.options.merges = merges.filter((m) => !intersects(m))
  else {
    if (range.minR < 0 || (range.minR === range.maxR && range.minC === range.maxC) || merges.some(intersects)) return
    for (let r = range.minR; r <= range.maxR; r++) for (let c = range.minC; c <= range.maxC; c++) {
      if ((r !== range.minR || c !== range.minC) && model.rows[r]?.[c]?.trim()) {
        const ui = makeDialog('Cannot merge these cells')
        ui.error.textContent = 'Clear the other selected cells first. Their contents would be hidden.'
        ui.show(() => true); return
      }
    }
    model.options.merges = [...merges, { r: range.minR, c: range.minC, rows: range.maxR - range.minR + 1, cols: range.maxC - range.minC + 1 }]
  }
  dispatchModel(view, wrap, model)
}
