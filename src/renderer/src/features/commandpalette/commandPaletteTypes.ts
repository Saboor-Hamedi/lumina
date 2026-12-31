/**
 * commandPaletteTypes.ts
 *
 * Shared types, static pre-indexed registries, and note indexing helpers
 * for the universal Command Palette.
 */
import type { FuzzyMatchRange } from '../../core/utils/fuzzyScorer'
import { COMMANDS_REGISTRY, type LuminaCommand } from './utils/commandsRegistry'
import { SETTINGS_REGISTRY, type LuminaSettingDefinition } from './utils/settingsRegistry'

export interface PaletteItem {
  id?: string
  title?: string
  matchType?:
    | 'command'
    | 'setting'
    | 'setting-option'
    | 'action'
    | 'folder'
    | 'tag'
    | 'mention'
    | 'semantic'
    | string
  action?: string
  tab?: string
  shortcut?: string
  score?: number
  value?: any
  folderId?: string
  folderPath?: string
  matchSnippet?: string
  matchRanges?: FuzzyMatchRange[]
  language?: string
  type?: string
  relativePath?: string
  fileName?: string
  code?: string
  category?: string
  description?: string
  command?: LuminaCommand
  settingDef?: LuminaSettingDefinition
  currentValue?: any
  searchStr?: string
  isSelectedOption?: boolean
  disabled?: boolean
  [key: string]: any
}

export interface IndexedNote {
  item: PaletteItem
  titleRaw: string
  titleLower: string
  folderLower: string
  combinedLower: string
  bodyRaw: string
  bodyLower: string
}

export const MAX_VISIBLE_PALETTE_ROWS = 45
const MAX_INDEXED_BODY_CHARS = 4000

// Pre-index commands once outside components for 0ms lookup overhead
export const STATIC_COMMAND_ITEMS: PaletteItem[] = COMMANDS_REGISTRY.map((cmd) => ({
  id: `cmd-${cmd.id}`,
  title: cmd.title,
  titleLower: cmd.title.toLowerCase(),
  category: cmd.category,
  shortcut: cmd.shortcut,
  matchType: 'command',
  command: cmd,
  description: cmd.keywords?.join(', '),
  searchStr: `${cmd.title} ${cmd.category} ${cmd.keywords?.join(' ') || ''}`.toLowerCase()
}))

// Pre-index settings definitions once outside components
export const STATIC_SETTING_ITEMS: PaletteItem[] = SETTINGS_REGISTRY.map((setDef) => ({
  id: `setting-${setDef.id}`,
  title: setDef.title,
  titleLower: setDef.title.toLowerCase(),
  category: `Setting: ${setDef.category}`,
  matchType: 'setting',
  settingDef: setDef,
  description: setDef.description,
  searchStr: `${setDef.title} ${setDef.category} ${setDef.description} ${setDef.keywords?.join(' ') || ''}`.toLowerCase()
}))

export const STATIC_ALL_ACTIONABLES: PaletteItem[] = [
  ...STATIC_SETTING_ITEMS,
  ...STATIC_COMMAND_ITEMS
]

/**
 * Pre-indexes note titles, folders, combined search strings, and bounded body text
 * once per items change for 0ms per-keystroke matching.
 */
export function indexNotes(items: PaletteItem[]): IndexedNote[] {
  return items.map((item) => {
    const titleRaw = item.title || item.fileName || ''
    const titleLower = titleRaw.toLowerCase()
    const folderLower = (item.folderId || item.relativePath || '').toLowerCase()
    const rawBody = typeof item.code === 'string'
      ? item.code
      : typeof item.content === 'string'
        ? item.content
        : ''
    const bodyRaw = rawBody.length > MAX_INDEXED_BODY_CHARS ? rawBody.slice(0, MAX_INDEXED_BODY_CHARS) : rawBody
    return {
      item,
      titleRaw,
      titleLower,
      folderLower,
      combinedLower: folderLower ? `${folderLower}/${titleLower}` : titleLower,
      bodyRaw,
      bodyLower: bodyRaw ? bodyRaw.toLowerCase() : ''
    }
  })
}
