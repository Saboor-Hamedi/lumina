/**
 * Dedicated Videos Feature Barrel (`src/renderer/src/features/media/videos/index.ts`)
 * Cleanly separated from `features/links/` and `features/media/images/`.
 */
export {
  videoWidgetExtension,
  parseVideoLine,
  serializeVideoMarkdown,
  type ParsedVideoMeta
} from './videoExtension'
export {
  buildVideoGroupKey,
  parseVideoFenceHeader,
  parseVideoFenceLine,
  parseVideoSlideLine,
  isPlayableVideoUrl,
  type VideoSlide
} from './videoFenceUtils'
