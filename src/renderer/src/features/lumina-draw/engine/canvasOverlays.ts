import { GRID_SIZE } from '../constants/defaults';
import { getEffectiveGroupId, getGroupMembers } from '../geometry/align';
import { getShapeQuickPorts, isBindableForQuickLink } from '../geometry/arrows';
import { getElementBounds, getSelectionBounds, getSelectionHandles } from '../geometry/math';
import type { AlignmentGuide, Bounds, Camera, DrawElement, GridStyleMode, LaserPoint, Point } from '../types/draw';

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

export function renderAlignmentGuides(
  ctx: CanvasRenderingContext2D,
  guides: AlignmentGuide[],
  zoom: number
) {
  if (guides.length === 0) return;
  ctx.save();
  const tick = 4 / zoom;

  for (const g of guides) {
    const isSpacing = g.kind === 'spacing';
    ctx.strokeStyle = isSpacing ? '#0ea5e9' : '#ef4444';
    ctx.lineWidth = (isSpacing ? 1.25 : 1.15) / zoom;
    ctx.setLineDash(isSpacing ? [] : [4 / zoom, 3 / zoom]);

    ctx.beginPath();
    if (g.orientation === 'vertical') {
      ctx.moveTo(g.pos, g.start);
      ctx.lineTo(g.pos, g.end);
      ctx.moveTo(g.pos - tick, g.start);
      ctx.lineTo(g.pos + tick, g.start);
      ctx.moveTo(g.pos - tick, g.end);
      ctx.lineTo(g.pos + tick, g.end);
    } else {
      ctx.moveTo(g.start, g.pos);
      ctx.lineTo(g.end, g.pos);
      ctx.moveTo(g.start, g.pos - tick);
      ctx.lineTo(g.start, g.pos + tick);
      ctx.moveTo(g.end, g.pos - tick);
      ctx.lineTo(g.end, g.pos + tick);
    }
    ctx.stroke();

    if (isSpacing && g.label) {
      const mx = g.orientation === 'horizontal' ? (g.start + g.end) / 2 : g.pos;
      const my = g.orientation === 'vertical' ? (g.start + g.end) / 2 : g.pos;
      ctx.save();
      ctx.setLineDash([]);
      ctx.font = `600 ${10 / zoom}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      const m = ctx.measureText(g.label);
      const pw = m.width + 8 / zoom;
      const ph = 14 / zoom;
      ctx.fillStyle = '#0284c7';
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(mx - pw / 2, my - ph / 2, pw, ph, 3 / zoom);
      } else {
        ctx.rect(mx - pw / 2, my - ph / 2, pw, ph);
      }
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(g.label, mx, my);
      ctx.restore();
    }
  }
  ctx.restore();
}

/** Trace an element's actual geometric silhouette (ellipse, diamond, rounded rect, or connector) without a generic box frame. */
function traceElementContour(ctx: CanvasRenderingContext2D, el: DrawElement, inflate = 0) {
  const b = getElementBounds(el);
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;

  if (el.type === 'ellipse') {
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(2, b.width / 2 + inflate), Math.max(2, b.height / 2 + inflate), 0, 0, Math.PI * 2);
    return;
  }

  if (el.type === 'diamond') {
    const rx = b.width / 2 + inflate;
    const ry = b.height / 2 + inflate;
    ctx.beginPath();
    ctx.moveTo(cx, cy - ry);
    ctx.lineTo(cx + rx, cy);
    ctx.lineTo(cx, cy + ry);
    ctx.lineTo(cx - rx, cy);
    ctx.closePath();
    return;
  }

  if ((el.type === 'arrow' || el.type === 'line') && el.points && el.points.length >= 2) {
    const p0 = { x: el.x + el.points[0].x, y: el.y + el.points[0].y };
    const pLast = { x: el.x + el.points[el.points.length - 1].x, y: el.y + el.points[el.points.length - 1].y };
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    if (el.curvePoint && !el.elbowed) {
      ctx.quadraticCurveTo(el.x + el.curvePoint.x, el.y + el.curvePoint.y, pLast.x, pLast.y);
    } else {
      for (let i = 1; i < el.points.length; i += 1) {
        ctx.lineTo(el.x + el.points[i].x, el.y + el.points[i].y);
      }
    }
    return;
  }

  const rx =
    el.type === 'frame'
      ? 12
      : el.type === 'card'
        ? 10
        : el.type === 'sticky'
          ? 6
          : el.roundness === 'round'
            ? Math.min(18, Math.min(b.width, b.height) * 0.2)
            : 3;

  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(
      b.x - inflate,
      b.y - inflate,
      b.width + inflate * 2,
      b.height + inflate * 2,
      rx + inflate * 0.5
    );
  } else {
    ctx.rect(b.x - inflate, b.y - inflate, b.width + inflate * 2, b.height + inflate * 2);
  }
}

function renderHoverHighlight(
  ctx: CanvasRenderingContext2D,
  hoveredElement: DrawElement,
  allElements: DrawElement[],
  editingGroupId: string | null,
  zoom: number,
  isDark: boolean
) {
  const effGroup = getEffectiveGroupId(hoveredElement, editingGroupId);
  const targets = effGroup ? getGroupMembers(allElements, effGroup) : [hoveredElement];

  ctx.save();
  const hoverStroke = effGroup
    ? isDark
      ? 'rgba(167, 139, 250, 0.55)'
      : 'rgba(124, 58, 237, 0.45)'
    : isDark
      ? 'rgba(96, 165, 250, 0.5)'
      : 'rgba(37, 99, 235, 0.42)';
  const hoverGlow = effGroup
    ? isDark
      ? 'rgba(167, 139, 250, 0.14)'
      : 'rgba(124, 58, 237, 0.1)'
    : isDark
      ? 'rgba(96, 165, 250, 0.14)'
      : 'rgba(37, 99, 235, 0.09)';

  for (const el of targets) {
    const b = getElementBounds(el);
    const center = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    const isLinear = el.type === 'arrow' || el.type === 'line' || el.type === 'freedraw';
    ctx.save();
    if (el.angle && !isLinear) {
      ctx.translate(center.x, center.y);
      ctx.rotate(el.angle);
      ctx.translate(-center.x, -center.y);
    }
    traceElementContour(ctx, el, isLinear ? 0 : 2.5 / zoom);
    ctx.strokeStyle = hoverGlow;
    ctx.lineWidth = (isLinear ? Math.max(6, el.strokeWidth + 4) : 5) / zoom;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();

    ctx.strokeStyle = hoverStroke;
    ctx.lineWidth = 1.25 / zoom;
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

function renderTransformHud(
  ctx: CanvasRenderingContext2D,
  hud: { text: string; x: number; y: number },
  zoom: number,
  isDark: boolean
) {
  ctx.save();
  ctx.font = `500 ${11 / zoom}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  const metrics = ctx.measureText(hud.text);
  const padX = 7 / zoom;
  const padY = 4 / zoom;
  const w = metrics.width + padX * 2;
  const h = 16 / zoom + padY;
  const rx = hud.x - w / 2;
  const ry = hud.y + 10 / zoom;

  ctx.fillStyle = isDark ? 'rgba(15, 23, 42, 0.94)' : 'rgba(15, 23, 42, 0.9)';
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(rx, ry, w, h, 4 / zoom);
  } else {
    ctx.rect(rx, ry, w, h);
  }
  ctx.fill();

  ctx.fillStyle = '#f8fafc';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillText(hud.text, hud.x, ry + h / 2);
  ctx.restore();
}

export function renderSelectionAndGuides(
  ctx: CanvasRenderingContext2D,
  selectedElements: DrawElement[],
  marqueeBox: Bounds | null,
  snapBindTarget: DrawElement | null,
  alignmentGuides: AlignmentGuide[],
  zoom: number,
  isDark: boolean,
  hoveredElement?: DrawElement | null,
  snapBindPoint?: Point | null,
  transformHud?: { text: string; x: number; y: number } | null,
  allElements: DrawElement[] = [],
  editingGroupId: string | null = null,
  groupNames?: Record<string, string>,
  isInteracting = false,
  hoveredQuickPort?: { elementId: string; portId: 'n' | 'e' | 's' | 'w' } | null
) {
  renderAlignmentGuides(ctx, alignmentGuides, zoom);

  // Subtle dashed boundary ONLY when drilled inside a group (`editingGroupId`)
  if (editingGroupId && allElements.length > 0) {
    const members = getGroupMembers(allElements, editingGroupId);
    const gBounds = getSelectionBounds(members);
    if (gBounds) {
      const gPad = 12 / zoom;
      ctx.save();
      ctx.strokeStyle = isDark ? 'rgba(167, 139, 250, 0.45)' : 'rgba(124, 58, 237, 0.36)';
      ctx.fillStyle = isDark ? 'rgba(139, 92, 246, 0.035)' : 'rgba(124, 58, 237, 0.025)';
      ctx.lineWidth = 1.1 / zoom;
      ctx.setLineDash([5 / zoom, 4 / zoom]);
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(
          gBounds.x - gPad,
          gBounds.y - gPad,
          gBounds.width + gPad * 2,
          gBounds.height + gPad * 2,
          8 / zoom
        );
      } else {
        ctx.rect(
          gBounds.x - gPad,
          gBounds.y - gPad,
          gBounds.width + gPad * 2,
          gBounds.height + gPad * 2
        );
      }
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);

      const label = `Editing ${groupNames?.[editingGroupId] || 'Group'} · Esc to exit`;
      ctx.font = `600 ${10 / zoom}px "Plus Jakarta Sans", system-ui, sans-serif`;
      const m = ctx.measureText(label);
      const tagW = m.width + 10 / zoom;
      const tagH = 16 / zoom;
      const tagX = gBounds.x - gPad;
      const tagY = gBounds.y - gPad - tagH - 4 / zoom;
      ctx.fillStyle = isDark ? 'rgba(91, 33, 182, 0.9)' : 'rgba(124, 58, 237, 0.9)';
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(tagX, tagY, tagW, tagH, 4 / zoom);
      } else {
        ctx.rect(tagX, tagY, tagW, tagH);
      }
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillText(label, tagX + 5 / zoom, tagY + tagH / 2);
      ctx.restore();
    }
  }

  if (hoveredElement && !isInteracting) {
    renderHoverHighlight(ctx, hoveredElement, allElements, editingGroupId, zoom, isDark);
  }

  const anyLocked = selectedElements.some((el) => el.isLocked);
  const accent = anyLocked ? (isDark ? '#94a3b8' : '#64748b') : isDark ? '#60a5fa' : '#2563eb';
  const fillBg = isDark ? '#16181f' : '#ffffff';

  // Smooth shape-conforming magnetic bind highlight + 4 visible anchor ports (no boxy frame!)
  if (snapBindTarget) {
    const b = getElementBounds(snapBindTarget);
    const center = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    ctx.save();
    if (snapBindTarget.angle) {
      ctx.translate(center.x, center.y);
      ctx.rotate(snapBindTarget.angle);
      ctx.translate(-center.x, -center.y);
    }
    traceElementContour(ctx, snapBindTarget, 4 / zoom);
    ctx.fillStyle = isDark ? 'rgba(96, 165, 250, 0.11)' : 'rgba(37, 99, 235, 0.08)';
    ctx.fill();
    ctx.strokeStyle = isDark ? 'rgba(96, 165, 250, 0.85)' : 'rgba(37, 99, 235, 0.85)';
    ctx.lineWidth = 1.75 / zoom;
    ctx.stroke();
    ctx.restore();

    // Render subtle cardinal magnetic anchor dots on the target shape
    const targetPorts = getShapeQuickPorts(snapBindTarget, 0, 6);
    ctx.save();
    for (const port of targetPorts) {
      const isSnapped =
        snapBindPoint &&
        Math.hypot(snapBindPoint.x - port.perimeterX, snapBindPoint.y - port.perimeterY) < 4 / zoom;
      if (isSnapped) continue;
      ctx.beginPath();
      ctx.arc(port.perimeterX, port.perimeterY, 3.6 / zoom, 0, Math.PI * 2);
      ctx.fillStyle = fillBg;
      ctx.fill();
      ctx.strokeStyle = isDark ? 'rgba(96, 165, 250, 0.7)' : 'rgba(37, 99, 235, 0.65)';
      ctx.lineWidth = 1.3 / zoom;
      ctx.stroke();
    }
    ctx.restore();
  }

  if (snapBindPoint) {
    ctx.save();
    // Outer soft magnetic pulse ring
    ctx.beginPath();
    ctx.arc(snapBindPoint.x, snapBindPoint.y, 9.5 / zoom, 0, Math.PI * 2);
    ctx.fillStyle = isDark ? 'rgba(96, 165, 250, 0.24)' : 'rgba(37, 99, 235, 0.2)';
    ctx.fill();
    // Crisp center dot
    ctx.beginPath();
    ctx.arc(snapBindPoint.x, snapBindPoint.y, 4.8 / zoom, 0, Math.PI * 2);
    ctx.fillStyle = isDark ? '#60a5fa' : '#2563eb';
    ctx.fill();
    ctx.lineWidth = 1.8 / zoom;
    ctx.strokeStyle = fillBg;
    ctx.stroke();
    ctx.restore();
  }

  if (marqueeBox) {
    ctx.save();
    ctx.fillStyle = isDark ? 'rgba(96, 165, 250, 0.11)' : 'rgba(37, 99, 235, 0.07)';
    ctx.strokeStyle = isDark ? 'rgba(96, 165, 250, 0.65)' : 'rgba(37, 99, 235, 0.55)';
    ctx.lineWidth = 1.1 / zoom;
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(marqueeBox.x, marqueeBox.y, marqueeBox.width, marqueeBox.height, 4 / zoom);
    } else {
      ctx.rect(marqueeBox.x, marqueeBox.y, marqueeBox.width, marqueeBox.height);
    }
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Smooth, frame-free selection visuals!
  // During active drag/move/resize, hide chrome handles so shapes glide cleanly without box frames.
  if (selectedElements.length > 0 && !isInteracting) {
    const single = selectedElements.length === 1 ? selectedElements[0] : null;
    const bounds = single ? getElementBounds(single) : getSelectionBounds(selectedElements);
    const isSingleConnector =
      single &&
      (single.type === 'arrow' || single.type === 'line') &&
      (single.points?.length ?? 0) >= 2;

    // Shape-hugging luminous contour on each selected element (zero outer rectangular frame!)
    ctx.save();
    const selGlow = anyLocked
      ? isDark
        ? 'rgba(148, 163, 184, 0.18)'
        : 'rgba(100, 116, 139, 0.14)'
      : isDark
        ? 'rgba(96, 165, 250, 0.22)'
        : 'rgba(37, 99, 235, 0.15)';
    const selEdge = anyLocked
      ? isDark
        ? 'rgba(148, 163, 184, 0.7)'
        : 'rgba(100, 116, 139, 0.65)'
      : isDark
        ? 'rgba(96, 165, 250, 0.85)'
        : 'rgba(37, 99, 235, 0.78)';

    for (const el of selectedElements) {
      const eb = getElementBounds(el);
      const ec = { x: eb.x + eb.width / 2, y: eb.y + eb.height / 2 };
      const isLinear = el.type === 'arrow' || el.type === 'line' || el.type === 'freedraw';
      ctx.save();
      if (el.angle && !isLinear) {
        ctx.translate(ec.x, ec.y);
        ctx.rotate(el.angle);
        ctx.translate(-ec.x, -ec.y);
      }
      traceElementContour(ctx, el, isLinear ? 0 : 1.5 / zoom);
      ctx.strokeStyle = selGlow;
      ctx.lineWidth = (isLinear ? Math.max(7, el.strokeWidth + 5) : 5.5) / zoom;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();

      if (!isLinear) {
        ctx.strokeStyle = selEdge;
        ctx.lineWidth = 1.25 / zoom;
        if (el.isLocked) ctx.setLineDash([4 / zoom, 3 / zoom]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
    }
    ctx.restore();

    if (bounds && !anyLocked) {
      const angle = single ? single.angle : 0;
      const handles = getSelectionHandles(bounds, zoom, angle, isSingleConnector ? single : null);

      ctx.save();
      const dotR = 4.2 / zoom;
      for (const h of handles) {
        // Only show sleek corner handles (nw, ne, se, sw), rotate knob on single shape, and connector handles.
        // Edge handles (n, e, s, w) remain active for cursor hover/drag without adding visual clutter!
        if (!isSingleConnector && (h.id === 'n' || h.id === 'e' || h.id === 's' || h.id === 'w')) {
          continue;
        }
        if (h.id === 'rotate' && !single) continue;

        if (h.id === 'start' || h.id === 'end' || h.id === 'curve') {
          const isBoundEnd =
            single &&
            ((h.id === 'start' && Boolean(single.startBinding)) ||
              (h.id === 'end' && Boolean(single.endBinding)));
          ctx.beginPath();
          const radius = h.id === 'curve' ? 4 / zoom : 5 / zoom;
          ctx.arc(h.x, h.y, radius, 0, Math.PI * 2);
          ctx.fillStyle =
            h.id === 'start' || h.id === 'end'
              ? isBoundEnd
                ? accent
                : fillBg
              : '#f59e0b';
          ctx.fill();
          ctx.strokeStyle = h.id === 'curve' ? '#b45309' : accent;
          ctx.lineWidth = 1.5 / zoom;
          ctx.stroke();
        } else if (h.id === 'rotate') {
          // Floating clean circular rotation knob (no stiff connecting stem)
          ctx.beginPath();
          ctx.arc(h.x, h.y, 4.4 / zoom, 0, Math.PI * 2);
          ctx.fillStyle = fillBg;
          ctx.fill();
          ctx.strokeStyle = accent;
          ctx.lineWidth = 1.4 / zoom;
          ctx.stroke();
          // Tiny inner dot
          ctx.beginPath();
          ctx.arc(h.x, h.y, 1.3 / zoom, 0, Math.PI * 2);
          ctx.fillStyle = accent;
          ctx.fill();
        } else {
          // Sleek soft circular corner resize handles (replaces boxy square handles)
          ctx.beginPath();
          ctx.arc(h.x, h.y, dotR, 0, Math.PI * 2);
          ctx.fillStyle = fillBg;
          ctx.fill();
          ctx.strokeStyle = accent;
          ctx.lineWidth = 1.5 / zoom;
          ctx.stroke();
        }
      }

      // Draw 4 floating magnetic Quick-Connect ports (N, E, S, W) around a single selected bindable shape!
      // Dragging from any port immediately links to another shape with zero tool switching.
      if (single && isBindableForQuickLink(single)) {
        const quickPorts = getShapeQuickPorts(single, 14 / zoom, 6);
        for (const port of quickPorts) {
          const isHovered =
            hoveredQuickPort?.elementId === single.id && hoveredQuickPort?.portId === port.id;
          const r = (isHovered ? 5.8 : 3.8) / zoom;

          if (isHovered) {
            ctx.beginPath();
            ctx.arc(port.x, port.y, 9.5 / zoom, 0, Math.PI * 2);
            ctx.fillStyle = isDark ? 'rgba(96, 165, 250, 0.24)' : 'rgba(37, 99, 235, 0.18)';
            ctx.fill();
          }

          ctx.beginPath();
          ctx.arc(port.x, port.y, r, 0, Math.PI * 2);
          ctx.fillStyle = isHovered
            ? accent
            : isDark
              ? 'rgba(96, 165, 250, 0.28)'
              : 'rgba(37, 99, 235, 0.22)';
          ctx.fill();
          ctx.strokeStyle = isHovered
            ? fillBg
            : isDark
              ? 'rgba(96, 165, 250, 0.72)'
              : 'rgba(37, 99, 235, 0.65)';
          ctx.lineWidth = (isHovered ? 1.6 : 1.15) / zoom;
          ctx.stroke();
        }
      }

      ctx.restore();
    }
  }

  if (transformHud) {
    renderTransformHud(ctx, transformHud, zoom, isDark);
  }
}

export function renderLaserTrail(
  ctx: CanvasRenderingContext2D,
  points: LaserPoint[],
  now: number,
  zoom: number
) {
  if (points.length < 2) return;
  const maxAge = 650;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let i = 1; i < points.length; i += 1) {
    const p0 = points[i - 1];
    const p1 = points[i];
    const age = now - p1.createdAt;
    if (age > maxAge) continue;
    const life = 1 - age / maxAge;

    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.strokeStyle = `rgba(239, 68, 68, ${life * 0.9})`;
    ctx.lineWidth = (2 + 4 * life) / zoom;
    ctx.stroke();
  }

  const head = points[points.length - 1];
  const headAge = now - head.createdAt;
  if (headAge < maxAge) {
    const life = 1 - headAge / maxAge;
    ctx.beginPath();
    ctx.arc(head.x, head.y, (4.5 * life) / zoom, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(248, 113, 113, ${life})`;
    ctx.fill();
  }

  ctx.restore();
}
