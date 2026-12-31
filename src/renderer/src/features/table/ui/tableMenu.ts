import { dispatchModel, flushPendingTableDispatch } from '../shared/tableShared'
import { readModelFromDom as readParsedModel } from '../data/tableModel'
import { icons } from './tableIcons'
import { copyTableAs, exportTableAsCSV, duplicateTable } from './tableActions'
import { applyColumnSort } from '../data/tableSort'
import { redistributeColumnWidths } from '../layout/tableResize'
import { TABLE_CONFIG } from '../shared/tableConfig'
import { updateSelectedTableCells, showTableReplaceDialog } from '../layout/tableGrid'
import { mergeTableCells, openColumnSettings, showTableFormulaHelp } from './tableTools'
import { spliceTableOptions, moveTableColumnOptions } from '../data/tableOptions'
import { exportTableAsExcel, importTableFile } from '../data/tableSpreadsheet'
import type { EditorView } from '@codemirror/view'
import type { CellAlignment, TableModel } from '../data/tableModel'

type MenuEntry = {
  type: 'item' | 'submenu' | 'separator'
  label?: string
  icon?: string
  action?: () => void
  danger?: boolean
  disabled?: boolean
  shortcut?: string | null
  isActive?: boolean
  items?: MenuEntry[]
}
type TableWrap = HTMLElement & {
  __getGridSelection?: () => { minR: number; maxR: number; minC: number; maxC: number }
  __selectAll?: () => void
  __clearSelectionVisuals?: () => void
}

function readModelFromDom(wrap: HTMLElement): TableModel & { alignments: CellAlignment[] } {
  const model = readParsedModel(wrap)
  model.alignments ??= Array(model.header.length).fill('')
  return model as TableModel & { alignments: CellAlignment[] }
}

export function cellRowIndex(cell: Element | null): number {
  if (!cell) return -1
  const targetCell = cell.closest ? (cell.closest('th, td') || cell) : cell
  const tr = targetCell.closest ? targetCell.closest('tr') : null
  const tbody = tr?.closest ? tr.closest('tbody') : null
  if (!tr || !tbody) return -1
  return Array.from(tbody.querySelectorAll('tr')).indexOf(tr)
}

export function cellColIndex(cell: Element | null): number {
  if (!cell) return -1
  const targetCell = cell.closest ? (cell.closest('th, td') || cell) : cell
  const tr = targetCell.closest ? targetCell.closest('tr') : null
  if (!tr) return -1
  return Array.from(tr.querySelectorAll('th, td')).indexOf(targetCell)
}

/**
 * Opens a rich, accessible context menu for a table cell.
 *
 * @param {EditorView} view
 * @param {HTMLElement} cell
 * @param {number} x
 * @param {number} y
 */
