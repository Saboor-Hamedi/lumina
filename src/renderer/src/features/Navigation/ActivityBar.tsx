/**
 * ActivityBar.tsx
 *
 * Left Activity Bar rail for Lumina.
 * Supports dragging icons to reorder within the rail or move freely across
 * Left ↔ Right Activity Bars with a live placeholder and floating pill ghost.
 */

import React, { memo, useMemo } from 'react'
import {
  ActivityBarDragGhost,
  ActivityBarZoneList,
  useActivityBarRailState,
  type ActivityBarSharedActions
} from './ActivityBarItemRenderer'
import { ActivityBarMenu, useActivityBarContextMenu } from './ActivityBarMenu'
import type { RightSidebarTabId } from './RightActivityBar'
import './css/activitybar.css'

export interface ActivityBarProps {
  isZenHidden?: boolean
  onToggleGraph?: () => void
  isGraphActive?: boolean
  onToggleCanvas?: () => void
  isCanvasActive?: boolean
  onToggleBrowser?: () => void
  isBrowserActive?: boolean
  onToggleAIChat?: () => void
  onToggleTerminal?: () => void
  isTerminalOpen?: boolean
  onOpenSettings?: () => void
  onOpenTheme?: () => void
  onOpenDocs?: () => void
  onOpenGuide?: () => void
  isRightSidebarOpen?: boolean
  rightActiveTab?: string
  onSelectRightTab?: (tab: RightSidebarTabId) => void
}

export const ActivityBar: React.FC<ActivityBarProps> = memo(
  ({
    isZenHidden = false,
    onToggleGraph,
    isGraphActive = false,
    onToggleCanvas,
    isCanvasActive = false,
    onToggleBrowser,
    isBrowserActive = false,
    onToggleTerminal,
    isTerminalOpen = false,
    onOpenSettings,
    onOpenTheme,
    onOpenDocs,
    isRightSidebarOpen = false,
    rightActiveTab = 'details',
    onSelectRightTab
  }) => {
    const isMac =
      typeof navigator !== 'undefined' && navigator.userAgent.toLowerCase().includes('mac')
    const { isLeftSidebarOpen, sidebarActiveView, activeActivityItem, setActiveActivityItem } =
      useActivityBarRailState()
    const { menuState, handleContextMenu, closeMenu } = useActivityBarContextMenu()

    const actions = useMemo<ActivityBarSharedActions>(
      () => ({
        onToggleBrowser,
        isBrowserActive,
        onToggleTerminal,
        isTerminalOpen,
        onOpenSettings,
        onOpenTheme,
        onOpenDocs,
        isRightSidebarOpen,
        rightActiveTab,
        onSelectRightTab: onSelectRightTab ?? (() => {}),
        onToggleGraph,
        isGraphActive,
        onToggleCanvas,
        isCanvasActive
      }),
      [
        onToggleBrowser,
        isBrowserActive,
        onToggleTerminal,
        isTerminalOpen,
        onOpenSettings,
        onOpenTheme,
        onOpenDocs,
        isRightSidebarOpen,
        rightActiveTab,
        onSelectRightTab,
        onToggleGraph,
        isGraphActive,
        onToggleCanvas,
        isCanvasActive
      ]
    )

    return (
      <>
        <aside
          className={`lumina-activity-bar${isZenHidden ? ' zen-hidden' : ''}`}
          data-testid="activity-bar"
          data-activity-rail="left"
          aria-label="Activity Bar"
          onContextMenu={handleContextMenu}
        >
          <div className="activity-bar-inner">
            <ActivityBarZoneList
              zone="left-top"
              className="activity-bar-top"
              actions={actions}
              isLeftSidebarOpen={isLeftSidebarOpen}
              sidebarActiveView={sidebarActiveView}
              activeActivityItem={activeActivityItem}
              setActiveActivityItem={setActiveActivityItem}
              isMac={isMac}
            />
            <ActivityBarZoneList
              zone="left-bottom"
              className="activity-bar-bottom"
              actions={actions}
              isLeftSidebarOpen={isLeftSidebarOpen}
              sidebarActiveView={sidebarActiveView}
              activeActivityItem={activeActivityItem}
              setActiveActivityItem={setActiveActivityItem}
              isMac={isMac}
            />
          </div>
        </aside>
        <ActivityBarDragGhost />
        {menuState && (
          <ActivityBarMenu
            x={menuState.x}
            y={menuState.y}
            railSide="left"
            targetItemId={menuState.targetItemId}
            onClose={closeMenu}
          />
        )}
      </>
    )
  }
)

ActivityBar.displayName = 'ActivityBar'
export default ActivityBar
