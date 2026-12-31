import { columnName, isTableFormula } from './tableFormula'

export function setupFormulaRangePicking(wrap: HTMLElement): () => void {
  let finish: ((cancel?: boolean) => void) | null = null
  const pick = (event: PointerEvent) => {
    if (event.button !== 0 || !(event.target instanceof Element)) return
    const source = document.activeElement as HTMLElement | null
    const cell = event.target.closest<HTMLTableCellElement>('tbody td')
    const bar = source instanceof HTMLInputElement && source.classList.contains('cm-table-formula-input') ? source : null
    if (!source || (!bar && (!source.classList.contains('cm-atomic-table-cell-source') ||
      !source.classList.contains('is-formula-editing'))) || !wrap.contains(source) ||
      !cell || !wrap.contains(cell) || source.closest('td') === cell) return
    const raw = bar ? bar.value : source.textContent ?? ''
    const selection = window.getSelection()
    if (!isTableFormula(raw)) return
    let start: number, end: number
    if (bar) {
      start = bar.selectionStart ?? raw.length; end = bar.selectionEnd ?? start
    } else {
      if (!selection?.rangeCount || !source.contains(selection.anchorNode)) return
      const range = selection.getRangeAt(0)
      if (!source.contains(range.endContainer)) return
      const prefix = range.cloneRange()
      prefix.selectNodeContents(source); prefix.setEnd(range.startContainer, range.startOffset)
      start = prefix.toString().length; end = start + range.toString().length
    }
    const setText = (value: string, offset: number) => {
      if (bar) { bar.value = value; bar.setSelectionRange(offset, offset); return }
      source.textContent = value
      if (!source.firstChild || !selection) return
      const caret = document.createRange()
      caret.setStart(source.firstChild, Math.min(offset, value.length)); caret.collapse(true)
      selection.removeAllRanges(); selection.addRange(caret)
    }
    // Replace a reference under the caret when editing an existing formula.
    if (start === end) {
      const before = /[A-Za-z]+[1-9]\d*(?::[A-Za-z]+[1-9]\d*)?$/.exec(raw.slice(0, start))
      const after = /^[A-Za-z]*\d*(?::[A-Za-z]+[1-9]\d*)?/.exec(raw.slice(end))
      if (before) { start -= before[0].length; end += after?.[0].length ?? 0 }
      else if (!/[=(,+\-*/:]\s*$/.test(raw.slice(0, start))) return
    }
    event.preventDefault(); event.stopImmediatePropagation()
    finish?.(true)
    const table = cell.closest('table')!
    const rows = Array.from(table.tBodies[0].rows)
    const firstRow = (cell.parentElement as HTMLTableRowElement).sectionRowIndex
    const firstCol = cell.cellIndex
    let lastRow = firstRow, lastCol = firstCol, frame = 0
    const marked: HTMLElement[] = []
    const update = () => {
      marked.forEach((el) => el.classList.remove('cm-table-formula-reference')); marked.length = 0
      const r1 = Math.min(firstRow, lastRow), r2 = Math.max(firstRow, lastRow)
      const c1 = Math.min(firstCol, lastCol), c2 = Math.max(firstCol, lastCol)
      const a = columnName(c1) + (r1 + 1), b = columnName(c2) + (r2 + 1)
      const ref = a === b ? a : a + ':' + b
      setText(raw.slice(0, start) + ref + raw.slice(end), start + ref.length)
      cells: for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) {
        if (marked.length >= 5000) break cells
        const el = rows[r]?.cells[c]
        if (el) { el.classList.add('cm-table-formula-reference'); marked.push(el) }
      }
    }
    const move = (e: PointerEvent) => {
      if (e.pointerId !== event.pointerId) return
      const target = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLTableCellElement>('tbody td')
      if (!target || target.closest('table') !== table) return
      const r = (target.parentElement as HTMLTableRowElement).sectionRowIndex, c = target.cellIndex
      if (r !== lastRow || c !== lastCol) {
        lastRow = r; lastCol = c
        if (!frame) frame = requestAnimationFrame(() => { frame = 0; update() })
      }
    }
    const done = (cancel = false) => {
      if (frame) { cancelAnimationFrame(frame); frame = 0; if (!cancel) update() }
      document.removeEventListener('pointermove', move, true)
      document.removeEventListener('pointerup', up, true)
      document.removeEventListener('pointercancel', cancelPick, true)
      document.removeEventListener('keydown', key, true)
      marked.forEach((el) => el.classList.remove('cm-table-formula-reference'))
      finish = null
      if (cancel) {
        setText(raw, Math.min(start, raw.length))
        return
      }
      source.dispatchEvent(new Event('input', { bubbles: true }))
    }
    const up = (e: PointerEvent) => { if (e.pointerId === event.pointerId) done() }
    const cancelPick = () => done(true)
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(true) } }
    finish = done
    document.addEventListener('pointermove', move, true)
    document.addEventListener('pointerup', up, true)
    document.addEventListener('pointercancel', cancelPick, true)
    document.addEventListener('keydown', key, true)
    update()
  }
  wrap.addEventListener('pointerdown', pick, true)
  return () => { finish?.(true); wrap.removeEventListener('pointerdown', pick, true) }
}
