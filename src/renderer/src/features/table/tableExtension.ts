import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import {
  Decoration,
  EditorView,
  WidgetType,
  keymap,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate
} from '@codemirror/view'
import { StateField, StateEffect, Facet, Prec, Transaction, type EditorState, type Range as StateRange } from '@codemirror/state'
import { undo, redo, isolateHistory } from '@codemirror/commands'
import type { SyntaxNode } from '@lezer/common'
import { treeGrowthEffect, treeProgressPlugin } from './tableParserProgress'
import { useWorkspaceStore } from '../../core/store/workspaceStore'
import { TableAutocomplete } from './tableAutocomplete'
import { setupTableFormattingToolbar } from './tableToolbar'
import './css/table.css'
import './css/tableheader.css'
import './css/tablefooter.css'
import './css/tableplusbutton.css'
import './css/tabledragcell.css'
import './css/tableresizecell.css'
import './css/tabletoolbar.css'
import './css/tablemenu.css'
import './css/tablepresentation.css'
import { openCellMenu } from './tableMenu'
import { setupTableSelection } from './tableSelection'
import { setupTableColResizing } from './tableResize'
import { setupTableReordering } from './tableDragDrop'
import { encodeTableOptions } from './tableOptions'
import { applyTablePresentation, setupTablePresentationActions } from './tablePresentation'
import { createTableHeaderDOM } from './tableHeader'
import { createTableFooterDOM, updateTableFooterCount, addTableFooterActions } from './tableFooter'

import { parseTable, serializeTable, readModelFromDom, getCellSource } from './tableModel'
import {
  renderCellSourceDecorated,
  makeCell,
  disposeCellListeners,
  updateActiveMarkForSource
} from './tableCell'
import { TABLE_CONFIG } from './tableConfig'
import { configureTableShared } from './tableShared'
import type { TableCellPosition, TableModel, TableWidgetRange } from './tableModel'

configureTableShared({
  findCurrentTableRange,
  placeCaretAtEnd,
  dispatchModel,
  dispatchModelFromDom,
  flushPendingTableDispatch,
  moveCellFocus,
  openTableLink(view, url) {
    view.state.facet(tableLinkClickFacet)(url)
  }
})

function getColumnWidths(model: TableModel): number[] {
  const count = model.header?.length || 0
  return Array.from({ length: count }, (_, index) => {
    const width = model.columnWidths?.[index]
    return width != null && Number.isFinite(width) && width > 0
      ? width
      : TABLE_CONFIG.defaultColumnWidth
  })
}

interface TableLineInfo {
  text: string
  number: number
  from: number
  to: number
}

interface TableDocument {
  line(number: number): TableLineInfo
  lineAt(position: number): TableLineInfo
}

type TableCellDom = HTMLTableCellElement & { __view?: EditorView }

function tableStartFrom(doc: TableDocument, startLine: TableLineInfo): number {
  let from = startLine.from
  for (
    let lineNumber = startLine.number - 1;
    lineNumber >= Math.max(1, startLine.number - 8);
    lineNumber -= 1
  ) {
    const text = doc.line(lineNumber).text.trim()
    if (
      text.match(/^<!--\s*table:\s*(.*?)\s*-->$/i) ||
      text.match(/^Table:\s*(.+)$/i) ||
      text.match(/^<!--\s*table-widths:\s*[\d, ]+\s*-->$/i) ||
      text.match(/^<!--\s*table-heights:\s*[\d, ]+\s*-->$/i) ||
      text.match(/^<!--\s*table-header-height:\s*\d+\s*-->$/i) ||
      text.match(/^<!--\s*table-options:\s*\S+\s*-->$/i)
    ) {
      from = doc.line(lineNumber).from
    } else if (from !== startLine.from) {
      break
    }
  }
  return from
}

const geometrySignatures = new WeakMap<HTMLTableElement, string>()

function applyTableGeometry(table: HTMLTableElement, model: TableModel): void {
  // Typing changes the model, but must not reset the widths of every cell.
  const signature = JSON.stringify([model.header.length, model.rows.length, model.columnWidths,
    model.rowHeights, model.headerHeight, model.options?.merges])
  if (geometrySignatures.get(table) === signature) return
  const header = table.querySelector<HTMLElement>('thead tr')
  if (header) {
    if (model.headerHeight) header.style.height = `${model.headerHeight}px`
    else header.style.removeProperty('height')
  }
  if (model.columnWidths?.length) {
    const widths = getColumnWidths(model)
    const totalWidth = widths.reduce((sum, width) => sum + width, 0)
    // Fill 100% of available editor width when narrower than the container,
    // while keeping min-width so user-sized wide tables still scroll horizontally.
    table.style.setProperty('width', '100%', 'important')
    table.style.setProperty('min-width', `${totalWidth}px`, 'important')
    Array.from(table.querySelectorAll<HTMLTableRowElement>('tr')).forEach((row) => {
      Array.from(row.children).forEach((cell, index) => {
        if (!(cell instanceof HTMLElement)) return
        const width = widths[index]
        if (width != null) {
          const pct = totalWidth > 0 ? ((width / totalWidth) * 100).toFixed(4) : ''
          cell.style.setProperty('width', pct ? `${pct}%` : `${width}px`, 'important')
          cell.style.setProperty('min-width', `${width}px`, 'important')
          cell.style.removeProperty('max-width')
        }
      })
    })
  } else {
    // New and generated tables fill the editor width, with a modest minimum
    // per column so wide tables remain readable and scroll horizontally.
    const columnCount = model.header?.length || 1
    table.style.setProperty('width', '100%', 'important')
    table.style.setProperty(
      'min-width',
      `max(100%, ${columnCount * (columnCount <= 3 ? TABLE_CONFIG.minColumnWidth : TABLE_CONFIG.minGeneratedColumnWidth)}px)`,
      'important'
    )
    Array.from(table.querySelectorAll<HTMLTableRowElement>('tr')).forEach((row) => {
      Array.from(row.children).forEach((cell) => {
        if (!(cell instanceof HTMLElement)) return
        cell.style.removeProperty('width')
        cell.style.removeProperty('min-width')
        cell.style.removeProperty('max-width')
      })
    })
    Array.from(table.querySelectorAll<HTMLTableCellElement>('thead th')).forEach((cell) => {
      cell.style.width = `${100 / columnCount}%`
    })
  }

  const rowHeights = model.rowHeights ?? []
  if (rowHeights.length) {
    Array.from(table.querySelectorAll('tbody tr:not(.cm-table-empty-row)')).forEach(
      (row, index) => {
        const height = rowHeights[index]
        if (height && row instanceof HTMLElement) row.style.height = `${height}px`
      }
    )
  } else {
    Array.from(table.querySelectorAll('tbody tr:not(.cm-table-empty-row)')).forEach((row) => {
      if (row instanceof HTMLElement) row.style.removeProperty('height')
    })
  }
  geometrySignatures.set(table, signature)
}

