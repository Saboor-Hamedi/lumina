/**
 * DrawSelectionMiniBar.tsx
 *
 * Compact contextual floating mini-toolbar anchored centered above the current
 * selection bounding box (auto-flipping below near the top toolbar and clamped
 * within the canvas viewport). Uses Lumina's live CSS theme tokens.
 */
import { memo, useMemo } from 'react';
import {
  ArrowUpToLine,
  Copy,
  CornerDownRight,
  Link2,
  Lock,
  LockOpen,
  SlidersHorizontal,
  Spline,
  Square,
  SquareRoundCorner,
  Trash2,
  Unlink,
} from 'lucide-react';
import { getSelectionBounds } from '../geometry/math';
import type { DrawElement, Point, StyleConfig } from '../types/draw';

const QUICK_STROKES_DARK = ['#e2e8f0', '#60a5fa', '#34d399', '#fbbf24', '#f87171'];
const QUICK_STROKES_LIGHT = ['#1e293b', '#2563eb', '#059669', '#d97706', '#dc2626'];

export interface DrawSelectionMiniBarProps {
  selectedElements: DrawElement[];
  sceneToScreen: (px: number, py: number) => Point;
  viewportSize: { width: number; height: number };
  isDark: boolean;
  propertiesOpen: boolean;
  onChangeStyle: (patch: Partial<StyleConfig> & { curved?: boolean }) => void;
  onDuplicate: () => void;
  onBringToFront: () => void;
  onToggleLock: () => void;
  onToggleFrameAttach?: () => void;
  onToggleProperties: () => void;
  onDelete: () => void;
}

