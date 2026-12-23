/**
 * ActivityBarItemRenderer.tsx
 *
 * Single, DRY renderer for all ActivityBar icons across BOTH the Left and Right rails.
 * Handles:
 * - Rendering any ActivityBarItemId on either rail with auto-flipped ToolTips & popovers
 * - Pointer-based drag-and-drop (6px threshold, live dashed placeholder, floating pill ghost)
 * - Clean click suppression after a completed drag so dropping never accidentally triggers a click
 */

import React, { memo, useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Search,
  Settings,
  Files,
  Globe,
  Terminal,
  Palette,
  Book,
  Video,
  Frame,
  Info,
  List as ListIcon,
  Link2,
  Network,
  LayoutDashboard,
  Calendar,
  Mail
} from 'lucide-react'
import ToolTip from '../../components/atoms/ToolTip'
import DailyNotes from './components/DailyNotes'
import ActivityBarMail from './components/ActivityBarMail'
import SettingDropdown from './components/SettingDropdown'
import { BackdropPopover } from '../backdrop'
import { useSettingStore } from '../../core/store/SettingStore'
import { useSidebarViewStore, toggleSidebarView } from './sidebarViewStore'
import { useRecorderStore } from '../recorder/utils/recorderStore'
import type { RightSidebarTabId } from './RightActivityBar'
import {
  useActivityBarStore,
  computeActivityDropTarget,
  type ActivityBarItemId,
  type ActivityBarZone
} from './activityBarStore'

export interface ActivityBarSharedActions {
  // Left-origin actions
  onToggleBrowser?: () => void
  isBrowserActive?: boolean
  onToggleTerminal?: () => void
  isTerminalOpen?: boolean
  onOpenDocs?: () => void
  onOpenSettings?: () => void
  onOpenTheme?: () => void
  // Right-origin actions
  isRightSidebarOpen: boolean
  rightActiveTab: string
  onSelectRightTab: (tab: RightSidebarTabId) => void
  onToggleGraph?: () => void
  isGraphActive?: boolean
  onToggleCanvas?: () => void
  isCanvasActive?: boolean
}

const GHOST_META: Record<
  ActivityBarItemId,
  { label: string; icon: React.ComponentType<{ size?: number }> }
> = {
  search: { label: 'Search', icon: Search },
  explorer: { label: 'Explorer', icon: Files },
  daily: { label: 'Daily Note', icon: Calendar },
  browser: { label: 'Browser', icon: Globe },
  terminal: { label: 'Terminal', icon: Terminal },
  theme: { label: 'Theme', icon: Palette },
  backdrop: { label: 'Backdrop', icon: Frame },
  recorder: { label: 'Recorder', icon: Video },
  docs: { label: 'Docs', icon: Book },
  mail: { label: 'Mail', icon: Mail },
  settings: { label: 'Settings', icon: Settings },
  details: { label: 'Details', icon: Info },
  outline: { label: 'Outline', icon: ListIcon },
  backlinks: { label: 'Backlinks', icon: Link2 },
  graph: { label: 'Graph', icon: Network },
  canvas: { label: 'Canvas', icon: LayoutDashboard }
}

const DRAG_THRESHOLD_PX = 6

/**
 * Lifted icon-only cursor follower rendered in document.body while dragging an icon.
 * Combined with hiding the source slot, you drag the icon itself with zero duplication.
 */
export const ActivityBarDragGhost: React.FC = memo(() => {
  const draggingId = useActivityBarStore((s) => s.draggingId)
  const pointerX = useActivityBarStore((s) => s.pointerX)
  const pointerY = useActivityBarStore((s) => s.pointerY)
  const dropTarget = useActivityBarStore((s) => s.dropTarget)

  if (!draggingId || typeof document === 'undefined') return null
  const meta = GHOST_META[draggingId]
  if (!meta) return null
  const Icon = meta.icon

  return createPortal(
    <div
      className={`activity-bar-drag-ghost${dropTarget ? ' has-target' : ''}`}
      style={{
        transform: `translate3d(${Math.round(pointerX - 15)}px, ${Math.round(pointerY - 15)}px, 0)`
      }}
      aria-hidden="true"
    >
      <Icon size={16} />
    </div>,
    document.body
  )
})
ActivityBarDragGhost.displayName = 'ActivityBarDragGhost'

