import type { BotReminder } from './botTypes'

/** Returns local date key formatted as YYYY-MM-DD. */
export function getLocalDateKey(nowMs: number = Date.now()): string {
  const d = new Date(nowMs)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** Parses a local 24h HH:MM string into `{ hours, minutes }`, or null if invalid. */
export function parseTimeOfDay(raw: string): { hours: number; minutes: number } | null {
  const m = raw.trim().match(/^([01]?\d|2[0-3]):([0-5]\d)$/)
  if (!m) return null
  return { hours: Number(m[1]), minutes: Number(m[2]) }
}

/**
 * Parses a natural time expression into `{ triggerAtMs, recurrence }`.
 * Supports:
 * - Relative: `10m`, `2h`, `30s`, `3d`, `in 15 min`, `in 2 hours`
 * - Clock time: `09:00`, `18:30` (rolls to tomorrow if already passed)
 * - Daily: `daily 09:00`
 */
export function parseWhenExpression(
  rawWhen: string,
  nowMs: number = Date.now()
): { triggerAtMs: number; recurrence: 'once' | 'daily' } | null {
  const clean = rawWhen.trim().toLowerCase()
  if (!clean) return null

  // "daily HH:MM"
  const dailyMatch = clean.match(/^daily\s+([01]?\d|2[0-3]):([0-5]\d)$/)
  if (dailyMatch) {
    const target = new Date(nowMs)
    target.setHours(Number(dailyMatch[1]), Number(dailyMatch[2]), 0, 0)
    if (target.getTime() <= nowMs) {
      target.setDate(target.getDate() + 1)
    }
    return { triggerAtMs: target.getTime(), recurrence: 'daily' }
  }

  // Exact clock time "HH:MM"
  const clock = parseTimeOfDay(clean)
  if (clock) {
    const target = new Date(nowMs)
    target.setHours(clock.hours, clock.minutes, 0, 0)
    if (target.getTime() <= nowMs) {
      target.setDate(target.getDate() + 1)
    }
    return { triggerAtMs: target.getTime(), recurrence: 'once' }
  }

  // Relative durations: "10m", "2h", "30s", "1d", "in 15 min", "in 2 hours"
  const relMatch = clean.match(/^(?:in\s+)?(\d+)\s*(s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days)$/)
  if (relMatch) {
    const value = Number(relMatch[1])
    if (!Number.isFinite(value) || value <= 0) return null
    const unit = relMatch[2][0]
    const mult =
      unit === 's' ? 1000 : unit === 'm' ? 60_000 : unit === 'h' ? 3_600_000 : 86_400_000
    return { triggerAtMs: nowMs + value * mult, recurrence: 'once' }
  }

  return null
}

/** Parses `/remind <when> <message>` (including `/remind daily 09:00 ...`). */
export function parseReminderCommand(
  argsText: string,
  nowMs: number = Date.now()
): { triggerAtMs: number; recurrence: 'once' | 'daily'; message: string } | null {
  const trimmed = argsText.trim()
  if (!trimmed) return null

  // Two-token forms: "daily 09:00 msg" or "in 15m msg" or "15 min msg"
  const dailyPrefix = trimmed.match(/^(daily\s+\d{1,2}:\d{2})\s+(.+)$/i)
  if (dailyPrefix) {
    const parsed = parseWhenExpression(dailyPrefix[1], nowMs)
    if (parsed) return { ...parsed, message: dailyPrefix[2].trim() }
  }

  const threeToken = trimmed.match(/^(in\s+\d+\s*(?:s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days))\s+(.+)$/i)
  if (threeToken) {
    const parsed = parseWhenExpression(threeToken[1], nowMs)
    if (parsed) return { ...parsed, message: threeToken[2].trim() }
  }

  const twoToken = trimmed.match(/^(\d+\s*(?:s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days))\s+(.+)$/i)
  if (twoToken) {
    const parsed = parseWhenExpression(twoToken[1], nowMs)
    if (parsed) return { ...parsed, message: twoToken[2].trim() }
  }

  const singleToken = trimmed.match(/^(\S+)\s+(.+)$/)
  if (singleToken) {
    const parsed = parseWhenExpression(singleToken[1], nowMs)
    if (parsed) return { ...parsed, message: singleToken[2].trim() }
  }

  return null
}

/** Partitions reminders into those due right now and those that should remain scheduled. */
export function getDueReminders(
  reminders: BotReminder[],
  nowMs: number = Date.now()
): { due: BotReminder[]; remaining: BotReminder[] } {
  const today = getLocalDateKey(nowMs)
  const due: BotReminder[] = []
  const remaining: BotReminder[] = []

  for (const r of reminders) {
    if (r.triggerAtMs <= nowMs) {
      if (r.recurrence === 'daily') {
        if (r.lastFiredDate !== today) {
          due.push(r)
        }
        const next = new Date(r.triggerAtMs)
        while (next.getTime() <= nowMs) {
          next.setDate(next.getDate() + 1)
        }
        remaining.push({ ...r, triggerAtMs: next.getTime(), lastFiredDate: today })
      } else {
        due.push(r)
      }
    } else {
      remaining.push(r)
    }
  }

  return { due, remaining }
}

/** Returns true if a daily digest is enabled, scheduled for now or earlier today, and hasn't fired today. */
export function isDailyDigestDue(
  enabled: boolean | undefined,
  timeStr: string | undefined,
  lastDigestDate: string | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!enabled) return false
  const parsed = parseTimeOfDay(timeStr || '09:00')
  if (!parsed) return false
  const today = getLocalDateKey(nowMs)
  if (lastDigestDate === today) return false
  const d = new Date(nowMs)
  const currentMinutes = d.getHours() * 60 + d.getMinutes()
  const targetMinutes = parsed.hours * 60 + parsed.minutes
  return currentMinutes >= targetMinutes
}

