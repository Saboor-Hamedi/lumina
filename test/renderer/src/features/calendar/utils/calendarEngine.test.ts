import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const { notifyUserMock } = vi.hoisted(() => ({ notifyUserMock: vi.fn() }))

vi.mock('../../../../../../src/renderer/src/features/calendar/utils/notificationService', () => ({
  notifyUser: notifyUserMock
}))

import { calendarEngine } from '../../../../../../src/renderer/src/features/calendar/utils/calendarEngine'
import { useSettingStore } from '../../../../../../src/renderer/src/core/store/SettingStore'

const NOW = new Date('2026-01-15T12:00:00.000Z').getTime()

function setCalendarSettings(patch: Record<string, unknown>): void {
  useSettingStore.setState({
    settings: { ...useSettingStore.getState().settings, ...patch } as never
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  notifyUserMock.mockClear()
  setCalendarSettings({ calendarAlarms: [], calendarCountdown: null })
  calendarEngine.resetCountdownNotification(null)
  calendarEngine.setPreset(25 * 60)
  calendarEngine.resetTimer()
})

afterEach(() => {
  calendarEngine.resetTimer()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('calendarEngine timer', () => {
  it('starts from a 25-minute snapshot', () => {
    expect(calendarEngine.getTimerSnapshot()).toEqual({
      initialSeconds: 25 * 60,
      remainingSeconds: 25 * 60,
      isRunning: false
    })
  })

  it('subscribeTimer fires immediately and stops after unsubscribe', () => {
    const listener = vi.fn()
    const unsubscribe = calendarEngine.subscribeTimer(listener)
    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener).toHaveBeenCalledWith(
      expect.objectContaining({ remainingSeconds: 25 * 60, isRunning: false })
    )
    unsubscribe()
    calendarEngine.startTimer()
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('counts down while running', () => {
    calendarEngine.startTimer()
    vi.advanceTimersByTime(2_000)
    const snap = calendarEngine.getTimerSnapshot()
    expect(snap.isRunning).toBe(true)
    expect(snap.remainingSeconds).toBe(25 * 60 - 2)
  })

  it('pauseTimer freezes the remaining time', () => {
    calendarEngine.startTimer()
    vi.advanceTimersByTime(2_000)
    calendarEngine.pauseTimer()
    vi.advanceTimersByTime(5_000)
    const snap = calendarEngine.getTimerSnapshot()
    expect(snap.isRunning).toBe(false)
    expect(snap.remainingSeconds).toBe(25 * 60 - 2)
  })

  it('resetTimer restores the preset and stops the timer', () => {
    calendarEngine.setPreset(60)
    calendarEngine.startTimer()
    vi.advanceTimersByTime(3_000)
    calendarEngine.resetTimer()
    expect(calendarEngine.getTimerSnapshot()).toEqual({
      initialSeconds: 60,
      remainingSeconds: 60,
      isRunning: false
    })
  })

  it('setPreset stops a running timer and resets both fields', () => {
    calendarEngine.startTimer()
    vi.advanceTimersByTime(1_000)
    calendarEngine.setPreset(300)
    expect(calendarEngine.getTimerSnapshot()).toEqual({
      initialSeconds: 300,
      remainingSeconds: 300,
      isRunning: false
    })
  })

  it('notifies exactly once when the timer completes', () => {
    calendarEngine.setPreset(2)
    calendarEngine.startTimer()
    vi.advanceTimersByTime(3_000)
    const snap = calendarEngine.getTimerSnapshot()
    expect(snap.isRunning).toBe(false)
    expect(snap.remainingSeconds).toBe(0)
    expect(notifyUserMock).toHaveBeenCalledTimes(1)
    expect(notifyUserMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Timer Complete' })
    )
    vi.advanceTimersByTime(2_000)
    expect(notifyUserMock).toHaveBeenCalledTimes(1)
  })

  it('does not start a timer with zero remaining seconds', () => {
    calendarEngine.setPreset(0)
    calendarEngine.startTimer()
    expect(calendarEngine.getTimerSnapshot().isRunning).toBe(false)
  })

  it('addSeconds adjusts both fields while paused (floored at 0)', () => {
    calendarEngine.setPreset(60)
    calendarEngine.addSeconds(30)
    expect(calendarEngine.getTimerSnapshot()).toMatchObject({
      initialSeconds: 90,
      remainingSeconds: 90
    })
    calendarEngine.addSeconds(-500)
    expect(calendarEngine.getTimerSnapshot()).toMatchObject({
      initialSeconds: 0,
      remainingSeconds: 0
    })
  })

  it('addSeconds while running extends the end time', () => {
    calendarEngine.setPreset(5)
    calendarEngine.startTimer()
    vi.advanceTimersByTime(4_000)
    calendarEngine.addSeconds(10)
    vi.advanceTimersByTime(1_000)
    // 5s preset - 4s elapsed + 10s added - 1s elapsed = 10s remaining
    expect(calendarEngine.getTimerSnapshot().remainingSeconds).toBe(10)
    expect(calendarEngine.getTimerSnapshot().initialSeconds).toBe(5)
  })
})

describe('calendarEngine active-work detection', () => {
  it('is inactive with no timer, alarms or countdown', () => {
    expect(calendarEngine.hasActiveWork()).toBe(false)
  })

  it('is active with an enabled untriggered alarm only', () => {
    setCalendarSettings({
      calendarAlarms: [
        { id: 'a1', title: 'Wake', timeStr: '07:00:00', timestamp: NOW + 60_000, enabled: true }
      ]
    })
    expect(calendarEngine.hasActiveWork()).toBe(true)

    setCalendarSettings({
      calendarAlarms: [
        {
          id: 'a1',
          title: 'Wake',
          timeStr: '07:00:00',
          timestamp: NOW + 60_000,
          enabled: true,
          triggered: true
        }
      ]
    })
    expect(calendarEngine.hasActiveWork()).toBe(false)

    setCalendarSettings({
      calendarAlarms: [
        { id: 'a1', title: 'Wake', timeStr: '07:00:00', timestamp: NOW + 60_000, enabled: false }
      ]
    })
    expect(calendarEngine.hasActiveWork()).toBe(false)
  })

  it('is active for a future (or just-passed) countdown until it is notified', () => {
    setCalendarSettings({
      calendarCountdown: { id: 'cd1', title: 'Launch', targetTimestamp: NOW + 60_000 }
    })
    expect(calendarEngine.hasActiveWork()).toBe(true)

    calendarEngine.resetCountdownNotification('cd1')
    expect(calendarEngine.hasActiveWork()).toBe(false)
  })

  it('subscribeStatus fires immediately and on loop changes', () => {
    const listener = vi.fn()
    calendarEngine.subscribeStatus(listener)
    expect(listener).toHaveBeenCalledWith(false)
    calendarEngine.startTimer()
    expect(listener).toHaveBeenLastCalledWith(true)
  })
})

describe('calendarEngine alarms and countdowns', () => {
  it('fires a due alarm once and persists it as triggered/disabled', () => {
    setCalendarSettings({
      calendarAlarms: [
        {
          id: 'a1',
          title: 'Standup',
          timeStr: '12:00:00 PM',
          timestamp: NOW - 1_000,
          enabled: true
        }
      ]
    })
    const updateSpy = vi.spyOn(useSettingStore.getState(), 'updateSetting')
    calendarEngine.ensureLoop()
    vi.advanceTimersByTime(300)

    expect(notifyUserMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Alarm: Standup' })
    )
    expect(updateSpy).toHaveBeenCalledWith(
      'calendarAlarms',
      expect.arrayContaining([
        expect.objectContaining({ id: 'a1', triggered: true, enabled: false })
      ])
    )
    expect(calendarEngine.hasActiveWork()).toBe(false)
  })

  it('does not fire alarms that are disabled, triggered, or in the future', () => {
    setCalendarSettings({
      calendarAlarms: [
        { id: 'a1', title: 'Future', timeStr: '1:00 PM', timestamp: NOW + 3_600_000, enabled: true },
        { id: 'a2', title: 'Off', timeStr: '11:00:00 AM', timestamp: NOW - 1_000, enabled: false },
        {
          id: 'a3',
          title: 'Done',
          timeStr: '11:00:00 AM',
          timestamp: NOW - 1_000,
          enabled: true,
          triggered: true
        }
      ]
    })
    calendarEngine.ensureLoop()
    vi.advanceTimersByTime(1_000)
    expect(notifyUserMock).not.toHaveBeenCalled()
  })

  it('fires a due countdown exactly once', () => {
    setCalendarSettings({
      calendarCountdown: { id: 'cd1', title: 'Launch', targetTimestamp: NOW - 500 }
    })
    calendarEngine.ensureLoop()
    vi.advanceTimersByTime(300)
    expect(notifyUserMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Countdown Complete: Launch' })
    )
    vi.advanceTimersByTime(1_000)
    expect(notifyUserMock).toHaveBeenCalledTimes(1)
  })

  it('clearCountdown persists null and re-arms notifications', () => {
    setCalendarSettings({
      calendarCountdown: { id: 'cd1', title: 'Launch', targetTimestamp: NOW + 60_000 }
    })
    const updateSpy = vi.spyOn(useSettingStore.getState(), 'updateSetting')
    calendarEngine.resetCountdownNotification('cd1')
    calendarEngine.clearCountdown()
    expect(updateSpy).toHaveBeenCalledWith('calendarCountdown', null)
  })

  it('snoozeMinutes prepends a new enabled alarm', () => {
    const existing = {
      id: 'a0',
      title: 'Old',
      timeStr: '09:00:00 AM',
      timestamp: NOW + 3_600_000,
      enabled: true
    }
    setCalendarSettings({ calendarAlarms: [existing] })
    const updateSpy = vi.spyOn(useSettingStore.getState(), 'updateSetting')

    calendarEngine.snoozeMinutes(5)
    expect(updateSpy).toHaveBeenCalledWith('calendarAlarms', expect.any(Array))
    const savedAlarms = () =>
      useSettingStore.getState().settings.calendarAlarms as unknown as Array<
        Record<string, unknown>
      >
    const saved = savedAlarms()
    expect(saved).toHaveLength(2)
    expect(saved[0]).toMatchObject({
      title: 'Snoozed Reminder',
      timestamp: NOW + 5 * 60_000,
      enabled: true,
      triggered: false
    })
    expect(String(saved[0].id)).toMatch(/^alm_snooze_/)
    expect(saved[1].id).toBe('a0')

    calendarEngine.snoozeMinutes(1, 'Again')
    const second = savedAlarms()
    expect(second[0]).toMatchObject({ title: 'Again', timestamp: NOW + 60_000 })
    expect(second).toHaveLength(3)
  })
})
