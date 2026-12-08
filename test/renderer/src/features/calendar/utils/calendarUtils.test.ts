import { describe, it, expect, vi } from 'vitest'
import {
  pad2,
  formatDateKey,
  getTodayKey,
  getMonthCells,
  formatDurationString,
  formatTime12h,
  getCountdownParts,
  saveCalendarEvents,
  saveCalendarAlarms,
  saveCalendarCountdown,
  MONTH_NAMES,
  DAY_NAMES
} from '../../../../../../src/renderer/src/features/calendar/utils/calendarUtils'
import { useSettingStore } from '../../../../../../src/renderer/src/core/store/SettingStore'

describe('pad2', () => {
  it('zero-pads single digits', () => {
    expect(pad2(0)).toBe('00')
    expect(pad2(5)).toBe('05')
    expect(pad2(9)).toBe('09')
  })

  it('passes through two-digit values', () => {
    expect(pad2(10)).toBe('10')
    expect(pad2(99)).toBe('99')
  })

  it('falls back to String(n) outside 0-99', () => {
    expect(pad2(100)).toBe('100')
    expect(pad2(-3)).toBe('-3')
  })
})

describe('formatDateKey / getTodayKey', () => {
  it('formats YYYY-MM-DD from a 0-based month', () => {
    expect(formatDateKey(2026, 0, 5)).toBe('2026-01-05')
    expect(formatDateKey(2026, 11, 31)).toBe('2026-12-31')
    expect(formatDateKey(2024, 1, 29)).toBe('2024-02-29')
  })

  it('getTodayKey returns the current date in the same format', () => {
    const now = new Date()
    expect(getTodayKey()).toBe(formatDateKey(now.getFullYear(), now.getMonth(), now.getDate()))
    expect(getTodayKey()).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })
})

describe('getMonthCells', () => {
  it('always returns a fixed 42-cell (6 week) grid', () => {
    expect(getMonthCells(2026, 0)).toHaveLength(42)
    expect(getMonthCells(2026, 1)).toHaveLength(42)
  })

  it('marks exactly the days of the requested month as current', () => {
    const january = getMonthCells(2026, 0)
    expect(january.filter((c) => c.isCurrentMonth)).toHaveLength(31)
    expect(january.filter((c) => c.isCurrentMonth).every((c) => c.month === 0 && c.year === 2026)).toBe(true)
    expect(january.find((c) => c.isCurrentMonth)!.day).toBe(1)
  })

  it('handles February in leap and non-leap years', () => {
    expect(getMonthCells(2024, 1).filter((c) => c.isCurrentMonth)).toHaveLength(29)
    expect(getMonthCells(2023, 1).filter((c) => c.isCurrentMonth)).toHaveLength(28)
  })

  it('fills leading cells with the previous month (incl. year rollover)', () => {
    // Jan 1 2026 is a Thursday, so the grid starts on Sun Dec 28 2025.
    const cells = getMonthCells(2026, 0)
    expect(cells[0]).toMatchObject({ day: 28, month: 11, year: 2025, isCurrentMonth: false })
    expect(cells[0].dateStr).toBe('2025-12-28')
    expect(cells[4]).toMatchObject({ day: 1, month: 0, year: 2026, isCurrentMonth: true })
  })

  it('fills trailing cells with the next month (incl. year rollover)', () => {
    const december = getMonthCells(2026, 11)
    const trailing = december.filter((c) => !c.isCurrentMonth && c.month === 0)
    expect(trailing.length).toBeGreaterThan(0)
    expect(trailing.every((c) => c.year === 2027)).toBe(true)
  })

  it('keeps dateStr consistent with day/month/year for every cell', () => {
    for (const cell of getMonthCells(2026, 5)) {
      expect(cell.dateStr).toBe(formatDateKey(cell.year, cell.month, cell.day))
    }
  })

  it('caches grids and returns the same array for repeat requests', () => {
    expect(getMonthCells(2026, 3)).toBe(getMonthCells(2026, 3))
    expect(getMonthCells(2026, 3)).not.toBe(getMonthCells(2026, 4))
  })
})

