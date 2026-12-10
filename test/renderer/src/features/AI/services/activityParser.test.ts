import { describe, it, expect } from 'vitest'
import {
  parseActivityItems,
  buildActivityTree,
  type ActivityItem
} from '../../../../../../src/renderer/src/features/AI/services/activityParser'

describe('parseActivityItems', () => {
  it('returns [] for empty or missing content', () => {
    expect(parseActivityItems()).toEqual([])
    expect(parseActivityItems('')).toEqual([])
    expect(parseActivityItems('   \n\n  ')).toEqual([])
  })

  it('skips memory-related lines', () => {
    const items = parseActivityItems(
      'Saved to memory: user preference for dark mode\n🧠 Remembered that fact\nCreated [[Alpha]]'
    )
    expect(items.map((i) => i.target)).toEqual(['Alpha'])
  })

  it('parses created files with folder and word/char counts', () => {
    const items = parseActivityItems('Created file [[Alpha]] in folder `Docs` (+12 words, 340 chars)')
    expect(items).toEqual([
      {
        type: 'file',
        target: 'Alpha',
        folder: 'Docs',
        action: 'create',
        added: 12,
        removed: 0,
        chars: 340,
        isActive: false
      }
    ])
  })

  it('parses diff stats (+added, -removed) and deletion-only stats', () => {
    const updated = parseActivityItems('Updated [[Beta]] (+5, -2)')
    expect(updated[0]).toMatchObject({ action: 'update', added: 5, removed: 2, target: 'Beta' })

    const deleted = parseActivityItems('Deleted [[Gamma]] (-3)')
    expect(deleted[0]).toMatchObject({ action: 'delete', removed: 3, added: 0, target: 'Gamma' })
  })

  it('marks in-progress streaming lines as active', () => {
    const drafting = parseActivityItems('📝 *Drafting [[Delta]] in folder `Work`')
    expect(drafting).toEqual([
      { type: 'file', target: 'Delta', folder: 'Work', action: 'create', isActive: true }
    ])

    const creatingFolder = parseActivityItems('*Creating folder [[Archive]]')
    expect(creatingFolder).toEqual([
      { type: 'folder', target: 'Archive', action: 'create', isActive: true }
    ])

    const updating = parseActivityItems('✏️ *Updating [[Epsilon]]')
    expect(updating).toEqual([{ type: 'file', target: 'Epsilon', action: 'update', isActive: true }])

    const reading = parseActivityItems('📄 *Reading [[Zeta]]')
    expect(reading).toEqual([{ type: 'file', target: 'Zeta', action: 'read', isActive: true }])
  })

  it('parses completed folder operations', () => {
    expect(parseActivityItems('Created folder [[Archive]]')[0]).toMatchObject({
      type: 'folder',
      action: 'create',
      isActive: false
    })
    expect(parseActivityItems('Deleted folder [[Archive]]')[0]).toMatchObject({
      type: 'folder',
      action: 'delete'
    })
    expect(parseActivityItems('Renamed folder [[Archive]]')[0]).toMatchObject({
      type: 'folder',
      action: 'rename'
    })
    expect(parseActivityItems('Moved folder [[Archive]]')[0]).toMatchObject({
      type: 'folder',
      action: 'move'
    })
  })

  it('parses renamed and moved files, capturing the destination folder', () => {
    expect(parseActivityItems('Renamed [[Old]] to [[New]]')[0]).toMatchObject({
      type: 'file',
      action: 'rename',
      target: 'Old'
    })
    expect(parseActivityItems('Moved [[Report]] to folder `Docs`')[0]).toMatchObject({
      type: 'file',
      action: 'move',
      target: 'Report',
      folder: 'Docs'
    })
  })

  it('treats "appended to" and "cleared" as updates', () => {
    expect(parseActivityItems('Appended to [[Log]] (+4 words)')[0]).toMatchObject({
      action: 'update',
      added: 4
    })
    expect(parseActivityItems('Cleared [[Scratch]]')[0]).toMatchObject({ action: 'update' })
  })

  it('extracts targets from quotes and bold markers too', () => {
    expect(parseActivityItems('Created note `Quoted`')[0]?.target).toBe('Quoted')
    expect(parseActivityItems('Created **Bolded**')[0]?.target).toBe('Bolded')
  })

  it('ignores action lines without an extractable target', () => {
    expect(
      parseActivityItems('Created a bunch of files\nUpdated everything successfully')
    ).toEqual([])
  })

  it('de-duplicates repeated completed lines', () => {
    const items = parseActivityItems('Created [[Alpha]]\nCreated [[Alpha]]')
    expect(items).toHaveLength(1)
  })

  it('drops the in-progress variant when a completed item for the same target exists', () => {
    const items = parseActivityItems('*Drafting [[Alpha]]\nCreated [[Alpha]]')
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ action: 'create', isActive: false })
  })

  it('keeps an in-progress item when there is no completed counterpart', () => {
    const items = parseActivityItems('*Drafting [[Alpha]]')
    expect(items).toHaveLength(1)
    expect(items[0].isActive).toBe(true)
  })
})

describe('buildActivityTree', () => {
  const file = (target: string, folder?: string): ActivityItem => ({
    type: 'file',
    target,
    folder: folder ?? null,
    action: 'create',
    isActive: false
  })

  it('returns empty groups for no items', () => {
    expect(buildActivityTree([])).toEqual({ folderGroups: [], rootItems: [] })
  })

  it('places folderless files in rootItems', () => {
    const tree = buildActivityTree([file('A'), file('B')])
    expect(tree.folderGroups).toEqual([])
    expect(tree.rootItems.map((i) => i.target)).toEqual(['A', 'B'])
  })

  it('groups files under their folder with a synthesized reference folder', () => {
    const tree = buildActivityTree([file('A', 'Docs'), file('B', 'Docs'), file('C')])
    expect(tree.folderGroups).toHaveLength(1)
    expect(tree.folderGroups[0].folder).toMatchObject({
      type: 'folder',
      target: 'Docs',
      action: 'reference'
    })
    expect(tree.folderGroups[0].children.map((i) => i.target)).toEqual(['A', 'B'])
    expect(tree.rootItems.map((i) => i.target)).toEqual(['C'])
  })

  it('uses an explicit folder item as the group folder (latest wins)', () => {
    const folderItem: ActivityItem = { type: 'folder', target: 'Docs', action: 'create' }
    const folderItem2: ActivityItem = { type: 'folder', target: 'Docs', action: 'delete' }
    const tree = buildActivityTree([folderItem, file('A', 'Docs'), folderItem2])
    expect(tree.folderGroups).toHaveLength(1)
    expect(tree.folderGroups[0].folder.action).toBe('delete')
    expect(tree.folderGroups[0].children.map((i) => i.target)).toEqual(['A'])
    // folder items themselves never appear as children/root items
    expect(tree.rootItems).toEqual([])
  })

  it('keeps separate groups per folder in first-seen order', () => {
    const tree = buildActivityTree([file('A', 'One'), file('B', 'Two'), file('C', 'One')])
    expect(tree.folderGroups.map((g) => g.folder.target)).toEqual(['One', 'Two'])
    expect(tree.folderGroups[0].children.map((i) => i.target)).toEqual(['A', 'C'])
  })
})
