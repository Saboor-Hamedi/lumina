import React from 'react'
import {
  Crosshair,
  Play,
  Pause,
  Route,
  X,
  SkipBack,
  SkipForward,
  RotateCcw,
  Navigation,
  ArrowLeft
} from 'lucide-react'
import { LuminaSlider } from '../../components/atoms/LuminaSlider'
import type { ShortestPathResult, TimelineBounds } from './utils/graphAnalytics'

export type TimelapseSpeed = 0.25 | 0.5 | 1 | 2
export const TIMELAPSE_SPEEDS: readonly TimelapseSpeed[] = [0.25, 0.5, 1, 2]

export interface GraphBottomHudProps {
  focusRootId: string | null
  focusHistory?: string[]
  onFocusBack?: () => void
  focusHops: 1 | 2
  onChangeFocusHops: (hops: 1 | 2) => void
  onClearFocus: () => void
  pathStartId: string | null
  pathEndId: string | null
  shortestPath: ShortestPathResult | null
  onClearPath: () => void
  isTimeTravelOpen: boolean
  isTimePlaying: boolean
  onToggleTimePlay: () => void
  timelineProgress: number
  onChangeTimelineProgress: (val: number) => void
  timelineBounds: TimelineBounds
  visibleNodeCount: number
  totalNodeCount: number
  timelapseSpeed: TimelapseSpeed
  onCycleTimelapseSpeed: () => void
  timelapseAutoFollow: boolean
  onToggleTimelapseAutoFollow: () => void
  onStepTimelapse: (delta: -1 | 1) => void
  onRestartTimelapse: () => void
  latestBornNodeLabel: string | null
  onFocusLatestBornNode?: () => void
  onCloseTimeTravel: () => void
}

function formatDate(ts: number): string {
  try {
    return new Date(ts).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    })
  } catch {
    return ''
  }
}

