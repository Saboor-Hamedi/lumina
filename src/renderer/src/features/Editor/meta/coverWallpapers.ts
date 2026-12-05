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
  value: string
}

export const COVER_WALLPAPERS: CoverWallpaperPreset[] = [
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
