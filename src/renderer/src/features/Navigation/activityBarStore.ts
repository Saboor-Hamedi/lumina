/**
 * activityBarStore.ts
 *
 * Persisted layout & pointer-drag state for Lumina's Left & Right Activity Bars.
 * Allows reordering icons within a rail or dragging any icon across Left ↔ Right
 * with a live insertion placeholder and floating drag ghost.
 */

import { create } from 'zustand'
import { useSettingsStore } from '../../core/store/SettingStore'

export type ActivityBarItemId =
  | 'search'
  | 'explorer'
  | 'daily'
  | 'browser'
  | 'terminal'
  | 'theme'
  | 'backdrop'
  | 'recorder'
  | 'docs'
  | 'mail'
  | 'settings'
  | 'details'
  | 'outline'
  | 'backlinks'
  | 'graph'
  | 'canvas'

export type ActivityBarZone = 'left-top' | 'left-bottom' | 'right-top' | 'right-bottom'

export interface ActivityBarLayout {
  'left-top': ActivityBarItemId[]
  'left-bottom': ActivityBarItemId[]
  'right-top': ActivityBarItemId[]
  'right-bottom': ActivityBarItemId[]
}

export type ActivityDropTarget =
  | {
      mode: 'swap'
      zone: ActivityBarZone
      targetId: ActivityBarItemId
    }
  | {
      mode: 'insert'
      zone: ActivityBarZone
      index: number
    }

export const ALL_ACTIVITY_ZONES: readonly ActivityBarZone[] = [
  'left-top',
  'left-bottom',
  'right-top',
  'right-bottom'
] as const

export const DEFAULT_ACTIVITY_BAR_LAYOUT: ActivityBarLayout = {
  'left-top': ['explorer', 'search', 'daily', 'browser', 'terminal', 'theme', 'backdrop', 'recorder'],
  'left-bottom': ['docs', 'mail', 'settings'],
  'right-top': ['details', 'outline', 'backlinks', 'graph', 'canvas'],
  'right-bottom': []
}

const VALID_ITEM_SET = new Set<ActivityBarItemId>([
  ...DEFAULT_ACTIVITY_BAR_LAYOUT['left-top'],
  ...DEFAULT_ACTIVITY_BAR_LAYOUT['left-bottom'],
  ...DEFAULT_ACTIVITY_BAR_LAYOUT['right-top'],
  ...DEFAULT_ACTIVITY_BAR_LAYOUT['right-bottom']
])

const LOCAL_STORAGE_KEY = 'lumina_activity_bar_layout'
const LOCAL_STORAGE_HIDDEN_KEY = 'lumina_activity_bar_hidden'

export interface ActivityBarItemMeta {
  id: ActivityBarItemId
  label: string
  shortcut?: (isMac: boolean) => string | undefined
}

export const ACTIVITY_BAR_ITEM_META: Record<ActivityBarItemId, ActivityBarItemMeta> = {
  search: { id: 'search', label: 'Search / Ask AI', shortcut: (m) => (m ? '⌘P' : 'Ctrl+P') },
  explorer: { id: 'explorer', label: 'Explorer', shortcut: (m) => (m ? '⌘B' : 'Ctrl+B') },
  daily: { id: 'daily', label: 'Daily Note' },
  browser: { id: 'browser', label: 'Lumina Browser' },
  terminal: { id: 'terminal', label: 'Terminal', shortcut: (m) => (m ? '⌘J' : 'Ctrl+J') },
  theme: { id: 'theme', label: 'Theme Settings' },
  backdrop: { id: 'backdrop', label: 'App Backdrop', shortcut: (m) => (m ? '⌘⌥B' : 'Ctrl+Alt+B') },
  recorder: {
    id: 'recorder',
    label: 'Screen Recorder',
    shortcut: (m) => (m ? '⌘⇧R' : 'Ctrl+Shift+R')
  },
  docs: { id: 'docs', label: 'Documentation', shortcut: (m) => (m ? '⌘⌥D' : 'Ctrl+Alt+D') },
  mail: { id: 'mail', label: 'Lumina Mail' },
  settings: { id: 'settings', label: 'Settings', shortcut: (m) => (m ? '⌘,' : 'Ctrl+,') },
  details: { id: 'details', label: 'Note Details' },
  outline: { id: 'outline', label: 'Note Outline' },
  backlinks: { id: 'backlinks', label: 'Backlinks' },
  graph: { id: 'graph', label: 'Knowledge Graph', shortcut: (m) => (m ? '⌘G' : 'Ctrl+G') },
  canvas: { id: 'canvas', label: 'Canvas' }
}

