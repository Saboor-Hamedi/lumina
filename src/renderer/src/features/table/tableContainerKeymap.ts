/**
 * tableContainerKeymap.ts
 *
 * Boundary keyboard navigation and accidental-deletion protection around
 * rendered table container widgets in CodeMirror.
 */
import { syntaxTree } from '@codemirror/language'
import type { EditorView } from '@codemirror/view'
import type { SyntaxNode } from '@lezer/common'
import { findCurrentTableRange, placeCaretAtEnd } from './tableContainerDom'

function findTableDomForNode(view: EditorView, tableNode: SyntaxNode): HTMLElement | null {
  const startLine = view.state.doc.lineAt(tableNode.from)
  const tables = Array.from(view.dom.querySelectorAll<HTMLElement>('.cm-atomic-table'))
  return (
    tables.find((t) => {
      try {
        const p = view.posAtDOM(t)
        return p === startLine.from || p === tableNode.from
      } catch {
        return false
      }
    }) || null
  )
}

export function backspaceAtTableBoundary(view: EditorView): boolean {
  const { state } = view
  const sel = state.selection.main
  if (!sel.empty) return false
  const pos = sel.head
  if (pos === 0) return false

  const line = state.doc.lineAt(pos)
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

  const target = findTableDomForNode(view, tableBefore as SyntaxNode)
  if (target) {
    const trs = Array.from(target.querySelectorAll<HTMLTableRowElement>('tbody tr'))
    const lastRow =
      trs.length > 0 ? trs[trs.length - 1] : target.querySelector<HTMLTableRowElement>('thead tr')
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

  const target = findTableDomForNode(view, tableNode as SyntaxNode)
  if (target) {
    const trs = Array.from(target.querySelectorAll<HTMLTableRowElement>('tbody tr'))
    const lastRow =
      trs.length > 0 ? trs[trs.length - 1] : target.querySelector<HTMLTableRowElement>('thead tr')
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

  const target = findTableDomForNode(view, tableNode as SyntaxNode)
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

export function preventTableDeletion(view: EditorView, event: string): boolean {
  const sel = view.state.selection.main
  if (sel.empty) return false

  const tables = Array.from(view.dom.querySelectorAll<HTMLElement>('.cm-atomic-table'))
  for (const t of tables) {
    const r = findCurrentTableRange(view, t)
    if (r && sel.from === r.from && sel.to === r.to && event === 'Enter') {
      const cell = t.querySelector<HTMLElement>('.cm-atomic-table-cell-source')
      if (cell) {
        cell.focus()
        placeCaretAtEnd(cell)
      }
      return true
    }
  }
  return false
}
