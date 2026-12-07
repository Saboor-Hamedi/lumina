/**
 * LuminaBrowserChrome.tsx
 *
 * Browser UI chrome components: the internal tab strip, navigation toolbar +
 * omnibox, bottom status bar, and zoom context menu.
 *
 * Project standard: please keep files under 700 lines (and never go beyond 800 lines).
 * Keep each chrome region clean and focused—if a section grows, move it to its own module.
 */

import React from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Clock,
  ExternalLink,
  Globe,
  Home,
  KeyRound,
  Plus,
  RotateCcw,
  RotateCw,
  Search,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut
} from 'lucide-react'
import ContextMenu from '../modals/ContextMenu'
import { MAX_HISTORY_ITEMS, type BrowserTabItem } from './utils/browserStore'
import { extractDisplayHost, getFaviconUrl } from './utils/browserUrl'
import type { BrowserPanelMode } from './LuminaBrowserNativeBridge'

export interface LuminaBrowserTabBarProps {
  tabs: BrowserTabItem[]
  activeTabId?: string
  onHeaderPointerDown?: (e: React.PointerEvent) => void
  onSelectTab: (tabId: string) => void
  onCloseTab: (tabId: string) => void
  onCreateBlankTab: () => void
  onCloseDock?: () => void
}

/** Renders the draggable browser tab strip with favicons, middle-click close, and dock controls. */
export const LuminaBrowserTabBar: React.FC<LuminaBrowserTabBarProps> = ({
  tabs,
  activeTabId,
  onHeaderPointerDown,
  onSelectTab,
  onCloseTab,
  onCreateBlankTab,
  onCloseDock
}) => (
  <div
    className={`lumina-browser-tabbar${onHeaderPointerDown ? ' is-draggable' : ''}`}
    role="tablist"
    aria-label="Lumina Browser Tabs"
    onPointerDown={onHeaderPointerDown}
    title={onHeaderPointerDown ? 'Drag to move browser to left, between, or right' : undefined}
  >
    <div className="lumina-browser-tabs-scroll">
      {tabs.map((tab) => {
        const isActive = tab.id === activeTabId
        const favicon = getFaviconUrl(tab.url)
        return (
          <div
            key={tab.id}
            role="tab"
            aria-selected={isActive}
            className={`lumina-browser-tab${isActive ? ' is-active' : ''}`}
            title={tab.url ? `${tab.title} — ${tab.url}` : 'New Tab'}
            onClick={() => onSelectTab(tab.id)}
            onMouseDown={(e) => {
              if (e.button === 1) {
                e.preventDefault()
                onCloseTab(tab.id)
              }
            }}
          >
            {favicon ? (
              <img
                src={favicon}
                alt=""
                className="lumina-browser-tab-favicon"
                onError={(e) => {
                  ;(e.currentTarget as HTMLImageElement).style.display = 'none'
                }}
              />
            ) : (
              <Globe size={12} className="lumina-browser-tab-icon" />
            )}
            <span className="lumina-browser-tab-title">
              {tab.title || extractDisplayHost(tab.url)}
            </span>
            <button
              type="button"
              className="lumina-browser-tab-close"
              aria-label={`Close ${tab.title || 'tab'}`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation()
                onCloseTab(tab.id)
              }}
            >
              <X size={11} />
            </button>
          </div>
        )
      })}
    </div>

    <div className="lumina-browser-tabbar-actions">
      <button
        type="button"
        className="lumina-browser-new-tab-btn"
        title="New browser tab (Ctrl+T)"
        aria-label="New browser tab"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={onCreateBlankTab}
      >
        <Plus size={14} />
      </button>

      {onCloseDock && (
        <button
          type="button"
          className="lumina-browser-dock-close-btn"
          title="Close Lumina Browser"
          aria-label="Close Lumina Browser"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            onCloseDock()
          }}
        >
          <X size={13} />
        </button>
      )}
    </div>
  </div>
)

