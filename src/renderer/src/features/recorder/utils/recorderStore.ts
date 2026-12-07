import { create } from 'zustand'
import {
  DEFAULT_RECORDER_OPTIONS,
  type RecordedClip,
  type RecorderOptions,
  type RecorderStatus,
  type RecordingDraftMeta
} from './recorderTypes'
import { DEFAULT_WEBCAM_CONFIG, type WebcamOverlayConfig } from './webcamOverlay'

export const TOGGLE_RECORDER_EVENT = 'toggle-lumina-recorder'

type PersistedWebcamPrefs = Pick<
  WebcamOverlayConfig,
  | 'shape'
  | 'size'
  | 'posX'
  | 'posY'
  | 'mirror'
  | 'autoShrinkOnZoom'
  | 'borderStyle'
  | 'shadow'
  | 'opacity'
  | 'deviceId'
  | 'lookPreset'
  | 'brightness'
  | 'contrast'
  | 'saturation'
>

let webcamPersistTimer: ReturnType<typeof setTimeout> | null = null

function persistWebcamToAppConfig(cfg: WebcamOverlayConfig): void {
  if (typeof window === 'undefined') return
  const api = (window as unknown as { api?: { saveSettings?: (s: Record<string, unknown>) => Promise<unknown> } }).api
  if (!api || typeof api.saveSettings !== 'function') return

  if (webcamPersistTimer) clearTimeout(webcamPersistTimer)
  webcamPersistTimer = setTimeout(() => {
    webcamPersistTimer = null
    const payload: PersistedWebcamPrefs = {
      shape: cfg.shape === 'fullscreen' ? 'circle' : cfg.shape,
      size: cfg.size,
      posX: cfg.posX,
      posY: cfg.posY,
      mirror: cfg.mirror,
      autoShrinkOnZoom: cfg.autoShrinkOnZoom,
      borderStyle: cfg.borderStyle,
      shadow: cfg.shadow,
      opacity: cfg.opacity,
      deviceId: cfg.deviceId,
      lookPreset: cfg.lookPreset,
      brightness: cfg.brightness,
      contrast: cfg.contrast,
      saturation: cfg.saturation
    }
    void api.saveSettings?.({ recorderWebcam: payload }).catch(() => {})
  }, 300)
}

interface RecorderStoreState {
  isOpen: boolean
  status: RecorderStatus
  elapsedMs: number
  isMicMuted: boolean
  options: RecorderOptions
  webcam: WebcamOverlayConfig
  lastClip: RecordedClip | null
  recoverableDrafts: RecordingDraftMeta[]
  error: string | null

  setOpen: (open: boolean) => void
  toggleOpen: () => void
  setStatus: (status: RecorderStatus) => void
  setElapsedMs: (ms: number) => void
  setMicMuted: (muted: boolean) => void
  patchOptions: (patch: Partial<RecorderOptions>) => void
  patchWebcam: (patch: Partial<WebcamOverlayConfig>, persist?: boolean) => void
  hydrateWebcamFromAppConfig: () => Promise<void>
  setLastClip: (clip: RecordedClip | null) => void
  setRecoverableDrafts: (drafts: RecordingDraftMeta[]) => void
  removeRecoverableDraft: (sessionId: string) => void
  setError: (error: string | null) => void
}

export const useRecorderStore = create<RecorderStoreState>((set, get) => ({
  isOpen: false,
  status: 'idle',
  elapsedMs: 0,
  isMicMuted: false,
  options: { ...DEFAULT_RECORDER_OPTIONS },
  webcam: { ...DEFAULT_WEBCAM_CONFIG },
  lastClip: null,
  recoverableDrafts: [],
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
  patchWebcam: (patch, persist = true) =>
    set((state) => {
      const next: WebcamOverlayConfig = { ...state.webcam, ...patch }
      if (persist) {
        persistWebcamToAppConfig(next)
      }
      return { webcam: next }
    }),
  hydrateWebcamFromAppConfig: async () => {
    if (typeof window === 'undefined') return
    const api = (window as unknown as { api?: { getSetting?: (key?: string) => Promise<unknown> } }).api
    if (!api || typeof api.getSetting !== 'function') return
    try {
      const saved = (await api.getSetting('recorderWebcam')) as Partial<PersistedWebcamPrefs> | null
      if (!saved || typeof saved !== 'object') return
      set((state) => ({
        webcam: {
          ...state.webcam,
          ...saved,
          // Never auto-open the camera or restore expanded fullscreen on fresh launch
          enabled: state.webcam.enabled,
          shape: saved.shape === 'fullscreen' ? 'circle' : (saved.shape ?? state.webcam.shape)
        }
      }))
    } catch {
      // Ignore app_config read errors
    }
  },
  setLastClip: (clip) => {
    const prev = get().lastClip
    if (prev && prev.url && prev.url !== clip?.url && prev.url.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(prev.url)
      } catch {
        // Ignore revoke errors
      }
    }
    if (prev?.webcamTrack?.url && prev.webcamTrack.url !== clip?.webcamTrack?.url) {
      try {
        URL.revokeObjectURL(prev.webcamTrack.url)
      } catch {
        // Ignore revoke errors
      }
    }
    set({ lastClip: clip })
  },
  setRecoverableDrafts: (recoverableDrafts) => set({ recoverableDrafts }),
  removeRecoverableDraft: (sessionId) =>
    set((state) => ({
      recoverableDrafts: state.recoverableDrafts.filter((d) => d.sessionId !== sessionId)
    })),
  setError: (error) => set({ error })
}))
