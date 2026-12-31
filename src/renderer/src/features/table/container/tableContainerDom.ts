/**
 * tableContainerDom.ts
 *
 * DOM lookup, geometry layout, scroll-into-view, signature, and empty-row
 * helpers for the table container widget.
 */
import { syntaxTree } from '@codemirror/language'
import type { EditorView } from '@codemirror/view'
import type { SyntaxNode } from '@lezer/common'
import { encodeTableOptions } from '../data/tableOptions'
import { readModelFromDom, type TableModel, type TableWidgetRange } from '../data/tableModel'
import { TABLE_CONFIG } from '../shared/tableConfig'

export interface TableLineInfo {
  text: string
  number: number
  from: number
  to: number
}

export interface TableDocument {
  line(number: number): TableLineInfo
  lineAt(position: number): TableLineInfo
}

export type TableCellDom = HTMLTableCellElement & { __view?: EditorView }

const geometrySignatures = new WeakMap<HTMLTableElement, string>()

export function getColumnWidths(model: TableModel): number[] {
  const count = model.header?.length || 0
  return Array.from({ length: count }, (_, index) => {
    const width = model.columnWidths?.[index]
    return width != null && Number.isFinite(width) && width > 0
      ? width
      : TABLE_CONFIG.defaultColumnWidth
  })
}

export function tableStartFrom(doc: TableDocument, startLine: TableLineInfo): number {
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

function buildGeometrySignature(model: TableModel): string {
  const cw = model.columnWidths?.length ? model.columnWidths.join(',') : ''
  const rh = model.rowHeights?.length ? model.rowHeights.join(',') : ''
  const merges = model.options?.merges?.length
    ? model.options.merges
        .map((m) => `${m.r}:${m.c}:${m.rows}x${m.cols}`)
        .join(',')
    : ''
  return `${model.header.length}|${model.rows.length}|${model.headerHeight || 0}|${cw}|${rh}|${merges}`
}

export function applyTableGeometry(table: HTMLTableElement, model: TableModel): void {
  const signature = buildGeometrySignature(model)
  if (geometrySignatures.get(table) === signature) return

  const header = table.querySelector<HTMLElement>('thead tr')
  if (header) {
    if (model.headerHeight) header.style.height = `${model.headerHeight}px`
    else header.style.removeProperty('height')
  }

  if (model.columnWidths?.length) {
    const widths = getColumnWidths(model)
    const totalWidth = widths.reduce((sum, width) => sum + width, 0)
    const lastIdx = widths.length - 1
    table.style.setProperty('table-layout', 'fixed', 'important')
    table.style.setProperty('width', '100%', 'important')
    table.style.setProperty('min-width', `${totalWidth}px`, 'important')
    table.style.setProperty('max-width', 'none', 'important')
    Array.from(table.querySelectorAll<HTMLTableRowElement>('tr')).forEach((row) => {
      Array.from(row.children).forEach((cell, index) => {
        if (!(cell instanceof HTMLElement)) return
        const width = widths[index]
        if (width != null) {
          if (index === lastIdx) {
            cell.style.setProperty('width', 'auto', 'important')
            cell.style.setProperty('min-width', `${width}px`, 'important')
            cell.style.removeProperty('max-width')
          } else {
            cell.style.setProperty('width', `${width}px`, 'important')
            cell.style.setProperty('min-width', `${width}px`, 'important')
            cell.style.setProperty('max-width', `${width}px`, 'important')
          }
        }
      })
    })
  } else {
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
    } catch {
      // Detached widget cannot be mapped
    }
  }

  if (pos < 0) {
    const child = wrap.querySelector('th, td, .cm-atomic-table-cell-source')
    if (child) {
      try {
        pos = view.posAtDOM(child)
      } catch {
        // Detached child cannot be mapped
      }
    }
  }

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

  let targetNode = nodeAtPosition(pos)
  if (!targetNode) {
    try {
      targetNode = nodeAtPosition(view.posAtDOM(wrap))
    } catch {
      // Some detached widgets cannot be mapped back to a document position.
    }
  }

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
    wrap.dataset.tableFrom = String(fromPos)
    wrap.dataset.tableTo = String(lastTableLine.to)
    return { from: fromPos, to: lastTableLine.to }
  }

  return null
}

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

  if (cellRect.bottom > containerRect.bottom) {
    scrollContainer.scrollTop +=
      cellRect.bottom - containerRect.bottom + TABLE_CONFIG.scrollOffset.vertical
  } else if (cellRect.top < containerRect.top) {
    scrollContainer.scrollTop -=
      containerRect.top - cellRect.top + TABLE_CONFIG.scrollOffset.vertical
  }

  const visibleLeft = containerRect.left + 34
  const visibleRight = containerRect.left + scrollContainer.clientWidth
  if (cellRect.width > visibleRight - visibleLeft) {
    if (Math.abs(cellRect.left - visibleLeft) > 1) {
      scrollContainer.scrollLeft += cellRect.left - visibleLeft
    }
  } else if (cellRect.right > visibleRight) {
    scrollContainer.scrollLeft +=
      cellRect.right - visibleRight + TABLE_CONFIG.scrollOffset.horizontal
  } else if (cellRect.left < visibleLeft) {
    scrollContainer.scrollLeft -=
      visibleLeft - cellRect.left + TABLE_CONFIG.scrollOffset.horizontal
  }
}

export function getAllCells(wrap: Element): HTMLTableCellElement[] {
  return Array.from(wrap.querySelectorAll('thead th, tbody tr:not(.cm-table-empty-row) td'))
}

export function cellRowIndex(cell: Element | null): number {
  if (!cell) return -1
  const targetCell = cell.closest ? cell.closest('th, td') || cell : cell
  const tr = targetCell.closest ? targetCell.closest('tr') : null
  const tbody = tr?.closest ? tr.closest('tbody') : null
  if (!tr || !tbody) return -1
  return Array.from(tbody.querySelectorAll('tr:not(.cm-table-empty-row)')).indexOf(tr)
}

export function cellColIndex(cell: Element | null): number {
  if (!cell) return -1
  const targetCell = cell.closest ? cell.closest('th, td') || cell : cell
  const tr = targetCell.closest ? targetCell.closest('tr') : null
  if (!tr) return -1
  return Array.from(tr.querySelectorAll('th, td')).indexOf(targetCell)
}

export function tableModelSignature(model: TableModel): string {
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

export function createEmptyStateRow(
  view: EditorView,
  wrap: HTMLElement,
  colCount: number,
  onAddFirstRow: (view: EditorView, wrap: HTMLElement, model: TableModel) => void
): HTMLTableRowElement {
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
    onAddFirstRow(view, wrap, m)
  }
  addBtn?.addEventListener('mousedown', handleAddRow)
  addBtn?.addEventListener('click', handleAddRow)
  emptyTr.appendChild(emptyTd)
  return emptyTr
}
