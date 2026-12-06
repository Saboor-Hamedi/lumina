import { COVER_WALLPAPERS, type CoverWallpaperPreset } from '../../Editor/meta/coverWallpapers'

export interface AppBackdropSettings {
  enabled: boolean
  presetId: string
  customImage: string | null
  padding: number
  borderRadius: number
  blur: number
  dim: number
}

export const DEFAULT_APP_BACKDROP_SETTINGS: AppBackdropSettings = {
  enabled: false,
  presetId: COVER_WALLPAPERS[0]?.id ?? 'sonoma-horizon',
  customImage: null,
  padding: 14,
  borderRadius: 14,
  blur: 0,
  dim: 12
}

export const BACKDROP_LIMITS = {
  padding: { min: 0, max: 36, step: 2 },
  borderRadius: { min: 0, max: 24, step: 2 },
  blur: { min: 0, max: 24, step: 1 },
  dim: { min: 0, max: 65, step: 1 }
} as const

export const APP_BACKDROP_PRESETS: readonly CoverWallpaperPreset[] = COVER_WALLPAPERS

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(num)) return fallback
  return Math.max(min, Math.min(max, num))
}

export function normalizeBackdropSettings(
  raw?: Partial<AppBackdropSettings> | null
): AppBackdropSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_APP_BACKDROP_SETTINGS }
  }

  const presetExists = APP_BACKDROP_PRESETS.some((p) => p.id === raw.presetId)
  return {
    enabled: Boolean(raw.enabled),
    presetId: presetExists && raw.presetId ? raw.presetId : DEFAULT_APP_BACKDROP_SETTINGS.presetId,
    customImage: typeof raw.customImage === 'string' && raw.customImage.length > 0 ? raw.customImage : null,
    padding: clamp(
      raw.padding,
      BACKDROP_LIMITS.padding.min,
      BACKDROP_LIMITS.padding.max,
      DEFAULT_APP_BACKDROP_SETTINGS.padding
    ),
    borderRadius: clamp(
      raw.borderRadius,
      BACKDROP_LIMITS.borderRadius.min,
      BACKDROP_LIMITS.borderRadius.max,
      DEFAULT_APP_BACKDROP_SETTINGS.borderRadius
    ),
    blur: clamp(
      raw.blur,
      BACKDROP_LIMITS.blur.min,
      BACKDROP_LIMITS.blur.max,
      DEFAULT_APP_BACKDROP_SETTINGS.blur
    ),
    dim: clamp(
      raw.dim,
      BACKDROP_LIMITS.dim.min,
      BACKDROP_LIMITS.dim.max,
      DEFAULT_APP_BACKDROP_SETTINGS.dim
    )
  }
}

export function resolveBackdropImageSrc(config: AppBackdropSettings): string {
  if (config.customImage) return config.customImage
  const matched = APP_BACKDROP_PRESETS.find((p) => p.id === config.presetId)
  return matched?.value ?? APP_BACKDROP_PRESETS[0]?.value ?? ''
}

/**
 * Downscales an uploaded image file in-memory to max 1920px wide so WebView2/WKWebView
 * keeps 60fps compositing and app_config.json stays compact.
 */
export function compressBackdropImageFile(file: File, maxWidth = 1920): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Failed to read image file'))
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : ''
      if (!dataUrl) {
        reject(new Error('Empty image data'))
        return
      }
      if (file.type === 'image/svg+xml') {
        resolve(dataUrl)
        return
      }
      const img = new Image()
      img.onerror = () => resolve(dataUrl)
      img.onload = () => {
        try {
          const scale = img.width > maxWidth ? maxWidth / img.width : 1
          const width = Math.max(1, Math.round(img.width * scale))
          const height = Math.max(1, Math.round(img.height * scale))
          const canvas = document.createElement('canvas')
          canvas.width = width
          canvas.height = height
          const ctx = canvas.getContext('2d')
          if (!ctx) {
            resolve(dataUrl)
            return
          }
          ctx.drawImage(img, 0, 0, width, height)
          resolve(canvas.toDataURL('image/jpeg', 0.88))
        } catch {
          resolve(dataUrl)
        }
      }
      img.src = dataUrl
    }
    reader.readAsDataURL(file)
  })
}
