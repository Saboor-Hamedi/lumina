import React, { useState } from 'react'
import { MessageContent } from './LuminaMessageContent'
import { ChatActions } from './LuminaChatActions'
import {
  LuminaUserMessageActions,
  LuminaUserMessageEditor
} from './LuminaUserMessageActions'
import { ThinkingIndicator } from './LuminaThinkingIndicator'
import { LuminaEntityMention, getEntityIconForTarget } from './LuminaEntityMention'
import { resolveWorkspaceEntity } from '../services/entityResolver'
import { useAIStore } from '../tools/lumina'
import type { ChatMessage } from '../types/ai.types'
import '../css/chatMentions.css'

export const getMentionIcon = (target: string | any): React.ReactNode => {
  return getEntityIconForTarget(target, 11.5)
}

export interface ChatMessageRowProps {
  msg: ChatMessage
  index: number
  isLast: boolean
  isChatLoading: boolean
  userMentionRegex: RegExp
  handleCopy: (content: string) => void
  handleRating: (index: number, rating: 'up' | 'down') => void
  handleEditUserMessage?: (msgId: string | undefined, index: number, newContent: string) => void
}

/**
 * Isolated subscriber for live streaming status so only the actively generating
 * last row re-renders when `activeThinkingStatus` updates.
 */
const ActiveStreamingStatus: React.FC<{ isGenerating?: boolean; fallbackLabel: string }> = React.memo(
  ({ isGenerating = false, fallbackLabel }) => {
    const status = useAIStore((s) => s.activeThinkingStatus)
    return <ThinkingIndicator isGenerating={isGenerating} label={status || fallbackLabel} />
  }
)
ActiveStreamingStatus.displayName = 'ActiveStreamingStatus'

/**
 * ChatMessageRow renders an individual message row (user or assistant)
 * with inline mention badges, thinking indicators, message bubble, and copy/feedback actions.
 */
