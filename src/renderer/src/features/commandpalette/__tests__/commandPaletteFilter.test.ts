import { describe, it, expect } from 'vitest'
import { filterPaletteItems } from '../commandPaletteFilter'
import { indexNotes, type PaletteItem } from '../commandPaletteTypes'
import type { LuminaSettingDefinition } from '../utils/settingsRegistry'

const sampleNotes: PaletteItem[] = [
  { id: 'n1', title: 'Graph Guide', folderId: 'docs', code: 'All about knowledge graphs and PageRank.' },
  { id: 'n2', title: 'Meeting Notes', folderId: 'work', code: 'Discussed roadmap and launch milestones.' },
  { id: 'n3', title: 'Daily Journal', folderId: 'personal', code: 'Went for a morning run.' },
  { id: 'n4', title: 'API Design', folderId: 'work', code: 'Endpoints for sync and search.' },
  { id: 'n5', title: 'Release Checklist', folderId: 'docs', code: 'Run vitest before pushing.' },
  { id: 'n6', title: 'Extra Note', folderId: 'archive', code: 'Archived item.' }
]

const indexed = indexNotes(sampleNotes)

const sampleActionables: PaletteItem[] = [
  {
    id: 'cmd-graph',
    title: 'Toggle Graph View',
    titleLower: 'toggle graph view',
    matchType: 'command',
    searchStr: 'toggle graph view network visualization'
  },
  {
    id: 'cmd-theme',
    title: 'Switch Theme',
    titleLower: 'switch theme',
    matchType: 'command',
    searchStr: 'switch theme dark light appearance'
  }
]

describe('commandPaletteFilter', () => {
  it('returns first 5 notes when query is empty', () => {
    const res = filterPaletteItems({
      query: '',
      items: sampleNotes,
      indexedNotes: indexed,
      activePromptSetting: null,
      settings: {} as any
    })
    expect(res).toHaveLength(5)
    expect(res[0].id).toBe('n1')
  })

  it('ranks prefix matches above substring, folder, and multi-token matches', () => {
    const res = filterPaletteItems({
      query: 'graph',
      items: sampleNotes,
      indexedNotes: indexed,
      activePromptSetting: null,
      settings: {} as any
    })
    expect(res[0].id).toBe('n1')
    expect(res[0].score).toBe(320)
  })

  it('filters notes by folder and multi-token query', () => {
    const res = filterPaletteItems({
      query: 'work api',
      items: sampleNotes,
      indexedNotes: indexed,
      activePromptSetting: null,
      settings: {} as any
    })
    expect(res.some((r) => r.id === 'n4')).toBe(true)
  })

  it('returns tag and mention filter items for # and @ prefixes', () => {
    const tagRes = filterPaletteItems({
      query: '#proj',
      items: sampleNotes,
      indexedNotes: indexed,
      tags: ['project', 'daily'],
      mentions: ['alice'],
      activePromptSetting: null,
      settings: {} as any
    })
    expect(tagRes).toHaveLength(1)
    expect(tagRes[0]).toMatchObject({ matchType: 'tag', title: '#project', action: 'filter' })

    const mentionRes = filterPaletteItems({
      query: '@ali',
      items: sampleNotes,
      indexedNotes: indexed,
      tags: ['project'],
      mentions: ['alice', 'bob'],
      activePromptSetting: null,
      settings: {} as any
    })
    expect(mentionRes).toHaveLength(1)
    expect(mentionRes[0]).toMatchObject({ matchType: 'mention', title: '@alice', action: 'filter' })
  })

  it('falls back to bounded body snippet matching when titles do not match', () => {
    const res = filterPaletteItems({
      query: 'pagerank',
      items: sampleNotes,
      indexedNotes: indexed,
      activePromptSetting: null,
      settings: {} as any
    })
    expect(res).toHaveLength(1)
    expect(res[0].id).toBe('n1')
    expect(res[0].matchSnippet).toContain('PageRank')
  })

  it('filters command mode with > prefix only against actionables', () => {
    const allCmds = filterPaletteItems({
      query: '>',
      items: sampleNotes,
      indexedNotes: indexed,
      activePromptSetting: null,
      settings: {} as any,
      actionables: sampleActionables
    })
    expect(allCmds).toHaveLength(2)

    const themeCmd = filterPaletteItems({
      query: '>dark',
      items: sampleNotes,
      indexedNotes: indexed,
      activePromptSetting: null,
      settings: {} as any,
      actionables: sampleActionables
    })
    expect(themeCmd).toHaveLength(1)
    expect(themeCmd[0].id).toBe('cmd-theme')
  })

  it('lists enum options with current selection flagged', () => {
    const enumSetting = {
      id: 'theme',
      key: 'theme',
      title: 'Theme',
      category: 'Appearance',
      description: 'Color theme',
      keywords: ['theme', 'dark', 'light'],
      type: 'enum',
      options: [
        { label: 'Dark', value: 'dark' },
        { label: 'Light', value: 'light' }
      ],
      getValue: () => 'dark',
      setValue: async () => {}
    } as LuminaSettingDefinition

    const res = filterPaletteItems({
      query: '',
      items: sampleNotes,
      indexedNotes: indexed,
      activePromptSetting: enumSetting,
      settings: {} as any
    })
    expect(res).toHaveLength(2)
    expect(res.find((o) => o.value === 'dark')?.isSelectedOption).toBe(true)
    expect(res.find((o) => o.value === 'light')?.isSelectedOption).toBe(false)
  })

  it('validates custom numeric values and disables out-of-range inputs', () => {
    const numSetting = {
      id: 'fontSize',
      key: 'fontSize',
      title: 'Font Size',
      category: 'Editor',
      description: 'Editor font size',
      keywords: ['font', 'size'],
      type: 'number',
      min: 10,
      max: 24,
      step: 2,
      formatValue: (v: number) => `${v}px`,
      getValue: () => 14,
      setValue: async () => {}
    } as LuminaSettingDefinition

    const inRange = filterPaletteItems({
      query: '16',
      items: sampleNotes,
      indexedNotes: indexed,
      activePromptSetting: numSetting,
      settings: {} as any
    })
    expect(inRange[0]).toMatchObject({ value: 16, disabled: false })

    const outOfRange = filterPaletteItems({
      query: '99',
      items: sampleNotes,
      indexedNotes: indexed,
      activePromptSetting: numSetting,
      settings: {} as any
    })
    expect(outOfRange[0]).toMatchObject({ value: 99, disabled: true })
  })
})
