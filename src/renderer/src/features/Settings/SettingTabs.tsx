import React, { useState, useMemo } from 'react'
import { Folder, Palette, Film, Keyboard, Sparkles, Mic, Brain, Bot, Plug, SlidersHorizontal, RefreshCw, Sliders, Bell, Search, X } from 'lucide-react'
import type { SettingTabsProps, SettingsTabId } from './types'
import { useI18n, type TranslationKey } from '../../core/i18n'

export interface TabItem {
  id: SettingsTabId
  label: string
  labelKey: TranslationKey
  icon: React.ComponentType<{ size?: number; style?: React.CSSProperties }>
  keywords: string[]
  dividerAfter?: boolean
}

/**
 * Clean, senior-designed tabs configuration with search keywords for instant Settings filtering.
 */
export const SETTINGS_TABS: TabItem[] = [
  { id: 'workspace', label: 'Workspace', labelKey: 'settings.tab.workspace', icon: Folder, keywords: ['vault', 'folder', 'location', 'recent', 'switch', 'project'] },
  { id: 'look-and-feel', label: 'Look & Feel', labelKey: 'settings.tab.lookAndFeel', icon: Palette, keywords: ['theme', 'language', 'bahasa', 'persian', 'farsi', 'locale', 'font', 'size', 'caret', 'cursor', 'sound', 'typing', 'opacity', 'modern', 'islands', 'accent', 'color'] },
  { id: 'media', label: 'Media', labelKey: 'settings.tab.media', icon: Film, keywords: ['media', 'link', 'link cards', 'youtube', 'video', 'player', 'browser', 'thumbnail', 'grid', 'columns', 'embed', 'preview'] },
  { id: 'shortcuts', label: 'Shortcuts', labelKey: 'settings.tab.shortcuts', icon: Keyboard, keywords: ['keybinding', 'hotkey', 'keyboard', 'ctrl', 'cmd', 'alt', 'switch workspace'], dividerAfter: true },
  { id: 'assistant', label: 'AI Assistant', labelKey: 'settings.tab.assistant', icon: Sparkles, keywords: ['deepseek', 'openai', 'anthropic', 'claude', 'ollama', 'api key', 'model', 'voice', 'quick send', 'provider'] },
  { id: 'voice', label: 'Voice', labelKey: 'settings.tab.voice', icon: Mic, keywords: ['voice', 'hex', 'dictation', 'local', 'offline', 'free', 'whisper', 'parakeet', 'transcribe', 'stt', 'mic', 'uninstall'] },
  { id: 'memory', label: 'AI Memory', labelKey: 'settings.tab.memory', icon: Brain, keywords: ['profile', 'facts', 'preferences', 'identity', 'remember'] },
  { id: 'bot', label: 'Bot', labelKey: 'settings.tab.bot', icon: Bot, keywords: ['telegram', 'bot', 'token', 'remote', 'mobile', 'chat', 'api', 'polling'] },
  { id: 'mcp', label: 'Apps', labelKey: 'settings.tab.mcp', icon: Plug, keywords: ['apps', 'service', 'mcp', 'model context protocol', 'claude', 'claude desktop', 'antigravity', 'codex'] },
  { id: 'advanced', label: 'Advanced', labelKey: 'settings.tab.advanced', icon: SlidersHorizontal, keywords: ['graph', 'startup', 'devtools', 'developer', 'reset', 'spotlight', 'global shortcut'] },
  { id: 'notifications', label: 'Notifications', labelKey: 'settings.tab.notifications', icon: Bell, keywords: ['toast', 'alert', 'save', 'auto-save', 'autosave', 'position', 'duration', 'top', 'bottom'] },
  { id: 'meta', label: 'Meta', labelKey: 'settings.tab.meta', icon: Sliders, keywords: ['metadata', 'cover', 'inline', 'header', 'properties'] },
  { id: 'update', label: 'Updates', labelKey: 'settings.tab.update', icon: RefreshCw, keywords: ['version', 'release', 'download', 'changelog', 'check'] }
]

/** Tab IDs in navigational order */
export const SETTINGS_TAB_ORDER: SettingsTabId[] = SETTINGS_TABS.map((t) => t.id)

/**
 * SettingTabs Component
 * Minimalist, tactile navigation sidebar with instant cross-tab search.
 */
export const SettingTabs: React.FC<SettingTabsProps> = ({
  activeTab,
  setActiveTab,
  isOpen = true
}) => {
  const { t } = useI18n()
  const [searchQuery, setSearchQuery] = useState('')

  const visibleTabs = useMemo(() => {
    const q = searchQuery.toLowerCase().trim()
    if (!q) return SETTINGS_TABS
    return SETTINGS_TABS.filter(
      (tab) =>
        tab.label.toLowerCase().includes(q) ||
        t(tab.labelKey).toLowerCase().includes(q) ||
        tab.keywords.some((kw) => kw.includes(q))
    )
  }, [searchQuery, t])

  return (
    <aside
      className={`sidebar settings-sidebar ${isOpen ? '' : 'closed'}`}
      aria-label="Settings Navigation"
    >
      <div className="settings-sidebar-search-wrap">
        <Search size={12} className="settings-sidebar-search-icon" />
        <input
          type="text"
          className="settings-secret-input settings-sidebar-search-input"
          placeholder={t('settings.searchPlaceholder')}
          aria-label={t('settings.searchPlaceholder')}
          value={searchQuery}
          onChange={(e) => {
            const val = e.target.value
            setSearchQuery(val)
            const q = val.toLowerCase().trim()
            if (q) {
              const firstMatch = SETTINGS_TABS.find(
                (t) => t.label.toLowerCase().includes(q) || t.keywords.some((kw) => kw.includes(q))
              )
              if (firstMatch && firstMatch.id !== activeTab) {
                setActiveTab(firstMatch.id)
              }
            }
          }}
        />
        {searchQuery && (
          <button
            type="button"
            className="settings-sidebar-search-clear"
            onClick={() => setSearchQuery('')}
            aria-label="Clear settings search"
          >
            <X size={11} />
          </button>
        )}
      </div>

      <div className="settings-sidebar-scrollable seamless-scrollbar">
        {visibleTabs.map((tab) => {
          const Icon = tab.icon
          const isActive = activeTab === tab.id
          return (
            <React.Fragment key={tab.id}>
              <button
                type="button"
                className={`nav-item ${isActive ? 'active' : ''}`}
                onClick={() => setActiveTab(tab.id)}
                aria-selected={isActive}
                role="button"
              >
                <Icon size={14} style={{ flexShrink: 0 }} />
                <span>{t(tab.labelKey)}</span>
              </button>
              {!searchQuery && tab.dividerAfter && <div className="settings-sidebar-divider" />}
            </React.Fragment>
          )
        })}
        {visibleTabs.length === 0 && (
          <div className="settings-sidebar-empty">{t('settings.noMatches')}</div>
        )}
      </div>
    </aside>
  )
}

export default React.memo(SettingTabs)
