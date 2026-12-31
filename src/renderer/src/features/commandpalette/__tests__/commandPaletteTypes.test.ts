import { describe, it, expect } from 'vitest'
import {
  indexNotes,
  MAX_VISIBLE_PALETTE_ROWS,
  STATIC_ALL_ACTIONABLES,
  STATIC_COMMAND_ITEMS,
  STATIC_SETTING_ITEMS
} from '../commandPaletteTypes'

describe('commandPaletteTypes', () => {
  it('pre-indexes static command and setting registries', () => {
    expect(MAX_VISIBLE_PALETTE_ROWS).toBeGreaterThan(0)
    expect(STATIC_COMMAND_ITEMS.length).toBeGreaterThan(0)
    expect(STATIC_SETTING_ITEMS.length).toBeGreaterThan(0)
    expect(STATIC_ALL_ACTIONABLES.length).toBe(
      STATIC_SETTING_ITEMS.length + STATIC_COMMAND_ITEMS.length
    )

    for (const cmd of STATIC_COMMAND_ITEMS) {
      expect(cmd.matchType).toBe('command')
      expect(cmd.id?.startsWith('cmd-')).toBe(true)
      expect(cmd.searchStr).toBeTruthy()
    }

    for (const setting of STATIC_SETTING_ITEMS) {
      expect(setting.matchType).toBe('setting')
      expect(setting.id?.startsWith('setting-')).toBe(true)
      expect(setting.searchStr).toBeTruthy()
    }
  })

  it('indexes notes with lowercase title, folder, and combined paths', () => {
    const indexed = indexNotes([
      { id: '1', title: 'Architecture', folderId: 'Docs' },
      { id: '2', fileName: 'readme.md' },
      { id: '3', title: 'Notes', relativePath: 'Daily/2026' }
    ])

    expect(indexed).toHaveLength(3)
    expect(indexed[0]).toMatchObject({
      titleRaw: 'Architecture',
      titleLower: 'architecture',
      folderLower: 'docs',
      combinedLower: 'docs/architecture'
    })
    expect(indexed[1]).toMatchObject({
      titleRaw: 'readme.md',
      titleLower: 'readme.md',
      folderLower: '',
      combinedLower: 'readme.md'
    })
    expect(indexed[2]).toMatchObject({
      titleRaw: 'Notes',
      folderLower: 'daily/2026',
      combinedLower: 'daily/2026/notes'
    })
  })
})
