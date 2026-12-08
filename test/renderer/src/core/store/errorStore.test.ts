import { describe, it, expect, beforeEach } from 'vitest'
import {
  useErrorStore,
  sanitizeErrorPath,
  extractFileFromStack,
  formatErrorForCopy,
  formatAllErrorsForCopy,
  type AppErrorEntry
} from '../../../../../src/renderer/src/core/store/errorStore'

const entry = (overrides: Partial<AppErrorEntry> = {}): AppErrorEntry => ({
  id: 'ERR-TEST',
  name: 'TypeError',
  message: 'boom',
  fileName: 'src/a.ts:1:1',
  stack: '',
  componentStack: '',
  source: 'Runtime',
  timestamp: Date.parse('2026-01-15T12:00:00.000Z'),
  unread: true,
  count: 1,
  ...overrides
})

describe('sanitizeErrorPath', () => {
  it('returns an empty string for empty input', () => {
    expect(sanitizeErrorPath('')).toBe('')
  })

  it('redacts the username from Windows paths', () => {
    expect(sanitizeErrorPath('C:\\Users\\Saboor\\project\\a.ts')).toBe(
      'C:\\Users\\<user>\\project\\a.ts'
    )
  })

  it('redacts the username from macOS and Linux paths', () => {
    expect(sanitizeErrorPath('/Users/alice/project/a.ts')).toBe('/Users/<user>/project/a.ts')
    expect(sanitizeErrorPath('/home/bob/project/a.ts')).toBe('/Users/<user>/project/a.ts')
  })

  it('leaves unrelated paths untouched', () => {
    expect(sanitizeErrorPath('src/renderer/App.tsx')).toBe('src/renderer/App.tsx')
    expect(sanitizeErrorPath('D:\\work\\project\\a.ts')).toBe('D:\\work\\project\\a.ts')
  })
})

describe('extractFileFromStack', () => {
  it('prefers an explicit fallback file and strips the URL origin', () => {
    expect(extractFileFromStack('stack', 'https://example.com/src/a.ts:3:7')).toBe('src/a.ts:3:7')
    expect(extractFileFromStack(undefined, 'src/b.ts:1:2')).toBe('src/b.ts:1:2')
  })

  it('extracts parenthesised locations from stack frames', () => {
    const stack = 'Error: boom\n    at fn (B:/proj/a.ts:10:5)\n    at other (/x/y.ts:1:1)'
    expect(extractFileFromStack(stack)).toBe('B:/proj/a.ts:10:5')
  })

  it('extracts bare "at <path>" locations', () => {
    expect(extractFileFromStack('Error\nat /proj/a.ts:3:7')).toBe('/proj/a.ts:3:7')
  })

  it('skips anonymous frames', () => {
    const stack = 'Error\nat fn (<anonymous>:1:1)\nat real (/proj/a.ts:2:2)'
    expect(extractFileFromStack(stack)).toBe('/proj/a.ts:2:2')
  })

  it('falls back to "Unknown file" when nothing matches', () => {
    expect(extractFileFromStack()).toBe('Unknown file')
    expect(extractFileFromStack('no locations here')).toBe('Unknown file')
    expect(extractFileFromStack('')).toBe('Unknown file')
  })
})

describe('formatErrorForCopy', () => {
  it('formats the core fields without a count line for single occurrences', () => {
    const text = formatErrorForCopy(entry())
    expect(text).toContain('TypeError: boom')
    expect(text).toContain('File   : src/a.ts:1:1')
    expect(text).toContain('Source : Runtime')
    expect(text).toContain('Time   : 2026-01-15T12:00:00.000Z')
    expect(text).not.toContain('Count')
    expect(text).not.toContain('Stack Trace')
  })

  it('includes the count and stacks when present', () => {
    const text = formatErrorForCopy(
      entry({ count: 3, stack: 'STACK', componentStack: 'COMPONENT' })
    )
    expect(text).toContain('Count  : 3')
    expect(text).toContain('Stack Trace:\nSTACK')
    expect(text).toContain('Component Stack:\nCOMPONENT')
  })
})

