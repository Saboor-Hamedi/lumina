import { createRng } from '../geometry/math';
import type { DrawElement, Point, RoughnessLevel } from '../types/draw';
import { buildInkPath2D, buildInkRibbonOutline } from './inkSmoothing';

export interface CachedStrokeGeometry {
  inkPath?: Path2D | null;
  inkOutline?: Point[];
  hatchSegments?: [number, number, number, number][];
}

/**
 * WeakMap keyed by immutable DrawElement object identity:
 * - Zero manual invalidation (new object created on edit -> cache miss once, then cached)
 * - Zero memory leaks (removed/undone elements are garbage-collected cleanly)
 */
const elementGeoCache = new WeakMap<DrawElement, CachedStrokeGeometry>();

export function getCachedInkData(el: DrawElement): { outline: Point[]; path: Path2D | null } {
  let cached = elementGeoCache.get(el);
  if (cached?.inkOutline) {
    return { outline: cached.inkOutline, path: cached.inkPath ?? null };
  }
  const outline = buildInkRibbonOutline(
    el.points ?? [],
    el.pressures,
    el.strokeWidth,
    el.x,
    el.y
  );
  const path = buildInkPath2D(outline);
  cached = { ...(cached ?? {}), inkOutline: outline, inkPath: path };
  elementGeoCache.set(el, cached);
  return { outline, path };
}

export function getCachedHatchSegments(
  el: DrawElement
): [number, number, number, number][] {
  let cached = elementGeoCache.get(el);
  if (cached?.hatchSegments) return cached.hatchSegments;

  const rng = createRng(el.seed + 7919);
  const segs: [number, number, number, number][] = [];
  const gap = Math.max(7, el.strokeWidth * 3.4);
  const diag = el.width + el.height;

  for (let offset = -diag; offset <= diag; offset += gap) {
    const jitter = el.roughness === 0 ? 0 : (rng() - 0.5) * el.roughness * 1.8;
    segs.push([el.x + offset + jitter, el.y + el.height + 6, el.x + offset + el.height, el.y - 6]);
  }

  if (el.fillStyle === 'cross-hatch') {
    for (let offset = -diag; offset <= diag; offset += gap) {
      const jitter = el.roughness === 0 ? 0 : (rng() - 0.5) * el.roughness * 1.8;
      segs.push([el.x + offset, el.y - 6, el.x + offset + el.height + jitter, el.y + el.height + 6]);
    }
  }

  cached = { ...(cached ?? {}), hatchSegments: segs };
  elementGeoCache.set(el, cached);
  return segs;
}

function seededSignedUnit(seed: number, salt: number): number {
  let t = (seed ^ Math.imul(salt + 1, 0x9e3779b1)) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
}

/**
 * Connector segments keep exact start/end coordinates so arrowheads and
 * shape bindings never tremble or detach while moving connected shapes.
 */
export function buildConnectorSegmentCoords(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  roughness: RoughnessLevel,
  seed: number,
  segIndex: number,
  pass: number
): { mx: number; my: number } {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 2 || roughness === 0) {
    return { mx: (x1 + x2) / 2, my: (y1 + y2) / 2 };
  }
  const nx = -dy / len;
  const ny = dx / len;
  const maxBow = Math.min(roughness * 1.25, len * 0.015);
  const bow = seededSignedUnit(seed, segIndex * 31 + pass * 17) * maxBow;
  const along = seededSignedUnit(seed, segIndex * 37 + pass * 23) * Math.min(len * 0.04, 6);
  const ux = dx / len;
  const uy = dy / len;
  return {
    mx: (x1 + x2) / 2 + nx * bow + ux * along,
    my: (y1 + y2) / 2 + ny * bow + uy * along,
  };
}

export function buildRoughSegmentCoords(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  roughness: RoughnessLevel,
  rng: () => number
): { mx: number; my: number; sx: number; sy: number; ex: number; ey: number } {
  const len = Math.hypot(x2 - x1, y2 - y1);
  const maxOffset = Math.min(roughness * 1.7, Math.max(0.35, len * 0.016));
  const j = (scale = 1) => (rng() - 0.5) * 2 * maxOffset * scale;
  return {
    sx: x1 + j(0.25),
    sy: y1 + j(0.25),
    mx: (x1 + x2) / 2 + j(1.05),
    my: (y1 + y2) / 2 + j(1.05),
    ex: x2 + j(0.25),
    ey: y2 + j(0.25),
  };
}
