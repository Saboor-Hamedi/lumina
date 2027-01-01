import React, { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { RotateCcw } from 'lucide-react'
import { LuminaSlider } from '../../components/atoms/LuminaSlider'
import { ColorPicker } from '../../components/ColorPicker'
import Profile from '../profile/Profile'
import ModalHeader from '../modals/ModalHeader'
import { useDraggableModal } from './utils/useDraggableModal'
import { useOpacity } from './hooks/useOpacity'
import { getTheme } from './hooks/themeDefinitions'
import { useSettingStore } from '../../core/store/SettingStore'
import Toggle from '../../components/toggle'
import './css/accentcolor.css'
import '../../assets/toggle-theme.css'

export interface AccentColorProps {
  isOpen: boolean
  onClose?: () => void
  initialColor?: string
  defaultColor?: string
  onSelect?: (color: string) => void
  previewProperty?: string | null
  title?: string
  variant?: 'modal' | 'dropdown'
}

/**
 * Autonomous vertical opacity slider.
 * Self-contained so sliding does NOT trigger re-renders in AccentColor.
 */
const VerticalOpacitySlider: React.FC = React.memo(() => {
  const { percentage, setOpacity } = useOpacity()
  const [localVal, setLocalVal] = useState<number>(percentage)

  useEffect(() => {
    setLocalVal(percentage)
  }, [percentage])

  const handleInput = (e: React.FormEvent<HTMLInputElement>) => {
    const next = parseInt(e.currentTarget.value, 10)
    setLocalVal(next)
    if (typeof document !== 'undefined') {
      document.documentElement.style.setProperty('--app-opacity', String(next / 100))
    }
    setOpacity(next)
  }

  return (
    <div className="accent-vertical-slider-track-wrap" title={`App Transparency: ${localVal}%`}>
      <LuminaSlider
        orientation="vertical"
        min={70}
        max={100}
        step={1}
        value={localVal}
        onInput={handleInput}
        onChange={handleInput}
        aria-label="App Transparency"
      />
    </div>
  )
})
VerticalOpacitySlider.displayName = 'VerticalOpacitySlider'

/**
 * Autonomous Quick Controls section.
 */
const QuickControls: React.FC = React.memo(() => {
  const enableDevTools = useSettingStore((s) => s.settings?.enableDevTools ?? true)
  const launchOnStartup = useSettingStore((s) => s.settings?.launchOnStartup ?? false)
  const modernUi = useSettingStore((s) => s.settings?.modernUi ?? true)
  const updateSetting = useSettingStore((s) => s.updateSetting)

  const handleToggleDevTools = (val?: boolean) => {
    const next = typeof val === 'boolean' ? val : !enableDevTools
    updateSetting('enableDevTools', next)
  }

  const handleToggleStartup = (val?: boolean) => {
    const next = typeof val === 'boolean' ? val : !launchOnStartup
    updateSetting('launchOnStartup', next)
  }

  const handleToggleModernUi = (val?: boolean) => {
    const next = typeof val === 'boolean' ? val : !modernUi
    updateSetting('modernUi', next)
  }

  return (
    <div className="accent-dropdown-section">
      <div className="accent-dropdown-section-header">
        <span className="accent-dropdown-title">Quick Controls</span>
      </div>

      <div className="quick-controls-grid">
        <div className="quick-control-col" onClick={() => handleToggleDevTools()}>
          <span className="quick-control-label">DevTools</span>
          <span onClick={(e) => e.stopPropagation()}>
            <Toggle checked={enableDevTools} onCheckedChange={handleToggleDevTools} />
          </span>
        </div>

        <div className="quick-control-col" onClick={() => handleToggleStartup()}>
          <span className="quick-control-label">Startup</span>
          <span onClick={(e) => e.stopPropagation()}>
            <Toggle checked={launchOnStartup} onCheckedChange={handleToggleStartup} />
          </span>
        </div>

        <div
          className="quick-control-col"
          onClick={() => handleToggleModernUi()}
          title="Switch between Island UI and Normal UI"
        >
          <span className="quick-control-label">{modernUi ? 'Island' : 'Normal'}</span>
          <span onClick={(e) => e.stopPropagation()}>
            <Toggle checked={modernUi} onCheckedChange={handleToggleModernUi} />
          </span>
        </div>
      </div>
    </div>
  )
})
QuickControls.displayName = 'QuickControls'

export const AccentColor: React.FC<AccentColorProps> = ({
  isOpen,
  onClose,
  initialColor,
  defaultColor = '#40bafa',
  onSelect,
  previewProperty = null,
  title = 'Accent Color',
  variant = 'modal'
}) => {
  const activeThemeAccent = useMemo(() => {
    if (typeof document !== 'undefined') {
      const themeId = document.documentElement.getAttribute('data-theme') || 'dark'
      return getTheme(themeId).colors['--text-accent'] || defaultColor || '#52b788'
    }
    return defaultColor || '#52b788'
  }, [defaultColor, isOpen])

  const startColor = useMemo(
    () => initialColor || activeThemeAccent,
    [initialColor, activeThemeAccent]
  )

  const [localColor, setLocalColor] = useState<string>(() =>
    startColor.startsWith('#') ? startColor : `#${startColor}`
  )
  const [dropdownCoords, setDropdownCoords] = useState<{ top: number; right: number } | null>(null)

  const localColorRef = useRef<string>(localColor)
  const initialColorRef = useRef<string>(localColor)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const hexInputRef = useRef<HTMLInputElement>(null)

  const isModal = variant === 'modal'
  const { style: dragStyle, handleDragStart } = useDraggableModal()

  const syncRootAccentVariables = useCallback((colorHex: string, broadcast = false) => {
    const root = document.documentElement
    root.style.setProperty('--text-accent', colorHex)
    root.style.setProperty('--accent-color', colorHex)
    root.style.setProperty('--atomic-editor-accent', colorHex)
    root.style.setProperty('--atomic-editor-link', colorHex)
    root.style.setProperty(
      '--atomic-editor-accent-soft',
      `color-mix(in srgb, ${colorHex} 55%, transparent)`
    )
    const clean = colorHex.replace('#', '')
    if (clean.length === 6) {
      const r = parseInt(clean.substring(0, 2), 16)
      const g = parseInt(clean.substring(2, 4), 16)
      const b = parseInt(clean.substring(4, 6), 16)
      if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
        root.style.setProperty('--text-accent-rgb', `${r}, ${g}, ${b}`)
      }
    } else if (clean.length === 3) {
      const r = parseInt(clean[0] + clean[0], 16)
      const g = parseInt(clean[1] + clean[1], 16)
      const b = parseInt(clean[2] + clean[2], 16)
      if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
        root.style.setProperty('--text-accent-rgb', `${r}, ${g}, ${b}`)
      }
    }
    if (broadcast) {
      window.dispatchEvent(new CustomEvent('theme-accent-changed', { detail: { color: colorHex } }))
    }
  }, [])

  const handleCancel = useCallback(() => {
    if (previewProperty && initialColorRef.current) {
      document.documentElement.style.setProperty(previewProperty, initialColorRef.current)
      if (previewProperty === '--text-accent') {
        syncRootAccentVariables(initialColorRef.current)
      }
    }
    onClose?.()
  }, [previewProperty, onClose, syncRootAccentVariables])

  const handleEscape = useCallback(() => {
    if (variant === 'dropdown') {
      onClose?.()
    } else {
      handleCancel()
    }
  }, [variant, onClose, handleCancel])

  useEffect(() => {
    if (!isOpen) return
    const col = initialColor || activeThemeAccent
    const formatted = col ? (col.startsWith('#') ? col : `#${col}`) : ''
    setLocalColor(formatted)
    localColorRef.current = formatted
    initialColorRef.current = formatted
  }, [isOpen, initialColor, activeThemeAccent])

  useLayoutEffect(() => {
    if (!isOpen || variant !== 'dropdown') {
      setDropdownCoords(null)
      return
    }
    const updateDropdownCoords = () => {
      const trigger = document.querySelector('.accent-titlebar-btn') as HTMLElement | null
      if (trigger) {
        const rect = trigger.getBoundingClientRect()
        setDropdownCoords({
          top: Math.round(rect.bottom + 6),
          right: Math.max(8, Math.round(window.innerWidth - rect.right))
        })
      } else {
        setDropdownCoords({ top: 38, right: 10 })
      }
    }
    updateDropdownCoords()
    window.addEventListener('resize', updateDropdownCoords)

    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      if (dropdownRef.current && !dropdownRef.current.contains(target)) {
        if (target.closest && target.closest('.accent-titlebar-btn')) {
          return
        }
        onClose?.()
      }
    }
    document.addEventListener('pointerdown', handleClickOutside, { capture: true })
    return () => {
      window.removeEventListener('resize', updateDropdownCoords)
      document.removeEventListener('pointerdown', handleClickOutside, { capture: true })
    }
  }, [isOpen, variant, onClose])

  const applyColor = useCallback(
    (hex: string, persist = false) => {
      if (!hex) {
        setLocalColor('')
        localColorRef.current = ''
        if (previewProperty) {
          const fallback = activeThemeAccent
          document.documentElement.style.setProperty(previewProperty, fallback)
          if (previewProperty === '--text-accent') {
            syncRootAccentVariables(fallback, true)
          }
        }
        if (persist) {
          onSelect?.('')
        }
        return
      }

      localColorRef.current = hex
      if (previewProperty && hex) {
        document.documentElement.style.setProperty(previewProperty, hex)
        if (previewProperty === '--text-accent') {
          syncRootAccentVariables(hex, persist)
        }
      }
      if (persist) {
        setLocalColor(hex)
        onSelect?.(hex)
      }
    },
    [previewProperty, onSelect, activeThemeAccent, syncRootAccentVariables]
  )

  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Esc') {
        e.preventDefault()
        e.stopPropagation()
        handleEscape()
      }
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [isOpen, handleEscape])

  if (!isOpen) return null

  const handleDone = () => {
    onSelect?.(localColorRef.current || '')
    onClose?.()
  }

  const handleReset = () => {
    applyColor('', true)
  }

  if (variant === 'dropdown') {
    const dropdownEl = (
      <div
        className="accent-dropdown-menu"
        ref={dropdownRef}
        onClick={(e) => e.stopPropagation()}
        style={
          dropdownCoords
            ? {
                position: 'fixed',
                top: `${dropdownCoords.top}px`,
                right: `${dropdownCoords.right}px`
              }
            : { visibility: 'hidden' }
        }
      >
        <Profile
          accentColor={localColor || defaultColor}
          showVersion={false}
          onActionComplete={onClose}
          style={{ border: 'none', background: 'transparent', height: '26px' }}
        />

        <div className="accent-dropdown-divider" />

        <div className="accent-dropdown-header">
          <span className="accent-dropdown-title">{title}</span>
          <button
            type="button"
            className="accent-dropdown-reset"
            onClick={handleReset}
            title="Reset to default accent color"
          >
            <RotateCcw size={12} className="accent-reset-icon" />
            <span>Reset</span>
          </button>
        </div>

        <div className="accent-palette-with-slider">
          <div className="accent-picker-embed">
            <ColorPicker
              value={localColor}
              defaultColor={activeThemeAccent}
              onChange={(hex) => {
                localColorRef.current = hex
              }}
              onCommit={(hex) => applyColor(hex, true)}
              showReset={false}
              hexInputRef={hexInputRef}
              ariaLabel={title}
            />
          </div>
          <VerticalOpacitySlider />
        </div>

        <div className="accent-dropdown-divider" />

        <QuickControls />
      </div>
    )
    return typeof document !== 'undefined' ? createPortal(dropdownEl, document.body) : dropdownEl
  }

  return createPortal(
    <div className="modal-overlay color-modal-overlay" onClick={handleCancel}>
      <div
        className="color-modal-container"
        onClick={(e) => e.stopPropagation()}
        style={isModal ? (dragStyle as React.CSSProperties) : undefined}
      >
        <ModalHeader
          title={title || 'Select Color'}
          onClose={handleCancel}
          onMouseDown={isModal ? handleDragStart : undefined}
          style={{ cursor: isModal ? 'grab' : 'default' }}
        />

        <div className="color-modal-body">
          <ColorPicker
            value={localColor}
            defaultColor={activeThemeAccent}
            onChange={(hex) => {
              localColorRef.current = hex
            }}
            onCommit={(hex) => applyColor(hex, false)}
            showReset={false}
            ariaLabel={title || 'Select Color'}
          />

          <div className="color-picker-modal-actions" style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleReset}
              title="Reset accent to match current theme"
              style={{
                flex: 1,
                fontSize: '12px',
                padding: '7px 0',
                fontWeight: '500',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px'
              }}
            >
              <RotateCcw size={12} />
              <span>Theme Default</span>
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleDone}
              style={{ flex: 1, fontSize: '12px', padding: '7px 0', fontWeight: '600' }}
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}

export default AccentColor