export const ChatMessageRow: React.FC<ChatMessageRowProps> = React.memo(
  ({
    msg,
    index,
    isLast,
    isChatLoading,
    userMentionRegex,
    handleCopy,
    handleRating,
    handleEditUserMessage
  }) => {
    const [isEditingUser, setIsEditingUser] = useState(false)
    const isRowStreaming = isLast && isChatLoading

    return (
      <div
        className={`chat-row ${msg.role}`}
        style={{
          marginBottom: msg.role === 'user' ? '10px' : '20px',
          display: 'flex',
          flexDirection: 'row',
          gap: '6px',
          justifyContent: msg.role === 'user' ? 'flex-end' : 'flex-start',
          alignItems: 'flex-start',
          width: '100%',
          minHeight: '28px',
          willChange: 'auto'
        }}
      >
        <div
          className="chat-content-stack"
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: msg.role === 'user' ? 'flex-end' : 'flex-start',
            maxWidth: msg.role === 'user' ? (isEditingUser ? '100%' : '85%') : '100%',
            minWidth: 0,
            flexShrink: 1,
            width: msg.role === 'user' ? (isEditingUser ? '100%' : 'auto') : '100%',
            marginLeft: msg.role === 'user' ? 'auto' : '0'
          }}
        >
          <div
            className={`chat-bubble ${msg.role}${isEditingUser ? ' is-editing' : ''}`}
            style={{
              padding: msg.role === 'user' ? '4px 0' : undefined,
              width: msg.role === 'user' ? (isEditingUser ? '100%' : 'auto') : '100%',
              maxWidth: '100%',
              boxSizing: 'border-box'
            }}
          >
            {msg.role === 'user' ? (
              (() => {
                const rawContent = msg.content || ''
                // Extract leading @[Title] attachments (from drag-and-drop / composer chips)
                // so they render as sleek, compact, truncated file chips above the prompt text.
                const leadingAttachments: string[] = []
                let remainingText = rawContent
                const leadingRegex = /^\s*@\[([^\]]+)\]\s*/
                while (leadingRegex.test(remainingText)) {
                  const m = remainingText.match(leadingRegex)
                  if (!m) break
                  const clean = m[1].trim()
                  if (clean) leadingAttachments.push(clean)
                  remainingText = remainingText.slice(m[0].length)
                }

                if (isEditingUser) {
                  const attachmentPrefix =
                    leadingAttachments.length > 0
                      ? `${leadingAttachments.map((a) => `@[${a}]`).join(' ')} `
                      : ''
                  return (
                    <LuminaUserMessageEditor
                      initialText={remainingText}
                      onCancel={() => setIsEditingUser(false)}
                      onSave={(nextText) => {
                        setIsEditingUser(false)
                        handleEditUserMessage?.(msg.id, index, `${attachmentPrefix}${nextText}`.trim())
                      }}
                    />
                  )
                }

                const parts = remainingText.split(userMentionRegex)

                return (
                  <div className="user-message-stack">
                    {leadingAttachments.length > 0 && (
                      <div className="user-message-attachments">
                        {leadingAttachments.map((att, aIdx) => {
                          const displayName = att.split(/[/\\]/).pop() || att
                          return (
                            <LuminaEntityMention
                              key={`${att}-${aIdx}`}
                              target={att}
                              label={displayName}
                              prefixAt={false}
                              className="user-attachment-chip"
                            />
                          )
                        })}
                      </div>
                    )}
                    {remainingText.trim().length > 0 && (
                      <div
                        className="user-message-inline"
                        style={{
                          wordBreak: 'break-word',
                          overflowWrap: 'anywhere',
                          whiteSpace: 'pre-wrap',
                          textAlign: 'left',
                          maxWidth: '100%'
                        }}
                      >
                        {parts.map((part, pIdx) => {
                          if (part.startsWith('@') && part.length > 1) {
                            // Never turn an email domain (e.g. user@gmail.com) into a mention chip
                            const prevPart = pIdx > 0 ? parts[pIdx - 1] : ''
                            if (/[a-zA-Z0-9._%+-]$/.test(prevPart)) {
                              return part
                            }

                            let rawTarget = part.slice(1)
                            const isExplicitBracketed =
                              rawTarget.startsWith('[') && rawTarget.endsWith(']')
                            if (isExplicitBracketed) {
                              rawTarget = rawTarget.slice(1, -1)
                            }
                            const punctMatch = rawTarget.match(/[.,!?:;)]+$/)
                            const trailingPunc = punctMatch ? punctMatch[0] : ''
                            const cleanTarget = trailingPunc
                              ? rawTarget.slice(0, -trailingPunc.length).trim()
                              : rawTarget.trim()

                            if (!cleanTarget) return part

                            // For unbracketed @tokens, only render a file/folder chip if it actually
                            // resolves to a workspace entity (keeps @gmail.com, @handles, etc. plain)
                            if (!isExplicitBracketed) {
                              const resolved = resolveWorkspaceEntity(cleanTarget, undefined, {
                                strictMatch: true
                              })
                              if (!resolved.exists || resolved.type === 'external') {
                                return part
                              }
                            }

                            const displayName = cleanTarget.split(/[/\\]/).pop() || cleanTarget

                            return (
                              <React.Fragment key={pIdx}>
                                <LuminaEntityMention
                                  target={cleanTarget}
                                  label={displayName}
                                  prefixAt={false}
                                />
                                {trailingPunc}
                              </React.Fragment>
                            )
                          }
                          return part
                        })}
                      </div>
                    )}
                  </div>
                )
              })()
            ) : msg.role === 'assistant' &&
              !msg.content?.trim() &&
              !msg.imageUrl &&
              isLast &&
              (isChatLoading || msg.isGenerating) ? (
              <ActiveStreamingStatus
                isGenerating={msg.isGenerating}
                fallbackLabel={msg.isGenerating ? 'Generating image...' : 'Thinking...'}
              />
            ) : (
              <>
                <MessageContent
                  content={msg.content}
                  isStreaming={isRowStreaming}
                  imageUrl={msg.imageUrl}
                  imagePrompt={msg.imagePrompt}
                  onCopy={handleCopy}
                  onSkipThinking={() => useAIStore.getState().skipThinking?.()}
                />
                {isRowStreaming && (
                  <div className="chat-streaming-status-slot">
                    <ActiveStreamingStatus
                      fallbackLabel={
                        msg.content?.includes('<lumina-activity>')
                          ? 'Finalizing workspace changes...'
                          : 'Writing...'
                      }
                    />
                  </div>
                )}
              </>
            )}
          </div>
          {msg.role === 'user' && !isEditingUser && (
            <LuminaUserMessageActions
              content={msg.content || ''}
              onCopy={handleCopy}
              onStartEdit={() => setIsEditingUser(true)}
            />
          )}
          {msg.role === 'assistant' && !isRowStreaming && (
            <ChatActions
              msg={msg}
              index={index}
              onCopy={handleCopy}
              onRate={handleRating}
            />
          )}
        </div>
      </div>
    )
  },
  (prevProps, nextProps) => {
    const prevStreaming = prevProps.isLast && prevProps.isChatLoading
    const nextStreaming = nextProps.isLast && nextProps.isChatLoading
    return (
      prevProps.msg.content === nextProps.msg.content &&
      prevProps.msg.role === nextProps.msg.role &&
      prevProps.msg.imageUrl === nextProps.msg.imageUrl &&
      prevProps.msg.isGenerating === nextProps.msg.isGenerating &&
      prevProps.msg.rating === nextProps.msg.rating &&
      prevProps.msg.timestamp === nextProps.msg.timestamp &&
      prevProps.msg.sources?.join('|') === nextProps.msg.sources?.join('|') &&
      prevProps.isLast === nextProps.isLast &&
      prevStreaming === nextStreaming &&
      prevProps.userMentionRegex === nextProps.userMentionRegex
    )
  }
)

export const LuminaChatMessageRow = ChatMessageRow
export default ChatMessageRow