interface ActivityBarItemSlotProps {
  id: ActivityBarItemId
  zone: ActivityBarZone
  railSide: 'left' | 'right'
  isSwapTarget: boolean
  isInsertBefore: boolean
  isInsertAfter: boolean
  actions: ActivityBarSharedActions
  isLeftSidebarOpen: boolean
  sidebarActiveView: string
  activeActivityItem: string | null
  setActiveActivityItem: (item: any) => void
  isMac: boolean
  onStartDrag: (id: ActivityBarItemId, zone: ActivityBarZone, e: React.PointerEvent) => void
  shouldSuppressClick: () => boolean
}

const ActivityBarItemSlot: React.FC<ActivityBarItemSlotProps> = memo(
  ({
    id,
    zone,
    railSide,
    isSwapTarget,
    isInsertBefore,
    isInsertAfter,
    actions,
    isLeftSidebarOpen,
    sidebarActiveView,
    activeActivityItem,
    setActiveActivityItem,
    isMac,
    onStartDrag,
    shouldSuppressClick
  }) => {
    const isDraggingThis = useActivityBarStore((s) => s.draggingId === id)
    const isRecorderOpen = useRecorderStore((s) => s.isOpen)
    const recorderStatus = useRecorderStore((s) => s.status)
    const toggleRecorder = useRecorderStore((s) => s.toggleOpen)
    const isRecording = recorderStatus === 'recording' || recorderStatus === 'paused'
    const [isBackdropPopoverOpen, setIsBackdropPopoverOpen] = useState(false)
    const backdropBtnRef = useRef<HTMLButtonElement | null>(null)
    const [isSettingsOpen, setIsSettingsOpen] = useState(false)
    const settingsBtnRef = useRef<HTMLButtonElement | null>(null)

    const tooltipPos = railSide === 'left' ? 'right' : 'left'

    const handleClickCapture = useCallback(
      (e: React.MouseEvent) => {
        if (shouldSuppressClick()) {
          e.preventDefault()
          e.stopPropagation()
        }
      },
      [shouldSuppressClick]
    )

    const renderInner = () => {
      switch (id) {
        case 'search':
          return (
            <ToolTip
              text={isMac ? 'Search or Ask AI (⌘P)' : 'Search or Ask AI (Ctrl+P)'}
              position={tooltipPos}
            >
              <button
                type="button"
                className="activity-bar-btn is-round"
                onClick={() => window.dispatchEvent(new CustomEvent('open-ask-anything'))}
                aria-label="Search or Ask AI"
                data-testid="activity-bar-search-btn"
              >
                <Search size={15} />
              </button>
            </ToolTip>
          )

        case 'explorer':
          return (
            <ToolTip text={`Explorer (${isMac ? '⌘B' : 'Ctrl+B'})`} position={tooltipPos}>
              <button
                type="button"
                className={`activity-bar-btn ${isLeftSidebarOpen && activeActivityItem === 'files' ? 'active' : ''}`}
                onClick={() => toggleSidebarView('files')}
                aria-label="Explorer"
              >
                <Files size={16} />
              </button>
            </ToolTip>
          )

        case 'daily':
          return <DailyNotes isActivityBar={true} tooltipPosition={tooltipPos} />

        case 'browser':
          return (
            <ToolTip text="Lumina Browser" position={tooltipPos}>
              <button
                type="button"
                className={`activity-bar-btn ${actions.isBrowserActive ? 'active' : ''}`}
                onClick={() => actions.onToggleBrowser?.()}
                aria-label="Lumina Browser"
                aria-pressed={Boolean(actions.isBrowserActive)}
                data-testid="activity-bar-browser-btn"
              >
                <Globe size={16} />
              </button>
            </ToolTip>
          )

        case 'terminal':
          return (
            <ToolTip text={`Terminal (${isMac ? '⌘J' : 'Ctrl+J'})`} position={tooltipPos}>
              <button
                type="button"
                className={`activity-bar-btn ${actions.isTerminalOpen && activeActivityItem === 'terminal' ? 'active' : ''}`}
                onClick={() => {
                  if (actions.isTerminalOpen && activeActivityItem === 'terminal') {
                    setActiveActivityItem(isLeftSidebarOpen ? sidebarActiveView : null)
                  } else {
                    setActiveActivityItem('terminal')
                  }
                  if (actions.onToggleTerminal) {
                    actions.onToggleTerminal()
                  } else {
                    window.dispatchEvent(new CustomEvent('toggle-terminal'))
                  }
                }}
                aria-label="Terminal"
              >
                <Terminal size={16} />
              </button>
            </ToolTip>
          )

        case 'theme':
          return (
            <ToolTip text="Theme Settings" position={tooltipPos}>
              <button
                type="button"
                className={`activity-bar-btn ${isLeftSidebarOpen && activeActivityItem === 'theme' ? 'active' : ''}`}
                onClick={() => toggleSidebarView('theme')}
                aria-label="Theme Settings"
              >
                <Palette size={16} />
              </button>
            </ToolTip>
          )

        case 'backdrop':
          return (
            <>
              <ToolTip
                text={`App Backdrop (${isMac ? '⌘⌥B' : 'Ctrl+Alt+B'})`}
                position={tooltipPos}
              >
                <button
                  ref={backdropBtnRef}
                  type="button"
                  className={`activity-bar-btn${isBackdropPopoverOpen ? ' active' : ''}`}
                  onClick={() => setIsBackdropPopoverOpen((prev) => !prev)}
                  aria-label="App Backdrop Frame"
                  aria-expanded={isBackdropPopoverOpen}
                  data-testid="activity-bar-backdrop-btn"
                >
                  <Frame size={16} />
                </button>
              </ToolTip>
              <BackdropPopover
                isOpen={isBackdropPopoverOpen}
                onClose={() => setIsBackdropPopoverOpen(false)}
                anchorRef={backdropBtnRef}
              />
            </>
          )

        case 'recorder':
          return (
            <ToolTip
              text={`Screen Recorder (${isMac ? '⌘⇧R' : 'Ctrl+Shift+R'})`}
              position={tooltipPos}
            >
              <button
                type="button"
                className={`activity-bar-btn${isRecorderOpen ? ' active' : ''}${isRecording ? ' is-recording' : ''}`}
                onClick={toggleRecorder}
                aria-label="Screen Recorder"
                aria-pressed={isRecorderOpen || isRecording}
                data-testid="activity-bar-recorder-btn"
              >
                <Video size={16} />
                {isRecording && <span className="activity-bar-recording-dot" aria-hidden="true" />}
              </button>
            </ToolTip>
          )

        case 'docs':
          return (
            <ToolTip text={`Documentation (${isMac ? '⌘⌥D' : 'Ctrl+Alt+D'})`} position={tooltipPos}>
              <button
                type="button"
                className={`activity-bar-btn ${activeActivityItem === 'docs' ? 'active' : ''}`}
                onClick={() => {
                  setActiveActivityItem('docs')
                  if (actions.onOpenDocs) {
                    actions.onOpenDocs()
                  } else {
                    window.dispatchEvent(new CustomEvent('open-docs-modal'))
                  }
                }}
                aria-label="Documentation"
              >
                <Book size={16} />
              </button>
            </ToolTip>
          )

        case 'mail':
          return <ActivityBarMail tooltipPosition={tooltipPos} />

        case 'settings':
          return (
            <>
              <ToolTip
                text={isMac ? 'Settings (⌘,)' : 'Settings (Ctrl+,)'}
                position={tooltipPos}
              >
                <button
                  ref={settingsBtnRef}
                  type="button"
                  className={`activity-bar-btn${isSettingsOpen ? ' active' : ''}`}
                  onClick={() => setIsSettingsOpen((prev) => !prev)}
                  aria-label="Settings"
                  aria-expanded={isSettingsOpen}
                  data-testid="activity-bar-settings-btn"
                >
                  <Settings size={16} />
                </button>
              </ToolTip>
              <SettingDropdown
                isOpen={isSettingsOpen}
                onClose={() => setIsSettingsOpen(false)}
                onSettingsClick={actions.onOpenSettings}
                onThemeClick={actions.onOpenTheme}
                anchorRef={settingsBtnRef}
              />
            </>
          )

        case 'details':
        case 'outline':
        case 'backlinks': {
          const isActive =
            actions.isRightSidebarOpen &&
            actions.rightActiveTab === id &&
            !actions.isGraphActive &&
            !actions.isCanvasActive
          const label =
            id === 'details' ? 'Note Details' : id === 'outline' ? 'Note Outline' : 'Backlinks'
          const Icon = id === 'details' ? Info : id === 'outline' ? ListIcon : Link2
          return (
            <ToolTip text={label} position={tooltipPos}>
              <button
                type="button"
                className={`activity-bar-btn${isActive ? ' active' : ''}`}
                onClick={() => actions.onSelectRightTab(id)}
                aria-label={label}
                aria-pressed={isActive}
              >
                <Icon size={16} />
              </button>
            </ToolTip>
          )
        }

        case 'graph':
          if (!actions.onToggleGraph) return null
          return (
            <ToolTip text={`Knowledge Graph (${isMac ? '⌘G' : 'Ctrl+G'})`} position={tooltipPos}>
              <button
                type="button"
                className={`activity-bar-btn${actions.isGraphActive ? ' active' : ''}`}
                onClick={actions.onToggleGraph}
                aria-label="Knowledge Graph"
                aria-pressed={Boolean(actions.isGraphActive)}
              >
                <Network size={16} />
              </button>
            </ToolTip>
          )

        case 'canvas':
          return (
            <ToolTip text={`Canvas (${isMac ? '⌘⇧C' : 'Ctrl+Shift+C'})`} position={tooltipPos}>
              <button
                type="button"
                className={`activity-bar-btn${actions.isCanvasActive ? ' active' : ''}`}
                onClick={() => {
                  if (actions.onToggleCanvas) {
                    actions.onToggleCanvas()
                  } else {
                    window.dispatchEvent(new CustomEvent('trigger-new-canvas'))
                  }
                }}
                aria-label="Canvas"
                aria-pressed={Boolean(actions.isCanvasActive)}
              >
                <LayoutDashboard size={16} />
              </button>
            </ToolTip>
          )
      }
    }

    const content = renderInner()
    if (!content) return null

    return (
      <div
        className={`activity-bar-item-slot${isDraggingThis ? ' is-drag-source' : ''}${isSwapTarget ? ' is-swap-target' : ''}${isInsertBefore ? ' is-insert-before' : ''}${isInsertAfter ? ' is-insert-after' : ''}`}
        data-activity-item={id}
        onPointerDown={(e) => onStartDrag(id, zone, e)}
        onClickCapture={handleClickCapture}
      >
        {content}
      </div>
    )
  }
)
ActivityBarItemSlot.displayName = 'ActivityBarItemSlot'

