import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { DEFAULT_SHORTCUTS, ShortcutItem } from '../defaultShortcuts'
import '../css/shortcut.css'

const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.userAgent)

interface WindowApiWithShortcuts {
  pauseGlobalShortcuts?: () => Promise<void>
  resumeGlobalShortcuts?: () => Promise<void>
}

export interface ShortcutRenameBoxProps {
  isOpen: boolean
  onClose: () => void
  shortcutItem: ShortcutItem | null
  onSave: (id: string, newKey: string) => void
  allShortcuts?: ShortcutItem[]
}

const NON_MAIN_KEYS = new Set([
  'Control',
  'Shift',
  'Alt',
  'Meta',
  'AltGraph',
  'OS',
  'Super',
  'Hyper',
  'CapsLock',
  'NumLock',
  'ScrollLock',
  'Fn',
  'FnLock',
  'Symbol',
  'SymbolLock',
  'Dead',
  'Process',
  'Unidentified',
  'Compose'
])

/**
 * Normalizes a shortcut key combination string for accurate comparison.
 */
export function normalizeCombo(str: string): string {
  if (!str) return ''
  const parts = str.split('+').map((s) => s.trim().toLowerCase()).filter(Boolean)
  const ctrl = parts.includes('ctrl') || parts.includes('control') || parts.includes('cmd') || parts.includes('command')
  const alt = parts.includes('alt') || parts.includes('option')
  const shift = parts.includes('shift')
  const win = parts.includes('win') || parts.includes('meta') || parts.includes('super')

  let mainKey = ''
  for (const p of parts) {
    if (['ctrl', 'control', 'cmd', 'command', 'alt', 'option', 'shift', 'win', 'meta', 'super'].includes(p)) {
      continue
    }
    if (p === '?' || p === '/') mainKey = '/'
    else if (p === '>' || p === '.') mainKey = '.'
    else if (p === '<' || p === ',') mainKey = ','
    else if (p === ':' || p === ';') mainKey = ';'
    else if (p === '|' || p === '\\') mainKey = '\\'
    else if (p === 'space' || p === ' ') mainKey = 'space'
    else if (p === 'arrowup' || p === 'up') mainKey = 'up'
    else if (p === 'arrowdown' || p === 'down') mainKey = 'down'
    else if (p === 'arrowleft' || p === 'left') mainKey = 'left'
    else if (p === 'arrowright' || p === 'right') mainKey = 'right'
    else mainKey = p
  }

  const result: string[] = []
  if (ctrl) result.push('ctrl')
  if (alt) result.push('alt')
  if (shift) result.push('shift')
  if (win) result.push('win')
  if (mainKey) result.push(mainKey)

  return result.join('+')
}

/**
 * Finds whether a shortcut combo conflicts with an existing assigned shortcut.
 */
export function findConflict(combo: string, currentId: string, allShortcuts?: ShortcutItem[]): boolean {
  if (!combo) return false
  const normalized = normalizeCombo(combo)
  if (!normalized) return false

  const combined = [...(allShortcuts || []), ...DEFAULT_SHORTCUTS]
  const seenIds = new Set<string>()

  for (const s of combined) {
    if (!s || s.id === currentId || seenIds.has(s.id)) continue
    seenIds.add(s.id)

    const candidateKey = ('key' in s && s.key) ? s.key : s.defaultKey
    if (candidateKey && normalizeCombo(candidateKey) === normalized) {
      return true
    }
  }
  return false
}

/**
 * Formats a canonical combo string for display depending on OS.
 * (e.g. on macOS "Ctrl + Shift + F" -> "⌘ + ⇧ + F")
 */
export function formatDisplayCombo(canonicalCombo: string): string {
  if (!canonicalCombo) return ''
  if (!isMac) return canonicalCombo
  return canonicalCombo
    .replace(/\bCtrl\b/g, '⌘')
    .replace(/\bShift\b/g, '⇧')
    .replace(/\bAlt\b/g, '⌥')
    .replace(/\bWin\b/g, '⌃')
}

/**
 * Extracts active modifier keys from KeyboardEvent.
 */
