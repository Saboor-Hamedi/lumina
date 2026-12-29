import { columnName, describeFormulaError, isTableFormula } from './tableFormula'
import { readModelFromDom } from './tableModel'
import { dispatchModel, flushPendingTableDispatch } from './tableShared'
import type { EditorView } from '@codemirror/view'
import { icons } from './tableIcons'
import { tableColumnDivider } from './tableResize'
import { TABLE_CONFIG } from './tableConfig'
import { t } from '../../core/i18n'

type SheetWrap = HTMLElement & {
  __getCoords?: (cell: HTMLTableCellElement) => { r: number; c: number }
  __getCellAt?: (r: number, c: number) => HTMLTableCellElement | null
  __setGridSelection?: (a: HTMLTableCellElement, b: HTMLTableCellElement) => void
  __selectAll?: () => void
}

let nextSheetId = 0
export function setupTableSheetUI(wrap: SheetWrap, view: EditorView): () => void {
  const scroll = wrap.querySelector<HTMLElement>('.cm-table-scroll-container')
  const table = scroll?.querySelector('table')
  if (!scroll || !table) return () => {}
  const controller = new AbortController(), events = { signal: controller.signal }
  const bar = document.createElement('div'); bar.className = 'cm-table-formula-bar'
  const address = document.createElement('button'); address.type = 'button'
  address.className = 'cm-table-formula-address'; address.textContent = '—'
  address.setAttribute('data-lumina-tooltip', 'Go to a cell'); address.setAttribute('aria-label', 'Go to a cell')
  const jump = document.createElement('input'); jump.type = 'text'; jump.className = 'cm-table-jump-input'
  jump.placeholder = 'A1'; jump.hidden = true; jump.setAttribute('aria-label', 'Cell address, such as A1')
  const fx = document.createElement('span'); fx.className = 'cm-table-formula-fx'; fx.textContent = 'ƒx'; fx.setAttribute('aria-hidden', 'true')
  const input = document.createElement('input'); input.type = 'text'; input.className = 'cm-table-formula-input'
  input.placeholder = 'Click a cell to view or edit its value'; input.setAttribute('aria-label', 'Cell value or formula'); input.disabled = true
  const status = document.createElement('span'); status.className = 'cm-table-formula-status'; status.setAttribute('role', 'status')
  const suggestions = document.createElement('div'); suggestions.className = 'cm-table-formula-suggestions'
  suggestions.id = 'cm-table-formula-suggestions-' + (++nextSheetId)
  suggestions.hidden = true; suggestions.setAttribute('role', 'listbox'); suggestions.setAttribute('aria-label', 'Formula suggestions')
  input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'list')
  input.setAttribute('aria-controls', suggestions.id); input.setAttribute('aria-expanded', 'false')
  bar.append(address, jump, fx, input, status, suggestions); scroll.before(bar)
  const gutter = document.createElement('div'); gutter.className = 'cm-table-sheet-gutter'
  const corner = document.createElement('button'); corner.type = 'button'; corner.className = 'cm-table-sheet-corner'
  corner.setAttribute('aria-label', 'Select entire table')
  corner.setAttribute('data-lumina-tooltip', t('table.selectAll'))
  corner.addEventListener('click', (event) => {
    event.preventDefault()
    event.stopPropagation()
    wrap.__selectAll?.()
  }, events)
  gutter.append(corner); scroll.prepend(gutter)
  let current: HTMLTableCellElement | null = null
  let editingBar = false
  const functions = [
    ['SUM', 'Add numbers'],
    ['AVERAGE', 'Find the average'],
    ['MIN', 'Find the smallest'],
    ['MAX', 'Find the largest'],
    ['COUNT', 'Count numbers'],
    ['COUNTA', 'Count non-empty cells'],
    ['MEDIAN', 'Find the middle value'],
    ['ROUND', 'Round to decimal places'],
    ['IF', 'Choose value by condition']
  ]
  let matches: string[][] = [], suggestionIndex = 0
  const hideSuggestions = () => {
    suggestions.hidden = true; suggestions.replaceChildren(); matches = []
    input.removeAttribute('aria-activedescendant')
    input.setAttribute('aria-expanded', 'false')
  }
  const highlightSuggestion = () => {
    Array.from(suggestions.children).forEach((el, i) => {
      el.classList.toggle('active', i === suggestionIndex)
      el.setAttribute('aria-selected', String(i === suggestionIndex))
    })
    input.setAttribute('aria-activedescendant', suggestions.id + '-' + suggestionIndex)
  }
  const acceptSuggestion = (index: number) => {
    const match = matches[index], end = input.selectionStart ?? input.value.length
    const prefix = /([A-Za-z]+)$/.exec(input.value.slice(0, end))
    if (!match || !prefix) return
    const after = input.value.slice(end)
    const name = match[0] + (after.startsWith('(') ? '' : '()')
    input.value = input.value.slice(0, end - prefix[0].length) + name + after
    const caret = end - prefix[0].length + name.length + (after.startsWith('(') ? 1 : -1)
    input.setSelectionRange(caret, caret); hideSuggestions()
  }
  const updateSuggestions = () => {
    const before = input.value.slice(0, input.selectionStart ?? input.value.length)
    const prefix = /(?:^=|[,(+\-*/])\s*([A-Za-z]+)$/.exec(before)?.[1]?.toUpperCase()
    if (!editingBar || !prefix) { hideSuggestions(); return }
    matches = functions.filter(([name]) => name.startsWith(prefix))
    if (!matches.length) { hideSuggestions(); return }
    suggestionIndex = 0; suggestions.replaceChildren(); suggestions.hidden = false
    input.setAttribute('aria-expanded', 'true')
    matches.forEach(([name, description], index) => {
      const option = document.createElement('button'); option.type = 'button'; option.setAttribute('role', 'option')
      option.id = suggestions.id + '-' + index; option.tabIndex = -1
      const title = document.createElement('span'); title.className = 'cm-table-suggestion-name'; title.textContent = name
      const detail = document.createElement('span'); detail.className = 'cm-table-suggestion-detail'; detail.textContent = description
      option.append(title, detail)
      option.addEventListener('pointerdown', (event) => event.preventDefault())
      option.addEventListener('click', () => acceptSuggestion(index))
      suggestions.appendChild(option)
    })
    highlightSuggestion()
  }
  const rowButtons = new Map<number, HTMLButtonElement>()
  const rowGrips = new Map<number, HTMLButtonElement>()
  let rowMovesLocked = false
  let lastTableOptions = ''
  let metrics: { row: number; top: number; height: number }[] = []
  let rowCount = 0, colCount = 0, scrollFrame = 0
  let activeHeader: HTMLElement | undefined, activeRow: HTMLElement | undefined
  let frame = 0
  const rows = () => Array.from(table.tBodies[0]?.rows ?? []).filter((r) => !r.classList.contains('cm-table-empty-row'))
  const fitSavedColumns = () => {
    if (wrap.classList.contains('is-resizing-table') || scroll.clientWidth <= 0) return
    const headers = Array.from(table.tHead?.rows[0]?.cells ?? [])
    if (!headers.length) return
    const parsed = (wrap.dataset.columnWidths ?? '').split(',').map(Number)
    const hasSavedWidths = parsed.length === headers.length && parsed.every((width) => Number.isFinite(width) && width > 0)
    const available = Math.max(0, scroll.clientWidth - 34)
    const minPerCol = headers.length <= 3 ? TABLE_CONFIG.minColumnWidth : TABLE_CONFIG.minGeneratedColumnWidth
    let widths: number[]
    if (hasSavedWidths) {
      widths = parsed.map((w) => Math.max(TABLE_CONFIG.minColumnWidth, Math.round(w)))
    } else {
      const base = Math.max(minPerCol, Math.floor(available / headers.length))
      widths = Array.from({ length: headers.length }, () => base)
    }
    const total = widths.reduce((sum, width) => sum + width, 0)
    if (total < available) widths[widths.length - 1] += available - total
    const tableWidth = widths.reduce((sum, width) => sum + width, 0)
    table.style.setProperty('width', `${tableWidth}px`, 'important')
    table.style.setProperty('min-width', `${tableWidth}px`, 'important')
    for (const row of Array.from(table.rows)) {
      let column = 0
      for (const cell of Array.from(row.cells)) {
        if (cell.classList.contains('cm-table-merged-covered')) continue
        const span = Math.max(1, cell.colSpan)
        const width = widths.slice(column, column + span).reduce((sum, value) => sum + value, 0)
        if (width > 0) {
          cell.style.setProperty('width', `${width}px`, 'important')
          cell.style.setProperty('min-width', `${width}px`, 'important')
          cell.style.setProperty('max-width', `${width}px`, 'important')
        }
        column += span
      }
    }
  }
  const renderRows = () => {
    scrollFrame = 0
    const top = Math.max(0, scroll.scrollTop - 120), bottom = scroll.scrollTop + scroll.clientHeight + 120
    let low = 0, high = metrics.length
    while (low < high) {
      const mid = (low + high) >>> 1
      if (metrics[mid].top + metrics[mid].height < top) low = mid + 1
      else high = mid
    }
    const visible = new Set<number>()
    const selected = current ? wrap.__getCoords?.(current)?.r : -1
    for (let i = low; i < metrics.length && metrics[i].top <= bottom; i++) {
      const item = metrics[i]; visible.add(item.row)
      let button = rowButtons.get(item.row)
      if (!button) {
        button = document.createElement('button'); button.type = 'button'; button.className = 'cm-table-sheet-row'
        button.textContent = String(item.row + 1); button.setAttribute('aria-label', 'Select row ' + (item.row + 1))
        button.dataset.row = String(item.row); gutter.appendChild(button); rowButtons.set(item.row, button)
      }
      button.style.top = item.top + 'px'; button.style.height = item.height + 'px'
      button.classList.toggle('cm-table-sheet-active', selected === item.row)
      if (!view.state.readOnly && rowCount > 1 && !rowMovesLocked) {
        let grip = rowGrips.get(item.row)
        if (!grip) {
          grip = document.createElement('button'); grip.type = 'button'
          grip.className = 'cm-table-reorder-grip cm-table-row-grip cm-table-gutter-grip'
          grip.dataset.axis = 'row'; grip.dataset.index = String(item.row)
          grip.setAttribute('aria-label', `Move row ${item.row + 1}. Use up or down arrow keys.`)
          grip.removeAttribute('title')
          grip.removeAttribute('data-tooltip')
          grip.removeAttribute('data-lumina-tooltip')
          grip.innerHTML = icons.grip; gutter.appendChild(grip); rowGrips.set(item.row, grip)
        }
        grip.style.top = item.top + 'px'; grip.style.height = item.height + 'px'
      }
    }
    rowButtons.forEach((button, row) => {
      if (!visible.has(row)) { button.remove(); rowButtons.delete(row) }
    })
    rowGrips.forEach((grip, row) => {
      if (!visible.has(row) || rowMovesLocked || rowCount < 2) { grip.remove(); rowGrips.delete(row) }
    })
  }
  const syncGutter = () => {
    frame = 0
    fitSavedColumns()
    const body = rows()
    rowCount = body.length
    colCount = table.tHead?.rows[0]?.cells.length ?? 0
    lastTableOptions = wrap.dataset.tableOptions ?? ''
    rowMovesLocked = Boolean(wrap.dataset.filterQuery ||
      (wrap.dataset.tableOptions && readModelFromDom(wrap).options?.merges?.length))
    let top = table.tHead?.offsetHeight ?? 0
    corner.style.height = top + 'px'
    metrics = []
    body.forEach((row, r) => {
      if (row.classList.contains('cm-table-column-filtered')) return
      const height = row.offsetHeight
      metrics.push({ row: r, top, height }); top += height
    })
    gutter.style.height = top + 'px'
    gutter.style.marginBottom = -top + 'px'
    const overflowY = scroll.scrollHeight > scroll.clientHeight +
      (scroll.classList.contains('cm-table-overflow-x') ? 8 : 2)
    const overflowX = scroll.scrollWidth > scroll.clientWidth +
      (overflowY ? 8 : 2)
    scroll.classList.toggle('cm-table-overflow-y', overflowY)
    scroll.classList.toggle('cm-table-overflow-x', overflowX)
    if (!overflowX && scroll.scrollLeft > 0) scroll.scrollLeft = 0
    scroll.classList.toggle('cm-table-scrolled-x', scroll.scrollLeft > 1)
    renderRows()
  }
  const schedule = () => { if (!frame) frame = requestAnimationFrame(syncGutter) }
  const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule)
  resize?.observe(table); resize?.observe(scroll)
  scroll.addEventListener('scroll', () => {
    scroll.classList.toggle('cm-table-scrolled-x', scroll.scrollLeft > 1)
    if (!scrollFrame) scrollFrame = requestAnimationFrame(renderRows)
  }, { ...events, passive: true })
  const show = (cell: HTMLTableCellElement | null) => {
    if (!cell || !table.contains(cell)) return
    if (current !== cell) current?.classList.remove('cm-table-sheet-current')
    current = cell
    current.classList.add('cm-table-sheet-current')
    const coord = wrap.__getCoords?.(cell)
    if (!coord) return
    address.textContent = coord.r < 0 ? columnName(coord.c) : columnName(coord.c) + (coord.r + 1)
    address.setAttribute('data-lumina-tooltip', `Go to a cell (${coord.r < 0 ? `column ${columnName(coord.c)}` : columnName(coord.c) + (coord.r + 1)})`)
    input.placeholder = coord.r < 0 ? 'Column name' : 'Empty cell'
    const raw = cell.dataset.raw ?? ''
    if (!editingBar) input.value = raw
    input.disabled = false
    input.readOnly = view.state.readOnly
    const result = cell.querySelector<HTMLElement>('[data-formula-value]')?.dataset.formulaValue ?? ''
    const reason = editingBar || cell.querySelector('.is-formula-editing') ? '' : describeFormulaError(result, raw)
    status.textContent = reason
    input.setAttribute('aria-invalid', String(Boolean(reason)))
    activeHeader?.classList.remove('cm-table-sheet-active')
    activeRow?.classList.remove('cm-table-sheet-active')
    activeHeader = table.tHead?.rows[0]?.cells[coord.c]
    activeRow = coord.r >= 0 ? rowButtons.get(coord.r) : undefined
    activeHeader?.classList.add('cm-table-sheet-active')
    activeRow?.classList.add('cm-table-sheet-active')
  }
  const closeJump = () => {
    if (jump.hasAttribute('aria-invalid')) { jump.removeAttribute('aria-invalid'); status.textContent = '' }
    jump.hidden = true; address.hidden = false
  }
  address.addEventListener('click', () => {
    jump.value = current ? address.textContent ?? '' : ''
    address.hidden = true; jump.hidden = false; jump.focus(); jump.select()
  }, events)
  jump.addEventListener('blur', closeJump, events)
  jump.addEventListener('keydown', (event) => {
    event.stopPropagation()
    if (event.key === 'Escape') { event.preventDefault(); closeJump(); address.focus(); return }
    if (event.key !== 'Enter') return
    event.preventDefault()
    const match = /^([a-z]+)([1-9]\d*)?$/i.exec(jump.value.trim())
    let col = 0
    for (const letter of match?.[1].toUpperCase() ?? '') col = col * 26 + letter.charCodeAt(0) - 64
    const row = match?.[2] ? Number(match[2]) - 1 : -1
    const cell = match && Number.isSafeInteger(col) && Number.isSafeInteger(row) ? wrap.__getCellAt?.(row, col - 1) : null
    if (!cell || cell.classList.contains('cm-table-empty-cell') || cell.parentElement?.classList.contains('cm-table-column-filtered') || cell.classList.contains('cm-table-merged-covered')) {
      jump.setAttribute('aria-invalid', 'true'); status.textContent = 'Cell is unavailable or hidden.'; return
    }
    jump.removeAttribute('aria-invalid'); status.textContent = ''; closeJump()
    wrap.__setGridSelection?.(cell, cell); show(cell)
    cell.querySelector<HTMLElement>('.cm-atomic-table-cell-source')?.focus({ preventScroll: true })
    const bounds = scroll.getBoundingClientRect(), rect = cell.getBoundingClientRect()
    const left = bounds.left + 34, right = bounds.left + scroll.clientWidth
    const top = bounds.top + (row < 0 ? 0 : table.tHead?.offsetHeight ?? 0), bottom = bounds.top + scroll.clientHeight
    if (rect.left < left || rect.width > right - left) scroll.scrollLeft += rect.left - left
    else if (rect.right > right) scroll.scrollLeft += rect.right - right
    if (row >= 0 && rect.top < top) scroll.scrollTop += rect.top - top
    else if (row >= 0 && rect.bottom > bottom) scroll.scrollTop += rect.bottom - bottom
  }, events)
  jump.addEventListener('input', () => {
    if (jump.hasAttribute('aria-invalid')) { jump.removeAttribute('aria-invalid'); status.textContent = '' }
  }, events)
  const activate = (source: Element | null) => {
    const cell = source?.closest<HTMLTableCellElement>('th, td') ?? null
    if (cell) show(cell)
  }
  const startEditing = (source: HTMLElement, replacement?: string) => {
    const wasEditing = source.classList.contains('is-formula-editing')
    source.classList.add('is-formula-editing')
    if (replacement !== undefined) {
      source.textContent = replacement
      source.dispatchEvent(new Event('input', { bubbles: true }))
    }
    const placeAtEnd = () => {
      if (document.activeElement !== source) return
      const range = document.createRange()
      range.selectNodeContents(source)
      range.collapse(false)
      const selection = window.getSelection()
      selection?.removeAllRanges()
      selection?.addRange(range)
    }
    placeAtEnd()
    // When entering edit mode from a click on a font-size:0 result cell, the browser's
    // subsequent mouseup can reset the caret to offset 0 — re-anchor at the end next frame.
    if (!wasEditing && replacement === undefined) {
      requestAnimationFrame(() => {
        const sel = window.getSelection()
        if (document.activeElement === source && (!sel || sel.isCollapsed)) placeAtEnd()
      })
    }
  }
  wrap.addEventListener('focusin', (event) => {
    if (event.target instanceof HTMLElement && event.target.matches('.cm-atomic-table-cell-source')) {
      activate(event.target)
      if (!view.state.readOnly && isTableFormula(event.target.parentElement?.dataset.raw ?? '') &&
        !event.target.classList.contains('is-formula-editing')) {
        startEditing(event.target)
      }
    }
  }, events)
  wrap.addEventListener('focusout', (event) => {
    if (event.target instanceof HTMLElement && event.target.classList.contains('is-formula-editing')) {
      event.target.classList.remove('is-formula-editing')
      if (current) show(current)
    }
  }, events)
  wrap.addEventListener('input', (event) => {
    if (event.target instanceof HTMLElement && event.target.matches('.cm-atomic-table-cell-source')) {
      if (isTableFormula(event.target.textContent ?? '')) event.target.classList.add('is-formula-editing')
      if (!editingBar) input.value = event.target.textContent ?? ''
    }
  }, events)
  wrap.addEventListener('click', (event) => {
    if (event.target instanceof Element) activate(event.target.closest('th, td'))
  }, events)
  wrap.addEventListener('table-cell-activated', (event) => show((event as CustomEvent<HTMLTableCellElement>).detail), events)
  wrap.addEventListener('dblclick', (event) => {
    if (view.state.readOnly || !(event.target instanceof Element)) return
    const source = event.target.closest<HTMLElement>('.cm-atomic-table-cell-source')
    if (source && isTableFormula(source.parentElement?.dataset.raw ?? '') && !source.classList.contains('is-formula-editing')) {
      show(source.parentElement as HTMLTableCellElement)
      source.focus({ preventScroll: true })
      startEditing(source)
    }
  }, { ...events, capture: true })
  let stopHeaderDrag: (() => void) | null = null
  wrap.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !(event.target instanceof Element)) return
    if (!view.state.readOnly && tableColumnDivider(event.target, event.clientX, table)) return
    const rowButton = event.target.closest<HTMLButtonElement>('[data-row]')
    const header = event.target.closest<HTMLTableCellElement>('thead th')
    if (!rowButton && (!header || !table.contains(header) || event.target.closest('button') ||
      event.clientY - header.getBoundingClientRect().top > 22)) return
    const body = rows(), head = table.tHead?.rows[0]
    if (!head || !body.length) return
    event.preventDefault(); event.stopImmediatePropagation(); stopHeaderDrag?.()
    const axis = rowButton ? 'row' : 'column'
    const first = rowButton ? Number(rowButton.dataset.row) : header!.cellIndex
    let last = first, x = event.clientX, y = event.clientY, dragFrame = 0
    const select = () => {
      if (axis === 'row') {
        const a = body[first], b = body[last]
        if (a?.cells.length && b?.cells.length) wrap.__setGridSelection?.(a.cells[0], b.cells[b.cells.length - 1])
      } else {
        const a = head.cells[first], b = body[body.length - 1].cells[last]
        if (a && b) wrap.__setGridSelection?.(a, b)
      }
    }
    const update = () => {
      dragFrame = 0
      const bounds = scroll.getBoundingClientRect()
      const dx = axis === 'column' ? x < bounds.left + 24 ? -8 : x > bounds.right - 24 ? 8 : 0 : 0
      const dy = axis === 'row' ? y < bounds.top + 24 ? -8 : y > bounds.bottom - 24 ? 8 : 0 : 0
      if (dx) scroll.scrollLeft += dx
      if (dy) scroll.scrollTop += dy
      const target = document.elementFromPoint(
        Math.max(bounds.left + 2, Math.min(x, bounds.right - 2)),
        Math.max(bounds.top + 2, Math.min(y, bounds.bottom - 2))
      )
      const cell = target?.closest<HTMLTableCellElement>('th, td')
      const button = target?.closest<HTMLButtonElement>('[data-row]')
      const next = axis === 'column' ? cell?.cellIndex :
        button ? Number(button.dataset.row) : (cell?.parentElement as HTMLTableRowElement | null)?.sectionRowIndex
      if (next !== undefined && next >= 0 && next !== last) { last = next; select() }
      if (dx || dy) dragFrame = requestAnimationFrame(update)
    }
    const move = (e: PointerEvent) => {
      if (e.pointerId !== event.pointerId) return
      x = e.clientX; y = e.clientY
      if (!dragFrame) dragFrame = requestAnimationFrame(update)
    }
    const stop = () => {
      if (dragFrame) cancelAnimationFrame(dragFrame)
      document.removeEventListener('pointermove', move, true)
      document.removeEventListener('pointerup', up, true)
      document.removeEventListener('pointercancel', stop, true)
      stopHeaderDrag = null
    }
    const up = (e: PointerEvent) => { if (e.pointerId === event.pointerId) stop() }
    stopHeaderDrag = stop
    document.addEventListener('pointermove', move, true)
    document.addEventListener('pointerup', up, true)
    document.addEventListener('pointercancel', stop, true)
    select()
  }, { ...events, capture: true })
  wrap.addEventListener('keydown', (event) => {
    if (!(event.target instanceof HTMLElement) || !event.target.matches('.cm-atomic-table-cell-source') ||
      !isTableFormula(event.target.parentElement?.dataset.raw ?? '') || event.target.classList.contains('is-formula-editing')) return
    if (event.key === 'F2' && !view.state.readOnly) {
      event.preventDefault(); event.stopImmediatePropagation(); startEditing(event.target); return
    }
    if (!view.state.readOnly && !event.ctrlKey && !event.metaKey && !event.altKey &&
      (event.key.length === 1 || event.key === 'Backspace' || event.key === 'Delete')) {
      event.preventDefault(); event.stopImmediatePropagation()
      startEditing(event.target, event.key.length === 1 ? event.key : '')
    }
  }, { ...events, capture: true })
  const saveBar = () => {
    if (!editingBar) return
    editingBar = false
    hideSuggestions()
    if (!current || !table.contains(current) || view.state.readOnly || input.value === current.dataset.raw) return
    const coords = wrap.__getCoords?.(current)
    if (!coords) return
    flushPendingTableDispatch()
    const model = readModelFromDom(wrap)
    if (coords.r < 0) model.header[coords.c] = input.value
    else if (model.rows[coords.r]) model.rows[coords.r][coords.c] = input.value
    dispatchModel(view, wrap, model)
  }
  input.addEventListener('focus', () => { editingBar = true }, events)
  input.addEventListener('blur', saveBar, events)
  input.addEventListener('input', updateSuggestions, events)
  input.addEventListener('keydown', (event) => {
    event.stopPropagation()
    if (!suggestions.hidden && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault()
      suggestionIndex = (suggestionIndex + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length
      highlightSuggestion(); return
    }
    if (!suggestions.hidden && event.key === 'Enter') { event.preventDefault(); acceptSuggestion(suggestionIndex); return }
    if (!suggestions.hidden && event.key === 'Escape') { event.preventDefault(); hideSuggestions(); return }
    if (event.key === 'Enter') { event.preventDefault(); saveBar(); input.blur() }
    if (event.key === 'Escape') {
      event.preventDefault(); editingBar = false; input.value = current?.dataset.raw ?? ''; input.blur()
    }
  }, events)
  wrap.addEventListener('keydown', () => {
    wrap.classList.add('cm-table-keyboard-nav')
  }, { ...events, capture: true })
  wrap.addEventListener('pointermove', () => {
    wrap.classList.remove('cm-table-keyboard-nav')
  }, { ...events, passive: true })
  wrap.addEventListener('table-model-updated', () => {
    if (current && !current.isConnected) {
      current.classList.remove('cm-table-sheet-current')
      activeHeader?.classList.remove('cm-table-sheet-active')
      activeRow?.classList.remove('cm-table-sheet-active')
      current = null
      activeHeader = undefined
      activeRow = undefined
    } else if (current?.isConnected && !editingBar) {
      show(current)
    }
    const nextCols = table.tHead?.rows[0]?.cells.length ?? 0
    const nextRows = rows().length
    if (nextCols !== colCount || nextRows !== rowCount) {
      if (frame) { cancelAnimationFrame(frame); frame = 0 }
      syncGutter()
    } else if ((wrap.dataset.tableOptions ?? '') !== lastTableOptions) {
      schedule()
    }
  }, events)
  wrap.addEventListener('table-filter-updated', schedule, events)
  schedule()
  return () => {
    stopHeaderDrag?.(); controller.abort(); resize?.disconnect()
    current?.classList.remove('cm-table-sheet-current')
    cancelAnimationFrame(frame); cancelAnimationFrame(scrollFrame); bar.remove(); gutter.remove()
  }
}
