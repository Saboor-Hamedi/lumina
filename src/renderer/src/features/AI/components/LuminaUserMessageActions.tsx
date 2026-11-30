/**
 * User Message Copy & Inline Edit-and-Rerun Controls (`LuminaUserMessageActions.tsx`)
 *
 * Gives every user query in Lumina Chat two crisp, hover-revealed actions:
 * - **Copy**: copies the user's prompt text to clipboard with brief check feedback.
 * - **Edit**: swaps the bubble into an in-place auto-sizing editor (`LuminaUserMessageEditor`)
 *   so the user can update any past query (e.g. query #8 or #10) and re-generate from there.
 */
import React, { useEffect, useRef, useState } from 'react'
import { Check, Copy, CornerDownLeft, Pencil, X } from 'lucide-react'

export interface LuminaUserMessageActionsProps {
  content: string
  onCopy: (content: string) => void
  onStartEdit: () => void
  disabled?: boolean
}

/** Hover-revealed Copy + Edit micro-action bar rendered beneath user messages. */
export const LuminaUserMessageActions: React.FC<LuminaUserMessageActionsProps> = React.memo(
  ({ content, onCopy, onStartEdit, disabled = false }) => {
    const [copied, setCopied] = useState(false)

    const handleCopy = () => {
      onCopy(content)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    }

    return (
      <div className="lumina-user-actions">
        <button
          type="button"
          className={`lumina-user-action-btn ${copied ? 'is-copied' : ''}`}
          onClick={handleCopy}
          title={copied ? 'Copied!' : 'Copy query'}
          aria-label="Copy query"
        >
          {copied ? <Check size={12.5} /> : <Copy size={12.5} />}
        </button>
        <button
          type="button"
          className="lumina-user-action-btn"
          onClick={onStartEdit}
          disabled={disabled}
          title="Edit & re-run query"
          aria-label="Edit and re-run query"
        >
          <Pencil size={12.5} />
        </button>
      </div>
    )
  }
)

LuminaUserMessageActions.displayName = 'LuminaUserMessageActions'

export interface LuminaUserMessageEditorProps {
  initialText: string
  onSave: (nextText: string) => void
  onCancel: () => void
}

/** In-place inline prompt editor with Enter to Save & Run, Shift+Enter for newline, Esc to cancel. */
export const LuminaUserMessageEditor: React.FC<LuminaUserMessageEditorProps> = React.memo(
  ({ initialText, onSave, onCancel }) => {
    const [draft, setDraft] = useState(initialText)
    const textareaRef = useRef<HTMLTextAreaElement | null>(null)

    const syncHeight = () => {
      const el = textareaRef.current
      if (!el) return
      el.style.height = 'auto'
      el.style.height = `${Math.min(260, Math.max(44, el.scrollHeight))}px`
    }

    useEffect(() => {
      const el = textareaRef.current
      if (!el) return
      syncHeight()
      el.focus()
      const end = el.value.length
      el.setSelectionRange(end, end)
    }, [])

    const submit = () => {
      const trimmed = draft.trim()
      if (!trimmed) return
      onSave(trimmed)
    }

    return (
      <div className="lumina-user-editor">
        <textarea
          ref={textareaRef}
          className="lumina-user-editor-input"
          value={draft}
          rows={1}
          onChange={(e) => {
            setDraft(e.target.value)
            syncHeight()
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              onCancel()
            } else if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              e.stopPropagation()
              submit()
            }
          }}
          aria-label="Edit query"
        />
        <div className="lumina-user-editor-footer">
          <button
            type="button"
            className="lumina-user-editor-btn is-cancel"
            onClick={onCancel}
            title="Cancel (Esc)"
          >
            <X size={12} />
            <span>Cancel</span>
          </button>
          <button
            type="button"
            className="lumina-user-editor-btn is-save"
            onClick={submit}
            disabled={!draft.trim()}
            title="Save & re-run (Enter)"
          >
            <CornerDownLeft size={12} />
            <span>Save & Run</span>
          </button>
        </div>
      </div>
    )
  }
)

LuminaUserMessageEditor.displayName = 'LuminaUserMessageEditor'