export function findCurrentTableRange(view: EditorView, dom: Element): TableWidgetRange | null {
  if (!dom) return null
  const element = dom as HTMLElement
  const wrap = (element.closest('.cm-atomic-table') as HTMLElement | null) || element
  if (!wrap) return null

  const doc = view.state.doc
  const tree = syntaxTree(view.state)

  let pos = -1
  if (wrap.dataset && wrap.dataset.tableFrom != null) {
    const parsedFrom = parseInt(wrap.dataset.tableFrom, 10)
    if (!isNaN(parsedFrom) && parsedFrom >= 0 && parsedFrom <= doc.length) {
      pos = parsedFrom
    }
  }

  if (pos < 0) {
    try {
      pos = view.posAtDOM(wrap)
    } catch {}
  }

  if (pos < 0) {
    try {
      pos = view.posAtDOM(wrap)
    } catch {}
  }

  if (pos < 0) {
    const child = wrap.querySelector('th, td, .cm-atomic-table-cell-source')
    if (child) {
      try {
        pos = view.posAtDOM(child)
      } catch {}
    }
  }

  // Find all Table nodes in the syntax tree
  const tableNodes: SyntaxNode[] = []
  tree.iterate({
    enter: (n) => {
      if (n.name === 'Table') {
        tableNodes.push(n.node)
        return false
      }
    }
  })

  if (tableNodes.length === 0) return null

  const nodeAtPosition = (candidatePos: number): SyntaxNode | null => {
    if (candidatePos < 0) return null
    return (
      tableNodes.find((node) => {
        const startLine = doc.lineAt(node.from)
        const tableFrom = tableStartFrom(doc, startLine)
        return (
          candidatePos === tableFrom ||
          candidatePos === node.from ||
          (candidatePos >= node.from && candidatePos <= node.to)
        )
      }) || null
    )
  }

  // Prefer the saved widget position. If document edits made it stale,
  // use CodeMirror's live DOM position and refresh the widget metadata.
  let targetNode = nodeAtPosition(pos)
  if (!targetNode) {
    try {
      targetNode = nodeAtPosition(view.posAtDOM(wrap))
    } catch {
      // Some detached widgets cannot be mapped back to a document position.
    }
  }

  // 2. DOM order is safe only when there is one possible table.
  if (!targetNode) {
    const allTables = Array.from(view.dom.querySelectorAll('.cm-atomic-table'))
    const tableIdx = allTables.indexOf(wrap)
    if (tableNodes.length === 1 && tableIdx === 0) targetNode = tableNodes[0]
  }

  if (targetNode) {
    const startLine = doc.lineAt(targetNode.from)
    const fromPos = tableStartFrom(doc, startLine)
    const endLine = doc.lineAt(targetNode.to)
    let lastTableLine = startLine
    for (let n = startLine.number; n <= endLine.number; n++) {
      const l = doc.line(n)
      if (l.text.includes('|')) {
        lastTableLine = l
      } else {
        break
      }
    }
    const tableWrap = wrap as HTMLElement
    tableWrap.dataset.tableFrom = String(fromPos)
    tableWrap.dataset.tableTo = String(lastTableLine.to)
    return { from: fromPos, to: lastTableLine.to }
  }

  return null
}
// ---- DOM helpers ----------------------------------------------------
export function placeCaretAtEnd(el: HTMLElement): void {
  const range = document.createRange()
  range.selectNodeContents(el)
  range.collapse(false)
  const sel = window.getSelection()
  if (!sel) return
  sel.removeAllRanges()
  sel.addRange(range)
}
export function scrollCellIntoView(
  scrollContainer: HTMLElement | null,
  targetCell: HTMLElement | null
): void {
  if (!scrollContainer || !targetCell) return
  const cell = targetCell.closest('th, td') || targetCell
  const cellRect = cell.getBoundingClientRect()
  const containerRect = scrollContainer.getBoundingClientRect()

  // Vertical scroll adjustment (ensure cell/cursor is completely above footer)
  if (cellRect.bottom > containerRect.bottom) {
    const diff = cellRect.bottom - containerRect.bottom + TABLE_CONFIG.scrollOffset.vertical
    scrollContainer.scrollTop += diff
  } else if (cellRect.top < containerRect.top) {
    const diff = containerRect.top - cellRect.top + TABLE_CONFIG.scrollOffset.vertical
    scrollContainer.scrollTop -= diff
  }

  // Horizontal scroll adjustment (ensure cell/cursor is within visible columns)
  const visibleLeft = containerRect.left + 34
  const visibleRight = containerRect.left + scrollContainer.clientWidth
  if (cellRect.width > visibleRight - visibleLeft) {
    if (Math.abs(cellRect.left - visibleLeft) > 1) scrollContainer.scrollLeft += cellRect.left - visibleLeft
  } else if (cellRect.right > visibleRight) {
    const diff = cellRect.right - visibleRight + TABLE_CONFIG.scrollOffset.horizontal
    scrollContainer.scrollLeft += diff
  } else if (cellRect.left < visibleLeft) {
    const diff = visibleLeft - cellRect.left + TABLE_CONFIG.scrollOffset.horizontal
    scrollContainer.scrollLeft -= diff
  }
}
export function getAllCells(wrap: Element): HTMLTableCellElement[] {
  return Array.from(wrap.querySelectorAll('thead th, tbody tr:not(.cm-table-empty-row) td'))
}