export interface LuminaBrowserToolbarProps {
  activeTabUrl?: string
  activeEngineLabel: string
  activeDomain: string
  activePanel: BrowserPanelMode
  isPageLoading: boolean
  addressInput: string
  omniboxRef: React.RefObject<HTMLInputElement | null>
  matchingAccountsCount: number
  historyCount: number
  onAddressChange: (value: string) => void
  onOmniboxSubmit: (e: React.FormEvent) => void
  onHistoryNav: (action: 'back' | 'forward' | 'reload') => void
  onGoHome: () => void
  onTogglePanel: (panel: 'accounts' | 'history') => void
  onOpenExternal: () => void
  onOpenContextMenu: (coords: { x: number; y: number }) => void
}

/** Renders back/forward/reload/home controls, the URL/search omnibox, and panel toggle buttons. */
export const LuminaBrowserToolbar: React.FC<LuminaBrowserToolbarProps> = ({
  activeTabUrl,
  activeEngineLabel,
  activeDomain,
  activePanel,
  isPageLoading,
  addressInput,
  omniboxRef,
  matchingAccountsCount,
  historyCount,
  onAddressChange,
  onOmniboxSubmit,
  onHistoryNav,
  onGoHome,
  onTogglePanel,
  onOpenExternal,
  onOpenContextMenu
}) => (
  <div
    className="lumina-browser-toolbar"
    onContextMenu={(e) => {
      if ((e.target as HTMLElement).closest('input')) return
      e.preventDefault()
      e.stopPropagation()
      onOpenContextMenu({ x: e.clientX, y: e.clientY })
    }}
  >
    <div className="lumina-browser-nav-group">
      <button
        type="button"
        className="lumina-browser-icon-btn"
        title="Back"
        aria-label="Back"
        disabled={!activeTabUrl}
        onClick={() => onHistoryNav('back')}
      >
        <ArrowLeft size={14} />
      </button>
      <button
        type="button"
        className="lumina-browser-icon-btn"
        title="Forward"
        aria-label="Forward"
        disabled={!activeTabUrl}
        onClick={() => onHistoryNav('forward')}
      >
        <ArrowRight size={14} />
      </button>
      <button
        type="button"
        className="lumina-browser-icon-btn"
        title={isPageLoading ? 'Loading…' : 'Reload'}
        aria-label="Reload"
        disabled={!activeTabUrl}
        onClick={() => onHistoryNav('reload')}
      >
        <RotateCw size={13} className={isPageLoading ? 'lumina-browser-spin' : undefined} />
      </button>
      <button
        type="button"
        className="lumina-browser-icon-btn"
        title="Start Page"
        aria-label="Start Page"
        onClick={onGoHome}
      >
        <Home size={13} />
      </button>
    </div>

    <form className="lumina-browser-omnibox" onSubmit={onOmniboxSubmit}>
      {activeTabUrl ? (
        <Globe size={13} className="lumina-browser-omnibox-icon" />
      ) : (
        <Search size={13} className="lumina-browser-omnibox-icon" />
      )}
      <input
        ref={omniboxRef}
        type="text"
        className="lumina-browser-omnibox-input"
        value={addressInput}
        onChange={(e) => onAddressChange(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        placeholder={`Search ${activeEngineLabel}, enter URL, or use @yt @gh @wiki...`}
        aria-label="Browser address or search"
        spellCheck={false}
      />
    </form>

    <div className="lumina-browser-nav-group">
      <button
        type="button"
        className={`lumina-browser-icon-btn${activePanel === 'accounts' ? ' is-active' : ''}`}
        title={
          matchingAccountsCount > 0
            ? `Saved Logins (${matchingAccountsCount} for ${activeDomain})`
            : 'Saved Logins (stored in app-config.json)'
        }
        aria-label="Saved Logins"
        onClick={() => onTogglePanel('accounts')}
      >
        <KeyRound size={13} />
        {matchingAccountsCount > 0 && (
          <span className="lumina-browser-badge">{matchingAccountsCount}</span>
        )}
      </button>

      <button
        type="button"
        className={`lumina-browser-icon-btn${activePanel === 'history' ? ' is-active' : ''}`}
        title={`History (${historyCount}/${MAX_HISTORY_ITEMS}) — Ctrl+H`}
        aria-label="Browsing History"
        onClick={() => onTogglePanel('history')}
      >
        <Clock size={13} />
      </button>

      <button
        type="button"
        className="lumina-browser-icon-btn"
        title="Open in external browser"
        aria-label="Open in external browser"
        disabled={!activeTabUrl}
        onClick={onOpenExternal}
      >
        <ExternalLink size={13} />
      </button>
    </div>
  </div>
)

export interface LuminaBrowserStatusBarProps {
  activeTabUrl?: string
  isPageLoading: boolean
  effectiveZoom: number
  zoomMode: 'auto' | 'manual'
  toolbarMenu: { x: number; y: number } | null
  onCloseToolbarMenu: () => void
  onOpenToolbarMenu: (coords: { x: number; y: number }) => void
  onStepZoom: (direction: -1 | 1) => void
  onApplyManualZoom: (zoom: number) => void
  onResetAutoZoom: () => void
  onOpenExternal: () => void
}

/** Renders the 28px bottom status bar (host, loading indicator, zoom button) and zoom context menu. */
export const LuminaBrowserStatusBar: React.FC<LuminaBrowserStatusBarProps> = ({
  activeTabUrl,
  isPageLoading,
  effectiveZoom,
  zoomMode,
  toolbarMenu,
  onCloseToolbarMenu,
  onOpenToolbarMenu,
  onStepZoom,
  onApplyManualZoom,
  onResetAutoZoom,
  onOpenExternal
}) => (
  <>
    <div
      className="lumina-browser-statusbar"
      role="status"
      aria-label="Browser Status Bar"
      onContextMenu={(e) => {
        e.preventDefault()
        onOpenToolbarMenu({ x: e.clientX, y: e.clientY })
      }}
    >
      <div className="lumina-browser-statusbar-left">
        <span className="lumina-browser-statusbar-host">
          <Globe size={11} />
          <span>{activeTabUrl ? extractDisplayHost(activeTabUrl) : 'New Tab'}</span>
        </span>
        {isPageLoading && <span className="lumina-browser-statusbar-loading">Loading…</span>}
      </div>

      <div className="lumina-browser-statusbar-right">
        <button
          type="button"
          className="status-bar-btn"
          onClick={() => (zoomMode === 'manual' ? onResetAutoZoom() : onApplyManualZoom(1.0))}
          title={
            zoomMode === 'manual'
              ? 'Click to restore Auto Responsive Zoom'
              : 'Auto Responsive Zoom (click for 100%)'
          }
        >
          <span>{Math.round(effectiveZoom * 100)}%</span>
        </button>
        {activeTabUrl && (
          <button
            type="button"
            className="status-bar-btn"
            onClick={onOpenExternal}
            title="Open in default browser"
            aria-label="Open in default browser"
          >
            <ExternalLink size={11} />
          </button>
        )}
      </div>
    </div>

    {toolbarMenu && (
      <ContextMenu
        x={toolbarMenu.x}
        y={toolbarMenu.y}
        onClose={onCloseToolbarMenu}
        options={[
          {
            id: '__browser-zoom-header',
            type: 'custom',
            render: () => (
              <div className="status-bar-menu-header">
                <span className="status-bar-menu-title">Browser Zoom</span>
                <span className="status-bar-menu-hint">{Math.round(effectiveZoom * 100)}%</span>
              </div>
            )
          },
          {
            id: 'zoom-in',
            label: 'Zoom In',
            icon: <ZoomIn size={14} />,
            shortcut: 'Ctrl++',
            keepOpen: true,
            onClick: () => onStepZoom(1)
          },
          {
            id: 'zoom-out',
            label: 'Zoom Out',
            icon: <ZoomOut size={14} />,
            shortcut: 'Ctrl+-',
            keepOpen: true,
            onClick: () => onStepZoom(-1)
          },
          {
            id: 'zoom-reset',
            label: 'Actual Size (100%)',
            icon: <RotateCcw size={14} />,
            shortcut: 'Ctrl+0',
            onClick: () => onApplyManualZoom(1.0)
          },
          { id: '__zoom-div', type: 'divider' },
          {
            id: 'zoom-auto',
            label: 'Auto Responsive Zoom',
            icon: <Sparkles size={14} />,
            onClick: () => onResetAutoZoom()
          }
        ]}
      />
    )}
  </>
)
