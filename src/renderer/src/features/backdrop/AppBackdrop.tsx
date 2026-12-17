import React, { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { useSettingsStore } from '../../core/store/SettingStore'
import {
  normalizeBackdropSettings,
  resolveBackdropImageSrc
} from './utils/backdropConfig'
import { isCssBackgroundValue } from '../Editor/meta/coverWallpapers'
import LuminaIsolatedDock from '../AI/LuminaIsolatedDock'
import LuminaBrowserDock from '../browser/LuminaBrowserDock'
import { useLuminaDockStore } from '../AI/store/luminaDockStore'
import { useBrowserStore } from '../browser/utils/browserStore'
import { SURFACE_FOCUS_EVENT } from '../../core/shortcuts/surfaceFocus'
import './css/backdrop.css'

export type ActiveBackdropSurface = 'editor' | 'lumina' | 'browser'

export interface AppBackdropProps {
  children: ReactNode
  className?: string
}

export const TOGGLE_APP_BACKDROP_EVENT = 'toggle-app-backdrop'

/**
 * Wraps the main Lumina application frame inside a customizable wallpaper stage.
 * Driven strictly by `settings.appBackdrop` as the single source of truth so
 * toggling, changing presets, and adjusting sliders always work consistently
 * (including while screen recording).
 */
export const AppBackdrop: React.FC<AppBackdropProps> = ({ children, className = '' }) => {
  const rawBackdrop = useSettingsStore((state) => state.settings?.appBackdrop)
  const updateSetting = useSettingsStore((state) => state.updateSetting)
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
    const handleExplicitSurfaceFocus = (e: Event) => {
      const next = (e as CustomEvent<{ surface?: ActiveBackdropSurface }>).detail?.surface
      if (next === 'editor' || next === 'lumina' || next === 'browser') {
        setActiveSurface((prev) => (prev === next ? prev : next))
      }
    }
    document.addEventListener('pointerdown', handleInteraction, true)
    document.addEventListener('focusin', handleInteraction, true)
    window.addEventListener(SURFACE_FOCUS_EVENT, handleExplicitSurfaceFocus)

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
      window.removeEventListener(SURFACE_FOCUS_EVENT, handleExplicitSurfaceFocus)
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
  const isActive = config.enabled
  const bgSrc = isActive ? resolveBackdropImageSrc(config) : ''

  useEffect(() => {
    const handleToggle = () => {
      const current = normalizeBackdropSettings(useSettingsStore.getState().settings?.appBackdrop)
      updateSetting('appBackdrop', { ...current, enabled: !current.enabled })
    }

    window.addEventListener(TOGGLE_APP_BACKDROP_EVENT, handleToggle)
    return () => {
      window.removeEventListener(TOGGLE_APP_BACKDROP_EVENT, handleToggle)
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

  const hasBlur = isActive && config.blur > 0
  const useInlineBg = isActive && Boolean(bgSrc) && !hasBlur
  const stageStyle = (
    isActive
      ? {
          '--lumina-backdrop-padding': `${config.padding}px`,
          '--lumina-backdrop-radius': `${config.borderRadius}px`,
          '--lumina-backdrop-blur': `${config.blur}px`,
          '--lumina-backdrop-dim': String(config.dim / 100),
          // Paint unblurred wallpaper directly on the stage root so WebView2 composites
          // it in the same single pass as the app frame on taskbar restore (zero extra GPU layers).
          ...(useInlineBg
            ? isCssBackgroundValue(bgSrc)
              ? { background: bgSrc }
              : {
                  backgroundImage: `url("${bgSrc.replace(/"/g, '\\"')}")`,
                  backgroundSize: 'cover',
                  backgroundPosition: 'center',
                  backgroundRepeat: 'no-repeat'
                }
            : {})
        }
      : {}
  ) as CSSProperties

  const imgStyle: CSSProperties | undefined = hasBlur
    ? {
        filter: `blur(${config.blur}px)`,
        transform: 'scale(1.04)'
      }
    : undefined

  return (
    <div
      className={`lumina-backdrop-stage${isActive ? ' is-active' : ''}${hasBlur ? ' is-blurred' : ''}${className ? ` ${className}` : ''}`}
      style={stageStyle}
      data-testid="app-backdrop-stage"
      data-active-surface={activeSurface}
      data-multi-surface={String(isMultiSurface)}
      data-tauri-drag-region={isActive ? '' : undefined}
    >
      {isActive && bgSrc && (
        <>
          {hasBlur && (
            <div className="lumina-backdrop-bg-layer" aria-hidden="true">
              {isCssBackgroundValue(bgSrc) ? (
                <div
                  className="lumina-backdrop-bg-img"
                  style={{ background: bgSrc, ...imgStyle }}
                />
              ) : (
                <img
                  className="lumina-backdrop-bg-img"
                  src={bgSrc}
                  alt=""
                  draggable={false}
                  loading="eager"
                  decoding="sync"
                  style={imgStyle}
                />
              )}
            </div>
          )}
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
