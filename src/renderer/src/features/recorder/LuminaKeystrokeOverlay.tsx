import React, { useEffect, useState } from 'react'

export interface LuminaKeystrokeOverlayProps {
  active: boolean
}

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'Dead'])

function resolveMainKey(e: KeyboardEvent): string {
  if (e.code?.startsWith('Key') && e.code.length === 4) {
    return e.code.slice(3).toUpperCase()
  }
  if (e.code?.startsWith('Digit') && e.code.length === 6) {
    return e.code.slice(5)
  }
  if (e.code === 'Slash') return e.shiftKey ? '?' : '/'
  if (e.key === ' ') return 'Space'
  return e.key.length === 1 ? e.key.toUpperCase() : e.key
}

function formatKeyLabel(e: KeyboardEvent): string | null {
  if (MODIFIER_KEYS.has(e.key)) return null
  const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.userAgent)
  const parts: string[] = []
  if (e.metaKey) parts.push(isMac ? '⌘' : 'Win')
  if (e.ctrlKey) parts.push(isMac ? '⌃' : 'Ctrl')
  if (e.altKey) parts.push(isMac ? '⌥' : 'Alt')
  if (e.shiftKey) parts.push(isMac ? '⇧' : 'Shift')

  // Only show shortcut combos or special navigation keys so normal typing stays clean
  const isSpecialKey =
    e.key.length > 1 || e.key === ' ' || parts.length > 0
  if (!isSpecialKey) return null

  parts.push(resolveMainKey(e))
  return parts.join(' + ')
}

export const LuminaKeystrokeOverlay: React.FC<LuminaKeystrokeOverlayProps> = ({ active }) => {
  const [label, setLabel] = useState<string | null>(null)

  useEffect(() => {
    if (!active) {
      setLabel(null)
      return
    }

    let timer: ReturnType<typeof setTimeout> | null = null
    const handleKeyDown = (e: KeyboardEvent) => {
      const formatted = formatKeyLabel(e)
      if (!formatted) return
      setLabel(formatted)
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => setLabel(null), 1500)
    }

    window.addEventListener('keydown', handleKeyDown, { capture: true })
    return () => {
      window.removeEventListener('keydown', handleKeyDown, { capture: true })
      if (timer) clearTimeout(timer)
    }
  }, [active])

  if (!active || !label) return null

  return (
    <div className="lumina-keystroke-overlay" role="status" aria-live="polite" data-testid="recorder-keystroke-overlay">
      {label}
    </div>
  )
}

export default LuminaKeystrokeOverlay
