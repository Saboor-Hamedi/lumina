import { DEFAULT_INK_LIGHT } from '../../constants/defaults';
import { buildConnectorPoints, getPerimeterPoint, getShapeAnchorNormal } from '../../geometry/arrows';
import { randomSeed, uid } from '../../geometry/math';
import type { DrawElement, ResearchCardKind } from '../../types/draw';

/**
 * Shared DRY element builders for every standalone template inside `templateWrite/`.
 */

export function shape(
  type: 'rectangle' | 'diamond' | 'ellipse',
  x: number,
  y: number,
  width: number,
  height: number,
  text: string,
  backgroundColor: string,
  strokeColor = DEFAULT_INK_LIGHT,
  opts?: { fontSize?: number; textColor?: string; roughness?: 0 | 1 | 2 }
): DrawElement {
  return {
    id: uid(),
    type,
    x,
    y,
    width,
    height,
    angle: 0,
    seed: randomSeed(),
    strokeColor,
    textColor: opts?.textColor,
    backgroundColor,
    fillStyle: 'tint',
    strokeWidth: 1.6,
    strokeStyle: 'solid',
    roughness: opts?.roughness ?? 0,
    roundness: 'round',
    opacity: 100,
    text,
    fontFamily: 'sans',
    fontSize: opts?.fontSize ?? 13.5,
    textAlign: 'center',
    updatedAt: Date.now(),
  };
}

export function frame(
  x: number,
  y: number,
  width: number,
  height: number,
  title: string,
  backgroundColor: string,
  strokeColor: string
): DrawElement {
  return {
    id: uid(),
    type: 'frame',
    x,
    y,
    width,
    height,
    angle: 0,
    seed: randomSeed(),
    strokeColor,
    backgroundColor,
    fillStyle: 'tint',
    strokeWidth: 1.4,
    strokeStyle: 'dashed',
    roughness: 0,
    roundness: 'round',
    opacity: 100,
    text: title,
    fontFamily: 'sans',
    fontSize: 14,
    textAlign: 'left',
    updatedAt: Date.now(),
  };
}

export function sticky(
  x: number,
  y: number,
  width: number,
  height: number,
  text: string,
  backgroundColor: string
): DrawElement {
  return {
    id: uid(),
    type: 'sticky',
    x,
    y,
    width,
    height,
    angle: 0,
    seed: randomSeed(),
    strokeColor: '#334155',
    backgroundColor,
    fillStyle: 'solid',
    strokeWidth: 1,
    strokeStyle: 'solid',
    roughness: 0,
    roundness: 'round',
    opacity: 100,
    text,
    fontFamily: 'sans',
    fontSize: 12.5,
    textAlign: 'left',
    updatedAt: Date.now(),
  };
}

export function card(
  x: number,
  y: number,
  width: number,
  height: number,
  cardKind: ResearchCardKind,
  title: string,
  subtitle: string,
  body: string
): DrawElement {
  return {
    id: uid(),
    type: 'card',
    x,
    y,
    width,
    height,
    angle: 0,
    seed: randomSeed(),
    strokeColor: '#475569',
    backgroundColor: '#ffffff',
    fillStyle: 'solid',
    strokeWidth: 1.4,
    strokeStyle: 'solid',
    roughness: 0,
    roundness: 'round',
    opacity: 100,
    cardKind,
    text: `${title}\n${subtitle}\n${body}`,
    fontFamily: 'sans',
    fontSize: 12.5,
    textAlign: 'left',
    updatedAt: Date.now(),
  };
}

export function arrow(
  from: DrawElement,
  to: DrawElement,
  opts: { label?: string; dashed?: boolean; elbowed?: boolean; color?: string } = {}
): DrawElement {
  const fromCenter = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
  const toCenter = { x: to.x + to.width / 2, y: to.y + to.height / 2 };
  const start = getPerimeterPoint(from, toCenter, 4);
  const end = getPerimeterPoint(to, fromCenter, 4);
  const startNormal = getShapeAnchorNormal(from, start);
  const endNormal = getShapeAnchorNormal(to, end);
  const built = buildConnectorPoints(start, end, Boolean(opts.elbowed), { startNormal, endNormal });
  const xs = built.points.map((p) => built.x + p.x);
  const ys = built.points.map((p) => built.y + p.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return {
    id: uid(),
    type: 'arrow',
    x: minX,
    y: minY,
    width: Math.max(1, Math.max(...xs) - minX),
    height: Math.max(1, Math.max(...ys) - minY),
    angle: 0,
    seed: randomSeed(),
    strokeColor: opts.color ?? '#64748b',
    backgroundColor: 'transparent',
    fillStyle: 'solid',
    strokeWidth: 1.6,
    strokeStyle: opts.dashed ? 'dashed' : 'solid',
    roughness: 0,
    roundness: 'round',
    opacity: 100,
    points: built.points.map((p) => ({ x: built.x + p.x - minX, y: built.y + p.y - minY })),
    startBinding: { elementId: from.id, focus: 0, gap: 4 },
    endBinding: { elementId: to.id, focus: 0, gap: 4 },
    startArrowhead: 'none',
    endArrowhead: 'arrow',
    elbowed: Boolean(opts.elbowed),
    text: opts.label ?? '',
    fontFamily: 'sans',
    fontSize: 12,
    textAlign: 'center',
    updatedAt: Date.now(),
  };
}
