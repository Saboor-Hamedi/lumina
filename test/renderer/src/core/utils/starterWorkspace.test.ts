import { describe, it, expect, vi } from 'vitest'
import {
  STARTER_NOTES,
  populateStarterWorkspace,
  populateStarterVault,
  type StarterNotePayload
} from '../../../../../src/renderer/src/features/Layout/utils/starterWorkspace'

describe('STARTER_NOTES', () => {
  it('contains at least one starter note', () => {
    expect(STARTER_NOTES.length).toBeGreaterThan(0)
  })

  it('gives every starter note a unique id, title and fileName', () => {
    const ids = STARTER_NOTES.map((n) => n.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const note of STARTER_NOTES) {
      expect(note.id).toBeTruthy()
      expect(note.title).toBeTruthy()
      expect(note.fileName).toBeTruthy()
      expect(typeof note.code).toBe('string')
    }
  })
})

describe('populateStarterWorkspace', () => {
  it('returns an empty array when no writer is provided', async () => {
    await expect(populateStarterWorkspace(null)).resolves.toEqual([])
    await expect(populateStarterWorkspace(undefined)).resolves.toEqual([])
  })

  it('writes every starter note exactly once, in order', async () => {
    const writer = vi.fn(async (note: { id: string }) => ({ savedId: note.id }))
    const result = await populateStarterWorkspace(writer)

    expect(writer).toHaveBeenCalledTimes(STARTER_NOTES.length)
    expect(writer.mock.calls.map(([note]) => note.id)).toEqual(STARTER_NOTES.map((n) => n.id))
    expect(result).toEqual(STARTER_NOTES.map((n) => ({ savedId: n.id })))
  })

  it('passes a full payload (including a numeric timestamp) to the writer', async () => {
    const writer = vi.fn((_note: StarterNotePayload) => null)
    await populateStarterWorkspace(writer)

    const first = writer.mock.calls[0]?.[0]
    if (!first) throw new Error('writer was not called')
    expect(first).toMatchObject({
      id: STARTER_NOTES[0].id,
      title: STARTER_NOTES[0].title,
      fileName: STARTER_NOTES[0].fileName,
      code: STARTER_NOTES[0].code
    })
    expect(typeof first.timestamp).toBe('number')
    expect(first.timestamp).toBeGreaterThan(0)
  })

  it('falls back to the starter note when the writer returns nothing', async () => {
    const writer = vi.fn(() => null)
    const result = await populateStarterWorkspace(writer)
    expect(result).toEqual(STARTER_NOTES)
  })

  it('exposes populateStarterVault as the same function', () => {
    expect(populateStarterVault).toBe(populateStarterWorkspace)
  })
})