export function normalizeHiddenActivityItems(raw: unknown): ActivityBarItemId[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<ActivityBarItemId>()
  const result: ActivityBarItemId[] = []
  for (const entry of raw) {
    if (
      typeof entry === 'string' &&
      VALID_ITEM_SET.has(entry as ActivityBarItemId) &&
      !seen.has(entry as ActivityBarItemId)
    ) {
      seen.add(entry as ActivityBarItemId)
      result.push(entry as ActivityBarItemId)
    }
  }
  return result
}

export function toggleHiddenActivityItem(
  hidden: ActivityBarItemId[],
  itemId: ActivityBarItemId
): ActivityBarItemId[] {
  if (!VALID_ITEM_SET.has(itemId)) return hidden
  if (hidden.includes(itemId)) {
    return hidden.filter((id) => id !== itemId)
  }
  return [...hidden, itemId]
}

export function isDefaultActivityBarState(
  layout: ActivityBarLayout,
  hiddenItems: ActivityBarItemId[]
): boolean {
  if (hiddenItems.length > 0) return false
  for (const zone of ALL_ACTIVITY_ZONES) {
    const a = layout[zone]
    const b = DEFAULT_ACTIVITY_BAR_LAYOUT[zone]
    if (a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return false
    }
  }
  return true
}

/**
 * Normalizes any persisted layout so:
 * - Unknown / duplicate IDs are stripped.
 * - Any newly added built-in icon is appended to its default zone automatically.
 */
export function normalizeActivityBarLayout(raw: unknown): ActivityBarLayout {
  const result: ActivityBarLayout = {
    'left-top': [],
    'left-bottom': [],
    'right-top': [],
    'right-bottom': []
  }

  const seen = new Set<ActivityBarItemId>()

  if (raw && typeof raw === 'object') {
    const record = raw as Record<string, unknown>
    for (const zone of ALL_ACTIVITY_ZONES) {
      const list = record[zone]
      if (!Array.isArray(list)) continue
      for (const entry of list) {
        if (
          typeof entry === 'string' &&
          VALID_ITEM_SET.has(entry as ActivityBarItemId) &&
          !seen.has(entry as ActivityBarItemId)
        ) {
          seen.add(entry as ActivityBarItemId)
          result[zone].push(entry as ActivityBarItemId)
        }
      }
    }
  }

  // Ensure every built-in item exists exactly once (preserves upgrades & empty/corrupt configs)
  for (const zone of ALL_ACTIVITY_ZONES) {
    for (const id of DEFAULT_ACTIVITY_BAR_LAYOUT[zone]) {
      if (!seen.has(id)) {
        seen.add(id)
        result[zone].push(id)
      }
    }
  }

  return result
}

/**
 * Pure swap helper: swaps `idA` and `idB` in-place across the same zone or Left ↔ Right rails.
 */
export function swapActivityItemsInLayout(
  layout: ActivityBarLayout,
  idA: ActivityBarItemId,
  idB: ActivityBarItemId
): ActivityBarLayout {
  if (idA === idB || !VALID_ITEM_SET.has(idA) || !VALID_ITEM_SET.has(idB)) return layout

  let zoneA: ActivityBarZone | null = null
  let idxA = -1
  let zoneB: ActivityBarZone | null = null
  let idxB = -1

  for (const zone of ALL_ACTIVITY_ZONES) {
    const a = layout[zone].indexOf(idA)
    if (a !== -1) {
      zoneA = zone
      idxA = a
    }
    const b = layout[zone].indexOf(idB)
    if (b !== -1) {
      zoneB = zone
      idxB = b
    }
  }

  if (!zoneA || !zoneB || idxA === -1 || idxB === -1) return layout

  const next: ActivityBarLayout = {
    'left-top': [...layout['left-top']],
    'left-bottom': [...layout['left-bottom']],
    'right-top': [...layout['right-top']],
    'right-bottom': [...layout['right-bottom']]
  }

  next[zoneA][idxA] = idB
  next[zoneB][idxB] = idA
  return next
}

