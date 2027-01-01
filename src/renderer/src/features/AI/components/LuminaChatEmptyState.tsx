import React from 'react'
import { FileText, Link2, LayoutGrid, Sparkles } from 'lucide-react'
import { useWorkspaceStore } from '../../../core/store/workspaceStore'
import luminaLogo from '../../../assets/logo.png'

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
      icon: <FileText size={12} />,
      title: selectedTitle ? 'Summarize note' : 'Summarize notes',
      subtitle: '',
      prompt: selectedTitle
        ? `Summarize the key points and action items from "${selectedTitle}".`
        : 'Summarize my most recent notes and highlight any open tasks.'
    },
    {
      icon: <Link2 size={12} />,
      title: 'Audit links',
      subtitle: '',
      prompt: 'Audit my workspace wikilinks and find broken links or orphan notes.'
    },
    {
      icon: <LayoutGrid size={12} />,
      title: 'Organize media',
      subtitle: '',
      prompt: selectedTitle
        ? `Inspect the images in "${selectedTitle}" and organize them into a clean layout.`
        : 'List the images in my workspace and suggest how to organize them.'
    },
    {
      icon: <Sparkles size={12} />,
      title: 'Draft note',
      subtitle: '',
      prompt: 'Help me draft a clean, structured note. Ask me the topic first.'
    }
  ]
}

/**
 * Quiet greeting with subtle 3D Brinsharp watermark above the composer.
 */
export const ChatEmptyHero: React.FC = React.memo(() => (
  <div className="chat-empty-hero chat-welcome-h1-hero">
    <h1 className="chat-welcome-h1">How can I help with your workspace?</h1>
  </div>
))
ChatEmptyHero.displayName = 'ChatEmptyHero'

/**
 * Centered 3D Brinsharp watermark positioned behind the empty-state Composer.
 */
export const ChatWelcomeWatermark: React.FC = React.memo(() => (
  <div className="chat-welcome-watermark-stage is-centered-backdrop" aria-hidden="true">
    <div className="chat-welcome-watermark-glow" />
    <img
      src={luminaLogo}
      alt=""
      className="chat-welcome-watermark-logo"
      decoding="async"
      draggable={false}
    />
  </div>
))
ChatWelcomeWatermark.displayName = 'ChatWelcomeWatermark'

/**
 * Minimal, subtle single-line starter chips displayed beneath the Composer.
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
            <span className="chat-welcome-prompt-title">{item.title}</span>
          </button>
        ))}
      </div>
    </div>
  )
})
ChatWelcomeShortcuts.displayName = 'ChatWelcomeShortcuts'

/**
 * Compact empty state screen used when Brinsharp Chat is docked in the narrow sidebar.
 */
export const ChatEmptyState: React.FC<ChatEmptyProps> = React.memo(({ onSendPrompt }) => (
  <div className="chat-empty lumina-chat-empty-modern">
    <div className="chat-welcome-watermark-stage is-compact" aria-hidden="true">
      <div className="chat-welcome-watermark-glow" />
      <img
        src={luminaLogo}
        alt=""
        className="chat-welcome-watermark-logo"
        decoding="async"
        draggable={false}
      />
    </div>
    <div className="chat-empty-hero">
      <h1 className="chat-empty-title">How can I help?</h1>
    </div>

    <ChatWelcomeShortcuts onSendPrompt={onSendPrompt} />
  </div>
))
ChatEmptyState.displayName = 'ChatEmptyState'

export default ChatEmptyState