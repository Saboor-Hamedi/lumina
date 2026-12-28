import { GRID_SIZE } from '../constants/defaults';
import type { Bounds, DrawElement, HandleId, Point } from '../types/draw';

export function uid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().slice(0, 12);
  }
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function randomSeed(): number {
  return Math.floor(Math.random() * 2147483646) + 1;
}

/** Mulberry32 deterministic PRNG for stable hand-drawn wobble across frames. */
export function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function snapValue(value: number, enabled: boolean, step = GRID_SIZE): number {
  if (!enabled) return value;
  return Math.round(value / step) * step;
}

export function normalizeRect(x1: number, y1: number, x2: number, y2: number): Bounds {
  return {
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    width: Math.abs(x2 - x1),
    height: Math.abs(y2 - y1),
  };
}

export function rotatePoint(point: Point, center: Point, angle: number): Point {
  if (!angle) return point;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  return {
    x: center.x + dx * cos - dy * sin,
    y: center.y + dx * sin + dy * cos,
  };
}

export function evalQuadratic(p0: Point, ctrl: Point, p1: Point, t: number): Point {
  const mt = 1 - t;
  return {
    x: mt * mt * p0.x + 2 * mt * t * ctrl.x + t * t * p1.x,
    y: mt * mt * p0.y + 2 * mt * t * ctrl.y + t * t * p1.y,
  };
}

export function getConnectorCurvePoints(el: DrawElement): Point[] {
  const pts = el.points ?? [];
  if (pts.length < 2) return pts.map((p) => ({ x: el.x + p.x, y: el.y + p.y }));
  if (el.curvePoint && !el.elbowed) {
    const p0 = { x: el.x + pts[0].x, y: el.y + pts[0].y };
    const p1 = { x: el.x + pts[pts.length - 1].x, y: el.y + pts[pts.length - 1].y };
    const ctrl = { x: el.x + el.curvePoint.x, y: el.y + el.curvePoint.y };
    const sampled: Point[] = [];
    const steps = 16;
    for (let i = 0; i <= steps; i += 1) {
      sampled.push(evalQuadratic(p0, ctrl, p1, i / steps));
    }
    return sampled;
  }
  return pts.map((p) => ({ x: el.x + p.x, y: el.y + p.y }));
}

export function getElementBounds(el: DrawElement): Bounds {
  if ((el.type === 'line' || el.type === 'arrow' || el.type === 'freedraw') && el.points && el.points.length > 0) {
    const pts = el.type === 'freedraw' ? el.points.map((p) => ({ x: el.x + p.x, y: el.y + p.y })) : getConnectorCurvePoints(el);
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const pt of pts) {
      if (pt.x < minX) minX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y > maxY) maxY = pt.y;
    }
    return {
      x: minX,
      y: minY,
      width: Math.max(1, maxX - minX),
      height: Math.max(1, maxY - minY),
    };
  }
  return {
    x: el.x,
    y: el.y,
    width: el.width,
    height: el.height,
  };
}

export function getElementCenter(el: DrawElement): Point {
  const b = getElementBounds(el);
  return {
    x: b.x + b.width / 2,
    y: b.y + b.height / 2,
  };
}

/** Axis aligned bounds of the painted, rotated element, for viewport culling. */
export function getVisualElementBounds(el: DrawElement): Bounds {
  const bounds = getElementBounds(el);
  const angle = el.angle || 0;
  const cos = Math.abs(Math.cos(angle));
  const sin = Math.abs(Math.sin(angle));
  const width = bounds.width * cos + bounds.height * sin;
  const height = bounds.width * sin + bounds.height * cos;
  const padding = Math.max(0, el.strokeWidth) / 2;
  return {
    x: bounds.x + (bounds.width - width) / 2 - padding,
    y: bounds.y + (bounds.height - height) / 2 - padding,
    width: width + padding * 2,
    height: height + padding * 2,
  };
}

export function getSelectionBounds(elements: DrawElement[]): Bounds | null {
  if (elements.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const el of elements) {
    const b = getElementBounds(el);
    const center = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    const corners: Point[] = [
      { x: b.x, y: b.y },
      { x: b.x + b.width, y: b.y },
      { x: b.x + b.width, y: b.y + b.height },
      { x: b.x, y: b.y + b.height },
    ].map((c) => rotatePoint(c, center, el.angle));

    for (const c of corners) {
      if (c.x < minX) minX = c.x;
      if (c.y < minY) minY = c.y;
      if (c.x > maxX) maxX = c.x;
      if (c.y > maxY) maxY = c.y;
    }
  }

  return {
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  };
}

export function rectIntersectsRect(a: Bounds, b: Bounds): boolean {
  return (
    a.x <= b.x + b.width &&
    a.x + a.width >= b.x &&
    a.y <= b.y + b.height &&
    a.y + a.height >= b.y
  );
}

export function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq, 0, 1);
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export {
  elementIntersectsRect,
  hitTestElement,
  isPointInsideShape,
  pickElementAtPoint,
} from './hitTest';