/**
 * Pure move helper: moves `itemId` from whichever zone it currently occupies
 * to `targetZone` at `targetIndex` (clamped cleanly).
 */
export function moveActivityItemInLayout(
  layout: ActivityBarLayout,
  itemId: ActivityBarItemId,
  targetZone: ActivityBarZone,
  targetIndex: number
): ActivityBarLayout {
  if (!VALID_ITEM_SET.has(itemId)) return layout

  let sourceZone: ActivityBarZone | null = null
  let sourceIndex = -1
  for (const zone of ALL_ACTIVITY_ZONES) {
    const idx = layout[zone].indexOf(itemId)
    if (idx !== -1) {
      sourceZone = zone
      sourceIndex = idx
      break
    }
  }

  const next: ActivityBarLayout = {
    'left-top': [...layout['left-top']],
    'left-bottom': [...layout['left-bottom']],
    'right-top': [...layout['right-top']],
    'right-bottom': [...layout['right-bottom']]
  }

  if (sourceZone !== null && sourceIndex !== -1) {
    next[sourceZone].splice(sourceIndex, 1)
  }

  let adjustedIndex = targetIndex
  if (sourceZone === targetZone && sourceIndex !== -1 && sourceIndex < targetIndex) {
    adjustedIndex = Math.max(0, targetIndex - 1)
  }

  const clamped = Math.max(0, Math.min(next[targetZone].length, adjustedIndex))
  next[targetZone].splice(clamped, 0, itemId)
  return next
}

function readInitialLayout(): ActivityBarLayout {
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(LOCAL_STORAGE_KEY)
      if (raw) {
        return normalizeActivityBarLayout(JSON.parse(raw))
      }
    } catch {
      // fall through
    }
  }
  return normalizeActivityBarLayout(DEFAULT_ACTIVITY_BAR_LAYOUT)
}

function persistLayout(layout: ActivityBarLayout): void {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(layout))
    } catch {
      // ignore storage quota errors
    }
  }
  const settingsStore = useSettingsStore.getState()
  if (typeof settingsStore.updateSetting === 'function') {
    settingsStore.updateSetting('activityBarLayout', layout).catch(() => {})
  }
}

function readInitialHidden(): ActivityBarItemId[] {
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(LOCAL_STORAGE_HIDDEN_KEY)
      if (raw) {
        return normalizeHiddenActivityItems(JSON.parse(raw))
      }
    } catch {
      // fall through
    }
  }
  return []
}

function persistHidden(hidden: ActivityBarItemId[]): void {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(LOCAL_STORAGE_HIDDEN_KEY, JSON.stringify(hidden))
    } catch {
      // ignore storage quota errors
    }
  }
  const settingsStore = useSettingsStore.getState()
  if (typeof settingsStore.updateSetting === 'function') {
    settingsStore.updateSetting('activityBarHidden', hidden).catch(() => {})
  }
}

interface ActivityBarStoreState {
  layout: ActivityBarLayout
  hiddenItems: ActivityBarItemId[]
  hydrated: boolean
  draggingId: ActivityBarItemId | null
  sourceZone: ActivityBarZone | null
  pointerX: number
  pointerY: number
  dropTarget: ActivityDropTarget | null

  hydrateFromSettings: () => void
  startDrag: (
    id: ActivityBarItemId,
    sourceZone: ActivityBarZone,
    pointerX: number,
    pointerY: number
  ) => void
  updateDrag: (pointerX: number, pointerY: number, dropTarget: ActivityDropTarget | null) => void
  commitDrop: () => void
  cancelDrag: () => void
  moveItem: (id: ActivityBarItemId, targetZone: ActivityBarZone, targetIndex: number) => void
  toggleItemVisibility: (id: ActivityBarItemId) => void
  showAllItemsInZones: (zones: readonly ActivityBarZone[]) => void
  resetLayout: () => void
}

