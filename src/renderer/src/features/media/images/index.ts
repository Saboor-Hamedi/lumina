/**
 * Dedicated Images Feature Barrel (`src/renderer/src/features/media/images/index.ts`)
 * Cleanly separated from `features/links/` and `features/media/videos/`.
 */
export { imageWidgetExtension, ImageWidget } from '../hooks/imageExtension'
export { imageDropExtension } from '../hooks/imageDropExtension'
export { copyImageToClipboard } from '../hooks/imageClipboard'
export {
  createImageToolbar,
  createImageToolbarButton,
  createImageToolbarDivider,
  IMAGE_TOOLBAR_ICONS
} from '../hooks/imageToolbar'
export {
  buildGroupKey,
  buildSlideMarkdown,
  parseImageFenceHeader,
  parseImageFenceLine,
  parseImageOnlyLine,
  isVideoMediaUrl
} from '../hooks/imageFenceUtils'