function tableModelSignature(model: TableModel): string {
  return [
    model.caption || '',
    ...(model.alignments || []),
    ...(model.header || []),
    ...(model.rows || []).flat(),
    ...(model.columnWidths || []).map((w) => Math.round(w)),
    ...(model.rowHeights || []).map((h) => Math.round(h)),
    model.headerHeight || '',
    encodeTableOptions(model.options)
  ].join('\u0001')
}

// ---- widget ---------------------------------------------------------
export class TableWidget extends WidgetType {
  readonly from: number
  readonly to: number
  readonly signature: string
  readonly model!: TableModel

  constructor(model: TableModel, from = -1, to = -1) {
    super()
    this.from = from
    this.to = to
    Object.defineProperty(this, 'model', {
      enumerable: true,
      configurable: true,
      writable: true,
      value: model
    })
    this.signature = tableModelSignature(model)
  }

  get estimatedHeight() {
    return Math.min(
      TABLE_CONFIG.maxWidgetHeight,
      this.model.rows.length * TABLE_CONFIG.rowHeightEstimate + TABLE_CONFIG.widgetHeightPadding
    )
  }

  eq(other: WidgetType): boolean {
    return other instanceof TableWidget && this.signature === other.signature
  }
  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'cm-atomic-table'
    wrap.tabIndex = -1
    if (this.from >= 0) {
      wrap.dataset.tableFrom = String(this.from)
    }
    if (this.to >= 0) {
      wrap.dataset.tableTo = String(this.to)
    }
    if (this.model.caption) {
      wrap.dataset.caption = this.model.caption
    }
    if (this.model.columnWidths?.length) {
      wrap.dataset.columnWidths = this.model.columnWidths.join(',')
    }
    if (this.model.rowHeights?.length) wrap.dataset.rowHeights = this.model.rowHeights.join(',')
    if (this.model.headerHeight) wrap.dataset.headerHeight = String(this.model.headerHeight)
    if (encodeTableOptions(this.model.options)) wrap.dataset.tableOptions = encodeTableOptions(this.model.options)

