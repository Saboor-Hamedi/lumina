import type { Point } from '../types/draw';

/**
 * Compute smooth variable-width ink ribbon polygon vertices around a freedraw stroke
 * (inspired by perfect-freehand) so stylus pressure, touch fingers, and mouse strokes
 * render with crisp calligraphic tapering and buttery-smooth curves.
 */
export function buildInkRibbonOutline(
  rawPoints: Point[],
  rawPressures: number[] | undefined,
  baseWidth: number,
  originX: number,
  originY: number
): Point[] {
  if (rawPoints.length === 0) return [];
  if (rawPoints.length === 1) {
    const r = Math.max(1.2, baseWidth * 0.65);
    const p = { x: originX + rawPoints[0].x, y: originY + rawPoints[0].y };
    const circle: Point[] = [];
    for (let i = 0; i < 12; i += 1) {
      const a = (i / 12) * Math.PI * 2;
      circle.push({ x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r });
    }
    return circle;
  }

  // 1. Streamline points slightly for silky smoothness
  const pts: Point[] = [];
  const pressures: number[] = [];
  let prev = { x: originX + rawPoints[0].x, y: originY + rawPoints[0].y };
  pts.push(prev);
  pressures.push(rawPressures?.[0] ?? 0.5);

  const streamline = 0.42;
  for (let i = 1; i < rawPoints.length; i += 1) {
    const target = { x: originX + rawPoints[i].x, y: originY + rawPoints[i].y };
    const smoothed = {
      x: prev.x + (target.x - prev.x) * (1 - streamline),
      y: prev.y + (target.y - prev.y) * (1 - streamline),
    };
    pts.push(smoothed);
    prev = smoothed;
    pressures.push(rawPressures?.[i] ?? 0.5);
  }
  // Keep exact final endpoint so pen release feels crisp
  const lastRaw = rawPoints[rawPoints.length - 1];
  pts[pts.length - 1] = { x: originX + lastRaw.x, y: originY + lastRaw.y };

  const leftSide: Point[] = [];
  const rightSide: Point[] = [];
  const n = pts.length;
  const maxHalf = Math.max(0.9, baseWidth * 0.85);
  const minHalf = Math.max(0.45, baseWidth * 0.25);

  for (let i = 0; i < n; i += 1) {
    const curr = pts[i];
    const next = i < n - 1 ? pts[i + 1] : curr;
    const prevPt = i > 0 ? pts[i - 1] : curr;

    let tx = next.x - prevPt.x;
    let ty = next.y - prevPt.y;
    const len = Math.hypot(tx, ty) || 1;
    tx /= len;
    ty /= len;

    // Perpendicular normal
    const nx = -ty;
    const ny = tx;

    // Subtle start & end taper + pressure weighting
    const endTaper = Math.min(1, i / 2, (n - 1 - i) / 2);
    const pFactor = 0.35 + pressures[i] * 0.65;
    const radius = minHalf + (maxHalf - minHalf) * pFactor * (0.45 + 0.55 * endTaper);

    leftSide.push({ x: curr.x + nx * radius, y: curr.y + ny * radius });
    rightSide.push({ x: curr.x - nx * radius, y: curr.y - ny * radius });
  }

  return [...leftSide, ...rightSide.reverse()];
}

export function buildInkPath2D(outline: Point[]): Path2D | null {
  if (typeof Path2D === 'undefined' || outline.length < 3) return null;
  const path = new Path2D();
  const mid0 = {
    x: (outline[0].x + outline[1].x) / 2,
    y: (outline[0].y + outline[1].y) / 2,
  };
  path.moveTo(mid0.x, mid0.y);
  for (let i = 1; i < outline.length; i += 1) {
    const p0 = outline[i];
    const p1 = outline[(i + 1) % outline.length];
    path.quadraticCurveTo(p0.x, p0.y, (p0.x + p1.x) / 2, (p0.y + p1.y) / 2);
  }
  path.closePath();
  return path;
}

/**
 * Derive normalized pen/velocity pressure (0.15 .. 0.95).
 * Uses real stylus `e.pressure` when non-default, otherwise simulates smooth velocity tapering.
 */
export function resolveStrokePressure(
  rawPressure: number,
  pointerType: string,
  dx: number,
  dy: number,
  prevPressure: number
): number {
  if (pointerType === 'pen' && rawPressure > 0 && rawPressure !== 0.5) {
    return Math.max(0.12, Math.min(1, rawPressure));
  }
  const dist = Math.hypot(dx, dy);
  const speedNorm = Math.min(1, dist / 28);
  const velocityTarget = 0.86 - speedNorm * 0.52;
  return prevPressure * 0.6 + velocityTarget * 0.4;
}
