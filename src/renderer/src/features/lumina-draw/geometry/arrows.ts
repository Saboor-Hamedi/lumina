import type { BindingRef, Bounds, DrawElement, Point } from '../types/draw';
import {
  avoidObstaclesInElbowPath,
  routeElbowPoints,
  type ConnectorRoutingHints,
} from './elbowRouting';
import { isPointInsideShape } from './hitTest';
import { getVariantPolygon } from './shapeVariants';
import { clamp, evalQuadratic, getElementBounds, getElementCenter, hitTestElement, rotatePoint } from './math';

export type { ConnectorRoutingHints };

const BINDABLE_TYPES = new Set<DrawElement['type']>([
  'rectangle',
  'diamond',
  'ellipse',
  'sticky',
  'card',
  'table',
  'frame',
  'text',
  'image',
]);

export type AnchorPortId = 'n' | 'e' | 's' | 'w';

export interface QuickPortPosition {
  id: AnchorPortId;
  x: number;
  y: number;
  perimeterX: number;
  perimeterY: number;
  focus: number;
  normal: Point;
}

const QUICK_LINK_TYPES = new Set<DrawElement['type']>([
  'rectangle',
  'diamond',
  'ellipse',
  'sticky',
  'card',
  'table',
  'text',
  'image',
]);

export function isBindableForQuickLink(el: DrawElement): boolean {
  return QUICK_LINK_TYPES.has(el.type) && !el.isHidden && !el.isLocked;
}

/**
 * Compute the 4 cardinal anchor ports (N, E, S, W) for a shape in scene coordinates.
 * `handleOffset` pushes the interactive dot slightly outside the perimeter for effortless quick-linking.
 */
export function getShapeQuickPorts(
  el: DrawElement,
  handleOffset = 0,
  gap = 6
): QuickPortPosition[] {
  const b = getElementBounds(el);
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  const rx = b.width / 2;
  const ry = b.height / 2;

  const specs: { id: AnchorPortId; dx: number; dy: number; focus: number; nx: number; ny: number }[] = [
    { id: 'n', dx: 0, dy: -1, focus: -Math.PI / 2, nx: 0, ny: -1 },
    { id: 'e', dx: 1, dy: 0, focus: 0, nx: 1, ny: 0 },
    { id: 's', dx: 0, dy: 1, focus: Math.PI / 2, nx: 0, ny: 1 },
    { id: 'w', dx: -1, dy: 0, focus: Math.PI, nx: -1, ny: 0 },
  ];

  return specs.map((s) => {
    if (getVariantPolygon(el.shapeVariant)) {
      const center = { x: cx, y: cy };
      const toward = rotatePoint({ x: cx + s.dx * Math.max(1, rx), y: cy + s.dy * Math.max(1, ry) }, center, el.angle);
      const perimeter = getPerimeterPoint(el, toward, gap, s.focus);
      const normalEnd = rotatePoint({ x: cx + s.nx, y: cy + s.ny }, center, el.angle);
      const normal = { x: normalEnd.x - cx, y: normalEnd.y - cy };
      return { id: s.id, x: perimeter.x + normal.x * handleOffset, y: perimeter.y + normal.y * handleOffset,
        perimeterX: perimeter.x, perimeterY: perimeter.y, focus: s.focus, normal };
    }
    const localPerim = {
      x: cx + s.dx * (rx + gap),
      y: cy + s.dy * (ry + gap),
    };
    const localHandle = {
      x: cx + s.dx * (rx + gap + handleOffset),
      y: cy + s.dy * (ry + gap + handleOffset),
    };
    const perim = rotatePoint(localPerim, { x: cx, y: cy }, el.angle);
    const handle = rotatePoint(localHandle, { x: cx, y: cy }, el.angle);
    const rotNorm = rotatePoint({ x: cx + s.nx, y: cy + s.ny }, { x: cx, y: cy }, el.angle);
    return {
      id: s.id,
      x: handle.x,
      y: handle.y,
      perimeterX: perim.x,
      perimeterY: perim.y,
      focus: s.focus,
      normal: { x: rotNorm.x - cx, y: rotNorm.y - cy },
    };
  });
}

/**
 * Smoothly snap a pointer near a shape's cardinal port (N/E/S/W) for clean, magnetic diagram linking.
 * Falls back to null if the pointer is deeper inside the shape so dynamic perimeter tracking takes over.
 */
