/**
 * Composer Footer Local Permissions Dropdown (`LocalPermissionDropdown.tsx`)
 *
 * Renders the shield pill in the AI Composer footer and portals an upward menu
 * to `document.body` so the user can switch between Request Review / Default /
 * Auto / Turbo, revoke session-allowed folders, and see the read-only guarantee.
 */
import React, { useEffect, useRef, useState, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { Shield, ChevronDown, Check, Lock } from 'lucide-react'
import { useSettingsStore } from '../../core/store/SettingStore'
import ToolTip from '../../components/atoms/ToolTip'
import { useLocalPermissionStore } from './LuminaPermissionGate'
import {
  DEFAULT_LOCAL_PERMISSION_MODE,
  LOCAL_PERMISSION_OPTIONS,
  type LocalPermissionMode
} from './LuminaLocalTypes'
import './LuminaLocalAccess.css'

/**
 * Compact Local Permissions dropdown pill for the AI Composer footer.
 * Opens a crisp portaled menu above the composer with Request Review / Default / Auto / Turbo.
 */
export const LuminaLocalPermissionDropdown: React.FC = React.memo(() => {
  const localPermissions = useSettingsStore(
    (s) => (s.settings.localPermissions as LocalPermissionMode) || DEFAULT_LOCAL_PERMISSION_MODE
  )
  const updateSetting = useSettingsStore((s) => s.updateSetting)
  const allowedFolders = useLocalPermissionStore((s) => s.allowedFolders)
  const clearSessionFolders = useLocalPermissionStore((s) => s.clearSessionFolders)

  const [isOpen, setIsOpen] = useState(false)
  const [menuPos, setMenuPos] = useState<{ bottom: number; left: number } | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)

  const activeOpt =
    LOCAL_PERMISSION_OPTIONS.find((o) => o.value === localPermissions) || LOCAL_PERMISSION_OPTIONS[0]

  const updatePosition = useCallback(() => {
    const el = triggerRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const menuWidth = 236
    const left = Math.min(Math.max(8, rect.left), window.innerWidth - menuWidth - 8)
    const bottom = window.innerHeight - rect.top + 6
    setMenuPos({ bottom, left })
  }, [])

  useEffect(() => {
    if (!isOpen) return
    updatePosition()

    const onMouseDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (triggerRef.current?.contains(t) || menuRef.current?.contains(t)) return
      setIsOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false)
        triggerRef.current?.focus()
      }
    }
    window.addEventListener('mousedown', onMouseDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('resize', updatePosition)
    return () => {
      window.removeEventListener('mousedown', onMouseDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('resize', updatePosition)
    }
  }, [isOpen, updatePosition])

  return (
    <>
      <ToolTip text={`Permissions: ${activeOpt.label}`} position="top">
        <button
          ref={triggerRef}
          type="button"
          className={`model-pill lumina-perm-pill ${isOpen ? 'is-open' : ''}`}
          aria-haspopup="listbox"
          aria-expanded={isOpen}
          onClick={(e) => {
            e.stopPropagation()
            setIsOpen((prev) => !prev)
          }}
        >
          <Shield size={10.5} className="lumina-perm-pill-icon" />
          <span className="model-pill-name">{activeOpt.label}</span>
          <ChevronDown size={10} className="model-pill-chevron" />
        </button>
      </ToolTip>

      {isOpen &&
        menuPos &&
        createPortal(
          <div
            ref={menuRef}
            className="lumina-perm-menu"
            role="listbox"
            aria-label="Permissions"
            style={{ bottom: `${menuPos.bottom}px`, left: `${menuPos.left}px` }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="lumina-perm-menu-header">Permissions</div>
            {LOCAL_PERMISSION_OPTIONS.map((opt) => {
              const isSelected = opt.value === localPermissions
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`lumina-perm-menu-item ${isSelected ? 'is-selected' : ''}`}
                  onClick={() => {
                    updateSetting('localPermissions', opt.value)
                    setIsOpen(false)
                  }}
                >
                  <div className="lumina-perm-menu-item-body">
                    <div className="lumina-perm-menu-item-label">
                      <span>{opt.label}</span>
                      {opt.value === 'default' && (
                        <span className="lumina-perm-default-tag">Default</span>
                      )}
                    </div>
                    <div className="lumina-perm-menu-item-desc">{opt.description}</div>
                  </div>
                  {isSelected && <Check size={12} strokeWidth={2.5} className="lumina-perm-check" />}
                </button>
              )
            })}
            {allowedFolders.length > 0 && (
              <div className="lumina-perm-session-row">
                <span>
                  {allowedFolders.length} session {allowedFolders.length === 1 ? 'folder' : 'folders'} allowed
                </span>
                <button
                  type="button"
                  className="lumina-perm-revoke-btn"
                  onClick={() => clearSessionFolders()}
                >
                  Revoke
                </button>
              </div>
            )}
            <div className="lumina-perm-readonly-note">
              <Lock size={10} />
              <span>
                {localPermissions === 'turbo'
                  ? 'Turbo active: searches and writes run without prompts.'
                  : 'Applies to both local search and workspace writes.'}
              </span>
            </div>
          </div>,
          document.body
        )}
    </>
  )
})

LuminaLocalPermissionDropdown.displayName = 'LuminaLocalPermissionDropdown'
export const LocalPermissionDropdown = LuminaLocalPermissionDropdown
export default LuminaLocalPermissionDropdown