export interface HandlePosition {
  id: HandleId;
  x: number;
  y: number;
  cursor: string;
}

export function getConnectorMidpointHandle(el: DrawElement): Point | null {
  const pts = el.points ?? [];
  if (pts.length < 2 || el.elbowed) return null;
  const p0 = { x: el.x + pts[0].x, y: el.y + pts[0].y };
  const p1 = { x: el.x + pts[pts.length - 1].x, y: el.y + pts[pts.length - 1].y };
  if (el.curvePoint) {
    return evalQuadratic(p0, { x: el.x + el.curvePoint.x, y: el.y + el.curvePoint.y }, p1, 0.5);
  }
  return { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 };
}

export function getSelectionHandles(
  bounds: Bounds,
  zoom: number,
  angle = 0,
  singleConnector?: DrawElement | null
): HandlePosition[] {
  if (singleConnector && (singleConnector.type === 'arrow' || singleConnector.type === 'line') && singleConnector.points && singleConnector.points.length >= 2) {
    const pts = singleConnector.points;
    const start = pts[0];
    const end = pts[pts.length - 1];
    const out: HandlePosition[] = [
      { id: 'start', x: singleConnector.x + start.x, y: singleConnector.y + start.y, cursor: 'grab' },
      { id: 'end', x: singleConnector.x + end.x, y: singleConnector.y + end.y, cursor: 'grab' },
    ];
    const mid = getConnectorMidpointHandle(singleConnector);
    if (mid) {
      out.push({ id: 'curve', x: mid.x, y: mid.y, cursor: 'pointer' });
    }
    return out;
  }

  const pad = 6 / zoom;
  const x1 = bounds.x - pad;
  const y1 = bounds.y - pad;
  const x2 = bounds.x + bounds.width + pad;
  const y2 = bounds.y + bounds.height + pad;
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const center = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };

  const raw: HandlePosition[] = [
    { id: 'nw', x: x1, y: y1, cursor: 'nwse-resize' },
    { id: 'n', x: mx, y: y1, cursor: 'ns-resize' },
    { id: 'ne', x: x2, y: y1, cursor: 'nesw-resize' },
    { id: 'e', x: x2, y: my, cursor: 'ew-resize' },
    { id: 'se', x: x2, y: y2, cursor: 'nwse-resize' },
    { id: 's', x: mx, y: y2, cursor: 'ns-resize' },
    { id: 'sw', x: x1, y: y2, cursor: 'nesw-resize' },
    { id: 'w', x: x1, y: my, cursor: 'ew-resize' },
    { id: 'rotate', x: mx, y: y1 - 24 / zoom, cursor: 'grab' },
  ];

  if (!angle) return raw;
  return raw.map((h) => {
    const rotated = rotatePoint({ x: h.x, y: h.y }, center, angle);
    return { ...h, x: rotated.x, y: rotated.y };
  });
}

export function resizeBoundsByHandle(
  orig: Bounds,
  handle: HandleId,
  dx: number,
  dy: number,
  keepRatio: boolean
): Bounds {
  let left = orig.x;
  let top = orig.y;
  let right = orig.x + orig.width;
  let bottom = orig.y + orig.height;

  if (handle.includes('w')) left += dx;
  if (handle.includes('e')) right += dx;
  if (handle.includes('n')) top += dy;
  if (handle.includes('s')) bottom += dy;

  if (keepRatio && orig.width > 0 && orig.height > 0 && ['nw', 'ne', 'sw', 'se'].includes(handle)) {
    const ratio = orig.width / orig.height;
    const newW = Math.abs(right - left);
    const newH = Math.abs(bottom - top);
    if (newW / Math.max(1, newH) > ratio) {
      const targetH = newW / ratio;
      if (handle.includes('n')) top = bottom - targetH;
      else bottom = top + targetH;
    } else {
      const targetW = newH * ratio;
      if (handle.includes('w')) left = right - targetW;
      else right = left + targetW;
    }
  }

  return {
    x: Math.min(left, right),
    y: Math.min(top, bottom),
    width: Math.max(8, Math.abs(right - left)),
    height: Math.max(8, Math.abs(bottom - top)),
  };
}

export interface CanvasHostRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

/**
 * Returns the bounding rect of the enclosing `.lumina-draw-root` canvas workspace
 * so portal popovers (Color Picker, Insert menu, Context menu, Eyedropper badge)
 * stay strictly clamped inside the canvas and never spill over sidebars or AI chat.
 */
export function getCanvasHostRect(anchorEl?: Element | null): CanvasHostRect {
  if (typeof document !== 'undefined') {
    const host =
      anchorEl?.closest('.lumina-draw-root') ?? document.querySelector('.lumina-draw-root');
    if (host) {
      const r = host.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        return {
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
          width: r.width,
          height: r.height,
        };
      }
    }
  }
  const w = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const h = typeof window !== 'undefined' ? window.innerHeight : 800;
  return { left: 0, top: 0, right: w, bottom: h, width: w, height: h };
}
