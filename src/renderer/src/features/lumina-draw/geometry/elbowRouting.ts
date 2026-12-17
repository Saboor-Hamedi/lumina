import type { Bounds, Point } from '../types/draw';

/**
 * Orthogonal elbow-connector routing and obstacle-avoidance geometry.
 * Extracted from `geometry/arrows.ts` to keep connector modules concise (<700 lines).
 */

export interface ConnectorRoutingHints {
  startNormal?: Point | null;
  endNormal?: Point | null;
  prevPoints?: Point[];
  /** Optional scene-space bounding boxes of other shapes to route around. */
  obstacles?: Bounds[];
}

export function simplifyOrthogonalPoints(raw: Point[]): Point[] {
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

/** Build face-aware orthogonal elbow points relative to `(0, 0) -> (dx, dy)`. */
export function routeElbowPoints(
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

  const startDir =
    sNorm ??
    (Math.abs(dx) >= Math.abs(dy)
      ? { x: dx >= 0 ? 1 : -1, y: 0 }
      : { x: 0, y: dy >= 0 ? 1 : -1 });
  const endDir = eNorm ?? { x: -startDir.x, y: -startDir.y };

  const startHoriz = Math.abs(startDir.x) >= Math.abs(startDir.y);
  const endHoriz = Math.abs(endDir.x) >= Math.abs(endDir.y);

  // Case 1: Both horizontal normals
  if (startHoriz && endHoriz) {
    const sx = startDir.x >= 0 ? 1 : -1;
    const ex = endDir.x >= 0 ? 1 : -1;
    if (sx !== ex) {
      if (dx * sx >= 8) {
        const midX = dx / 2;
        return simplifyOrthogonalPoints([
          { x: 0, y: 0 },
          { x: midX, y: 0 },
          { x: midX, y: dy },
          { x: dx, y: dy },
        ]);
      }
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

/** Detour an orthogonal elbow path around intermediate shapes when direct routing intersects them. */
export function avoidObstaclesInElbowPath(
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
    [startAbs, { x: startAbs.x, y: topY }, { x: endAbs.x, y: topY }, endAbs],
    [startAbs, { x: startAbs.x, y: bottomY }, { x: endAbs.x, y: bottomY }, endAbs],
    [startAbs, { x: leftX, y: startAbs.y }, { x: leftX, y: endAbs.y }, endAbs],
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
