/**
 * commandPaletteFilter.ts
 *
 * Pure filtering, ranking, and option-picker engine for CommandPalette.
 * Decoupled from React so every search mode can be unit-tested directly.
 */
import { scoreFuzzy } from '../../core/utils/fuzzyScorer'
import type { Settings as AppSettings } from '../../core/store/SettingStore'
import type { LuminaSettingDefinition } from './utils/settingsRegistry'
import {
  MAX_VISIBLE_PALETTE_ROWS,
  STATIC_ALL_ACTIONABLES,
  type IndexedNote,
  type PaletteItem
} from './commandPaletteTypes'

export interface FilterPaletteParams {
  query: string
  items: PaletteItem[]
  indexedNotes: IndexedNote[]
  tags?: string[]
  mentions?: string[]
  activePromptSetting: LuminaSettingDefinition | null
  settings: AppSettings
  actionables?: PaletteItem[]
}

function buildSettingOptionItems(
  setting: LuminaSettingDefinition,
  query: string,
  settings: AppSettings
): PaletteItem[] {
  const currentVal = setting.getValue(settings)

  if (setting.type === 'enum' && setting.options) {
    const searchLower = query.toLowerCase().trim()
    return setting.options
      .filter((opt) => !searchLower || opt.label.toLowerCase().includes(searchLower))
      .map((opt) => ({
        id: `opt-${opt.value}`,
        title: opt.label,
        matchType: 'setting-option',
        value: opt.value,
        isSelectedOption: opt.value === currentVal,
        description: opt.description || (opt.value === currentVal ? 'Current selection' : undefined)
      }))
  }

  if (setting.type === 'number') {
    const min = setting.min ?? 0
    const max = setting.max ?? 100
    const step = setting.step ?? 1
    const results: PaletteItem[] = []
    const trimmed = query.trim()

    if (trimmed !== '') {
      const parsed = parseFloat(trimmed)
      if (!Number.isNaN(parsed)) {
        const inRange = parsed >= min && parsed <= max
        results.push({
          id: `custom-val-${parsed}`,
          title: inRange
            ? `Set ${setting.title} to ${setting.formatValue ? setting.formatValue(parsed) : parsed}`
            : `Value ${parsed} is out of range (${min} - ${max})`,
          matchType: 'setting-option',
          value: parsed,
          disabled: !inRange,
          description: inRange ? 'Press Enter to apply this value' : `Allowed range: ${min} to ${max}`
        })
      }
    }

    const presets: number[] = []
    if (setting.key === 'windowOpacity') {
      for (let v = 100; v >= 20; v -= 10) presets.push(v)
    } else {
      const range = max - min
      const stepDiv = Math.max(step, range > 50 ? 10 : range > 20 ? 5 : step)
      for (let v = max; v >= min; v -= stepDiv) {
        presets.push(Math.round(v * 100) / 100)
      }
      if (!presets.includes(min)) presets.push(min)
    }

    for (const val of presets) {
      const formatted = setting.formatValue ? setting.formatValue(val) : String(val)
      const isSelected = val === currentVal
      if (
        !trimmed ||
        formatted.toLowerCase().includes(trimmed.toLowerCase()) ||
        String(val).includes(trimmed)
      ) {
        results.push({
          id: `preset-${val}`,
          title: formatted,
          matchType: 'setting-option',
          value: val,
          isSelectedOption: isSelected,
          description: isSelected ? 'Current value' : undefined
        })
      }
    }

    return results
  }

  return []
}

function filterCommandMode(cleanQ: string, actionables: PaletteItem[]): PaletteItem[] {
  if (!cleanQ) {
    return actionables.slice(0, MAX_VISIBLE_PALETTE_ROWS)
  }

  const matches: PaletteItem[] = []
  const fallbackFuzzy: PaletteItem[] = []
  const cmdTokens = cleanQ.includes(' ') ? cleanQ.split(/\s+/).filter(Boolean) : null

  for (let i = 0; i < actionables.length; i++) {
    const item = actionables[i]
    const tLower = (item.titleLower as string) || (item.title || '').toLowerCase()
    if (tLower.startsWith(cleanQ)) {
      matches.push({ ...item, score: 320 })
    } else if (tLower.includes(cleanQ)) {
      matches.push({ ...item, score: 220 })
    } else if (item.searchStr && item.searchStr.includes(cleanQ)) {
      matches.push({ ...item, score: 120 })
    } else if (item.searchStr && cmdTokens && cmdTokens.every((tok) => item.searchStr!.includes(tok))) {
      matches.push({ ...item, score: 105 })
    } else {
      fallbackFuzzy.push(item)
    }
  }

  if (matches.length < 8) {
    for (let i = 0; i < fallbackFuzzy.length; i++) {
      const item = fallbackFuzzy[i]
      const res = scoreFuzzy(item.title || '', cleanQ)
      if (res) {
        matches.push({ ...item, score: res.score, matchRanges: res.ranges })
      }
    }
  }

  return matches
    .sort((a, b) => (b.score || 0) - (a.score || 0))
    .slice(0, MAX_VISIBLE_PALETTE_ROWS)
}

