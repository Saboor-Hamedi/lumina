/**
 * LuminaBrowserTab.tsx
 *
 * Main entry point for the embedded Lumina Browser surface.
 * Composes 4 focused sibling modules to keep everything modular and easy to maintain:
 *
 * - `LuminaBrowserNativeBridge.ts` — Tauri WebView IPC, overlay watcher, zoom, and geometry sync
 * - `LuminaBrowserChrome.tsx`      — Tab bar, navigation toolbar/omnibox, status bar, and zoom menu
 * - `LuminaBrowserPanels.tsx`      — Browsing History (FTS5) and Saved Site Logins panels
 * - `LuminaBrowserHome.tsx`        — Blank-tab Start Page with search suggestions and bookmarks
 *
 * Project standard: please keep files under 700 lines (and never go beyond 800 lines).
 * If this file starts getting close, extract new UI or logic into a sibling module
 * instead of letting it grow back into a monolith.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useBrowserStore } from './utils/browserStore'
import { useSettingsStore } from '../../core/store/SettingStore'
import {
  BROWSER_SEARCH_ENGINES,
  formatBrowserDisplayUrl,
  normalizeDomain,
  parseLuminaSiteDisplayUrl,
  type BrowserSavedAccount
} from './utils/browserUrl'
import {
  getNativeBrowserApi,
  useBrowserNativeWebview,
  type BrowserPanelMode
} from './LuminaBrowserNativeBridge'
import {
  LuminaBrowserStatusBar,
  LuminaBrowserTabBar,
  LuminaBrowserToolbar
} from './LuminaBrowserChrome'
import {
  LuminaBrowserAccountsPanel,
  LuminaBrowserHistoryPanel
} from './LuminaBrowserPanels'
import { LuminaBrowserHome } from './LuminaBrowserHome'
import './css/browser.css'

export interface LuminaBrowserTabProps {
  /** Whether this browser surface is currently visible (hides native WebView while dragging). */
  isSelected?: boolean
  /** Pointer-down handler on the tabbar to drag the dock between Left & Right sides. */
  onHeaderPointerDown?: (e: React.PointerEvent) => void
  /** Closes the browser dock completely (leaving Lumina AI intact). */
  onCloseDock?: () => void
}

