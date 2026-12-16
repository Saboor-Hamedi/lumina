import type { AlignmentGuide, Bounds, DrawElement } from '../types/draw';
import { getElementBounds } from './math';

export interface SnapResult {
  snapDx: number;
  snapDy: number;
  guides: AlignmentGuide[];
}

function verticalOverlap(a: Bounds, b: Bounds): boolean {
  return Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > -24;
}

function horizontalOverlap(a: Bounds, b: Bounds): boolean {
  return Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > -24;
}

/**
 * Compute magnetic edge/center alignment snapping AND equal-spacing guides against
 * non-selected visible shapes, emitting crisp guide lines with optional pixel-gap labels.
 */
export function computeAlignmentSnap(
  movingBox: Bounds,
  elements: DrawElement[],
  movingIds: Set<string>,
  zoom: number
): SnapResult {
  const threshold = 6 / Math.max(0.25, zoom);

  const mLeft = movingBox.x;
  const mCenterX = movingBox.x + movingBox.width / 2;
  const mRight = movingBox.x + movingBox.width;
  const mTop = movingBox.y;
  const mCenterY = movingBox.y + movingBox.height / 2;
  const mBottom = movingBox.y + movingBox.height;

  let bestDx = Infinity;
  let bestXMatch: { targetX: number; refBounds: Bounds } | null = null;
  let bestDy = Infinity;
  let bestYMatch: { targetY: number; refBounds: Bounds } | null = null;

  const refBoxes: Bounds[] = [];

  for (const el of elements) {
    if (movingIds.has(el.id) || el.isHidden) continue;
    const b = getElementBounds(el);
    if (el.type !== 'arrow' && el.type !== 'line' && el.type !== 'freedraw') {
      refBoxes.push(b);
    }

    const tXs = [b.x, b.x + b.width / 2, b.x + b.width];
    const tYs = [b.y, b.y + b.height / 2, b.y + b.height];

    for (const mx of [mLeft, mCenterX, mRight]) {
      for (const tx of tXs) {
        const diff = tx - mx;
        if (Math.abs(diff) <= threshold && Math.abs(diff) < Math.abs(bestDx)) {
          bestDx = diff;
          bestXMatch = { targetX: tx, refBounds: b };
        }
      }
    }

    for (const my of [mTop, mCenterY, mBottom]) {
      for (const ty of tYs) {
        const diff = ty - my;
        if (Math.abs(diff) <= threshold && Math.abs(diff) < Math.abs(bestDy)) {
          bestDy = diff;
          bestYMatch = { targetY: ty, refBounds: b };
        }
      }
    }
  }

  let snapDx = Number.isFinite(bestDx) ? bestDx : 0;
  let snapDy = Number.isFinite(bestDy) ? bestDy : 0;
  const guides: AlignmentGuide[] = [];

  // Equal-spacing horizontal snap when moving box sits horizontally between two neighbors
  if (!bestXMatch && refBoxes.length >= 2) {
    const rowPeers = refBoxes.filter((b) => verticalOverlap(movingBox, b));
    let nearestLeft: Bounds | null = null;
    let nearestRight: Bounds | null = null;
    for (const b of rowPeers) {
      if (b.x + b.width <= mLeft + threshold) {
        if (!nearestLeft || b.x + b.width > nearestLeft.x + nearestLeft.width) nearestLeft = b;
      } else if (b.x >= mRight - threshold) {
        if (!nearestRight || b.x < nearestRight.x) nearestRight = b;
      }
    }
    if (nearestLeft && nearestRight) {
      const gapSpace = nearestRight.x - (nearestLeft.x + nearestLeft.width) - movingBox.width;
      if (gapSpace >= 4) {
        const idealLeft = nearestLeft.x + nearestLeft.width + gapSpace / 2;
        const diff = idealLeft - mLeft;
        if (Math.abs(diff) <= threshold) {
          snapDx = diff;
          const midY = movingBox.y + snapDy + movingBox.height / 2;
          const gapPx = Math.round(gapSpace / 2);
          guides.push(
            {
              orientation: 'horizontal',
              pos: midY,
              start: nearestLeft.x + nearestLeft.width,
              end: idealLeft,
              kind: 'spacing',
              label: `${gapPx}px`,
            },
            {
              orientation: 'horizontal',
              pos: midY,
              start: idealLeft + movingBox.width,
              end: nearestRight.x,
              kind: 'spacing',
              label: `${gapPx}px`,
            }
          );
        }
      }
    }
  }

  // Equal-spacing vertical snap when moving box sits vertically between two neighbors
  if (!bestYMatch && refBoxes.length >= 2) {
    const colPeers = refBoxes.filter((b) => horizontalOverlap(movingBox, b));
    let nearestTop: Bounds | null = null;
    let nearestBottom: Bounds | null = null;
    for (const b of colPeers) {
      if (b.y + b.height <= mTop + threshold) {
        if (!nearestTop || b.y + b.height > nearestTop.y + nearestTop.height) nearestTop = b;
      } else if (b.y >= mBottom - threshold) {
        if (!nearestBottom || b.y < nearestBottom.y) nearestBottom = b;
      }
    }
    if (nearestTop && nearestBottom) {
      const gapSpace = nearestBottom.y - (nearestTop.y + nearestTop.height) - movingBox.height;
      if (gapSpace >= 4) {
        const idealTop = nearestTop.y + nearestTop.height + gapSpace / 2;
        const diff = idealTop - mTop;
        if (Math.abs(diff) <= threshold) {
          snapDy = diff;
          const midX = movingBox.x + snapDx + movingBox.width / 2;
          const gapPx = Math.round(gapSpace / 2);
          guides.push(
            {
              orientation: 'vertical',
              pos: midX,
              start: nearestTop.y + nearestTop.height,
              end: idealTop,
              kind: 'spacing',
              label: `${gapPx}px`,
            },
            {
              orientation: 'vertical',
              pos: midX,
              start: idealTop + movingBox.height,
              end: nearestBottom.y,
              kind: 'spacing',
              label: `${gapPx}px`,
            }
          );
        }
      }
    }
  }

  if (bestXMatch) {
    const minY = Math.min(movingBox.y + snapDy, bestXMatch.refBounds.y) - 16 / zoom;
    const maxY =
      Math.max(
        movingBox.y + movingBox.height + snapDy,
        bestXMatch.refBounds.y + bestXMatch.refBounds.height
      ) +
      16 / zoom;
    guides.push({
      orientation: 'vertical',
      pos: bestXMatch.targetX,
      start: minY,
      end: maxY,
      kind: 'align',
    });
  }

  if (bestYMatch) {
    const minX = Math.min(movingBox.x + snapDx, bestYMatch.refBounds.x) - 16 / zoom;
    const maxX =
      Math.max(
        movingBox.x + movingBox.width + snapDx,
        bestYMatch.refBounds.x + bestYMatch.refBounds.width
      ) +
      16 / zoom;
    guides.push({
      orientation: 'horizontal',
      pos: bestYMatch.targetY,
      start: minX,
      end: maxX,
      kind: 'align',
    });
  }

  return { snapDx, snapDy, guides };
}