const GraphBottomHud: React.FC<GraphBottomHudProps> = React.memo(
  ({
    focusRootId,
    focusHistory,
    onFocusBack,
    focusHops,
    onChangeFocusHops,
    onClearFocus,
    pathStartId,
    pathEndId,
    shortestPath,
    onClearPath,
    isTimeTravelOpen,
    isTimePlaying,
    onToggleTimePlay,
    timelineProgress,
    onChangeTimelineProgress,
    timelineBounds,
    visibleNodeCount,
    totalNodeCount,
    timelapseSpeed,
    onCycleTimelapseSpeed,
    timelapseAutoFollow,
    onToggleTimelapseAutoFollow,
    onStepTimelapse,
    onRestartTimelapse,
    latestBornNodeLabel,
    onFocusLatestBornNode,
    onCloseTimeTravel
  }) => {
    const hasAnything = Boolean(focusRootId || pathStartId || isTimeTravelOpen)
    if (!hasAnything) return null

    const currentCutoffTs =
      timelineBounds.minTime +
      (timelineBounds.maxTime - timelineBounds.minTime) * Math.max(0, Math.min(1, timelineProgress))

    const prevFocusId =
      focusHistory && focusHistory.length > 1 ? focusHistory[focusHistory.length - 2] : null

    return (
      <div
        className="graph-bottom-hud"
        onMouseDown={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
      >
        {/* N-Hop Focus Pill */}
        {focusRootId && (
          <div className="graph-hud-pill">
            {prevFocusId && onFocusBack && (
              <button
                type="button"
                className="graph-hud-seg-btn"
                onClick={onFocusBack}
                title={`Back to ${prevFocusId}`}
                aria-label={`Back to ${prevFocusId}`}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', padding: '2px 6px' }}
              >
                <ArrowLeft size={11} />
                <span>{prevFocusId.length > 16 ? `${prevFocusId.slice(0, 15)}…` : prevFocusId}</span>
              </button>
            )}
            <Crosshair size={12} className="graph-hud-icon accent" />
            <span className="graph-hud-label">
              Focus: <strong>{focusRootId}</strong>
            </span>
            <div className="graph-hud-seg">
              <button
                type="button"
                className={`graph-hud-seg-btn ${focusHops === 1 ? 'active' : ''}`}
                onClick={() => onChangeFocusHops(1)}
              >
                1-hop
              </button>
              <button
                type="button"
                className={`graph-hud-seg-btn ${focusHops === 2 ? 'active' : ''}`}
                onClick={() => onChangeFocusHops(2)}
              >
                2-hop
              </button>
            </div>
            <button
              type="button"
              className="graph-hud-close"
              onClick={onClearFocus}
              aria-label="Clear Focus"
            >
              <X size={12} />
            </button>
          </div>
        )}

        {/* Shortest Path Pill */}
        {pathStartId && (
          <div className="graph-hud-pill is-path">
            <Route size={12} className="graph-hud-icon path" />
            {!pathEndId ? (
              <span className="graph-hud-label">
                Path from <strong>{pathStartId}</strong> — Shift+Click target node
              </span>
            ) : shortestPath ? (
              <span className="graph-hud-label graph-hud-path-chain">
                {shortestPath.orderedPath.join(' → ')}
                <span className="graph-hud-meta">
                  ({Math.max(0, shortestPath.orderedPath.length - 1)}{' '}
                  {shortestPath.orderedPath.length - 1 === 1 ? 'hop' : 'hops'})
                </span>
              </span>
            ) : (
              <span className="graph-hud-label">
                No direct path between <strong>{pathStartId}</strong> &amp;{' '}
                <strong>{pathEndId}</strong>
              </span>
            )}
            <button
              type="button"
              className="graph-hud-close"
              onClick={onClearPath}
              aria-label="Clear Path"
            >
              <X size={12} />
            </button>
          </div>
        )}

        {/* Cinema-Grade Timelapse Deck */}
        {isTimeTravelOpen && (
          <div className="graph-timelapse-deck" data-testid="graph-timelapse-deck">
            <div className="graph-timelapse-top">
              <div className="graph-timelapse-feed">
                <span
                  className={`graph-timelapse-dot${isTimePlaying ? ' is-live' : ''}`}
                  aria-hidden="true"
                />
                {latestBornNodeLabel ? (
                  <button
                    type="button"
                    className="graph-timelapse-born-btn"
                    onClick={onFocusLatestBornNode}
                    title="Center camera on this note"
                  >
                    {latestBornNodeLabel}
                  </button>
                ) : (
                  <span className="graph-timelapse-idle-label">Ready to replay graph history</span>
                )}
              </div>
              <div className="graph-timelapse-stats">
                <span className="graph-hud-date">{formatDate(currentCutoffTs)}</span>
                <span className="graph-hud-meta graph-hud-count">
                  {visibleNodeCount}/{totalNodeCount}
                </span>
              </div>
            </div>

            <div className="graph-timelapse-controls">
              <button
                type="button"
                className="graph-hud-play-btn"
                onClick={() => onStepTimelapse(-1)}
                title="Previous note (←)"
                aria-label="Step backward"
              >
                <SkipBack size={12} />
              </button>

              <button
                type="button"
                className="graph-timelapse-primary-play"
                onClick={onToggleTimePlay}
                title={isTimePlaying ? 'Pause (Space)' : 'Play (Space)'}
                aria-label={isTimePlaying ? 'Pause Timelapse' : 'Play Timelapse'}
              >
                {isTimePlaying ? <Pause size={12} /> : <Play size={12} />}
              </button>

              <button
                type="button"
                className="graph-hud-play-btn"
                onClick={() => onStepTimelapse(1)}
                title="Next note (→)"
                aria-label="Step forward"
              >
                <SkipForward size={12} />
              </button>

              <div className="graph-hud-slider-wrap">
                <LuminaSlider
                  min={0}
                  max={1}
                  step={0.001}
                  value={timelineProgress}
                  onChange={(e) => onChangeTimelineProgress(parseFloat(e.target.value))}
                />
              </div>

              <button
                type="button"
                className="graph-timelapse-speed-btn"
                onClick={onCycleTimelapseSpeed}
                title="Playback speed"
                aria-label="Change timelapse speed"
              >
                {timelapseSpeed}×
              </button>

              <button
                type="button"
                className={`graph-hud-play-btn${timelapseAutoFollow ? ' is-active' : ''}`}
                onClick={onToggleTimelapseAutoFollow}
                title={
                  timelapseAutoFollow
                    ? 'Auto-follow camera ON'
                    : 'Auto-follow camera OFF'
                }
                aria-pressed={timelapseAutoFollow}
                aria-label="Toggle auto-follow camera"
              >
                <Navigation size={12} />
              </button>

              <button
                type="button"
                className="graph-hud-play-btn"
                onClick={onRestartTimelapse}
                title="Restart Timelapse"
                aria-label="Restart Timelapse"
              >
                <RotateCcw size={11} />
              </button>

              <button
                type="button"
                className="graph-hud-close"
                onClick={onCloseTimeTravel}
                aria-label="Close Timelapse"
              >
                <X size={12} />
              </button>
            </div>
          </div>
        )}
      </div>
    )
  }
)

GraphBottomHud.displayName = 'GraphBottomHud'
export default GraphBottomHud
