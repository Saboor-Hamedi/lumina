import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Mail, Send, Check, Loader2, X, AlertCircle } from 'lucide-react'
import { marked } from 'marked'
import { sendEmail } from '../../../core/gmailClient'
import { useCurrentUser } from '../../../core/hooks/useCurrentUser'
import { saveContactEmailToMemory, type EmailDraftPayload } from '../tools/draftEmail'
import '../css/emailBadge.css'

export interface LuminaEmailBadgeProps {
  content?: string
  isStreaming?: boolean
}

function parseEmailPayload(raw?: string): EmailDraftPayload {
  const fallback: EmailDraftPayload = {
    to: '',
    subject: '(No Subject)',
    body: '',
    isBuilding: false
  }
  if (!raw) return fallback
  try {
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object') {
      return {
        to: typeof parsed.to === 'string' ? parsed.to : '',
        recipientName: typeof parsed.recipientName === 'string' ? parsed.recipientName : undefined,
        cc: typeof parsed.cc === 'string' ? parsed.cc : undefined,
        subject: typeof parsed.subject === 'string' ? parsed.subject : '(No Subject)',
        body: typeof parsed.body === 'string' ? parsed.body : '',
        resolvedFromMemory: Boolean(parsed.resolvedFromMemory),
        isBuilding: Boolean(parsed.isBuilding),
        error: typeof parsed.error === 'string' ? parsed.error : undefined
      }
    }
  } catch {
    // ignore partial JSON while streaming
  }
  return fallback
}

function markdownToEmailHtml(text: string): string {
  const raw = (text || '').trim()
  if (!raw) return ''
  try {
    const html = marked.parse(raw, { async: false, gfm: true, breaks: true }) as string
    return `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.65;color:#1f2937;">${html}</div>`
  } catch {
    const escaped = raw
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
    return escaped
      .split(/\n{2,}/)
      .map((p) => `<p style="margin:0 0 12px 0;line-height:1.6;">${p.replace(/\n/g, '<br/>')}</p>`)
      .join('')
  }
}