export const useActivityBarStore = create<ActivityBarStoreState>((set, get) => ({
  layout: readInitialLayout(),
  hiddenItems: readInitialHidden(),
  hydrated: false,
  draggingId: null,
  sourceZone: null,
  pointerX: 0,
  pointerY: 0,
  dropTarget: null,

  hydrateFromSettings: () => {
    const settingsObj = useSettingsStore.getState().settings as any
    const savedLayout = settingsObj?.activityBarLayout
    const savedHidden = settingsObj?.activityBarHidden
    const patch: Partial<ActivityBarStoreState> = { hydrated: true }

    if (savedLayout && typeof savedLayout === 'object') {
      const normalized = normalizeActivityBarLayout(savedLayout)
      patch.layout = normalized
      if (typeof localStorage !== 'undefined') {
        try {
          localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(normalized))
        } catch {
          // ignore
        }
      }
    }
    if (Array.isArray(savedHidden)) {
      const normalizedHidden = normalizeHiddenActivityItems(savedHidden)
      patch.hiddenItems = normalizedHidden
      if (typeof localStorage !== 'undefined') {
        try {
          localStorage.setItem(LOCAL_STORAGE_HIDDEN_KEY, JSON.stringify(normalizedHidden))
        } catch {
          // ignore
        }
      }
    }
    set(patch)
  },

  startDrag: (id, sourceZone, pointerX, pointerY) =>
    set({
      draggingId: id,
      sourceZone,
      pointerX,
      pointerY,
      dropTarget: null
    }),

  updateDrag: (pointerX, pointerY, dropTarget) =>
    set((state) => {
      const sameTarget =
        state.dropTarget?.mode === dropTarget?.mode &&
        state.dropTarget?.zone === dropTarget?.zone &&
        (state.dropTarget?.mode === 'swap' && dropTarget?.mode === 'swap'
          ? state.dropTarget.targetId === dropTarget.targetId
          : state.dropTarget?.mode === 'insert' && dropTarget?.mode === 'insert'
            ? state.dropTarget.index === dropTarget.index
            : !state.dropTarget && !dropTarget)
      if (state.pointerX === pointerX && state.pointerY === pointerY && sameTarget) {
        return state
      }
      return {
        pointerX,
        pointerY,
        dropTarget: sameTarget ? state.dropTarget : dropTarget
      }
    }),

  commitDrop: () => {
    const { draggingId, dropTarget, layout } = get()
    if (draggingId && dropTarget) {
      const next =
        dropTarget.mode === 'swap'
          ? swapActivityItemsInLayout(layout, draggingId, dropTarget.targetId)
          : moveActivityItemInLayout(layout, draggingId, dropTarget.zone, dropTarget.index)
      set({
        layout: next,
        draggingId: null,
        sourceZone: null,
        dropTarget: null
      })
      persistLayout(next)
    } else {
      set({
        draggingId: null,
        sourceZone: null,
        dropTarget: null
      })
    }
  },

  cancelDrag: () =>
    set({
      draggingId: null,
      sourceZone: null,
      dropTarget: null
    }),

  moveItem: (id, targetZone, targetIndex) => {
    const next = moveActivityItemInLayout(get().layout, id, targetZone, targetIndex)
    set({ layout: next })
    persistLayout(next)
  },

  toggleItemVisibility: (id) => {
    const next = toggleHiddenActivityItem(get().hiddenItems, id)
    set({ hiddenItems: next })
    persistHidden(next)
  },

  showAllItemsInZones: (zones) => {
    const { layout, hiddenItems } = get()
    const inZones = new Set<ActivityBarItemId>()
    for (const z of zones) {
      for (const id of layout[z]) inZones.add(id)
    }
    const next = hiddenItems.filter((id) => !inZones.has(id))
    if (next.length === hiddenItems.length) return
    set({ hiddenItems: next })
    persistHidden(next)
  },

  resetLayout: () => {
    const fresh = normalizeActivityBarLayout(DEFAULT_ACTIVITY_BAR_LAYOUT)
    set({ layout: fresh, hiddenItems: [] })
    persistLayout(fresh)
    persistHidden([])
  }
}))

