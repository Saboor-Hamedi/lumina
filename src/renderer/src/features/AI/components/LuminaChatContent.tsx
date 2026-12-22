import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react'
import { Virtuoso, type VirtuosoHandle, type Components } from 'react-virtuoso'
import { useShallow } from 'zustand/react/shallow'
import { useAIStore } from '../tools/lumina'
import { useWorkspaceStore } from '../../../core/store/workspaceStore'
import { Composer } from '../Composer'
import { ChatMessageRow } from './LuminaChatMessageRow'
import { LuminaSession } from './LuminaSession'
import { ChatFooterStatus } from './LuminaChatFooterStatus'
import { ChatEmptyState, ChatEmptyHero, ChatWelcomeShortcuts } from './LuminaChatEmptyState'
import { LuminaAnalyticsDropdown } from './LuminaAnalyticsDropdown'
import { LuminaSelectionToolbar } from '../dictionary/LuminaSelectionToolbar'
import { LuminaApprovalCard } from '../safety'
import { useChatScroll } from '../hooks/useChatScroll'
import { useScopedSelectAll } from '../hooks/useScopedSelectAll'
import { getBrainDocuments } from '../services/brainKnowledge'
import ToolTip from '../../../components/atoms/ToolTip'
import { Popover } from '../../../ui'
import { BarChart3, Plus, PanelLeft, Trash2, MoreHorizontal } from 'lucide-react'
import '../css/lumina.css'
import '../css/luminaWorkbench.css'

export interface LuminaChatContentProps {
  isSidebar?: boolean
  isModal?: boolean
  onPopOut?: (() => void) | null
  onHeaderPointerDown?: (e: React.PointerEvent) => void
  headerEndAction?: React.ReactNode
}

interface ChatVirtuosoContext {
  chatMessages: any[]
  isChatLoading: boolean
  activeThinkingStatus: string | null
  chatError: string | null
  onRetry: () => void
  onContinue: () => void
}

const CHAT_VIRTUOSO_VIEWPORT = { top: 400, bottom: 400 } as const

const ChatVirtuosoList = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ style, children, className, ...props }, ref) => (
    <div
      ref={ref}
      {...props}
      className={`chat-msg-list${className ? ` ${className}` : ''}`}
      style={style}
    >
      {children}
    </div>
  )
)
ChatVirtuosoList.displayName = 'ChatVirtuosoList'

const ChatVirtuosoFooter: React.FC<{ context?: ChatVirtuosoContext }> = ({ context }) => {
  if (!context) return null
  return (
    <div className="chat-virtuoso-footer-wrap">
      <ChatFooterStatus
        chatMessages={context.chatMessages}
        isChatLoading={context.isChatLoading}
        activeThinkingStatus={context.activeThinkingStatus}
        chatError={context.chatError}
        onRetry={context.onRetry}
        onContinue={context.onContinue}
      />
    </div>
  )
}

const CHAT_VIRTUOSO_COMPONENTS: Components<any, ChatVirtuosoContext> = {
  List: ChatVirtuosoList as any,
  Footer: ChatVirtuosoFooter
}

const computeChatItemKey = (index: number, msg: any) => msg?.id || `msg-${index}`

/**
 * LuminaChatContent is the primary chat viewport component:
 * manages session switching, message virtualized rendering, auto-scrolling,
 * copy/rating reactions, and the docked composer.
 */
