import React, { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { useSettingsStore } from '../../core/store/SettingStore'
import {
  normalizeBackdropSettings,
  resolveBackdropImageSrc
} from './utils/backdropConfig'
import LuminaIsolatedDock from '../AI/LuminaIsolatedDock'
import './css/backdrop.css'

export interface AppBackdropProps {
  children: ReactNode
  className?: string
}

export const APP_BACKDROP_STUDIO_EVENT = 'lumina-backdrop-studio-override'
export const TOGGLE_APP_BACKDROP_EVENT = 'toggle-app-backdrop'
export type StudioBackdropOverride = 'force-on' | 'force-off' | null

/**
 * Wraps the main Lumina application frame inside a customizable wallpaper stage
 * (Screen Studio / Open Screen aesthetic). Always renders at most one backdrop
 * layer — even when both App Backdrop and Studio Recorder are active.
 */
export const AppBackdrop: React.FC<AppBackdropProps> = ({ children, className = '' }) => {
  const rawBackdrop = useSettingsStore((state) => state.settings?.appBackdrop)
  const updateSetting = useSettingsStore((state) => state.updateSetting)
  const [studioOverride, setStudioOverride] = useState<StudioBackdropOverride>(null)

  const config = normalizeBackdropSettings(rawBackdrop)
  const isActive =
    studioOverride === 'force-on'
      ? true
      : studioOverride === 'force-off'
        ? false
        : config.enabled
  const bgSrc = isActive ? resolveBackdropImageSrc(config) : ''

  useEffect(() => {
    const handleToggle = () => {
      const current = normalizeBackdropSettings(useSettingsStore.getState().settings?.appBackdrop)
      updateSetting('appBackdrop', { ...current, enabled: !current.enabled })
    }
    const handleStudioOverride = (e: Event) => {
      const detail = (
        e as CustomEvent<{ mode?: StudioBackdropOverride; active?: boolean }>
      ).detail
      if (detail && 'mode' in detail) {
        setStudioOverride(detail.mode ?? null)
      } else if (typeof detail?.active === 'boolean') {
        setStudioOverride(detail.active ? 'force-on' : null)
      } else {
        setStudioOverride(null)
      }
    }

    window.addEventListener(TOGGLE_APP_BACKDROP_EVENT, handleToggle)
    window.addEventListener(APP_BACKDROP_STUDIO_EVENT, handleStudioOverride)
    return () => {
      window.removeEventListener(TOGGLE_APP_BACKDROP_EVENT, handleToggle)
      window.removeEventListener(APP_BACKDROP_STUDIO_EVENT, handleStudioOverride)
    }
  }, [updateSetting])

  useEffect(() => {
    if (isActive) {
      document.documentElement.setAttribute('data-app-backdrop', 'true')
    } else {
      document.documentElement.removeAttribute('data-app-backdrop')
    }
    return () => {
      document.documentElement.removeAttribute('data-app-backdrop')
    }
  }, [isActive])

  const stageStyle: CSSProperties = isActive
    ? ({
        '--lumina-backdrop-padding': `${config.padding}px`,
        '--lumina-backdrop-radius': `${config.borderRadius}px`,
        '--lumina-backdrop-blur': `${config.blur}px`,
        '--lumina-backdrop-dim': String(config.dim / 100)
      } as CSSProperties)
    : {}

  return (
    <div
      className={`lumina-backdrop-stage${isActive ? ' is-active' : ''}${className ? ` ${className}` : ''}`}
      style={stageStyle}
      data-testid="app-backdrop-stage"
      data-tauri-drag-region={isActive ? '' : undefined}
    >
      {isActive && bgSrc && (
        <>
          <div className="lumina-backdrop-bg-layer" aria-hidden="true">
            <img
              className="lumina-backdrop-bg-img"
              src={bgSrc}
              alt=""
              draggable={false}
              decoding="async"
              style={
                config.blur > 0
                  ? { filter: `blur(${config.blur}px)`, willChange: 'filter' }
                  : undefined
              }
            />
          </div>
          <div className="lumina-backdrop-scrim" aria-hidden="true" />
        </>
      )}
      <div className="lumina-backdrop-frame" data-testid="app-backdrop-frame">
        {children}
      </div>
      <LuminaIsolatedDock />
    </div>
  )
}

export default AppBackdrop
