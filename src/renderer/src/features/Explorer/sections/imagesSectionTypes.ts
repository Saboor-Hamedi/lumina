/**
 * imagesSectionTypes.ts
 *
 * Shared types and constants for ImagesSection and its modular hooks/components.
 */
import { MeasuringStrategy } from '@dnd-kit/core'
import type { WorkspaceImageItem } from '../utils/imageCollections'

export const PAGE_SIZE = 60
export const DND_MEASURING_CONFIG = { droppable: { strategy: MeasuringStrategy.Always } }

export interface ImagesSectionProps {
  fullHeight?: boolean
  onCountChange?: (count: number) => void
  onClearRootFocus?: () => void
}

export interface AlbumEntry {
  name: string
  paths: string[]
  count: number
}

export interface ImagesContextMenuState {
  x: number
  y: number
  item?: WorkspaceImageItem
  index?: number
  albumName?: string
}
