/**
 * ActivityBarMenu.tsx
 *
 * Shared native Lumina right-click menu for BOTH Left and Right Activity Bars.
 * Mirrors `StatusbarMenu.tsx` identically:
 * - Delegates positioning, edge-flipping, scroll containment, and Escape dismissal
 *   to the shared native `ContextMenu`.
 * - When right-clicking a specific icon, surfaces instant "Hide <Icon>" and
 *   "Move to Left/Right Activity Bar" actions.
 * - Renders checkmarked `keepOpen` toggles for every icon on that rail, plus
 *   "Show All", "Reset Default Layout", and "Hide Activity Bar".
 */

import React, { useMemo, useState, useCallback } from 'react'
import { ArrowRightLeft, Check, Eye, EyeOff, PanelLeftClose, PanelRightClose, RotateCcw } from 'lucide-react'
import ContextMenu from '../modals/ContextMenu'
import { useSettingsStore } from '../../core/store/SettingStore'
import {
  ACTIVITY_BAR_ITEM_META,
  isDefaultActivityBarState,
  useActivityBarStore,
  type ActivityBarItemId,
  type ActivityBarZone
} from './activityBarStore'

export interface ActivityBarMenuState {
  x: number
  y: number
  targetItemId: ActivityBarItemId | null
}

export interface ActivityBarMenuProps {
  x: number
  y: number
  railSide: 'left' | 'right'
  targetItemId?: ActivityBarItemId | null
  onClose: () => void
}

export function useActivityBarContextMenu() {
  const [menuState, setMenuState] = useState<ActivityBarMenuState | null>(null)

  const handleContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    // Cancel any in-flight drag cleanly before opening the context menu
    if (useActivityBarStore.getState().draggingId) {
      useActivityBarStore.getState().cancelDrag()
    }
    const targetEl = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-activity-item]')
    const rawId = targetEl?.getAttribute('data-activity-item') as ActivityBarItemId | null
    const targetItemId = rawId && rawId in ACTIVITY_BAR_ITEM_META ? rawId : null
    setMenuState({ x: e.clientX, y: e.clientY, targetItemId })
  }, [])

  const closeMenu = useCallback(() => setMenuState(null), [])

  return { menuState, handleContextMenu, closeMenu }
}

export const ActivityBarMenu: React.FC<ActivityBarMenuProps> = ({
  x,
  y,
  railSide,
  targetItemId = null,
  onClose
}) => {
  const topZone: ActivityBarZone = railSide === 'left' ? 'left-top' : 'right-top'
  const bottomZone: ActivityBarZone = railSide === 'left' ? 'left-bottom' : 'right-bottom'
  const oppositeSide: 'left' | 'right' = railSide === 'left' ? 'right' : 'left'
  const oppositeTopZone: ActivityBarZone = oppositeSide === 'left' ? 'left-top' : 'right-top'

  const layout = useActivityBarStore((s) => s.layout)
  const topItems = layout[topZone]
  const bottomItems = layout[bottomZone]
  const hiddenItems = useActivityBarStore((s) => s.hiddenItems)
  const toggleItemVisibility = useActivityBarStore((s) => s.toggleItemVisibility)
  const moveItem = useActivityBarStore((s) => s.moveItem)
  const showAllItemsInZones = useActivityBarStore((s) => s.showAllItemsInZones)
  const resetLayout = useActivityBarStore((s) => s.resetLayout)

  const isMac =
    typeof navigator !== 'undefined' &&
    /mac/i.test(navigator.platform || navigator.userAgent)

  const options = useMemo(() => {
    const hiddenSet = new Set(hiddenItems)
    const railItems = [...topItems, ...bottomItems]
    const hiddenCountOnRail = railItems.filter((id) => hiddenSet.has(id)).length
    const isAtDefault = isDefaultActivityBarState(layout, hiddenItems)

    const opts: any[] = [
      {
        id: '__activitybar-header',
        type: 'custom',
        render: () => (
          <div className="status-bar-menu-header">
            <span className="status-bar-menu-title">
              {railSide === 'left' ? 'Activity Bar' : 'Right Activity Bar'}
            </span>
            <span className="status-bar-menu-hint">Toggle icons</span>
          </div>
        )
      }
    ]

    // Contextual actions for the specific icon right-clicked
    if (targetItemId && ACTIVITY_BAR_ITEM_META[targetItemId]) {
      const targetMeta = ACTIVITY_BAR_ITEM_META[targetItemId]
      opts.push(
        {
          id: `__hide-${targetItemId}`,
          label: `Hide ${targetMeta.label}`,
          icon: <EyeOff size={14} />,
          onClick: () => toggleItemVisibility(targetItemId)
        },
        {
          id: `__move-${targetItemId}`,
          label: `Move to ${oppositeSide === 'right' ? 'Right' : 'Left'} Activity Bar`,
          icon: <ArrowRightLeft size={14} />,
          onClick: () => {
            const destLen = layout[oppositeTopZone].length
            moveItem(targetItemId, oppositeTopZone, destLen)
          }
        },
        { id: '__div-target', type: 'divider' }
      )
    }

    const appendSection = (sectionLabel: string, ids: typeof topItems, addDivider: boolean) => {
      if (ids.length === 0) return
      if (addDivider) {
        opts.push({ id: `__div-${sectionLabel}`, type: 'divider' })
      }
      if (topItems.length > 0 && bottomItems.length > 0) {
        opts.push({ id: `__sec-${sectionLabel}`, type: 'section', label: sectionLabel })
      }
      for (const id of ids) {
        const meta = ACTIVITY_BAR_ITEM_META[id]
        if (!meta) continue
        const visible = !hiddenSet.has(id)
        opts.push({
          id,
          label: meta.label,
          icon: visible ? (
            <Check size={14} className="menu-check" />
          ) : (
            <span style={{ width: 14, height: 14, display: 'inline-block' }} />
          ),
          shortcut: meta.shortcut?.(isMac),
          isActive: () => visible,
          keepOpen: true,
          onClick: () => toggleItemVisibility(id)
        })
      }
    }

    appendSection('Top', topItems, false)
    appendSection('Bottom', bottomItems, topItems.length > 0)

    opts.push({ id: '__div-actions', type: 'divider' })

    if (hiddenCountOnRail > 0) {
      opts.push({
        id: '__show-all-rail',
        label: `Show All (${hiddenCountOnRail} hidden)`,
        icon: <Eye size={14} />,
        keepOpen: true,
        onClick: () => showAllItemsInZones([topZone, bottomZone])
      })
    }

    opts.push(
      {
        id: '__reset-activity-layout',
        label: 'Reset Default Layout',
        icon: <RotateCcw size={14} />,
        disabled: isAtDefault,
        onClick: () => resetLayout()
      },
      {
        id: '__hide-rail',
        label: railSide === 'left' ? 'Hide Activity Bar' : 'Hide Right Activity Bar',
        icon: railSide === 'left' ? <PanelLeftClose size={14} /> : <PanelRightClose size={14} />,
        onClick: () => {
          const key = railSide === 'left' ? 'activityBarVisible' : 'rightActivityBarVisible'
          useSettingsStore.getState().updateSetting(key, false)
        }
      }
    )

    return opts
  }, [
    railSide,
    oppositeSide,
    oppositeTopZone,
    targetItemId,
    layout,
    topItems,
    bottomItems,
    hiddenItems,
    isMac,
    topZone,
    bottomZone,
    toggleItemVisibility,
    moveItem,
    showAllItemsInZones,
    resetLayout
  ])

  return <ContextMenu x={x} y={y} options={options} onClose={onClose} />
}

export default React.memo(ActivityBarMenu)
