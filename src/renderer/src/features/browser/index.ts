import { useWorkspaceStore } from '../../core/store/workspaceStore'
import { useBrowserStore } from './utils/browserStore'

export { LuminaBrowserTab } from './LuminaBrowserTab'
export {
  useBrowserStore,
  MAX_HISTORY_ITEMS,
  MAX_SAVED_ACCOUNTS,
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
 * Opens any URL inside Lumina Browser:
 * 1. Focuses (or opens) the Lumina Browser workspace tab.
 * 2. Opens or reuses an internal borderless browser tab for the URL.
 */
export function openUrlInBrowserTab(url: string, title?: string): string {
  const tabId = useBrowserStore.getState().openTab(url, title)
  useWorkspaceStore.getState().openBrowserTab()
  return tabId
}
