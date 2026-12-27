import { describe, it, expect } from 'vitest'
import { formatNoteCreatedAt } from '../../../../../src/renderer/src/features/Editor/utils/noteCreatedAt'

const MINUTE = 60_000
const HOUR = 3_600_000
const DAY = 86_400_000
const NOW = Date.parse('2026-01-15T12:00:00.000Z')

const ago = (ms: number): number => NOW - ms

describe('formatNoteCreatedAt', () => {
  it('returns an empty label for missing input', () => {
    expect(formatNoteCreatedAt(null, NOW)).toEqual({ label: '', nextUpdateMs: HOUR })
    expect(formatNoteCreatedAt(undefined, NOW).label).toBe('')
    expect(formatNoteCreatedAt('', NOW).label).toBe('')
  })

  it('returns an empty label for unparseable input', () => {
    expect(formatNoteCreatedAt('not-a-date', NOW).label).toBe('')
    expect(formatNoteCreatedAt(Number.NaN, NOW).label).toBe('')
  })

  it('says "just now" under a minute and schedules the next refresh', () => {
    const result = formatNoteCreatedAt(ago(10_000), NOW)
    expect(result.label).toBe('Created just now')
    expect(result.nextUpdateMs).toBe(MINUTE - 10_000)
  })

  it('handles future timestamps gracefully', () => {
    const result = formatNoteCreatedAt(NOW + HOUR, NOW)
    expect(result.label).toBe('Created just now')
    expect(result.nextUpdateMs).toBe(MINUTE)
  })

  it('uses singular/plural minutes', () => {
    expect(formatNoteCreatedAt(ago(MINUTE), NOW).label).toBe('Created 1 minute ago')
    expect(formatNoteCreatedAt(ago(22 * MINUTE), NOW).label).toBe('Created 22 minutes ago')
    expect(formatNoteCreatedAt(ago(59 * MINUTE), NOW).label).toBe('Created 59 minutes ago')
  })

  it('uses singular/plural hours', () => {
    expect(formatNoteCreatedAt(ago(HOUR), NOW).label).toBe('Created 1 hour ago')
    expect(formatNoteCreatedAt(ago(3 * HOUR), NOW).label).toBe('Created 3 hours ago')
    expect(formatNoteCreatedAt(ago(23 * HOUR), NOW).label).toBe('Created 23 hours ago')
  })

  it('uses singular/plural days and weeks', () => {
    expect(formatNoteCreatedAt(ago(DAY), NOW).label).toBe('Created 1 day ago')
    expect(formatNoteCreatedAt(ago(3 * DAY), NOW).label).toBe('Created 3 days ago')
    expect(formatNoteCreatedAt(ago(6 * DAY), NOW).label).toBe('Created 6 days ago')
    expect(formatNoteCreatedAt(ago(7 * DAY), NOW).label).toBe('Created 1 week ago')
    expect(formatNoteCreatedAt(ago(14 * DAY), NOW).label).toBe('Created 2 weeks ago')
    expect(formatNoteCreatedAt(ago(29 * DAY), NOW).label).toBe('Created 4 weeks ago')
  })

  it('uses singular/plural months', () => {
    expect(formatNoteCreatedAt(ago(30 * DAY), NOW).label).toBe('Created 1 month ago')
    expect(formatNoteCreatedAt(ago(60 * DAY), NOW).label).toBe('Created 2 months ago')
    expect(formatNoteCreatedAt(ago(364 * DAY), NOW).label).toBe('Created 12 months ago')
  })

  it('uses singular/plural years', () => {
    expect(formatNoteCreatedAt(ago(365 * DAY), NOW).label).toBe('Created 1 year ago')
    expect(formatNoteCreatedAt(ago(800 * DAY), NOW).label).toBe('Created 2 years ago')
  })

  it('schedules the next update at the next unit boundary', () => {
    // 90 seconds ago: label flips to "2 minutes ago" in 30s
    expect(formatNoteCreatedAt(ago(90_000), NOW).nextUpdateMs).toBe(30_000)
    // 2h30m ago: flips to "3 hours ago" in 30m
    expect(formatNoteCreatedAt(ago(2 * HOUR + 30 * MINUTE), NOW).nextUpdateMs).toBe(30 * MINUTE)
  })

  it('accepts Date objects, ISO strings, epoch numbers and numeric strings', () => {
    const target = ago(2 * MINUTE)
    expect(formatNoteCreatedAt(new Date(target), NOW).label).toBe('Created 2 minutes ago')
    expect(formatNoteCreatedAt(new Date(target).toISOString(), NOW).label).toBe(
      'Created 2 minutes ago'
    )
    expect(formatNoteCreatedAt(target, NOW).label).toBe('Created 2 minutes ago')
    expect(formatNoteCreatedAt(String(target), NOW).label).toBe('Created 2 minutes ago')
  })

  it('trims whitespace around numeric/ISO strings', () => {
    expect(formatNoteCreatedAt(`  ${ago(2 * MINUTE)}  `, NOW).label).toBe(
      'Created 2 minutes ago'
    )
  })
})