export const LuminaChatContent: React.FC<LuminaChatContentProps> = React.memo(
  ({ isSidebar = false, isModal = false, onHeaderPointerDown, headerEndAction }) => {
    const {
      chatMessages,
      isChatLoading,
      sessionsLoaded,
      activeThinkingStatus,
      chatError,
      sendChatMessage,
      cancelChat,
      loadSessions,
      sessions,
      activeSessionId,
      createNewSession,
      switchSession,
      deleteSession,
      renameSession,
      togglePinSession,
      duplicateSession,
      clearSessionMessages
    } = useAIStore(
      useShallow((s) => ({
        chatMessages: s.chatMessages,
        isChatLoading: s.isChatLoading,
        sessionsLoaded: s.sessionsLoaded,
        activeThinkingStatus: s.activeThinkingStatus,
        chatError: s.chatError,
        sendChatMessage: s.sendChatMessage,
        cancelChat: s.cancelChat,
        loadSessions: s.loadSessions,
        sessions: s.sessions,
        activeSessionId: s.activeSessionId,
        createNewSession: s.createNewSession,
        switchSession: s.switchSession,
        deleteSession: s.deleteSession,
        renameSession: s.renameSession,
        togglePinSession: s.togglePinSession,
        duplicateSession: s.duplicateSession,
        clearSessionMessages: s.clearSessionMessages
      }))
    )

    const { selectedNote, notes, folders } = useWorkspaceStore(
      useShallow((state: any) => ({
        selectedNote: state.selectedNote,
        notes: state.notes || [],
        folders: state.folders || []
      }))
    )

    const [isActionsOpen, setIsActionsOpen] = useState(false)
    const actionsMenuRef = useRef<HTMLDivElement | null>(null)

    const brainDocs = useMemo(() => getBrainDocuments(), [])

    const userMentionRegex = useMemo(() => {
      const folderItems = (folders || []).flatMap((f: string) => [f, f.split('/').pop() || f])
      const list = [...(notes || []), ...brainDocs]
      const titles = [
        ...folderItems,
        ...list.map((s: any) => s.title || s.name)
      ]
        .filter(Boolean)
        .sort((a: string, b: string) => b.length - a.length)
        .slice(0, 120)
        .map((t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))

      // Never match '@' inside email addresses (e.g. user@gmail.com) via negative lookbehind
      if (titles.length > 0) {
        return new RegExp(
          `((?<![a-zA-Z0-9._%+-])@\\[[^\\]]+\\]|(?<![a-zA-Z0-9._%+-])@(?:${titles.join('|')}|[a-zA-Z0-9_\\-./]+))`,
          'gi'
        )
      }
      return /((?<![a-zA-Z0-9._%+-])@\[[^\]]+\]|(?<![a-zA-Z0-9._%+-])@[a-zA-Z0-9_\-./]+)/g
    }, [notes, folders, brainDocs])

    const [showSessions, setShowSessions] = useState<boolean>(false)
    const [isWorkbenchOpen, setIsWorkbenchOpen] = useState<boolean>(false)
    const virtuosoRef = useRef<VirtuosoHandle | null>(null)
    const { listRef, autoScrollRef, handleMessageScroll } = useChatScroll(
      chatMessages,
      isChatLoading
    )

    const rootRef = useRef<HTMLDivElement | null>(null)
    const { containerProps } = useScopedSelectAll({
      containerRef: rootRef,
      isEnabled: isSidebar
    })

    // Load chat history on mount only if not already initialized
    useEffect(() => {
      if ((!sessions || sessions.length === 0) && !isChatLoading) {
        loadSessions()
      }
    }, [])

    // Listen for external toggle history event (from sidebar header)
    useEffect(() => {
      const handleToggle = () => setShowSessions((prev) => !prev)
      const handleWorkbench = () => setIsWorkbenchOpen((prev) => !prev)
      window.addEventListener('ai-toggle-history', handleToggle)
      window.addEventListener('open-ai-workbench', handleWorkbench)
      return () => {
        window.removeEventListener('ai-toggle-history', handleToggle)
        window.removeEventListener('open-ai-workbench', handleWorkbench)
      }
    }, [])

    const handleCopy = useCallback((text: string) => {
      navigator.clipboard.writeText(text)
    }, [])

    const handleRating = useCallback(
      (index: number, type: 'up' | 'down') => {
        const current = chatMessages[index]?.rating
        const newRating = current === type ? null : type
        const updated = [...chatMessages]
        if (updated[index]) {
          updated[index] = { ...updated[index], rating: newRating }
          useAIStore.setState({ chatMessages: updated })
        }
      },
      [chatMessages]
    )

    const handleSendMessage = useCallback(
      async (text: string, mode: string = 'Standard', attachedMentions: any[] = []) => {
        if (!text.trim() && attachedMentions.length === 0) return
        autoScrollRef.current = true
        requestAnimationFrame(() => {
          virtuosoRef.current?.scrollToIndex({ index: 'LAST', align: 'end', behavior: 'auto' })
        })

        try {
          const contextSnippets: any[] = []
          const addedIds = new Set()

          if (attachedMentions.length > 0) {
            attachedMentions.forEach((snippet) => {
              contextSnippets.push(snippet)
              addedIds.add(snippet.id)
            })
          } else if (selectedNote && !addedIds.has(selectedNote.id)) {
            contextSnippets.push(selectedNote)
            addedIds.add(selectedNote.id)
          }

          await sendChatMessage(text, contextSnippets, mode, attachedMentions)
        } catch (err) {
          console.error('Error sending message:', err)
        }
      },
      [selectedNote, sendChatMessage, autoScrollRef]
    )

    const handleEditUserMessage = useCallback(
      async (msgId: string | undefined, fallbackIndex: number, newContent: string) => {
        const trimmed = newContent.trim()
        if (!trimmed) return

        // Stop any in-flight stream before branching from the edited query
        if (useAIStore.getState().isChatLoading) {
          cancelChat()
        }

        const current = useAIStore.getState().chatMessages || []
        let targetIdx = msgId ? current.findIndex((m) => m.id === msgId) : -1
        if (targetIdx < 0 && fallbackIndex >= 0 && fallbackIndex < current.length) {
          targetIdx = fallbackIndex
        }
        if (targetIdx < 0) return

        // Keep all turns before the edited query intact, drop the old query & subsequent turns, then re-send
        const truncated = current.slice(0, targetIdx)
        useAIStore.setState({ chatMessages: truncated, chatError: null })
        await handleSendMessage(trimmed)
      },
      [cancelChat, handleSendMessage]
    )

    const handleRetry = useCallback(() => {
      const lastUser = [...chatMessages].reverse().find((m) => m.role === 'user')
      if (lastUser && lastUser.content) {
        handleSendMessage(lastUser.content)
      }
    }, [chatMessages, handleSendMessage])

    const handleContinue = useCallback(() => {
      if (isChatLoading) return
      const store = useAIStore.getState() as any
      store?.sendChatMessage?.(
        'Generation stopped before finishing. Continue from where you left off, fix any remaining issues, update the plan steps to done, and finish the task.',
        [],
        'Standard',
        [],
        { displayMessage: 'Continue' }
      )
    }, [isChatLoading])

    const visibleMessages = useMemo(() => {
      return chatMessages.filter((msg, index) => {
        const isEmptyAssistant =
          msg.role === 'assistant' && !msg.content?.trim() && !msg.imageUrl
        const isLastMessage = index === chatMessages.length - 1

        if (isEmptyAssistant) {
          if (!isLastMessage) return false
          if (!isChatLoading && !msg.isGenerating) return false
        }
        return true
      })
    }, [chatMessages, isChatLoading])

    const visibleMessagesLength = visibleMessages.length

    const renderMessageItem = useCallback(
      (index: number, msg: any) => (
        <ChatMessageRow
          msg={msg}
          index={index}
          isLast={index === visibleMessagesLength - 1}
          isChatLoading={isChatLoading}
          activeThinkingStatus={activeThinkingStatus}
          userMentionRegex={userMentionRegex}
          handleCopy={handleCopy}
          handleRating={handleRating}
          handleEditUserMessage={handleEditUserMessage}
        />
      ),
      [
        visibleMessagesLength,
        isChatLoading,
        activeThinkingStatus,
        userMentionRegex,
        handleCopy,
        handleRating,
        handleEditUserMessage
      ]
    )

    const virtuosoContext = useMemo<ChatVirtuosoContext>(
      () => ({
        chatMessages,
        isChatLoading,
        activeThinkingStatus,
        chatError,
        onRetry: handleRetry,
        onContinue: handleContinue
      }),
      [chatMessages, isChatLoading, activeThinkingStatus, chatError, handleRetry, handleContinue]
    )

    const handleVirtuosoFollowOutput = useCallback(
      (isAtBottom: boolean) => (autoScrollRef.current && isAtBottom ? 'auto' : false),
      [autoScrollRef]
    )

    const handleVirtuosoAtBottomChange = useCallback(
      (atBottom: boolean) => {
        autoScrollRef.current = atBottom
      },
      [autoScrollRef]
    )

    const handleVirtuosoScrollerRef = useCallback(
      (el: HTMLElement | Window | null) => {
        listRef.current = el instanceof HTMLElement ? (el as HTMLDivElement) : null
      },
      [listRef]
    )

    const isCenteredWelcome = !isSidebar && visibleMessages.length === 0

    return (
      <div
        ref={rootRef}
        tabIndex={-1}
        {...containerProps}
        className={`ai-chat-content-root ${isSidebar ? 'is-sidebar-docked' : ''}`}
        style={{
          outline: 'none',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          position: 'relative',
          overflow: 'hidden',
          fontFamily: 'var(--font-editor, inherit)',
          background: isSidebar ? 'var(--bg-sidebar)' : 'var(--bg-editor, var(--bg-app))',
          color: 'var(--text-main)'
        }}
      >
        {/* Sleek AI Session Header — sits across top so History toggle is always unobstructed */}
        <div
          className="lumina-session-header"
          onPointerDown={onHeaderPointerDown}
          style={onHeaderPointerDown ? { cursor: 'grab' } : undefined}
        >
          <div className="session-header-left">
            <ToolTip text={showSessions ? 'Hide Sidebar' : 'Toggle Sidebar'} position="bottom">
              <button
                type="button"
                className={`session-header-btn ${showSessions ? 'active' : ''}`}
                onClick={(e) => {
                  e.stopPropagation()
                  if (document.body.classList.contains('is-global-resizing')) return
                  setShowSessions((prev) => !prev)
                }}
                aria-label="Toggle Sidebar"
              >
                <PanelLeft size={14} />
              </button>
            </ToolTip>
          </div>

          <div className="session-header-right" ref={actionsMenuRef} style={{ position: 'relative' }}>
            <ToolTip text="Chat Actions" position="bottom">
              <button
                type="button"
                className={`session-header-btn ${isActionsOpen || isWorkbenchOpen ? 'active' : ''}`}
                onClick={(e) => {
                  e.stopPropagation()
                  setIsActionsOpen((prev) => !prev)
                }}
                aria-label="Chat Actions"
                aria-expanded={isActionsOpen}
              >
                <MoreHorizontal size={14} />
              </button>
            </ToolTip>

            <Popover
              isOpen={isActionsOpen}
              onClose={() => setIsActionsOpen(false)}
              anchorRef={actionsMenuRef}
              placement="bottom-end"
              className="activity-bar-help-popover"
              role="menu"
            >
              <button
                type="button"
                role="menuitem"
                className="activity-bar-help-item"
                onClick={(e) => {
                  e.stopPropagation()
                  setIsActionsOpen(false)
                  createNewSession()
                }}
              >
                <Plus size={13} />
                <span>New Chat</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="activity-bar-help-item"
                onClick={(e) => {
                  e.stopPropagation()
                  setIsActionsOpen(false)
                  setIsWorkbenchOpen((prev) => !prev)
                }}
              >
                <BarChart3 size={13} />
                <span>Analytics</span>
              </button>
              {chatMessages.length > 0 && (
                <button
                  type="button"
                  role="menuitem"
                  className="activity-bar-help-item"
                  onClick={(e) => {
                    e.stopPropagation()
                    setIsActionsOpen(false)
                    if (activeSessionId) clearSessionMessages(activeSessionId)
                  }}
                >
                  <Trash2 size={13} />
                  <span>Clear Messages</span>
                </button>
              )}
            </Popover>

            {isWorkbenchOpen && (isModal || isSidebar) && (
              <LuminaAnalyticsDropdown onClose={() => setIsWorkbenchOpen(false)} />
            )}

            {headerEndAction}
          </div>
        </div>

        <div
          className={`chat-container ${showSessions ? 'sidebar-open' : 'sidebar-closed'}`}
          style={{
            flex: 1,
            minHeight: 0,
            width: '100%',
            display: 'flex',
            position: 'relative',
            overflow: 'hidden'
          }}
        >
          {/* Sessions Sidebar (strictly under header; pushes chat + composer in tab mode) */}
          {!isModal && (
            <LuminaSession
              isOpen={showSessions}
              onClose={isSidebar ? () => setShowSessions(false) : null}
              sessions={sessions}
              activeSessionId={activeSessionId}
              createNewSession={() => {
                createNewSession()
                if (isSidebar) setShowSessions(false)
              }}
              switchSession={(id) => {
                switchSession(id)
                if (isSidebar) setShowSessions(false)
              }}
              deleteSession={deleteSession}
              renameSession={renameSession}
              togglePinSession={togglePinSession}
              duplicateSession={duplicateSession}
              clearSessionMessages={clearSessionMessages}
            />
          )}

          {/* Chat Main Area (messages + composer — pushed cleanly when session sidebar opens) */}
          <div
            className={`chat-main ${isCenteredWelcome ? 'is-centered-welcome' : 'has-messages'}`}
            style={{
              flex: 1,
              height: '100%',
              minHeight: 0,
              minWidth: 0,
              display: 'flex',
              flexDirection: 'column',
              position: 'relative'
            }}
            onClick={() => {
              if (isSidebar && showSessions) setShowSessions(false)
            }}
          >

            <div
              className={`chat-messages ${isCenteredWelcome ? 'is-centered-welcome' : ''}${
                visibleMessages.length > 0 ? ' is-virtualized' : ''
              }`}
              ref={visibleMessages.length === 0 ? listRef : undefined}
              onScroll={visibleMessages.length === 0 ? handleMessageScroll : undefined}
            >
              {visibleMessages.length === 0 ? (
                isSidebar ? (
                  <ChatEmptyState />
                ) : (
                  <div className="chat-welcome-top-spacer">
                    <ChatEmptyHero />
                  </div>
                )
              ) : (
                <Virtuoso
                  key={activeSessionId || 'active-session'}
                  ref={virtuosoRef}
                  className="chat-virtuoso-scroller"
                  style={{ flex: 1, height: '100%', width: '100%' }}
                  data={visibleMessages}
                  context={virtuosoContext}
                  components={CHAT_VIRTUOSO_COMPONENTS}
                  computeItemKey={computeChatItemKey}
                  itemContent={renderMessageItem}
                  initialTopMostItemIndex={Math.max(0, visibleMessages.length - 1)}
                  increaseViewportBy={CHAT_VIRTUOSO_VIEWPORT}
                  atBottomThreshold={40}
                  atBottomStateChange={handleVirtuosoAtBottomChange}
                  followOutput={handleVirtuosoFollowOutput}
                  scrollerRef={handleVirtuosoScrollerRef}
                  onScroll={handleMessageScroll}
                />
              )}
            </div>

            <div
              className={`modal-composer-dock-wrapper ${isSidebar ? 'is-sidebar-docked' : ''} ${isCenteredWelcome ? 'is-centered-welcome' : ''}`}
              style={{
                width: '100%',
                background: 'transparent',
                display: 'flex',
                justifyContent: 'center',
                padding: isSidebar ? '0 8px 10px 8px' : '0 16px 14px 16px',
                boxSizing: 'border-box',
                flexShrink: 0,
                position: 'relative',
                overflow: 'visible',
                zIndex: 100
              }}
            >
              <div
                style={{
                  maxWidth: isSidebar ? '100%' : '760px',
                  width: '100%',
                  margin: '0 auto',
                  position: 'relative'
                }}
              >
                <LuminaApprovalCard />
                <Composer
                  isSidebar={isSidebar}
                  onSend={handleSendMessage}
                  isLoading={isChatLoading}
                  onStop={cancelChat}
                  onCancel={cancelChat}
                />
                {isCenteredWelcome && <ChatWelcomeShortcuts />}
              </div>
            </div>

            {!isSidebar && (
              <div
                className={`chat-welcome-bottom-slot ${isCenteredWelcome ? 'is-open' : 'is-collapsed'}`}
                aria-hidden="true"
              />
            )}
          </div>
        </div>

        {/* Lumina Dock Status Bar — matches main app 28px StatusBar so composer aligns flush with Sidebar & Editor */}
        {!isModal && !isSidebar && (
          <div className="lumina-dock-statusbar" role="status" aria-label="Lumina Status Bar">
            <div className="lumina-dock-statusbar-left">
              <ToolTip text="New Chat" position="top">
                <button
                  type="button"
                  className="status-bar-btn"
                  onClick={() => createNewSession()}
                  aria-label="New Chat"
                >
                  <Plus size={12} />
                  <span>New Chat</span>
                </button>
              </ToolTip>
              <ToolTip text="AI Usage & Analytics" position="top">
                <button
                  type="button"
                  className={`status-bar-btn${isWorkbenchOpen ? ' active' : ''}`}
                  onClick={() => setIsWorkbenchOpen((prev) => !prev)}
                  aria-label="Analytics"
                  aria-expanded={isWorkbenchOpen}
                >
                  <BarChart3 size={12} />
                  <span>Analytics</span>
                </button>
              </ToolTip>
              {chatMessages.length > 0 && (
                <ToolTip text="Clear Messages" position="top">
                  <button
                    type="button"
                    className="status-bar-btn"
                    onClick={() => {
                      if (activeSessionId) clearSessionMessages(activeSessionId)
                    }}
                    aria-label="Clear Messages"
                  >
                    <Trash2 size={12} />
                    <span>Clear</span>
                  </button>
                </ToolTip>
              )}
            </div>

            <div className="lumina-dock-statusbar-right">
              <span className="lumina-dock-statusbar-meta">
                {isChatLoading
                  ? 'Thinking…'
                  : chatMessages.length > 0
                    ? `${chatMessages.length} ${chatMessages.length === 1 ? 'msg' : 'msgs'}`
                    : 'Ready'}
              </span>
            </div>

            {isWorkbenchOpen && (
              <LuminaAnalyticsDropdown onClose={() => setIsWorkbenchOpen(false)} />
            )}
          </div>
        )}
        <LuminaSelectionToolbar scope="chat" />
      </div>
    )
  }
)

export default LuminaChatContent
