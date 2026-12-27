import React from 'react'
import { FileText, Link2, LayoutGrid, Sparkles } from 'lucide-react'
import { useWorkspaceStore } from '../../../core/store/workspaceStore'

export interface ChatEmptyProps {
  onSendPrompt?: (prompt: string) => void
}

interface StarterPrompt {
  icon: React.ReactNode
  title: string
  subtitle: string
  prompt: string
}

const useStarterPrompts = (): StarterPrompt[] => {
  const selectedTitle = useWorkspaceStore((s: any) => s.selectedNote?.title || '')
  return [
    {
      icon: <FileText size={13} />,
      title: selectedTitle ? `Summarize "${selectedTitle.slice(0, 22)}${selectedTitle.length > 22 ? '…' : ''}"` : 'Summarize my notes',
      subtitle: 'Key takeaways & action items',
      prompt: selectedTitle
        ? `Summarize the key points and action items from "${selectedTitle}".`
        : 'Summarize my most recent notes and highlight any open tasks.'
    },
    {
      icon: <Link2 size={13} />,
      title: 'Audit workspace links',
      subtitle: 'Find broken links & orphan notes',
      prompt: 'Audit my workspace wikilinks and find broken links or orphan notes.'
    },
    {
      icon: <LayoutGrid size={13} />,
      title: 'Organize note media',
      subtitle: 'Arrange images into carousels or columns',
      prompt: selectedTitle
        ? `Inspect the images in "${selectedTitle}" and organize them into a clean layout.`
        : 'List the images in my workspace and suggest how to organize them.'
    },
    {
      icon: <Sparkles size={13} />,
      title: 'Draft a structured note',
      subtitle: 'Outline, headings & checklist',
      prompt: 'Help me draft a clean, structured note. Ask me the topic first.'
    }
  ]
}

/**
 * Centered greeting displayed directly above the composer on empty welcome state.
 */
export const ChatEmptyHero: React.FC = React.memo(() => (
  <div className="chat-empty-hero chat-welcome-h1-hero">
    <h1 className="chat-welcome-h1">How can I help with your workspace?</h1>
    <p className="chat-welcome-caption">
      Search notes, organize media, audit links, or draft ideas together.
    </p>
  </div>
))
ChatEmptyHero.displayName = 'ChatEmptyHero'

/**
 * Actionable starter prompts & concise guidance displayed beneath the Composer.
 */
export const ChatWelcomeShortcuts: React.FC<ChatEmptyProps> = React.memo(({ onSendPrompt }) => {
  const starters = useStarterPrompts()

  return (
    <div className="chat-welcome-shortcuts-wrap">
      <div className="chat-welcome-prompts" role="group" aria-label="Suggested prompts">
        {starters.map((item) => (
          <button
            key={item.title}
            type="button"
            className="chat-welcome-prompt-card"
            onClick={() => onSendPrompt?.(item.prompt)}
            aria-label={item.title}
          >
            <span className="chat-welcome-prompt-icon" aria-hidden="true">
              {item.icon}
            </span>
            <span className="chat-welcome-prompt-text">
              <span className="chat-welcome-prompt-title">{item.title}</span>
              <span className="chat-welcome-prompt-sub">{item.subtitle}</span>
            </span>
          </button>
        ))}
      </div>
      <div className="chat-welcome-guide-hint" aria-label="Composer tips">
        <span>Type <kbd>@</kbd> to attach a note</span>
        <span className="chat-welcome-guide-dot" aria-hidden="true">·</span>
        <span>Type <kbd>/</kbd> for modes &amp; commands</span>
      </div>
    </div>
  )
})
ChatWelcomeShortcuts.displayName = 'ChatWelcomeShortcuts'

/**
 * Compact empty state screen used when Lumina Chat is docked in the narrow sidebar.
 */
export const ChatEmptyState: React.FC<ChatEmptyProps> = React.memo(({ onSendPrompt }) => (
  <div className="chat-empty lumina-chat-empty-modern">
    <div className="chat-empty-hero">
      <h1 className="chat-empty-title">How can I help?</h1>
      <p className="chat-empty-subtitle">
        Ask about your notes, organize media, or run workspace tools.
      </p>
    </div>

    <ChatWelcomeShortcuts onSendPrompt={onSendPrompt} />
  </div>
))
ChatEmptyState.displayName = 'ChatEmptyState'

export default ChatEmptyState