export interface ActivityBarZoneListProps {
  zone: ActivityBarZone
  className: string
  actions: ActivityBarSharedActions
  isLeftSidebarOpen: boolean
  sidebarActiveView: string
  activeActivityItem: string | null
  setActiveActivityItem: (item: any) => void
  isMac: boolean
}

/**
 * Shared drop-zone container used by both `ActivityBar` (left-top, left-bottom)
 * and `RightActivityBar` (right-top, right-bottom).
 */
export const ActivityBarZoneList: React.FC<ActivityBarZoneListProps> = memo(
  ({
    zone,
    className,
    actions,
    isLeftSidebarOpen,
    sidebarActiveView,
    activeActivityItem,
    setActiveActivityItem,
    isMac
  }) => {
    const items = useActivityBarStore((s) => s.layout[zone])
    const hiddenItems = useActivityBarStore((s) => s.hiddenItems)
    const draggingId = useActivityBarStore((s) => s.draggingId)
    const dropTarget = useActivityBarStore((s) => s.dropTarget)
    const railSide: 'left' | 'right' = zone.startsWith('right') ? 'right' : 'left'
    const visibleItems = React.useMemo(() => {
      if (hiddenItems.length === 0) return items
      const hiddenSet = new Set(hiddenItems)
      return items.filter((id) => !hiddenSet.has(id))
    }, [items, hiddenItems])

    const suppressNextClickRef = useRef(false)
    const shouldSuppressClick = useCallback(() => {
      if (suppressNextClickRef.current) {
        suppressNextClickRef.current = false
        return true
      }
      return false
    }, [])

    const handleStartDrag = useCallback(
      (id: ActivityBarItemId, sourceZone: ActivityBarZone, e: React.PointerEvent) => {
        if (e.button !== 0) return
        const startX = e.clientX
        const startY = e.clientY
        const pointerId = e.pointerId
        const captureEl = e.currentTarget as HTMLElement | null
        let active = false

        const onMove = (ev: PointerEvent) => {
          const dx = ev.clientX - startX
          const dy = ev.clientY - startY
          if (!active) {
            if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return
            active = true
            suppressNextClickRef.current = true
            try {
              captureEl?.setPointerCapture(pointerId)
            } catch {
              // ignore if pointer capture is unsupported
            }
            document.body.classList.add('lumina-activity-dragging')
            useActivityBarStore.getState().startDrag(id, sourceZone, ev.clientX, ev.clientY)
          }
          const target = computeActivityDropTarget(ev.clientX, ev.clientY, id)
          useActivityBarStore.getState().updateDrag(ev.clientX, ev.clientY, target)
        }

        const finish = (commit: boolean) => {
          window.removeEventListener('pointermove', onMove)
          window.removeEventListener('pointerup', onUp)
          window.removeEventListener('pointercancel', onCancel)
          window.removeEventListener('keydown', onKeyDown)
          window.removeEventListener('blur', onCancel)
          try {
            if (captureEl?.hasPointerCapture?.(pointerId)) {
              captureEl.releasePointerCapture(pointerId)
            }
          } catch {
            // ignore
          }
          document.body.classList.remove('lumina-activity-dragging')
          if (active) {
            if (commit) useActivityBarStore.getState().commitDrop()
            else useActivityBarStore.getState().cancelDrag()
            // Clear suppression after the current click tick
            setTimeout(() => {
              suppressNextClickRef.current = false
            }, 60)
          }
        }

        const onUp = () => finish(true)
        const onCancel = () => finish(false)
        const onKeyDown = (ev: KeyboardEvent) => {
          if (ev.key === 'Escape') {
            ev.preventDefault()
            finish(false)
          }
        }

        window.addEventListener('pointermove', onMove)
        window.addEventListener('pointerup', onUp)
        window.addEventListener('pointercancel', onCancel)
        window.addEventListener('keydown', onKeyDown)
        window.addEventListener('blur', onCancel)
      },
      []
    )

    const isInsertInZone = Boolean(
      draggingId && dropTarget?.mode === 'insert' && dropTarget.zone === zone
    )
    const rawInsertIndex =
      isInsertInZone && dropTarget?.mode === 'insert' ? dropTarget.index : -1
    const swapTargetId =
      draggingId && dropTarget?.mode === 'swap' && dropTarget.zone === zone
        ? dropTarget.targetId
        : null

    // Map raw layout insertion index onto the visible items array cleanly
    let visibleInsertAfterIdx = -1
    let visibleInsertBeforeFirst = false
    if (isInsertInZone && visibleItems.length > 0) {
      const firstRealIdx = items.indexOf(visibleItems[0])
      if (rawInsertIndex <= firstRealIdx) {
        visibleInsertBeforeFirst = true
      } else {
        for (let v = visibleItems.length - 1; v >= 0; v--) {
          if (items.indexOf(visibleItems[v]) < rawInsertIndex) {
            visibleInsertAfterIdx = v
            break
          }
        }
      }
    }

    return (
      <div className={className} data-activity-zone={zone}>
        {visibleItems.map((id, idx) => (
          <ActivityBarItemSlot
            key={id}
            id={id}
            zone={zone}
            railSide={railSide}
            isSwapTarget={swapTargetId === id}
            isInsertBefore={visibleInsertBeforeFirst && idx === 0}
            isInsertAfter={visibleInsertAfterIdx === idx}
            actions={actions}
            isLeftSidebarOpen={isLeftSidebarOpen}
            sidebarActiveView={sidebarActiveView}
            activeActivityItem={activeActivityItem}
            setActiveActivityItem={setActiveActivityItem}
            isMac={isMac}
            onStartDrag={handleStartDrag}
            shouldSuppressClick={shouldSuppressClick}
          />
        ))}
        {visibleItems.length === 0 && isInsertInZone && (
          <div className="activity-bar-empty-insert-line" aria-hidden="true" />
        )}
      </div>
    )
  }
)
ActivityBarZoneList.displayName = 'ActivityBarZoneList'