describe('formatDurationString', () => {
  it('formats sub-hour durations as MM:SS', () => {
    expect(formatDurationString(0)).toBe('00:00')
    expect(formatDurationString(5)).toBe('00:05')
    expect(formatDurationString(65)).toBe('01:05')
    expect(formatDurationString(600)).toBe('10:00')
    expect(formatDurationString(3599)).toBe('59:59')
  })

  it('formats hour-plus durations as HH:MM:SS', () => {
    expect(formatDurationString(3600)).toBe('01:00:00')
    expect(formatDurationString(3661)).toBe('01:01:01')
    expect(formatDurationString(36000)).toBe('10:00:00')
  })

  it('clamps negative durations to zero', () => {
    expect(formatDurationString(-42)).toBe('00:00')
  })
})

describe('formatTime12h', () => {
  const at = (h: number, m: number, s: number): Date => new Date(2026, 0, 15, h, m, s)

  it('formats midnight and noon correctly', () => {
    expect(formatTime12h(at(0, 0, 0))).toBe('12:00:00 AM')
    expect(formatTime12h(at(12, 0, 0))).toBe('12:00:00 PM')
  })

  it('formats morning and afternoon times', () => {
    expect(formatTime12h(at(9, 5, 3))).toBe('09:05:03 AM')
    expect(formatTime12h(at(13, 5, 9))).toBe('01:05:09 PM')
    expect(formatTime12h(at(23, 59, 59))).toBe('11:59:59 PM')
  })
})

describe('getCountdownParts', () => {
  const NOW = Date.parse('2026-01-15T12:00:00.000Z')

  it('breaks a future delta into days/hours/minutes/seconds', () => {
    const delta = ((2 * 24 + 3) * 3600 + 4 * 60 + 5) * 1000
    expect(getCountdownParts(NOW + delta, NOW)).toEqual({
      days: 2,
      hours: 3,
      minutes: 4,
      seconds: 5,
      isPassed: false
    })
  })

  it('does not count sub-second remainders as a second', () => {
    expect(getCountdownParts(NOW + 1500, NOW).seconds).toBe(1)
  })

  it('reports past and exactly-now targets as passed with zero parts', () => {
    const passed = { days: 0, hours: 0, minutes: 0, seconds: 0, isPassed: true }
    expect(getCountdownParts(NOW - 1000, NOW)).toEqual(passed)
    expect(getCountdownParts(NOW, NOW)).toEqual(passed)
  })
})

describe('calendar persistence helpers', () => {
  it('saveCalendarEvents forwards to the settings store', () => {
    const spy = vi.spyOn(useSettingStore.getState(), 'updateSetting')
    const events = [{ id: 'e1', dateStr: '2026-01-15', title: 'Demo', createdAt: 1 }]
    saveCalendarEvents(events)
    expect(spy).toHaveBeenCalledWith('calendarEvents', events)
    spy.mockRestore()
  })

  it('saveCalendarAlarms forwards to the settings store', () => {
    const spy = vi.spyOn(useSettingStore.getState(), 'updateSetting')
    const alarms = [{ id: 'a1', title: 'Wake', timeStr: '07:00:00', timestamp: 1, enabled: true }]
    saveCalendarAlarms(alarms)
    expect(spy).toHaveBeenCalledWith('calendarAlarms', alarms)
    spy.mockRestore()
  })

  it('saveCalendarCountdown forwards targets and null', () => {
    const spy = vi.spyOn(useSettingStore.getState(), 'updateSetting')
    const target = { id: 'c1', title: 'Launch', targetTimestamp: 123 }
    saveCalendarCountdown(target)
    saveCalendarCountdown(null)
    expect(spy).toHaveBeenCalledWith('calendarCountdown', target)
    expect(spy).toHaveBeenCalledWith('calendarCountdown', null)
    spy.mockRestore()
  })
})

describe('calendar constants', () => {
  it('exposes twelve month names starting at January', () => {
    expect(MONTH_NAMES).toHaveLength(12)
    expect(MONTH_NAMES[0]).toBe('January')
    expect(MONTH_NAMES[11]).toBe('December')
  })

  it('exposes seven two-letter day names starting on Sunday', () => {
    expect(DAY_NAMES).toEqual(['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'])
  })
})