describe('formatAllErrorsForCopy', () => {
  it('numbers entries and separates them with a blank line', () => {
    const text = formatAllErrorsForCopy([entry({ message: 'one' }), entry({ message: 'two' })])
    expect(text).toContain('--- Error #1 ---\nTypeError: one')
    expect(text).toContain('--- Error #2 ---\nTypeError: two')
    expect(text).toContain('\n\n--- Error #2 ---')
  })

  it('returns an empty string for no entries', () => {
    expect(formatAllErrorsForCopy([])).toBe('')
  })
})

describe('useErrorStore', () => {
  beforeEach(() => {
    useErrorStore.getState().clearErrors()
  })

  it('reports an error with defaults applied', () => {
    const reported = useErrorStore.getState().reportError({ message: 'kaboom' })
    expect(reported.name).toBe('Error')
    expect(reported.source).toBe('App')
    expect(reported.unread).toBe(true)
    expect(reported.count).toBe(1)
    expect(reported.id).toMatch(/^ERR-/)
    const state = useErrorStore.getState()
    expect(state.errors).toHaveLength(1)
    expect(state.errors[0].id).toBe(reported.id)
    expect(state.lastErrorAt).toBe(reported.timestamp)
    expect(state.lastErrorAt).toBeGreaterThan(0)
  })

  it('collapses consecutive duplicates into one entry with an incremented count', () => {
    const store = useErrorStore.getState()
    store.reportError({ name: 'TypeError', message: 'same', fileName: 'a.ts:1:1' })
    store.reportError({ name: 'RangeError', message: 'different' })
    store.reportError({ name: 'TypeError', message: 'same', fileName: 'a.ts:1:1' })
    const { errors } = useErrorStore.getState()
    expect(errors).toHaveLength(2)
    // duplicate is moved to the front
    expect(errors[0].message).toBe('same')
    expect(errors[0].count).toBe(2)
    expect(errors[1].message).toBe('different')
  })

  it('does not collapse errors that differ in file', () => {
    const store = useErrorStore.getState()
    store.reportError({ message: 'same', fileName: 'a.ts:1:1' })
    store.reportError({ message: 'same', fileName: 'b.ts:2:2' })
    expect(useErrorStore.getState().errors).toHaveLength(2)
  })

  it('caps stored errors at 50, dropping the oldest', () => {
    const store = useErrorStore.getState()
    for (let i = 0; i < 55; i++) {
      store.reportError({ message: `error-${i}` })
    }
    const { errors } = useErrorStore.getState()
    expect(errors).toHaveLength(50)
    expect(errors[0].message).toBe('error-54')
    expect(errors[errors.length - 1].message).toBe('error-5')
  })

  it('marks all errors as read without changing order', () => {
    const store = useErrorStore.getState()
    store.reportError({ message: 'one' })
    store.reportError({ message: 'two' })
    store.markAllRead()
    const { errors } = useErrorStore.getState()
    expect(errors.map((e) => e.message)).toEqual(['two', 'one'])
    expect(errors.every((e) => e.unread === false)).toBe(true)
  })

  it('removes a single error by id', () => {
    const store = useErrorStore.getState()
    const first = store.reportError({ message: 'one' })
    store.reportError({ message: 'two' })
    store.removeError(first.id)
    expect(useErrorStore.getState().errors.map((e) => e.message)).toEqual(['two'])
    store.removeError('does-not-exist')
    expect(useErrorStore.getState().errors).toHaveLength(1)
  })

  it('clears all errors and resets lastErrorAt', () => {
    const store = useErrorStore.getState()
    store.reportError({ message: 'one' })
    store.clearErrors()
    expect(useErrorStore.getState().errors).toEqual([])
    expect(useErrorStore.getState().lastErrorAt).toBe(0)
  })

  it('sanitizes paths embedded in reported stacks', () => {
    useErrorStore
      .getState()
      .reportError({ message: 'x', stack: 'at fn (/Users/alice/proj/a.ts:1:1)' })
    expect(useErrorStore.getState().errors[0].stack).toBe('at fn (/Users/<user>/proj/a.ts:1:1)')
  })
})
