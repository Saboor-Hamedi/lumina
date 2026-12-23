import { describe, expect, it } from 'vitest'
import {
  buildDailyDigestText,
  getDueReminders,
  getLocalDateKey,
  isDailyDigestDue,
  parseReminderCommand,
  parseWhenExpression
} from '../../../../../src/renderer/src/features/bot/botScheduler'
import type { BotReminder } from '../../../../../src/renderer/src/features/bot/botTypes'

describe('botScheduler helpers', () => {
  const baseNow = new Date(2026, 11, 22, 8, 30, 0, 0).getTime()

  it('parses relative, clock, and daily reminder expressions', () => {
    const rel = parseWhenExpression('15m', baseNow)
    expect(rel?.recurrence).toBe('once')
    expect(rel?.triggerAtMs).toBe(baseNow + 15 * 60_000)

    const clockFuture = parseWhenExpression('09:00', baseNow)
    expect(clockFuture?.recurrence).toBe('once')
    expect(new Date(clockFuture!.triggerAtMs).getHours()).toBe(9)
    expect(new Date(clockFuture!.triggerAtMs).getDate()).toBe(22)

    const clockPast = parseWhenExpression('08:00', baseNow)
    expect(new Date(clockPast!.triggerAtMs).getDate()).toBe(23)

    const daily = parseReminderCommand('daily 09:00 Review notes', baseNow)
    expect(daily?.recurrence).toBe('daily')
    expect(daily?.message).toBe('Review notes')
  })

  it('fires one-time reminders once and rolls daily reminders to the next day', () => {
    const once: BotReminder = {
      id: 'r1',
      chatId: 1,
      message: 'Stand up',
      triggerAtMs: baseNow - 1000,
      createdAtMs: baseNow - 10_000,
      recurrence: 'once'
    }
    const daily: BotReminder = {
      id: 'r2',
      chatId: 1,
      message: 'Daily log',
      triggerAtMs: baseNow - 1000,
      createdAtMs: baseNow - 10_000,
      recurrence: 'daily'
    }

    const { due, remaining } = getDueReminders([once, daily], baseNow)
    expect(due.map((r) => r.id)).toEqual(['r1', 'r2'])
    expect(remaining).toHaveLength(1)
    expect(remaining[0].id).toBe('r2')
    expect(remaining[0].lastFiredDate).toBe(getLocalDateKey(baseNow))
    expect(remaining[0].triggerAtMs).toBeGreaterThan(baseNow)
  })

  it('checks daily digest due time and avoids double-firing same day', () => {
    const today = getLocalDateKey(baseNow)
    expect(isDailyDigestDue(false, '08:00', undefined, baseNow)).toBe(false)
    expect(isDailyDigestDue(true, '09:00', undefined, baseNow)).toBe(false)
    expect(isDailyDigestDue(true, '08:00', undefined, baseNow)).toBe(true)
    expect(isDailyDigestDue(true, '08:00', today, baseNow)).toBe(false)
  })

  it('builds a readable daily workspace digest', () => {
    const text = buildDailyDigestText(
      [{ title: 'Roadmap', folderId: 'Work', updatedAt: baseNow - 60_000 }],
      [
        {
          id: 'r1',
          chatId: 1,
          message: 'Call Alex',
          triggerAtMs: baseNow + 3_600_000,
          createdAtMs: baseNow,
          recurrence: 'once'
        }
      ],
      baseNow
    )
    expect(text).toContain('Total notes in workspace: **1**')
    expect(text).toContain('[Work] Roadmap')
    expect(text).toContain('Call Alex')
  })
})
