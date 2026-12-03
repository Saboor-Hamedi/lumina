import React, { Suspense, lazy, useState, useCallback, useEffect, useRef, useMemo, KeyboardEvent, DragEvent } from 'react'
import { Send, Square, ChevronDown, Plus, X } from 'lucide-react'
import { useSettingsStore } from '../../core/store/SettingStore'
import { useWorkspaceStore } from '../../core/store/workspaceStore'
import ToolTip from '../../components/atoms/ToolTip'
import VoiceButton, { LuminaLiveVoiceButton } from '../voice'
import { useComposerTextarea } from './hooks/useComposerTextarea'
import { useComposerVoice } from './hooks/useComposerVoice'
import { useComposerAutocomplete } from './hooks/useComposerAutocomplete'
import { getEntityIconForTarget } from './components/LuminaEntityMention'
import { LuminaLocalPermissionBanner, LuminaLocalPermissionDropdown } from '../localAccess'
import { McpApprovalBanner, useMcpStore } from '../MCP'
import { getAIMode } from './modes'
import './css/composer.css'

import LuminaSlash from './LuminaSlash'
const LuminaMention = lazy(() => import('./LuminaMention'))

export interface ComposerProps {
  onSend: (text: string, mode: string, attachedMentions: any[]) => void
  onStop?: () => void
  onCancel?: () => void
  isLoading?: boolean
  isSidebar?: boolean
}

/**
 * Composer provides the primary input card for Lumina AI prompts:
 * auto-resizing textarea, voice-to-text recording, keyboard shortcuts,
 * command (/), and context (@) autocomplete triggers.
 */
