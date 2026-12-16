import React, { useState } from 'react'
import { Settings as SettingsIcon, RefreshCw, Play, Sparkles } from 'lucide-react'
import { ThinkingIndicator } from './LuminaThinkingIndicator'
import {
  createLuminaProCheckout,
  getStoredAuthEmail,
  toUserFriendlyProError
} from '../../../core/luminaProClient'
import type { ChatMessage } from '../types/ai.types'

export interface ChatFooterStatusProps {
  chatMessages: ChatMessage[]
  isChatLoading: boolean
  activeThinkingStatus?: string | null
  chatError?: string | null
  onRetry?: () => void
  onContinue?: () => void
}

function formatCleanChatError(
  rawError: string,
  isServerOffline: boolean,
  isApiKeyError: boolean
): string {
  if (isApiKeyError) {
    return 'Subscribe to Lumina Pro or bring your own API key in AI Settings to continue.'
  }
  if (isServerOffline) {
    return 'Unable to reach the AI service right now. Check your connection or AI Settings, then try again.'
  }
  const cleaned = rawError
    .replace(/\(request_id:[^)]*\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!cleaned || /^\{.*\}$/.test(cleaned)) {
    return 'Something went wrong while generating a response. Please try again.'
  }
  return cleaned
}

const ACTION_BTN_STYLE: React.CSSProperties = {
  padding: '3px 9px',
  fontSize: '11.5px',
  fontWeight: 500,
  lineHeight: 1.4,
  background: 'color-mix(in srgb, var(--text-main) 6%, transparent)',
  border: '1px solid color-mix(in srgb, var(--text-main) 12%, transparent)',
  borderRadius: '5px',
  cursor: 'pointer',
  color: 'var(--text-main)',
  display: 'inline-flex',
  alignItems: 'center',
  gap: '4px',
  transition: 'background 120ms ease, border-color 120ms ease'
}

/**
 * Renders the bottom status area of the chat list: thinking indicator or a clean,
 * compact inline paragraph with clear action buttons on error.
 */
export const ChatFooterStatus: React.FC<ChatFooterStatusProps> = React.memo(
  ({ chatMessages, isChatLoading, activeThinkingStatus, chatError, onRetry, onContinue }) => {
    const [openingCheckout, setOpeningCheckout] = useState(false)

    const lastMessage = chatMessages[chatMessages.length - 1]
    const hasAssistantMessage = lastMessage && lastMessage.role === 'assistant'
    const showTyping = isChatLoading && !hasAssistantMessage

    if (!showTyping && !chatError) return null

    const isServerOffline = /offline|not running|failed to fetch|fetch failed|econnrefused|unreachable/i.test(
      chatError || ''
    )
    const isApiKeyError = /api key|authentication fail|unauthorized|invalid.*key|401/i.test(
      chatError || ''
    )

    const cleanMessage = chatError
      ? formatCleanChatError(chatError, isServerOffline, isApiKeyError)
      : ''

    const handleSubscribe = async () => {
      if (openingCheckout) return
      setOpeningCheckout(true)
      try {
        const email = getStoredAuthEmail() || undefined
        const { checkoutUrl } = await createLuminaProCheckout(email)
        const api = (window as any)?.api
        if (typeof api?.openExternal === 'function') {
          await Promise.resolve(api.openExternal(checkoutUrl)).catch(() => {
            window.open(checkoutUrl, '_blank', 'noopener,noreferrer')
          })
        } else {
          window.open(checkoutUrl, '_blank', 'noopener,noreferrer')
        }
      } catch (err) {
        window.dispatchEvent(
          new CustomEvent('show-toast', {
            detail: {
              message: toUserFriendlyProError(
                err,
                'Checkout is temporarily unavailable. Please try again in a moment.'
              ),
              type: 'error',
              duration: 3000
            }
          })
        )
      } finally {
        setOpeningCheckout(false)
      }
    }

    return (
      <div className="chat-footer-area" style={{ width: '100%' }}>
        {showTyping && (
          <div
            className="chat-row assistant"
            style={{
              marginBottom: '6px',
              display: 'flex',
              gap: '6px',
              alignItems: 'flex-start'
            }}
          >
            <ThinkingIndicator label={activeThinkingStatus} />
          </div>
        )}

        {chatError && (
          <div
            className="chat-row assistant"
            style={{
              marginBottom: '10px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              width: '100%',
              padding: '2px',
              boxSizing: 'border-box'
            }}
          >
            <p
              style={{
                margin: 0,
                fontSize: '12.5px',
                lineHeight: 1.5,
                color: 'var(--text-muted)'
              }}
            >
              {cleanMessage}
            </p>

            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
              {isApiKeyError && (
                <button
                  type="button"
                  onClick={() => void handleSubscribe()}
                  disabled={openingCheckout}
                  style={{
                    ...ACTION_BTN_STYLE,
                    background: 'var(--text-accent)',
                    borderColor: 'transparent',
                    color: '#ffffff',
                    opacity: openingCheckout ? 0.7 : 1
                  }}
                >
                  <Sparkles size={11} />
                  <span>{openingCheckout ? 'Opening…' : 'Subscribe'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => window.dispatchEvent(new CustomEvent('open-ai-settings'))}
                style={ACTION_BTN_STYLE}
              >
                <SettingsIcon size={11} />
                <span>AI Settings</span>
              </button>

              {!isApiKeyError && onContinue && (
                <button type="button" onClick={onContinue} style={ACTION_BTN_STYLE}>
                  <Play size={10} fill="currentColor" />
                  <span>Continue</span>
                </button>
              )}

              {onRetry && (
                <button type="button" onClick={onRetry} style={ACTION_BTN_STYLE}>
                  <RefreshCw size={11} />
                  <span>Retry</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    )
  }
)

export default ChatFooterStatus
