import React, { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { useSettingsStore } from '../../core/store/SettingStore'
import {
  normalizeBackdropSettings,
  resolveBackdropImageSrc
} from './utils/backdropConfig'
import LuminaIsolatedDock from '../AI/LuminaIsolatedDock'
import LuminaBrowserDock from '../browser/LuminaBrowserDock'
import { useLuminaDockStore } from '../AI/store/luminaDockStore'
import { useBrowserStore } from '../browser/utils/browserStore'
import './css/backdrop.css'

export type ActiveBackdropSurface = 'editor' | 'lumina' | 'browser'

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
  const [activeSurface, setActiveSurface] = useState<ActiveBackdropSurface>('editor')
  const isLuminaOpen = useLuminaDockStore((s) => s.isOpen)
  const isBrowserOpen = useBrowserStore((s) => s.isDockOpen)
  const isMultiSurface = isLuminaOpen || isBrowserOpen

  // Track which surface (Editor, Lumina AI, or Browser) currently has user focus
  useEffect(() => {
    if (typeof document === 'undefined') return
    const resolveSurface = (target: EventTarget | null): ActiveBackdropSurface | null => {
      if (!(target instanceof Element)) return null
      if (target.closest('.lumina-browser-dock')) return 'browser'
      if (target.closest('.lumina-isolated-dock')) return 'lumina'
      if (target.closest('.lumina-backdrop-frame')) return 'editor'
      return null
    }
    const handleInteraction = (e: Event) => {
      const next = resolveSurface(e.target)
      if (next) {
        setActiveSurface((prev) => (prev === next ? prev : next))
      }
    }
    document.addEventListener('pointerdown', handleInteraction, true)
    document.addEventListener('focusin', handleInteraction, true)

    let disposed = false
    let unlistenBrowserFocus: (() => void) | null = null
    if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
      import('@tauri-apps/api/event')
        .then(async ({ listen }) => {
          if (disposed) return
          const un = await listen('lumina-browser:focus', () => {
            setActiveSurface('browser')
          })
          if (disposed) un()
          else unlistenBrowserFocus = un
        })
        .catch(() => {})
    }

    return () => {
      disposed = true
      unlistenBrowserFocus?.()
      document.removeEventListener('pointerdown', handleInteraction, true)
      document.removeEventListener('focusin', handleInteraction, true)
    }
  }, [])

  // Shift focus cleanly when a dock opens or closes
  useEffect(() => {
    if (isBrowserOpen) {
      setActiveSurface('browser')
    } else {
      setActiveSurface((prev) => (prev === 'browser' ? 'editor' : prev))
    }
  }, [isBrowserOpen])

  useEffect(() => {
    if (isLuminaOpen) {
      setActiveSurface('lumina')
    } else {
      setActiveSurface((prev) => (prev === 'lumina' ? 'editor' : prev))
    }
  }, [isLuminaOpen])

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
    const rafId = requestAnimationFrame(() => {
      window.dispatchEvent(new Event('lumina-browser-bounds-dirty'))
    })
    return () => {
      cancelAnimationFrame(rafId)
      document.documentElement.removeAttribute('data-app-backdrop')
    }
  }, [isActive, config.padding, config.borderRadius])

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
      data-active-surface={activeSurface}
      data-multi-surface={String(isMultiSurface)}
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
            />
          </div>
          <div className="lumina-backdrop-scrim" aria-hidden="true" />
        </>
      )}
      <div className="lumina-backdrop-frame" data-testid="app-backdrop-frame">
        {children}
      </div>
      <LuminaIsolatedDock />
      <LuminaBrowserDock />
    </div>
  )
}

export default AppBackdrop