    wrap.addEventListener('keydown', (event) => {
      if (view.state.readOnly) return
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
        event.preventDefault()
        event.stopPropagation()
        view.dispatch({
          selection: { anchor: 0, head: view.state.doc.length }
        })
        view.focus()
      }
    })

    wrap.addEventListener('mousedown', (event: MouseEvent) => {
      if (view.state.readOnly) return
      const target = event.target
      if (!(target instanceof Element)) return
      if (target.closest('button, input, textarea, select')) return

      const source = target.closest('.cm-atomic-table-cell-source')
      if (source) return // Let normal focus happen if they clicked directly in the editable text

      if (target.closest('.cm-table-ui-header')) return // Let clicks inside the header pass through to buttons

      if (!target.closest('.cm-table-scroll-container')) return // Let CodeMirror handle clicks in the 16px top/bottom spacer gap

      // They clicked on padding or borders inside the visual table container
      event.preventDefault() // Prevent CodeMirror from taking focus and drawing a giant cursor

      const cell = target.closest('td, th')
      if (cell) {
        const innerSource = cell.querySelector<HTMLElement>('.cm-atomic-table-cell-source')
        if (innerSource) {
          innerSource.focus({ preventScroll: true })
          placeCaretAtEnd(innerSource)
          updateActiveMarkForSource(innerSource)
        }
      }
    })

    createTableHeaderDOM(view, wrap, this.model)

    const scrollContainer = document.createElement('div')
    scrollContainer.className = 'cm-table-scroll-container'

    // Allow vertical wheel scrolling inside tall tables while chaining cleanly to
    // the outer CodeMirror editor when at the table's scroll boundaries or when
    // the table does not overflow vertically. Only map vertical wheel to horizontal
    // scroll when Shift is held so plain mouse-wheel scrolling always moves up/down.
    scrollContainer.addEventListener(
      'wheel',
      (e) => {
        const canScrollY = scrollContainer.scrollHeight > scrollContainer.clientHeight + 2
        const canScrollX = scrollContainer.scrollWidth > scrollContainer.clientWidth + 2
        const isVerticalGesture = Math.abs(e.deltaY) >= Math.abs(e.deltaX)

        if (e.shiftKey && canScrollX && e.deltaY !== 0) {
          const atLeft = scrollContainer.scrollLeft <= 0
          const atRight =
            scrollContainer.scrollLeft + scrollContainer.clientWidth >=
            scrollContainer.scrollWidth - 1
          if ((e.deltaY < 0 && !atLeft) || (e.deltaY > 0 && !atRight)) {
            scrollContainer.scrollLeft += e.deltaY
            e.stopPropagation()
          }
          return
        }

        if (isVerticalGesture) {
          if (!canScrollY) return
          const atTop = scrollContainer.scrollTop <= 0
          const atBottom =
            scrollContainer.scrollTop + scrollContainer.clientHeight >=
            scrollContainer.scrollHeight - 1
          if ((e.deltaY < 0 && !atTop) || (e.deltaY > 0 && !atBottom)) {
            e.stopPropagation()
          }
          return
        }

        if (canScrollX && e.deltaX !== 0) {
          const atLeft = scrollContainer.scrollLeft <= 0
          const atRight =
            scrollContainer.scrollLeft + scrollContainer.clientWidth >=
            scrollContainer.scrollWidth - 1
          if ((e.deltaX < 0 && !atLeft) || (e.deltaX > 0 && !atRight)) {
            e.stopPropagation()
          }
        }
      },
      { passive: true }
    )

    const table = document.createElement('table')
    scrollContainer.appendChild(table)
    wrap.appendChild(scrollContainer)

    const rowCount = this.model.rows ? this.model.rows.length : 0
    const colCount = this.model.header ? this.model.header.length : 0

    const thead = document.createElement('thead')

    const headerRow = document.createElement('tr')
    for (let i = 0; i < colCount; i++) {
      const cell = makeCell('th', this.model.header[i], view)
      if (this.model.alignments?.[i]) {
        cell.style.textAlign = this.model.alignments[i]
        const source = cell.querySelector<HTMLElement>('.cm-atomic-table-cell-source')
        if (source) source.style.textAlign = this.model.alignments[i]
      }
      headerRow.appendChild(cell)
    }

    thead.appendChild(headerRow)
    table.appendChild(thead)
    const tbody = document.createElement('tbody')

    if (rowCount === 0) {
      const emptyTr = document.createElement('tr')
      emptyTr.className = 'cm-table-empty-row'
      const emptyTd = document.createElement('td')
      emptyTd.colSpan = colCount || 1
      emptyTd.className = 'cm-table-empty-cell'
      emptyTd.innerHTML = `
        <div class="cm-table-empty-state">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="3" width="18" height="18" rx="2"></rect>
            <line x1="3" y1="9" x2="21" y2="9"></line>
            <line x1="3" y1="15" x2="21" y2="15"></line>
            <line x1="9" y1="3" x2="9" y2="21"></line>
            <line x1="15" y1="3" x2="15" y2="21"></line>
          </svg>
          <span>No data rows yet</span>
          <button type="button" class="cm-table-empty-add-btn">+ Add Row</button>
        </div>
      `
      const addBtn = emptyTd.querySelector<HTMLButtonElement>('.cm-table-empty-add-btn')
      const handleAddRow = (e: MouseEvent) => {
        e.preventDefault()
        e.stopPropagation()
        const m = readModelFromDom(wrap)
        const cols = m.header.length > 0 ? m.header.length : colCount || 1
        m.rows = [Array(cols).fill('')]
        dispatchModel(view, wrap, m, { isHeader: false, rowIdx: 0, colIdx: 0 })
      }
      addBtn?.addEventListener('mousedown', handleAddRow)
      addBtn?.addEventListener('click', handleAddRow)
      emptyTr.appendChild(emptyTd)
      tbody.appendChild(emptyTr)
    } else {
      for (let r = 0; r < rowCount; r++) {
        const row = this.model.rows[r]
        const tr = document.createElement('tr')
        for (let c = 0; c < colCount; c++) {
          const cell = makeCell('td', row[c] ?? '', view)
          if (this.model.alignments?.[c]) {
            cell.style.textAlign = this.model.alignments[c]
            const source = cell.querySelector<HTMLElement>('.cm-atomic-table-cell-source')
            if (source) source.style.textAlign = this.model.alignments[c]
          }
          tr.appendChild(cell)
        }
        tbody.appendChild(tr)
      }
    }
    table.appendChild(tbody)

    applyTableGeometry(table, this.model)
    applyTablePresentation(wrap, this.model)
    ;(wrap as HTMLElement & { __cleanupPresentation?: () => void }).__cleanupPresentation = setupTablePresentationActions(wrap, view)

    const footer = createTableFooterDOM(this.model)
    addTableFooterActions(footer, wrap, view)
    wrap.appendChild(footer)

    setupTableFormattingToolbar()
    setupTableSelection(wrap, view)
    if (!view.state.readOnly) {
      ;(wrap as HTMLElement & { __cleanupResize?: () => void }).__cleanupResize =
        setupTableColResizing(wrap, (model) => dispatchModel(view, wrap, model))
      ;(wrap as HTMLElement & { __cleanupReorder?: () => void }).__cleanupReorder =
        setupTableReordering(wrap, view)
    }

    return wrap
  }
  updateDOM(dom: HTMLElement, view: EditorView): boolean {
    // Skip geometry re-application while a resize drag is active — the
    // grip owns the widths and re-applying from model.columnWidths
    // would fight the in-flight delta.
    if (dom.classList.contains('is-resizing-table')) {
      return true
    }

    const theadTr = dom.querySelector<HTMLTableRowElement>('thead tr')
    const tbody = dom.querySelector<HTMLTableSectionElement>('tbody')
    const table = dom.querySelector<HTMLTableElement>('table')
    if (!theadTr || !tbody || !table) return false

    const colCount = this.model.header.length
    const rowCount = this.model.rows.length

    // 1. Sync header row (ths)
    let ths = Array.from(theadTr.querySelectorAll<HTMLTableCellElement>('th'))
    while (ths.length < colCount) {
      const idx = ths.length
      const th = makeCell('th', this.model.header[idx] ?? '', view)
      theadTr.appendChild(th)
      ths.push(th)
    }
    while (ths.length > colCount) {
      const extraTh = ths.pop()
      if (extraTh) {
        disposeCellListeners(extraTh)
        extraTh.remove()
      }
    }

    for (let i = 0; i < colCount; i++) {
      ;(ths[i] as TableCellDom).__view = view
      const source = ths[i].querySelector<HTMLElement>('.cm-atomic-table-cell-source')

      // Sync alignments
      const align = this.model.alignments?.[i] || ''
      ths[i].style.textAlign = align
      if (source) source.style.textAlign = align

      const textVal = this.model.header[i] ?? ''
      if (source?.parentElement && source.parentElement.dataset.raw !== textVal) {
        const isFocused = document.activeElement === source
        source.parentElement.dataset.raw = textVal
        if (!isFocused) {
          renderCellSourceDecorated(source)
        } else {
          const liveText = source.textContent ?? ''
          if (liveText.trim() !== textVal.trim()) {
            renderCellSourceDecorated(source)
            placeCaretAtEnd(source)
          }
        }
      }
    }

    // 2. Sync body rows (trs and tds)
    const emptyRow = tbody.querySelector('.cm-table-empty-row')
    if (rowCount === 0) {
      tbody.querySelectorAll('tr:not(.cm-table-empty-row)').forEach((tr) => {
        disposeCellListeners(tr)
        tr.remove()
      })
      if (!emptyRow) {
        const emptyTr = document.createElement('tr')
        emptyTr.className = 'cm-table-empty-row'
        const emptyTd = document.createElement('td')
        emptyTd.colSpan = colCount || 1
        emptyTd.className = 'cm-table-empty-cell'
        emptyTd.innerHTML = `
          <div class="cm-table-empty-state">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
              <rect x="3" y="3" width="18" height="18" rx="2"></rect>
              <line x1="3" y1="9" x2="21" y2="9"></line>
              <line x1="3" y1="15" x2="21" y2="15"></line>
              <line x1="9" y1="3" x2="9" y2="21"></line>
              <line x1="15" y1="3" x2="15" y2="21"></line>
            </svg>
            <span>No data rows yet</span>
            <button type="button" class="cm-table-empty-add-btn">+ Add Row</button>
          </div>
        `
        const addBtn = emptyTd.querySelector<HTMLButtonElement>('.cm-table-empty-add-btn')
        const handleAddRow = (e: MouseEvent) => {
          e.preventDefault()
          e.stopPropagation()
          const m = readModelFromDom(dom)
          const cols = m.header.length > 0 ? m.header.length : colCount || 1
          m.rows = [Array(cols).fill('')]
          dispatchModel(view, dom, m, { isHeader: false, rowIdx: 0, colIdx: 0 })
        }
        addBtn?.addEventListener('mousedown', handleAddRow)
        addBtn?.addEventListener('click', handleAddRow)
        emptyTr.appendChild(emptyTd)
        tbody.appendChild(emptyTr)
      } else {
        const emptyTd = emptyRow.querySelector<HTMLTableCellElement>('.cm-table-empty-cell')
        if (emptyTd) emptyTd.colSpan = colCount || 1
      }
    } else {
      if (emptyRow) emptyRow.remove()

      let trs = Array.from(tbody.querySelectorAll<HTMLTableRowElement>('tr:not(.cm-table-empty-row)'))
      // Add missing rows
      while (trs.length < rowCount) {
        const r = trs.length
        const tr = document.createElement('tr')
        for (let c = 0; c < colCount; c++) {
          const cell = makeCell('td', this.model.rows[r]?.[c] ?? '', view)
          if (this.model.alignments?.[c]) {
            cell.style.textAlign = this.model.alignments[c]
            const source = cell.querySelector<HTMLElement>('.cm-atomic-table-cell-source')
            if (source) source.style.textAlign = this.model.alignments[c]
          }
          tr.appendChild(cell)
        }
        tbody.appendChild(tr)
        trs.push(tr)
      }
      // Remove extra rows
      while (trs.length > rowCount) {
        const extraTr = trs.pop()
        if (extraTr) {
          disposeCellListeners(extraTr)
          extraTr.remove()
        }
      }

      // Sync cells within each row
      for (let r = 0; r < rowCount; r++) {
        const tr = trs[r]
        let tds = Array.from(tr.querySelectorAll<HTMLTableCellElement>('td'))
        while (tds.length < colCount) {
          const c = tds.length
          const cell = makeCell('td', this.model.rows[r]?.[c] ?? '', view)
          if (this.model.alignments?.[c]) {
            cell.style.textAlign = this.model.alignments[c]
            const source = cell.querySelector<HTMLElement>('.cm-atomic-table-cell-source')
            if (source) source.style.textAlign = this.model.alignments[c]
          }
          tr.appendChild(cell)
          tds.push(cell)
        }
        while (tds.length > colCount) {
          const extraTd = tds.pop()
          if (extraTd) {
            disposeCellListeners(extraTd)
            extraTd.remove()
          }
        }

        for (let c = 0; c < colCount; c++) {
          const td = tds[c]
          ;(td as TableCellDom).__view = view
          const source = td.querySelector<HTMLElement>('.cm-atomic-table-cell-source')
          const align = this.model.alignments?.[c] || ''
          td.style.textAlign = align
          if (source) source.style.textAlign = align

          const textVal = this.model.rows[r]?.[c] ?? ''
          if (source?.parentElement && source.parentElement.dataset.raw !== textVal) {
            const isFocused = document.activeElement === source
            source.parentElement.dataset.raw = textVal
            if (!isFocused) {
              renderCellSourceDecorated(source)
            } else {
              const liveText = source.textContent ?? ''
              if (liveText.trim() !== textVal.trim()) {
                renderCellSourceDecorated(source)
                placeCaretAtEnd(source)
              }
            }
          }
        }
      }
    }

    if (this.from >= 0) {
      dom.dataset.tableFrom = String(this.from)
    }
    if (this.to >= 0) {
      dom.dataset.tableTo = String(this.to)
    }

    if (this.model.caption !== dom.dataset.caption) {
      dom.dataset.caption = this.model.caption || ''
      const titleLabel = dom.querySelector('.cm-table-title-label')
      if (titleLabel) {
        titleLabel.textContent = this.model.caption || 'Table'
      }
      const titleBtn = dom.querySelector('.cm-table-title-btn')
      if (titleBtn) {
        titleBtn.setAttribute('data-tooltip', this.model.caption || 'Table')
      }
    }

    if (this.model.columnWidths?.length) {
      dom.dataset.columnWidths = this.model.columnWidths.join(',')
    } else {
      delete dom.dataset.columnWidths
    }
    if (this.model.rowHeights?.length) {
      dom.dataset.rowHeights = this.model.rowHeights.join(',')
    } else {
      delete dom.dataset.rowHeights
    }
    if (this.model.headerHeight) dom.dataset.headerHeight = String(this.model.headerHeight)
    else delete dom.dataset.headerHeight
    const options = encodeTableOptions(this.model.options)
    if (options) dom.dataset.tableOptions = options
    else delete dom.dataset.tableOptions

    applyTableGeometry(table, this.model)
    applyTablePresentation(dom, this.model)
    updateTableFooterCount(dom, this.model)
    dom.dispatchEvent(new Event('table-model-updated'))

    return true
  }
  destroy(dom: HTMLElement): void {
    dom.dispatchEvent(new Event('table-disposed'))
    const wrap = dom as any
    wrap.__cleanupPresentation?.()
    if (typeof wrap.__cleanupReorder === 'function') {
      wrap.__cleanupReorder()
      wrap.__cleanupReorder = undefined
    }
    if (typeof wrap.__cleanupResize === 'function') {
      wrap.__cleanupResize()
      wrap.__cleanupResize = undefined
    }
    if (typeof wrap?.__cleanupSelection === 'function') {
      wrap.__cleanupSelection()
      wrap.__cleanupSelection = undefined
    }
    disposeCellListeners(dom)
  }

  // Keep CM away from editable cells and controls that have their own
  // focus, selection, and keyboard behavior. Passive areas of the widget
  // remain visible to CM so it can preserve its native mouse behavior.
  ignoreEvent(event: Event) {
    const target = event.target
    if (!(target instanceof Element)) return true
    if (
      target.closest(
        '.cm-atomic-table-cell-source, button, input, textarea, select, [contenteditable="true"]'
      )
    ) {
      return true
    }
    const cell = target.closest('td, th')
    return Boolean(
      cell && ['mousedown', 'pointerdown', 'keydown', 'contextmenu'].includes(event.type)
    )
  }
}

