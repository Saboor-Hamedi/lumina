import { icons } from '../ui/tableIcons'
import { createTableTitleDOM } from '../ui/tableRename'
import { createTableQuickActionsDOM } from '../ui/tableActions'
import { createTableViewModeToggleDOM } from '../ui/tableSourceView'
import { dispatchModel, findCurrentTableRange } from '../shared/tableShared'
import { readModelFromDom } from '../data/tableModel'
import { openTableFilter } from '../ui/tableTools'
import { spliceTableOptions } from '../data/tableOptions'
import type { EditorView } from '@codemirror/view'
import type { TableModel } from '../data/tableModel'

type TableHeaderWrapper = HTMLElement

/**
 * Builds the .cm-table-ui-header bar and attaches the floating search popover.
 * The popover is NOT injected into the DOM here — it floats in document.body
 * when opened and is anchored to the search icon button.
 *
 * @param {EditorView} view
 * @param {HTMLElement} wrap  - .cm-atomic-table wrapper
 * @param {object} model
 */
export function createTableHeaderDOM(
  view: EditorView,
  wrap: TableHeaderWrapper,
  model: TableModel
): HTMLDivElement {
  const header = document.createElement('div')
  header.className = 'cm-table-ui-header'
  header.contentEditable = 'false'

  // Left: editable table title trigger
  const leftGroup = document.createElement('div')
  leftGroup.className = 'cm-table-ui-left'
  leftGroup.appendChild(createTableTitleDOM(view, wrap, model))

  // Right: search + view-mode toggle + quick-actions + delete
  const rightGroup = document.createElement('div')
  rightGroup.className = 'cm-table-ui-right'

  const addButton = (label: string, icon: string, direction: 'below' | 'right') => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'cm-table-quick-add'
    button.setAttribute('aria-label', label)
    button.setAttribute('data-tooltip', label)
    button.innerHTML = icon
    button.disabled = view.state.readOnly
    button.addEventListener('mousedown', (event) => {
      event.preventDefault()
      event.stopPropagation()
    })
    button.addEventListener('click', () => {
      if (view.state.readOnly) return
      const next = readModelFromDom(wrap)
      if (direction === 'below') {
        next.rows.push(next.header.map(() => ''))
        if (next.rowHeights?.length) next.rowHeights.push(28)
      } else {
        spliceTableOptions(next.options, 'column', next.header.length, 0, 1)
        next.header.push('')
        next.rows.forEach((row) => row.push(''))
        if (next.alignments?.length) next.alignments.push('left')
        if (next.columnWidths?.length) next.columnWidths.push(110)
      }
      dispatchModel(view, wrap, next)
      if (direction === 'right') {
        requestAnimationFrame(() => {
          const scroller = wrap.querySelector<HTMLElement>('.cm-table-scroll-container')
          if (scroller && scroller.scrollWidth > scroller.clientWidth) {
            scroller.scrollTo({ left: scroller.scrollWidth, behavior: 'smooth' })
          }
        })
      }
    })
    return button
  }
  rightGroup.appendChild(addButton('Add below', icons.addDown, 'below'))
  rightGroup.appendChild(addButton('Add to the right', icons.addRight, 'right'))
  const filterBtn = document.createElement('button')
  filterBtn.type = 'button'; filterBtn.className = 'cm-table-quick-add'
  filterBtn.setAttribute('aria-label', 'Filter rows'); filterBtn.setAttribute('data-tooltip', 'Filter rows')
  filterBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 5h18l-7 8v6l-4 2v-8z"/></svg>'
  filterBtn.setAttribute('aria-expanded', 'false')
  filterBtn.setAttribute('data-lumina-tooltip', 'Filter rows')
  const syncFilterButton = () => {
    const active = Boolean(wrap.dataset.filterQuery)
    filterBtn.classList.toggle('is-filter-active', active)
    filterBtn.setAttribute('aria-pressed', String(active))
  }
  wrap.addEventListener('table-filter-updated', syncFilterButton)
  syncFilterButton()
  filterBtn.addEventListener('click', () => openTableFilter(wrap, filterBtn))
  rightGroup.appendChild(filterBtn)

  rightGroup.appendChild(createTableViewModeToggleDOM(view, wrap, model))
  rightGroup.appendChild(createTableQuickActionsDOM(view, wrap, model))

  // ── Delete button ──────────────────────────────────────────────────────────
  const deleteBtn = document.createElement('button')
  deleteBtn.className = 'cm-table-ui-delete-btn'
  deleteBtn.setAttribute('data-tooltip', 'Delete table')
  deleteBtn.setAttribute('data-tooltip-pos', 'bottom')
  deleteBtn.innerHTML = icons.delete
  deleteBtn.addEventListener('mousedown', (e) => {
    e.preventDefault()
    e.stopPropagation()
    const range = findCurrentTableRange(view, wrap)
    if (range) {
      let from = range.from
      let to = range.to
      const doc = view.state.doc
      if (to < doc.length && view.state.sliceDoc(to, to + 1) === '\n') {
        to += 1
      } else if (from > 0 && view.state.sliceDoc(from - 1, from) === '\n') {
        from -= 1
      }
      view.dispatch({
        changes: { from, to, insert: '' },
        selection: { anchor: from },
        scrollIntoView: true
      })
      view.focus()
    }
  })
  rightGroup.appendChild(deleteBtn)

  header.appendChild(leftGroup)
  header.appendChild(rightGroup)
  wrap.appendChild(header)
  // Note: no search bar element appended here — it floats in document.body
  return header
}
