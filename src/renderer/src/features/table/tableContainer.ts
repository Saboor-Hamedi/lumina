/**
 * tableContainer.ts
 *
 * Main CodeMirror table container widget and extension factory (formerly `tableExtension.ts`).
 *
 * Modular Architecture:
 * - `tableContainerDom.ts`      — Geometry, DOM lookup, scroll-into-view, signature & empty-row helpers
 * - `tableContainerDispatch.ts` — Model dispatch, rAF diffing, appendRow & cell focus navigation
 * - `tableContainerKeymap.ts`   — Boundary keyboard navigation & accidental-deletion guard
 */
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
import {
  StateField,
  Facet,
  Prec,
  Transaction,
  type EditorState,
  type Range as StateRange
} from '@codemirror/state'
import { treeGrowthEffect, treeProgressPlugin } from './data/tableParserProgress'
import { setupTableFormattingToolbar } from './ui/tableToolbar'
import './css/table.css'
import './css/tableheader.css'
import './css/tablefooter.css'
import './css/tableplusbutton.css'
import './css/tabledragcell.css'
import './css/tableresizecell.css'
import './css/tabletoolbar.css'
import './css/tablemenu.css'
import './css/tablepresentation.css'
import { setupTableSelection } from './ui/tableSelection'
import { setupTableColResizing } from './layout/tableResize'
import { setupTableReordering } from './layout/tableDragDrop'
import { encodeTableOptions } from './data/tableOptions'
import { applyTablePresentation, setupTablePresentationActions } from './layout/tablePresentation'
import { createTableHeaderDOM } from './layout/tableHeader'
import { createTableFooterDOM, updateTableFooterCount, addTableFooterActions } from './layout/tableFooter'
import { parseTable, type TableModel } from './data/tableModel'
import {
  renderCellSourceDecorated,
  makeCell,
  disposeCellListeners,
  updateActiveMarkForSource
} from './cell/tableCell'
import { TABLE_CONFIG } from './shared/tableConfig'
import { configureTableShared } from './shared/tableShared'
import {
  applyTableGeometry,
  cellColIndex,
  cellRowIndex,
  createEmptyStateRow,
  findCurrentTableRange,
  getAllCells,
  placeCaretAtEnd,
  scrollCellIntoView,
  tableModelSignature,
  tableStartFrom,
  type TableCellDom
} from './container/tableContainerDom'
import {
  appendRow,
  dispatchModel,
  dispatchModelFromDom,
  flushPendingTableDispatch,
  moveCellFocus
} from './container/tableContainerDispatch'
import {
  arrowDownIntoTable,
  arrowUpIntoTable,
  backspaceAtTableBoundary,
  preventTableDeletion
} from './container/tableContainerKeymap'

