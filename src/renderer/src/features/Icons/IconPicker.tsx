/**
 * ============================================================================
 * IconPicker Component
 * ============================================================================
 * Compact, instant, MetaProfile-aligned floating popover for selecting
 * file & folder icons (Lucide outline icons + native emojis).
 * Zero lazy-load stall, crisp 8-column grid, instant search & keyboard nav.
 * ============================================================================
 */

import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { Search, X, Sparkles } from 'lucide-react'
import { getLucideIconByName } from './iconRegistry'
import { useDraggableSurface } from '../../ui/useDraggableSurface'
import { EMOJI_INDEX, type IconIndexEntry } from './icons'
import { NATIVE_EMOJI_GROUPS } from '../Editor/meta/MetaProfile'
import './IconPicker.css'

type PickerTab = 'icons' | 'emojis'

interface IconItemProps {
  item: IconIndexEntry
  index: number
  isActive: boolean
  isFocused: boolean
  onSelect: (iconChar: string, index: number) => void
}

export interface IconPickerProps {
  isOpen: boolean
  onClose: () => void
  currentIcon?: string | null
  onSelect(iconChar: string | null): void
}

const IconItem = React.memo<IconItemProps>(({ item, index, isActive, isFocused, onSelect }) => {
  const IconComponent = item.isLucide ? getLucideIconByName(item.char) : null

  const handleClick = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      e.stopPropagation()
      onSelect(item.char, index)
    },
    [item.char, index, onSelect]
  )

  return (
    <button
      id={`icon-swatch-${index}`}
      type="button"
      className={`icon-picker-cell${isActive ? ' is-selected' : ''}${isFocused ? ' is-focused' : ''}`}
      onClick={handleClick}
      title={item.name}
    >
      {IconComponent ? (
        <IconComponent size={15} strokeWidth={1.6} />
      ) : (
        <Sparkles size={15} strokeWidth={1.6} />
      )}
    </button>
  )
})

IconItem.displayName = 'IconItem'

