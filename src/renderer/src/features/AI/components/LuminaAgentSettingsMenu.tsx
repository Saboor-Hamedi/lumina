/**
 * LuminaAgentSettingsMenu.tsx
 *
 * Subtle top-right Settings menu for the Lumina AI Agent header.
 * Consolidates New Chat, Models & API Keys, Usage & Analytics (which opens
 * inline inside the agent panel so it never overflows off-screen), Clear Messages,
 * and Delete Session. Stops pointer/mouse propagation so clicks never drag the header.
 */
import React, { useState, useRef } from 'react'
import { Settings, Plus, KeyRound, BarChart3, Eraser, Trash2 } from 'lucide-react'
import ToolTip from '../../../components/atoms/ToolTip'
import { Popover } from '../../../ui'
import { useI18n } from '../../../core/i18n'

export interface LuminaAgentSettingsMenuProps {
  hasMessages: boolean
  activeSessionId: string | null
  isWorkbenchOpen: boolean
  onNewChat: () => void
  onToggleAnalytics: () => void
  onClearMessages: () => void
  onDeleteSession: () => void
}

const stopHeaderDrag = (e: React.SyntheticEvent) => {
  e.stopPropagation()
}

export const LuminaAgentSettingsMenu: React.FC<LuminaAgentSettingsMenuProps> = React.memo(
  ({
    hasMessages,
    activeSessionId,
    isWorkbenchOpen,
    onNewChat,
    onToggleAnalytics,
    onClearMessages,
    onDeleteSession
  }) => {
    const { t } = useI18n()
    const [isOpen, setIsOpen] = useState(false)
    const anchorRef = useRef<HTMLDivElement | null>(null)

    const openModelsAndKeys = (e: React.MouseEvent) => {
      e.stopPropagation()
      setIsOpen(false)
      window.dispatchEvent(new CustomEvent('open-ai-settings'))
    }

    return (
      <div
        ref={anchorRef}
        style={{ position: 'relative', display: 'inline-flex', cursor: 'default' }}
        onPointerDown={stopHeaderDrag}
        onMouseDown={stopHeaderDrag}
        onClick={stopHeaderDrag}
      >
        <ToolTip text="Agent Settings" position="bottom">
          <button
            type="button"
            className={`session-header-btn ${isOpen || isWorkbenchOpen ? 'active' : ''}`}
            onPointerDown={stopHeaderDrag}
            onMouseDown={stopHeaderDrag}
            onClick={(e) => {
              e.stopPropagation()
              setIsOpen((prev) => !prev)
            }}
            aria-label="Agent Settings"
            aria-expanded={isOpen}
          >
            <Settings size={14} />
          </button>
        </ToolTip>

        <Popover
          isOpen={isOpen}
          onClose={() => setIsOpen(false)}
          anchorRef={anchorRef}
          placement="bottom-end"
          className="activity-bar-help-popover lumina-agent-settings-popover"
          role="menu"
        >
          <button
            type="button"
            role="menuitem"
            className="activity-bar-help-item"
            onPointerDown={stopHeaderDrag}
            onClick={(e) => {
              e.stopPropagation()
              setIsOpen(false)
              onNewChat()
            }}
          >
            <Plus size={13} />
            <span>New Chat</span>
          </button>

          <button
            type="button"
            role="menuitem"
            className="activity-bar-help-item"
            onPointerDown={stopHeaderDrag}
            onClick={openModelsAndKeys}
          >
            <KeyRound size={13} />
            <span>Models &amp; API Keys</span>
          </button>

          <button
            type="button"
            role="menuitem"
            className="activity-bar-help-item"
            onPointerDown={stopHeaderDrag}
            onClick={(e) => {
              e.stopPropagation()
              setIsOpen(false)
              onToggleAnalytics()
            }}
          >
            <BarChart3 size={13} />
            <span>{t('analytics.title')}</span>
          </button>

          {(hasMessages || activeSessionId) && (
            <div className="lumina-agent-settings-divider" role="separator" />
          )}

          {hasMessages && (
            <button
              type="button"
              role="menuitem"
              className="activity-bar-help-item"
              onPointerDown={stopHeaderDrag}
              onClick={(e) => {
                e.stopPropagation()
                setIsOpen(false)
                onClearMessages()
              }}
            >
              <Eraser size={13} />
              <span>Clear Messages</span>
            </button>
          )}

          {activeSessionId && (
            <button
              type="button"
              role="menuitem"
              className="activity-bar-help-item is-danger"
              onPointerDown={stopHeaderDrag}
              onClick={(e) => {
                e.stopPropagation()
                setIsOpen(false)
                onDeleteSession()
              }}
            >
              <Trash2 size={13} />
              <span>Delete Session</span>
            </button>
          )}
        </Popover>
      </div>
    )
  }
)
LuminaAgentSettingsMenu.displayName = 'LuminaAgentSettingsMenu'

export default LuminaAgentSettingsMenu
