import React, { memo, useCallback, useEffect, useRef, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { DrawColorPad } from '../features/lumina-draw/components/DrawColorPad'
import './colorPicker.css'

export interface ColorPickerProps {
  /** Current hex color (empty / null means default). */
  value?: string | null
  /** Fallback preview color when value is empty. */
  defaultColor?: string
  /** Optional live callback while dragging (keep lightweight; prefer `onCommit` for heavy DOM/store writes). */
  onChange?: (color: string) => void
  /** Called once when finishing a drag or typing a valid hex color. */
  onCommit?: (color: string) => void
  /** Optional reset handler (e.g. restore theme or default color). */
  onReset?: () => void
  /** Show the hex input row (default: true). */
  showHexInput?: boolean
  /** Show the compact Reset button when `onReset` is provided (default: true). */
  showReset?: boolean
  /** Tighter spacing for context-menu submenus. */
  compact?: boolean
  ariaLabel?: string
  hexInputRef?: React.RefObject<HTMLInputElement | null>
  className?: string
}

function normalizeDisplayHex(raw?: string | null): string {
  if (!raw) return ''
  const trimmed = raw.trim()
  if (!trimmed) return ''
  return trimmed.startsWith('#') ? trimmed : `#${trimmed}`
}

/**
 * Unified, lightweight ColorPicker shared across:
 * - TitleBar Accent Color dropdown & modal (`AccentColor.tsx`)
 * - Explorer Folder & File context menu submenu (`useContextMenu.tsx`)
 * - Settings -> Look & Feel (`SettingLookAndFeel.tsx`)
 *
 * Built directly on Canvas's 60fps `DrawColorPad`. During drag, only the tiny
 * local hex input & swatch update via refs (zero React re-renders, zero `:root`
 * style invalidations); the chosen color commits cleanly on pointer release.
 */
export const ColorPicker: React.FC<ColorPickerProps> = memo(
  ({
    value,
    defaultColor = '#40bafa',
    onChange,
    onCommit,
    onReset,
    showHexInput = true,
    showReset = true,
    compact = false,
    ariaLabel = 'Color picker',
    hexInputRef,
    className = ''
  }) => {
    const normalized = normalizeDisplayHex(value)
    const activeColor = normalized || defaultColor
    const [committedColor, setCommittedColor] = useState<string>(activeColor)
    const [hexDraft, setHexDraft] = useState<string>(() => normalized.replace(/^#/, ''))
    const internalInputRef = useRef<HTMLInputElement | null>(null)
    const swatchRef = useRef<HTMLSpanElement | null>(null)

    useEffect(() => {
      setCommittedColor(activeColor)
      setHexDraft(normalized.replace(/^#/, ''))
      if (swatchRef.current) {
        swatchRef.current.style.backgroundColor = activeColor
      }
    }, [normalized, activeColor])

    const setInputRef = useCallback(
      (el: HTMLInputElement | null) => {
        internalInputRef.current = el
        if (hexInputRef && 'current' in hexInputRef) {
          ;(hexInputRef as React.MutableRefObject<HTMLInputElement | null>).current = el
        }
      },
      [hexInputRef]
    )

    // Zero-rerender live preview during drag: update only the tiny local swatch & input DOM nodes
    const handlePadDrag = useCallback(
      (hex: string) => {
        if (internalInputRef.current) {
          internalInputRef.current.value = hex.replace(/^#/, '')
        }
        if (swatchRef.current) {
          swatchRef.current.style.backgroundColor = hex
        }
        onChange?.(hex)
      },
      [onChange]
    )

    const handlePadCommit = useCallback(
      (hex: string) => {
        setCommittedColor(hex)
        setHexDraft(hex.replace(/^#/, ''))
        if (swatchRef.current) {
          swatchRef.current.style.backgroundColor = hex
        }
        if (onCommit) {
          onCommit(hex)
        } else {
          onChange?.(hex)
        }
      },
      [onCommit, onChange]
    )

    const handleHexInputChange = useCallback(
      (e: React.ChangeEvent<HTMLInputElement>) => {
        const clean = e.target.value.replace(/[^0-9A-Fa-f]/g, '').slice(0, 6)
        setHexDraft(clean)
        if (clean.length === 3 || clean.length === 6) {
          const hex = `#${clean.toLowerCase()}`
          setCommittedColor(hex)
          if (swatchRef.current) {
            swatchRef.current.style.backgroundColor = hex
          }
          onChange?.(hex)
          if (clean.length === 6) {
            onCommit?.(hex)
          }
        }
      },
      [onChange, onCommit]
    )

    return (
      <div
        data-color-picker
        role="group"
        aria-label={ariaLabel}
        className={`unified-color-picker${compact ? ' is-compact' : ''}${className ? ` ${className}` : ''}`}
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <DrawColorPad
          value={committedColor}
          onChange={handlePadDrag}
          onCommitHex={handlePadCommit}
        />

        {(showHexInput || (showReset && onReset)) && (
          <div className="unified-color-footer">
            {showHexInput && (
              <div className="unified-color-hex-box">
                <span className="unified-color-hex-prefix">#</span>
                <input
                  ref={setInputRef}
                  type="text"
                  className="unified-color-hex-input"
                  value={hexDraft}
                  onChange={handleHexInputChange}
                  maxLength={6}
                  placeholder={defaultColor.replace(/^#/, '').toUpperCase()}
                  spellCheck={false}
                  aria-label={`${ariaLabel} hex code`}
                />
                <span
                  ref={swatchRef}
                  className="unified-color-hex-swatch"
                  style={{ backgroundColor: committedColor }}
                />
              </div>
            )}

            {showReset && onReset && (
              <button
                type="button"
                className="unified-color-reset-btn"
                onClick={onReset}
                aria-label="Reset color"
                data-lumina-tooltip="Reset to default"
              >
                <RotateCcw size={10} />
                <span>Reset</span>
              </button>
            )}
          </div>
        )}
      </div>
    )
  }
)

ColorPicker.displayName = 'ColorPicker'

export default ColorPicker
