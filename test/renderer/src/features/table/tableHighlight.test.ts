import { describe, it, expect, beforeEach } from 'vitest'
import {
  renderCellSourceDecorated,
  updateActiveMarkForSource,
  toggleCellInlineMark,
  setSelectionCharOffsets,
  setCaretCharOffset
} from '../../../../../src/renderer/src/features/table/cell/tableCell'

function createMockCell(raw: string) {
  const table = document.createElement('table')
  const tbody = document.createElement('tbody')
  const tr = document.createElement('tr')
  const td = document.createElement('td')
  td.dataset.raw = raw
  const source = document.createElement('div')
  source.className = 'cm-atomic-table-cell-source'
  source.contentEditable = 'true'
  td.appendChild(source)
  tr.appendChild(td)
  tbody.appendChild(tr)
  table.appendChild(tbody)
  document.body.appendChild(table)
  renderCellSourceDecorated(source)
  return { td, source }
}

describe('Table ==highlight== reveal & toggle', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    window.getSelection()?.removeAllRanges()
  })

  it('reveals == delimiters when caret lands inside ==highlight== or at cell boundary', () => {
    const { source } = createMockCell('==highlight==')
    const wrap = source.querySelector('.cm-atomic-highlight-wrap')
    expect(wrap).not.toBeNull()
    expect(wrap?.classList.contains('active')).toBe(false)

    // Caret placed inside the highlighted word
    setCaretCharOffset(source, 4)
    updateActiveMarkForSource(source)
    expect(wrap?.classList.contains('active')).toBe(true)

    // Caret placed at end of source (e.g. clicking cell padding -> placeCaretAtEnd)
    const range = document.createRange()
    range.selectNodeContents(source)
    range.collapse(false)
    const sel = window.getSelection()!
    sel.removeAllRanges()
    sel.addRange(range)
    updateActiveMarkForSource(source)
    expect(wrap?.classList.contains('active')).toBe(true)
  })

  it('toggles highlight ON and immediately OFF without leaving stale .cm-highlight spans', () => {
    const { td, source } = createMockCell('hello')
    setSelectionCharOffsets(source, 0, 5)

    // Toggle ON
    expect(toggleCellInlineMark(source, '==', '==')).toBe(true)
    expect(td.dataset.raw).toBe('==hello==')
    const wrap = source.querySelector('.cm-atomic-highlight-wrap')
    expect(wrap).not.toBeNull()
    expect(wrap?.classList.contains('active')).toBe(true)
    expect(source.querySelector('.cm-highlight')?.textContent).toBe('hello')

    // Selection must land cleanly inside .cm-highlight text node (not inside .cm-atomic-mark)
    const sel = window.getSelection()!
    expect(sel.rangeCount).toBe(1)
    const startParent = sel.getRangeAt(0).startContainer.parentElement
    expect(startParent?.classList.contains('cm-highlight')).toBe(true)

    // Toggle OFF immediately
    expect(toggleCellInlineMark(source, '==', '==')).toBe(true)
    expect(td.dataset.raw).toBe('hello')
    expect(source.querySelector('.cm-atomic-highlight-wrap')).toBeNull()
    expect(source.querySelector('.cm-highlight')).toBeNull()
    expect(source.textContent).toBe('hello')
  })

  it('toggles OFF padded == highlight == when inner word is selected', () => {
    const { td, source } = createMockCell('== highlight ==')
    expect(source.querySelector('.cm-highlight')?.textContent).toBe(' highlight ')

    // Select just "highlight" (offsets 3..12 in "== highlight ==")
    setSelectionCharOffsets(source, 3, 12)
    expect(toggleCellInlineMark(source, '==', '==')).toBe(true)
    expect(td.dataset.raw).toBe(' highlight ')
    expect(source.querySelector('.cm-highlight')).toBeNull()
  })

  it('toggles OFF when full ==highlight== including delimiters is selected', () => {
    const { td, source } = createMockCell('==highlight==')
    setSelectionCharOffsets(source, 0, 13)

    expect(toggleCellInlineMark(source, '==', '==')).toBe(true)
    expect(td.dataset.raw).toBe('highlight')
    expect(source.querySelector('.cm-highlight')).toBeNull()
  })
})