export function findMagneticPortSnap(
  scenePt: Point,
  el: DrawElement,
  zoom = 1,
  gap = 6
): QuickPortPosition | null {
  const ports = getShapeQuickPorts(el, 0, gap);
  const threshold = 22 / Math.max(0.25, zoom);
  let best: QuickPortPosition | null = null;
  let bestDist = threshold;
  for (const port of ports) {
    const d = Math.hypot(scenePt.x - port.perimeterX, scenePt.y - port.perimeterY);
    if (d <= bestDist) {
      bestDist = d;
      best = port;
    }
  }
  return best;
}

export function findBindTarget(
  scenePt: Point,
  elements: DrawElement[],
  excludeIds: Set<string>,
  maxGap = 18
): { element: DrawElement; binding: BindingRef } | null {
  // Pass 1: prefer top-most direct border/text/filled hit within maxGap
  for (let i = elements.length - 1; i >= 0; i -= 1) {
    const el = elements[i];
    if (excludeIds.has(el.id) || !BINDABLE_TYPES.has(el.type)) continue;
    if (hitTestElement(el, scenePt, maxGap * 0.6)) {
      const center = getElementCenter(el);
      const b = getElementBounds(el);
      const focus = Math.atan2((scenePt.y - center.y) / Math.max(1, b.height), (scenePt.x - center.x) / Math.max(1, b.width));
      return {
        element: el,
        binding: { elementId: el.id, focus, gap: 6 },
      };
    }
  }

  // Pass 2: allow binding anywhere inside transparent shapes (smallest container wins)
  let bestEl: DrawElement | null = null;
  let bestArea = Infinity;
  for (let i = elements.length - 1; i >= 0; i -= 1) {
    const el = elements[i];
    if (excludeIds.has(el.id) || !BINDABLE_TYPES.has(el.type)) continue;
    if (isPointInsideShape(el, scenePt, maxGap)) {
      const area = Math.max(1, el.width) * Math.max(1, el.height);
      if (area < bestArea) {
        bestArea = area;
        bestEl = el;
      }
    }
  }

  if (!bestEl) return null;
  const center = getElementCenter(bestEl);
  const b = getElementBounds(bestEl);
  const focus = Math.atan2((scenePt.y - center.y) / Math.max(1, b.height), (scenePt.x - center.x) / Math.max(1, b.width));
  return {
    element: bestEl,
    binding: { elementId: bestEl.id, focus, gap: 6 },
  };
}

/** Compute where an arrow pointing toward `towardPt` cleanly meets `el`'s boundary. */
export function getPerimeterPoint(
  el: DrawElement,
  towardPt: Point,
  gap = 6,
  fallbackFocus = 0
): Point {
  const b = getElementBounds(el);
  const center = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  const localToward = rotatePoint(towardPt, center, -el.angle);
  let dx = localToward.x - center.x;
  let dy = localToward.y - center.y;

  const rx = b.width / 2 + gap;
  const ry = b.height / 2 + gap;

  if (Math.hypot(dx, dy) < 1e-3) {
    dx = Math.cos(fallbackFocus) * Math.max(1, rx);
    dy = Math.sin(fallbackFocus) * Math.max(1, ry);
    if (Math.hypot(dx, dy) < 1e-3) dx = rx;
  }

  let localAnchor: Point;

  const polygon = getVariantPolygon(el.shapeVariant);
  if (polygon) {
    const vx = dx / Math.max(1, b.width + gap * 2);
    const vy = dy / Math.max(1, b.height + gap * 2);
    let distance = Infinity;
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i];
      const next = polygon[(i + 1) % polygon.length];
      const sx = next[0] - a[0];
      const sy = next[1] - a[1];
      const cross = vx * sy - vy * sx;
      if (Math.abs(cross) < 1e-8) continue;
      const qx = a[0] - 0.5;
      const qy = a[1] - 0.5;
      const t = (qx * sy - qy * sx) / cross;
      const u = (qx * vy - qy * vx) / cross;
      if (t >= 0 && u >= 0 && u <= 1) distance = Math.min(distance, t);
    }
    const t = Number.isFinite(distance) ? distance : 1;
    localAnchor = { x: center.x + dx * t, y: center.y + dy * t };
  } else if (el.type === 'ellipse') {
    const angle = Math.atan2(dy / Math.max(1, ry), dx / Math.max(1, rx));
    localAnchor = {
      x: center.x + rx * Math.cos(angle),
      y: center.y + ry * Math.sin(angle),
    };
  } else if (el.type === 'diamond') {
    const denom = Math.abs(dx) / Math.max(1, rx) + Math.abs(dy) / Math.max(1, ry);
    const scale = denom > 0 ? 1 / denom : 1;
    localAnchor = {
      x: center.x + dx * scale,
      y: center.y + dy * scale,
    };
  } else {
    const scaleX = rx / Math.max(1e-4, Math.abs(dx));
    const scaleY = ry / Math.max(1e-4, Math.abs(dy));
    const scale = Math.min(scaleX, scaleY);
    localAnchor = {
      x: center.x + dx * scale,
      y: center.y + dy * scale,
    };
  }

  return rotatePoint(localAnchor, center, el.angle);
}

