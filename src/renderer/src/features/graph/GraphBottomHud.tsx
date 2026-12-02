import React from 'react'
import { Crosshair, Play, Pause, Route, X, Clock } from 'lucide-react'
import { LuminaSlider } from '../../components/atoms/LuminaSlider'
import type { ShortestPathResult, TimelineBounds } from './utils/graphAnalytics'

export interface GraphBottomHudProps {
  focusRootId: string | null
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
    onCloseTimeTravel
  }) => {
    const hasAnything = Boolean(focusRootId || pathStartId || isTimeTravelOpen)
    if (!hasAnything) return null

    const currentCutoffTs =
      timelineBounds.minTime +
      (timelineBounds.maxTime - timelineBounds.minTime) * Math.max(0, Math.min(1, timelineProgress))

    return (
      <div
        className="graph-bottom-hud"
        onMouseDown={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
      >
        {/* N-Hop Focus Pill */}
        {focusRootId && (
          <div className="graph-hud-pill">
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

        {/* Timelapse Animation Scrubber */}
        {isTimeTravelOpen && (
          <div className="graph-hud-pill is-timeline">
            <button
              type="button"
              className="graph-hud-play-btn"
              onClick={onToggleTimePlay}
              aria-label={isTimePlaying ? 'Pause Timelapse' : 'Play Timelapse'}
            >
              {isTimePlaying ? <Pause size={12} /> : <Play size={12} />}
            </button>
            <Clock size={12} className="graph-hud-icon muted" />
            <div className="graph-hud-slider-wrap">
              <LuminaSlider
                min={0}
                max={1}
                step={0.002}
                value={timelineProgress}
                onChange={(e) => onChangeTimelineProgress(parseFloat(e.target.value))}
              />
            </div>
            <span className="graph-hud-date">{formatDate(currentCutoffTs)}</span>
            <span className="graph-hud-meta graph-hud-count">
              {visibleNodeCount}/{totalNodeCount}
            </span>
            <button
              type="button"
              className="graph-hud-close"
              onClick={onCloseTimeTravel}
              aria-label="Close Timelapse"
            >
              <X size={12} />
            </button>
          </div>
        )}
      </div>
    )
  }
)

GraphBottomHud.displayName = 'GraphBottomHud'

export default GraphBottomHud
