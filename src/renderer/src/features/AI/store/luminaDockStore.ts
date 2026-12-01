import { create } from 'zustand'
import { useSettingsStore } from '../../../core/store/SettingStore'

export type LuminaDockSide = 'left' | 'right'

export const LUMINA_DOCK_MIN_WIDTH = 300
export const LUMINA_DOCK_MAX_WIDTH = 640
export const LUMINA_DOCK_DEFAULT_WIDTH = 390

interface LuminaDockState {
  isOpen: boolean
  open: () => void
  close: () => void
  toggle: () => void
  setSide: (side: LuminaDockSide) => void
  toggleSide: () => void
  setWidth: (width: number) => void
}

export const useLuminaDockStore = create<LuminaDockState>((set) => ({
  isOpen: true,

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

  setWidth: (width) => {
    const clamped = Math.round(
      Math.max(LUMINA_DOCK_MIN_WIDTH, Math.min(LUMINA_DOCK_MAX_WIDTH, width))
    )
    useSettingsStore.getState().updateSetting('luminaDockWidth', clamped)
  }
}))
