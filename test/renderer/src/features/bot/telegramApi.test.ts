import { describe, expect, it, vi } from 'vitest'
import {
  isSenderAllowed,
  parseAllowedUserIds,
  splitMessageForTelegram,
  telegramGetMe,
  telegramSendMessage
} from '../../../../../src/renderer/src/features/bot/telegramApi'

describe('Telegram bot API helpers', () => {
  it('parses and enforces allowed Telegram user IDs', () => {
    expect(parseAllowedUserIds('123, 456;789').size).toBe(3)
    expect(isSenderAllowed(123, '123, 456')).toBe(true)
    expect(isSenderAllowed(999, '123, 456')).toBe(false)
    expect(isSenderAllowed(undefined, '123')).toBe(false)
    // Empty allowlist permits all users
    expect(isSenderAllowed(999, '')).toBe(true)
  })

  it('splits long messages safely on newline boundaries', () => {
    expect(splitMessageForTelegram('hello')).toEqual(['hello'])
    expect(splitMessageForTelegram('   ')).toEqual([])

    const long = `${'a'.repeat(30)}\n${'b'.repeat(30)}`
    const parts = splitMessageForTelegram(long, 40)
    expect(parts.length).toBe(2)
    expect(parts[0]).toBe('a'.repeat(30))
    expect(parts[1]).toBe('b'.repeat(30))
  })

  it('calls Telegram getMe and sendMessage with clean payloads', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      json: async () => ({ ok: true, result: { id: 1, username: 'lumina_test_bot' } })
    })

    const me = await telegramGetMe('  123:ABC  ', undefined, fetchMock)
    expect(me.ok).toBe(true)
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.telegram.org/bot123:ABC/getMe',
      expect.objectContaining({ method: 'GET' })
    )

    await telegramSendMessage('123:ABC', 42, '**Hi** Lumina', undefined, fetchMock)
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.telegram.org/bot123:ABC/sendMessage',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ chat_id: 42, text: '<b>Hi</b> Lumina', parse_mode: 'HTML' })
      })
    )
  })
})