export function getModifiers(e: KeyboardEvent): string[] {
  const parts: string[] = []
  const isPrimary = isMac ? e.metaKey : e.ctrlKey
  const isSecondary = isMac ? e.ctrlKey : e.metaKey

  if (isPrimary) parts.push('Ctrl')
  if (e.altKey) parts.push('Alt')
  if (e.shiftKey) parts.push('Shift')
  if (isSecondary) parts.push('Win')
  return parts
}

/**
 * Extracts normalized non-modifier main key from KeyboardEvent.
 */
export function getMainKey(e: KeyboardEvent): string | null {
  const key = e.key || ''
  const code = e.code || ''

  if (!key && !code) return null
  if (NON_MAIN_KEYS.has(key)) {
    return null
  }

  // Format special keys
  if (code === 'Space' || key === ' ') return 'Space'
  if (code === 'Tab' || key === 'Tab') return 'Tab'
  if (code === 'Backspace' || key === 'Backspace') return 'Backspace'
  if (code === 'Delete' || key === 'Delete') return 'Delete'
  if (code === 'Enter' || code === 'NumpadEnter' || key === 'Enter') return 'Enter'
  if (code === 'ArrowUp' || key === 'ArrowUp') return 'Up'
  if (code === 'ArrowDown' || key === 'ArrowDown') return 'Down'
  if (code === 'ArrowLeft' || key === 'ArrowLeft') return 'Left'
  if (code === 'ArrowRight' || key === 'ArrowRight') return 'Right'
  if (code === 'Slash' || key === '/' || key === '?') return '/'
  if (code === 'Period' || key === '.' || key === '>') return '.'
  if (code === 'Comma' || key === ',' || key === '<') return ','
  if (code === 'Semicolon' || key === ';' || key === ':') return ';'
  if (code === 'Backslash' || key === '\\' || key === '|') return '\\'
  if (code === 'Backquote' || key === '`' || key === '~') return '`'
  if (code === 'Minus' || key === '-' || key === '_') return '-'
  if (code === 'Equal' || key === '=' || key === '+') return '='
  if (code === 'BracketLeft' || key === '[' || key === '{') return '['
  if (code === 'BracketRight' || key === ']' || key === '}') return ']'
  if (code === 'Quote' || key === "'" || key === '"') return "'"
  if (code.startsWith('Key')) return code.slice(3).toUpperCase()
  if (code.startsWith('Digit')) return code.slice(5)
  if (key.length === 1) return key.toUpperCase()

  return key
}

/**
 * Shortcut Modal Component
 * Styled identically to Rename modal with key recording and collision detection.
 */