export function cellRowIndex(cell: Element | null): number {
  if (!cell) return -1
  const targetCell = cell.closest ? cell.closest('th, td') || cell : cell
  const tr = targetCell.closest ? targetCell.closest('tr') : null
  const tbody = tr?.closest ? tr.closest('tbody') : null
  if (!tr || !tbody) return -1
  return Array.from(tbody.querySelectorAll('tr')).indexOf(tr)
}

export function cellColIndex(cell: Element | null): number {
  if (!cell) return -1
  const targetCell = cell.closest ? cell.closest('th, td') || cell : cell
  const tr = targetCell.closest ? targetCell.closest('tr') : null
  if (!tr) return -1
  return Array.from(tr.querySelectorAll('th, td')).indexOf(targetCell)
}

let pendingTableDispatch: { frame: number; view: EditorView; cell: HTMLElement } | null = null
let lastTableTypingCell: HTMLElement | null = null

export function flushPendingTableDispatch() {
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

  // Track focused cell before transaction so we can restore focus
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
    // Keep CM6 selection anchored inside the table while the widget DOM
    // rebuilds — without this the cursor snaps to pos 0.
    selection: { anchor: range.from },
    annotations: [Transaction.userEvent.of('input.table'), isolateHistory.of('full')]
  })

  // Re-focus the cell if one was active or explicitly requested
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
    if (pendingTableDispatch.view !== view ||
      pendingTableDispatch.cell.closest('.cm-atomic-table') !== cell.closest('.cm-atomic-table')) {
      flushPendingTableDispatch()
    } else cancelAnimationFrame(pendingTableDispatch.frame)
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
    // Tag as typing so CM6's history coalesces consecutive cell edits
    // gracefully. Because we are now dispatching fine-grained diffs,
    // CM6 will naturally break history groups on word boundaries/spaces
    // just like standard typing!
    annotations: [Transaction.userEvent.of('input.type'), ...(newCellEdit ? [isolateHistory.of('before')] : [])]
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
    // Never jump out of the table to pos 0 of the editor! Keep focus on the first cell.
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
        Math.abs(dir) === 1 || isLastCol ? 0 : Math.max(0, currentCol >= 0 ? currentCol : idx % colCount)
      appendRow(view, wrap, focusCol)
    } else {
      // jump out below safely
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
        // Extreme fallback if table range totally lost: just throw them to the end of the doc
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
    // Moving forward/down: place caret at start
    const sel = source.ownerDocument?.defaultView?.getSelection()
    if (sel) {
      const range = document.createRange()
      range.selectNodeContents(source)
      range.collapse(true)
      sel.removeAllRanges()
      sel.addRange(range)
    }
  } else {
    // Moving backward/up: place caret at end
    placeCaretAtEnd(source)
  }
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
// Backspace at the line immediately after a table normally deletes
// the `\n` separator and merges the line-below into the table's last
// source line. Lezer then re-parses the merged content as part of
// the table (or mangles it), producing the "swallow" behavior where
// content below the table looks like it's been absorbed as new rows.
//
// Instead, when the caret sits right after a Table and the user hits
// backspace, select the whole Table range — same pattern Obsidian
// uses for treating the table as an atomic unit for deletion. The
// caller can press backspace again to actually delete the selected
// table.
export function backspaceAtTableBoundary(view: EditorView): boolean {
  const { state } = view
  const sel = state.selection.main
  if (!sel.empty) return false
  const pos = sel.head
  if (pos === 0) return false

  const line = state.doc.lineAt(pos)
  // If the caret is not at the start of the line, let normal backspace edit text
  if (pos !== line.from) return false

  const tree = syntaxTree(state)
  let tableBefore: SyntaxNode | null = null
  tree.iterate({
    from: Math.max(0, pos - 3),
    to: pos,
    enter: (n) => {
      if (n.name !== 'Table') return
      if (n.to === pos || n.to + 1 === pos || n.to + 2 === pos) {
        tableBefore = n.node
      }
    }
  })

  if (!tableBefore) return false

  const tables = Array.from(view.dom.querySelectorAll<HTMLElement>('.cm-atomic-table'))
  const tableBeforeNode = tableBefore as SyntaxNode
  const startLine = state.doc.lineAt(tableBeforeNode.from)
  const target = tables.find((t) => {
    try {
      const p = view.posAtDOM(t)
      return p === startLine.from || p === tableBeforeNode.from
    } catch {
      return false
    }
  })

  if (target) {
    const trs = Array.from(target.querySelectorAll<HTMLTableRowElement>('tbody tr'))
    const lastRow = trs.length > 0 ? trs[trs.length - 1] : target.querySelector<HTMLTableRowElement>('thead tr')
    if (lastRow) {
      const cells = lastRow.querySelectorAll<HTMLElement>('.cm-atomic-table-cell-source')
      const lastCell = cells[cells.length - 1]
      if (lastCell) {
        if (line.text.trim() === '') {
          view.dispatch({
            changes: { from: Math.max(0, line.from - 1), to: line.to, insert: '' }
          })
        }
        lastCell.focus()
        placeCaretAtEnd(lastCell)
        return true
      }
    }
  }

  return false
}