/** Determine the cardinal outward normal (left/right/top/bottom) of `anchorPt` on `el`. */
export function getShapeAnchorNormal(el: DrawElement, anchorPt: Point): Point {
  const b = getElementBounds(el);
  const center = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  const local = rotatePoint(anchorPt, center, -el.angle);
  const nx = (local.x - center.x) / Math.max(1, b.width / 2);
  const ny = (local.y - center.y) / Math.max(1, b.height / 2);
  const localNormal =
    Math.abs(nx) >= Math.abs(ny)
      ? { x: nx >= 0 ? 1 : -1, y: 0 }
      : { x: 0, y: ny >= 0 ? 1 : -1 };
  const rotated = rotatePoint({ x: center.x + localNormal.x, y: center.y + localNormal.y }, center, el.angle);
  const rx = rotated.x - center.x;
  const ry = rotated.y - center.y;
  return Math.abs(rx) >= Math.abs(ry)
    ? { x: rx >= 0 ? 1 : -1, y: 0 }
    : { x: 0, y: ry >= 0 ? 1 : -1 };
}

export function buildConnectorPoints(
  startAbs: Point,
  endAbs: Point,
  elbowed: boolean,
  hints?: ConnectorRoutingHints
): {
  x: number;
  y: number;
  points: Point[];
} {
  const dx = endAbs.x - startAbs.x;
  const dy = endAbs.y - startAbs.y;

  if (!elbowed) {
    return {
      x: startAbs.x,
      y: startAbs.y,
      points: [
        { x: 0, y: 0 },
        { x: dx, y: dy },
      ],
    };
  }

  const basePts = routeElbowPoints(dx, dy, hints);
  const routedPts =
    hints?.obstacles && hints.obstacles.length > 0
      ? avoidObstaclesInElbowPath(startAbs, endAbs, basePts, hints.obstacles)
      : basePts;

  return {
    x: startAbs.x,
    y: startAbs.y,
    points: routedPts,
  };
}

/** Map a quadratic curve control point cleanly into chord-local (along, perp) space across endpoint moves. */
export function projectCurvePointAcrossChord(
  oldCurveRel: Point,
  oldOrigin: Point,
  currStart: Point,
  currEnd: Point,
  nextStart: Point,
  nextEnd: Point
): Point {
  const oldDx = currEnd.x - currStart.x;
  const oldDy = currEnd.y - currStart.y;
  const oldLen = Math.hypot(oldDx, oldDy);

  const newDx = nextEnd.x - nextStart.x;
  const newDy = nextEnd.y - nextStart.y;
  const newLen = Math.hypot(newDx, newDy);

  if (oldLen < 4 || newLen < 4) {
    const oldMidX = (currStart.x + currEnd.x) / 2;
    const oldMidY = (currStart.y + currEnd.y) / 2;
    const newMidX = (nextStart.x + nextEnd.x) / 2;
    const newMidY = (nextStart.y + nextEnd.y) / 2;
    return {
      x: newMidX + (oldOrigin.x + oldCurveRel.x - oldMidX) - nextStart.x,
      y: newMidY + (oldOrigin.y + oldCurveRel.y - oldMidY) - nextStart.y,
    };
  }

  const ux = oldDx / oldLen;
  const uy = oldDy / oldLen;
  const nx = -uy;
  const ny = ux;

  const relX = oldOrigin.x + oldCurveRel.x - currStart.x;
  const relY = oldOrigin.y + oldCurveRel.y - currStart.y;

  const alongRatio = clamp((relX * ux + relY * uy) / oldLen, -1.5, 2.5);
  const perpRatio = clamp((relX * nx + relY * ny) / oldLen, -2.5, 2.5);

  const nux = newDx / newLen;
  const nuy = newDy / newLen;
  const nnx = -nuy;
  const nny = nux;

  return {
    x: nux * (alongRatio * newLen) + nnx * (perpRatio * newLen),
    y: nuy * (alongRatio * newLen) + nny * (perpRatio * newLen),
  };
}

