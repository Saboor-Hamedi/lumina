import React, { useMemo } from 'react'
import { FilePlus, BookOpen, Compass, FolderPlus, Sparkles } from 'lucide-react'
import { useCurrentUser } from './core/hooks/useCurrentUser'
import './assets/welcome.css'

/** Returns a calm, time-of-day greeting for the Welcome ritual. */
function getTimeOfDayGreeting(): string {
  const hour = new Date().getHours()
  if (hour < 5) return 'Good late night'
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  return 'Good evening'
}

export interface WelcomeProps {
  /** Callback triggered to create a new note */
  onNew?: () => void
  /** Callback triggered to open the documentation panel or view */
  onOpenDocs?: () => void
  /** Callback triggered to open the Lumina interactive guide */
  onOpenGuide?: () => void
  /** Callback triggered to toggle open/close the Lumina AI chat dock */
  onToggleAIChat?: () => void
  /** Callback to load starter notes */
  onLoadStarterWorkspace?: () => void
}

export const Welcome: React.FC<WelcomeProps> = ({
  onNew,
  onOpenDocs,
  onOpenGuide,
  onLoadStarterWorkspace
}) => {
  const isMac =
    typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || navigator.userAgent)
  const { user, isLoggedIn } = useCurrentUser()

  const greetingLine = useMemo(() => {
    const base = getTimeOfDayGreeting()
    const firstName = isLoggedIn && user?.name ? user.name.trim().split(/\s+/)[0] : ''
    return firstName ? `${base}, ${firstName}` : base
  }, [isLoggedIn, user?.name])

  return (
    <div className="welcome-page" data-testid="welcome-page">
      <div className="welcome-center">
        <div className="welcome-mark" aria-hidden="true">
          <Sparkles size={22} />
        </div>

        <p className="welcome-greeting-eyebrow">{greetingLine}</p>
        <h1 className="welcome-title">Lumina</h1>
        <p className="welcome-subtitle">Select a note or start something new.</p>

        <div className="welcome-actions">
          {onNew && (
            <button type="button" className="welcome-action-row" onClick={onNew}>
              <span className="welcome-action-left">
                <FilePlus size={14} />
                <span>New Note</span>
              </span>
              <span className="welcome-action-kbd">{isMac ? '⌘N' : 'Ctrl+N'}</span>
            </button>
          )}

          {onOpenGuide && (
            <button type="button" className="welcome-action-row" onClick={onOpenGuide}>
              <span className="welcome-action-left">
                <Compass size={14} />
                <span>Interactive Guide</span>
              </span>
            </button>
          )}

          {onOpenDocs && (
            <button type="button" className="welcome-action-row" onClick={onOpenDocs}>
              <span className="welcome-action-left">
                <BookOpen size={14} />
                <span>Documentation</span>
              </span>
            </button>
          )}

          {onLoadStarterWorkspace && (
            <button type="button" className="welcome-action-row" onClick={onLoadStarterWorkspace}>
              <span className="welcome-action-left">
                <FolderPlus size={14} />
                <span>Starter Workspace</span>
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

export default Welcome