export function openCellMenu(view: EditorView, cell: HTMLElement, x: number, y: number): void {
  const wrap = cell.closest('.cm-atomic-table') as TableWrap | null
  if (!wrap) return
  flushPendingTableDispatch()
  const isHeader = cell.tagName === 'TH'
  const row = cellRowIndex(cell)
  const col = cellColIndex(cell)

  // Remove any previous menu or backdrop instances
  cleanupExistingMenus()

  // Read current model state to determine alignments, row counts, etc.
  const currentModel = readModelFromDom(wrap)
  const totalRows = currentModel.rows.length
  const totalCols = currentModel.header.length

  let selection = wrap.__getGridSelection ? wrap.__getGridSelection() : null
  if (selection && (row < selection.minR || row > selection.maxR || col < selection.minC || col > selection.maxC)) {
    wrap.__clearSelectionVisuals?.()
    selection = null
  }
  let targetRow = row
  let rowDeleteCount = 1

  if (selection) {
    if (selection.minR >= 0) {
      targetRow = selection.minR
      rowDeleteCount = selection.maxR - selection.minR + 1
    } else if (selection.minR === -1 && selection.maxR >= 0) {
      targetRow = 0
      rowDeleteCount = selection.maxR + 1
    } else if (selection.minR === -1 && selection.maxR === -1) {
      targetRow = -1
      rowDeleteCount = 0
    }
  }

  let targetCol = col >= 0 ? col : 0
  let colDeleteCount = 1

  if (selection && selection.minC >= 0) {
    targetCol = selection.minC
    colDeleteCount = selection.maxC - selection.minC + 1
  }

  const minR = selection ? selection.minR : row
  const maxR = selection ? selection.maxR : row
  const minC = selection ? selection.minC : targetCol
  const maxC = selection ? selection.maxC : targetCol

  const currentColAlign = (currentModel.alignments && currentModel.alignments[targetCol]) || 'left'

  // Item Factory Helpers
  const createItem = (
    label: string,
    iconSVG: string,
    action: () => void,
    opts: { danger?: boolean; disabled?: boolean; shortcut?: string; isActive?: boolean } = {}
  ) => ({
    type: 'item' as const,
    label,
    icon: iconSVG,
    action,
    danger: Boolean(opts.danger),
    disabled: Boolean(opts.disabled),
    shortcut: opts.shortcut || null,
    isActive: Boolean(opts.isActive)
  })

  const createSubmenu = (label: string, iconSVG: string, items: MenuEntry[]) => ({
    type: 'submenu' as const,
    label,
    icon: iconSVG,
    items
  })

  const createSeparator = () => ({ type: 'separator' as const })

  // ── Row Submenu ──────────────────────────────────────────────────────────
  const rowSubmenu = []
  if (isHeader) {
    rowSubmenu.push(
      createItem('Add Row Below', icons.addDown, () => {
        const m = readModelFromDom(wrap)
        spliceTableOptions(m.options, 'row', 0, 0, 1)
        m.rows.unshift(m.header.map(() => ''))
        if (m.rowHeights?.length) {
          m.rowHeights.unshift(28)
        }
        dispatchModel(view, wrap, m, {
          isHeader: false,
          rowIdx: 0,
          colIdx: Math.max(0, targetCol)
        })
      })
    )
  } else {
    rowSubmenu.push(
      createItem('Add Row Above', icons.addUp, () => {
        const m = readModelFromDom(wrap)
        const rIdx = targetRow >= 0 ? targetRow : 0
        spliceTableOptions(m.options, 'row', rIdx, 0, 1)
        m.rows.splice(rIdx, 0, m.header.map(() => ''))
        if (m.rowHeights?.length) {
          m.rowHeights.splice(rIdx, 0, 28)
        }
        dispatchModel(view, wrap, m, {
          isHeader: false,
          rowIdx: rIdx,
          colIdx: Math.max(0, targetCol)
        })
      }),
      createItem('Add Row Below', icons.addDown, () => {
        const m = readModelFromDom(wrap)
        const rIdx = targetRow >= 0 ? targetRow : m.rows.length - 1
        spliceTableOptions(m.options, 'row', rIdx + 1, 0, 1)
        m.rows.splice(rIdx + 1, 0, m.header.map(() => ''))
        if (m.rowHeights?.length) {
          m.rowHeights.splice(rIdx + 1, 0, 28)
        }
        dispatchModel(view, wrap, m, {
          isHeader: false,
          rowIdx: rIdx + 1,
          colIdx: Math.max(0, targetCol)
        })
      }),
      createSeparator(),
      createItem('Duplicate Row', icons.duplicate, () => {
        const m = readModelFromDom(wrap)
        const rIdx = targetRow >= 0 ? targetRow : 0
        if (m.rows[rIdx]) {
          spliceTableOptions(m.options, 'row', rIdx + 1, 0, 1)
          m.rows.splice(rIdx + 1, 0, [...m.rows[rIdx]])
          if (m.rowHeights?.length) {
            m.rowHeights.splice(rIdx + 1, 0, m.rowHeights[rIdx] || 28)
          }
          dispatchModel(view, wrap, m, {
            isHeader: false,
            rowIdx: rIdx + 1,
            colIdx: Math.max(0, targetCol)
          })
        }
      }),
      createItem(
        'Move Row Up',
        icons.moveUp,
        () => {
          if (targetRow <= 0 || wrap.dataset.filterQuery) return
          const m = readModelFromDom(wrap)
          if (m.options?.merges?.length) return
          const temp = m.rows[targetRow]
          m.rows[targetRow] = m.rows[targetRow - 1]
          m.rows[targetRow - 1] = temp
          if (m.rowHeights?.length) {
            const tempH = m.rowHeights[targetRow]
            m.rowHeights[targetRow] = m.rowHeights[targetRow - 1]
            m.rowHeights[targetRow - 1] = tempH
          }
          dispatchModel(view, wrap, m, {
            isHeader: false,
            rowIdx: targetRow - 1,
            colIdx: Math.max(0, targetCol)
          })
        },
        { disabled: targetRow <= 0 || Boolean(currentModel.options?.merges?.length || wrap.dataset.filterQuery) }
      ),
      createItem(
        'Move Row Down',
        icons.moveDown,
        () => {
          if (targetRow >= totalRows - 1 || targetRow < 0 || wrap.dataset.filterQuery) return
          const m = readModelFromDom(wrap)
          if (m.options?.merges?.length) return
          const temp = m.rows[targetRow]
          m.rows[targetRow] = m.rows[targetRow + 1]
          m.rows[targetRow + 1] = temp
          if (m.rowHeights?.length) {
            const tempH = m.rowHeights[targetRow]
            m.rowHeights[targetRow] = m.rowHeights[targetRow + 1]
            m.rowHeights[targetRow + 1] = tempH
          }
          dispatchModel(view, wrap, m, {
            isHeader: false,
            rowIdx: targetRow + 1,
            colIdx: Math.max(0, targetCol)
          })
        },
        { disabled: targetRow >= totalRows - 1 || targetRow < 0 || Boolean(currentModel.options?.merges?.length || wrap.dataset.filterQuery) }
      ),
      createSeparator(),
      createItem(
        rowDeleteCount > 1 ? `Delete ${rowDeleteCount} Rows` : 'Delete Row',
        icons.delete,
        () => {
          wrap.__clearSelectionVisuals?.()
          const m = readModelFromDom(wrap)
          if (targetRow >= 0 && targetRow < m.rows.length) {
            spliceTableOptions(m.options, 'row', targetRow, rowDeleteCount, 0)
            m.rows.splice(targetRow, rowDeleteCount)
            if (m.rowHeights?.length) {
              m.rowHeights.splice(targetRow, rowDeleteCount)
            }
            const nextRow = Math.min(targetRow, m.rows.length - 1)
            const focusInfo = m.rows.length > 0
              ? { isHeader: false, rowIdx: Math.max(0, nextRow), colIdx: Math.max(0, targetCol) }
              : { isHeader: true, rowIdx: 0, colIdx: Math.max(0, targetCol) }
            dispatchModel(view, wrap, m, focusInfo)
          }
        },
        { danger: true }
      )
    )
  }

  // ── Column Submenu ───────────────────────────────────────────────────────
  const colSubmenu = [
    createItem('Add Column Left', icons.addLeft, () => {
      const m = readModelFromDom(wrap)
      const cIdx = targetCol >= 0 ? targetCol : 0
      spliceTableOptions(m.options, 'column', cIdx, 0, 1)
      m.header.splice(cIdx, 0, '')
      m.alignments.splice(cIdx, 0, '')
      if (m.columnWidths?.length) {
        m.columnWidths.splice(cIdx, 0, 110)
      }
      for (const r of m.rows) r.splice(cIdx, 0, '')
      dispatchModel(view, wrap, m, {
        isHeader,
        rowIdx: Math.max(0, targetRow),
        colIdx: cIdx
      })
    }),
    createItem('Add Column Right', icons.addRight, () => {
      const m = readModelFromDom(wrap)
      const cIdx = targetCol >= 0 ? targetCol : m.header.length - 1
      spliceTableOptions(m.options, 'column', cIdx + 1, 0, 1)
      m.header.splice(cIdx + 1, 0, '')
      m.alignments.splice(cIdx + 1, 0, '')
      if (m.columnWidths?.length) {
        m.columnWidths.splice(cIdx + 1, 0, 110)
      }
      for (const r of m.rows) r.splice(cIdx + 1, 0, '')
      dispatchModel(view, wrap, m, {
        isHeader,
        rowIdx: Math.max(0, targetRow),
        colIdx: cIdx + 1
      })
    }),
    createSeparator(),
    createItem('Duplicate Column', icons.duplicate, () => {
      const m = readModelFromDom(wrap)
      const cIdx = targetCol >= 0 ? targetCol : 0
      if (cIdx >= 0 && cIdx < m.header.length) {
        spliceTableOptions(m.options, 'column', cIdx + 1, 0, 1)
        if (m.options?.types) m.options.types[cIdx + 1] = m.options.types[cIdx]
        m.header.splice(cIdx + 1, 0, m.header[cIdx])
        m.alignments.splice(cIdx + 1, 0, m.alignments[cIdx])
        if (m.columnWidths?.length) {
          m.columnWidths.splice(cIdx + 1, 0, m.columnWidths[cIdx] || 110)
        }
        for (const r of m.rows) r.splice(cIdx + 1, 0, r[cIdx])
        dispatchModel(view, wrap, m, {
          isHeader,
          rowIdx: Math.max(0, targetRow),
          colIdx: cIdx + 1
        })
      }
    }),
    createItem(
      'Move Column Left',
      icons.moveLeft,
      () => {
        if (targetCol <= 0 || wrap.dataset.filterQuery) return
        const m = readModelFromDom(wrap)
        if (m.options?.merges?.length) return
        moveTableColumnOptions(m.options, targetCol, targetCol - 1)
        const tempH = m.header[targetCol]
        m.header[targetCol] = m.header[targetCol - 1]
        m.header[targetCol - 1] = tempH
        const tempA = m.alignments[targetCol]
        m.alignments[targetCol] = m.alignments[targetCol - 1]
        m.alignments[targetCol - 1] = tempA
        if (m.columnWidths?.length) {
          const tempW = m.columnWidths[targetCol]
          m.columnWidths[targetCol] = m.columnWidths[targetCol - 1]
          m.columnWidths[targetCol - 1] = tempW
        }
        for (const r of m.rows) {
          const temp = r[targetCol]
          r[targetCol] = r[targetCol - 1]
          r[targetCol - 1] = temp
        }
        dispatchModel(view, wrap, m, {
          isHeader,
          rowIdx: Math.max(0, targetRow),
          colIdx: targetCol - 1
        })
      },
      { disabled: targetCol <= 0 || Boolean(currentModel.options?.merges?.length || wrap.dataset.filterQuery) }
    ),
    createItem(
      'Move Column Right',
      icons.moveRight,
      () => {
        if (targetCol >= totalCols - 1 || targetCol < 0 || wrap.dataset.filterQuery) return
        const m = readModelFromDom(wrap)
        if (m.options?.merges?.length) return
        moveTableColumnOptions(m.options, targetCol, targetCol + 1)
        const tempH = m.header[targetCol]
        m.header[targetCol] = m.header[targetCol + 1]
        m.header[targetCol + 1] = tempH
        const tempA = m.alignments[targetCol]
        m.alignments[targetCol] = m.alignments[targetCol + 1]
        m.alignments[targetCol + 1] = tempA
        if (m.columnWidths?.length) {
          const tempW = m.columnWidths[targetCol]
          m.columnWidths[targetCol] = m.columnWidths[targetCol + 1]
          m.columnWidths[targetCol + 1] = tempW
        }
        for (const r of m.rows) {
          const temp = r[targetCol]
          r[targetCol] = r[targetCol + 1]
          r[targetCol + 1] = temp
        }
        dispatchModel(view, wrap, m, {
          isHeader,
          rowIdx: Math.max(0, targetRow),
          colIdx: targetCol + 1
        })
      },
      { disabled: targetCol >= totalCols - 1 || targetCol < 0 || Boolean(currentModel.options?.merges?.length || wrap.dataset.filterQuery) }
    ),
    createSeparator(),
    createItem(
      colDeleteCount > 1 ? `Delete ${colDeleteCount} Columns` : 'Delete Column',
      icons.delete,
      () => {
        wrap.__clearSelectionVisuals?.()
        const m = readModelFromDom(wrap)
        if (targetCol >= 0 && targetCol < m.header.length) {
          // Always keep at least 1 column — capping deleteCount ensures
          // m.header never becomes empty (which would corrupt the markdown).
          const deleteCount = Math.min(colDeleteCount, m.header.length - 1)

          if (deleteCount <= 0) {
            m.options = undefined
            // Only 1 column left (or all selected) — clear content, keep structure
            m.header = ['']
            m.alignments = ['left']
            if (m.columnWidths?.length) m.columnWidths = redistributeColumnWidths([110], wrap)
            m.rows.forEach(r => { r.length = 1; r[0] = '' })
            dispatchModel(view, wrap, m, { isHeader: true, rowIdx: 0, colIdx: 0 })
          } else {
            spliceTableOptions(m.options, 'column', targetCol, deleteCount, 0)
            m.header.splice(targetCol, deleteCount)
            m.alignments.splice(targetCol, deleteCount)
            if (m.columnWidths?.length) {
              m.columnWidths.splice(targetCol, deleteCount)
              m.columnWidths = redistributeColumnWidths(m.columnWidths, wrap)
            }
            for (const r of m.rows) {
              if (r.length > targetCol) r.splice(targetCol, deleteCount)
            }
            const nextCol = Math.max(0, Math.min(targetCol, m.header.length - 1))
            dispatchModel(view, wrap, m, {
              isHeader,
              rowIdx: Math.max(0, targetRow),
              colIdx: nextCol
            })
          }
        }
      },
      { danger: true }
    )
  ]

  // ── Export & Options Submenu ─────────────────────────────────────────────
  const exportSubmenu = [
    createItem('Copy as Plain Text', icons.duplicate, () => {
      const m = readModelFromDom(wrap)
      copyTableAs(m, 'plain')
    }),
    createItem('Copy as Markdown', icons.code, () => {
      const m = readModelFromDom(wrap)
      copyTableAs(m, 'markdown')
    }),
    createItem('Copy as Spreadsheet', icons.column, () => {
      const m = readModelFromDom(wrap)
      copyTableAs(m, 'csv')
    }),
    createItem('Copy as Data (JSON)', icons.code, () => {
      const m = readModelFromDom(wrap)
      copyTableAs(m, 'json')
    }),
    createSeparator(),
    createItem('Save as CSV (.csv)', icons.settings, () => {
      const m = readModelFromDom(wrap)
      exportTableAsCSV(m)
    }),
    createItem('Save as Excel (.xlsx)', icons.settings, () => exportTableAsExcel(readModelFromDom(wrap))),
    createItem('Import CSV or Excel…', icons.settings, () => importTableFile(view, wrap), { disabled: view.state.readOnly }),
    createItem('Duplicate Table', icons.duplicate, () => {
      const m = readModelFromDom(wrap)
      duplicateTable(view, wrap, m)
    })
  ]

  // ── Clear Cell Formatting Helper ─────────────────────────────────────────
  const clearSelectionFormatting = () => {
    const m = readModelFromDom(wrap)
    const stripMarks = (t: string) =>
      t
        .replace(/%%((?:(?!%%)[\s\S])+?)%%/g, '$1')
        .replace(/==((?:(?!==)[\s\S])+?)==/g, '$1')
        .replace(/~~((?:(?!~~)[\s\S])+?)~~/g, '$1')
        .replace(/\*\*\*((?:(?!\*\*\*)[\s\S])+?)\*\*\*/g, '$1')
        .replace(/\*\*((?:(?!\*\*)[\s\S])+?)\*\*/g, '$1')
        .replace(/__((?:(?!__)[\s\S])+?)__/g, '$1')
        .replace(/`([^`\n]+?)`/g, '$1')
        .replace(/(?<!\*)\*(?!\*)([^*\n]+?)(?<!\*)\*(?!\*)/g, '$1')
        .replace(/(?<!\w)_([^_\n]+?)_(?!\w)/g, '$1')

    for (let r = minR; r <= maxR; r++) {
      if (r === -1) {
        for (let c = minC; c <= maxC; c++) m.header[c] = stripMarks(m.header[c] || '')
      } else if (m.rows[r]) {
        for (let c = minC; c <= maxC; c++) m.rows[r][c] = stripMarks(m.rows[r][c] || '')
      }
    }
    dispatchModel(view, wrap, m, { isHeader, rowIdx: Math.max(0, targetRow), colIdx: targetCol })
  }

  // ── Main Menu Items ──────────────────────────────────────────────────────
  // Inline formatting (Bold, Italic, Strikethrough, Highlight, Code) is handled by
  // the floating table toolbar & auto-wrap shortcuts; keep the cell menu focused on table actions.
  const items = []

  const cellRange = selection ?? { minR: row, maxR: row, minC: targetCol, maxC: targetCol }
  const anchor = { x, y }
  items.push(createItem('Formula help…', icons.settings, () => showTableFormulaHelp(wrap, anchor)))
  items.push(createItem('Column type and highlighting…', icons.settings, () => openColumnSettings(view, wrap, targetCol, anchor)))
  items.push(createItem('Merge selected cells', icons.column, () => mergeTableCells(view, wrap, cellRange), {
    disabled: cellRange.minR < 0 || (cellRange.minR === cellRange.maxR && cellRange.minC === cellRange.maxC)
  }))
  items.push(createItem('Split merged cells', icons.clearCells, () => mergeTableCells(view, wrap, cellRange, true), {
    disabled: !currentModel.options?.merges?.some((m) => m.r <= cellRange.maxR && m.r + m.rows > cellRange.minR && m.c <= cellRange.maxC && m.c + m.cols > cellRange.minC)
  }))
  const formatCells = (mark: string) => updateSelectedTableCells(view, wrap, cellRange, (value) => {
    if (!value) return value
    return value.startsWith(mark) && value.endsWith(mark) && value.length >= mark.length * 2
      ? value : `${mark}${value}${mark}`
  })
  items.push(createSubmenu('Selected cells', icons.format, [
    createItem('Bold', icons.bold, () => formatCells('**')),
    createItem('Italic', icons.italic, () => formatCells('_')),
    createItem('Highlight', icons.highlight, () => formatCells('==')),
    createSeparator(),
    createItem('Replace text…', icons.search, () => showTableReplaceDialog(view, wrap, cellRange)),
    createItem('Clear cell contents', icons.eraser, () => updateSelectedTableCells(view, wrap, cellRange, () => ''))
  ]))
  items.push(createSeparator())

  items.push(createSubmenu('Rows', icons.row, rowSubmenu))
  items.push(createSubmenu('Columns', icons.column, colSubmenu))
  items.push(createSubmenu('Copy and export', icons.duplicate, exportSubmenu))
  items.push(createSeparator())

  items.push(
    createItem(
      'Align Left',
      icons.alignLeft,
      () => {
        const m = readModelFromDom(wrap)
        for (let c = minC; c <= maxC; c++) m.alignments[c] = 'left'
        dispatchModel(view, wrap, m, { isHeader, rowIdx: Math.max(0, targetRow), colIdx: targetCol })
      },
      { isActive: currentColAlign === 'left' || !currentColAlign }
    )
  )
  items.push(
    createItem(
      'Align Center',
      icons.alignCenter,
      () => {
        const m = readModelFromDom(wrap)
        for (let c = minC; c <= maxC; c++) m.alignments[c] = 'center'
        dispatchModel(view, wrap, m, { isHeader, rowIdx: Math.max(0, targetRow), colIdx: targetCol })
      },
      { isActive: currentColAlign === 'center' }
    )
  )
  items.push(
    createItem(
      'Align Right',
      icons.alignRight,
      () => {
        const m = readModelFromDom(wrap)
        for (let c = minC; c <= maxC; c++) m.alignments[c] = 'right'
        dispatchModel(view, wrap, m, { isHeader, rowIdx: Math.max(0, targetRow), colIdx: targetCol })
      },
      { isActive: currentColAlign === 'right' }
    )
  )
  items.push(createSeparator())

  items.push(
    createItem('Sort Column (A to Z)', icons.sortAsc, () => {
      const cIdx = targetCol >= 0 ? targetCol : 0
      applyColumnSort(view, wrap, cIdx, 'asc')
    }, { disabled: Boolean(currentModel.options?.merges?.length || wrap.dataset.filterQuery) })
  )
  items.push(
    createItem('Sort Column (Z to A)', icons.sortDesc, () => {
      const cIdx = targetCol >= 0 ? targetCol : 0
      applyColumnSort(view, wrap, cIdx, 'desc')
    }, { disabled: Boolean(currentModel.options?.merges?.length || wrap.dataset.filterQuery) })
  )

  items.push(
    createItem('Clear Formatting', icons.eraser, clearSelectionFormatting)
  )

  items.push(createSeparator())

  // ── Select All & Delete (selection-scoped) ────────────────────────────────
  items.push(
    createItem(
      'Select All',
      `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2" stroke-dasharray="4 2"/><path d="M9 12l2 2 4-4"/></svg>`,
      () => {
        // Close the menu first so the overlay can position correctly
        // against the visible (unobstructed) table cells.
        setTimeout(() => {
          if (wrap.__selectAll) wrap.__selectAll()
        }, TABLE_CONFIG.interactionDelayMs.selectAll)
      }
    )
  )

  // ── Build DOM Elements ───────────────────────────────────────────────────
  const checkIconSVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>`

  // Transparent backdrop to prevent click leaks
  const backdrop = document.createElement('div')
  backdrop.className = 'cm-atomic-table-menu-backdrop'
  backdrop.style.position = 'fixed'
  backdrop.style.inset = '0'
  backdrop.style.zIndex = '9999'
  backdrop.style.background = 'transparent'

  const menu = document.createElement('div')
  menu.className = 'context-menu cm-atomic-table-menu-instance'
  menu.style.position = 'fixed'
  menu.style.display = 'block'
  menu.style.zIndex = '10000'
  menu.style.left = `${x}px`
  menu.style.top = `${y}px`
  menu.setAttribute('role', 'menu')

  const dismiss = () => {
    const active = document.activeElement
    const restoreFocus = active instanceof Element && Boolean(active.closest('.cm-atomic-table-menu-instance, .cm-atomic-table-submenu-instance'))
    cleanupExistingMenus()
    document.removeEventListener('keydown', onDocKey, true)
    if (restoreFocus && wrap.isConnected) wrap.focus({ preventScroll: true })
  }

  const onDocKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      dismiss()
      return
    }
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return
    const active = document.activeElement
    const parent = active instanceof Element ? active.closest('.cm-atomic-table-menu-instance, .cm-atomic-table-submenu-instance') : null
    if (!parent) return
    if (e.key === 'ArrowRight' && active instanceof HTMLElement && active.getAttribute('aria-haspopup') === 'menu') {
      e.preventDefault(); e.stopPropagation(); active.click()
      document.querySelector<HTMLElement>('.cm-atomic-table-submenu-instance.open .menu-item:not(.disabled)')?.focus()
      return
    }
    if (e.key === 'ArrowLeft' && parent.classList.contains('cm-atomic-table-submenu-instance')) {
      e.preventDefault(); e.stopPropagation()
      const trigger = menu.querySelector<HTMLElement>('[aria-expanded="true"]')
      closeSubmenus()
      trigger?.focus()
      return
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') return
    const entries = Array.from(parent.querySelectorAll<HTMLElement>(':scope > .menu-item:not(.disabled)'))
    if (!entries.length) return
    e.preventDefault(); e.stopPropagation()
    const index = entries.indexOf(active as HTMLElement)
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? entries.length - 1
      : (index + (e.key === 'ArrowDown' ? 1 : -1) + entries.length) % entries.length
    entries[next].focus()
  }

  backdrop.addEventListener('mousedown', (e: MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    dismiss()
  })

  backdrop.addEventListener('contextmenu', (e: MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    dismiss()
  })

  let activeSubmenuEl: HTMLDivElement | null = null
  let activeSubmenuTimer: ReturnType<typeof setTimeout> | null = null

  function clearActionPreview() {
    wrap!.querySelectorAll('.cm-table-delete-preview').forEach((el) => el.classList.remove('cm-table-delete-preview'))
  }

  function previewAction(item: MenuEntry) {
    clearActionPreview()
    if (item.disabled || !item.danger) return
    if (/^Delete (?:\d+ )?Rows?$/.test(item.label ?? '')) {
      const rows = wrap!.querySelectorAll('tbody tr:not(.cm-table-empty-row)')
      for (let i = Math.max(0, targetRow); i < Math.min(rows.length, targetRow + rowDeleteCount); i++) {
        rows[i].classList.add('cm-table-delete-preview')
      }
    } else if (/^Delete (?:\d+ )?Columns?$/.test(item.label ?? '')) {
      wrap!.querySelectorAll('tr').forEach((tr) => {
        Array.from(tr.children).slice(targetCol, targetCol + colDeleteCount)
          .forEach((cell) => cell.classList.add('cm-table-delete-preview'))
      })
    }
  }

  function closeSubmenus() {
    if (activeSubmenuTimer) {
      clearTimeout(activeSubmenuTimer)
      activeSubmenuTimer = null
    }
    document.querySelectorAll<HTMLElement>('.cm-atomic-table-submenu-instance').forEach((el) => {
      el.style.display = 'none'
      el.classList.remove('open')
    })
    menu.querySelectorAll('[aria-haspopup="menu"]').forEach((el) => el.setAttribute('aria-expanded', 'false'))
    activeSubmenuEl = null
  }

  function buildMenuDom(menuItems: MenuEntry[], parentEl: HTMLElement, isSubmenu = false): void {
    for (const item of menuItems) {
      if (item.type === 'separator') {
        const sep = document.createElement('div')
        sep.className = 'menu-divider'
        parentEl.appendChild(sep)
        continue
      }

      const btn = document.createElement('div')
      btn.className = `menu-item ${item.danger ? 'danger' : ''} ${item.disabled ? 'disabled' : ''}`
      btn.setAttribute('role', 'menuitem')
      if (!item.disabled) {
        btn.tabIndex = 0
        btn.addEventListener('pointerenter', () => previewAction(item))
        btn.addEventListener('pointerleave', clearActionPreview)
        btn.addEventListener('focus', () => previewAction(item))
        btn.addEventListener('blur', clearActionPreview)
        btn.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            btn.click()
          }
        })
      }

      if (item.disabled) {
        btn.style.opacity = '0.45'
        btn.style.cursor = 'not-allowed'
        btn.style.pointerEvents = 'none'
      }

      // Match Editor ContextMenu's exact 3-column grid: .menu-col-icon, .menu-label, .menu-col-shortcut
      const iconSpan = document.createElement('div')
      iconSpan.className = 'menu-col-icon'
      if (item.danger) {
        iconSpan.style.color = 'var(--text-danger, #ef4444)'
      }
      if (item.icon) {
        iconSpan.innerHTML = item.icon
      }
      btn.appendChild(iconSpan)

      const labelSpan = document.createElement('span')
      labelSpan.className = 'menu-label'
      labelSpan.textContent = item.label ?? ''
      btn.appendChild(labelSpan)

      const rightWrap = document.createElement('div')
      rightWrap.className = 'menu-col-shortcut'
      rightWrap.style.display = 'flex'
      rightWrap.style.alignItems = 'center'
      rightWrap.style.gap = '6px'

      if (item.shortcut) {
        const shortcutWrap = document.createElement('span')
        shortcutWrap.className = 'menu-shortcut-wrap'
        shortcutWrap.style.display = 'inline-flex'
        shortcutWrap.style.alignItems = 'center'
        shortcutWrap.style.gap = '3px'

        const parts = item.shortcut.split('+')
        parts.forEach((part: string, pIdx: number) => {
          const kbd = document.createElement('kbd')
          kbd.className = 'menu-shortcut'
          kbd.style.fontSize = '10px'
          kbd.style.fontWeight = '600'
          kbd.style.color = 'var(--text-muted, #94a3b8)'
          kbd.style.padding = '1px 5px'
          kbd.style.borderRadius = '4px'
          kbd.style.background = 'color-mix(in srgb, var(--text-main) 6%, transparent)'
          kbd.style.border = '1px solid var(--border-dim, var(--border-subtle))'
          kbd.style.lineHeight = '1.3'
          kbd.style.whiteSpace = 'nowrap'
          kbd.textContent = part.trim()
          shortcutWrap.appendChild(kbd)

          if (pIdx < parts.length - 1) {
            const plus = document.createElement('span')
            plus.style.fontSize = '9px'
            plus.style.color = 'var(--text-faint, #64748b)'
            plus.textContent = '+'
            shortcutWrap.appendChild(plus)
          }
        })
        rightWrap.appendChild(shortcutWrap)
      }

      if (item.isActive) {
        const checkSpan = document.createElement('span')
        checkSpan.className = 'menu-check'
        checkSpan.style.display = 'flex'
        checkSpan.style.alignItems = 'center'
        checkSpan.style.color = 'var(--text-accent, #3b82f6)'
        checkSpan.innerHTML = checkIconSVG
        rightWrap.appendChild(checkSpan)
      }

      if (item.type === 'submenu') {
        btn.setAttribute('aria-haspopup', 'menu')
        btn.setAttribute('aria-expanded', 'false')
        const chevron = document.createElement('span')
        chevron.className = 'menu-submenu-arrow'
        chevron.style.display = 'flex'
        chevron.style.alignItems = 'center'
        chevron.innerHTML = icons.chevronRight
        rightWrap.appendChild(chevron)
        btn.appendChild(rightWrap)

        const submenuEl = document.createElement('div')
        submenuEl.className = 'context-menu cm-atomic-table-submenu-instance'
        submenuEl.style.zIndex = '10001'
        buildMenuDom(item.items ?? [], submenuEl, true)
        document.body.appendChild(submenuEl)

        const openThisSubmenu = () => {
          if (activeSubmenuTimer) {
            clearTimeout(activeSubmenuTimer)
            activeSubmenuTimer = null
          }
          if (activeSubmenuEl === submenuEl) return
          menu.querySelectorAll('[aria-haspopup="menu"]').forEach((el) => el.setAttribute('aria-expanded', 'false'))
          btn.setAttribute('aria-expanded', 'true')

          // Close other open submenus
          document.querySelectorAll<HTMLElement>('.cm-atomic-table-submenu-instance').forEach((el) => {
            if (el !== submenuEl) {
              el.style.display = 'none'
              el.classList.remove('open')
            }
          })

          submenuEl.style.display = 'block'
          submenuEl.style.position = 'fixed'
          submenuEl.style.margin = '0'
          submenuEl.classList.add('open')
          activeSubmenuEl = submenuEl

          const btnRect = btn.getBoundingClientRect()
          const parentMenuRect = menu.getBoundingClientRect()
          const subRect = submenuEl.getBoundingClientRect()
          const subWidth = subRect.width || 210
          const subHeight = subRect.height || 260

          const safeTop = 40
          const safeBottom = window.innerHeight - 40
          const safeLeft = 10
          const safeRight = window.innerWidth - 10

          // Horizontal positioning (align cleanly beside parent menu with 2px gap, flip left if clipped)
          if (parentMenuRect.right + subWidth + 2 > safeRight) {
            submenuEl.style.left = `${Math.max(safeLeft, parentMenuRect.left - subWidth - 2)}px`
          } else {
            submenuEl.style.left = `${parentMenuRect.right + 2}px`
          }

          // Vertical positioning (align with item, clamp to window bounds)
          if (btnRect.top + subHeight > safeBottom) {
            submenuEl.style.top = `${Math.max(safeTop, btnRect.bottom - subHeight)}px`
          } else {
            submenuEl.style.top = `${Math.max(safeTop, btnRect.top - 4)}px`
          }
        }

        btn.addEventListener('pointerenter', () => {
          openThisSubmenu()
        })

        btn.addEventListener('pointerleave', () => {
          activeSubmenuTimer = setTimeout(() => {
            if (activeSubmenuEl === submenuEl) {
              submenuEl.style.display = 'none'
              submenuEl.classList.remove('open')
              activeSubmenuEl = null
            }
          }, TABLE_CONFIG.interactionDelayMs.submenuClose)
        })

        submenuEl.addEventListener('pointerenter', () => {
          if (activeSubmenuTimer) {
            clearTimeout(activeSubmenuTimer)
            activeSubmenuTimer = null
          }
        })

        submenuEl.addEventListener('pointerleave', () => {
          activeSubmenuTimer = setTimeout(() => {
            submenuEl.style.display = 'none'
            submenuEl.classList.remove('open')
            btn.setAttribute('aria-expanded', 'false')
            if (activeSubmenuEl === submenuEl) activeSubmenuEl = null
          }, TABLE_CONFIG.interactionDelayMs.submenuClose)
        })

        btn.addEventListener('click', (e) => {
          e.stopPropagation()
          openThisSubmenu()
          if (e.detail === 0) submenuEl.querySelector<HTMLElement>('.menu-item:not(.disabled)')?.focus()
        })
      } else {
        btn.appendChild(rightWrap)

        btn.addEventListener('click', (e) => {
          e.stopPropagation()
          if (item.disabled) return
          dismiss()
          if (typeof item.action === 'function') {
            item.action()
          }
        })

        if (!isSubmenu) {
          btn.addEventListener('pointerenter', () => {
            closeSubmenus()
          })
        }
      }

      parentEl.appendChild(btn)
    }
  }

  buildMenuDom(items, menu)

  // Append backdrop and main menu to body
  document.body.appendChild(backdrop)
  document.body.appendChild(menu)

  // Viewport-safe bounds clamping for the main menu
  const rect = menu.getBoundingClientRect()
  const safeTop = 40
  const safeBottom = window.innerHeight - 40
  const safeLeft = 10
  const safeRight = window.innerWidth - 10

  if (rect.right > safeRight) {
    menu.style.left = `${Math.max(safeLeft, safeRight - rect.width)}px`
  }
  if (rect.bottom > safeBottom) {
    menu.style.top = `${Math.max(safeTop, safeBottom - rect.height)}px`
  }

  document.addEventListener('keydown', onDocKey, true)
  menu.querySelector<HTMLElement>('.menu-item:not(.disabled)')?.focus({ preventScroll: true })
}

function cleanupExistingMenus() {
  document.querySelectorAll('.cm-table-delete-preview').forEach((el) => el.classList.remove('cm-table-delete-preview'))
  document.querySelectorAll('.cm-atomic-table-menu-backdrop').forEach((el) => el.remove())
  document.querySelectorAll('.cm-atomic-table-menu-instance').forEach((el) => el.remove())
  document.querySelectorAll('.cm-atomic-table-submenu-instance').forEach((el) => el.remove())
}
