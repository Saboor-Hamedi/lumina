import { describe, it, expect } from 'vitest'
import { TABLE_CONFIG } from '../../../../../src/renderer/src/features/table/shared/tableConfig'

describe('TABLE_CONFIG', () => {
  it('is deeply frozen', () => {
    expect(Object.isFrozen(TABLE_CONFIG)).toBe(true)
    expect(Object.isFrozen(TABLE_CONFIG.scrollOffset)).toBe(true)
    expect(Object.isFrozen(TABLE_CONFIG.interactionDelayMs)).toBe(true)
    expect(Object.isFrozen(TABLE_CONFIG.parser)).toBe(true)
  })

  it('exposes the shared column sizing defaults', () => {
    expect(TABLE_CONFIG.defaultColumnWidth).toBe(144)
    expect(TABLE_CONFIG.reconciledColumnWidth).toBe(110)
    expect(TABLE_CONFIG.minGeneratedColumnWidth).toBe(120)
    expect(TABLE_CONFIG.minColumnWidth).toBe(48)
    expect(TABLE_CONFIG.minRowHeight).toBe(28)
    expect(TABLE_CONFIG.defaultRowHeight).toBe(28)
  })

  it('exposes scroll and widget bounds', () => {
    expect(TABLE_CONFIG.maxWidgetHeight).toBe(450)
    expect(TABLE_CONFIG.rowHeightEstimate).toBe(35)
    expect(TABLE_CONFIG.widgetHeightPadding).toBe(80)
    expect(TABLE_CONFIG.scrollOffset).toEqual({ vertical: 10, horizontal: 16 })
  })

  it('exposes interaction delays and parser budgets', () => {
    expect(TABLE_CONFIG.interactionDelayMs).toEqual({
      renameFocus: 10,
      selectAll: 50,
      submenuClose: 150,
      copiedNotice: 1500
    })
    expect(TABLE_CONFIG.parser).toEqual({ growthThreshold: 8192, tickBudgetMs: 30 })
    expect(TABLE_CONFIG.resizeGripZone).toBe(5)
  })
})
