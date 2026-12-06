import { useBrowserStore } from './utils/browserStore'

export { LuminaBrowserTab } from './LuminaBrowserTab'
export { LuminaBrowserDock } from './LuminaBrowserDock'
export {
  useBrowserStore,
  MAX_HISTORY_ITEMS,
  MAX_SAVED_ACCOUNTS,
  BROWSER_DOCK_MIN_WIDTH,
  BROWSER_DOCK_DEFAULT_WIDTH,
  BROWSER_DOCK_CLOSE_THRESHOLD,
  resolveMaxBrowserDockWidth,
  type BrowserDockSide,
  type BrowserTabItem
} from './utils/browserStore'
export {
  BROWSER_SEARCH_ENGINES,
  SEARCH_BANGS,
  QUICK_BOOKMARKS,
  resolveBrowserInput,
  extractDisplayHost,
  normalizeDomain,
  getFaviconUrl,
  buildOmniboxSuggestions,
  type BrowserSearchEngine,
  type BrowserHistoryItem,
  type BrowserSavedAccount,
  type OmniboxSuggestion
} from './utils/browserUrl'

/**
 * Opens any URL inside Lumina Browser's side-docked backdrop panel:
 * 1. Opens or reuses an internal tab for the URL.
 * 2. Opens the draggable Lumina Browser dock beside the main window on the backdrop.
 */
export function openUrlInBrowserTab(url: string, title?: string): string {
  const store = useBrowserStore.getState()
  const tabId = store.openTab(url, title)
  store.openDock()
  return tabId
}
