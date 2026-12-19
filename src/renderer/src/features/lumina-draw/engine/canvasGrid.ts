import { GRID_SIZE } from '../constants/defaults';
import type { Camera, GridStyleMode } from '../types/draw';

/**
 * Adaptive GPU-accelerated background and grid pattern renderer for Lumina Canvas.
 * Extracted from `canvasOverlays.ts` to keep rendering modules concise and well under 700 lines.
 */

export interface CanvasSurfaceTheme {
  bgCanvas?: string;
  accentRgb?: string;
}

// Single-tile CanvasPattern cache: turns thousands of per-frame draws into 1 GPU-accelerated fillRect
const gridPatternCache = new Map<string, CanvasPattern | null>();

function getAdaptiveGridPattern(
  ctx: CanvasRenderingContext2D,
  gridStyle: GridStyleMode,
  stepPx: number,
  densityAlpha: number,
  isDark: boolean
): CanvasPattern | null {
  const tilePx = Math.max(14, Math.round(stepPx));
  const majorPx = tilePx * 5;
  const alphaBucket = Math.round(densityAlpha * 20) / 20;
  const key = `${gridStyle}|${tilePx}|${alphaBucket}|${isDark ? 'd' : 'l'}`;
  if (gridPatternCache.has(key)) {
    return gridPatternCache.get(key) ?? null;
  }

  if (typeof document === 'undefined') return null;
  const tile = document.createElement('canvas');
  tile.width = majorPx;
  tile.height = majorPx;
  const tctx = tile.getContext('2d');
  if (!tctx) return null;

  if (gridStyle === 'dots') {
    const minorAlpha = (isDark ? 0.14 : 0.16) * alphaBucket;
    const majorAlpha = (isDark ? 0.28 : 0.3) * alphaBucket;
    const minorR = tilePx < 20 ? 1.15 : 1.35;
    const majorR = tilePx < 20 ? 1.85 : 2.15;

    tctx.fillStyle = isDark ? `rgba(255, 255, 255, ${minorAlpha})` : `rgba(15, 23, 42, ${minorAlpha})`;
    for (let x = 0; x < majorPx; x += tilePx) {
      for (let y = 0; y < majorPx; y += tilePx) {
        if (x === 0 && y === 0) continue;
        tctx.fillRect(x, y, minorR, minorR);
      }
    }
    tctx.fillStyle = isDark ? `rgba(255, 255, 255, ${majorAlpha})` : `rgba(15, 23, 42, ${majorAlpha})`;
    tctx.fillRect(0, 0, majorR, majorR);
  } else {
    const minorAlpha = (isDark ? 0.045 : 0.05) * alphaBucket;
    const majorAlpha = (isDark ? 0.11 : 0.11) * alphaBucket;
    tctx.lineWidth = 1;

    tctx.strokeStyle = isDark ? `rgba(255, 255, 255, ${minorAlpha})` : `rgba(15, 23, 42, ${minorAlpha})`;
    tctx.beginPath();
    for (let x = tilePx; x < majorPx; x += tilePx) {
      tctx.moveTo(x + 0.5, 0);
      tctx.lineTo(x + 0.5, majorPx);
    }
    for (let y = tilePx; y < majorPx; y += tilePx) {
      tctx.moveTo(0, y + 0.5);
      tctx.lineTo(majorPx, y + 0.5);
    }
    tctx.stroke();

    tctx.strokeStyle = isDark ? `rgba(255, 255, 255, ${majorAlpha})` : `rgba(15, 23, 42, ${majorAlpha})`;
    tctx.beginPath();
    tctx.moveTo(0.5, 0);
    tctx.lineTo(0.5, majorPx);
    tctx.moveTo(0, 0.5);
    tctx.lineTo(majorPx, 0.5);
    tctx.stroke();
  }

  const pattern = ctx.createPattern(tile, 'repeat');
  if (gridPatternCache.size > 64) gridPatternCache.clear();
  gridPatternCache.set(key, pattern);
  return pattern;
}

export function renderBackgroundAndGrid(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  camera: Camera,
  isDark: boolean,
  gridEnabled: boolean,
  gridStyle: GridStyleMode = 'dots',
  surfaceTheme?: CanvasSurfaceTheme
) {
  const baseBg = surfaceTheme?.bgCanvas || (isDark ? '#0f1219' : '#f9fafc');

  ctx.fillStyle = baseBg;
  ctx.fillRect(0, 0, width, height);

  if (!gridEnabled) return;

  // Adaptive multi-scale grid pitch: automatically double pitch when zoomed out
  // so dots/lines remain crisp, legible, and fast at every zoom level.
  let step = GRID_SIZE;
  while (step * camera.zoom < 14) {
    step *= 2;
  }
  const stepPx = step * camera.zoom;
  const densityAlpha = Math.max(0.35, Math.min(1, (stepPx - 12) / 14));

  const pattern = getAdaptiveGridPattern(ctx, gridStyle, stepPx, densityAlpha, isDark);
  if (pattern) {
    const tilePx = Math.max(14, Math.round(stepPx));
    const mod = tilePx * 5;
    const ox = ((camera.x % mod) + mod) % mod;
    const oy = ((camera.y % mod) + mod) % mod;

    ctx.save();
    ctx.translate(ox, oy);
    ctx.fillStyle = pattern;
    ctx.fillRect(-ox, -oy, width + mod, height + mod);
    ctx.restore();
  }

  // Subtle origin crosshair at scene (0, 0) when visible in viewport
  if (camera.x >= -16 && camera.x <= width + 16 && camera.y >= -16 && camera.y <= height + 16) {
    ctx.save();
    ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.16)' : 'rgba(15, 23, 42, 0.16)';
    ctx.lineWidth = 1;
    const arm = 7;
    const cx = Math.round(camera.x) + 0.5;
    const cy = Math.round(camera.y) + 0.5;
    ctx.beginPath();
    ctx.moveTo(cx - arm, cy);
    ctx.lineTo(cx + arm, cy);
    ctx.moveTo(cx, cy - arm);
    ctx.lineTo(cx, cy + arm);
    ctx.stroke();
    ctx.restore();
  }
}