/**
 * Shared hook that keeps LeftSidebar open state & persisted ActivityBar layout hydrated.
 */
export function useActivityBarRailState() {
  const [isLeftSidebarOpen, setIsLeftSidebarOpen] = useState<boolean>(
    () => useSettingStore.getState().settings?.sidebar?.isLeftOpen ?? true
  )
  const sidebarActiveView = useSidebarViewStore((s) => s.activeView)
  const activeActivityItem = useSidebarViewStore((s) => s.activeActivityItem)
  const setActiveActivityItem = useSidebarViewStore((s) => s.setActiveActivityItem)
  const hydrated = useActivityBarStore((s) => s.hydrated)
  const hydrateFromSettings = useActivityBarStore((s) => s.hydrateFromSettings)
  const persistedLayout = useSettingStore((s) => s.settings?.activityBarLayout)
  const persistedHidden = useSettingStore((s) => s.settings?.activityBarHidden)

  useEffect(() => {
    if (!hydrated || persistedLayout || persistedHidden) {
      hydrateFromSettings()
    }
  }, [hydrated, persistedLayout, persistedHidden, hydrateFromSettings])

  useEffect(() => {
    const handleLeftSidebarChange = (e: Event) => {
      const customEvent = e as CustomEvent<{ open?: boolean }>
      if (typeof customEvent.detail?.open === 'boolean') {
        const nextOpen = customEvent.detail.open
        setIsLeftSidebarOpen(nextOpen)
        const current = useSidebarViewStore.getState().activeActivityItem
        if (!nextOpen && (current === 'files' || current === 'theme' || current === 'templates')) {
          setActiveActivityItem(null)
        } else if (nextOpen && current === null) {
          setActiveActivityItem(useSidebarViewStore.getState().activeView)
        }
      }
    }
    window.addEventListener('left-sidebar-toggle', handleLeftSidebarChange)
    return () => {
      window.removeEventListener('left-sidebar-toggle', handleLeftSidebarChange)
    }
  }, [setActiveActivityItem])

  return {
    isLeftSidebarOpen,
    sidebarActiveView,
    activeActivityItem,
    setActiveActivityItem
  }
}