/**
 * Filters and scores items for setting-option picker, command mode (`>`),
 * or notes/tags/mentions search mode.
 */
export function filterPaletteItems({
  query,
  items,
  indexedNotes,
  tags,
  mentions,
  activePromptSetting,
  settings,
  actionables = STATIC_ALL_ACTIONABLES
}: FilterPaletteParams): PaletteItem[] {
  if (activePromptSetting) {
    return buildSettingOptionItems(activePromptSetting, query, settings)
  }

  const rawLower = query.toLowerCase().trim()
  const isCommandMode = rawLower.startsWith('>')
  const cleanQ = isCommandMode ? rawLower.slice(1).trim() : rawLower

  if (isCommandMode) {
    return filterCommandMode(cleanQ, actionables)
  }

  if (!cleanQ) {
    return items.slice(0, 5)
  }

  const matches: PaletteItem[] = []
  const queryTokens = cleanQ.includes(' ') ? cleanQ.split(/\s+/).filter(Boolean) : null

  for (let i = 0; i < indexedNotes.length; i++) {
    const { item, titleLower, folderLower, combinedLower } = indexedNotes[i]
    if (titleLower.startsWith(cleanQ)) {
      matches.push({ ...item, score: 320 })
    } else if (titleLower.includes(cleanQ)) {
      matches.push({ ...item, score: 220 })
    } else if (folderLower && folderLower.includes(cleanQ)) {
      matches.push({ ...item, score: 160 })
    } else if (queryTokens && queryTokens.every((tok) => combinedLower.includes(tok))) {
      matches.push({ ...item, score: 140 })
    }
  }

  if (rawLower.startsWith('#')) {
    const tq = rawLower.slice(1)
    for (const t of tags || []) {
      if (t.toLowerCase().includes(tq)) {
        matches.push({
          id: `tag-${t}`,
          title: `#${t}`,
          matchType: 'tag',
          action: 'filter',
          value: `#${t}`,
          score: 250
        })
      }
    }
  }

  if (rawLower.startsWith('@')) {
    const mq = rawLower.slice(1)
    for (const m of mentions || []) {
      if (m.toLowerCase().includes(mq)) {
        matches.push({
          id: `mention-${m}`,
          title: `@${m}`,
          matchType: 'mention',
          action: 'filter',
          value: `@${m}`,
          score: 250
        })
      }
    }
  }

  if (matches.length > 0) {
    return matches.sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 40)
  }

  // Fallback fuzzy + bounded note body snippet search
  const bodyScanLimit = Math.min(indexedNotes.length, 150)
  for (let i = 0; i < indexedNotes.length; i++) {
    const { item, titleRaw } = indexedNotes[i]
    const res = scoreFuzzy(titleRaw, cleanQ)
    if (res) {
      matches.push({ ...item, score: res.score, matchRanges: res.ranges })
    } else if (cleanQ.length >= 2 && i < bodyScanLimit && matches.length < 25) {
      const body = item.code || item.content || ''
      const idx = body ? body.toLowerCase().indexOf(cleanQ) : -1
      if (idx !== -1) {
        const start = Math.max(0, idx - 24)
        const end = Math.min(body.length, idx + cleanQ.length + 42)
        const snippet = `${start > 0 ? '…' : ''}${body.slice(start, end).replace(/\s+/g, ' ').trim()}${end < body.length ? '…' : ''}`
        matches.push({ ...item, score: 60, matchSnippet: snippet })
      }
    }
  }

  return matches.sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 40)
}
