import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlignLeft,
  Calendar,
  Check,
  CheckCircle2,
  CheckSquare,
  CloudUpload,
  ExternalLink,
  Gauge,
  Hash,
  Link2,
  Mic,
  Network,
  Radio,
  Sparkles,
  Tag
} from 'lucide-react'
import { handleExternalLinkClick } from '../../../links'
import { ToolTip } from '../../../../ui/Tooltip'
import { useWorkspaceStore } from '../../../../core/store/workspaceStore'
import type { Snippet } from '../../../../core/editor/types'
import ProgressBadge, { LearnedButton } from './progress'
import VoiceButton from '../../../voice'
import { LuminaLiveVoiceButton } from '../../../voice/LuminaLiveVoiceBar'
import MetaDrivePush from '../MetaDrivePush'
import type { MetadataProperty, MetadataPropertyType, NoteActionPropertyKey } from './types'
import { useI18n } from '../../../../core/i18n'
import { translatePropertyLabel, translateSelectOption } from './metadataI18n'

const STATUS_DOT_COLORS: Record<string, string> = {
  draft: '#94a3b8',
  'in progress': '#3b82f6',
  review: '#f59e0b',
  done: '#10b981',
  low: '#94a3b8',
  medium: '#3b82f6',
  high: '#f97316',
  urgent: '#ef4444'
}

export function ActionPropertyIcon({ actionKey }: { actionKey: string }) {
  switch (actionKey.toLowerCase() as NoteActionPropertyKey) {
    case 'ask_ai':
      return <Sparkles size={12} className="meta-prop-type-icon" />
    case 'voice_dictation':
      return <Mic size={12} className="meta-prop-type-icon" />
    case 'live_voice':
      return <Radio size={12} className="meta-prop-type-icon" />
    case 'drive_push':
      return <CloudUpload size={12} className="meta-prop-type-icon" />
    case 'learned':
      return <CheckCircle2 size={12} className="meta-prop-type-icon" />
    case 'progress':
      return <Gauge size={12} className="meta-prop-type-icon" />
    case 'local_graph':
      return <Network size={12} className="meta-prop-type-icon" />
    default:
      return <Sparkles size={12} className="meta-prop-type-icon" />
  }
}

export function PropertyTypeIcon({
  type,
  propKey
}: {
  type: MetadataPropertyType
  propKey?: string
}) {
  if (type === 'action' && propKey) {
    return <ActionPropertyIcon actionKey={propKey} />
  }
  switch (type) {
    case 'select':
      return <Tag size={12} className="meta-prop-type-icon" />
    case 'date':
      return <Calendar size={12} className="meta-prop-type-icon" />
    case 'checkbox':
      return <CheckSquare size={12} className="meta-prop-type-icon" />
    case 'url':
      return <Link2 size={12} className="meta-prop-type-icon" />
    case 'number':
      return <Hash size={12} className="meta-prop-type-icon" />
    case 'action':
      return <Sparkles size={12} className="meta-prop-type-icon" />
    default:
      return <AlignLeft size={12} className="meta-prop-type-icon" />
  }
}

const ProgressPropertyControl: React.FC<{ snippet: Snippet }> = React.memo(({ snippet }) => {
  const isLearned = useWorkspaceStore((state) => {
    const all = state.notes || state.snippets || []
    const found = all.find((n) => n.id === snippet.id)
    return found ? !!found.isLearned : !!snippet.isLearned
  })

  return (
    <div className="meta-action-prop-wrap meta-action-progress-group">
      <LearnedButton snippet={snippet} note={snippet} variant="toggle" />
      {isLearned && <ProgressBadge snippetId={snippet.id} noteId={snippet.id} />}
    </div>
  )
})
ProgressPropertyControl.displayName = 'ProgressPropertyControl'

/**
 * Interactive pinned Note Action rendered inline inside a metadata property row.
 * Uses the exact same underlying components and events as the 3-dots Note Actions menu.
 */
export const ActionPropertyControl: React.FC<{
  actionKey: NoteActionPropertyKey
  snippet: Snippet
}> = React.memo(({ actionKey, snippet }) => {
  switch (actionKey) {
    case 'voice_dictation':
      return (
        <div className="meta-action-prop-wrap">
          <VoiceButton id={`meta-prop-voice-${snippet.id}`} />
        </div>
      )
    case 'live_voice':
      return (
        <div className="meta-action-prop-wrap">
          <LuminaLiveVoiceButton tooltipPosition="top" />
        </div>
      )
    case 'drive_push':
      return (
        <div className="meta-action-prop-wrap">
          <MetaDrivePush snippet={snippet} title={snippet.title || ''} isDirty={false} />
        </div>
      )
    case 'learned':
    case 'progress':
      return <ProgressPropertyControl snippet={snippet} />
    case 'ask_ai':
      return <AskAiActionControl />
    case 'local_graph':
      return <LocalGraphActionControl />
    default:
      return null
  }
})
ActionPropertyControl.displayName = 'ActionPropertyControl'