export const Composer: React.FC<ComposerProps> = ({
  onSend,
  onStop,
  onCancel,
  isLoading = false,
  isSidebar = false
}) => {
  const [input, setInput] = useState<string>('')
  const [isDragOver, setIsDragOver] = useState<boolean>(false)
  const composerCardRef = useRef<HTMLDivElement | null>(null)
  const backdropRef = useRef<HTMLDivElement | null>(null)
  const handleStop = onStop || onCancel

  const { settings, updateSetting } = useSettingsStore()
  const workspaceNotes = useWorkspaceStore((s) => s.notes || [])
  const mode = getAIMode(settings.activeAIMode).name
  const setMode = (newMode: string) => updateSetting('activeAIMode', newMode)

  const textareaRef = useComposerTextarea({ input, isSidebar, isLoading })
  useEffect(() => {
    const mcp = useMcpStore.getState()
    if (!mcp.hydrated) {
      void mcp.hydrate()
    }
  }, [])
  useComposerVoice({
    input,
    setInput,
    textareaRef,
    onAutoSend: (finalText) => {
      if (!isLoading && finalText.trim()) {
        onSend(finalText.trim(), mode, attachedMentions)
        setAttachedMentions([])
      }
    }
  })

  const {
    showSlashMenu,
    setShowSlashMenu,
    slashFilter,
    setSlashFilter,
    showMentionMenu,
    setShowMentionMenu,
    mentionFilter,
    attachedMentions,
    setAttachedMentions,
    handleInputChange,
    handleCommandSelect,
    handleMentionSelect,
    removeMention
  } = useComposerAutocomplete({
    input,
    setInput,
    textareaRef,
    setMode,
    mode,
    onSend
  })

  // Build ordered list of mentionable note titles (longest first so multi-word titles match cleanly)
  const mentionLookup = useMemo(() => {
    const byTitleLower = new Map<string, any>()
    for (const m of attachedMentions) {
      if (m?.title) byTitleLower.set(String(m.title).toLowerCase(), m)
    }
    for (const n of workspaceNotes) {
      if (n?.title && !byTitleLower.has(String(n.title).toLowerCase())) {
        byTitleLower.set(String(n.title).toLowerCase(), n)
      }
    }
    const titles = Array.from(byTitleLower.keys()).sort((a, b) => b.length - a.length)
    if (titles.length === 0) return { byTitleLower, regex: null as RegExp | null }
    const escaped = titles.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    return {
      byTitleLower,
      regex: new RegExp(`(@(?:${escaped.join('|')}))(?=$|[\\s.,!?:;)])`, 'gi')
    }
  }, [attachedMentions, workspaceNotes])

  // Tokenize composer text into plain segments and inline @mention link segments
  const composerMentionSegments = useMemo(() => {
    if (!input || !mentionLookup.regex) {
      return [{ text: input, start: 0, end: input.length, note: null as any }]
    }
    const segments: Array<{ text: string; start: number; end: number; note: any | null }> = []
    const regex = new RegExp(mentionLookup.regex.source, 'gi')
    let lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = regex.exec(input)) !== null) {
      const mStart = match.index
      const mText = match[1]
      const mEnd = mStart + mText.length
      if (mStart > lastIndex) {
        segments.push({ text: input.slice(lastIndex, mStart), start: lastIndex, end: mStart, note: null })
      }
      const note = mentionLookup.byTitleLower.get(mText.slice(1).toLowerCase()) || null
      segments.push({ text: mText, start: mStart, end: mEnd, note })
      lastIndex = mEnd
    }
    if (lastIndex < input.length) {
      segments.push({ text: input.slice(lastIndex), start: lastIndex, end: input.length, note: null })
    }
    return segments
  }, [input, mentionLookup])

  const hasInlineMentions = useMemo(
    () => composerMentionSegments.some((seg) => Boolean(seg.note)),
    [composerMentionSegments]
  )

  const handleTextareaClick = useCallback(
    (e: React.MouseEvent<HTMLTextAreaElement>) => {
      const ta = e.currentTarget
      if (ta.selectionStart !== ta.selectionEnd) return
      const pos = ta.selectionStart
      // Only open when clicking strictly inside an @mention link (clicking at the end lets you keep typing)
      const hit = composerMentionSegments.find(
        (seg) => seg.note && pos > seg.start && pos < seg.end
      )
      if (hit?.note) {
        const store = useWorkspaceStore.getState()
        const resolved =
          (store.notes || []).find(
            (n: any) =>
              n.id === hit.note.id ||
              (n.title && hit.note.title && n.title.toLowerCase() === String(hit.note.title).toLowerCase())
          ) || hit.note
        if (resolved && resolved.id && !resolved.isFolder) {
          store.setSelectedNote(resolved)
        }
      }
    },
    [composerMentionSegments]
  )

  const handleTextareaScroll = useCallback((e: React.UIEvent<HTMLTextAreaElement>) => {
    if (backdropRef.current) {
      backdropRef.current.scrollTop = e.currentTarget.scrollTop
    }
  }, [])

  const handleSend = useCallback(() => {
    const trimmedInput = input.trim()
    if ((!trimmedInput && attachedMentions.length === 0) || isLoading) return

    // Prepend any attached mentions not already written inline so Lumina renders clean truncated pills
    const missingMentions = attachedMentions
      .map((m) => String(m?.title || m?.name || '').trim())
      .filter((title) => title && !trimmedInput.toLowerCase().includes(`@${title.toLowerCase()}`))
      .map((title) => `@[${title}]`)

    const finalPrompt = [missingMentions.join(' '), trimmedInput].filter(Boolean).join(' ')
    onSend(finalPrompt, mode, attachedMentions)
    setInput('')
    setAttachedMentions([])
  }, [input, isLoading, onSend, mode, attachedMentions, setAttachedMentions])

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (showSlashMenu || showMentionMenu) {
      if (e.key === 'Enter' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault()
        return
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  const getProviderLabel = (): string => {
    switch (settings.activeProvider) {
      case 'openai':
        return 'GPT-4o'
      case 'anthropic':
        return 'Claude'
      case 'gemini':
        return 'Gemini'
      case 'openrouter':
        return 'OpenRouter'
      case 'ollama':
        return 'Ollama'
      default:
        return 'DeepSeek'
    }
  }

  const toggleProvider = () =>
    window.dispatchEvent(new CustomEvent('open-ai-settings'))

  const isNoteDrag = (e: DragEvent): boolean => {
    const types = Array.from(e.dataTransfer?.types || [])
    return (
      types.includes('application/lumina-snippet') ||
      types.includes('application/x-lumina-node') ||
      types.includes('application/lumina-note')
    )
  }

  const handleComposerDragOver = useCallback((e: DragEvent<HTMLDivElement>) => {
    if (!isNoteDrag(e)) return
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'copy'
    setIsDragOver(true)
    window.dispatchEvent(
      new CustomEvent('lumina:workspace-drag-hover', {
        detail: { isOver: false, isExternal: false, title: '', count: 1 }
      })
    )
  }, [])

  const handleComposerDragLeave = useCallback((e: DragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setIsDragOver(false)
    }
  }, [])

  const handleComposerDrop = useCallback(
    (e: DragEvent<HTMLDivElement>) => {
      if (!isNoteDrag(e)) return
      e.preventDefault()
      e.stopPropagation()
      setIsDragOver(false)

      const raw =
        e.dataTransfer.getData('application/lumina-snippet') ||
        e.dataTransfer.getData('application/x-lumina-node') ||
        e.dataTransfer.getData('application/lumina-note')
      if (!raw) return

      try {
        const parsed = JSON.parse(raw)
        const items = Array.isArray(parsed) ? parsed : [parsed]
        const storeNotes = useWorkspaceStore.getState().notes || []

        for (const item of items) {
          if (!item) continue
          const matched =
            storeNotes.find((n: any) => n.id === item.id) ||
            (item.title ? storeNotes.find((n: any) => n.title === item.title) : null)

          if (matched) {
            handleMentionSelect(matched)
          } else if (item.title || item.name || item.path) {
            handleMentionSelect({
              id: item.id || item.path || item.title || item.name,
              title: item.title || item.name || String(item.path).split('/').pop(),
              path: item.path,
              isFolder: item.type === 'folder' || Boolean(item.isFolder)
            })
          }
        }
      } catch (err) {
        console.error('[Composer] Failed to attach dropped note as mention:', err)
      }
    },
    [handleMentionSelect]
  )

  const handleMentionSelectRef = useRef(handleMentionSelect)
  handleMentionSelectRef.current = handleMentionSelect

  useEffect(() => {
    const onComposerDragHover = (e: Event) => {
      const detail = (e as CustomEvent).detail || {}
      const targetEl = detail.composerEl as HTMLElement | null
      if (!detail.isOver) {
        setIsDragOver(false)
        return
      }
      setIsDragOver(Boolean(composerCardRef.current && targetEl === composerCardRef.current))
    }

    const onComposerDropNote = (e: Event) => {
      const detail = (e as CustomEvent).detail || {}
      const targetEl = detail.composerEl as HTMLElement | null
      if (targetEl && composerCardRef.current && targetEl !== composerCardRef.current) return
      setIsDragOver(false)
      const notes = Array.isArray(detail.notes) ? detail.notes : []
      if (notes.length === 0) return

      // Attach all dropped files/PDFs/folders as compact chips without flooding the textarea
      setAttachedMentions((prev) => {
        const existingIds = new Set(prev.map((m) => m.id))
        const toAdd = notes.filter((n: any) => n && !existingIds.has(n.id))
        return toAdd.length > 0 ? [...prev, ...toAdd] : prev
      })
      setTimeout(() => {
        if (textareaRef.current) {
          textareaRef.current.focus()
          const len = textareaRef.current.value.length
          textareaRef.current.setSelectionRange(len, len)
        }
      }, 0)
    }

    window.addEventListener('lumina:composer-drag-hover', onComposerDragHover)
    window.addEventListener('lumina:composer-drop-note', onComposerDropNote)
    return () => {
      window.removeEventListener('lumina:composer-drag-hover', onComposerDragHover)
      window.removeEventListener('lumina:composer-drop-note', onComposerDropNote)
    }
  }, [setInput, setAttachedMentions, textareaRef])

  return (
    <div className={`composer-container ${isSidebar ? 'is-sidebar-docked' : ''}`}>
      {showSlashMenu && (
        <Suspense fallback={null}>
          <LuminaSlash
            isOpen={showSlashMenu}
            filterText={slashFilter}
            activeMode={mode}
            onSelect={handleCommandSelect}
            onClose={() => setShowSlashMenu(false)}
          />
        </Suspense>
      )}

      {showMentionMenu && (
        <Suspense fallback={null}>
          <LuminaMention
            isOpen={showMentionMenu}
            filterText={mentionFilter}
            onSelect={handleMentionSelect}
            onClose={() => setShowMentionMenu(false)}
          />
        </Suspense>
      )}

      <LuminaLocalPermissionBanner />
      <McpApprovalBanner />

      <div
        ref={composerCardRef}
        className={`composer-card ${isDragOver ? 'is-drag-over' : ''}`}
        onClick={() => textareaRef.current?.focus()}
        onDragEnter={handleComposerDragOver}
        onDragOver={handleComposerDragOver}
        onDragLeave={handleComposerDragLeave}
        onDrop={handleComposerDrop}
      >
        {attachedMentions.length > 0 && (
          <div
            className="composer-attachments-row"
            onClick={(e) => e.stopPropagation()}
          >
            {attachedMentions.map((item: any) => {
              const fullTitle = String(item?.title || item?.name || 'Untitled')
              return (
                <span
                  key={item.id}
                  className="mention-pill"
                  title={fullTitle}
                  onClick={() => {
                    if (!item?.isFolder && item?.id) {
                      const store = useWorkspaceStore.getState()
                      const match =
                        (store.notes || []).find((n: any) => n.id === item.id) || item
                      if (match?.id) store.setSelectedNote(match)
                    }
                  }}
                >
                  <span className="mention-pill-icon" aria-hidden="true">
                    {getEntityIconForTarget(item, 11)}
                  </span>
                  <span className="mention-pill-title">{fullTitle}</span>
                  <button
                    type="button"
                    className="mention-pill-close"
                    aria-label={`Remove ${fullTitle}`}
                    onClick={(e) => {
                      e.stopPropagation()
                      removeMention(item.id)
                    }}
                  >
                    <X size={10} />
                  </button>
                </span>
              )
            })}
          </div>
        )}
        <div className={`composer-input-area-wrapper ${hasInlineMentions ? 'has-inline-mentions' : ''}`}>
          {hasInlineMentions && (
            <div
              ref={backdropRef}
              className="composer-textarea-backdrop"
              aria-hidden="true"
            >
              {composerMentionSegments.map((seg, idx) =>
                seg.note ? (
                  <mark key={idx} className="composer-inline-mention-link">
                    {seg.text}
                  </mark>
                ) : (
                  <span key={idx} className="composer-inline-plain-text">
                    {seg.text}
                  </span>
                )
              )}
              {input.endsWith('\n') ? ' ' : ''}
            </div>
          )}
          <textarea
            ref={textareaRef}
            className="composer-textarea"
            value={input}
            onChange={handleInputChange}
            onKeyDown={handleKeyDown}
            onClick={handleTextareaClick}
            onScroll={handleTextareaScroll}
            placeholder={
              isSidebar
                ? "Ask AI... ('@', '/')"
                : "Ask Lumina AI... ('@' note, '/' cmd)"
            }
            rows={isSidebar ? 3 : 1}
            disabled={isLoading}
            spellCheck="false"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
          />
        </div>

        <div className="composer-inner-footer">
          <div className="composer-left">
            <ToolTip text="Commands & Modes (/)" position="top">
              <button
                type="button"
                className="composer-plus-btn"
                onClick={(e) => {
                  e.stopPropagation()
                  setSlashFilter('')
                  setShowSlashMenu((prev) => !prev)
                  if (textareaRef.current) textareaRef.current.focus()
                }}
                title="Commands & Modes"
              >
                <Plus size={13} />
              </button>
            </ToolTip>

            <ToolTip text="Change AI mode (/)" position="top">
              <button
                type="button"
                className="model-pill model-pill-mode"
                onClick={(e) => {
                  e.stopPropagation()
                  setSlashFilter('')
                  setShowSlashMenu((prev) => !prev)
                  if (textareaRef.current) textareaRef.current.focus()
                }}
              >
                <span className="model-pill-name">{mode}</span>
                <ChevronDown size={10} className="model-pill-chevron" />
              </button>
            </ToolTip>

            <LuminaLocalPermissionDropdown />
          </div>

          <div className="composer-right">
            {input.trim().length > 0 && (
              <span className="composer-char-count">
                {(() => {
                  const words = input.trim().split(/\s+/).filter(Boolean).length
                  return `${words} ${words === 1 ? 'word' : 'words'}`
                })()}
              </span>
            )}

            <VoiceButton id="composer-voice" tooltipPosition="top" />
            <LuminaLiveVoiceButton tooltipPosition="top" />

            {isLoading ? (
              <ToolTip text="Stop generation" position="top">
                <button
                  className="composer-stop-btn"
                  onClick={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    if (handleStop) handleStop()
                  }}
                >
                  <Square size={11} fill="currentColor" />
                </button>
              </ToolTip>
            ) : (
              <ToolTip text="Send (Enter)" position="top">
                <button
                  className="composer-send-btn"
                  onClick={handleSend}
                  disabled={!input.trim() && attachedMentions.length === 0}
                >
                  <Send size={13} />
                </button>
              </ToolTip>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

export default Composer
