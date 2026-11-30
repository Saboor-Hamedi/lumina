import React, { useState, useCallback } from 'react'
import { Heart } from 'lucide-react'
import ToolTip from '../../components/atoms/ToolTip'
import DonateModal from './DonateModal'
import './donate.css'

export interface DonateButtonProps {
  className?: string
}

/**
 * Self-contained Status Bar Donate Button & Borderless Modal trigger.
 * Keeps the entire donation flow isolated inside `features/donate/`.
 */
export const DonateButton: React.FC<DonateButtonProps> = ({ className = '' }) => {
  const [isOpen, setIsOpen] = useState(false)

  const handleOpen = useCallback((e: React.MouseEvent) => {
    e.stopPropagation()
    setIsOpen(true)
  }, [])

  const handleClose = useCallback(() => {
    setIsOpen(false)
  }, [])

  return (
    <>
      <ToolTip text="Support Lumina — Donate" position="top">
        <button
          type="button"
          className={`status-bar-btn status-bar-donate-btn${isOpen ? ' active' : ''}${className ? ` ${className}` : ''}`}
          onClick={handleOpen}
          data-testid="status-bar-donate-btn"
          aria-haspopup="dialog"
          aria-expanded={isOpen}
        >
          <Heart size={11.5} className="status-bar-donate-icon" />
          <span>Donate</span>
        </button>
      </ToolTip>

      <DonateModal isOpen={isOpen} onClose={handleClose} />
    </>
  )
}

export default React.memo(DonateButton)
