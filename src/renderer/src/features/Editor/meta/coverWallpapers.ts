/**
 * Bundled Offline Studio Wallpapers (`coverWallpapers.ts`)
 *
 * Shared single source of truth for both Note Cover Backgrounds (`MetaBackground`)
 * and Studio App Backdrops (`AppBackdrop`).
 *
 * All presets are static ES imports of local compressed `.jpg` assets bundled
 * by Vite into `out/renderer/assets/` and embedded inside the Tauri production
 * binary (`tauri build` / `npm run publish`), guaranteeing 100% offline loading
 * with zero external network requests.
 */

import midnightRainImg from '../../../assets/wallpapers/midnight-rain.jpg'
import oceanWavesImg from '../../../assets/wallpapers/ocean-waves.jpg'
import deepSeaWhaleImg from '../../../assets/wallpapers/deep-sea-whale.jpg'
import sonomaHorizonImg from '../../../assets/wallpapers/sonoma-horizon.jpg'
import silkRibbonImg from '../../../assets/wallpapers/silk-ribbon.jpg'
import glacierGlassImg from '../../../assets/wallpapers/glacier-glass.jpg'
import duskDunesImg from '../../../assets/wallpapers/dusk-dunes.jpg'
import emeraldMistImg from '../../../assets/wallpapers/emerald-mist.jpg'
import violetSilkImg from '../../../assets/wallpapers/violet-silk.jpg'
import coastalDawnImg from '../../../assets/wallpapers/coastal-dawn.jpg'
import roseQuartzImg from '../../../assets/wallpapers/rose-quartz.jpg'
import alpineNightImg from '../../../assets/wallpapers/alpine-night.jpg'
import amberGlassImg from '../../../assets/wallpapers/amber-glass.jpg'
import monochromeWaveImg from '../../../assets/wallpapers/monochrome-wave.jpg'

export interface CoverWallpaperPreset {
  id: string
  label: string
  /** Local Vite-bundled image asset URL (100% offline in dev & production) */
  value: string
}

const CSS_BG_PREFIX_RE =
  /^(?:url\(["']?data:image\/svg\+xml,|linear-gradient|radial-gradient|conic-gradient|repeating-|#)/i

export function isCssBackgroundValue(value?: string | null): boolean {
  if (!value || typeof value !== 'string') return false
  return CSS_BG_PREFIX_RE.test(value.trim())
}

export const COVER_WALLPAPERS: CoverWallpaperPreset[] = [
  { id: 'midnight-rain', label: 'Midnight Rain', value: midnightRainImg },
  { id: 'ocean-waves', label: 'Ocean Waves', value: oceanWavesImg },
  { id: 'deep-sea-whale', label: 'Deep Sea Whale', value: deepSeaWhaleImg },
  { id: 'sonoma-horizon', label: 'Sonoma Horizon', value: sonomaHorizonImg },
  { id: 'silk-ribbon', label: 'Silk Ribbon', value: silkRibbonImg },
  { id: 'glacier-glass', label: 'Glacier Glass', value: glacierGlassImg },
  { id: 'dusk-dunes', label: 'Dusk Dunes', value: duskDunesImg },
  { id: 'emerald-mist', label: 'Emerald Mist', value: emeraldMistImg },
  { id: 'violet-silk', label: 'Violet Silk', value: violetSilkImg },
  { id: 'coastal-dawn', label: 'Coastal Dawn', value: coastalDawnImg },
  { id: 'rose-quartz', label: 'Rose Quartz', value: roseQuartzImg },
  { id: 'alpine-night', label: 'Alpine Night', value: alpineNightImg },
  { id: 'amber-glass', label: 'Amber Glass', value: amberGlassImg },
  { id: 'monochrome-wave', label: 'Monochrome Wave', value: monochromeWaveImg }
]

/**
 * Resolves any stored cover value (by stable `presetId` or legacy Vite-hashed
 * filename from an older build) into the current build's valid bundled URL so
 * saved covers never break across app updates or offline launches.
 */
export function resolveCoverWallpaperValue(
  rawValue: string,
  presetId?: string | null
): { type: 'gradient' | 'image'; value: string; presetId?: string } {
  if (presetId) {
    const byId = COVER_WALLPAPERS.find((p) => p.id === presetId)
    if (byId) {
      return { type: 'image', value: byId.value, presetId: byId.id }
    }
  }

  const trimmed = (rawValue || '').trim()
  if (isCssBackgroundValue(trimmed)) {
    return { type: 'gradient', value: trimmed }
  }

  const lower = trimmed.toLowerCase()
  for (const preset of COVER_WALLPAPERS) {
    if (lower.includes(preset.id)) {
      return { type: 'image', value: preset.value, presetId: preset.id }
    }
  }

  return { type: 'image', value: trimmed }
}
