import { beforeEach, describe, expect, it } from 'vitest'
import {
  buildAttachmentActionKeyboard,
  buildNoteActionKeyboard,
  clearQuickActionRegistry,
  decodeQuickAction,
  encodeQuickAction
} from '../../../../../src/renderer/src/features/bot/botActions'

describe('botActions', () => {
  beforeEach(() => {
    clearQuickActionRegistry()
  })

  it('encodes and decodes quick action callback data under Telegram 64-byte limit', () => {
    const data = encodeQuickAction('read', {
      kind: 'note',
      id: 'very-long-note-identifier-1234567890-abcdefghijklmnopqrstuvwxyz',
      title: 'Architecture Diagram for Very Large Distributed System',
      isCanvas: true
    })
    expect(data.length).toBeLessThan(64)
    const decoded = decodeQuickAction(data)
    expect(decoded?.action).toBe('read')
    expect(decoded?.target.isCanvas).toBe(true)
  })

  it('builds single-note keyboard with Preview for canvas or mermaid notes', () => {
    const kb = buildNoteActionKeyboard([
      { id: '1', title: 'Flow', isCanvas: true }
    ])
    const labels = kb?.inline_keyboard[0].map((b) => b.text)
    expect(labels).toEqual(['Read', 'Preview', 'Open', 'Delete'])
  })

  it('omits Preview button for plain markdown notes', () => {
    const kb = buildNoteActionKeyboard([
      { id: '2', title: 'Plain Note', isCanvas: false, hasMermaid: false }
    ])
    const labels = kb?.inline_keyboard[0].map((b) => b.text)
    expect(labels).toEqual(['Read', 'Open', 'Delete'])
  })

  it('caps multi-note search keyboards to 5 rows', () => {
    const items = Array.from({ length: 8 }, (_, i) => ({
      id: `id-${i}`,
      title: `Note ${i}`
    }))
    const kb = buildNoteActionKeyboard(items)
    expect(kb?.inline_keyboard.length).toBe(5)
  })

  it('creates attachment quick-note keyboard', () => {
    const kb = buildAttachmentActionKeyboard('.lumina/assets/report.pdf', 'report.pdf', 'document')
    expect(kb.inline_keyboard).toHaveLength(1)
    const decoded = decodeQuickAction(kb.inline_keyboard[0][0].callback_data)
    expect(decoded?.action).toBe('note_att')
    expect(decoded?.target.relPath).toBe('.lumina/assets/report.pdf')
  })
})