export {
  findCurrentTableRange,
  placeCaretAtEnd,
  scrollCellIntoView,
  getAllCells,
  cellRowIndex,
  cellColIndex,
  flushPendingTableDispatch,
  dispatchModel,
  dispatchModelFromDom,
  moveCellFocus,
  appendRow,
  backspaceAtTableBoundary,
  arrowUpIntoTable,
  arrowDownIntoTable,
  preventTableDeletion
}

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
    if (this.from >= 0) wrap.dataset.tableFrom = String(this.from)
    if (this.to >= 0) wrap.dataset.tableTo = String(this.to)
    if (this.model.caption) wrap.dataset.caption = this.model.caption
    if (this.model.columnWidths?.length) {
      wrap.dataset.columnWidths = this.model.columnWidths.join(',')
    }
    if (this.model.rowHeights?.length) wrap.dataset.rowHeights = this.model.rowHeights.join(',')
    if (this.model.headerHeight) wrap.dataset.headerHeight = String(this.model.headerHeight)
    const encodedOptions = encodeTableOptions(this.model.options)
    if (encodedOptions) wrap.dataset.tableOptions = encodedOptions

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
      if (target.closest('.cm-atomic-table-cell-source')) return
      if (target.closest('.cm-table-ui-header')) return
      if (!target.closest('.cm-table-scroll-container')) return

      event.preventDefault()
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
      tbody.appendChild(
        createEmptyStateRow(view, wrap, colCount, (v, w, m) =>
          dispatchModel(v, w, m, { isHeader: false, rowIdx: 0, colIdx: 0 })
        )
      )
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
    ;(wrap as HTMLElement & { __cleanupPresentation?: () => void }).__cleanupPresentation =
      setupTablePresentationActions(wrap, view)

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
    if (dom.classList.contains('is-resizing-table')) return true

    const theadTr = dom.querySelector<HTMLTableRowElement>('thead tr')
    const tbody = dom.querySelector<HTMLTableSectionElement>('tbody')
    const table = dom.querySelector<HTMLTableElement>('table')
    if (!theadTr || !tbody || !table) return false

    const colCount = this.model.header.length
    const rowCount = this.model.rows.length

    const ths = Array.from(theadTr.querySelectorAll<HTMLTableCellElement>('th'))
    while (ths.length < colCount) {
      const th = makeCell('th', this.model.header[ths.length] ?? '', view)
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
      const align = this.model.alignments?.[i] || ''
      ths[i].style.textAlign = align
      if (source) source.style.textAlign = align

      const textVal = this.model.header[i] ?? ''
      if (source?.parentElement && source.parentElement.dataset.raw !== textVal) {
        const isFocused = document.activeElement === source
        source.parentElement.dataset.raw = textVal
        if (!isFocused) {
          renderCellSourceDecorated(source)
        } else if ((source.textContent ?? '').trim() !== textVal.trim()) {
          renderCellSourceDecorated(source)
          placeCaretAtEnd(source)
        }
      }
    }

    const emptyRow = tbody.querySelector('.cm-table-empty-row')
    if (rowCount === 0) {
      tbody.querySelectorAll('tr:not(.cm-table-empty-row)').forEach((tr) => {
        disposeCellListeners(tr)
        tr.remove()
      })
      if (!emptyRow) {
        tbody.appendChild(
          createEmptyStateRow(view, dom, colCount, (v, w, m) =>
            dispatchModel(v, w, m, { isHeader: false, rowIdx: 0, colIdx: 0 })
          )
        )
      } else {
        const emptyTd = emptyRow.querySelector<HTMLTableCellElement>('.cm-table-empty-cell')
        if (emptyTd) emptyTd.colSpan = colCount || 1
      }
    } else {
      if (emptyRow) emptyRow.remove()

      const trs = Array.from(
        tbody.querySelectorAll<HTMLTableRowElement>('tr:not(.cm-table-empty-row)')
      )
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
      while (trs.length > rowCount) {
        const extraTr = trs.pop()
        if (extraTr) {
          disposeCellListeners(extraTr)
          extraTr.remove()
        }
      }

      for (let r = 0; r < rowCount; r++) {
        const tr = trs[r]
        const tds = Array.from(tr.querySelectorAll<HTMLTableCellElement>('td'))
        while (tds.length < colCount) {
          const cell = makeCell('td', this.model.rows[r]?.[tds.length] ?? '', view)
          if (this.model.alignments?.[tds.length]) {
            cell.style.textAlign = this.model.alignments[tds.length]
            const source = cell.querySelector<HTMLElement>('.cm-atomic-table-cell-source')
            if (source) source.style.textAlign = this.model.alignments[tds.length]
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
            } else if ((source.textContent ?? '').trim() !== textVal.trim()) {
              renderCellSourceDecorated(source)
              placeCaretAtEnd(source)
            }
          }
        }
      }
    }

    if (this.from >= 0) dom.dataset.tableFrom = String(this.from)
    if (this.to >= 0) dom.dataset.tableTo = String(this.to)

    if (this.model.caption !== dom.dataset.caption) {
      dom.dataset.caption = this.model.caption || ''
      const titleLabel = dom.querySelector('.cm-table-title-label')
      if (titleLabel) titleLabel.textContent = this.model.caption || 'Table'
      const titleBtn = dom.querySelector('.cm-table-title-btn')
      if (titleBtn) titleBtn.setAttribute('data-tooltip', this.model.caption || 'Table')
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
        if (l.text.includes('|')) lastTableLine = l
        else break
      }
      ranges.push(
        Decoration.replace({
          widget: new TableWidget(model, fromPos, lastTableLine.to),
          block: true
        }).range(fromPos, lastTableLine.to)
      )
      return false
    }
  })
  return Decoration.set(ranges, true)
}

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

const SAFE_TABLE_LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:'])

const defaultLinkOpener = (url: string): void => {
  try {
    const parsed = new URL(url.trim())
    if (!SAFE_TABLE_LINK_PROTOCOLS.has(parsed.protocol)) return
    window.open(parsed.toString(), '_blank', 'noopener,noreferrer')
  } catch {
    // Reject malformed URLs and sandboxed window.open errors silently.
  }
}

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
