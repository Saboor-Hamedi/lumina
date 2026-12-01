import { create } from 'zustand'
import {
  DEFAULT_RECORDER_OPTIONS,
  type RecordedClip,
  type RecorderOptions,
  type RecorderStatus
} from './recorderTypes'

export const TOGGLE_RECORDER_EVENT = 'toggle-lumina-recorder'

interface RecorderStoreState {
  isOpen: boolean
  status: RecorderStatus
  elapsedMs: number
  isMicMuted: boolean
  options: RecorderOptions
  lastClip: RecordedClip | null
  error: string | null

  setOpen: (open: boolean) => void
  toggleOpen: () => void
  setStatus: (status: RecorderStatus) => void
  setElapsedMs: (ms: number) => void
  setMicMuted: (muted: boolean) => void
  patchOptions: (patch: Partial<RecorderOptions>) => void
  setLastClip: (clip: RecordedClip | null) => void
  setError: (error: string | null) => void
}

export const useRecorderStore = create<RecorderStoreState>((set, get) => ({
  isOpen: false,
  status: 'idle',
  elapsedMs: 0,
  isMicMuted: false,
  options: { ...DEFAULT_RECORDER_OPTIONS },
  lastClip: null,
  error: null,

  setOpen: (open) => set({ isOpen: open }),
  toggleOpen: () => set((state) => ({ isOpen: !state.isOpen })),
  setStatus: (status) => set({ status }),
  setElapsedMs: (elapsedMs) => set({ elapsedMs }),
  setMicMuted: (isMicMuted) => set({ isMicMuted }),
  patchOptions: (patch) =>
    set((state) => ({
      options: { ...state.options, ...patch }
    })),
  setLastClip: (clip) => {
    const prev = get().lastClip
    if (prev && prev.url !== clip?.url) {
      try {
        URL.revokeObjectURL(prev.url)
      } catch {
        // Ignore revoke errors
      }
    }
    set({ lastClip: clip })
  },
  setError: (error) => set({ error })
}))
