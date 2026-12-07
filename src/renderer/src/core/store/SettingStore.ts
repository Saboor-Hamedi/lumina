/**
 * SettingStore.ts
 *
 * Main entry point for the Lumina settings Zustand store.
 * Composes 4 focused sibling modules while preserving 100% of public exports:
 *
 * - `SettingStoreTypes.ts`       — Settings & store TypeScript interfaces
 * - `SettingStoreDefaults.ts`    — Initial defaults, first-paint localStorage hydration, and toast filters
 * - `SettingStorePersistence.ts` — IPC hydration (`init`), `updateSetting`, `updateSettings`, and `resetToDefaults`
 * - `SettingStoreLayout.ts`      — Chrome visibility toggles and Zen Mode state transitions
 *
 * Project standard: please keep files under 700 lines (and never go beyond 800 lines).
 * If a slice starts getting close, break out cohesive logic into a new sibling module.
 */

import { create } from 'zustand'
import { createInitialSettings } from './SettingStoreDefaults'
import { createSettingPersistenceSlice } from './SettingStorePersistence'
import { createSettingLayoutSlice } from './SettingStoreLayout'
import type {
  SidebarSectionCollapsedState,
  SidebarGeometry,
  RightSidebarGeometry,
  ZenModeSettings,
  ZenPreState,
  NotificationPosition,
  NotificationDuration,
  Settings,
  SettingStoreState
} from './SettingStoreTypes'

export type {
  SidebarSectionCollapsedState,
  SidebarGeometry,
  RightSidebarGeometry,
  ZenModeSettings,
  ZenPreState,
  NotificationPosition,
  NotificationDuration,
  Settings,
  SettingStoreState
}

export const useSettingStore = create<SettingStoreState>((set, get) => ({
  settings: createInitialSettings(),
  isLoading: true,
  settingsWatcherUnsubscribe: null,

  ...createSettingPersistenceSlice(set, get),
  ...createSettingLayoutSlice(get)
}))

/**
 * Backward compatibility alias for legacy imports (`useSettingsStore`).
 */
export const useSettingsStore = useSettingStore
export default useSettingsStore
