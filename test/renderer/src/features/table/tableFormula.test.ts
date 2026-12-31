import { describe, expect, it } from 'vitest'
import { calculateTableFormulas, isTableFormula } from '@renderer/features/table/data/tableFormula'
import { encodeTableOptions, parseTableOptions } from '@renderer/features/table/data/tableOptions'
import type { TableModel } from '@renderer/features/table/data/tableModel'

function makeModel(rows: string[][]): TableModel {
  const cols = rows[0]?.length ?? 1
  return {
    header: Array.from({ length: cols }, (_, i) => `Col ${i + 1}`),
    alignments: Array.from({ length: cols }, () => ''),
    rows
  }
}

describe('tableFormula extended functions', () => {
  it('does not treat a Markdown highlight as a formula', () => {
    expect(isTableFormula('==highlight==')).toBe(false)
    expect(isTableFormula('  =SUM(A1:A1)')).toBe(true)
  })

  it('evaluates COUNT, COUNTA, MEDIAN, ROUND, and IF', () => {
    const model = makeModel([
      ['10', 'alpha', '=COUNT(A1:A5)'],
      ['20', '', '=COUNTA(B1:B5)'],
      ['30', 'beta', '=MEDIAN(A1:A4)'],
      ['100', 'gamma', '=ROUND(AVERAGE(A1:A3), 1)'],
      ['text', '', '=IF(A4>=100, A4*0.9, A4)'],
      ['', '', '=IF(A1>50, 1, 2)']
    ])

    const results = calculateTableFormulas(model)
    expect(results.get('0:2')).toBe('4')
    expect(results.get('1:2')).toBe('3')
    expect(results.get('2:2')).toBe('25')
    expect(results.get('3:2')).toBe('20')
    expect(results.get('4:2')).toBe('90')
    expect(results.get('5:2')).toBe('2')
  })

  it('round-trips freezeFirstColumn in table options', () => {
    const encoded = encodeTableOptions({ freezeFirstColumn: true })
    expect(encoded).not.toBe('')
    const parsed = parseTableOptions(encoded, 3, 4)
    expect(parsed.freezeFirstColumn).toBe(true)
  })
})
