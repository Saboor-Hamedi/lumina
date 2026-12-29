import React, { useState, useCallback } from 'react'
import { Heart } from 'lucide-react'
import ToolTip from '../../components/atoms/ToolTip'
import LuminaSupportModal from './LuminaSupportModal'
import { useI18n } from '../../core/i18n'
import './css/support.css'

export interface LuminaSupportButtonProps {
  className?: string
}
export type DonateButtonProps = LuminaSupportButtonProps

/**
 * Self-contained Status Bar Support Button & Borderless Modal trigger.
 * Keeps the entire support/donation flow isolated inside `features/support/`.
 */
export const LuminaSupportButton: React.FC<LuminaSupportButtonProps> = ({ className = '' }) => {
  const { t } = useI18n()
  const [isOpen, setIsOpen] = useState(false)

  const handleOpen = useCallback((e: React.MouseEvent) => {
    e.stopPropagation()
    setIsOpen((prev) => !prev)
  }, [])

  const handleClose = useCallback(() => {
    setIsOpen(false)
  }, [])

  return (
    <>
      <ToolTip text={t('support.donateTooltip')} position="top">
        <button
          type="button"
          className={`status-bar-btn status-bar-donate-btn${isOpen ? ' active' : ''}${className ? ` ${className}` : ''}`}
          onClick={handleOpen}
          data-testid="status-bar-donate-btn"
          aria-haspopup="dialog"
          aria-expanded={isOpen}
        >
          <Heart size={11.5} className="status-bar-donate-icon" />
          <span>{t('support.donate')}</span>
        </button>
      </ToolTip>

      <LuminaSupportModal isOpen={isOpen} onClose={handleClose} />
    </>
  )
}

export const DonateButton = LuminaSupportButton
export default React.memo(LuminaSupportButton)
