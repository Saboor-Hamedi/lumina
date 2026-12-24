import React, { useEffect, useRef, useCallback, useState } from 'react'
import { AlertCircle } from 'lucide-react'
import { Dialog, Button } from '../../ui'
import './css/confirm.css'

export interface ConfirmOptions {
  title?: string
  message?: React.ReactNode
  confirmText?: string
  cancelText?: string
  danger?: boolean
}

export interface ConfirmProps extends ConfirmOptions {
  isOpen: boolean
  onClose: () => void
  onConfirm?: () => void
}

const CONFIRM_EVENT = 'lumina-request-confirm'

interface ConfirmRequestDetail {
  options: ConfirmOptions
  resolve: (confirmed: boolean) => void
}

/**
 * Imperative helper so both React components and CodeMirror widgets can open
 * Lumina's standard `Confirm` modal and await the user's decision.
 */
export function requestConfirm(options: ConfirmOptions): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(true)
  return new Promise<boolean>((resolve) => {
    window.dispatchEvent(
      new CustomEvent<ConfirmRequestDetail>(CONFIRM_EVENT, {
        detail: { options, resolve }
      })
    )
  })
}

/**
 * Confirm Modal Component
 *
 * Renders a lightweight confirmation dialog for destructive or critical actions
 * (e.g., deleting notes, bulk operations, or discarding changes).
 *
 * Features immediate visual dismissal on confirm, keyboard shortcuts (Enter to confirm,
 * Esc to cancel), auto-focus on the primary action button, and custom styling (danger or accent).
 *
 * Wrapped in React.memo to prevent unnecessary re-renders when parent components re-render.
 */
const Confirm: React.FC<ConfirmProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title = 'Are you sure?',
  message = 'This action cannot be undone.',
  confirmText = 'Delete',
  cancelText = 'Cancel',
  danger = true
}) => {
  const confirmBtnRef = useRef<HTMLButtonElement | null>(null)

  const handleConfirm = useCallback(() => {
    onClose?.()
    onConfirm?.()
  }, [onClose, onConfirm])

  useEffect(() => {
    if (!isOpen) return
    const timer = setTimeout(() => {
      confirmBtnRef.current?.focus()
    }, 10)
    return () => clearTimeout(timer)
  }, [isOpen])

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      onEnter={handleConfirm}
      ariaLabelledBy="confirm-modal-title"
      overlayClassName="confirm-overlay confirm-modal-overlay"
      className={`confirm-modal ${danger ? 'border-danger' : 'border-accent'}`}
    >
      <div className="confirm-header">
        <AlertCircle size={18} className={danger ? 'text-danger' : 'text-accent'} />
        <h2 id="confirm-modal-title" className="confirm-title">{title}</h2>
      </div>
      <p className="confirm-message">{message}</p>

      <div className="confirm-footer">
        <Button className="confirm-cancel" onClick={onClose}>
          {cancelText}
        </Button>
        <Button ref={confirmBtnRef} variant="primary" onClick={handleConfirm}>
          {confirmText}
        </Button>
      </div>
    </Dialog>
  )
}

const MemoConfirm = React.memo(Confirm)

export const ConfirmHost: React.FC = React.memo(() => {
  const [pending, setPending] = useState<ConfirmRequestDetail | null>(null)
  const resolvedRef = useRef(false)

  useEffect(() => {
    const onRequest = (e: Event) => {
      const detail = (e as CustomEvent<ConfirmRequestDetail>).detail
      if (!detail) return
      resolvedRef.current = false
      setPending(detail)
    }
    window.addEventListener(CONFIRM_EVENT, onRequest)
    return () => window.removeEventListener(CONFIRM_EVENT, onRequest)
  }, [])

  const handleClose = useCallback(() => {
    setPending((curr) => {
      if (curr && !resolvedRef.current) {
        resolvedRef.current = true
        curr.resolve(false)
      }
      return null
    })
  }, [])

  const handleConfirm = useCallback(() => {
    setPending((curr) => {
      if (curr && !resolvedRef.current) {
        resolvedRef.current = true
        curr.resolve(true)
      }
      return null
    })
  }, [])

  return (
    <MemoConfirm
      isOpen={pending !== null}
      onClose={handleClose}
      onConfirm={handleConfirm}
      title={pending?.options.title}
      message={pending?.options.message}
      confirmText={pending?.options.confirmText}
      cancelText={pending?.options.cancelText}
      danger={pending?.options.danger}
    />
  )
})
ConfirmHost.displayName = 'ConfirmHost'

export default MemoConfirm