export const ShortcutRenameBox: React.FC<ShortcutRenameBoxProps> = ({
  isOpen,
  onClose,
  shortcutItem,
  onSave,
  allShortcuts = []
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [currentDisplay, setCurrentDisplay] = useState<string>('')
  const [committedKey, setCommittedKey] = useState<string>('')
  const [isComplete, setIsComplete] = useState<boolean>(false)
  const [isTaken, setIsTaken] = useState<boolean>(false)

  const isCompleteRef = useRef(isComplete)
  const committedKeyRef = useRef(committedKey)
  const isTakenRef = useRef(isTaken)

  useEffect(() => {
    isCompleteRef.current = isComplete
  }, [isComplete])

  useEffect(() => {
    committedKeyRef.current = committedKey
  }, [committedKey])

  useEffect(() => {
    isTakenRef.current = isTaken
  }, [isTaken])

  // On modal open, start clean and focus
  useEffect(() => {
    if (isOpen && shortcutItem) {
      if (typeof window !== 'undefined') {
        ;(window as any).__isRecordingShortcut = true
      }

      // Keep native global shortcuts from consuming keys while recording.
      const winApi = (window as unknown as { api?: WindowApiWithShortcuts }).api
      if (winApi?.pauseGlobalShortcuts) {
        winApi.pauseGlobalShortcuts().catch(() => {})
      }

      setCurrentDisplay('')
      setCommittedKey('')
      setIsComplete(false)
      setIsTaken(false)
      setTimeout(() => {
        if (inputRef.current) {
          inputRef.current.focus()
        }
      }, 50)
    }

    return () => {
      if (typeof window !== 'undefined') {
        ;(window as any).__isRecordingShortcut = false
      }
      const winApi = (window as unknown as { api?: WindowApiWithShortcuts }).api
      if (winApi?.resumeGlobalShortcuts) {
        winApi.resumeGlobalShortcuts().catch(() => {})
      }
    }
  }, [isOpen, shortcutItem])

  useEffect(() => {
    if (!isOpen || !shortcutItem) return

    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      e.stopImmediatePropagation()

      if (e.repeat) {
        return
      }

      const hasAnyModifier = e.ctrlKey || e.altKey || e.shiftKey || e.metaKey

      // 1. Bare Esc to close
      if (e.key === 'Escape' && !hasAnyModifier) {
        onClose()
        return
      }

      // 2. Bare Enter to save
      if (e.key === 'Enter' && !hasAnyModifier) {
        if (isCompleteRef.current && !isTakenRef.current && committedKeyRef.current) {
          onSave(shortcutItem.id, committedKeyRef.current)
          onClose()
        }
        return
      }

      // 3. Bare Backspace / Delete resets to default
      if ((e.key === 'Backspace' || e.key === 'Delete') && !hasAnyModifier) {
        const defaultKey = shortcutItem.defaultKey
        setCurrentDisplay(defaultKey)
        setCommittedKey(defaultKey)
        setIsComplete(true)

        const conflict = findConflict(defaultKey, shortcutItem.id, allShortcuts)
        setIsTaken(conflict)
        return
      }

      const mainKey = getMainKey(e)
      const modifiers = getModifiers(e)

      if (!mainKey) {
        // Only modifier key(s) are currently held down
        if (modifiers.length > 0) {
          setCurrentDisplay(modifiers.join(' + '))
          setIsComplete(false)
          setIsTaken(false)
        }
        return
      }

      // A complete combo has been pressed (modifiers + mainKey)
      const comboParts = [...modifiers, mainKey]
      const canonical = comboParts.join(' + ')

      setCurrentDisplay(canonical)
      setCommittedKey(canonical)
      setIsComplete(true)

      // Check conflict across all existing & default shortcuts
      const conflict = findConflict(canonical, shortcutItem.id, allShortcuts)
      setIsTaken(conflict)
    }

    const handleKeyUp = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      e.stopImmediatePropagation()

      // If user released modifier keys without pressing a main key,
      // revert back to the last valid committed shortcut if any
      if (!isCompleteRef.current) {
        if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
          if (committedKeyRef.current) {
            setCurrentDisplay(committedKeyRef.current)
            setIsComplete(true)
            const conflict = findConflict(committedKeyRef.current, shortcutItem.id, allShortcuts)
            setIsTaken(conflict)
          } else {
            setCurrentDisplay('')
            setIsComplete(false)
            setIsTaken(false)
          }
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown, { capture: true })
    window.addEventListener('keyup', handleKeyUp, { capture: true })

    return () => {
      window.removeEventListener('keydown', handleKeyDown, { capture: true })
      window.removeEventListener('keyup', handleKeyUp, { capture: true })
    }
  }, [isOpen, onClose, onSave, shortcutItem, allShortcuts])

  if (!isOpen || !shortcutItem) return null

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (isComplete && !isTaken && committedKey) {
      onSave(shortcutItem.id, committedKey)
      onClose()
    }
  }

  return createPortal(
    <div className="modal-overlay shortcut-modal-overlay" onClick={onClose}>
      <div className="modal-container shortcut-modal" onClick={(e) => e.stopPropagation()}>
        <form onSubmit={handleSubmit} className="shortcut-form">
          <div className="shortcut-title">{shortcutItem.label}</div>
          <input
            ref={inputRef}
            className="shortcut-input"
            type="text"
            readOnly
            value={formatDisplayCombo(currentDisplay)}
            placeholder=""
          />
          <div className="shortcut-feedback-container">
            {isTaken && (
              <div
                className="shortcut-taken-message"
                style={{
                  fontSize: '10px',
                  color: 'var(--text-accent, #40bafa)',
                  fontWeight: 600,
                  textAlign: 'center',
                  letterSpacing: '0.02em',
                  textTransform: 'lowercase'
                }}
              >
                shortcut is already taken
              </div>
            )}
          </div>
          <div className="shortcut-hint">
            Press Enter to save, Backspace to reset, Esc to cancel
          </div>
        </form>
      </div>
    </div>,
    document.body
  )
}

export default React.memo(ShortcutRenameBox)
