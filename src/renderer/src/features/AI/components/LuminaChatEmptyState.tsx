import React from 'react'
import { Plus, Search, FolderOpen, Mic } from 'lucide-react'

/**
 * Centered greeting displayed directly above the composer on empty welcome state.
 */
export const ChatEmptyHero: React.FC = React.memo(() => (
  <div className="chat-empty-hero chat-welcome-h1-hero">
    <h1 className="chat-welcome-h1">Welcome, how can I help you?</h1>
    <p className="chat-welcome-caption">
      Ask about your notes, explore connections, or start writing.
    </p>
  </div>
))
ChatEmptyHero.displayName = 'ChatEmptyHero'

/**
 * Clean, clickable quick-action pills displayed directly beneath the Composer.
 */
export const ChatWelcomeShortcuts: React.FC = React.memo(() => {
  const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.userAgent)
  const mod = isMac ? '⌘' : 'Ctrl+'
  const alt = isMac ? '⌥' : 'Alt+'

  const shortcuts = [
    {
      icon: <Plus size={12} />,
      label: 'New Note',
      keys: `${mod}N`,
      onClick: () => window.dispatchEvent(new CustomEvent('trigger-new-note'))
    },
    {
      icon: <Search size={12} />,
      label: 'Quick Open',
      keys: `${mod}P`,
      onClick: () => window.dispatchEvent(new CustomEvent('open-ask-anything', { detail: { query: '' } }))
    },
    {
      icon: <FolderOpen size={12} />,
      label: 'Workspace',
      keys: `${mod}${alt}W`,
      onClick: () => window.dispatchEvent(new CustomEvent('toggle-workspace-switcher'))
    },
    {
      icon: <Mic size={12} />,
      label: 'Voice',
      keys: isMac ? '⇧⌥V' : 'Shift+Alt+V',
      onClick: () =>
        window.dispatchEvent(new CustomEvent('toggle-voice-dictation', { detail: { target: 'composer-voice' } }))
    }
  ]

  return (
    <div className="chat-welcome-shortcuts-wrap">
      <div className="chat-welcome-shortcuts" role="navigation" aria-label="Quick actions">
        {shortcuts.map((item) => (
          <button
            key={item.label}
            type="button"
            className="chat-welcome-shortcut-pill"
            onClick={item.onClick}
            title={`${item.label} (${item.keys})`}
          >
            <span className="chat-welcome-shortcut-icon">{item.icon}</span>
            <span className="chat-welcome-shortcut-label">{item.label}</span>
            <kbd>{item.keys}</kbd>
          </button>
        ))}
      </div>
    </div>
  )
})
ChatWelcomeShortcuts.displayName = 'ChatWelcomeShortcuts'

/**
 * Compact empty state screen used when Lumina Chat is docked in the narrow sidebar.
 */
export const ChatEmptyState: React.FC = React.memo(() => (
  <div className="chat-empty lumina-chat-empty-modern">
    <div className="chat-empty-hero">
      <h1 className="chat-empty-title">Welcome, how can I help you?</h1>
      <p className="chat-empty-subtitle">
        Ask about your notes, explore connections, or start writing.
      </p>
    </div>

    <ChatWelcomeShortcuts />
  </div>
))
ChatEmptyState.displayName = 'ChatEmptyState'

export default ChatEmptyState
