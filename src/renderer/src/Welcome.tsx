import React from 'react'
import { FilePlus, BookOpen, Compass, FolderPlus, Sparkles } from 'lucide-react'
import './assets/welcome.css'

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

  return (
    <div className="welcome-page" data-testid="welcome-page">
      <div className="welcome-center">
        <div className="welcome-mark" aria-hidden="true">
          <Sparkles size={22} />
        </div>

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
