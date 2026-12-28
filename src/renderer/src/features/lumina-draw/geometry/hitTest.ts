import type { Bounds, DrawElement, Point } from '../types/draw';
import { getVariantPolygon } from './shapeVariants';
import { getConnectorLabelCenter } from './arrows';
import {
  clamp,
  distToSegment,
  getConnectorCurvePoints,
  getElementBounds,
  rotatePoint,
} from './math';
import { measureTextBlock } from './textMetrics';

function segmentsIntersect(a1: Point, a2: Point, b1: Point, b2: Point): boolean {
  const ccw = (p1: Point, p2: Point, p3: Point) =>
    (p3.y - p1.y) * (p2.x - p1.x) > (p2.y - p1.y) * (p3.x - p1.x);
  const d1 = ccw(a1, b1, b2) !== ccw(a2, b1, b2);
  const d2 = ccw(a1, a2, b1) !== ccw(a1, a2, b2);
  if (d1 && d2) return true;

  // Collinear overlap fallback
  const onSeg = (p: Point, q: Point, r: Point) =>
    Math.abs((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)) < 1e-6 &&
    q.x <= Math.max(p.x, r.x) + 1e-6 &&
    q.x >= Math.min(p.x, r.x) - 1e-6 &&
    q.y <= Math.max(p.y, r.y) + 1e-6 &&
    q.y >= Math.min(p.y, r.y) - 1e-6;

  return onSeg(a1, b1, a2) || onSeg(a1, b2, a2) || onSeg(b1, a1, b2) || onSeg(b1, a2, b2);
}

function pointInRect(p: Point, box: Bounds): boolean {
  return p.x >= box.x && p.x <= box.x + box.width && p.y >= box.y && p.y <= box.y + box.height;
}

function segmentIntersectsRect(a: Point, b: Point, box: Bounds): boolean {
  if (pointInRect(a, box) || pointInRect(b, box)) return true;
  const tl = { x: box.x, y: box.y };
  const tr = { x: box.x + box.width, y: box.y };
  const br = { x: box.x + box.width, y: box.y + box.height };
  const bl = { x: box.x, y: box.y + box.height };
  return (
    segmentsIntersect(a, b, tl, tr) ||
    segmentsIntersect(a, b, tr, br) ||
    segmentsIntersect(a, b, br, bl) ||
    segmentsIntersect(a, b, bl, tl)
  );
}

