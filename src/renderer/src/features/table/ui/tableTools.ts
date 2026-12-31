import { readModelFromDom } from '../data/tableModel'
import { dispatchModel, flushPendingTableDispatch } from '../shared/tableShared'
import { applyTableFilter } from '../layout/tablePresentation'
import { columnName } from '../data/tableFormula'
import type { CellRange } from '../layout/tableGrid'
import type { ColumnType, ColorRule } from '../data/tableOptions'
import type { EditorView } from '@codemirror/view'

const openFilters = new WeakMap<HTMLElement, () => void>()
let closeActiveToolPopover: (() => void) | null = null

export type TablePopoverAnchor = { x: number; y: number }

function createFloatingPopover(
  title: string,
  subtitle: string | null,
  wrap: HTMLElement | null,
  anchor?: TablePopoverAnchor,
  width = 276
) {
  closeActiveToolPopover?.()
  const controller = new AbortController()
  const events = { signal: controller.signal }

  const pop = document.createElement('div')
  pop.className = 'cm-table-tool-popover'
  pop.setAttribute('role', 'dialog')
  pop.setAttribute('aria-label', title)
  pop.style.width = `${width}px`

  const head = document.createElement('div')
  head.className = 'cm-table-tool-popover-head'
  const titleWrap = document.createElement('div')
  titleWrap.className = 'cm-table-tool-popover-title-wrap'
  const heading = document.createElement('span')
  heading.className = 'cm-table-tool-popover-title'
  heading.textContent = title
  titleWrap.appendChild(heading)
  if (subtitle) {
    const sub = document.createElement('span')
    sub.className = 'cm-table-tool-popover-sub'
    sub.textContent = subtitle
    titleWrap.appendChild(sub)
  }

  const closeBtn = document.createElement('button')
  closeBtn.type = 'button'
  closeBtn.className = 'cm-table-tool-popover-close'
  closeBtn.setAttribute('aria-label', 'Close')
  closeBtn.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`

  head.append(titleWrap, closeBtn)
  pop.appendChild(head)

  const body = document.createElement('div')
  body.className = 'cm-table-tool-popover-body'
  pop.appendChild(body)

  const close = () => {
    controller.abort()
    pop.remove()
    if (closeActiveToolPopover === close) closeActiveToolPopover = null
  }
  closeActiveToolPopover = close
  closeBtn.addEventListener('click', close, events)

  const position = () => {
    const vw = document.documentElement.clientWidth
    const vh = document.documentElement.clientHeight
    const rect = pop.getBoundingClientRect()
    const baseRect = !anchor && wrap ? wrap.getBoundingClientRect() : null
    const rawX = anchor ? anchor.x : baseRect ? baseRect.right - rect.width - 12 : (vw - rect.width) / 2
    const rawY = anchor ? anchor.y + 6 : baseRect ? baseRect.top + 36 : Math.min(140, (vh - rect.height) / 3)
    const left = Math.max(12, Math.min(rawX, vw - rect.width - 12))
    const top = Math.max(12, Math.min(rawY + rect.height <= vh - 12 ? rawY : rawY - rect.height - 12, vh - rect.height - 12))
    pop.style.left = `${Math.round(left)}px`
    pop.style.top = `${Math.round(top)}px`
  }

  document.body.appendChild(pop)
  position()

  document.addEventListener('pointerdown', (event) => {
    if (event.target instanceof Node && !pop.contains(event.target)) close()
  }, { ...events, capture: true })
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close()
    }
  }, { ...events, capture: true })
  window.addEventListener('resize', position, events)
  wrap?.addEventListener('table-disposed', close, events)

  return { pop, body, close, position, events }
}

function showTableNotice(message: string): void {
  document.querySelectorAll('.cm-table-paste-notice').forEach((el) => el.remove())
  const toast = document.createElement('div')
  toast.className = 'cm-table-paste-notice'
  toast.setAttribute('role', 'status')
  toast.textContent = message
  document.body.appendChild(toast)
  window.setTimeout(() => toast.remove(), 3200)
}

export function openTableFilter(wrap: HTMLElement, anchor: HTMLElement): void {
  const existing = openFilters.get(anchor)
  if (existing) { existing(); return }
  const model = readModelFromDom(wrap)
  const controller = new AbortController(), events = { signal: controller.signal }
  const pop = document.createElement('form')
  pop.className = 'cm-table-filter-popover'; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'Filter rows')
  const heading = document.createElement('div'); heading.className = 'cm-table-filter-heading'; heading.textContent = 'Filter rows'
  const label = document.createElement('div'); label.className = 'cm-table-filter-field'; label.textContent = 'Column'
  const choose = document.createElement('button'); choose.type = 'button'; choose.className = 'cm-table-filter-choose'
  choose.setAttribute('aria-expanded', 'false')
  choose.setAttribute('aria-label', 'Choose filter column')
  const list = document.createElement('div'); list.className = 'cm-table-filter-columns'; list.hidden = true
  let column = Math.max(0, Math.min(Number(wrap.dataset.filterColumn) || 0, model.header.length - 1))
  const search = document.createElement('input'); search.type = 'search'; search.placeholder = 'Find a column'
  search.className = 'cm-table-filter-column-search'; search.setAttribute('aria-label', 'Find a column')
  search.hidden = model.header.length <= 8
  const updateChoice = () => { choose.textContent = columnName(column) + ' · ' + (model.header[column] || 'Untitled') + ' ▾' }
  updateChoice()
  const renderColumns = () => {
    const term = search.value.trim().toLowerCase()
    list.replaceChildren()
    let count = 0
    model.header.forEach((name, c) => {
      const title = columnName(c) + ' · ' + (name || 'Untitled')
      if (!title.toLowerCase().includes(term) || count >= 50) return
      count++
      const option = document.createElement('button'); option.type = 'button'; option.textContent = title
      option.setAttribute('aria-pressed', String(c === column))
      option.onclick = () => {
        column = c; updateChoice(); list.hidden = true; search.hidden = true
        choose.setAttribute('aria-expanded', 'false'); choose.focus(); updatePreview(); position()
      }
      list.appendChild(option)
    })
    if (!count) { const empty = document.createElement('div'); empty.className = 'cm-table-filter-list-empty'; empty.textContent = 'No columns found'; list.appendChild(empty) }
  }
  renderColumns()
  search.addEventListener('input', () => { renderColumns(); position() }, events)
  choose.onclick = () => {
    list.hidden = !list.hidden; choose.setAttribute('aria-expanded', String(!list.hidden))
    search.hidden = list.hidden || model.header.length <= 8
    if (!list.hidden) {
      search.value = ''; renderColumns()
      const selected = list.querySelector<HTMLElement>('[aria-pressed="true"]')
      if (selected) list.scrollTop += selected.getBoundingClientRect().top - list.getBoundingClientRect().top
      if (!search.hidden) search.focus()
    }
    position()
  }
  label.append(choose, search, list)
  const queryLabel = document.createElement('label'); queryLabel.textContent = 'Contains'
  const query = document.createElement('input'); query.type = 'text'; query.placeholder = 'Enter text to filter'
  query.value = wrap.dataset.filterQuery ?? ''; queryLabel.appendChild(query)
  const preview = document.createElement('div'); preview.className = 'cm-table-filter-preview'; preview.setAttribute('role', 'status')
  let previewTimer = 0
  let previewColumn = -1, values: string[] = []
  const updatePreview = () => {
    if (previewColumn !== column) {
      previewColumn = column
      values = Array.from(wrap.querySelectorAll<HTMLTableRowElement>('tbody tr:not(.cm-table-empty-row)'), row => {
        const cell = row.cells[column]
        return (cell?.querySelector<HTMLElement>('[data-formula-value]')?.dataset.formulaValue ?? cell?.dataset.raw ?? '').toLowerCase()
      })
    }
    const term = query.value.trim().toLowerCase()
    const count = term ? values.reduce((n, value) => n + Number(value.includes(term)), 0) : values.length
    preview.textContent = term ? `${count} of ${values.length} rows match` : `All ${values.length} rows`
  }
  query.addEventListener('input', () => { window.clearTimeout(previewTimer); previewTimer = window.setTimeout(updatePreview, 120) }, events)
  updatePreview()
  const actions = document.createElement('div'); actions.className = 'cm-table-filter-actions'
  const clear = document.createElement('button'); clear.type = 'button'; clear.textContent = 'Clear filter'
  const apply = document.createElement('button'); apply.type = 'submit'; apply.textContent = 'Apply'
  actions.append(clear, apply); pop.append(heading, label, queryLabel, preview, actions)
  const close = (focus = false) => {
    window.clearTimeout(previewTimer)
    controller.abort(); pop.remove(); openFilters.delete(anchor); anchor.setAttribute('aria-expanded', 'false')
    if (focus && anchor.isConnected) anchor.focus({ preventScroll: true })
  }
  function position() {
    if (!anchor.isConnected) { close(); return }
    const rect = anchor.getBoundingClientRect(), bounds = pop.getBoundingClientRect()
    const width = document.documentElement.clientWidth, height = document.documentElement.clientHeight
    pop.style.left = Math.max(8, Math.min(rect.right - bounds.width, width - bounds.width - 8)) + 'px'
    const below = rect.bottom + 6
    pop.style.top = Math.max(8, Math.min(below + bounds.height <= height - 8 ? below : rect.top - bounds.height - 6, height - bounds.height - 8)) + 'px'
  }
  clear.onclick = () => { delete wrap.dataset.filterColumn; delete wrap.dataset.filterQuery; applyTableFilter(wrap); close(true) }
  pop.onsubmit = (event) => {
    event.preventDefault(); wrap.dataset.filterColumn = String(column); wrap.dataset.filterQuery = query.value.trim()
    applyTableFilter(wrap); close(true)
  }
  document.addEventListener('pointerdown', (event) => {
    if (event.target instanceof Node && !pop.contains(event.target) && !anchor.contains(event.target)) close()
  }, { ...events, capture: true })
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation()
      if (!list.hidden) { list.hidden = true; search.hidden = true; choose.setAttribute('aria-expanded', 'false'); choose.focus(); position() }
      else close(true)
    }
  }, { ...events, capture: true })
  window.addEventListener('resize', position, events)
  window.addEventListener('scroll', position, { ...events, capture: true, passive: true })
  wrap.addEventListener('table-disposed', () => close(), events)
  openFilters.set(anchor, () => close(true))
  anchor.setAttribute('aria-expanded', 'true'); document.body.appendChild(pop)
  position(); query.focus({ preventScroll: true })
}

export function showTableFormulaHelp(wrap?: HTMLElement, anchor?: TablePopoverAnchor): void {
  const ui = createFloatingPopover('Formulas', 'Click any example to copy', wrap ?? null, anchor, 272)
  const hint = document.createElement('p')
  hint.className = 'cm-table-tool-hint'
  hint.textContent = 'A1 is the first body cell in column A. Double-click a result cell to edit in the formula bar.'
  ui.body.appendChild(hint)

  const list = document.createElement('div')
  list.className = 'cm-table-formula-examples'
  const entries: [string, string][] = [
    ['Sum', '=SUM(A1:A3)'],
    ['Average', '=AVERAGE(B1:B3)'],
    ['Min / Max', '=MIN(A1:A3)'],
    ['Count numbers', '=COUNT(A1:A5)'],
    ['Count filled', '=COUNTA(A1:A5)'],
    ['Median', '=MEDIAN(A1:A5)'],
    ['Round', '=ROUND(AVERAGE(A1:A5), 2)'],
    ['Condition', '=IF(A1>=100, A1*0.9, A1)']
  ]
  for (const [name, formula] of entries) {
    const row = document.createElement('button')
    row.type = 'button'
    row.className = 'cm-table-formula-row'
    row.setAttribute('data-lumina-tooltip', `Copy ${formula}`)
    const label = document.createElement('span')
    label.className = 'cm-table-formula-row-label'
    label.textContent = name
    const code = document.createElement('code')
    code.textContent = formula
    row.append(label, code)
    row.addEventListener('click', () => {
      void navigator.clipboard?.writeText(formula)
      const prev = code.textContent
      code.textContent = 'Copied ✓'
      row.classList.add('is-copied')
      window.setTimeout(() => {
        if (code.isConnected) code.textContent = prev
        row.classList.remove('is-copied')
      }, 900)
    }, ui.events)
    list.appendChild(row)
  }
  ui.body.appendChild(list)
  ui.position()
}

export function openColumnSettings(
  view: EditorView,
  wrap: HTMLElement,
  column: number,
  anchor?: TablePopoverAnchor
): void {
  if (view.state.readOnly) return
  const model = readModelFromDom(wrap)
  const colName = model.header[column]?.trim() || null
  const ui = createFloatingPopover(`Column ${columnName(column)}`, colName, wrap, anchor, 282)

  let selectedType: ColumnType = model.options?.types?.[column] ?? 'text'
  const existingRule = model.options?.rules?.find((item) => item.column === column)
  let selectedOp: '' | ColorRule['operator'] = existingRule?.operator ?? ''
  let selectedColor: ColorRule['color'] = existingRule?.color ?? 'green'

  const form = document.createElement('form')
  form.className = 'cm-table-col-settings-form'

  // Section 1: Column Type segmented pills
  const typeSection = document.createElement('div')
  typeSection.className = 'cm-table-tool-section'
  const typeLabel = document.createElement('div')
  typeLabel.className = 'cm-table-tool-label'
  typeLabel.textContent = 'Column type'
  const typePills = document.createElement('div')
  typePills.className = 'cm-table-pill-group'
  const typeOptions: [ColumnType, string][] = [
    ['text', 'Text'],
    ['number', 'Number'],
    ['date', 'Date'],
    ['checkbox', 'Check'],
    ['link', 'Link']
  ]
  const typeButtons: HTMLButtonElement[] = []
  for (const [val, label] of typeOptions) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'cm-table-pill-btn'
    btn.textContent = label
    btn.setAttribute('aria-pressed', String(selectedType === val))
    btn.addEventListener('click', () => {
      selectedType = val
      typeButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(typeOptions[i][0] === selectedType)))
    }, ui.events)
    typeButtons.push(btn)
    typePills.appendChild(btn)
  }
  typeSection.append(typeLabel, typePills)

  // Section 2: Conditional Highlight
  const ruleSection = document.createElement('div')
  ruleSection.className = 'cm-table-tool-section'
  const ruleLabel = document.createElement('div')
  ruleLabel.className = 'cm-table-tool-label'
  ruleLabel.textContent = 'Highlight rule'
  const opPills = document.createElement('div')
  opPills.className = 'cm-table-pill-group'
  const opOptions: ['' | ColorRule['operator'], string, string][] = [
    ['', 'Off', 'No highlight rule'],
    ['gt', '>', 'Greater than'],
    ['lt', '<', 'Less than'],
    ['eq', '=', 'Equals'],
    ['contains', 'Has', 'Contains text']
  ]
  const ruleDetail = document.createElement('div')
  ruleDetail.className = 'cm-table-rule-detail'
  ruleDetail.hidden = !selectedOp

  const valueInput = document.createElement('input')
  valueInput.type = 'text'
  valueInput.className = 'cm-table-tool-input'
  valueInput.placeholder = 'Match value…'
  valueInput.value = existingRule?.value ?? ''

  const swatchWrap = document.createElement('div')
  swatchWrap.className = 'cm-table-color-swatches'
  const colors: [ColorRule['color'], string][] = [
    ['green', 'Green'],
    ['amber', 'Amber'],
    ['red', 'Red']
  ]
  const swatchButtons: HTMLButtonElement[] = []
  for (const [colorVal, colorLabel] of colors) {
    const swatch = document.createElement('button')
    swatch.type = 'button'
    swatch.className = `cm-table-color-swatch is-${colorVal}`
    swatch.setAttribute('aria-label', colorLabel)
    swatch.setAttribute('data-lumina-tooltip', colorLabel)
    swatch.setAttribute('aria-pressed', String(selectedColor === colorVal))
    swatch.addEventListener('click', () => {
      selectedColor = colorVal
      swatchButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(colors[i][0] === selectedColor)))
    }, ui.events)
    swatchButtons.push(swatch)
    swatchWrap.appendChild(swatch)
  }
  ruleDetail.append(valueInput, swatchWrap)

  const opButtons: HTMLButtonElement[] = []
  for (const [opVal, opShort, opTip] of opOptions) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'cm-table-pill-btn'
    btn.textContent = opShort
    btn.setAttribute('data-lumina-tooltip', opTip)
    btn.setAttribute('aria-pressed', String(selectedOp === opVal))
    btn.addEventListener('click', () => {
      selectedOp = opVal
      opButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(opOptions[i][0] === selectedOp)))
      ruleDetail.hidden = !selectedOp
      errorEl.textContent = ''
      ui.position()
      if (selectedOp) valueInput.focus({ preventScroll: true })
    }, ui.events)
    opButtons.push(btn)
    opPills.appendChild(btn)
  }
  ruleSection.append(ruleLabel, opPills, ruleDetail)

  const errorEl = document.createElement('div')
  errorEl.className = 'cm-table-tool-error'
  errorEl.setAttribute('role', 'status')

  const footer = document.createElement('div')
  footer.className = 'cm-table-tool-footer'
  const cancelBtn = document.createElement('button')
  cancelBtn.type = 'button'
  cancelBtn.className = 'cm-table-rename-cancel-btn'
  cancelBtn.textContent = 'Cancel'
  cancelBtn.addEventListener('click', ui.close, ui.events)
  const applyBtn = document.createElement('button')
  applyBtn.type = 'submit'
  applyBtn.className = 'cm-table-rename-save-btn'
  applyBtn.textContent = 'Apply'
  footer.append(cancelBtn, applyBtn)

  form.append(typeSection, ruleSection, errorEl, footer)
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    if (selectedOp && !valueInput.value.trim()) {
      errorEl.textContent = 'Enter a value for the highlight rule.'
      valueInput.focus({ preventScroll: true })
      return
    }
    if (!wrap.isConnected) { ui.close(); return }
    flushPendingTableDispatch()
    const next = readModelFromDom(wrap)
    next.options ??= {}
    next.options.types = Array.from({ length: next.header.length }, (_, c) =>
      c === column ? selectedType : next.options?.types?.[c] ?? 'text'
    )
    next.options.rules = (next.options.rules ?? []).filter((item) => item.column !== column)
    if (selectedOp) {
      next.options.rules.push({
        column,
        operator: selectedOp,
        value: valueInput.value.trim(),
        color: selectedColor
      })
    }
    dispatchModel(view, wrap, next)
    ui.close()
  }, ui.events)

  ui.body.appendChild(form)
  ui.position()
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
        showTableNotice('Clear the other selected cells first before merging.')
        return
      }
    }
    model.options.merges = [...merges, { r: range.minR, c: range.minC, rows: range.maxR - range.minR + 1, cols: range.maxC - range.minC + 1 }]
  }
  dispatchModel(view, wrap, model)
}
