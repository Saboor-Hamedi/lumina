import React, { useEffect, useState } from 'react'
import { FileText, Link2, LayoutGrid, Sparkles } from 'lucide-react'
import { useWorkspaceStore } from '../../../core/store/workspaceStore'
import { useSettingsStore } from '../../../core/store/SettingStore'
import {
  getCachedLuminaProStatus,
  getStoredAuthEmail,
  LUMINA_PRO_STATUS_EVENT
} from '../../../core/luminaProClient'
import { BrandLogo3D } from '../../../components/BrandLogo3D'

export interface ChatEmptyProps {
  onSendPrompt?: (prompt: string) => void
}

interface StarterPrompt {
  icon: React.ReactNode
  title: string
  subtitle: string
  prompt: string
}

export function getTimeOfDayGreeting(hour = new Date().getHours()): string {
  if (hour >= 5 && hour < 12) return 'Good morning'
  if (hour >= 12 && hour < 17) return 'Good afternoon'
  if (hour >= 17 && hour < 21) return 'Good evening'
  return 'Good night'
}

export function extractCleanFirstName(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  const base = trimmed.includes('@') ? trimmed.split('@')[0] : trimmed
  const parts = base.split(/[\s._\-+]+/).filter(Boolean)
  for (const part of parts) {
    const lettersOnly = part.replace(/[^\p{L}]/gu, '')
    if (lettersOnly.length >= 2) {
      return lettersOnly.charAt(0).toUpperCase() + lettersOnly.slice(1).toLowerCase()
    }
  }
  return null
}

function useWorkspaceGreeting(): string {
  const googleUser = useSettingsStore((s: any) => s.settings?.googleUser)
  const [proEmail, setProEmail] = useState<string | null>(
    () => getStoredAuthEmail() || getCachedLuminaProStatus()?.email || null
  )
  const [hour, setHour] = useState<number>(() => new Date().getHours())

  useEffect(() => {
    const refresh = () => {
      setProEmail(getStoredAuthEmail() || getCachedLuminaProStatus()?.email || null)
      setHour(new Date().getHours())
    }
    window.addEventListener(LUMINA_PRO_STATUS_EVENT, refresh)
    window.addEventListener('focus', refresh)
    window.addEventListener('storage', refresh)
    return () => {
      window.removeEventListener(LUMINA_PRO_STATUS_EVENT, refresh)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('storage', refresh)
    }
  }, [])

  const greeting = getTimeOfDayGreeting(hour)
  const firstName =
    extractCleanFirstName(proEmail) ||
    extractCleanFirstName(googleUser?.name) ||
    extractCleanFirstName(googleUser?.email)

  return firstName ? `${greeting}, ${firstName}` : greeting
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
 * Quiet personalized time-of-day greeting above the composer.
 */
export const ChatEmptyHero: React.FC = React.memo(() => {
  const greeting = useWorkspaceGreeting()
  return (
    <div className="chat-empty-hero chat-welcome-h1-hero">
      <h1 className="chat-welcome-h1">{greeting}</h1>
    </div>
  )
})
ChatEmptyHero.displayName = 'ChatEmptyHero'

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
export const ChatEmptyState: React.FC<ChatEmptyProps> = React.memo(({ onSendPrompt }) => {
  const greeting = useWorkspaceGreeting()
  return (
    <div className="chat-empty lumina-chat-empty-modern" style={{ position: 'relative' }}>
      <BrandLogo3D variant="backdrop" />
      <div className="chat-empty-hero" style={{ position: 'relative', zIndex: 1 }}>
        <h1 className="chat-empty-title">{greeting}</h1>
      </div>

      <ChatWelcomeShortcuts onSendPrompt={onSendPrompt} />
    </div>
  )
})
ChatEmptyState.displayName = 'ChatEmptyState'

export default ChatEmptyState