function pointInPolygon(pt: Point, poly: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi || 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function polygonIntersectsRect(poly: Point[], box: Bounds): boolean {
  for (let i = 0; i < poly.length; i += 1) {
    if (segmentIntersectsRect(poly[i], poly[(i + 1) % poly.length], box)) return true;
  }
  return pointInPolygon({ x: box.x + box.width / 2, y: box.y + box.height / 2 }, poly);
}

/**
 * Check whether `scenePt` lies inside the full geometric shape area (including hollow interiors),
 * expanded outward by `tolerance`.
 */
export function isPointInsideShape(el: DrawElement, scenePt: Point, tolerance = 0): boolean {
  if (el.isHidden) return false;
  if (el.type === 'line' || el.type === 'arrow' || el.type === 'freedraw') {
    return hitTestElement(el, scenePt, Math.max(8, tolerance));
  }

  const bounds = getElementBounds(el);
  const center = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
  const local = rotatePoint(scenePt, center, -el.angle);

  const polygon = getVariantPolygon(el.shapeVariant);
  if (polygon) {
    const w = bounds.width + tolerance * 2;
    const h = bounds.height + tolerance * 2;
    const x = bounds.x - tolerance;
    const y = bounds.y - tolerance;
    return pointInPolygon(local, polygon.map(([px, py]) => ({ x: x + px * w, y: y + py * h })));
  }

  if (el.type === 'ellipse') {
    const rx = Math.max(1, bounds.width / 2) + tolerance;
    const ry = Math.max(1, bounds.height / 2) + tolerance;
    const nx = (local.x - center.x) / rx;
    const ny = (local.y - center.y) / ry;
    return nx * nx + ny * ny <= 1;
  }

  if (el.type === 'diamond') {
    const rx = Math.max(1, bounds.width / 2) + tolerance;
    const ry = Math.max(1, bounds.height / 2) + tolerance;
    return Math.abs(local.x - center.x) / rx + Math.abs(local.y - center.y) / ry <= 1;
  }

  return (
    local.x >= bounds.x - tolerance &&
    local.x <= bounds.x + bounds.width + tolerance &&
    local.y >= bounds.y - tolerance &&
    local.y <= bounds.y + bounds.height + tolerance
  );
}

/** Accurate stroke/fill hit test used for border-first selection & eraser tool. */
export function hitTestElement(el: DrawElement, scenePt: Point, tolerance = 8): boolean {
  if (el.isHidden) return false;
  if (el.shapeVariant || el.table) return isPointInsideShape(el, scenePt, tolerance);
  const bounds = getElementBounds(el);
  const center = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
  const local = rotatePoint(scenePt, center, -el.angle);

  if (el.type === 'freedraw' || el.type === 'line' || el.type === 'arrow') {
    const pts =
      el.type === 'freedraw'
        ? (el.points ?? []).map((p) => ({ x: el.x + p.x, y: el.y + p.y }))
        : getConnectorCurvePoints(el);
    if (pts.length === 0) return false;
    if (pts.length === 1) return Math.hypot(local.x - pts[0].x, local.y - pts[0].y) <= tolerance;
    const hitTol = Math.max(tolerance, el.strokeWidth + 5);
    for (let i = 0; i < pts.length - 1; i += 1) {
      if (distToSegment(local, pts[i], pts[i + 1]) <= hitTol) return true;
    }
    if ((el.type === 'arrow' || el.type === 'line') && el.text) {
      const mid = getConnectorLabelCenter(el);
      const measured = measureTextBlock(el.text, el.fontFamily, Math.min(el.fontSize, 20), 220);
      const halfW = measured.width / 2 + 8 + tolerance;
      const halfH = measured.height / 2 + 5 + tolerance;
      if (Math.abs(local.x - mid.x) <= halfW && Math.abs(local.y - mid.y) <= halfH) {
        return true;
      }
    }
    return false;
  }

  const filled =
    el.backgroundColor !== 'transparent' ||
    Boolean(el.text) ||
    el.type === 'image' ||
    el.type === 'sticky' ||
    el.type === 'card' || el.type === 'table';

  if (el.type === 'text' || el.type === 'image' || el.type === 'sticky' || el.type === 'card' || el.type === 'table') {
    return (
      local.x >= bounds.x - tolerance &&
      local.x <= bounds.x + bounds.width + tolerance &&
      local.y >= bounds.y - tolerance &&
      local.y <= bounds.y + bounds.height + tolerance
    );
  }

  if (el.type === 'frame') {
    const inside =
      local.x >= bounds.x - tolerance &&
      local.x <= bounds.x + bounds.width + tolerance &&
      local.y >= bounds.y - tolerance &&
      local.y <= bounds.y + bounds.height + tolerance;
    if (!inside) return false;
    // Allow dragging/selecting a frame via its 32px header bar or perimeter border without blocking inner shapes or marquee
    if (local.y <= bounds.y + 32) return true;
    const borderTol = Math.max(tolerance, 9);
    const inner =
      local.x > bounds.x + borderTol &&
      local.x < bounds.x + bounds.width - borderTol &&
      local.y > bounds.y + 32 &&
      local.y < bounds.y + bounds.height - borderTol;
    return !inner;
  }

  if (el.type === 'rectangle') {
    const inside =
      local.x >= bounds.x - tolerance &&
      local.x <= bounds.x + bounds.width + tolerance &&
      local.y >= bounds.y - tolerance &&
      local.y <= bounds.y + bounds.height + tolerance;
    if (!inside) return false;
    if (filled) return true;
    const inner =
      local.x > bounds.x + tolerance &&
      local.x < bounds.x + bounds.width - tolerance &&
      local.y > bounds.y + tolerance &&
      local.y < bounds.y + bounds.height - tolerance;
    return !inner;
  }

  if (el.type === 'ellipse') {
    const rx = Math.max(1, bounds.width / 2);
    const ry = Math.max(1, bounds.height / 2);
    const nx = (local.x - center.x) / (rx + tolerance);
    const ny = (local.y - center.y) / (ry + tolerance);
    if (nx * nx + ny * ny > 1) return false;
    if (filled) return true;
    if (rx <= tolerance || ry <= tolerance) return true;
    const ix = (local.x - center.x) / (rx - tolerance);
    const iy = (local.y - center.y) / (ry - tolerance);
    return ix * ix + iy * iy >= 1;
  }

  if (el.type === 'diamond') {
    const rx = Math.max(1, bounds.width / 2);
    const ry = Math.max(1, bounds.height / 2);
    const dOuter = Math.abs(local.x - center.x) / (rx + tolerance) + Math.abs(local.y - center.y) / (ry + tolerance);
    if (dOuter > 1) return false;
    if (filled) return true;
    if (rx <= tolerance || ry <= tolerance) return true;
    const dInner = Math.abs(local.x - center.x) / (rx - tolerance) + Math.abs(local.y - center.y) / (ry - tolerance);
    return dInner >= 1;
  }

  return false;
}

/**
 * Clean element picking (superior to draw.io / Excalidraw frame & hollow-shape handling):
 * 1. Top-most direct hit on borders, filled shapes, text, images, lines/arrows, freedraw,
 *    OR already-selected non-frame shapes (allowing interior dragging immediately without trapping marquee inside frames).
 * 2. Otherwise, pick the smallest-area unlocked transparent shape whose interior contains `scenePt`
 *    so default unfilled shapes are effortlessly selectable without trapping inner shapes or marquee drags.
 */
export function pickElementAtPoint(
  elements: DrawElement[],
  scenePt: Point,
  tolerance = 8,
  selectedIds: string[] = []
): DrawElement | null {
  const selectedSet = new Set(selectedIds);

  // First pass: true top-to-bottom z-order so "Bring to front" always wins cleanly.
  // Frames only hit-test on their 32px header bar or 9px border, so shapes inside a frame remain effortlessly clickable.
  for (let i = elements.length - 1; i >= 0; i -= 1) {
    const el = elements[i];
    if (el.isHidden) continue;
    if (hitTestElement(el, scenePt, tolerance)) return el;
    if (
      el.type !== 'frame' &&
      selectedSet.has(el.id) &&
      !el.isLocked &&
      isPointInsideShape(el, scenePt, tolerance * 0.5)
    ) {
      return el;
    }
  }

  // Third pass: smallest-area unlocked hollow shape
  let bestHollow: DrawElement | null = null;
  let bestArea = Infinity;
  for (let i = elements.length - 1; i >= 0; i -= 1) {
    const el = elements[i];
    if (el.isHidden || el.isLocked) continue;
    if (el.type !== 'rectangle' && el.type !== 'diamond' && el.type !== 'ellipse') continue;
    if (isPointInsideShape(el, scenePt, 0)) {
      const area = Math.max(1, el.width) * Math.max(1, el.height);
      if (area < bestArea) {
        bestArea = area;
        bestHollow = el;
      }
    }
  }
  return bestHollow;
}

/**
 * True geometric intersection between an element and a marquee selection rectangle:
 * - Hidden elements never match.
 * - Section Frames only match if fully enclosed or their top header intersects, so dragging a marquee
 *   inside a Section Frame selects ONLY the inner nodes cleanly!
 */
export function elementIntersectsRect(el: DrawElement, box: Bounds): boolean {
  if (el.isHidden) return false;
  if (el.type === 'frame') {
    const b = getElementBounds(el);
    const fullyEnclosed =
      b.x >= box.x &&
      b.y >= box.y &&
      b.x + b.width <= box.x + box.width &&
      b.y + b.height <= box.y + box.height;
    if (fullyEnclosed) return true;
    // Also select frame if marquee crosses its top title bar
    const headerBox: Bounds = { x: b.x, y: b.y, width: b.width, height: Math.min(32, b.height) };
    return (
      headerBox.x <= box.x + box.width &&
      headerBox.x + headerBox.width >= box.x &&
      headerBox.y <= box.y + box.height &&
      headerBox.y + headerBox.height >= box.y
    );
  }
  if (el.type === 'line' || el.type === 'arrow' || el.type === 'freedraw') {
    const pts =
      el.type === 'freedraw'
        ? (el.points ?? []).map((p) => ({ x: el.x + p.x, y: el.y + p.y }))
        : getConnectorCurvePoints(el);
    if (pts.length === 0) return false;
    if (pts.length === 1) return pointInRect(pts[0], box);
    for (let i = 0; i < pts.length - 1; i += 1) {
      if (segmentIntersectsRect(pts[i], pts[i + 1], box)) return true;
    }
    return false;
  }

  const b = getElementBounds(el);
  const center = { x: b.x + b.width / 2, y: b.y + b.height / 2 };

  if (el.type === 'diamond') {
    const verts = [
      { x: center.x, y: b.y },
      { x: b.x + b.width, y: center.y },
      { x: center.x, y: b.y + b.height },
      { x: b.x, y: center.y },
    ].map((p) => rotatePoint(p, center, el.angle));
    return polygonIntersectsRect(verts, box);
  }

  if (el.type === 'ellipse') {
    const rx = Math.max(1, b.width / 2);
    const ry = Math.max(1, b.height / 2);
    // Sample 16 perimeter vertices rotated by el.angle for exact rotated ellipse-vs-box check
    const poly: Point[] = [];
    const steps = 16;
    for (let i = 0; i < steps; i += 1) {
      const t = (i / steps) * Math.PI * 2;
      poly.push(rotatePoint({ x: center.x + rx * Math.cos(t), y: center.y + ry * Math.sin(t) }, center, el.angle));
    }
    return polygonIntersectsRect(poly, box);
  }

  const rectVerts = [
    { x: b.x, y: b.y },
    { x: b.x + b.width, y: b.y },
    { x: b.x + b.width, y: b.y + b.height },
    { x: b.x, y: b.y + b.height },
  ].map((p) => rotatePoint(p, center, el.angle));
  return polygonIntersectsRect(rectVerts, box);
}

export function isPointNearBox(pt: Point, box: Bounds, pad: number): boolean {
  return (
    pt.x === clamp(pt.x, box.x - pad, box.x + box.width + pad) &&
    pt.y === clamp(pt.y, box.y - pad, box.y + box.height + pad)
  );
}