/**
 * Pure DOM hit-test helper: finds which ActivityBar rail & zone the cursor is over
 * (with generous horizontal hit-slop so dropping onto a slim 40px rail feels effortless)
 * and computes the exact insertion index from sibling item midpoints.
 */
export function computeActivityDropTarget(
  clientX: number,
  clientY: number,
  draggingId: ActivityBarItemId
): ActivityDropTarget | null {
  if (typeof document === 'undefined') return null

  const railEls = document.querySelectorAll<HTMLElement>('[data-activity-rail]')
  const HORIZONTAL_SLOP = 34

  let matchedRail: HTMLElement | null = null
  let matchedRailSide: 'left' | 'right' | null = null

  for (let i = 0; i < railEls.length; i++) {
    const rail = railEls[i]
    const rect = rail.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) continue
    if (
      clientX >= rect.left - HORIZONTAL_SLOP &&
      clientX <= rect.right + HORIZONTAL_SLOP &&
      clientY >= rect.top - 12 &&
      clientY <= rect.bottom + 12
    ) {
      matchedRail = rail
      matchedRailSide = rail.getAttribute('data-activity-rail') === 'right' ? 'right' : 'left'
      break
    }
  }

  if (!matchedRail || !matchedRailSide) return null

  const railRect = matchedRail.getBoundingClientRect()
  const bottomZoneEl = matchedRail.querySelector<HTMLElement>(
    `[data-activity-zone="${matchedRailSide}-bottom"]`
  )
  const topZoneEl = matchedRail.querySelector<HTMLElement>(
    `[data-activity-zone="${matchedRailSide}-top"]`
  )

  // Decide top vs bottom zone on this rail
  let targetZone: ActivityBarZone = `${matchedRailSide}-top`
  let targetZoneEl: HTMLElement | null = topZoneEl

  if (bottomZoneEl) {
    const bRect = bottomZoneEl.getBoundingClientRect()
    const bottomThreshold = bRect.height > 10 ? bRect.top - 14 : railRect.bottom - 68
    if (clientY >= bottomThreshold) {
      targetZone = `${matchedRailSide}-bottom`
      targetZoneEl = bottomZoneEl
    }
  }

  if (!targetZoneEl) {
    return { mode: 'insert', zone: targetZone, index: 0 }
  }

  const itemEls = Array.from(
    targetZoneEl.querySelectorAll<HTMLElement>('[data-activity-item]')
  )

  if (itemEls.length === 0) {
    return { mode: 'insert', zone: targetZone, index: 0 }
  }

  const zoneLayout = useActivityBarStore.getState().layout[targetZone]

  // Hovering directly over the middle of an icon swaps with it;
  // hovering near the top/bottom edge (or empty rail space) inserts with a crisp border line,
  // mapping visible DOM items back to their exact index in `layout[targetZone]` (even with hidden items).
  for (let i = 0; i < itemEls.length; i++) {
    const el = itemEls[i]
    const id = el.getAttribute('data-activity-item') as ActivityBarItemId | null
    if (!id) continue
    const realIndex = zoneLayout.indexOf(id)
    const resolvedIdx = realIndex !== -1 ? realIndex : i
    const r = el.getBoundingClientRect()
    const edgeBand = Math.max(5, r.height * 0.24)

    if (clientY < r.top + edgeBand) {
      return { mode: 'insert', zone: targetZone, index: resolvedIdx }
    }
    if (clientY <= r.bottom - edgeBand) {
      if (id === draggingId) {
        return null
      }
      return { mode: 'swap', zone: targetZone, targetId: id }
    }
    if (clientY <= r.bottom + 4) {
      return { mode: 'insert', zone: targetZone, index: resolvedIdx + 1 }
    }
  }

  return { mode: 'insert', zone: targetZone, index: zoneLayout.length }
}
