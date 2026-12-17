import type { BindingRef, Bounds, DrawElement, Point } from '../types/draw';
import { isPointInsideShape } from './hitTest';
import { clamp, evalQuadratic, getElementBounds, getElementCenter, hitTestElement, rotatePoint } from './math';

const BINDABLE_TYPES = new Set<DrawElement['type']>([
  'rectangle',
  'diamond',
  'ellipse',
  'sticky',
  'card',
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

export interface ConnectorRoutingHints {
  startNormal?: Point | null;
  endNormal?: Point | null;
  prevPoints?: Point[];
  /** Optional obstacle shape bounds (scene space) that elbow connectors should route around. */
  obstacles?: Bounds[];
}

const QUICK_LINK_TYPES = new Set<DrawElement['type']>([
  'rectangle',
  'diamond',
  'ellipse',
  'sticky',
  'card',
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

  if (el.type === 'ellipse') {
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

function simplifyOrthogonalPoints(raw: Point[]): Point[] {
  const out: Point[] = [];
  for (const pt of raw) {
    const prev = out[out.length - 1];
    if (prev && Math.hypot(pt.x - prev.x, pt.y - prev.y) < 0.5) continue;
    out.push(pt);
    while (out.length >= 3) {
      const a = out[out.length - 3];
      const b = out[out.length - 2];
      const c = out[out.length - 1];
      const sameX = Math.abs(a.x - b.x) < 0.5 && Math.abs(b.x - c.x) < 0.5;
      const sameY = Math.abs(a.y - b.y) < 0.5 && Math.abs(b.y - c.y) < 0.5;
      if (sameX || sameY) {
        out.splice(out.length - 2, 1);
      } else {
        break;
      }
    }
  }
  return out.length >= 2 ? out : raw.slice(0, 2);
}

function resolveAxisWithHysteresis(dx: number, dy: number, prevPoints?: Point[]): 'h' | 'v' {
  const diff = Math.abs(dx) - Math.abs(dy);
  if (Math.abs(diff) > 14 || !prevPoints || prevPoints.length < 3) {
    return Math.abs(dx) >= Math.abs(dy) ? 'h' : 'v';
  }
  const firstSegDx = Math.abs(prevPoints[1].x - prevPoints[0].x);
  const firstSegDy = Math.abs(prevPoints[1].y - prevPoints[0].y);
  return firstSegDx >= firstSegDy ? 'h' : 'v';
}

function routeElbowPoints(
  dx: number,
  dy: number,
  hints?: ConnectorRoutingHints
): Point[] {
  const stub = 24;
  const sNorm = hints?.startNormal;
  const eNorm = hints?.endNormal;

  if (!sNorm && !eNorm) {
    const axis = resolveAxisWithHysteresis(dx, dy, hints?.prevPoints);
    if (axis === 'h') {
      const midX = dx / 2;
      return simplifyOrthogonalPoints([
        { x: 0, y: 0 },
        { x: midX, y: 0 },
        { x: midX, y: dy },
        { x: dx, y: dy },
      ]);
    }
    const midY = dy / 2;
    return simplifyOrthogonalPoints([
      { x: 0, y: 0 },
      { x: 0, y: midY },
      { x: dx, y: midY },
      { x: dx, y: dy },
    ]);
  }

  const startDir = sNorm ?? (Math.abs(dx) >= Math.abs(dy) ? { x: dx >= 0 ? 1 : -1, y: 0 } : { x: 0, y: dy >= 0 ? 1 : -1 });
  const endDir = eNorm ?? { x: -startDir.x, y: -startDir.y };

  const startHoriz = Math.abs(startDir.x) >= Math.abs(startDir.y);
  const endHoriz = Math.abs(endDir.x) >= Math.abs(endDir.y);

  // Case 1: Both horizontal normals
  if (startHoriz && endHoriz) {
    const sx = startDir.x >= 0 ? 1 : -1;
    const ex = endDir.x >= 0 ? 1 : -1;
    if (sx !== ex) {
      // Facing each other cleanly with positive gap
      if (dx * sx >= 8) {
        const midX = dx / 2;
        return simplifyOrthogonalPoints([
          { x: 0, y: 0 },
          { x: midX, y: 0 },
          { x: midX, y: dy },
          { x: dx, y: dy },
        ]);
      }
      // Passed/overlapping horizontally: clean 5-segment detour around
      const outX = sx * stub;
      const inX = dx + ex * stub;
      const midY = Math.abs(dy) >= 48 ? dy / 2 : dy >= 0 ? -42 : 42;
      return simplifyOrthogonalPoints([
        { x: 0, y: 0 },
        { x: outX, y: 0 },
        { x: outX, y: midY },
        { x: inX, y: midY },
        { x: inX, y: dy },
        { x: dx, y: dy },
      ]);
    }
    // Same horizontal side (U-bend)
    const extremeX = sx > 0 ? Math.max(0, dx) + stub : Math.min(0, dx) - stub;
    return simplifyOrthogonalPoints([
      { x: 0, y: 0 },
      { x: extremeX, y: 0 },
      { x: extremeX, y: dy },
      { x: dx, y: dy },
    ]);
  }

  // Case 2: Both vertical normals
  if (!startHoriz && !endHoriz) {
    const sy = startDir.y >= 0 ? 1 : -1;
    const ey = endDir.y >= 0 ? 1 : -1;
    if (sy !== ey) {
      if (dy * sy >= 8) {
        const midY = dy / 2;
        return simplifyOrthogonalPoints([
          { x: 0, y: 0 },
          { x: 0, y: midY },
          { x: dx, y: midY },
          { x: dx, y: dy },
        ]);
      }
      const outY = sy * stub;
      const inY = dy + ey * stub;
      const midX = Math.abs(dx) >= 48 ? dx / 2 : dx >= 0 ? -42 : 42;
      return simplifyOrthogonalPoints([
        { x: 0, y: 0 },
        { x: 0, y: outY },
        { x: midX, y: outY },
        { x: midX, y: inY },
        { x: dx, y: inY },
        { x: dx, y: dy },
      ]);
    }
    const extremeY = sy > 0 ? Math.max(0, dy) + stub : Math.min(0, dy) - stub;
    return simplifyOrthogonalPoints([
      { x: 0, y: 0 },
      { x: 0, y: extremeY },
      { x: dx, y: extremeY },
      { x: dx, y: dy },
    ]);
  }

  // Case 3: Orthogonal exit & entry (L-bend when clear, 4-segment wrap otherwise)
  if (startHoriz && !endHoriz) {
    const sx = startDir.x >= 0 ? 1 : -1;
    const ey = endDir.y >= 0 ? 1 : -1;
    if (dx * sx >= 8 && (0 - dy) * ey <= -8) {
      return simplifyOrthogonalPoints([
        { x: 0, y: 0 },
        { x: dx, y: 0 },
        { x: dx, y: dy },
      ]);
    }
    const outX = dx * sx >= stub ? dx / 2 : sx * stub;
    const inY = dy + ey * stub;
    return simplifyOrthogonalPoints([
      { x: 0, y: 0 },
      { x: outX, y: 0 },
      { x: outX, y: inY },
      { x: dx, y: inY },
      { x: dx, y: dy },
    ]);
  }

  const sy = startDir.y >= 0 ? 1 : -1;
  const ex = endDir.x >= 0 ? 1 : -1;
  if (dy * sy >= 8 && (0 - dx) * ex <= -8) {
    return simplifyOrthogonalPoints([
      { x: 0, y: 0 },
      { x: 0, y: dy },
      { x: dx, y: dy },
    ]);
  }
  const outY = dy * sy >= stub ? dy / 2 : sy * stub;
  const inX = dx + ex * stub;
  return simplifyOrthogonalPoints([
    { x: 0, y: 0 },
    { x: 0, y: outY },
    { x: inX, y: outY },
    { x: inX, y: dy },
    { x: dx, y: dy },
  ]);
}

function orthogonalSegmentHitsBox(a: Point, b: Point, box: Bounds, pad = 12): boolean {
  const minX = box.x - pad;
  const maxX = box.x + box.width + pad;
  const minY = box.y - pad;
  const maxY = box.y + box.height + pad;

  const segMinX = Math.min(a.x, b.x);
  const segMaxX = Math.max(a.x, b.x);
  const segMinY = Math.min(a.y, b.y);
  const segMaxY = Math.max(a.y, b.y);

  return segMaxX > minX && segMinX < maxX && segMaxY > minY && segMinY < maxY;
}

function countPathObstacleHits(absPts: Point[], obstacles: Bounds[], pad = 12): number {
  let hits = 0;
  for (const box of obstacles) {
    for (let i = 0; i < absPts.length - 1; i += 1) {
      if (orthogonalSegmentHitsBox(absPts[i], absPts[i + 1], box, pad)) {
        hits += 1;
        break;
      }
    }
  }
  return hits;
}

function manhattanPathLength(pts: Point[]): number {
  let len = 0;
  for (let i = 0; i < pts.length - 1; i += 1) {
    len += Math.abs(pts[i + 1].x - pts[i].x) + Math.abs(pts[i + 1].y - pts[i].y);
  }
  return len;
}

function avoidObstaclesInElbowPath(
  startAbs: Point,
  endAbs: Point,
  relPts: Point[],
  obstacles: Bounds[]
): Point[] {
  if (obstacles.length === 0 || relPts.length < 2) return relPts;

  const toAbs = (pts: Point[]) => pts.map((p) => ({ x: startAbs.x + p.x, y: startAbs.y + p.y }));
  const baseAbs = toAbs(relPts);
  const baseHits = countPathObstacleHits(baseAbs, obstacles, 12);
  if (baseHits === 0) return relPts;

  // Compute union bounding box of all obstacles hit by the default path
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const box of obstacles) {
    let hit = false;
    for (let i = 0; i < baseAbs.length - 1; i += 1) {
      if (orthogonalSegmentHitsBox(baseAbs[i], baseAbs[i + 1], box, 12)) {
        hit = true;
        break;
      }
    }
    if (hit) {
      minX = Math.min(minX, box.x);
      minY = Math.min(minY, box.y);
      maxX = Math.max(maxX, box.x + box.width);
      maxY = Math.max(maxY, box.y + box.height);
    }
  }
  if (!Number.isFinite(minX)) return relPts;

  const clearance = 24;
  const topY = minY - clearance;
  const bottomY = maxY + clearance;
  const leftX = minX - clearance;
  const rightX = maxX + clearance;

  const candidatesAbs: Point[][] = [
    // Detour above obstacle cluster
    [startAbs, { x: startAbs.x, y: topY }, { x: endAbs.x, y: topY }, endAbs],
    // Detour below obstacle cluster
    [startAbs, { x: startAbs.x, y: bottomY }, { x: endAbs.x, y: bottomY }, endAbs],
    // Detour left of obstacle cluster
    [startAbs, { x: leftX, y: startAbs.y }, { x: leftX, y: endAbs.y }, endAbs],
    // Detour right of obstacle cluster
    [startAbs, { x: rightX, y: startAbs.y }, { x: rightX, y: endAbs.y }, endAbs],
  ];

  let bestAbs = baseAbs;
  let bestHits = baseHits;
  let bestLen = manhattanPathLength(baseAbs);

  for (const rawCand of candidatesAbs) {
    const simplified = simplifyOrthogonalPoints(rawCand);
    const hits = countPathObstacleHits(simplified, obstacles, 12);
    const len = manhattanPathLength(simplified);
    if (hits < bestHits || (hits === bestHits && len < bestLen)) {
      bestAbs = simplified;
      bestHits = hits;
      bestLen = len;
    }
  }

  return bestAbs.map((p) => ({ x: p.x - startAbs.x, y: p.y - startAbs.y }));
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

    return {
      ...el,
      x: routed.x,
      y: routed.y,
      points: routed.points,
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