export function arrowUpIntoTable(view: EditorView): boolean {
  const { state } = view
  const sel = state.selection.main
  if (!sel.empty) return false
  const pos = sel.head
  if (pos === 0) return false

  // Scan backwards in the syntax tree for a Table node whose end is
  // adjacent to the current cursor position. The table widget is a
  // block Decoration.replace that swallows all source lines, so
  // line.number - 1 points *inside* the replaced range and won't
  // find anything. We look up to ~3 chars back to handle the \n
  // separator between the table and the following line.
  const tree = syntaxTree(state)
  let tableNode: SyntaxNode | null = null
  tree.iterate({
    from: Math.max(0, pos - 3),
    to: pos,
    enter: (n) => {
      if (n.name !== 'Table') return
      if (n.to === pos || n.to + 1 === pos || n.to + 2 === pos) {
        tableNode = n.node
      }
    }
  })

  if (!tableNode) return false

  const tables = Array.from(view.dom.querySelectorAll<HTMLElement>('.cm-atomic-table'))
  const tableSyntaxNode = tableNode as SyntaxNode
  const startLine = state.doc.lineAt(tableSyntaxNode.from)
  const target = tables.find((t) => {
    try {
      const p = view.posAtDOM(t)
      return p === startLine.from || p === tableSyntaxNode.from
    } catch {
      return false
    }
  })

  if (target) {
    const trs = Array.from(target.querySelectorAll<HTMLTableRowElement>('tbody tr'))
    const lastRow = trs.length > 0 ? trs[trs.length - 1] : target.querySelector<HTMLTableRowElement>('thead tr')
    if (lastRow) {
      const cell = lastRow.querySelector<HTMLElement>('.cm-atomic-table-cell-source')
      if (cell) {
        cell.focus()
        placeCaretAtEnd(cell)
        return true
      }
    }
  }
  return false
}