/** Main browser surface combining native WebView sync, chrome, utility panels, and the Start Page. */
export const LuminaBrowserTab: React.FC<LuminaBrowserTabProps> = ({
  isSelected = true,
  onHeaderPointerDown,
  onCloseDock
}) => {
  const tabs = useBrowserStore((s) => s.tabs)
  const activeTabId = useBrowserStore((s) => s.activeTabId)
  const searchEngine = useBrowserStore((s) => s.searchEngine)
  const zoomMode = useBrowserStore((s) => s.zoomMode)
  const zoomFactor = useBrowserStore((s) => s.zoomFactor)
  const history = useBrowserStore((s) => s.history)
  const savedAccounts = useBrowserStore((s) => s.savedAccounts)
  const hydrated = useBrowserStore((s) => s.hydrated)
  const hydrateFromSettings = useBrowserStore((s) => s.hydrateFromSettings)
  const setActiveTab = useBrowserStore((s) => s.setActiveTab)
  const createBlankTab = useBrowserStore((s) => s.createBlankTab)
  const closeTab = useBrowserStore((s) => s.closeTab)
  const navigateTab = useBrowserStore((s) => s.navigateTab)
  const updateTabMeta = useBrowserStore((s) => s.updateTabMeta)
  const setSearchEngine = useBrowserStore((s) => s.setSearchEngine)
  const setZoomFactor = useBrowserStore((s) => s.setZoomFactor)
  const resetAutoZoom = useBrowserStore((s) => s.resetAutoZoom)
  const removeHistoryItem = useBrowserStore((s) => s.removeHistoryItem)
  const clearHistory = useBrowserStore((s) => s.clearHistory)
  const searchHistory = useBrowserStore((s) => s.searchHistory)
  const saveAccount = useBrowserStore((s) => s.saveAccount)
  const deleteAccount = useBrowserStore((s) => s.deleteAccount)

  // Re-hydrate ONCE when settings finish loading from app-config.json
  // (never re-run on subsequent settings updates, or live dockWidth resizes bounce back!)
  const persistedBrowserCfg = useSettingsStore((s) => s.settings?.browser)
  useEffect(() => {
    if (!hydrated && persistedBrowserCfg) {
      hydrateFromSettings()
    }
  }, [hydrated, persistedBrowserCfg, hydrateFromSettings])

  const activeTab = tabs.find((t) => t.id === activeTabId) || tabs[0]
  const activeTabCurrentId = activeTab?.id || ''
  const activeTabCurrentUrl = activeTab?.url || ''

  const [addressInput, setAddressInput] = useState(() =>
    formatBrowserDisplayUrl(activeTabCurrentUrl)
  )
  const [activePanel, setActivePanel] = useState<BrowserPanelMode>('none')
  const [statusNotice, setStatusNotice] = useState<string | null>(null)
  const [toolbarMenu, setToolbarMenu] = useState<{ x: number; y: number } | null>(null)

  const viewportRef = useRef<HTMLDivElement | null>(null)
  const omniboxRef = useRef<HTMLInputElement | null>(null)

  /** Shows a transient status toast inside the browser surface for ~2.4 seconds. */
  const flashNotice = useCallback((msg: string) => {
    setStatusNotice(msg)
    setTimeout(() => {
      setStatusNotice((prev) => (prev === msg ? null : prev))
    }, 2400)
  }, [])

  const {
    nativeApi,
    effectiveZoom,
    isPageLoading,
    beginPageLoad,
    finishPageLoad,
    clearNativeTabState,
    applyManualZoom,
    handleStepZoom,
    handleResetAutoZoom
  } = useBrowserNativeWebview({
    viewportRef,
    isSelected,
    activePanel,
    activeTabId: activeTabCurrentId,
    activeTabUrl: activeTabCurrentUrl,
    zoomMode,
    zoomFactor,
    setZoomFactor,
    resetAutoZoom,
    flashNotice
  })

  // Sync omnibox text when switching tabs or when the active tab navigates
  useEffect(() => {
    setAddressInput(formatBrowserDisplayUrl(activeTabCurrentUrl))
  }, [activeTabCurrentId, activeTabCurrentUrl])

  const activeEngineLabel =
    BROWSER_SEARCH_ENGINES.find((e) => e.id === searchEngine)?.label || 'Google'

  const activeDomain = useMemo(
    () => (activeTabCurrentUrl ? normalizeDomain(activeTabCurrentUrl) : ''),
    [activeTabCurrentUrl]
  )

  const matchingAccounts = useMemo(() => {
    if (!activeDomain) return []
    return savedAccounts.filter(
      (a) =>
        a.domain === activeDomain ||
        activeDomain.endsWith(`.${a.domain}`) ||
        a.domain.endsWith(`.${activeDomain}`)
    )
  }, [activeDomain, savedAccounts])

  /** Resolves a URL or search query, updates the active tab, and starts the page loader. */
  const handleNavigate = useCallback(
    (raw: string) => {
      if (!activeTab) return
      const displaySite = parseLuminaSiteDisplayUrl(raw)
      if (displaySite) {
        const api = (window as any)?.api
        if (typeof api?.getDemoSitePreviewUrl === 'function') {
          void Promise.resolve(api.getDemoSitePreviewUrl(displaySite.slug))
            .then((previewUrl: string) => {
              if (!previewUrl) return
              const targetUrl = displaySite.path
                ? previewUrl.replace(/\/index\.html$/, `/${displaySite.path}`)
                : previewUrl
              const resolved = navigateTab(activeTab.id, targetUrl)
              if (!resolved) return
              setActivePanel('none')
              beginPageLoad()
              setAddressInput(formatBrowserDisplayUrl(resolved))
            })
            .catch(() => {})
          return
        }
      }
      const resolved = navigateTab(activeTab.id, raw)
      if (!resolved) return
      setActivePanel('none')
      beginPageLoad()
      setAddressInput(formatBrowserDisplayUrl(resolved))
    },
    [activeTab, beginPageLoad, navigateTab]
  )

  /** Submits the top address bar input to navigate the active tab. */
  const handleOmniboxSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    handleNavigate(addressInput)
  }

  /** Triggers native browser back, forward, or reload on the active WebView tab. */
  const handleHistoryNav = (action: 'back' | 'forward' | 'reload') => {
    if (!activeTab?.url) return
    setActivePanel('none')
    beginPageLoad()
    const api = getNativeBrowserApi()
    if (api) {
      api.browserHistoryNav(activeTab.id, action).catch(() => finishPageLoad())
    }
  }

  /** Clears the active tab URL and hides the native WebView to return to the Start Page. */
  const handleGoHome = () => {
    if (!activeTab) return
    setActivePanel('none')
    finishPageLoad()
    clearNativeTabState(activeTab.id)
    const api = getNativeBrowserApi()
    if (api) {
      api.browserHideAll().catch(() => {})
    }
    updateTabMeta(activeTab.id, { url: '', title: 'New Tab' })
    setAddressInput('')
  }

  /** Opens the active tab URL in the user's default OS browser. */
  const handleOpenExternal = () => {
    if (!activeTab?.url) return
    const api = getNativeBrowserApi()
    if (api?.openExternal) {
      api.openExternal(activeTab.url).catch(() => {})
    } else if (typeof window !== 'undefined') {
      window.open(activeTab.url, '_blank', 'noopener,noreferrer')
    }
  }

  /** Fills saved credentials into the active WebView login form (or opens its login URL first). */
  const handleAutofillAccount = async (account: BrowserSavedAccount) => {
    if (!activeTab) return
    setActivePanel('none')
    const api = getNativeBrowserApi()
    if (!activeTab.url && account.loginUrl) {
      handleNavigate(account.loginUrl)
      flashNotice(`Opened ${account.domain} — click Key again to autofill`)
      return
    }
    if (api?.browserAutofillLogin) {
      try {
        await api.browserAutofillLogin(activeTab.id, account.username, account.password || '')
        flashNotice(`Filled login for ${account.domain}`)
      } catch {
        flashNotice('Open the site login page first to autofill')
      }
    }
  }

  /** Copies a credential field to the clipboard and flashes a confirmation notice. */
  const handleCopyText = (text: string, label: string) => {
    if (!text || typeof navigator === 'undefined' || !navigator.clipboard) return
    navigator.clipboard.writeText(text).catch(() => {})
    flashNotice(`Copied ${label}`)
  }

  /** Handles browser-scoped keyboard shortcuts (Ctrl+L, Ctrl+T, Ctrl+H, and zoom keys). */
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
      e.preventDefault()
      omniboxRef.current?.focus()
      omniboxRef.current?.select()
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 't') {
      e.preventDefault()
      setActivePanel('none')
      createBlankTab()
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'h') {
      e.preventDefault()
      setActivePanel((p) => (p === 'history' ? 'none' : 'history'))
    } else if ((e.ctrlKey || e.metaKey) && (e.key === '-' || e.key === '_')) {
      e.preventDefault()
      handleStepZoom(-1)
    } else if ((e.ctrlKey || e.metaKey) && (e.key === '=' || e.key === '+')) {
      e.preventDefault()
      handleStepZoom(1)
    } else if ((e.ctrlKey || e.metaKey) && e.key === '0') {
      e.preventDefault()
      applyManualZoom(1.0)
    }
  }

  return (
    <div className="lumina-browser-root" onKeyDown={handleKeyDown}>
      <LuminaBrowserTabBar
        tabs={tabs}
        activeTabId={activeTab?.id}
        onHeaderPointerDown={onHeaderPointerDown}
        onSelectTab={(tabId) => {
          setActivePanel('none')
          setActiveTab(tabId)
        }}
        onCloseTab={closeTab}
        onCreateBlankTab={() => {
          setActivePanel('none')
          createBlankTab()
        }}
        onCloseDock={onCloseDock}
      />

      <div className="lumina-browser-body-island">
        <LuminaBrowserToolbar
          activeTabUrl={activeTab?.url}
          activeEngineLabel={activeEngineLabel}
          activeDomain={activeDomain}
          activePanel={activePanel}
          isPageLoading={isPageLoading}
          addressInput={addressInput}
          omniboxRef={omniboxRef}
          matchingAccountsCount={matchingAccounts.length}
          historyCount={history.length}
          onAddressChange={setAddressInput}
          onOmniboxSubmit={handleOmniboxSubmit}
          onHistoryNav={handleHistoryNav}
          onGoHome={handleGoHome}
          onTogglePanel={(panel) => setActivePanel((p) => (p === panel ? 'none' : panel))}
          onOpenExternal={handleOpenExternal}
          onOpenContextMenu={setToolbarMenu}
        />

        {statusNotice && <div className="lumina-browser-notice">{statusNotice}</div>}

        {/* Thin 2px animated loading bar directly above the WebView */}
        <div
          className={`lumina-browser-load-track${isPageLoading ? ' is-loading' : ''}`}
          aria-hidden={!isPageLoading}
        >
          <div className="lumina-browser-load-bar" />
        </div>

        {/* Viewport host */}
        <div
          ref={viewportRef}
          className={`lumina-browser-viewport${activeTab?.url && activePanel === 'none' ? ' is-web-active' : ''}`}
        >
        {activePanel === 'history' ? (
          <LuminaBrowserHistoryPanel
            history={history}
            searchHistory={searchHistory}
            onNavigate={handleNavigate}
            onRemoveItem={removeHistoryItem}
            onClearAll={clearHistory}
            onClose={() => setActivePanel('none')}
          />
        ) : activePanel === 'accounts' ? (
          <LuminaBrowserAccountsPanel
            savedAccounts={savedAccounts}
            activeDomain={activeDomain}
            activeTabTitle={activeTab?.title}
            activeTabUrl={activeTab?.url}
            onSaveAccount={(acc) => {
              saveAccount(acc)
              flashNotice('Login details saved to app-config.json')
            }}
            onAutofillAccount={handleAutofillAccount}
            onCopyText={handleCopyText}
            onDeleteAccount={deleteAccount}
            onClose={() => setActivePanel('none')}
          />
        ) : !activeTab?.url ? (
          <LuminaBrowserHome
            searchEngine={searchEngine}
            activeEngineLabel={activeEngineLabel}
            history={history}
            savedAccounts={savedAccounts}
            onSelectSearchEngine={setSearchEngine}
            onNavigate={handleNavigate}
          />
        ) : !nativeApi ? (
          <iframe
            key={activeTab.id}
            src={activeTab.url}
            title={activeTab.title || 'Lumina Browser'}
            className="lumina-browser-fallback-iframe"
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
          />
        ) : null}
        </div>
      </div>

      <LuminaBrowserStatusBar
        activeTabUrl={activeTab?.url}
        isPageLoading={isPageLoading}
        effectiveZoom={effectiveZoom}
        zoomMode={zoomMode}
        toolbarMenu={toolbarMenu}
        onCloseToolbarMenu={() => setToolbarMenu(null)}
        onOpenToolbarMenu={setToolbarMenu}
        onStepZoom={handleStepZoom}
        onApplyManualZoom={applyManualZoom}
        onResetAutoZoom={handleResetAutoZoom}
        onOpenExternal={handleOpenExternal}
      />
    </div>
  )
}

export default LuminaBrowserTab
