import { describe, it, expect } from 'vitest'
import {
  escapeCell,
  reconcileColumnWidths,
  reconcileRowHeights,
  serializeTable,
  splitRowCells
} from '../data/tableModel'

describe('tableModel', () => {
  it('splits rows with outer pipes, empty cells, and escaped pipes', () => {
    expect(splitRowCells('| A |  | C |')).toEqual(['A', '', 'C'])
    expect(splitRowCells('A | B | C')).toEqual(['A', 'B', 'C'])
    expect(splitRowCells('| a \\| b | c |')).toEqual(['a | b', 'c'])
    expect(splitRowCells('| trailing \\|')).toEqual(['trailing |'])
  })

  it('escapes pipes outside inline code idempotently including even/odd backslashes', () => {
    expect(escapeCell('a | b')).toBe('a \\| b')
    expect(escapeCell('a \\| b')).toBe('a \\| b')
    expect(escapeCell('a \\\\| b')).toBe('a \\\\\\| b')
    expect(escapeCell('`x | y` and z | w')).toBe('`x | y` and z \\| w')
    expect(escapeCell('line1\nline2')).toBe('line1 line2')
  })

  it('serializes headers, alignments, metadata comments, and pads ragged rows', () => {
    const md = serializeTable({
      header: ['Name', 'Score', 'Note'],
      alignments: ['left', 'right', 'center'],
      caption: 'Q4 Results',
      columnWidths: [120.4, 80.6, 200],
      headerHeight: 36,
      rows: [['Alice', '10']]
    })

    expect(md).toContain('<!-- table: Q4 Results -->')
    expect(md).toContain('<!-- table-widths: 120, 81, 200 -->')
    expect(md).toContain('<!-- table-header-height: 36 -->')
    expect(md).toContain('| Name | Score | Note |')
    expect(md).toContain('| :--- | ---: | :---: |')
    expect(md).toContain('| Alice | 10 |  |')
  })

  it('reconciles column widths and row heights to target counts', () => {
    expect(reconcileColumnWidths([100], 3, 120)).toEqual([100, 120, 120])
    expect(reconcileColumnWidths([100, 200, 300], 2, 120)).toEqual([100, 200])
    expect(reconcileRowHeights([40], 2, 32)).toEqual([40, 32])
    expect(reconcileRowHeights([40, 50, 60], 1, 32)).toEqual([40])
  })
})
