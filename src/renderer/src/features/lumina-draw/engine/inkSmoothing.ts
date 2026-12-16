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
  const streamlined: Point[] = [];
  const streamlinedP: number[] = [];
  let prev = { x: originX + rawPoints[0].x, y: originY + rawPoints[0].y };
  streamlined.push(prev);
  streamlinedP.push(rawPressures?.[0] ?? 0.5);

  const streamline = 0.42;
  for (let i = 1; i < rawPoints.length; i += 1) {
    const target = { x: originX + rawPoints[i].x, y: originY + rawPoints[i].y };
    const smoothed = {
      x: prev.x + (target.x - prev.x) * (1 - streamline),
      y: prev.y + (target.y - prev.y) * (1 - streamline),
    };
    streamlined.push(smoothed);
    prev = smoothed;
    streamlinedP.push(rawPressures?.[i] ?? 0.5);
  }
  // Keep exact final endpoint so pen release feels crisp
  const lastRaw = rawPoints[rawPoints.length - 1];
  streamlined[streamlined.length - 1] = { x: originX + lastRaw.x, y: originY + lastRaw.y };

  // 2. Subdivide fast-mouse spans with quadratic midpoint interpolation for smooth arcs
  const pts: Point[] = [streamlined[0]];
  const pressures: number[] = [streamlinedP[0]];
  const maxSpan = Math.max(6, baseWidth * 2.5);
  for (let i = 1; i < streamlined.length; i += 1) {
    const a = streamlined[i - 1];
    const b = streamlined[i];
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    if (dist > maxSpan) {
      const steps = Math.min(8, Math.ceil(dist / maxSpan));
      const c = i + 1 < streamlined.length ? streamlined[i + 1] : b;
      const midBC = { x: (b.x + c.x) / 2, y: (b.y + c.y) / 2 };
      const pA = streamlinedP[i - 1];
      const pB = streamlinedP[i];
      for (let s = 1; s < steps; s += 1) {
        const t = s / steps;
        const omt = 1 - t;
        pts.push({
          x: omt * omt * a.x + 2 * omt * t * b.x + t * t * midBC.x,
          y: omt * omt * a.y + 2 * omt * t * b.y + t * t * midBC.y,
        });
        pressures.push(pA + (pB - pA) * t);
      }
    }
    pts.push(b);
    pressures.push(streamlinedP[i]);
  }

  const leftSide: Point[] = [];
  const rightSide: Point[] = [];
  const n = pts.length;
  const maxHalf = Math.max(0.9, baseWidth * 0.85);
  const minHalf = Math.max(0.45, baseWidth * 0.25);

  let prevNx = 0;
  let prevNy = 0;
  let startRadius = minHalf;
  let endRadius = minHalf;
  let startTx = 1;
  let startTy = 0;
  let endTx = 1;
  let endTy = 0;

  for (let i = 0; i < n; i += 1) {
    const curr = pts[i];
    const next = i < n - 1 ? pts[i + 1] : curr;
    const prevPt = i > 0 ? pts[i - 1] : curr;

    let tx = next.x - prevPt.x;
    let ty = next.y - prevPt.y;
    const len = Math.hypot(tx, ty) || 1;
    tx /= len;
    ty /= len;

    // Perpendicular normal, blended across sharp hairpin turns to avoid ribbon twisting
    let nx = -ty;
    let ny = tx;
    if (i > 0) {
      const dot = nx * prevNx + ny * prevNy;
      if (dot < -0.35) {
        nx = prevNx * 0.65 + nx * 0.35;
        ny = prevNy * 0.65 + ny * 0.35;
        const nLen = Math.hypot(nx, ny) || 1;
        nx /= nLen;
        ny /= nLen;
      }
    }
    prevNx = nx;
    prevNy = ny;

    // Subtle start & end taper + pressure weighting
    const endTaper = Math.min(1, i / 2, (n - 1 - i) / 2);
    const pFactor = 0.35 + pressures[i] * 0.65;
    const radius = minHalf + (maxHalf - minHalf) * pFactor * (0.45 + 0.55 * endTaper);

    if (i === 0) {
      startRadius = radius;
      startTx = tx;
      startTy = ty;
    }
    if (i === n - 1) {
      endRadius = radius;
      endTx = tx;
      endTy = ty;
    }

    leftSide.push({ x: curr.x + nx * radius, y: curr.y + ny * radius });
    rightSide.push({ x: curr.x - nx * radius, y: curr.y - ny * radius });
  }

  // 3. Semicircular start & end caps for crisp calligraphic tips
  const startCap: Point[] = [];
  const startCenter = pts[0];
  const startAngle = Math.atan2(startTy, startTx);
  for (let k = 1; k <= 4; k += 1) {
    const a = startAngle + Math.PI / 2 + (k / 5) * Math.PI;
    startCap.push({
      x: startCenter.x + Math.cos(a) * startRadius,
      y: startCenter.y + Math.sin(a) * startRadius,
    });
  }

  const endCap: Point[] = [];
  const endCenter = pts[n - 1];
  const endAngle = Math.atan2(endTy, endTx);
  for (let k = 1; k <= 4; k += 1) {
    const a = endAngle + Math.PI / 2 - (k / 5) * Math.PI;
    endCap.push({
      x: endCenter.x + Math.cos(a) * endRadius,
      y: endCenter.y + Math.sin(a) * endRadius,
    });
  }

  return [...leftSide, ...endCap, ...rightSide.reverse(), ...startCap];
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
