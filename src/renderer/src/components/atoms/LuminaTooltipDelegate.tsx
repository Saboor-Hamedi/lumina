import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useSettingsStore } from '../../core/store/SettingStore'
import { resolveTooltipShortcut } from '../../core/shortcuts/defaultShortcuts'
import './ToolTip.css'

/**
 * Global event-delegated tooltip portal for `[data-lumina-tooltip]` attributes
 * across Lumina Canvas, File Explorer, and Mermaid diagrams.
 *
 * Uses the exact `.tooltip-portal`, `.tooltip-content-wrap`, `.tooltip-label`,
 * `.tooltip-kbd`, and `.tooltip-arrow` classes from `ToolTip.css` so every
 * canvas tooltip matches Lumina's live theme, typography, and snappy animation.
 */

let lastDismissAt = 0

interface ActiveTip {
  text: string
  shortcutId?: string
  rect: DOMRect
}

function splitLabelAndShortcut(raw: string): { label: string; kbd: string | null } {
  const m = raw.match(/^(.*?)\s*\(([^()]{1,22})\)\s*$/)
  if (!m) return { label: raw, kbd: null }
  return { label: m[1].trim(), kbd: m[2].trim() }
}

export const LuminaTooltipDelegate: React.FC = () => {
  const [tip, setTip] = useState<ActiveTip | null>(null)
  const [coords, setCoords] = useState<{ left: number; top: number; flipped: boolean; arrowLeft: number } | null>(null)
  const portalRef = useRef<HTMLDivElement>(null)
  const targetRef = useRef<HTMLElement | null>(null)
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    const clearTimer = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
        timerRef.current = null
      }
    }

    const hide = () => {
      clearTimer()
      if (targetRef.current) {
        targetRef.current = null
        lastDismissAt = Date.now()
        setTip(null)
        setCoords(null)
      }
    }

    const onPointerOver = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return
      if (e.buttons !== 0 || document.documentElement.classList.contains('is-dragging-active')) {
        hide()
        return
      }
      const el = (e.target as HTMLElement | null)?.closest?.('[data-lumina-tooltip]') as HTMLElement | null
      if (!el) {
        hide()
        return
      }
      if (el === targetRef.current) return
      const text = el.getAttribute('data-lumina-tooltip')?.trim()
      if (!text) {
        hide()
        return
      }

      clearTimer()
      targetRef.current = el
      const delay = Date.now() - lastDismissAt < 450 ? 25 : 140
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null
        if (targetRef.current !== el || !el.isConnected) return
        const freshText = el.getAttribute('data-lumina-tooltip')?.trim()
        if (!freshText) return
        const shortcutId = el.getAttribute('data-lumina-shortcut-id')?.trim() || undefined
        setTip({ text: freshText, shortcutId, rect: el.getBoundingClientRect() })
      }, delay)
    }

    const onPointerOut = (e: PointerEvent) => {
      const curr = targetRef.current
      if (!curr) return
      const related = e.relatedTarget as Node | null
      if (related && curr.contains(related)) return
      hide()
    }

    document.addEventListener('pointerover', onPointerOver, true)
    document.addEventListener('pointerout', onPointerOut, true)
    window.addEventListener('pointerdown', hide, true)
    window.addEventListener('scroll', hide, true)
    window.addEventListener('keydown', hide, true)
    return () => {
      clearTimer()
      document.removeEventListener('pointerover', onPointerOver, true)
      document.removeEventListener('pointerout', onPointerOut, true)
      window.removeEventListener('pointerdown', hide, true)
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('keydown', hide, true)
    }
  }, [])

  useLayoutEffect(() => {
    if (!tip) return
    const el = portalRef.current
    const tipW = el?.offsetWidth ?? 140
    const tipH = el?.offsetHeight ?? 26
    const vw = window.innerWidth
    const vh = window.innerHeight
    const pad = 8
    const gap = 8

    const anchorCenterX = tip.rect.left + tip.rect.width / 2
    const left = Math.max(pad, Math.min(vw - tipW - pad, anchorCenterX - tipW / 2))

    // Prefer above; auto-flip below when near the top edge (like the top Canvas toolbar)
    const spaceAbove = tip.rect.top
    const flipped = spaceAbove < tipH + gap + pad && tip.rect.bottom + tipH + gap + pad <= vh
    const top = flipped
      ? Math.min(vh - tipH - pad, tip.rect.bottom + gap)
      : Math.max(pad, tip.rect.top - tipH - gap)

    const arrowLeft = Math.max(10, Math.min(tipW - 10, anchorCenterX - left))
    setCoords({ left: Math.round(left), top: Math.round(top), flipped, arrowLeft: Math.round(arrowLeft) })
  }, [tip])

  if (!tip || typeof document === 'undefined') return null
  const { label, kbd: rawKbd } = splitLabelAndShortcut(tip.text)
  const customShortcuts = useSettingsStore.getState().settings.customShortcuts
  const kbd = resolveTooltipShortcut(rawKbd, label, customShortcuts, tip.shortcutId)

  return createPortal(
    <div
      ref={portalRef}
      role="tooltip"
      className="tooltip-portal"
      style={{
        left: `${coords?.left ?? -9999}px`,
        top: `${coords?.top ?? -9999}px`,
        visibility: coords ? 'visible' : 'hidden',
      }}
    >
      <div className="tooltip-content-wrap">
        <span className="tooltip-label">{label}</span>
        {kbd && <kbd className="tooltip-kbd">{kbd}</kbd>}
      </div>
      {coords && (
        <span
          className="tooltip-arrow"
          style={
            coords.flipped
              ? { top: -3.5, left: coords.arrowLeft - 3.5 }
              : { bottom: -3.5, left: coords.arrowLeft - 3.5 }
          }
        />
      )}
    </div>,
    document.body
  )
}

export default LuminaTooltipDelegate
