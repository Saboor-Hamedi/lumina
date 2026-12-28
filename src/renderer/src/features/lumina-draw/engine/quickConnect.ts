import { DEFAULT_STYLE } from '../constants/defaults';
import { findBindTarget, getShapeQuickPorts } from '../geometry/arrows';
import { randomSeed, uid } from '../geometry/math';
import type { DrawElement } from '../types/draw';

export type CardinalSide = 'n' | 'e' | 's' | 'w';

const OPPOSITE: Record<CardinalSide, CardinalSide> = { n: 's', e: 'w', s: 'n', w: 'e' };

function getCardinalPoint(el: DrawElement, side: CardinalSide): { x: number; y: number } {
  const ports = getShapeQuickPorts(el, 0, 6);
  const found = ports.find((p) => p.id === side);
  if (found) return { x: found.perimeterX, y: found.perimeterY };
  return { x: el.x + el.width / 2, y: el.y + el.height / 2 };
}

function makeBoundArrow(
  source: DrawElement,
  target: DrawElement,
  side: CardinalSide
): DrawElement {
  const startPt = getCardinalPoint(source, side);
  const endPt = getCardinalPoint(target, OPPOSITE[side]);
  const dx = endPt.x - startPt.x;
  const dy = endPt.y - startPt.y;

  return {
    id: uid(),
    type: 'arrow',
    x: startPt.x,
    y: startPt.y,
    width: Math.abs(dx),
    height: Math.abs(dy),
    angle: 0,
    strokeColor: source.strokeColor || DEFAULT_STYLE.strokeColor,
    backgroundColor: 'transparent',
    fillStyle: 'solid',
    strokeWidth: 2,
    strokeStyle: 'solid',
    roughness: 0,
    roundness: 'round',
    opacity: 100,
    fontFamily: 'sans',
    fontSize: 13,
    textAlign: 'center',
    startArrowhead: 'none',
    endArrowhead: 'arrow',
    points: [
      { x: 0, y: 0 },
      { x: dx, y: dy },
    ],
    startBinding: { elementId: source.id, focus: 0, gap: 6 },
    endBinding: { elementId: target.id, focus: 0, gap: 6 },
    seed: randomSeed(),
    isLocked: false,
    isHidden: false,
    groupIds: [],
    updatedAt: Date.now(),
  };
}

/**
 * Draw.io-style quick-connect helper for shapes, live Notes, and PDF cards.
 * - Click a cardinal arrow (`n`/`e`/`s`/`w`) to spawn & link a new node in that direction.
 * - Drag from a cardinal arrow onto another element to connect them with a bound arrow.
 */
export function buildQuickConnectElements(
  source: DrawElement,
  side: CardinalSide,
  allElements: DrawElement[],
  dropScenePoint?: { x: number; y: number }
): DrawElement[] {
  if (dropScenePoint) {
    const hit = findBindTarget(dropScenePoint, allElements, new Set([source.id]), 28);
    if (hit?.element) {
      return [makeBoundArrow(source, hit.element, side)];
    }
  }

  const gap = 88;
  const isTable = source.table || source.type === 'table';
  const w = isTable ? source.width : 180;
  const h = isTable ? source.height : 84;
  const type: DrawElement['type'] = isTable ? 'table' :
    ['rectangle', 'diamond', 'ellipse', 'sticky', 'card', 'frame'].includes(source.type)
      ? source.type : 'rectangle';
  const nx =
    side === 'e'
      ? source.x + source.width + gap
      : side === 'w'
        ? source.x - gap - w
        : source.x + (source.width - w) / 2;
  const ny =
    side === 's'
      ? source.y + source.height + gap
      : side === 'n'
        ? source.y - gap - h
        : source.y + (source.height - h) / 2;

  const newNode: DrawElement = {
    id: uid(),
    type,
    shapeVariant: type === 'rectangle' ? source.shapeVariant : undefined,
    table: isTable ? true : undefined,
    tableColumnWidths: isTable ? source.tableColumnWidths?.slice() : undefined,
    tableRowHeights: isTable ? source.tableRowHeights?.slice() : undefined,
    x: Math.round(nx),
    y: Math.round(ny),
    width: w,
    height: h,
    angle: 0,
    strokeColor: source.strokeColor || DEFAULT_STYLE.strokeColor,
    backgroundColor: source.backgroundColor || 'transparent',
    fillStyle: 'solid',
    strokeWidth: 1.5,
    strokeStyle: 'solid',
    roughness: 0,
    roundness: 'round',
    opacity: 100,
    fontFamily: 'sans',
    fontSize: 14,
    textAlign: 'center',
    text: isTable ? source.text : '',
    cardTitle: type === 'card' ? 'Knowledge Card' : undefined,
    seed: randomSeed(),
    isLocked: false,
    isHidden: false,
    groupIds: [],
    updatedAt: Date.now(),
  };

  return [newNode, makeBoundArrow(source, newNode, side)];
}
