import React, { useState, useRef, useEffect, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, Check } from 'lucide-react'

export interface SettingSelectOption {
  value: string
  label: string
  description?: string
}

export interface SettingSelectProps {
  value: string
  options: SettingSelectOption[]
  onChange: (value: string) => void
  disabled?: boolean
  ariaLabel?: string
  className?: string
}

/**
 * SettingSelect — Custom Islands-styled dropdown for Settings.
 * Renders a crisp portaled menu matching WorkspaceSwitcher & BreadcrumbDropdown,
 * with full keyboard navigation (ArrowUp/ArrowDown/Enter/Escape) and a synced
 * visually-hidden native <select> for accessibility and form compatibility.
 */
export const SettingSelect: React.FC<SettingSelectProps> = React.memo(
  ({ value, options, onChange, disabled = false, ariaLabel, className = '' }) => {
    const [isOpen, setIsOpen] = useState(false)
    const [highlightedIdx, setHighlightedIdx] = useState(-1)
    const [menuPos, setMenuPos] = useState<{ top: number; left: number; width: number } | null>(null)
    const triggerRef = useRef<HTMLButtonElement | null>(null)
    const menuRef = useRef<HTMLDivElement | null>(null)

    const selectedOption = options.find((o) => o.value === value) || options[0]

    const updatePosition = useCallback(() => {
      if (!triggerRef.current) return
      const rect = triggerRef.current.getBoundingClientRect()
      const menuHeight = Math.min(260, options.length * 30 + 12)
      const openUpward = window.innerHeight - rect.bottom < menuHeight + 12 && rect.top > menuHeight
      setMenuPos({
        top: openUpward ? Math.max(8, rect.top - menuHeight - 4) : rect.bottom + 4,
        left: rect.left,
        width: Math.max(rect.width, 180)
      })
    }, [options.length])

    useEffect(() => {
      if (!isOpen) return
      updatePosition()
      const activeIdx = options.findIndex((o) => o.value === value)
      setHighlightedIdx(activeIdx >= 0 ? activeIdx : 0)

      const onPointerDown = (e: MouseEvent) => {
        const target = e.target as Node | null
        if (
          triggerRef.current?.contains(target) ||
          menuRef.current?.contains(target)
        ) {
          return
        }
        setIsOpen(false)
      }

      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          setIsOpen(false)
          triggerRef.current?.focus()
        } else if (e.key === 'ArrowDown') {
          e.preventDefault()
          setHighlightedIdx((prev) => (prev + 1) % Math.max(1, options.length))
        } else if (e.key === 'ArrowUp') {
          e.preventDefault()
          setHighlightedIdx((prev) => (prev <= 0 ? options.length - 1 : prev - 1))
        } else if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          if (highlightedIdx >= 0 && options[highlightedIdx]) {
            onChange(options[highlightedIdx].value)
            setIsOpen(false)
            triggerRef.current?.focus()
          }
        }
      }

      document.addEventListener('mousedown', onPointerDown, true)
      window.addEventListener('keydown', onKeyDown, true)
      window.addEventListener('resize', updatePosition)
      window.addEventListener('scroll', updatePosition, true)
      return () => {
        document.removeEventListener('mousedown', onPointerDown, true)
        window.removeEventListener('keydown', onKeyDown, true)
        window.removeEventListener('resize', updatePosition)
        window.removeEventListener('scroll', updatePosition, true)
      }
    }, [isOpen, options, value, highlightedIdx, onChange, updatePosition])

    return (
      <div className={`settings-custom-select ${className}`}>
        <select
          className="settings-custom-select-native"
          value={value}
          disabled={disabled}
          aria-label={ariaLabel}
          tabIndex={-1}
          onChange={(e) => onChange(e.target.value)}
        >
          {options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <button
          ref={triggerRef}
          type="button"
          className={`settings-custom-select-trigger${isOpen ? ' is-open' : ''}`}
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={isOpen}
          onClick={() => !disabled && setIsOpen((prev) => !prev)}
        >
          <span className="settings-custom-select-label">
            {selectedOption?.label || 'Select...'}
          </span>
          <ChevronDown size={13} className="settings-custom-select-chevron" />
        </button>

        {isOpen &&
          menuPos &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              ref={menuRef}
              className="settings-custom-select-menu"
              role="listbox"
              style={{
                top: `${menuPos.top}px`,
                left: `${menuPos.left}px`,
                width: `${menuPos.width}px`
              }}
            >
              {options.map((opt, idx) => {
                const isSelected = opt.value === value
                const isHighlighted = idx === highlightedIdx
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`settings-custom-select-item${isSelected ? ' is-selected' : ''}${isHighlighted ? ' is-highlighted' : ''}`}
                    onMouseEnter={() => setHighlightedIdx(idx)}
                    onClick={() => {
                      onChange(opt.value)
                      setIsOpen(false)
                      triggerRef.current?.focus()
                    }}
                  >
                    <span className="settings-custom-select-item-label" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '1px' }}>
                      <span>{opt.label}</span>
                      {opt.description && (
                        <span style={{ fontSize: '10.5px', opacity: 0.65, fontWeight: 400, whiteSpace: 'normal', lineHeight: 1.3 }}>
                          {opt.description}
                        </span>
                      )}
                    </span>
                    {isSelected && <Check size={12} strokeWidth={2.5} className="settings-custom-select-check" />}
                  </button>
                )
              })}
            </div>,
            document.body
          )}
      </div>
    )
  }
)

SettingSelect.displayName = 'SettingSelect'
export default SettingSelect