export const DrawSelectionMiniBar = memo(function DrawSelectionMiniBar({
  selectedElements,
  sceneToScreen,
  viewportSize,
  isDark,
  propertiesOpen,
  onChangeStyle,
  onDuplicate,
  onBringToFront,
  onToggleLock,
  onToggleFrameAttach,
  onToggleProperties,
  onDelete,
}: DrawSelectionMiniBarProps) {
  const position = useMemo(() => {
    const bounds = getSelectionBounds(selectedElements);
    if (!bounds) return null;

    const topLeft = sceneToScreen(bounds.x, bounds.y);
    const bottomRight = sceneToScreen(bounds.x + bounds.width, bounds.y + bounds.height);
    const centerX = (topLeft.x + bottomRight.x) / 2;

    const approxWidth = 316;
    const barHeight = 34;
    const margin = 12;

    const clampedX = Math.max(
      margin + approxWidth / 2,
      Math.min(viewportSize.width - margin - approxWidth / 2, centerX)
    );

    const aboveY = topLeft.y - barHeight - 14;
    const belowY = bottomRight.y + 14;
    const topToolbarSafeY = 58;
    const bottomBarSafeY = viewportSize.height - barHeight - 56;

    const preferredY = aboveY >= topToolbarSafeY ? aboveY : belowY;
    const clampedY = Math.max(topToolbarSafeY, Math.min(bottomBarSafeY, preferredY));

    return { left: Math.round(clampedX), top: Math.round(clampedY) };
  }, [sceneToScreen, selectedElements, viewportSize.height, viewportSize.width]);

  if (!position || selectedElements.length === 0) return null;

  const primary = selectedElements[0];
  const anyLocked = selectedElements.some((el) => el.isLocked);
  const allConnectors = selectedElements.every((el) => el.type === 'arrow' || el.type === 'line');
  const allCornerShapes = selectedElements.every(
    (el) => el.type === 'rectangle' || el.type === 'diamond'
  );
  const allFrames = selectedElements.every((el) => el.type === 'frame');
  const frameAttached = allFrames && selectedElements.some((el) => el.frameMoveChildren === true);
  const isElbowed = Boolean(primary.elbowed);
  const isRounded = primary.roundness !== 'sharp';
  const swatches = isDark ? QUICK_STROKES_DARK : QUICK_STROKES_LIGHT;

  const btnCls =
    'w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)] active:scale-[0.94] transition-all cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed';

  return (
    <div
      style={{
        left: position.left,
        top: position.top,
        transform: 'translateX(-50%)',
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      className="pointer-events-auto absolute z-30 flex items-center gap-0.5 px-1.5 py-0.5 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-main)] shadow-[0_10px_28px_rgba(0,0,0,0.24)] backdrop-blur-md select-none"
      role="toolbar"
      aria-label="Selection quick actions"
    >
      {/* 5 quick theme-aware stroke swatches */}
      <div className="flex items-center gap-1 px-1">
        {swatches.map((hex) => {
          const isCurrent = primary.strokeColor.toLowerCase() === hex.toLowerCase();
          return (
            <button
              key={hex}
              type="button"
              disabled={anyLocked}
              onClick={() => onChangeStyle({ strokeColor: hex })}
              data-lumina-tooltip={`Stroke color (${hex})`}
              aria-label={`Set stroke color ${hex}`}
              className={`w-4 h-4 rounded-full border transition-transform active:scale-90 cursor-pointer disabled:opacity-40 ${
                isCurrent
                  ? 'scale-110 ring-2 ring-[var(--text-accent)] ring-offset-1 ring-offset-[var(--bg-panel)] border-transparent'
                  : 'border-[var(--border-main)] hover:scale-110'
              }`}
              style={{ backgroundColor: hex }}
            />
          );
        })}
      </div>

      {(allConnectors || allCornerShapes || (allFrames && onToggleFrameAttach)) && (
        <>
          <div className="w-px h-4 bg-[var(--border-subtle)] mx-0.5" />
          {allConnectors && (
            <button
              type="button"
              disabled={anyLocked}
              onClick={() =>
                onChangeStyle(isElbowed ? { elbowed: false, curved: true } : { elbowed: true, curved: false })
              }
              data-lumina-tooltip={isElbowed ? 'Switch to curved connector' : 'Switch to elbow connector'}
              aria-label={isElbowed ? 'Switch to curved connector' : 'Switch to elbow connector'}
              className={btnCls}
            >
              {isElbowed ? (
                <Spline className="w-3.5 h-3.5" />
              ) : (
                <CornerDownRight className="w-3.5 h-3.5" />
              )}
            </button>
          )}
          {allCornerShapes && (
            <button
              type="button"
              disabled={anyLocked}
              onClick={() => onChangeStyle({ roundness: isRounded ? 'sharp' : 'round' })}
              data-lumina-tooltip={isRounded ? 'Switch to sharp corners' : 'Switch to rounded corners'}
              aria-label={isRounded ? 'Switch to sharp corners' : 'Switch to rounded corners'}
              className={btnCls}
            >
              {isRounded ? (
                <Square className="w-3.5 h-3.5" />
              ) : (
                <SquareRoundCorner className="w-3.5 h-3.5" />
              )}
            </button>
          )}
          {allFrames && onToggleFrameAttach && (
            <button
              type="button"
              disabled={anyLocked}
              onClick={onToggleFrameAttach}
              data-lumina-tooltip={
                frameAttached
                  ? 'Moving shapes with frame — click to detach'
                  : 'Frame moves freely — click to move shapes with frame'
              }
              aria-label={frameAttached ? 'Detach frame contents' : 'Attach frame contents'}
              aria-pressed={frameAttached}
              className={`${btnCls} ${frameAttached ? 'text-[var(--text-accent)] bg-[var(--bg-active)]' : ''}`}
            >
              {frameAttached ? (
                <Link2 className="w-3.5 h-3.5" />
              ) : (
                <Unlink className="w-3.5 h-3.5" />
              )}
            </button>
          )}
        </>
      )}

      <div className="w-px h-4 bg-[var(--border-subtle)] mx-0.5" />

      <button
        type="button"
        onClick={onDuplicate}
        data-lumina-tooltip="Duplicate (Ctrl+D)"
        aria-label="Duplicate selection"
        className={btnCls}
      >
        <Copy className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        disabled={anyLocked}
        onClick={onBringToFront}
        data-lumina-tooltip="Bring to front (Ctrl+])"
        aria-label="Bring to front"
        className={btnCls}
      >
        <ArrowUpToLine className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        onClick={onToggleLock}
        data-lumina-tooltip={anyLocked ? 'Unlock (Ctrl+Shift+L)' : 'Lock (Ctrl+Shift+L)'}
        aria-label={anyLocked ? 'Unlock selection' : 'Lock selection'}
        aria-pressed={anyLocked}
        className={`${btnCls} ${anyLocked ? 'text-[var(--text-accent)] bg-[var(--bg-active)]' : ''}`}
      >
        {anyLocked ? <Lock className="w-3.5 h-3.5" /> : <LockOpen className="w-3.5 h-3.5" />}
      </button>

      <button
        type="button"
        onClick={onToggleProperties}
        data-lumina-tooltip={propertiesOpen ? 'Hide style inspector (I)' : 'Show style inspector (I)'}
        aria-label="Toggle style inspector"
        aria-pressed={propertiesOpen}
        className={`${btnCls} ${propertiesOpen ? 'text-[var(--text-accent)] bg-[var(--bg-active)]' : ''}`}
      >
        <SlidersHorizontal className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        disabled={anyLocked}
        onClick={onDelete}
        data-lumina-tooltip="Delete (Del)"
        aria-label="Delete selection"
        className={`${btnCls} hover:text-rose-500`}
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  );
});
