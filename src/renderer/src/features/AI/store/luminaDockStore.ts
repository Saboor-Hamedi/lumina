import { create } from 'zustand'
import { useSettingsStore } from '../../../core/store/SettingStore'

export type LuminaDockSide = 'left' | 'right'

export const LUMINA_DOCK_MIN_WIDTH = 240
export const LUMINA_DOCK_MAX_WIDTH = 640
export const LUMINA_DOCK_DEFAULT_WIDTH = 360
export const LUMINA_DOCK_CLOSE_THRESHOLD = 120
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

function readInitialOpen(): boolean {
  const fromStore = useSettingsStore.getState().settings?.luminaDockOpen
  if (typeof fromStore === 'boolean') return fromStore
  if (typeof localStorage !== 'undefined') {
    const cached = localStorage.getItem('lumina_dock_open')
    if (cached === 'false') return false
    if (cached === 'true') return true
  }
  return true
}

function persistDockOpen(isOpen: boolean): void {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem('lumina_dock_open', String(isOpen))
    } catch {
      // Ignore storage quota errors
    }
  }
  const currentSetting = useSettingsStore.getState().settings?.luminaDockOpen
  if (currentSetting !== isOpen) {
    void useSettingsStore.getState().updateSetting('luminaDockOpen', isOpen)
  }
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
  /** True while holding Alt+Shift+Arrow so CSS width transition yields to 60fps RAF glide */
  isKeyboardResizing: boolean
  /** True while mouse-resizing or dragging the Lumina dock so sibling native WebViews stay hidden */
  isMouseInteracting: boolean
  open: () => void
  close: () => void
  toggle: () => void
  setSide: (side: LuminaDockSide) => void
  toggleSide: () => void
  setWidth: (width: number, immediatePersist?: boolean) => void
  setKeyboardResizing: (active: boolean) => void
  setMouseInteracting: (active: boolean) => void
  settleKeyboardResize: () => void
  syncWidthFromSettings: (width: number) => void
  nudgeWidth: (direction: 'left' | 'right', stepPx?: number) => boolean
}

export const useLuminaDockStore = create<LuminaDockState>((set, get) => ({
  isOpen: readInitialOpen(),
  width: readInitialWidth(),
  isKeyboardResizing: false,
  isMouseInteracting: false,

  open: () => {
    if (!get().isOpen) set({ isOpen: true })
    persistDockOpen(true)
  },
  close: () => {
    if (get().isOpen) set({ isOpen: false })
    persistDockOpen(false)
  },
  toggle: () => {
    const next = !get().isOpen
    set({ isOpen: next })
    persistDockOpen(next)
  },
  setKeyboardResizing: (active) => {
    if (get().isKeyboardResizing !== active) {
      set({ isKeyboardResizing: active })
    }
  },
  setMouseInteracting: (active) => {
    if (get().isMouseInteracting !== active) {
      set({ isMouseInteracting: active })
    }
  },

  settleKeyboardResize: () => {
    const { isOpen, width } = get()
    if (get().isKeyboardResizing) {
      set({ isKeyboardResizing: false })
    }
    if (isOpen && width <= LUMINA_DOCK_CLOSE_THRESHOLD) {
      set({ isOpen: false, width: LUMINA_DOCK_MIN_WIDTH })
      persistDockOpen(false)
    }
  },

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
    const current = Math.round(Math.max(LUMINA_DOCK_CLOSE_THRESHOLD, Math.min(maxW, get().width)))

    // Closed -> open smoothly when pressing the outward arrow for this side
    if (!currentlyOpen) {
      if (!isOpeningDir) return false
      const targetWidth = clampDockWidth(get().width || LUMINA_DOCK_DEFAULT_WIDTH)
      set({ isOpen: true, width: targetWidth })
      persistDockOpen(true)
      schedulePersistWidth(targetWidth)
      return true
    }

    // Open + outward arrow -> widen smoothly
    if (isOpeningDir) {
      const next = Math.min(maxW, Math.round(current + stepPx))
      if (next !== current) {
        set({ width: next })
        if (next >= LUMINA_DOCK_MIN_WIDTH) {
          schedulePersistWidth(next)
        }
      }
      return true
    }

    // Open + inward arrow -> glide smoothly all the way down to close threshold (~120px),
    // matching mouse drag-to-close before collapsing cleanly to the rail
    const nextRaw = Math.round(current - stepPx)
    if (nextRaw <= LUMINA_DOCK_CLOSE_THRESHOLD) {
      set({ isOpen: false, width: LUMINA_DOCK_MIN_WIDTH })
      persistDockOpen(false)
      return true
    }

    set({ width: nextRaw })
    if (nextRaw >= LUMINA_DOCK_MIN_WIDTH) {
      schedulePersistWidth(nextRaw)
    }
    return true
  }
}))

// Hydrate & keep Lumina dock open/width state synced whenever `settings.json` loads or changes
if (typeof useSettingsStore.subscribe === 'function') {
  useSettingsStore.subscribe((state, prevState) => {
    const nextOpen = state.settings?.luminaDockOpen
    if (typeof nextOpen === 'boolean' && nextOpen !== prevState.settings?.luminaDockOpen) {
      if (typeof localStorage !== 'undefined') {
        try {
          localStorage.setItem('lumina_dock_open', String(nextOpen))
        } catch {
          // Ignore storage quota errors
        }
      }
      if (useLuminaDockStore.getState().isOpen !== nextOpen) {
        useLuminaDockStore.setState({ isOpen: nextOpen })
      }
    }
    const nextWidth = state.settings?.luminaDockWidth
    if (typeof nextWidth === 'number' && nextWidth !== prevState.settings?.luminaDockWidth) {
      useLuminaDockStore.getState().syncWidthFromSettings(nextWidth)
    }
  })
}
