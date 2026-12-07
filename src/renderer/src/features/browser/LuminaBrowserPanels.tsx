/**
 * LuminaBrowserPanels.tsx
 *
 * Slide-in browser utility panels: Browsing History (with SQLite FTS5 search)
 * and Saved Site Logins (stored in app-config.json with one-click autofill).
 *
 * Project standard: please keep files under 700 lines (and never go beyond 800 lines).
 * If another browser panel is added later, give it its own focused file.
 */

import React, { useEffect, useMemo, useState } from 'react'
import {
  Clock,
  Copy,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Search,
  Sparkles,
  Trash2,
  X
} from 'lucide-react'
import {
  getFaviconUrl,
  normalizeDomain,
  type BrowserHistoryItem,
  type BrowserSavedAccount
} from './utils/browserUrl'

export interface LuminaBrowserHistoryPanelProps {
  history: BrowserHistoryItem[]
  searchHistory: (query: string, limit?: number) => Promise<BrowserHistoryItem[]>
  onNavigate: (url: string) => void
  onRemoveItem: (url: string, id?: number) => void
  onClearAll: () => void
  onClose: () => void
}

/** Renders the searchable Browsing History panel backed by SQLite FTS5 with per-item removal. */
export const LuminaBrowserHistoryPanel: React.FC<LuminaBrowserHistoryPanelProps> = ({
  history,
  searchHistory,
  onNavigate,
  onRemoveItem,
  onClearAll,
  onClose
}) => {
  const [historyFilter, setHistoryFilter] = useState('')
  const [ftsHistoryResults, setFtsHistoryResults] = useState<BrowserHistoryItem[] | null>(null)

  // Fast SQLite FTS5 search whenever the History filter query changes
  useEffect(() => {
    const q = historyFilter.trim()
    if (!q) {
      setFtsHistoryResults(null)
      return
    }
    let cancelled = false
    searchHistory(q, 150).then((rows) => {
      if (!cancelled) setFtsHistoryResults(rows)
    })
    return () => {
      cancelled = true
    }
  }, [historyFilter, history, searchHistory])

  const filteredHistory = useMemo(() => {
    const q = historyFilter.trim()
    if (!q) return history
    if (ftsHistoryResults !== null) return ftsHistoryResults
    const ql = q.toLowerCase()
    return history.filter(
      (h) =>
        h.title.toLowerCase().includes(ql) ||
        h.url.toLowerCase().includes(ql) ||
        (h.searchQuery && h.searchQuery.toLowerCase().includes(ql))
    )
  }, [history, historyFilter, ftsHistoryResults])

  return (
    <div className="lumina-browser-panel">
      <div className="lumina-browser-panel-header">
        <div className="lumina-browser-panel-title">
          <Clock size={15} />
          <span>Browsing History</span>
          <span className="lumina-browser-panel-meta">
            {history.length} {history.length === 1 ? 'item' : 'items'}
          </span>
        </div>
        <div className="lumina-browser-panel-actions">
          {history.length > 0 && (
            <button
              type="button"
              className="lumina-browser-text-btn is-danger"
              onClick={onClearAll}
            >
              <Trash2 size={12} /> Clear All
            </button>
          )}
          <button
            type="button"
            className="lumina-browser-icon-btn"
            aria-label="Close history"
            onClick={onClose}
          >
            <X size={14} />
          </button>
        </div>
      </div>

      <div className="lumina-browser-panel-search">
        <Search size={13} />
        <input
          type="text"
          value={historyFilter}
          onChange={(e) => setHistoryFilter(e.target.value)}
          placeholder="Filter history by title or URL..."
          autoFocus
        />
      </div>

      <div className="lumina-browser-panel-list">
        {filteredHistory.length === 0 ? (
          <div className="lumina-browser-panel-empty">
            {history.length === 0 ? 'No browsing history yet.' : 'No matching history entries.'}
          </div>
        ) : (
          filteredHistory.map((item) => {
            const fav = getFaviconUrl(item.url)
            return (
              <div key={item.id ?? item.url} className="lumina-browser-list-row">
                <button
                  type="button"
                  className="lumina-browser-list-main"
                  onClick={() => onNavigate(item.url)}
                >
                  {fav ? (
                    <img src={fav} alt="" className="lumina-browser-tab-favicon" />
                  ) : (
                    <Globe size={13} className="lumina-browser-tab-icon" />
                  )}
                  <div className="lumina-browser-list-text">
                    <span className="lumina-browser-list-title">{item.title}</span>
                    <span className="lumina-browser-list-sub">{item.url}</span>
                  </div>
                </button>
                <span
                  className={`lumina-browser-visit-badge${item.visits > 1 ? ' is-repeat' : ''}`}
                  title={`Visited ${item.visits} ${item.visits === 1 ? 'time' : 'times'}`}
                >
                  {item.visits}×
                </span>
                <button
                  type="button"
                  className="lumina-browser-icon-btn"
                  aria-label="Remove history item"
                  onClick={() => {
                    onRemoveItem(item.url, item.id)
                    setFtsHistoryResults((prev) =>
                      prev
                        ? prev.filter(
                            (h) =>
                              (item.id !== undefined ? h.id !== item.id : true) &&
                              h.url !== item.url
                          )
                        : null
                    )
                  }}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}

export interface LuminaBrowserAccountsPanelProps {
  savedAccounts: BrowserSavedAccount[]
  activeDomain: string
  activeTabTitle?: string
  activeTabUrl?: string
  onSaveAccount: (account: {
    domain: string
    label: string
    username: string
    password: string
    loginUrl: string
  }) => void
  onAutofillAccount: (account: BrowserSavedAccount) => void
  onCopyText: (text: string, label: string) => void
  onDeleteAccount: (id: string) => void
  onClose: () => void
}

/** Renders the Saved Site Logins panel for storing credentials and triggering one-click autofill. */
export const LuminaBrowserAccountsPanel: React.FC<LuminaBrowserAccountsPanelProps> = ({
  savedAccounts,
  activeDomain,
  activeTabTitle,
  activeTabUrl,
  onSaveAccount,
  onAutofillAccount,
  onCopyText,
  onDeleteAccount,
  onClose
}) => {
  const [accDomain, setAccDomain] = useState(activeDomain)
  const [accLabel, setAccLabel] = useState(activeTabTitle || activeDomain)
  const [accUsername, setAccUsername] = useState('')
  const [accPassword, setAccPassword] = useState('')
  const [showAccPassword, setShowAccPassword] = useState(false)
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({})

  // Pre-fill account domain when navigating to a site while panel is open
  useEffect(() => {
    if (activeDomain && !accDomain) {
      setAccDomain(activeDomain)
      setAccLabel(activeTabTitle || activeDomain)
    }
  }, [activeDomain, accDomain, activeTabTitle])

  /** Validates and saves the new site login form into `app-config.json`. */
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!accDomain.trim() || !accUsername.trim()) return
    onSaveAccount({
      domain: accDomain.trim(),
      label: accLabel.trim() || accDomain.trim(),
      username: accUsername.trim(),
      password: accPassword,
      loginUrl: activeTabUrl || `https://${normalizeDomain(accDomain)}`
    })
    setAccUsername('')
    setAccPassword('')
  }

  return (
    <div className="lumina-browser-panel">
      <div className="lumina-browser-panel-header">
        <div className="lumina-browser-panel-title">
          <KeyRound size={15} />
          <span>Saved Site Logins</span>
          <span className="lumina-browser-panel-meta">Stored in app-config.json</span>
        </div>
        <button
          type="button"
          className="lumina-browser-icon-btn"
          aria-label="Close saved logins"
          onClick={onClose}
        >
          <X size={14} />
        </button>
      </div>

      <form className="lumina-browser-account-form" onSubmit={handleSubmit}>
        <input
          type="text"
          placeholder="Site domain (e.g. github.com)"
          value={accDomain}
          onChange={(e) => setAccDomain(e.target.value)}
          required
        />
        <input
          type="text"
          placeholder="Label (optional, e.g. Work GitHub)"
          value={accLabel}
          onChange={(e) => setAccLabel(e.target.value)}
        />
        <input
          type="text"
          placeholder="Email or username"
          value={accUsername}
          onChange={(e) => setAccUsername(e.target.value)}
          required
        />
        <div className="lumina-browser-password-field">
          <input
            type={showAccPassword ? 'text' : 'password'}
            placeholder="Password (optional)"
            value={accPassword}
            onChange={(e) => setAccPassword(e.target.value)}
          />
          <button
            type="button"
            className="lumina-browser-icon-btn"
            aria-label={showAccPassword ? 'Hide password' : 'Show password'}
            onClick={() => setShowAccPassword((v) => !v)}
          >
            {showAccPassword ? <EyeOff size={13} /> : <Eye size={13} />}
          </button>
        </div>
        <button type="submit" className="lumina-browser-primary-btn">
          Save Login
        </button>
      </form>

      <div className="lumina-browser-panel-list">
        {savedAccounts.length === 0 ? (
          <div className="lumina-browser-panel-empty">
            No saved logins yet. Add a site above to save details to app-config.json and enable
            one-click autofill.
          </div>
        ) : (
          savedAccounts.map((acc) => {
            const isRevealed = Boolean(revealedIds[acc.id])
            return (
              <div key={acc.id} className="lumina-browser-account-row">
                <div className="lumina-browser-list-text">
                  <span className="lumina-browser-list-title">
                    {acc.label} <small>({acc.domain})</small>
                  </span>
                  <span className="lumina-browser-list-sub">
                    {acc.username}
                    {acc.password ? ` · ${isRevealed ? acc.password : '••••••••'}` : ''}
                  </span>
                </div>
                <div className="lumina-browser-account-actions">
                  <button
                    type="button"
                    className="lumina-browser-text-btn"
                    title="Fill into current page"
                    onClick={() => onAutofillAccount(acc)}
                  >
                    <Sparkles size={12} /> Fill
                  </button>
                  <button
                    type="button"
                    className="lumina-browser-icon-btn"
                    title="Copy username"
                    onClick={() => onCopyText(acc.username, 'username')}
                  >
                    <Copy size={12} />
                  </button>
                  {acc.password && (
                    <button
                      type="button"
                      className="lumina-browser-icon-btn"
                      title={isRevealed ? 'Hide password' : 'Reveal password'}
                      onClick={() =>
                        setRevealedIds((prev) => ({ ...prev, [acc.id]: !prev[acc.id] }))
                      }
                    >
                      {isRevealed ? <EyeOff size={12} /> : <Eye size={12} />}
                    </button>
                  )}
                  <button
                    type="button"
                    className="lumina-browser-icon-btn"
                    title="Delete saved login"
                    onClick={() => onDeleteAccount(acc.id)}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