/** Re-anchor bound arrows/lines cleanly while preserving chord-relative curves and face-aware elbows. */
export function syncBoundConnectors(elements: DrawElement[], changedIds: Set<string>): DrawElement[] {
  if (changedIds.size === 0) return elements;
  const byId = new Map(elements.map((el) => [el.id, el]));

  return elements.map((el) => {
    if ((el.type !== 'arrow' && el.type !== 'line') || !el.points || el.points.length < 2) {
      return el;
    }

    const startTarget = el.startBinding ? byId.get(el.startBinding.elementId) : undefined;
    const endTarget = el.endBinding ? byId.get(el.endBinding.elementId) : undefined;
    const touchesStart = Boolean(startTarget && changedIds.has(startTarget.id));
    const touchesEnd = Boolean(endTarget && changedIds.has(endTarget.id));

    if (!touchesStart && !touchesEnd) return el;

    const currStart: Point = { x: el.x + el.points[0].x, y: el.y + el.points[0].y };
    const currEnd: Point = {
      x: el.x + el.points[el.points.length - 1].x,
      y: el.y + el.points[el.points.length - 1].y,
    };

    const refForStart = endTarget ? getElementCenter(endTarget) : currEnd;
    const refForEnd = startTarget ? getElementCenter(startTarget) : currStart;

    const nextStart = startTarget
      ? getPerimeterPoint(startTarget, refForStart, el.startBinding?.gap ?? 6, el.startBinding?.focus ?? 0)
      : currStart;
    const nextEnd = endTarget
      ? getPerimeterPoint(endTarget, refForEnd, el.endBinding?.gap ?? 6, el.endBinding?.focus ?? Math.PI)
      : currEnd;

    let nextCurve = el.curvePoint ?? null;
    if (nextCurve && !el.elbowed) {
      nextCurve = projectCurvePointAcrossChord(
        nextCurve,
        { x: el.x, y: el.y },
        currStart,
        currEnd,
        nextStart,
        nextEnd
      );
    }

    const obstacles: Bounds[] | undefined = el.elbowed
      ? elements
          .filter(
            (cand) =>
              !cand.isHidden &&
              cand.id !== el.id &&
              cand.id !== startTarget?.id &&
              cand.id !== endTarget?.id &&
              cand.type !== 'arrow' &&
              cand.type !== 'line' &&
              cand.type !== 'freedraw' &&
              cand.type !== 'frame'
          )
          .map((cand) => getElementBounds(cand))
      : undefined;

    const routed = buildConnectorPoints(nextStart, nextEnd, Boolean(el.elbowed), {
      startNormal: startTarget ? getShapeAnchorNormal(startTarget, nextStart) : null,
      endNormal: endTarget ? getShapeAnchorNormal(endTarget, nextEnd) : null,
      prevPoints: el.points,
      obstacles,
    });

    // Keep stored dimensions in sync with the new path after a bound shape moves.
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const point of routed.points) {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }

    return {
      ...el,
      x: routed.x,
      y: routed.y,
      points: routed.points,
      width: Math.max(1, maxX - minX),
      height: Math.max(1, maxY - minY),
      curvePoint: nextCurve,
      updatedAt: Date.now(),
    };
  });
}

/** Return the visual midpoint where a label sits cleanly along a straight, curved, or elbowed connector. */
export function getConnectorLabelCenter(el: DrawElement): Point {
  const pts = el.points ?? [];
  if (pts.length === 0) return { x: el.x, y: el.y };
  if (pts.length === 1) return { x: el.x + pts[0].x, y: el.y + pts[0].y };

  const abs = pts.map((p) => ({ x: el.x + p.x, y: el.y + p.y }));
  if (el.curvePoint && !el.elbowed) {
    return evalQuadratic(
      abs[0],
      { x: el.x + el.curvePoint.x, y: el.y + el.curvePoint.y },
      abs[abs.length - 1],
      0.5
    );
  }

  let totalLen = 0;
  const segLens: number[] = [];
  for (let i = 0; i < abs.length - 1; i += 1) {
    const l = Math.hypot(abs[i + 1].x - abs[i].x, abs[i + 1].y - abs[i].y);
    segLens.push(l);
    totalLen += l;
  }
  if (totalLen < 1e-3) return abs[0];

  const half = totalLen / 2;
  let acc = 0;
  for (let i = 0; i < segLens.length; i += 1) {
    const l = segLens[i];
    if (acc + l >= half) {
      const t = (half - acc) / Math.max(1e-6, l);
      return {
        x: abs[i].x + (abs[i + 1].x - abs[i].x) * t,
        y: abs[i].y + (abs[i + 1].y - abs[i].y) * t,
      };
    }
    acc += l;
  }
  return abs[abs.length - 1];
}