export const LuminaEmailBadge: React.FC<LuminaEmailBadgeProps> = React.memo(
  ({ content = '', isStreaming = false }) => {
    const initial = useMemo(() => parseEmailPayload(content), [content])
    const { user, isLoggedIn } = useCurrentUser()
    const accountEmail = isLoggedIn && user?.email ? user.email : ''

    const [from, setFrom] = useState(accountEmail)
    const [to, setTo] = useState(initial.to)
    const [subject, setSubject] = useState(initial.subject)
    const [body, setBody] = useState(initial.body)
    const [isModalOpen, setIsModalOpen] = useState(false)
    const [sendStatus, setSendStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')
    const [sendError, setSendError] = useState<string | null>(initial.error || null)
    const [hasEdited, setHasEdited] = useState(false)
    const [hasEditedFrom, setHasEditedFrom] = useState(false)

    useEffect(() => {
      if (!hasEditedFrom && accountEmail) {
        setFrom(accountEmail)
      }
    }, [accountEmail, hasEditedFrom])

    useEffect(() => {
      if (hasEdited) return
      setTo(initial.to)
      setSubject(initial.subject)
      setBody(initial.body)
      if (initial.error) setSendError(initial.error)
    }, [initial, hasEdited])

    useEffect(() => {
      if (!isModalOpen) return
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          setIsModalOpen(false)
        }
      }
      window.addEventListener('keydown', onKeyDown, true)
      return () => window.removeEventListener('keydown', onKeyDown, true)
    }, [isModalOpen])

    const isBuilding = Boolean(initial.isBuilding && isStreaming)

    const handleSend = useCallback(
      async (e?: React.MouseEvent) => {
        if (e) e.stopPropagation()
        if (isBuilding || sendStatus === 'sending' || sendStatus === 'sent') return

        if (!isLoggedIn || !accountEmail) {
          setSendError('You are not logged in yet. Please sign in with your Google account first.')
          setIsModalOpen(true)
          return
        }

        const cleanFrom = from.trim() || accountEmail
        const cleanTo = to.trim()
        if (!cleanTo || !cleanTo.includes('@')) {
          setSendError('Enter a valid recipient email address.')
          setIsModalOpen(true)
          return
        }

        setSendStatus('sending')
        setSendError(null)

        try {
          const res = await sendEmail({
            from: cleanFrom,
            to: cleanTo,
            cc: initial.cc,
            subject: subject.trim() || '(No Subject)',
            bodyHtml: markdownToEmailHtml(body)
          })

          if (res?.error) {
            setSendStatus('error')
            const errStr = String(res.error)
            setSendError(
              /not logged in|unauthorized|401/i.test(errStr)
                ? 'You are not logged in yet. Please sign in with your Google account first.'
                : errStr
            )
            return
          }

          setSendStatus('sent')
          void saveContactEmailToMemory(cleanTo, initial.recipientName)
          window.dispatchEvent(
            new CustomEvent('show-toast', {
              detail: { message: `Email sent to ${cleanTo}`, type: 'success' }
            })
          )
        } catch (err: any) {
          setSendStatus('error')
          setSendError(err?.message || 'Failed to send email')
        }
      },
      [isBuilding, sendStatus, isLoggedIn, accountEmail, from, to, initial.cc, initial.recipientName, subject, body]
    )

    const recipientLabel = to.trim() || initial.recipientName || 'Add recipient'

    const renderSendButton = () => (
      <button
        type="button"
        className={`lumina-email-send-btn${sendStatus === 'sent' ? ' is-sent' : ''}`}
        onClick={handleSend}
        disabled={isBuilding || sendStatus === 'sending' || sendStatus === 'sent'}
        aria-label={sendStatus === 'sent' ? 'Email sent' : 'Send email'}
      >
        {sendStatus === 'sending' ? (
          <>
            <Loader2 size={11} className="lumina-email-spin" />
            <span>Sending</span>
          </>
        ) : sendStatus === 'sent' ? (
          <>
            <Check size={11} />
            <span>Sent</span>
          </>
        ) : (
          <>
            <Send size={11} />
            <span>Send</span>
          </>
        )}
      </button>
    )

    return (
      <>
        {/* Clean, fully visible borderless inline email card inside Lumina Chat */}
        <div
          className={`lumina-email-card${isBuilding ? ' is-building' : ''}${sendStatus === 'sent' ? ' is-sent' : ''}`}
          onClick={() => !isBuilding && setIsModalOpen(true)}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if ((e.key === 'Enter' || e.key === ' ') && !isBuilding) {
              e.preventDefault()
              setIsModalOpen(true)
            }
          }}
          aria-label={`Open email draft: ${subject}`}
        >
          <div className="lumina-email-header">
            <div className="lumina-email-header-left">
              <span className="lumina-email-icon">
                {isBuilding ? <Loader2 size={12} className="lumina-email-spin" /> : <Mail size={12} />}
              </span>
              <div className="lumina-email-header-meta">
                <span className="lumina-email-subject">{subject || '(No Subject)'}</span>
                <span className="lumina-email-to-line">To: {recipientLabel}</span>
              </div>
            </div>

            {renderSendButton()}
          </div>

          {body && <div className="lumina-email-preview">{body}</div>}

          {sendError && (
            <div className="lumina-email-error" onClick={(e) => e.stopPropagation()}>
              <AlertCircle size={11} />
              <span>{sendError}</span>
            </div>
          )}
        </div>

        {/* Ultra-clean, borderless editorial compose modal with seamless invisible textarea */}
        {isModalOpen &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              className="lumina-email-modal-backdrop"
              onClick={() => setIsModalOpen(false)}
              role="dialog"
              aria-modal="true"
              aria-label="Edit and send email"
            >
              <div className="lumina-email-modal" onClick={(e) => e.stopPropagation()}>
                <div className="lumina-email-modal-header">
                  <div className="lumina-email-modal-title">
                    <Mail size={13} className="lumina-email-icon" />
                    <span>New Email</span>
                  </div>

                  <div className="lumina-email-modal-actions">
                    {renderSendButton()}
                    <button
                      type="button"
                      className="lumina-email-close-btn"
                      onClick={() => setIsModalOpen(false)}
                      aria-label="Close email draft"
                    >
                      <X size={14} />
                    </button>
                  </div>
                </div>

                <div className="lumina-email-modal-body">
                  <div className="lumina-email-meta-fields">
                    <label className="lumina-email-field">
                      <span className="lumina-email-field-label">From</span>
                      <input
                        type="email"
                        className="lumina-email-input"
                        value={from}
                        placeholder={accountEmail || 'Sign in with Google first'}
                        disabled={sendStatus === 'sent'}
                        onChange={(e) => {
                          setHasEditedFrom(true)
                          setFrom(e.target.value)
                          if (sendError) setSendError(null)
                        }}
                      />
                    </label>

                    <label className="lumina-email-field">
                      <span className="lumina-email-field-label">To</span>
                      <input
                        type="email"
                        className="lumina-email-input"
                        value={to}
                        placeholder="recipient@example.com"
                        disabled={sendStatus === 'sent'}
                        onChange={(e) => {
                          setHasEdited(true)
                          setTo(e.target.value)
                          if (sendError) setSendError(null)
                        }}
                      />
                    </label>

                    <label className="lumina-email-field">
                      <span className="lumina-email-field-label">Subject</span>
                      <input
                        type="text"
                        className="lumina-email-input is-subject"
                        value={subject}
                        placeholder="Subject"
                        disabled={sendStatus === 'sent'}
                        onChange={(e) => {
                          setHasEdited(true)
                          setSubject(e.target.value)
                        }}
                      />
                    </label>
                  </div>

                  <textarea
                    className="lumina-email-textarea"
                    value={body}
                    placeholder="Write your message…"
                    disabled={sendStatus === 'sent'}
                    onChange={(e) => {
                      setHasEdited(true)
                      setBody(e.target.value)
                    }}
                  />
                </div>

                {sendError && (
                  <div className="lumina-email-modal-error">
                    <AlertCircle size={12} />
                    <span>{sendError}</span>
                  </div>
                )}
              </div>
            </div>,
            document.body
          )}
      </>
    )
  }
)

LuminaEmailBadge.displayName = 'LuminaEmailBadge'
export default LuminaEmailBadge
