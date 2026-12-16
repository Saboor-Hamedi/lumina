import { getOutermostGroupId } from './align';
import { syncBoundConnectors } from './arrows';
import { getElementBounds, getSelectionBounds } from './math';
import type { Bounds, DrawElement } from '../types/draw';

const LAYOUTABLE_TYPES = new Set<DrawElement['type']>([
  'rectangle',
  'diamond',
  'ellipse',
  'sticky',
  'card',
  'text',
  'image',
]);

interface LayoutNodeUnit {
  key: string;
  elements: DrawElement[];
  bounds: Bounds;
}

/**
 * Tidy & auto-layout connected diagram nodes into clean topological layers
 * (left-to-right or top-to-bottom), preserving element sizes & atomic groups,
 * skipping hidden/locked items, and re-anchoring all bound arrows.
 */
export function autoLayoutElements(
  elements: DrawElement[],
  selectedIds: string[],
  direction: 'LR' | 'TB' = 'LR'
): DrawElement[] {
  const scopeIds =
    selectedIds.length >= 2
      ? new Set(selectedIds)
      : new Set(
          elements
            .filter((el) => LAYOUTABLE_TYPES.has(el.type) && !el.isLocked && !el.isHidden)
            .map((el) => el.id)
        );

  const rawNodes = elements.filter(
    (el) => scopeIds.has(el.id) && LAYOUTABLE_TYPES.has(el.type) && !el.isLocked && !el.isHidden
  );
  if (rawNodes.length < 2) return elements;

  // Cluster grouped elements as atomic units so auto-layout never tears groups apart
  const unitMap = new Map<string, DrawElement[]>();
  const unitOrder: string[] = [];
  const elementToUnit = new Map<string, string>();

  for (const el of rawNodes) {
    const outerGroup = getOutermostGroupId(el);
    const key = outerGroup ? `group:${outerGroup}` : `el:${el.id}`;
    if (!unitMap.has(key)) {
      unitMap.set(key, []);
      unitOrder.push(key);
    }
    unitMap.get(key)!.push(el);
    elementToUnit.set(el.id, key);
  }

  const units: LayoutNodeUnit[] = [];
  for (const key of unitOrder) {
    const list = unitMap.get(key)!;
    const bounds = list.length === 1 ? getElementBounds(list[0]) : getSelectionBounds(list);
    if (bounds) {
      units.push({ key, elements: list, bounds });
    }
  }
  if (units.length < 2) return elements;

  const inDegree = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  for (const u of units) {
    inDegree.set(u.key, 0);
    outgoing.set(u.key, []);
  }

  for (const el of elements) {
    if ((el.type !== 'arrow' && el.type !== 'line') || el.isHidden) continue;
    const srcUnit = el.startBinding?.elementId ? elementToUnit.get(el.startBinding.elementId) : undefined;
    const dstUnit = el.endBinding?.elementId ? elementToUnit.get(el.endBinding.elementId) : undefined;
    if (srcUnit && dstUnit && srcUnit !== dstUnit) {
      outgoing.get(srcUnit)?.push(dstUnit);
      inDegree.set(dstUnit, (inDegree.get(dstUnit) ?? 0) + 1);
    }
  }

  const hasEdges = Array.from(inDegree.values()).some((d) => d > 0);

  let anchorX = Infinity;
  let anchorY = Infinity;
  for (const u of units) {
    anchorX = Math.min(anchorX, u.bounds.x);
    anchorY = Math.min(anchorY, u.bounds.y);
  }

  const unitDeltas = new Map<string, { dx: number; dy: number }>();

  if (!hasEdges) {
    const cols = Math.max(2, Math.ceil(Math.sqrt(units.length)));
    const sorted = [...units].sort(
      (a, b) => (a.bounds.y - b.bounds.y) * 0.5 + (a.bounds.x - b.bounds.x)
    );
    const colGap = 36;
    const rowGap = 32;
    let curY = anchorY;
    for (let r = 0; r < Math.ceil(sorted.length / cols); r += 1) {
      const rowUnits = sorted.slice(r * cols, (r + 1) * cols);
      let curX = anchorX;
      let maxH = 0;
      for (const u of rowUnits) {
        unitDeltas.set(u.key, {
          dx: Math.round(curX) - u.bounds.x,
          dy: Math.round(curY) - u.bounds.y,
        });
        curX += u.bounds.width + colGap;
        maxH = Math.max(maxH, u.bounds.height);
      }
      curY += maxH + rowGap;
    }
  } else {
    const layerOf = new Map<string, number>();
    const queue: string[] = [];
    for (const u of units) {
      if ((inDegree.get(u.key) ?? 0) === 0) {
        layerOf.set(u.key, 0);
        queue.push(u.key);
      }
    }
    if (queue.length === 0) {
      layerOf.set(units[0].key, 0);
      queue.push(units[0].key);
    }

    let steps = 0;
    while (queue.length > 0 && steps < units.length * 16) {
      steps += 1;
      const curr = queue.shift()!;
      const cl = layerOf.get(curr) ?? 0;
      for (const next of outgoing.get(curr) ?? []) {
        const ex = layerOf.get(next);
        if (ex === undefined || (ex < cl + 1 && cl < units.length)) {
          layerOf.set(next, cl + 1);
          queue.push(next);
        }
      }
    }

    for (const u of units) {
      if (!layerOf.has(u.key)) layerOf.set(u.key, 0);
    }

    const layers = new Map<number, LayoutNodeUnit[]>();
    for (const u of units) {
      const l = layerOf.get(u.key) ?? 0;
      const list = layers.get(l) ?? [];
      list.push(u);
      layers.set(l, list);
    }

    const sortedLayers = Array.from(layers.keys()).sort((a, b) => a - b);
    const primaryGap = direction === 'LR' ? 76 : 64;
    const secondaryGap = 36;

    const layerCrossSpans = new Map<number, number>();
    let maxCrossSpan = 0;
    for (const l of sortedLayers) {
      const bucket = layers.get(l) ?? [];
      const span =
        bucket.reduce((acc, u) => acc + (direction === 'LR' ? u.bounds.height : u.bounds.width), 0) +
        Math.max(0, bucket.length - 1) * secondaryGap;
      layerCrossSpans.set(l, span);
      maxCrossSpan = Math.max(maxCrossSpan, span);
    }

    let primaryCursor = direction === 'LR' ? anchorX : anchorY;
    for (const l of sortedLayers) {
      const bucket = layers.get(l) ?? [];
      const crossSpan = layerCrossSpans.get(l) ?? 0;
      let crossCursor = (direction === 'LR' ? anchorY : anchorX) + (maxCrossSpan - crossSpan) / 2;
      let maxPrimarySize = 0;

      for (const u of bucket) {
        if (direction === 'LR') {
          unitDeltas.set(u.key, {
            dx: Math.round(primaryCursor) - u.bounds.x,
            dy: Math.round(crossCursor) - u.bounds.y,
          });
          crossCursor += u.bounds.height + secondaryGap;
          maxPrimarySize = Math.max(maxPrimarySize, u.bounds.width);
        } else {
          unitDeltas.set(u.key, {
            dx: Math.round(crossCursor) - u.bounds.x,
            dy: Math.round(primaryCursor) - u.bounds.y,
          });
          crossCursor += u.bounds.width + secondaryGap;
          maxPrimarySize = Math.max(maxPrimarySize, u.bounds.height);
        }
      }
      primaryCursor += maxPrimarySize + primaryGap;
    }
  }

  const now = Date.now();
  const changedIds = new Set<string>();
  const moved = elements.map((el) => {
    const uKey = elementToUnit.get(el.id);
    if (!uKey) return el;
    const d = unitDeltas.get(uKey);
    if (!d || (Math.abs(d.dx) <= 1e-4 && Math.abs(d.dy) <= 1e-4)) return el;
    changedIds.add(el.id);
    return { ...el, x: el.x + d.dx, y: el.y + d.dy, updatedAt: now };
  });

  if (changedIds.size === 0) return elements;
  return syncBoundConnectors(moved, changedIds);
}
