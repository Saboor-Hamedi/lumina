/**
 * LuminaBrowserHome.tsx
 *
 * Start Page view shown for blank tabs: omnibox search with keyboard-navigable
 * suggestions, search engine switcher, quick bookmarks, and bang hints.
 *
 * Project standard: please keep files under 700 lines (and never go beyond 800 lines).
 * Keep this start page lightweight and split out new widgets if it starts growing.
 */

import React, { useMemo, useState } from 'react'
import { Globe, Search } from 'lucide-react'
import {
  BROWSER_SEARCH_ENGINES,
  QUICK_BOOKMARKS,
  SEARCH_BANGS,
  buildOmniboxSuggestions,
  type BrowserHistoryItem,
  type BrowserSavedAccount,
  type BrowserSearchEngine
} from './utils/browserUrl'

export interface LuminaBrowserHomeProps {
  searchEngine: BrowserSearchEngine
  activeEngineLabel: string
  history: BrowserHistoryItem[]
  savedAccounts: BrowserSavedAccount[]
  onSelectSearchEngine: (engine: BrowserSearchEngine) => void
  onNavigate: (target: string) => void
}

/** Renders the blank-tab Start Page with omnibox search suggestions, engine pills, and bookmarks. */
export const LuminaBrowserHome: React.FC<LuminaBrowserHomeProps> = ({
  searchEngine,
  activeEngineLabel,
  history,
  savedAccounts,
  onSelectSearchEngine,
  onNavigate
}) => {
  const [homeQuery, setHomeQuery] = useState('')
  const [selectedSuggestionIdx, setSelectedSuggestionIdx] = useState(-1)

  const homeSuggestions = useMemo(
    () => buildOmniboxSuggestions(homeQuery, history, savedAccounts, 6),
    [homeQuery, history, savedAccounts]
  )

  /** Navigates to the highlighted suggestion or submits the raw search query. */
  const handleHomeSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (selectedSuggestionIdx >= 0 && homeSuggestions[selectedSuggestionIdx]) {
      onNavigate(homeSuggestions[selectedSuggestionIdx].url)
      setHomeQuery('')
      setSelectedSuggestionIdx(-1)
      return
    }
    if (!homeQuery.trim()) return
    onNavigate(homeQuery)
    setHomeQuery('')
    setSelectedSuggestionIdx(-1)
  }

  /** Handles ArrowUp, ArrowDown, and Escape navigation across omnibox suggestions. */
  const handleHomeInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!homeSuggestions.length) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setSelectedSuggestionIdx((prev) => (prev + 1) % homeSuggestions.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setSelectedSuggestionIdx((prev) => (prev <= 0 ? homeSuggestions.length - 1 : prev - 1))
    } else if (e.key === 'Escape') {
      setSelectedSuggestionIdx(-1)
    }
  }

  return (
    <div className="lumina-browser-home">
      <div className="lumina-browser-home-brand">
        <Globe size={24} />
        <span>Lumina Browser</span>
      </div>

      <div className="lumina-browser-home-search-wrap">
        <form className="lumina-browser-home-search" onSubmit={handleHomeSearchSubmit}>
          <Search size={16} className="lumina-browser-omnibox-icon" />
          <input
            type="text"
            className="lumina-browser-home-input"
            value={homeQuery}
            onChange={(e) => {
              setHomeQuery(e.target.value)
              setSelectedSuggestionIdx(-1)
            }}
            onKeyDown={handleHomeInputKeyDown}
            placeholder={`Search with ${activeEngineLabel} or type @yt, @gh, @wiki...`}
            aria-label="Search the web"
            autoFocus
          />
        </form>

        {homeSuggestions.length > 0 && (
          <div className="lumina-browser-suggestions" role="listbox">
            {homeSuggestions.map((item, idx) => (
              <button
                key={item.url}
                type="button"
                role="option"
                aria-selected={idx === selectedSuggestionIdx}
                className={`lumina-browser-suggestion-item${idx === selectedSuggestionIdx ? ' is-selected' : ''}`}
                onClick={() => {
                  onNavigate(item.url)
                  setHomeQuery('')
                }}
              >
                <span className="lumina-browser-suggestion-title">{item.title}</span>
                <span className="lumina-browser-suggestion-sub">{item.subtitle}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="lumina-browser-engine-pills" role="group" aria-label="Search Engine">
        {BROWSER_SEARCH_ENGINES.map((eng) => (
          <button
            key={eng.id}
            type="button"
            className={`lumina-browser-engine-pill${searchEngine === eng.id ? ' is-active' : ''}`}
            onClick={() => onSelectSearchEngine(eng.id)}
          >
            {eng.label}
          </button>
        ))}
      </div>

      <div className="lumina-browser-bookmarks">
        {QUICK_BOOKMARKS.map((bm) => (
          <button
            key={bm.url}
            type="button"
            className="lumina-browser-bookmark-card"
            onClick={() => onNavigate(bm.url)}
          >
            <img
              src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(bm.domain)}&sz=32`}
              alt=""
            />
            <span>{bm.label}</span>
          </button>
        ))}
      </div>

      <div className="lumina-browser-bang-hint">
        Quick search:{' '}
        {SEARCH_BANGS.slice(4).map((b) => (
          <code key={b.prefix}>{b.prefix}</code>
        ))}
      </div>
    </div>
  )
}