export function arrowDownIntoTable(view: EditorView): boolean {
  const { state } = view
  const sel = state.selection.main
  if (!sel.empty) return false
  const pos = sel.head

  const line = state.doc.lineAt(pos)
  if (line.number === state.doc.lines) return false

  const nextLine = state.doc.line(line.number + 1)

  const tree = syntaxTree(state)
  let tableNode: SyntaxNode | null = null
  tree.iterate({
    from: nextLine.from,
    to: nextLine.to,
    enter: (n) => {
      if (n.name === 'Table') {
        tableNode = n.node
        return false
      }
    }
  })

  if (!tableNode) return false

  const tables = Array.from(view.dom.querySelectorAll<HTMLElement>('.cm-atomic-table'))
  const tableSyntaxNode = tableNode as SyntaxNode
  const startLine = state.doc.lineAt(tableSyntaxNode.from)
  const target = tables.find((t) => {
    try {
      const pos = view.posAtDOM(t)
      return pos === startLine.from || pos === tableSyntaxNode.from
    } catch {
      return false
    }
  })

  if (target) {
    const cell = target.querySelector<HTMLElement>('thead .cm-atomic-table-cell-source')
    if (cell) {
      cell.focus()
      placeCaretAtEnd(cell)
      return true
    }
  }
  return false
}

