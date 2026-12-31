import { describe, it, expect } from 'vitest'
import {
  calculateTableFormulas,
  columnName,
  describeFormulaError,
  isTableFormula
} from '../data/tableFormula'
import type { TableModel } from '../data/tableModel'

function makeModel(header: string[], rows: string[][]): TableModel {
  return {
    header,
    rows,
    alignments: header.map(() => 'left')
  }
}

describe('tableFormula', () => {
  it('detects formulas and excludes == comparisons', () => {
    expect(isTableFormula('=SUM(A1:A2)')).toBe(true)
    expect(isTableFormula('  =1+2')).toBe(true)
    expect(isTableFormula('==not-a-formula')).toBe(false)
    expect(isTableFormula('plain text')).toBe(false)
  })

  it('converts column indices to spreadsheet letters', () => {
    expect(columnName(0)).toBe('A')
    expect(columnName(25)).toBe('Z')
    expect(columnName(26)).toBe('AA')
  })

  it('evaluates arithmetic, aggregates, ROUND, and IF safely without eval', () => {
    const model = makeModel(
      ['Item', 'Val', 'Formula'],
      [
        ['A', '10', '=SUM(B1:B3)'],
        ['B', '20', '=AVERAGE(B1:B3)'],
        ['C', '30', '=IF(B3>B1, ROUND(B2/3, 2), 0)'],
        ['D', '', '=MEDIAN(B1:B3)'],
        ['E', '', '=COUNTA(A1:A3)']
      ]
    )

    const results = calculateTableFormulas(model)
    expect(results.get('0:2')).toBe('60')
    expect(results.get('1:2')).toBe('20')
    expect(results.get('2:2')).toBe('6.67')
    expect(results.get('3:2')).toBe('20')
    expect(results.get('4:2')).toBe('3')
  })

  it('handles circular references, division by zero, unknown functions, and out-of-bounds refs', () => {
    const model = makeModel(
      ['Val'],
      [
        ['=A2'],
        ['=A1'],
        ['=1/0'],
        ['=EVIL(1)'],
        ['=Z99']
      ]
    )
    const results = calculateTableFormulas(model)
    expect(results.get('0:0')).toBe('#CYCLE!')
    expect(results.get('1:0')).toBe('#CYCLE!')
    expect(results.get('2:0')).toBe('#DIV/0!')
    expect(results.get('3:0')).toBe('#NAME?')
    expect(results.get('4:0')).toBe('#REF!')
    expect(describeFormulaError('#CYCLE!', '=A2')).toBe('Circular reference')
    expect(describeFormulaError('#ERROR!', '=SUM(1,2')).toBe('Missing closing )')
  })

  it('handles ragged rows safely without throwing', () => {
    const model = makeModel(['A', 'B'], [['10'], ['20', '=SUM(A1:B1)']])
    const results = calculateTableFormulas(model)
    expect(results.get('1:1')).toBe('10')
  })
})
