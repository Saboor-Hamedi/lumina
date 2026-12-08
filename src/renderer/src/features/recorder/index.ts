export { LuminaRecordingDock, LuminaRecordingDock as LuminaRecorder } from './LuminaRecordingDock'
export {
  LuminaKeystrokeOverlay,
  LuminaKeystrokeOverlay as KeystrokeOverlay,
  type LuminaKeystrokeOverlayProps,
  type LuminaKeystrokeOverlayProps as KeystrokeOverlayProps
} from './LuminaKeystrokeOverlay'
export {
  LuminaRecordingReviewModal,
  LuminaRecordingReviewModal as RecordingReviewModal,
  type LuminaRecordingReviewModalProps,
  type LuminaRecordingReviewModalProps as RecordingReviewModalProps
} from './LuminaRecordingReviewModal'
export {
  LuminaShortsStudioModal,
  LuminaShortsStudioModal as ShortsStudioModal,
  type LuminaShortsStudioModalProps,
  type LuminaShortsStudioModalProps as ShortsStudioModalProps,
  type LuminaShortsStudioSource,
  type LuminaShortsStudioSource as ShortsStudioSource
} from './LuminaShortsStudioModal'
export {
  LuminaWebcamBubble,
  type LuminaWebcamBubbleProps
} from './LuminaWebcamBubble'
export {
  LuminaStudioWebcamControls,
  type LuminaStudioWebcamControlsProps
} from './LuminaStudioWebcamControls'
export { TOGGLE_RECORDER_EVENT, useRecorderStore } from './utils/recorderStore'
export {
  DEFAULT_SHORT_CONFIG,
  SHORTS_BACKDROPS,
  SHORTS_HEIGHT,
  SHORTS_WIDTH,
  checkFfmpegAvailable,
  computeShortFrameLayout,
  exportShortVideo,
  renderShortFrame,
  type ShortBackdropPreset,
  type ShortLayoutMode,
  type ShortStudioConfig
} from './utils/shortsStudio'
export {
  LuminaRecorderEngine,
  discardRecordingDraft,
  downloadRecordedClip,
  listRecoverableDrafts,
  loadDraftAsClip,
  saveRecordedClipWithPicker,
  type SaveClipResult,
  type SaveProgressInfo
} from './utils/recorderEngine'
export { patchWebmBlobDuration } from './utils/webmDuration'
export {
  DEFAULT_RECORDER_OPTIONS,
  buildRecordingFilename,
  formatBytes,
  formatDuration,
  selectSupportedMimeType,
  type RecordedClip,
  type RecorderOptions,
  type RecorderQuality,
  type RecorderStatus,
  type RecordingDraftMeta
} from './utils/recorderTypes'