const AskAiActionControl: React.FC = React.memo(() => {
  const { t } = useI18n()
  return (
    <div className="meta-action-prop-wrap">
      <ToolTip text={`${t('meta.action.askAi')} (Ctrl+K)`} position="top">
        <button
          type="button"
          className="meta-action-icon-btn"
          aria-label={t('meta.action.askAi')}
          onClick={(e) => {
            const anchorRect = e.currentTarget.getBoundingClientRect()
            window.dispatchEvent(new CustomEvent('open-inline-ai', { detail: { anchorRect } }))
          }}
        >
          <Sparkles size={13} />
        </button>
      </ToolTip>
    </div>
  )
})
AskAiActionControl.displayName = 'AskAiActionControl'

const LocalGraphActionControl: React.FC = React.memo(() => {
  const { t } = useI18n()
  return (
    <div className="meta-action-prop-wrap">
      <ToolTip text={t('meta.action.localGraph')} position="top">
        <button
          type="button"
          className="meta-action-icon-btn"
          aria-label={t('meta.action.localGraph')}
          onClick={() => window.dispatchEvent(new CustomEvent('toggle-local-graph'))}
        >
          <Network size={13} />
        </button>
      </ToolTip>
    </div>
  )
})
LocalGraphActionControl.displayName = 'LocalGraphActionControl'

/**
 * Isolated text/number/url input row with 0ms local typing and debounced SQLite flush.
 * Prevents parent re-renders and disk writes on every keystroke.
 */
export const SmoothValueInput: React.FC<{
  prop: MetadataProperty
  onCommit: (key: string, type: MetadataPropertyType, value: string) => void
}> = React.memo(({ prop, onCommit }) => {
  const { t } = useI18n()
  const [draft, setDraft] = useState(prop.value)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latestDraftRef = useRef(prop.value)
  const isDirtyRef = useRef(false)

  useEffect(() => {
    if (!isDirtyRef.current) {
      setDraft(prop.value)
      latestDraftRef.current = prop.value
    }
  }, [prop.value])

  const flushNow = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    if (isDirtyRef.current) {
      isDirtyRef.current = false
      onCommit(prop.key, prop.type, latestDraftRef.current)
    }
  }, [onCommit, prop.key, prop.type])

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
      if (isDirtyRef.current) {
        isDirtyRef.current = false
        onCommit(prop.key, prop.type, latestDraftRef.current)
      }
    }
  }, [onCommit, prop.key, prop.type])

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = e.target.value
    setDraft(next)
    latestDraftRef.current = next
    isDirtyRef.current = true
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      isDirtyRef.current = false
      onCommit(prop.key, prop.type, next)
    }, 320)
  }

  const label = translatePropertyLabel(prop.key, t)

  return (
    <>
      <input
        type={prop.type === 'number' ? 'number' : prop.type === 'url' ? 'url' : 'text'}
        className="meta-prop-input"
        value={draft}
        placeholder={prop.type === 'url' ? t('meta.urlPlaceholder') : t('meta.empty')}
        aria-label={label}
        onChange={handleChange}
        onBlur={flushNow}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.currentTarget.blur()
          }
        }}
      />
      {prop.type === 'url' && /^https?:\/\/\S+$/i.test(draft.trim()) && (
        <button
          type="button"
          className="meta-prop-url-open"
          title={t('meta.openUrl')}
          aria-label={t('meta.openUrl')}
          onClick={() => handleExternalLinkClick(draft.trim())}
        >
          <ExternalLink size={12} />
        </button>
      )}
    </>
  )
})
SmoothValueInput.displayName = 'SmoothValueInput'

/**
 * Refined Notion-style pill selector popover (replaces ugly native <select>).
 */
export const SelectPillControl: React.FC<{
  prop: MetadataProperty
  options: string[]
  onSelect: (value: string) => void
}> = React.memo(({ prop, options, onSelect }) => {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null
      if (target && wrapRef.current && !wrapRef.current.contains(target)) {
        setOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const current = options.includes(prop.value) ? prop.value : options[0]
  const label = translatePropertyLabel(prop.key, t)
  const dotColor = STATUS_DOT_COLORS[current.toLowerCase()] || 'var(--accent-color, var(--text-accent))'

  return (
    <div className="meta-select-wrap" ref={wrapRef}>
      <button
        type="button"
        className="meta-select-pill"
        aria-label={label}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="meta-select-dot" style={{ background: dotColor }} />
        <span>{translateSelectOption(current, t)}</span>
      </button>

      {open && (
        <div className="meta-select-menu" role="listbox" aria-label={label}>
          {options.map((opt) => {
            const c = STATUS_DOT_COLORS[opt.toLowerCase()] || 'var(--accent-color, var(--text-accent))'
            const active = opt === current
            return (
              <button
                key={opt}
                type="button"
                role="option"
                aria-selected={active}
                className={`meta-select-option ${active ? 'is-active' : ''}`}
                onClick={() => {
                  onSelect(opt)
                  setOpen(false)
                }}
              >
                <span className="meta-select-dot" style={{ background: c }} />
                <span>{translateSelectOption(opt, t)}</span>
                {active && <Check size={12} className="meta-select-check" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
})
SelectPillControl.displayName = 'SelectPillControl'