const IconPicker: React.FC<IconPickerProps> = ({ isOpen, onClose, currentIcon, onSelect }) => {
  const [activeTab, setActiveTab] = useState<PickerTab>('icons')
  const [search, setSearch] = useState('')
  const [selectedIndex, setSelectedIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const wasOpenRef = useRef(false)
  const {
    surfaceRef: popoverRef,
    posRef,
    handleDragStart,
    resetPosition
  } = useDraggableSurface<HTMLDivElement>()

  const filteredIcons = useMemo(() => {
    const term = search.toLowerCase().trim()
    if (!term) return EMOJI_INDEX
    const terms = term.split(' ').filter(Boolean)
    return EMOJI_INDEX.filter((item) => terms.every((t) => item.searchString.includes(t)))
  }, [search])

  // Reset search, drag position & focus input when opening
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      setSearch('')
      resetPosition()
      const isExistingEmoji =
        Boolean(currentIcon) &&
        NATIVE_EMOJI_GROUPS.some((g) => g.emojis.includes(currentIcon as string))
      setActiveTab(isExistingEmoji ? 'emojis' : 'icons')

      const initialIdx = currentIcon
        ? EMOJI_INDEX.findIndex((item) => item.char === currentIcon)
        : 0
      setSelectedIndex(initialIdx >= 0 ? initialIdx : 0)

      const timer = setTimeout(() => {
        inputRef.current?.focus({ preventScroll: true })
      }, 10)
      wasOpenRef.current = true
      return () => clearTimeout(timer)
    } else if (!isOpen) {
      wasOpenRef.current = false
    }
    return undefined
  }, [isOpen, currentIcon, resetPosition])

  useEffect(() => {
    setSelectedIndex(0)
  }, [search])

  // Scroll focused icon into view on keyboard navigation
  useEffect(() => {
    if (isOpen && activeTab === 'icons') {
      const el = document.getElementById(`icon-swatch-${selectedIndex}`)
      if (el) el.scrollIntoView({ block: 'nearest' })
    }
  }, [selectedIndex, isOpen, activeTab])

  // Keyboard navigation (Escape, Arrow keys, Enter)
  useEffect(() => {
    if (!isOpen) return

    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' || e.key === 'Esc') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
        return
      }

      if (activeTab !== 'icons' || filteredIcons.length === 0) return

      const columns = 8
      if (e.key === 'ArrowRight') {
        e.preventDefault()
        setSelectedIndex((prev) => Math.min(filteredIcons.length - 1, prev + 1))
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        setSelectedIndex((prev) => Math.max(0, prev - 1))
      } else if (e.key === 'ArrowDown') {
        e.preventDefault()
        setSelectedIndex((prev) => Math.min(filteredIcons.length - 1, prev + columns))
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        setSelectedIndex((prev) => Math.max(0, prev - columns))
      } else if (e.key === 'Enter') {
        e.preventDefault()
        if (filteredIcons[selectedIndex]) {
          onSelect(filteredIcons[selectedIndex].char)
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown, { capture: true })
    return () => window.removeEventListener('keydown', handleKeyDown, { capture: true })
  }, [isOpen, activeTab, filteredIcons, selectedIndex, onSelect, onClose])

  const handleSelectIcon = useCallback(
    (iconChar: string, idx?: number) => {
      if (idx !== undefined) setSelectedIndex(idx)
      onSelect(iconChar)
    },
    [onSelect]
  )

  if (!isOpen) return null

  return createPortal(
    <div className="icon-picker-backdrop" onClick={onClose}>
      <div
        ref={popoverRef}
        className="icon-picker-popover"
        role="dialog"
        aria-modal="true"
        aria-label="Choose an icon"
        onClick={(e) => e.stopPropagation()}
        style={{
          transform: `translate3d(${posRef.current.x}px, ${posRef.current.y}px, 0)`
        }}
      >
        {/* Draggable Feather-Light Header */}
        <div
          className="icon-picker-header"
          onMouseDown={handleDragStart}
          style={{ cursor: 'grab' }}
        >
          <div className="icon-picker-header-left">
            <span className="icon-picker-title">Choose Icon</span>
            <span className="icon-picker-count">{filteredIcons.length} icons</span>
          </div>
          <div className="icon-picker-header-right">
            {currentIcon && (
              <button
                type="button"
                className="icon-picker-remove-btn"
                onClick={() => onSelect(null)}
              >
                Remove
              </button>
            )}
            <button
              type="button"
              className="icon-picker-close-btn"
              onClick={onClose}
              aria-label="Close Icons (Esc)"
              title="Close (Esc)"
            >
              <X size={14} />
            </button>
          </div>
        </div>

        {/* Mode Tabs (Icons / Emojis) + Compact Search */}
        <div className="icon-picker-controls">
          <div className="icon-picker-tabs" role="tablist" aria-label="Icon style">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'icons'}
              className={`icon-picker-tab${activeTab === 'icons' ? ' active' : ''}`}
              onClick={() => setActiveTab('icons')}
            >
              Icons
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'emojis'}
              className={`icon-picker-tab${activeTab === 'emojis' ? ' active' : ''}`}
              onClick={() => setActiveTab('emojis')}
            >
              Emojis
            </button>
          </div>

          {activeTab === 'icons' && (
            <div className="icon-picker-search-wrap">
              <Search size={12} className="icon-picker-search-icon" />
              <input
                ref={inputRef}
                type="text"
                className="icon-picker-search-input"
                placeholder="Search icons..."
                aria-label="Search icons"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <button
                  type="button"
                  className="icon-picker-search-clear"
                  onClick={() => setSearch('')}
                  title="Clear search"
                  aria-label="Clear search"
                >
                  <X size={11} />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Scrollable Grid Body */}
        <div className="icon-picker-body">
          {activeTab === 'icons' ? (
            filteredIcons.length > 0 ? (
              <div className="icon-picker-grid">
                {filteredIcons.map((item, idx) => (
                  <IconItem
                    key={item.char}
                    item={item}
                    index={idx}
                    isActive={currentIcon === item.char}
                    isFocused={idx === selectedIndex}
                    onSelect={handleSelectIcon}
                  />
                ))}
              </div>
            ) : (
              <div className="icon-picker-empty">
                <span>No icons found for &ldquo;{search}&rdquo;</span>
                <button
                  type="button"
                  className="icon-picker-clear-link"
                  onClick={() => setSearch('')}
                >
                  Clear search
                </button>
              </div>
            )
          ) : (
            <div className="icon-picker-emoji-groups">
              {NATIVE_EMOJI_GROUPS.map((group) => (
                <div key={group.label} className="icon-picker-emoji-group">
                  <div className="icon-picker-group-label">{group.label}</div>
                  <div className="icon-picker-grid">
                    {group.emojis.map((em) => (
                      <button
                        key={em}
                        type="button"
                        className={`icon-picker-cell is-emoji${currentIcon === em ? ' is-selected' : ''}`}
                        onClick={() => handleSelectIcon(em)}
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Compact Footer */}
        <div className="icon-picker-footer">
          <span>
            {activeTab === 'icons'
              ? `Showing ${filteredIcons.length} of ${EMOJI_INDEX.length}`
              : 'Native Emojis'}
          </span>
          <span className="icon-picker-hint">Esc to close</span>
        </div>
      </div>
    </div>,
    document.body
  )
}

export default React.memo(IconPicker)
