import { serializeTableOnly, readModelFromDom, parseMarkdownTableText, splitRowCells } from '../data/tableModel'
import { dispatchModel } from '../shared/tableShared'
import type { EditorView } from '@codemirror/view'
import type { TableModel } from '../data/tableModel'

/** Keep the rendered table in place while its Markdown is open underneath. */
export function createTableViewModeToggleDOM(
  view: EditorView,
  wrap: HTMLElement,
  _model: TableModel
): HTMLDivElement {
  const container = document.createElement('div')
  container.className = 'cm-table-view-toggle'
  const tableBtn = document.createElement('button')
  tableBtn.type = 'button'
  tableBtn.className = 'palette-header-btn cm-table-view-btn active'
  tableBtn.innerHTML = '<span>Table</span>'
  const sourceBtn = document.createElement('button')
  sourceBtn.type = 'button'
  sourceBtn.className = 'palette-header-btn cm-table-view-btn'
  sourceBtn.innerHTML = '<span>Source</span>'
  sourceBtn.setAttribute('aria-expanded', 'false')
  sourceBtn.setAttribute('data-tooltip', 'Show Markdown below the table')
  container.append(tableBtn, sourceBtn)

  let panel: HTMLDivElement | null = null
  let textarea: HTMLTextAreaElement | null = null
  let error: HTMLSpanElement | null = null
  let original = ''

  function apply(): boolean {
    if (!textarea || textarea.value === original || view.state.readOnly) return true
    const current = readModelFromDom(wrap)
    const lines = textarea.value.trim().split(/\r?\n/).filter((line) => line.trim())
    const delimiter = lines.length > 1 ? splitRowCells(lines[1]) : []
    const valid = lines[0]?.includes('|') && delimiter.length > 0 &&
      delimiter.every((cell) => /^:?-{3,}:?$/.test(cell.trim())) &&
      lines.every((line) => line.includes('|'))
    const parsed = valid ? parseMarkdownTableText(textarea.value.trim(), current.caption) : null
    if (!parsed) {
      if (error) error.textContent = 'This Markdown is not a valid table yet.'
      return false
    }
    if (error) error.textContent = ''
    original = textarea.value
    dispatchModel(view, wrap, {
      ...parsed,
      options: parsed.header.length === current.header.length && parsed.rows.length === current.rows.length ? current.options : undefined,
      headerHeight: current.headerHeight,
      columnWidths: parsed.header.length === current.header.length ? current.columnWidths : undefined,
      rowHeights: parsed.rows.length === current.rows.length ? current.rowHeights : undefined
    })
    return true
  }

  function close() {
    if (!apply()) return
    if (panel) panel.hidden = true
    sourceBtn.classList.remove('active')
    sourceBtn.setAttribute('aria-expanded', 'false')
    tableBtn.classList.add('active')
  }

  function ensurePanel() {
    if (panel) return
    panel = document.createElement('div')
    panel.className = 'cm-table-source-container'
    panel.contentEditable = 'false'
    const label = document.createElement('div')
    label.className = 'cm-table-source-label'
    label.textContent = 'Markdown source'
    textarea = document.createElement('textarea')
    textarea.className = 'cm-table-source-textarea'
    textarea.setAttribute('aria-label', 'Table Markdown source')
    textarea.spellcheck = false
    textarea.readOnly = view.state.readOnly
    const actions = document.createElement('div')
    actions.className = 'cm-table-source-actions'
    error = document.createElement('span')
    error.setAttribute('role', 'status')
    const save = document.createElement('button')
    save.type = 'button'
    save.textContent = 'Apply changes'
    save.disabled = view.state.readOnly
    save.addEventListener('click', () => { apply() })
    actions.append(error, save)
    panel.append(label, textarea, actions)
    const footer = wrap.querySelector('.cm-table-ui-footer')
    wrap.insertBefore(panel, footer)
    const field = textarea
    const resize = () => {
      field.style.height = 'auto'
      field.style.height = `${Math.min(320, field.scrollHeight)}px`
    }
    field.addEventListener('input', () => { resize(); if (error) error.textContent = '' })
    field.addEventListener('keydown', (event) => {
      event.stopPropagation()
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault()
        apply()
      }
    })
    field.addEventListener('blur', () => { apply() })
    wrap.addEventListener('table-model-updated', () => {
      if (!textarea || !panel || panel.hidden || textarea.value !== original) return
      original = serializeTableOnly(readModelFromDom(wrap))
      textarea.value = original
      resize()
    })
  }

  tableBtn.addEventListener('click', (event) => {
    event.preventDefault()
    event.stopPropagation()
    close()
  })
  sourceBtn.addEventListener('click', (event) => {
    event.preventDefault()
    event.stopPropagation()
    if (sourceBtn.getAttribute('aria-expanded') === 'true') { close(); return }
    ensurePanel()
    if (!panel || !textarea) return
    original = serializeTableOnly(readModelFromDom(wrap))
    textarea.value = original
    panel.hidden = false
    if (error) error.textContent = ''
    textarea.style.height = 'auto'
    textarea.style.height = `${Math.min(320, textarea.scrollHeight)}px`
    sourceBtn.classList.add('active')
    sourceBtn.setAttribute('aria-expanded', 'true')
    tableBtn.classList.remove('active')
    textarea.focus({ preventScroll: true })
  })
  return container
}
