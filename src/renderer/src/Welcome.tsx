import React from 'react'
import { FilePlus, BookOpen, Compass, FolderPlus } from 'lucide-react'
import { BrandLogo3D } from './components/BrandLogo3D'
import './assets/welcome.css'

export interface WelcomeProps {
  /** Callback triggered to create a new note */
  onNew?: () => void
  /** Callback triggered to open the documentation panel or view */
  onOpenDocs?: () => void
  /** Callback triggered to open the Brinsharp interactive guide */
  onOpenGuide?: () => void
  /** Callback triggered to toggle open/close the Brinsharp AI chat dock */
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
        <div className="welcome-logo-wrap">
          <BrandLogo3D />
        </div>

        <div className="welcome-actions">
          {onNew && (
            <button type="button" className="welcome-action-row" onClick={onNew}>
              <span className="welcome-action-left">
                <FilePlus size={15} />
                <span>New Note</span>
              </span>
              <span className="welcome-action-kbd">{isMac ? '⌘N' : 'Ctrl+N'}</span>
            </button>
          )}

          {onOpenGuide && (
            <button type="button" className="welcome-action-row" onClick={onOpenGuide}>
              <span className="welcome-action-left">
                <Compass size={15} />
                <span>Interactive Guide</span>
              </span>
            </button>
          )}

          {onOpenDocs && (
            <button type="button" className="welcome-action-row" onClick={onOpenDocs}>
              <span className="welcome-action-left">
                <BookOpen size={15} />
                <span>Documentation</span>
              </span>
            </button>
          )}

          {onLoadStarterWorkspace && (
            <button type="button" className="welcome-action-row" onClick={onLoadStarterWorkspace}>
              <span className="welcome-action-left">
                <FolderPlus size={15} />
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
