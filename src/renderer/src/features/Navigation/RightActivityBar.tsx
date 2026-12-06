/**
 * RightActivityBar.tsx
 *
 * Right Activity Bar rail for Lumina.
 * Shares the exact same draggable zone renderer as `ActivityBar`, allowing
 * seamless icon reordering and Left ↔ Right cross-rail movement.
 */

import React, { memo, useMemo } from 'react'
import {
  ActivityBarZoneList,
  useActivityBarRailState,
  type ActivityBarSharedActions
} from './ActivityBarItemRenderer'
import { ActivityBarMenu, useActivityBarContextMenu } from './ActivityBarMenu'
import './css/activitybar.css'

export type RightSidebarTabId = 'details' | 'outline' | 'backlinks'

export interface RightActivityBarProps {
  isRightSidebarOpen: boolean
  activeTab: string
  onSelectTab: (tab: RightSidebarTabId) => void
  onToggleGraph?: () => void
  isGraphActive?: boolean
  onToggleCanvas?: () => void
  isCanvasActive?: boolean
  onToggleBrowser?: () => void
  isBrowserActive?: boolean
  onToggleTerminal?: () => void
  isTerminalOpen?: boolean
  onOpenSettings?: () => void
  onOpenTheme?: () => void
  onOpenDocs?: () => void
  isZenHidden?: boolean
}

export const RightActivityBar: React.FC<RightActivityBarProps> = memo(
  ({
    isRightSidebarOpen,
    activeTab,
    onSelectTab,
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
    isZenHidden = false
  }) => {
    const isMac =
      typeof navigator !== 'undefined' &&
      /mac/i.test(navigator.platform || navigator.userAgent)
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
        rightActiveTab: activeTab,
        onSelectRightTab: onSelectTab,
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
        activeTab,
        onSelectTab,
        onToggleGraph,
        isGraphActive,
        onToggleCanvas,
        isCanvasActive
      ]
    )

    return (
      <>
        <aside
          className={`lumina-activity-bar lumina-activity-bar-right${isZenHidden ? ' zen-hidden' : ''}`}
          data-testid="right-activity-bar"
          data-activity-rail="right"
          aria-label="Right Activity Bar"
          onContextMenu={handleContextMenu}
        >
          <div className="activity-bar-inner">
            <ActivityBarZoneList
              zone="right-top"
              className="activity-bar-top"
              actions={actions}
              isLeftSidebarOpen={isLeftSidebarOpen}
              sidebarActiveView={sidebarActiveView}
              activeActivityItem={activeActivityItem}
              setActiveActivityItem={setActiveActivityItem}
              isMac={isMac}
            />
            <ActivityBarZoneList
              zone="right-bottom"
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
        {menuState && (
          <ActivityBarMenu
            x={menuState.x}
            y={menuState.y}
            railSide="right"
            targetItemId={menuState.targetItemId}
            onClose={closeMenu}
          />
        )}
      </>
    )
  }
)

RightActivityBar.displayName = 'RightActivityBar'
export default RightActivityBar