function getNoteTs(note: any): number {
  if (typeof note?.updatedAt === 'number' && note.updatedAt > 0) return note.updatedAt
  if (typeof note?.timestamp === 'number' && note.timestamp > 0) return note.timestamp
  if (typeof note?.createdAt === 'string') {
    const t = Date.parse(note.createdAt)
    if (Number.isFinite(t) && t > 0) return t
  }
  return 0
}

/** Builds a compact, readable daily digest message from the user's workspace. */
export function buildDailyDigestText(
  notes: any[],
  reminders: BotReminder[] = [],
  nowMs: number = Date.now()
): string {
  const dayAgo = nowMs - 86_400_000
  const recent = notes
    .filter((n) => getNoteTs(n) >= dayAgo)
    .sort((a, b) => getNoteTs(b) - getNoteTs(a))
    .slice(0, 6)

  const lines: string[] = [
    `**Daily Brinsharp Digest**`,
    `Total notes in workspace: **${notes.length}**`
  ]

  if (recent.length > 0) {
    lines.push('', '**Updated in the last 24h:**')
    for (const n of recent) {
      const folder = n.folderId ? `[${n.folderId}] ` : ''
      lines.push(`- ${folder}${n.title || n.fileName || 'Untitled'}`)
    }
  } else {
    lines.push('', 'No notes edited in the last 24h.')
  }

  const upcoming = [...reminders]
    .sort((a, b) => a.triggerAtMs - b.triggerAtMs)
    .slice(0, 5)
  if (upcoming.length > 0) {
    lines.push('', '**Upcoming reminders:**')
    for (const r of upcoming) {
      const when = new Date(r.triggerAtMs).toLocaleString([], {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      })
      const badge = r.recurrence === 'daily' ? ' (daily)' : ''
      lines.push(`- ${when}${badge}: ${r.message}`)
    }
  }

  return lines.join('\n')
}
