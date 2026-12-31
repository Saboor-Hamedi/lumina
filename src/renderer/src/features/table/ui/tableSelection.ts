import { placeCaretAtEnd, flushPendingTableDispatch } from '../shared/tableShared'
import type { EditorView } from '@codemirror/view'
import { undo, redo } from '@codemirror/commands'
import { pasteTableGrid, copyTableRange, updateSelectedTableCells } from '../layout/tableGrid'
import { tableColumnDivider } from '../layout/tableResize'
import { updateTableFooterSelectionStats } from '../layout/tableFooter'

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

  function nextVisibleCell(cell: HTMLTableCellElement, key: string): HTMLTableCellElement | null {
    const start = getCoords(cell)
    const dr = key === 'ArrowDown' ? 1 : key === 'ArrowUp' ? -1 : 0
    const dc = key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0
    if (!dr && !dc) return null
    let r = start.r, c = start.c
    while (true) {
      r += dr; c += dc
      if (r < -1 || c < 0) return null
      const candidate = getCellAt(r, c)
      if (!candidate) return null
      if (candidate.parentElement?.classList.contains('cm-table-column-filtered')) continue
      if (candidate.classList.contains('cm-table-merged-covered')) {
        const [ar, ac] = (candidate.dataset.mergeAnchor ?? '').split(':').map(Number)
        const anchor = getCellAt(ar, ac)
        if (anchor && anchor !== cell) return anchor
        continue
      }
      return candidate
    }
  }

  function clearSelectionVisuals() {
    selectedCells.forEach((cell) => cell.classList.remove('cm-table-cell-selected'))
    selectedCells.clear()
    hasSelection = false
    updateTableFooterSelectionStats(wrap, [])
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
        if (cell && !cell.classList.contains('cm-table-merged-covered') &&
          !cell.parentElement?.classList.contains('cm-table-column-filtered')) {
          nextCells.add(cell)
          if (!selectedCells.has(cell)) cell.classList.add('cm-table-cell-selected')
        }
      }
    }

    selectedCells.forEach((cell) => {
      if (!nextCells.has(cell)) cell.classList.remove('cm-table-cell-selected')
    })
    selectedCells = nextCells
    updateTableFooterSelectionStats(wrap, selectedCells)
    wrap.dispatchEvent(new CustomEvent('table-cell-activated', { detail: endCell }))
  }

  // Use capture phase on document to guarantee we see the mousedown before any child
  // components (like wikilinks) can stop propagation.
  const handleDocMousedown = (e: MouseEvent) => {
    const target = e.target
    if (!(target instanceof Element)) return
    if (e.button !== 0) return // Only left-clicks start selection
    if (target.closest('button, input, textarea, select')) return
    if (!view.state.readOnly && table && tableColumnDivider(target, e.clientX, table)) return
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
  let selectionFrame = 0
  const scheduleSelection = () => {
    if (!selectionFrame) selectionFrame = requestAnimationFrame(() => { selectionFrame = 0; renderSelection() })
  }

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
    const frozenOffset = wrap.classList.contains('cm-table-freeze-first-col') && cell.cellIndex > 0
      ? (table?.tHead?.rows[0]?.cells[0]?.getBoundingClientRect().width ?? 0)
      : 0
    const left = bounds.left + 34 + frozenOffset
    const right = bounds.left + scroller.clientWidth
    if (rect.width > right - left) scroller.scrollLeft += rect.left - left
    else if (rect.left < left) scroller.scrollLeft -= left - rect.left
    else if (rect.right > right) scroller.scrollLeft += rect.right - right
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
    scheduleSelection()
    
    if (!autoscrollRaf) autoscrollRaf = requestAnimationFrame(checkAutoscroll)
  }
  window.addEventListener('mousemove', handleWindowMousemove)

  const handleWindowMouseup = () => {
    if (selectionFrame) { cancelAnimationFrame(selectionFrame); selectionFrame = 0; renderSelection() }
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
    if (target.closest('.cm-atomic-table-menu, .cm-atomic-table-submenu-instance, .cm-atomic-table-menu-backdrop')) return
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
    if ((e.ctrlKey || e.metaKey) && ['c', 'x'].includes(e.key.toLowerCase())) {
      e.preventDefault()
      const range = wrap.__getGridSelection?.()
      if (range) {
        const cut = e.key.toLowerCase() === 'x' && !view.state.readOnly
        void copyTableRange(wrap, range).then((copied) => {
          if (copied && cut && wrap.isConnected) updateSelectedTableCells(view, wrap, range, () => '')
        })
      }
      return
    }

    if (e.key === 'Backspace' || e.key === 'Delete') {
      // Never hijack Backspace/Delete while actively editing text inside a single cell
      const activeEl = document.activeElement
      const isEditingSingleCell =
        selected.length <= 1 &&
        activeEl instanceof HTMLElement &&
        activeEl.classList.contains('cm-atomic-table-cell-source')
      if (isEditingSingleCell) return

      e.preventDefault()
      if (!startCell || !endCell) return
      const range = wrap.__getGridSelection?.()
      if (range) updateSelectedTableCells(view, wrap, range, () => '')
      clearSelectionVisuals()
      startCell = null
      endCell = null
      return
    }

    // Phase 3: Keyboard selection via Shift + Arrow Keys
    if (e.shiftKey && e.key.startsWith('Arrow')) {
      e.preventDefault()
      const selectionEnd = endCell || startCell
      if (!selectionEnd) return
      const end = getCoords(selectionEnd)
      if (end.c === -1) return

      const newEnd = nextVisibleCell(selectionEnd, e.key)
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
    if (!target.closest('.cm-atomic-table-cell-source') && !view.state.readOnly && (e.ctrlKey || e.metaKey) &&
      (e.key.toLowerCase() === 'z' || e.key.toLowerCase() === 'y')) {
      e.preventDefault()
      e.stopPropagation()
      flushPendingTableDispatch()
      clearSelectionVisuals()
      startCell = null
      endCell = null
      if (e.key.toLowerCase() === 'y' || e.shiftKey) redo(view)
      else undo(view)
      return
    }
    const source = target.closest('.cm-atomic-table-cell-source')
    if (!source) return
    const cell = source.closest<HTMLTableCellElement>('th, td')
    if (!cell) return
    const coordinates = getCoords(cell)
    if (e.code === 'Space' && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (coordinates.r < 0) return
      const row = table?.tBodies[0]?.rows[coordinates.r]
      if (!row?.cells.length) return
      e.preventDefault(); e.stopPropagation()
      startCell = row.cells[0]
      endCell = row.cells[row.cells.length - 1]
      isDragging = false
      renderSelection()
      revealCell(endCell)
      wrap.focus({ preventScroll: true })
      window.getSelection()?.removeAllRanges()
      return
    }
    if (e.code === 'Space' && (e.ctrlKey || e.metaKey) && !e.altKey) {
      const headers = table?.tHead?.rows[0]
      if (!headers?.cells[coordinates.c]) return
      e.preventDefault(); e.stopPropagation()
      startCell = headers.cells[coordinates.c]
      endCell = table?.tBodies[0]?.rows.item(table.tBodies[0].rows.length - 1)?.cells[coordinates.c] ?? startCell
      isDragging = false
      renderSelection()
      revealCell(endCell)
      wrap.focus({ preventScroll: true })
      window.getSelection()?.removeAllRanges()
      return
    }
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
    const { c } = getCoords(cell)
    if (c < 0) return
    const next = nextVisibleCell(cell, e.key) ?? cell
    wrap.__setGridSelection?.(cell, next)
    revealCell(next)
  }
  wrap.addEventListener('keydown', handleGridShortcut, true)
  const handlePaste = (event: ClipboardEvent) => { pasteTableGrid(view, wrap, event) }
  wrap.addEventListener('paste', handlePaste, true)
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
    if (selectionFrame) cancelAnimationFrame(selectionFrame)
    document.removeEventListener('mousedown', handleDocMousedown, true)
    window.removeEventListener('mousemove', handleWindowMousemove)
    window.removeEventListener('mouseup', handleWindowMouseup)
    window.removeEventListener('mousedown', handleWindowMousedown)
    wrap.removeEventListener('keydown', handleWrapKeydown)
    wrap.removeEventListener('keydown', handleGridShortcut, true)
    wrap.removeEventListener('paste', handlePaste, true)
    if (autoscrollRaf) {
      cancelAnimationFrame(autoscrollRaf)
      autoscrollRaf = null
    }
  }

  wrap.__cleanupSelection = cleanup
  return cleanup
}