// ---- state field ----------------------------------------------------
export function buildTableWidgets(state: EditorState): DecorationSet {
  const doc = state.doc
  let hasPipe = false
  for (let i = 1; i <= doc.lines; i++) {
    if (doc.line(i).text.includes('|')) {
      hasPipe = true
      break
    }
  }
  if (!hasPipe) return Decoration.none

  const ranges: StateRange<Decoration>[] = []
  // Force full-doc parse so tables past the initial parsed region
  // also get the widget treatment. This StateField only rebuilds on
  // doc change; CM6's background parser advancing the tree later
  // doesn't retrigger it, so a partial tree at mount means orphaned
  // `| col |` raw lines for the rest of the session. 200ms budget
  // bounds the worst case on very long atoms.
  const tree = ensureSyntaxTree(state, state.doc.length, 200) ?? syntaxTree(state)
  tree.iterate({
    enter: (node) => {
      if (node.name !== 'Table') return
      const model = parseTable(state, node.node)
      if (!model) return
      const startLine = doc.lineAt(node.from)
      const endLine = doc.lineAt(node.to)
      const fromPos = tableStartFrom(doc, startLine)
      let lastTableLine = startLine
      for (let n = startLine.number; n <= endLine.number; n++) {
        const l = doc.line(n)
        if (l.text.includes('|')) {
          lastTableLine = l
        } else {
          break
        }
      }
      ranges.push(
        Decoration.replace({
          widget: new TableWidget(model, fromPos, lastTableLine.to),
          block: true
        }).range(fromPos, lastTableLine.to)
      )
      return false // don't descend
    }
  })
  return Decoration.set(ranges, true)
}
// Detect whether a doc change could have added, removed, or modified
// a Table node. Two cheap signals:
//
//   1. Any existing table decoration overlaps the changed range
//      (edit to / deletion of an existing table).
//   2. Any line touched by the change contains a pipe `|`. GFM
//      tables are pipe-delimited, so every table line has one and
//      editing one without touching a pipe character is impossible.
//      Prose rarely contains pipes; the occasional false positive
//      is fine because `buildTableWidgets` fails cleanly when
//      lezer didn't emit a Table.
//
// If neither fires, skip the full-doc walk and just map existing
// decorations through the change.
export function changeAffectsTables(tr: Transaction, existing: DecorationSet): boolean {
  let affected = false
  tr.changes.iterChanges((fromA, toA) => {
    if (affected) return
    existing.between(fromA, toA, () => {
      affected = true
      return false
    })
  })
  if (affected) return true
  const state = tr.state
  tr.changes.iterChanges((_fromA, _toA, fromB, toB) => {
    if (affected) return
    const startLine = state.doc.lineAt(fromB)
    const endLine = toB > startLine.to ? state.doc.lineAt(toB) : startLine
    for (let n = startLine.number; n <= endLine.number; n++) {
      if (state.doc.line(n).text.includes('|')) {
        affected = true
        break
      }
    }
  })
  return affected
}
const tableField = StateField.define<DecorationSet>({
  create: (state) => buildTableWidgets(state),
  update(deco, tr) {
    // Tree-growth effect: lezer's background parser caught up to a
    // region that wasn't parsed when we last built. Rebuild so any
    // newly-visible Table nodes get their widget.
    for (const effect of tr.effects) {
      if (effect.is(treeGrowthEffect)) return buildTableWidgets(tr.state)
    }
    if (!tr.docChanged) return deco
    const mapped = deco.map(tr.changes)
    if (!changeAffectsTables(tr, deco)) return mapped
    return buildTableWidgets(tr.state)
  },
  provide: (f) => EditorView.decorations.from(f)
})
const defaultLinkOpener = (url: string): void => {
  try {
    window.open(url, '_blank', 'noopener,noreferrer')
  } catch {
    // window.open can throw in sandboxed iframes etc.
  }
}
// Per-view facet so `makeCell`'s pointerdown handler can look up the
// current link-click callback. Avoids threading the config through the
// widget constructor and toDOM args.
export const tableLinkClickFacet = Facet.define<
  (url: string) => void,
  (url: string) => void
>({ combine: (values) => values[0] ?? defaultLinkOpener })

const tableSelectionSyncPlugin = ViewPlugin.fromClass(
  class {
    update(update: ViewUpdate): void {
      if (update.selectionSet || update.docChanged || update.viewportChanged) {
        this.syncSelection(update.view)
      }
    }
    syncSelection(view: EditorView): void {
      const sel = view.state.selection.main
      const tables = view.dom.querySelectorAll('.cm-atomic-table')

      // Full-document selection (Ctrl+A): just mark all tables as selected
      // without calling posAtDOM which triggers a layout measurement and
      // causes the widget to shrink during reflow.
      const isFullDocSelect = sel.from === 0 && sel.to === view.state.doc.length && !sel.empty
      if (isFullDocSelect) {
        for (const table of tables) {
          const hasFocus = table.contains(document.activeElement)
          const anchorNode = window.getSelection()?.anchorNode
          const hasDomSelection = anchorNode ? table.contains(anchorNode) : false
          if (!hasFocus && !hasDomSelection) {
            table.classList.add('cm-widget-selected-by-cm')
          }
        }
        return
      }

      for (const table of tables) {
        const pos = view.posAtDOM(table)
        const isSelected = pos !== null && pos >= sel.from && pos <= sel.to && !sel.empty

        const hasFocus = table.contains(document.activeElement)
        const anchorNode = window.getSelection()?.anchorNode
        const hasDomSelection = anchorNode ? table.contains(anchorNode) : false

        if (isSelected && !hasFocus && !hasDomSelection) {
          table.classList.add('cm-widget-selected-by-cm')
        } else {
          table.classList.remove('cm-widget-selected-by-cm')
        }
      }
    }
  }
)

export function preventTableDeletion(view: EditorView, event: string): boolean {
  const sel = view.state.selection.main
  if (sel.empty) return false

  // Check if the selection exactly matches a table
  const tables = Array.from(view.dom.querySelectorAll<HTMLElement>('.cm-atomic-table'))
  for (const t of tables) {
    const r = findCurrentTableRange(view, t)
    if (r && sel.from === r.from && sel.to === r.to) {
      // The table is fully selected natively!
      if (event === 'Enter') {
        // Just focus the table instead of deleting it!
        const cell = t.querySelector<HTMLElement>('.cm-atomic-table-cell-source')
        if (cell) {
          cell.focus()
          placeCaretAtEnd(cell)
        }
        return true
      }
    }
  }
  return false
}

export interface TableExtensionConfig {
  onLinkClick?: (url: string) => void
}

export function tables(config: TableExtensionConfig = {}) {
  setupTableFormattingToolbar()
  return [
    tableField,
    treeProgressPlugin,
    tableSelectionSyncPlugin,
    ...(config.onLinkClick ? [tableLinkClickFacet.of(config.onLinkClick)] : []),
    Prec.high(
      keymap.of([
        { key: 'Backspace', run: backspaceAtTableBoundary },
        { key: 'Enter', run: (view) => preventTableDeletion(view, 'Enter') },
        { key: 'ArrowUp', run: arrowUpIntoTable },
        { key: 'ArrowDown', run: arrowDownIntoTable }
      ])
    )
  ]
}
