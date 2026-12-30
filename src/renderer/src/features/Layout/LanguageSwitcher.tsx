/**
 * Project Structure Standard: features/Layout/LanguageSwitcher.tsx
 * Compact, zero-jank TitleBar language switcher popover supporting all installed locales.
 * Uses a portaled Islands menu so it never gets clipped by TitleBar or Backdrop framing.
 */

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, Loader2, Search, X } from 'lucide-react'
import { SUPPORTED_LANGUAGES, useI18n, LanguageFlag } from '../../core/i18n'
import ToolTip from '../../components/atoms/ToolTip'
import './css/languageSwitcher.css'

export interface LanguageSwitcherProps {
  isHidden?: boolean
}

export const LanguageSwitcher: React.FC<LanguageSwitcherProps> = React.memo(({ isHidden = false }) => {
  const { language, meta, isLoading, setLanguage, t } = useI18n()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIdx, setActiveIdx] = useState(0)
  const btnRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const searchRef = useRef<HTMLInputElement | null>(null)
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([])
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 38, left: 0 })

  const showSearch = SUPPORTED_LANGUAGES.length > 6
  const filteredLanguages = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return SUPPORTED_LANGUAGES
    const tokens = q.split(/\s+/).filter(Boolean)
    return SUPPORTED_LANGUAGES.filter((l) => {
      const haystack = `${l.nativeName} ${l.englishName} ${l.code} ${l.shortCode}`.toLowerCase()
      return tokens.every((tok) => haystack.includes(tok))
    })
  }, [query])

  useEffect(() => {
    setActiveIdx(0)
  }, [query])

  useEffect(() => {
    if (!open || !query) return
    const el = itemRefs.current[activeIdx]
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' })
    }
  }, [activeIdx, open, query])

  useEffect(() => {
    if (!open) setQuery('')
    else if (showSearch) {
      requestAnimationFrame(() => searchRef.current?.focus({ preventScroll: true }))
    }
  }, [open, showSearch])

  useEffect(() => {
    if (isHidden) setOpen(false)
  }, [isHidden])

  useLayoutEffect(() => {
    if (!open) return
    const updatePosition = () => {
      const btn = btnRef.current
      if (!btn) return
      const rect = btn.getBoundingClientRect()
      const menuW = menuRef.current?.offsetWidth || 196
      const vw = document.documentElement.clientWidth || window.innerWidth
      const left = Math.max(8, Math.min(rect.right - menuW, vw - menuW - 8))
      setCoords({ top: Math.round(rect.bottom + 6), left: Math.round(left) })
    }
    updatePosition()
    window.addEventListener('resize', updatePosition)
    return () => window.removeEventListener('resize', updatePosition)
  }, [open])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null
      if (!target) return
      if (menuRef.current?.contains(target) || btnRef.current?.contains(target)) return
      setOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setOpen(false)
        btnRef.current?.focus({ preventScroll: true })
      }
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [open])

  return (
    <div className="titlebar-lang-wrap">
      <ToolTip text={`${t('language.switchTooltip')} (${meta.nativeName})`} position="bottom">
        <button
          ref={btnRef}
          type="button"
          className={`control-btn titlebar-lang-btn${open ? ' is-open' : ''}`}
          onClick={() => setOpen((v) => !v)}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={t('language.switchTooltip')}
          aria-busy={isLoading || undefined}
          data-testid="titlebar-language-btn"
        >
          {isLoading ? (
            <Loader2 size={12} className="titlebar-lang-spinner" aria-hidden="true" />
          ) : (
            <LanguageFlag code={meta.code} width={15} height={11} />
          )}
          <span className="titlebar-lang-code">{meta.shortCode}</span>
        </button>
      </ToolTip>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            className="titlebar-lang-menu"
            style={{ top: `${coords.top}px`, left: `${coords.left}px` }}
            role="menu"
            aria-label={t('language.menuTitle')}
            data-testid="titlebar-language-menu"
          >
            <div className="titlebar-lang-menu-head">
              <span>{t('language.menuTitle')}</span>
              <span className="titlebar-lang-menu-count">{SUPPORTED_LANGUAGES.length}</span>
            </div>
            {showSearch && (
              <div className="titlebar-lang-search">
                <Search size={11} className="titlebar-lang-search-icon" aria-hidden="true" />
                <input
                  ref={searchRef}
                  type="text"
                  className="titlebar-lang-search-input"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    const count = filteredLanguages.length
                    if (count === 0) return
                    if (e.key === 'ArrowDown') {
                      e.preventDefault()
                      setActiveIdx((i) => (i + 1) % count)
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault()
                      setActiveIdx((i) => (i - 1 + count) % count)
                    } else if (e.key === 'Home') {
                      e.preventDefault()
                      setActiveIdx(0)
                    } else if (e.key === 'End') {
                      e.preventDefault()
                      setActiveIdx(count - 1)
                    } else if (e.key === 'Enter' && filteredLanguages[activeIdx]) {
                      e.preventDefault()
                      setLanguage(filteredLanguages[activeIdx].code)
                      requestAnimationFrame(() => searchRef.current?.focus({ preventScroll: true }))
                    }
                  }}
                  placeholder={t('common.search') + '...'}
                  aria-label={t('common.search')}
                />
                {query && (
                  <button
                    type="button"
                    className="titlebar-lang-search-clear"
                    onClick={() => {
                      setQuery('')
                      searchRef.current?.focus({ preventScroll: true })
                    }}
                    aria-label={t('common.close')}
                  >
                    <X size={11} />
                  </button>
                )}
              </div>
            )}
            <div className="titlebar-lang-list seamless-scrollbar">
              {filteredLanguages.map((item, idx) => {
                const isSelected = item.code === language
                const isHighlighted = Boolean(query) && idx === activeIdx
                return (
                  <button
                    key={item.code}
                    ref={(el) => {
                      itemRefs.current[idx] = el
                    }}
                    type="button"
                    role="menuitemradio"
                    aria-checked={isSelected}
                    className={`titlebar-lang-item${isSelected ? ' is-selected' : ''}${isHighlighted ? ' is-highlighted' : ''}`}
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => {
                      setLanguage(item.code)
                      if (showSearch) {
                        requestAnimationFrame(() => searchRef.current?.focus({ preventScroll: true }))
                      }
                    }}
                  >
                    <span className="titlebar-lang-item-flag">
                      <LanguageFlag code={item.code} width={18} height={13} />
                    </span>
                    <span className="titlebar-lang-item-names" dir={item.dir}>
                      <span className="titlebar-lang-item-native">{item.nativeName}</span>
                      {item.nativeName !== item.englishName && (
                        <span className="titlebar-lang-item-sub">{item.englishName}</span>
                      )}
                    </span>
                    <span className="titlebar-lang-item-check" aria-hidden="true">
                      {isSelected &&
                        (isLoading ? (
                          <Loader2 size={12} className="titlebar-lang-spinner" />
                        ) : (
                          <Check size={13} strokeWidth={2.4} />
                        ))}
                    </span>
                  </button>
                )
              })}
              {filteredLanguages.length === 0 && (
                <div className="titlebar-lang-empty">—</div>
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  )
})

LanguageSwitcher.displayName = 'LanguageSwitcher'

export default LanguageSwitcher
