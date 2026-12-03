import { create } from 'zustand'
import { useSettingsStore } from '../../../core/store/SettingStore'

export type LuminaDockSide = 'left' | 'right'

export const LUMINA_DOCK_MIN_WIDTH = 240
export const LUMINA_DOCK_MAX_WIDTH = 640
export const LUMINA_DOCK_DEFAULT_WIDTH = 360
export const LUMINA_DOCK_CLOSE_THRESHOLD = 140
const LUMINA_DOCK_RESIZE_STEP = 20
const PERSIST_DEBOUNCE_MS = 350

let persistWidthTimer: ReturnType<typeof setTimeout> | null = null

export function resolveMaxLuminaDockWidth(): number {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280
  return Math.max(LUMINA_DOCK_MIN_WIDTH, Math.floor(vw * 0.5))
}

function clampDockWidth(width: number): number {
  return Math.round(Math.max(LUMINA_DOCK_MIN_WIDTH, Math.min(resolveMaxLuminaDockWidth(), width)))
}

function readInitialWidth(): number {
  const w = useSettingsStore.getState().settings?.luminaDockWidth
  if (typeof w === 'number' && Number.isFinite(w)) {
    return clampDockWidth(w)
  }
  return LUMINA_DOCK_DEFAULT_WIDTH
}

function schedulePersistWidth(width: number): void {
  if (persistWidthTimer) clearTimeout(persistWidthTimer)
  persistWidthTimer = setTimeout(() => {
    persistWidthTimer = null
    useSettingsStore.getState().updateSetting('luminaDockWidth', width)
  }, PERSIST_DEBOUNCE_MS)
}

interface LuminaDockState {
  isOpen: boolean
  /** Synchronous live width — prevents async settings.json round-trips from bouncing back */
  width: number
  open: () => void
  close: () => void
  toggle: () => void
  setSide: (side: LuminaDockSide) => void
  toggleSide: () => void
  setWidth: (width: number, immediatePersist?: boolean) => void
  syncWidthFromSettings: (width: number) => void
  nudgeWidth: (direction: 'left' | 'right', stepPx?: number) => boolean
}

export const useLuminaDockStore = create<LuminaDockState>((set, get) => ({
  isOpen: true,
  width: readInitialWidth(),

  open: () => set({ isOpen: true }),
  close: () => set({ isOpen: false }),
  toggle: () => set((s) => ({ isOpen: !s.isOpen })),

  setSide: (side) => {
    useSettingsStore.getState().updateSetting('luminaDockSide', side)
  },

  toggleSide: () => {
    const current = useSettingsStore.getState().settings.luminaDockSide || 'right'
    const next: LuminaDockSide = current === 'right' ? 'left' : 'right'
    useSettingsStore.getState().updateSetting('luminaDockSide', next)
  },

  setWidth: (width, immediatePersist = true) => {
    const clamped = clampDockWidth(width)
    set({ width: clamped })
    if (immediatePersist) {
      if (persistWidthTimer) {
        clearTimeout(persistWidthTimer)
        persistWidthTimer = null
      }
      useSettingsStore.getState().updateSetting('luminaDockWidth', clamped)
    } else {
      schedulePersistWidth(clamped)
    }
  },

  syncWidthFromSettings: (width) => {
    // Ignore external settings sync while a debounced resize save is pending
    if (persistWidthTimer) return
    if (typeof width === 'number' && Number.isFinite(width)) {
      set({ width: clampDockWidth(width) })
    }
  },

  nudgeWidth: (direction, stepPx = LUMINA_DOCK_RESIZE_STEP) => {
    const settings = useSettingsStore.getState().settings
    const side: LuminaDockSide = settings.luminaDockSide === 'left' ? 'left' : 'right'
    const isOpeningDir =
      (side === 'right' && direction === 'left') ||
      (side === 'left' && direction === 'right')

    const currentlyOpen = get().isOpen
    const maxW = resolveMaxLuminaDockWidth()
    const current = clampDockWidth(get().width)

    // Closed -> open smoothly when pressing the outward arrow for this side
    if (!currentlyOpen) {
      if (!isOpeningDir) return false
      set({ isOpen: true, width: LUMINA_DOCK_MIN_WIDTH })
      schedulePersistWidth(LUMINA_DOCK_MIN_WIDTH)
      return true
    }

    // Open + outward arrow -> widen smoothly (no async bounce-back)
    if (isOpeningDir) {
      const next = Math.min(maxW, Math.round(current + stepPx))
      if (next !== current) {
        set({ width: next })
        schedulePersistWidth(next)
      }
      return true
    }

    // Open + inward arrow -> narrow smoothly; close cleanly as soon as step crosses min width
    const nextRaw = Math.round(current - stepPx)
    if (nextRaw < LUMINA_DOCK_MIN_WIDTH) {
      set({ isOpen: false })
      return true
    }

    set({ width: nextRaw })
    schedulePersistWidth(nextRaw)
    return true
  }
}))
