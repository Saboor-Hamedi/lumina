import { dispatchModel, placeCaretAtEnd } from './tableShared'
import { readModelFromDom as readParsedModel } from './tableModel'
import type { EditorView } from '@codemirror/view'
import type { CellAlignment, TableModel } from './tableModel'

type GridSelection = { minR: number; maxR: number; minC: number; maxC: number }
type TableSelectionWrapper = HTMLElement & {
  __setGridSelection?: (start: HTMLTableCellElement, end: HTMLTableCellElement) => void
  __getCoords?: (cell: HTMLTableCellElement) => { r: number; c: number }
  __getCellAt?: (row: number, column: number) => HTMLTableCellElement | null
  __clearSelectionVisuals?: () => void
  __getGridSelection?: () => GridSelection | null
  __selectAll?: () => void
  __cleanupSelection?: () => void
}

function readModelFromDom(wrap: HTMLElement): TableModel & { alignments: CellAlignment[] } {
  const model = readParsedModel(wrap)
  model.alignments ??= Array(model.header.length).fill('')
  return model as TableModel & { alignments: CellAlignment[] }
}

export function setupTableSelection(wrap: TableSelectionWrapper, view: EditorView): () => void {
  let isDragging = false
  let startCell: HTMLTableCellElement | null = null
  let endCell: HTMLTableCellElement | null = null
  let hasSelection = false // track if we currently have a grid selection
  let selectedCells = new Set<HTMLTableCellElement>()
  const table = wrap.querySelector('table')

  function getCoords(cell: HTMLTableCellElement): { r: number; c: number } {
    const row = cell.parentElement as HTMLTableRowElement | null
    if (!row || cell.closest('table') !== table) return { r: -1, c: -1 }
    return { r: row.parentElement?.tagName === 'THEAD' ? -1 : row.sectionRowIndex, c: cell.cellIndex }
  }

  function getCellAt(r: number, c: number): HTMLTableCellElement | null {
    const row = r === -1 ? table?.tHead?.rows[0] : table?.tBodies[0]?.rows[r]
    return row?.cells[c] ?? null
  }

  function clearSelectionVisuals() {
    selectedCells.forEach((cell) => cell.classList.remove('cm-table-cell-selected'))
    selectedCells.clear()
    hasSelection = false
  }

  function renderSelection() {
    if (!startCell || !endCell) {
      clearSelectionVisuals()
      return
    }

    const start = getCoords(startCell)
    const end = getCoords(endCell)
    if (start.c === -1 || end.c === -1) {
      clearSelectionVisuals()
      return
    }

    const minR = Math.min(start.r, end.r)
    const maxR = Math.max(start.r, end.r)
    const minC = Math.min(start.c, end.c)
    const maxC = Math.max(start.c, end.c)

    // If it's just one cell and mouse is dragging, wait until dragging across multiple cells
    if (isDragging && minR === maxR && minC === maxC) {
      clearSelectionVisuals()
      return
    }

    hasSelection = true
    const nextCells = new Set<HTMLTableCellElement>()

    for (let r = minR; r <= maxR; r++) {
      for (let c = minC; c <= maxC; c++) {
        const cell = getCellAt(r, c)
        if (cell) {
          nextCells.add(cell)
          if (!selectedCells.has(cell)) cell.classList.add('cm-table-cell-selected')
        }
      }
    }

    selectedCells.forEach((cell) => {
      if (!nextCells.has(cell)) cell.classList.remove('cm-table-cell-selected')
    })
    selectedCells = nextCells
  }

  // Use capture phase on document to guarantee we see the mousedown before any child
  // components (like wikilinks) can stop propagation.
  const handleDocMousedown = (e: MouseEvent) => {
    const target = e.target
    if (!(target instanceof Element)) return
    if (e.button !== 0) return // Only left-clicks start selection
    if (target.closest('button, input, textarea, select')) return
    if (wrap.style.cursor === 'col-resize' || wrap.style.cursor === 'row-resize') return
    if (target.closest('.cm-table-drag-handle')) return // Don't conflict with table column/row reorder handles
    if (!wrap.contains(target)) return // Handled by the window mousedown for outside clicks

    const cell = target.closest('th, td') as HTMLTableCellElement | null
    if (!cell) {
      clearSelectionVisuals()
      startCell = null
      endCell = null
      return
    }

    // They clicked a cell inside this table wrapper.
    clearSelectionVisuals()
    isDragging = true
    startCell = cell
    endCell = cell
  }
  document.addEventListener('mousedown', handleDocMousedown, true)

  let lastMouseX = 0
  let lastMouseY = 0
  let autoscrollRaf: number | null = null

  function checkAutoscroll(): void {
    autoscrollRaf = null
    if (!isDragging) return
    const scrollContainer = wrap.querySelector<HTMLElement>('.cm-table-scroll-container')
    if (!scrollContainer) return
    
    const rect = scrollContainer.getBoundingClientRect()
    const edgeThreshold = 40
    let dx = 0
    let dy = 0
    
    // Calculate scroll speed based on distance to edge for smooth acceleration
    if (lastMouseX < rect.left + edgeThreshold) {
      dx = Math.max(-15, lastMouseX - (rect.left + edgeThreshold))
    } else if (lastMouseX > rect.right - edgeThreshold) {
      dx = Math.min(15, lastMouseX - (rect.right - edgeThreshold))
    }
    
    if (lastMouseY < rect.top + edgeThreshold) dy = Math.max(-15, lastMouseY - rect.top - edgeThreshold)
    else if (lastMouseY > rect.bottom - edgeThreshold) dy = Math.min(15, lastMouseY - rect.bottom + edgeThreshold)

    if (dx !== 0 || dy !== 0) {
      const previousLeft = scrollContainer.scrollLeft
      const previousTop = scrollContainer.scrollTop
      scrollContainer.scrollLeft += dx
      scrollContainer.scrollTop += dy
      if (previousLeft === scrollContainer.scrollLeft && previousTop === scrollContainer.scrollTop) return
      
      const target = document.elementFromPoint(lastMouseX, lastMouseY)
      if (target) {
        const cell = target.closest('th, td') as HTMLTableCellElement | null
        if (cell && cell !== endCell && wrap.contains(cell)) {
          endCell = cell
          renderSelection()
        }
      }
      autoscrollRaf = requestAnimationFrame(checkAutoscroll)
    }
  }

  function revealCell(cell: HTMLTableCellElement) {
    const scroller = wrap.querySelector<HTMLElement>('.cm-table-scroll-container')
    if (!scroller) return
    const bounds = scroller.getBoundingClientRect()
    const rect = cell.getBoundingClientRect()
    const headerHeight = table?.tHead?.getBoundingClientRect().height ?? 0
    const top = bounds.top + (cell.tagName === 'TH' ? 0 : headerHeight)
    if (rect.left < bounds.left) scroller.scrollLeft -= bounds.left - rect.left
    else if (rect.right > bounds.right) scroller.scrollLeft += rect.right - bounds.right
    if (rect.top < top) scroller.scrollTop -= top - rect.top
    else if (rect.bottom > bounds.bottom) scroller.scrollTop += rect.bottom - bounds.bottom
  }

  const handleWindowMousemove = (e: MouseEvent) => {
    if (!isDragging || !startCell) return

    if ((e.buttons & 1) !== 1) {
      isDragging = false
      wrap.classList.remove('cm-table-selecting')
      if (autoscrollRaf) { cancelAnimationFrame(autoscrollRaf); autoscrollRaf = null; }
      return
    }

    lastMouseX = e.clientX
    lastMouseY = e.clientY

    const target = document.elementFromPoint(e.clientX, e.clientY)
    if (!target) return

    const cell = target.closest('th, td') as HTMLTableCellElement | null
    const currentWrap = target.closest('.cm-atomic-table')

    if (!cell || cell === endCell || currentWrap !== wrap || !wrap.contains(cell)) {
      if (!autoscrollRaf) autoscrollRaf = requestAnimationFrame(checkAutoscroll)
      return
    }
    endCell = cell
    e.preventDefault()

    wrap.classList.add('cm-table-selecting')
    if (document.activeElement instanceof HTMLElement && wrap.contains(document.activeElement)) {
      document.activeElement.blur()
      window.getSelection()?.removeAllRanges()
    }

    wrap.focus({ preventScroll: true })
    renderSelection()
    
    if (!autoscrollRaf) autoscrollRaf = requestAnimationFrame(checkAutoscroll)
  }
  window.addEventListener('mousemove', handleWindowMousemove)

  const handleWindowMouseup = () => {
    isDragging = false
    wrap.classList.remove('cm-table-selecting')
    if (autoscrollRaf) {
      cancelAnimationFrame(autoscrollRaf)
      autoscrollRaf = null
    }

    // If they just clicked/dragged within a single cell, don't keep it as a grid selection start
    if (startCell === endCell) {
      startCell = null
      endCell = null
      clearSelectionVisuals()
    }
  }
  window.addEventListener('mouseup', handleWindowMouseup)

  const handleWindowMousedown = (e: MouseEvent) => {
    const target = e.target
    if (!(target instanceof Element)) return
    if (target.closest('.cm-atomic-table-menu')) return
    if (!wrap.contains(target)) {
      clearSelectionVisuals()
      startCell = null
      endCell = null
    }
  }
  window.addEventListener('mousedown', handleWindowMousedown)

  const handleWrapKeydown = (e: KeyboardEvent) => {
    if (!hasSelection) {
      // If they press Escape while editing text inside a cell, exit text editing mode and select the cell!
      if (e.key === 'Escape') {
        const source = document.activeElement
        if (source instanceof HTMLElement && source.classList.contains('cm-atomic-table-cell-source')) {
          const cell = source.closest('th, td') as HTMLTableCellElement | null
          if (cell) {
            source.blur()
            wrap.focus()
            startCell = cell
            endCell = cell
            renderSelection()
            e.preventDefault()
          }
        }
      }
      return
    }

    const selected = Array.from(wrap.querySelectorAll<HTMLTableCellElement>('.cm-table-cell-selected'))
    if (selected.length === 0) return

    // Intercept Ctrl+C / Cmd+C because the native 'copy' event won't fire if the browser selection is empty
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
      e.preventDefault()

      if (!startCell || !endCell) return
      const start = getCoords(startCell)
      const end = getCoords(endCell)
      const minR = Math.min(start.r, end.r)
      const maxR = Math.max(start.r, end.r)
      const minC = Math.min(start.c, end.c)
      const maxC = Math.max(start.c, end.c)

      let markdown = []

      if (minR === -1) {
        let headerText = []
        for (let c = minC; c <= maxC; c++) {
          const cell = getCellAt(-1, c)
          const source = cell?.querySelector<HTMLElement>('.cm-atomic-table-cell-source')
          headerText.push((source ? source.textContent : '').replace(/\|/g, '\\|'))
        }
        markdown.push('| ' + headerText.join(' | ') + ' |')

        let dividerText = []
        for (let c = minC; c <= maxC; c++) dividerText.push('---')
        markdown.push('| ' + dividerText.join(' | ') + ' |')
      }

      const bodyStart = Math.max(0, minR)
      for (let r = bodyStart; r <= maxR; r++) {
        let rowText = []
        for (let c = minC; c <= maxC; c++) {
          const cell = getCellAt(r, c)
          const source = cell?.querySelector<HTMLElement>('.cm-atomic-table-cell-source')
          rowText.push((source ? source.textContent : '').replace(/\|/g, '\\|'))
        }
        markdown.push('| ' + rowText.join(' | ') + ' |')
      }

      navigator.clipboard.writeText(markdown.join('\n'))
      return
    }

    if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault()
      if (!startCell || !endCell) return
      const start = getCoords(startCell)
      const end = getCoords(endCell)
      const minR = Math.min(start.r, end.r)
      const maxR = Math.max(start.r, end.r)
      const minC = Math.min(start.c, end.c)
      const maxC = Math.max(start.c, end.c)

      // Backspace/Delete clears selected cells. Structural row/column deletion
      // remains available through the table menu, so keyboard editing is safe.
      selected.forEach((cell) => {
        cell.dataset.raw = ''
        const source = cell.querySelector<HTMLElement>('.cm-atomic-table-cell-source')
        if (source) source.textContent = ''
      })
      clearSelectionVisuals()
      startCell = null
      endCell = null
      const clearedModel = readModelFromDom(wrap)
      dispatchModel(view, wrap, clearedModel, {
        isHeader: minR === -1,
        rowIdx: Math.max(0, minR),
        colIdx: Math.max(0, minC)
      })
      return
    }

    // Phase 3: Keyboard selection via Shift + Arrow Keys
    if (e.shiftKey && e.key.startsWith('Arrow')) {
      e.preventDefault()
      const selectionEnd = endCell || startCell
      if (!selectionEnd) return
      const end = getCoords(selectionEnd)
      if (end.c === -1) return

      let r = end.r
      let c = end.c

      if (e.key === 'ArrowUp') r = Math.max(-1, r - 1)
      if (e.key === 'ArrowDown') {
        const tbody = wrap.querySelector('tbody')
        const rowCount = tbody ? tbody.querySelectorAll('tr:not(.cm-table-empty-row)').length : 0
        r = Math.min(rowCount - 1, r + 1)
      }
      if (e.key === 'ArrowLeft') c = Math.max(0, c - 1)
      if (e.key === 'ArrowRight') {
        const colCount = wrap.querySelectorAll('thead th').length
        c = Math.min(colCount - 1, c + 1)
      }

      const newEnd = getCellAt(r, c)
      if (newEnd) {
        if (!startCell) startCell = newEnd
        endCell = newEnd
        renderSelection()
        revealCell(newEnd)
      }
      return
    }

    // If they press an un-shifted arrow key, return control to cell editing
    if (!e.ctrlKey && !e.metaKey && !e.shiftKey) {
      if (e.key.startsWith('Arrow') || e.key === 'Escape') {
        const target = endCell || startCell
        clearSelectionVisuals()
        startCell = null
        endCell = null
        if (target) {
          const source = target.querySelector<HTMLElement>('.cm-atomic-table-cell-source')
          if (source) {
            source.focus()
            placeCaretAtEnd(source)
          }
        }
        e.preventDefault()
      } else {
        clearSelectionVisuals()
        startCell = null
        endCell = null
      }
    }
  }
  // Capture grid shortcuts before the editable cell handles arrow keys as text navigation.
  const handleGridShortcut = (e: KeyboardEvent) => {
    const target = e.target
    if (!(target instanceof Element)) return
    const source = target.closest('.cm-atomic-table-cell-source')
    if (!source) return
    const cell = source.closest<HTMLTableCellElement>('th, td')
    if (!cell) return
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault()
      e.stopPropagation()
      wrap.__selectAll?.()
      wrap.focus({ preventScroll: true })
      window.getSelection()?.removeAllRanges()
      return
    }
    if (!e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || !e.key.startsWith('Arrow')) return
    e.preventDefault()
    e.stopPropagation()
    const { r, c } = getCoords(cell)
    if (c < 0) return
    const lastRow = (table?.tBodies[0]?.querySelectorAll('tr:not(.cm-table-empty-row)').length ?? 0) - 1
    const lastCol = (table?.tHead?.rows[0]?.cells.length ?? 0) - 1
    const nextRow = Math.max(-1, Math.min(lastRow, r + (e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0)))
    const nextCol = Math.max(0, Math.min(lastCol, c + (e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0)))
    const next = getCellAt(nextRow, nextCol) ?? cell
    wrap.__setGridSelection?.(cell, next)
    revealCell(next)
  }
  wrap.addEventListener('keydown', handleGridShortcut, true)
  wrap.addEventListener('keydown', handleWrapKeydown)

  wrap.tabIndex = -1

  wrap.__setGridSelection = (c1, c2) => {
    startCell = c1
    endCell = c2
    renderSelection()
    if (document.activeElement instanceof HTMLElement && wrap.contains(document.activeElement)) {
      document.activeElement.blur()
      window.getSelection()?.removeAllRanges()
    }
    wrap.focus({ preventScroll: true })
  }

  wrap.__getCoords = getCoords
  wrap.__getCellAt = getCellAt
  wrap.__clearSelectionVisuals = clearSelectionVisuals
  wrap.__getGridSelection = () => {
    if (!hasSelection || !startCell || !endCell) return null
    if (!startCell || !endCell) return null
    const start = getCoords(startCell)
    const end = getCoords(endCell)
    if (start.c === -1 || end.c === -1) return null
    return {
      minR: Math.min(start.r, end.r),
      maxR: Math.max(start.r, end.r),
      minC: Math.min(start.c, end.c),
      maxC: Math.max(start.c, end.c)
    }
  }

  /**
   * Programmatically select all cells (header + all body rows).
   * Called by the "Select All" menu item.
   */
  wrap.__selectAll = () => {
    const firstTh = wrap.querySelector<HTMLTableCellElement>('thead th')
    // Exclude placeholder/empty rows so selMaxR reflects real data rows only.
    const dataRows = Array.from(
      wrap.querySelectorAll<HTMLTableRowElement>('tbody tr:not(.cm-table-empty-row)')
    )
    const lastRow = dataRows.at(-1)
    const lastTd = lastRow
      ? Array.from(lastRow.querySelectorAll<HTMLTableCellElement>('td')).at(-1)
      : table?.tHead?.rows[0]?.cells[table?.tHead?.rows[0]?.cells.length - 1]
    if (!firstTh || !lastTd) return
    startCell = firstTh
    endCell = lastTd
    isDragging = false
    renderSelection()
    wrap.focus({ preventScroll: true })
    window.getSelection()?.removeAllRanges()
  }

  const cleanup = () => {
    document.removeEventListener('mousedown', handleDocMousedown, true)
    window.removeEventListener('mousemove', handleWindowMousemove)
    window.removeEventListener('mouseup', handleWindowMouseup)
    window.removeEventListener('mousedown', handleWindowMousedown)
    wrap.removeEventListener('keydown', handleWrapKeydown)
    wrap.removeEventListener('keydown', handleGridShortcut, true)
    if (autoscrollRaf) {
      cancelAnimationFrame(autoscrollRaf)
      autoscrollRaf = null
    }
  }

  wrap.__cleanupSelection = cleanup
  return cleanup
}
