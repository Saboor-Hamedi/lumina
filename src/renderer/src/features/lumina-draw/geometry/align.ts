import type { AlignMode, Bounds, DrawElement } from '../types/draw';
import { syncBoundConnectors } from './arrows';
import { getElementBounds, getElementCenter, getSelectionBounds, uid } from './math';

const TYPE_LABELS: Record<DrawElement['type'], string> = {
  rectangle: 'Rectangle',
  diamond: 'Decision',
  ellipse: 'Ellipse',
  frame: 'Section Frame',
  sticky: 'Sticky Note',
  card: 'Research Card',
  table: 'Table',
  arrow: 'Arrow',
  line: 'Line',
  freedraw: 'Ink Stroke',
  text: 'Text',
  image: 'Image',
};

const MIN_DISTRIBUTE_GAP = 24;

/** Human-friendly display name for an element across Layers, Inspector, Search, and Chat summaries. */
export function getElementDisplayName(el: DrawElement): string {
  const custom = el.name?.trim();
  if (custom) return custom;
  const cardTitle = el.cardTitle?.trim();
  if (cardTitle) return cardTitle;
  const textLine = el.text
    ?.split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);
  if (textLine) {
    return textLine.length > 36 ? `${textLine.slice(0, 35)}…` : textLine;
  }
  return TYPE_LABELS[el.type] ?? el.type;
}

/** Outermost group ID (`groupIds` is ordered innermost -> outermost). */
export function getOutermostGroupId(el: DrawElement): string | null {
  if (!el.groupIds || el.groupIds.length === 0) return null;
  return el.groupIds[el.groupIds.length - 1];
}

/**
 * Resolve which group an element should select as a unit given an optional active `editingGroupId`
 * (double-click group drill-in).
 * - If `editingGroupId` is null, returns the outermost group ID.
 * - If `el` belongs to `editingGroupId`, returns the immediate child group inside `editingGroupId`
 *   (or `null` if `el` is a direct member of `editingGroupId`, allowing individual selection).
 */
export function getEffectiveGroupId(
  el: DrawElement,
  editingGroupId: string | null = null
): string | null {
  const gids = el.groupIds;
  if (!gids || gids.length === 0) return null;
  if (!editingGroupId) return gids[gids.length - 1];
  const idx = gids.indexOf(editingGroupId);
  if (idx === -1) return gids[gids.length - 1];
  return idx > 0 ? gids[idx - 1] : null;
}

/** Return the next parent group above `editingGroupId`, or `null` if at top level. */
export function getParentGroupId(elements: DrawElement[], groupId: string): string | null {
  for (const el of elements) {
    const gids = el.groupIds;
    if (!gids) continue;
    const idx = gids.indexOf(groupId);
    if (idx !== -1 && idx + 1 < gids.length) {
      return gids[idx + 1];
    }
  }
  return null;
}

/** Return all non-hidden elements belonging to a specific group ID. */
export function getGroupMembers(elements: DrawElement[], groupId: string, includeHidden = false): DrawElement[] {
  return elements.filter(
    (el) => (includeHidden || !el.isHidden) && Boolean(el.groupIds?.includes(groupId))
  );
}

/**
 * Expand a set of element IDs to include every sibling in each element's effective group
 * (respecting `editingGroupId` drill-in so users can edit individual members inside a group).
 */
export function expandGroupSelection(
  elements: DrawElement[],
  ids: string[],
  editingGroupId: string | null = null
): string[] {
  const seedSet = new Set(ids);
  const groupKeys = new Set<string>();
  for (const el of elements) {
    if (!seedSet.has(el.id) || el.isHidden) continue;
    const effGroup = getEffectiveGroupId(el, editingGroupId);
    if (effGroup) groupKeys.add(effGroup);
  }
  if (groupKeys.size === 0) {
    return elements.filter((el) => seedSet.has(el.id) && !el.isHidden).map((el) => el.id);
  }
  return elements
    .filter((el) => {
      if (el.isHidden) return false;
      if (seedSet.has(el.id)) return true;
      const gids = el.groupIds;
      return Boolean(gids && gids.some((g) => groupKeys.has(g)));
    })
    .map((el) => el.id);
}

/**
 * Find unlocked, visible elements whose centers sit inside any of the given Section Frames.
 * Used when dragging a Section Frame so its contained diagram nodes move cleanly with it.
 */
export function getContainedFrameElementIds(
  elements: DrawElement[],
  frameIds: Set<string>
): string[] {
  const frames = elements.filter(
    (el) => frameIds.has(el.id) && el.type === 'frame' && !el.isLocked && !el.isHidden
  );
  if (frames.length === 0) return [];

  const contained = new Set<string>();
  const frameBoxes = frames.map((f) => ({ id: f.id, bounds: getElementBounds(f) }));

  for (const el of elements) {
    if (frameIds.has(el.id) || el.isLocked || el.isHidden) continue;
    // Skip connectors whose endpoints are outside the frame; connectors bound to contained nodes sync automatically
    if (el.type === 'arrow' || el.type === 'line') {
      const b = getElementBounds(el);
      const insideAny = frameBoxes.some(
        ({ bounds }) =>
          b.x >= bounds.x &&
          b.x + b.width <= bounds.x + bounds.width &&
          b.y >= bounds.y &&
          b.y + b.height <= bounds.y + bounds.height
      );
      if (insideAny) contained.add(el.id);
      continue;
    }

    const c = getElementCenter(el);
    const insideAny = frameBoxes.some(
      ({ bounds }) =>
        c.x >= bounds.x &&
        c.x <= bounds.x + bounds.width &&
        c.y >= bounds.y &&
        c.y <= bounds.y + bounds.height
    );
    if (insideAny) {
      contained.add(el.id);
    }
  }

  return Array.from(contained);
}

export function groupElements(
  elements: DrawElement[],
  selectedIds: string[]
): { nextElements: DrawElement[]; groupId: string | null } {
  const eligible = elements.filter(
    (el) => selectedIds.includes(el.id) && !el.isHidden
  );
  if (eligible.length < 2) return { nextElements: elements, groupId: null };

  // Avoid creating a duplicate wrapper group if all selected items already share the exact same outermost group
  const outerIds = new Set(eligible.map((el) => getOutermostGroupId(el)));
  if (outerIds.size === 1) {
    const onlyGroup = Array.from(outerIds)[0];
    if (onlyGroup) {
      const allMembers = getGroupMembers(elements, onlyGroup, true);
      if (allMembers.length === eligible.length) {
        return { nextElements: elements, groupId: onlyGroup };
      }
    }
  }

  const selSet = new Set(eligible.map((el) => el.id));
  const groupId = `grp_${uid()}`;
  const now = Date.now();
  const nextElements = elements.map((el) => {
    if (!selSet.has(el.id)) return el;
    const existing = el.groupIds ?? [];
    return { ...el, groupIds: [...existing, groupId], updatedAt: now };
  });
  return { nextElements, groupId };
}

export function ungroupElements(elements: DrawElement[], selectedIds: string[]): DrawElement[] {
  if (selectedIds.length === 0) return elements;
  const selSet = new Set(selectedIds);
  const outerGroups = new Set<string>();
  for (const el of elements) {
    if (selSet.has(el.id) && el.groupIds && el.groupIds.length > 0) {
      outerGroups.add(el.groupIds[el.groupIds.length - 1]);
    }
  }
  if (outerGroups.size === 0) return elements;

  const now = Date.now();
  return elements.map((el) => {
    if (!el.groupIds || el.groupIds.length === 0) return el;
    const nextGroups = el.groupIds.filter((g) => !outerGroups.has(g));
    if (nextGroups.length === el.groupIds.length) return el;
    return { ...el, groupIds: nextGroups.length > 0 ? nextGroups : undefined, updatedAt: now };
  });
}

interface LayoutUnit {
  key: string;
  elements: DrawElement[];
  bounds: Bounds;
}

/**
 * Partition selected unlocked elements into rigid layout units:
 * - Connectors bound to selected nodes are excluded (they auto-sync cleanly via `syncBoundConnectors`).
 * - Section Frames are excluded when their contained children are also selected (unless only frames are selected).
 * - Grouped elements move together as a single rigid bounding box so alignment/distribution never shatters groups.
 */
function buildLayoutUnits(
  elements: DrawElement[],
  selectedIds: string[],
  editingGroupId: string | null = null
): LayoutUnit[] {
  const selSet = new Set(selectedIds);
  const rawTargets = elements.filter((el) => selSet.has(el.id) && !el.isLocked && !el.isHidden);
  if (rawTargets.length === 0) return [];

  const nonFrames = rawTargets.filter((el) => el.type !== 'frame');
  const frameIds = new Set(rawTargets.filter((el) => el.type === 'frame').map((el) => el.id));
  const containedInSelectedFrames =
    frameIds.size > 0 ? new Set(getContainedFrameElementIds(elements, frameIds)) : new Set<string>();
  const hasSelectedChildrenInsideFrames = nonFrames.some((el) => containedInSelectedFrames.has(el.id));

  // Filter out bound connectors (which follow their endpoints) and parent frames when their children are selected
  const nodeIds = new Set(
    rawTargets
      .filter((el) => el.type !== 'arrow' && el.type !== 'line')
      .map((el) => el.id)
  );

  const activeTargets = rawTargets.filter((el) => {
    if ((el.type === 'arrow' || el.type === 'line') && (
      (el.startBinding && nodeIds.has(el.startBinding.elementId)) ||
      (el.endBinding && nodeIds.has(el.endBinding.elementId))
    )) {
      return false;
    }
    if (el.type === 'frame' && hasSelectedChildrenInsideFrames && nonFrames.length > 0) {
      return false;
    }
    return true;
  });

  if (activeTargets.length === 0) return [];

  // Bucket by effective group so groups stay rigid
  const unitMap = new Map<string, DrawElement[]>();
  const order: string[] = [];

  for (const el of activeTargets) {
    const effGroup = getEffectiveGroupId(el, editingGroupId);
    const key = effGroup ? `group:${effGroup}` : `el:${el.id}`;
    if (!unitMap.has(key)) {
      unitMap.set(key, []);
      order.push(key);
    }
    unitMap.get(key)!.push(el);
  }

  const units: LayoutUnit[] = [];
  for (const key of order) {
    const list = unitMap.get(key)!;
    const bounds = list.length === 1 ? getElementBounds(list[0]) : getSelectionBounds(list);
    if (bounds) {
      units.push({ key, elements: list, bounds });
    }
  }
  return units;
}

function moveDeltaToElements(
  elements: DrawElement[],
  deltas: Map<string, { dx: number; dy: number }>
): DrawElement[] {
  let anyMoved = false;
  for (const d of deltas.values()) {
    if (Math.abs(d.dx) > 1e-4 || Math.abs(d.dy) > 1e-4) {
      anyMoved = true;
      break;
    }
  }
  if (!anyMoved) return elements;

  const now = Date.now();
  const changedIds = new Set<string>();
  const next = elements.map((el) => {
    const d = deltas.get(el.id);
    if (!d || (Math.abs(d.dx) <= 1e-4 && Math.abs(d.dy) <= 1e-4)) return el;
    changedIds.add(el.id);
    return {
      ...el,
      x: el.x + d.dx,
      y: el.y + d.dy,
      updatedAt: now,
    };
  });

  return syncBoundConnectors(next, changedIds);
}

/**
 * Group-aware, connector-safe, mathematically idempotent Align, Distribute, Pack, and Match Size engine.
 *
 * Key guarantees:
 * - `distH` / `distV` are 100% idempotent: clicking repeatedly NEVER drifts or blows elements farther apart.
 *   - When items span enough space, outer endpoints remain strictly pinned (`dx = 0`) and inner gaps equalize.
 *   - When items overlap (negative available space), items cleanly untangle with `MIN_DISTRIBUTE_GAP` (24px),
 *     and every subsequent click yields exact zero delta (`dx = 0`).
 * - Groups move as atomic rigid units so alignment never tears apart grouped components.
 */
export function alignElements(
  elements: DrawElement[],
  selectedIds: string[],
  mode: AlignMode,
  editingGroupId: string | null = null
): DrawElement[] {
  if (mode === 'matchWidth' || mode === 'matchHeight') {
    const selSet = new Set(selectedIds);
    const resizable = elements.filter(
      (el) =>
        selSet.has(el.id) &&
        !el.isLocked &&
        !el.isHidden &&
        el.type !== 'arrow' &&
        el.type !== 'line' &&
        el.type !== 'freedraw'
    );
    if (resizable.length < 2) return elements;

    // Match to the first selected element's dimension (or max if equal)
    const primary = elements.find((el) => el.id === selectedIds[0] && resizable.includes(el)) ?? resizable[0];
    const targetW = primary.width;
    const targetH = primary.height;
    let changed = false;
    const changedIds = new Set<string>();
    const now = Date.now();

    const next = elements.map((el) => {
      if (!resizable.includes(el)) return el;
      if (mode === 'matchWidth' && Math.abs(el.width - targetW) > 1e-3) {
        changed = true;
        changedIds.add(el.id);
        const cx = el.x + el.width / 2;
        return { ...el, x: cx - targetW / 2, width: targetW, updatedAt: now };
      }
      if (mode === 'matchHeight' && Math.abs(el.height - targetH) > 1e-3) {
        changed = true;
        changedIds.add(el.id);
        const cy = el.y + el.height / 2;
        return { ...el, y: cy - targetH / 2, height: targetH, updatedAt: now };
      }
      return el;
    });

    return changed ? syncBoundConnectors(next, changedIds) : elements;
  }

  const units = buildLayoutUnits(elements, selectedIds, editingGroupId);
  if (units.length < 2) return elements;

  const deltas = new Map<string, { dx: number; dy: number }>();

  const setUnitDelta = (unit: LayoutUnit, dx: number, dy: number) => {
    for (const el of unit.elements) {
      deltas.set(el.id, { dx, dy });
    }
  };

  if (mode === 'distH') {
    if (units.length < 3) return elements;
    const sorted = [...units].sort((a, b) => {
      const ca = a.bounds.x + a.bounds.width / 2;
      const cb = b.bounds.x + b.bounds.width / 2;
      if (Math.abs(ca - cb) > 1e-4) return ca - cb;
      if (Math.abs(a.bounds.x - b.bounds.x) > 1e-4) return a.bounds.x - b.bounds.x;
      return a.key.localeCompare(b.key);
    });

    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const middleWidths = sorted.slice(1, -1).reduce((acc, u) => acc + u.bounds.width, 0);
    const availableSpace = last.bounds.x - (first.bounds.x + first.bounds.width) - middleWidths;
    const gap =
      availableSpace >= -1e-4
        ? Math.max(0, availableSpace) / (sorted.length - 1)
        : MIN_DISTRIBUTE_GAP;

    let cursor = first.bounds.x;
    for (let i = 0; i < sorted.length; i += 1) {
      const u = sorted[i];
      if (i === 0) {
        setUnitDelta(u, 0, 0);
      } else if (i === sorted.length - 1 && availableSpace >= -1e-4) {
        // Keep last unit strictly pinned when space is non-negative (zero floating-point drift)
        setUnitDelta(u, 0, 0);
      } else {
        setUnitDelta(u, cursor - u.bounds.x, 0);
      }
      cursor += u.bounds.width + gap;
    }
    return moveDeltaToElements(elements, deltas);
  }

  if (mode === 'distV') {
    if (units.length < 3) return elements;
    const sorted = [...units].sort((a, b) => {
      const ca = a.bounds.y + a.bounds.height / 2;
      const cb = b.bounds.y + b.bounds.height / 2;
      if (Math.abs(ca - cb) > 1e-4) return ca - cb;
      if (Math.abs(a.bounds.y - b.bounds.y) > 1e-4) return a.bounds.y - b.bounds.y;
      return a.key.localeCompare(b.key);
    });

    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const middleHeights = sorted.slice(1, -1).reduce((acc, u) => acc + u.bounds.height, 0);
    const availableSpace = last.bounds.y - (first.bounds.y + first.bounds.height) - middleHeights;
    const gap =
      availableSpace >= -1e-4
        ? Math.max(0, availableSpace) / (sorted.length - 1)
        : MIN_DISTRIBUTE_GAP;

    let cursor = first.bounds.y;
    for (let i = 0; i < sorted.length; i += 1) {
      const u = sorted[i];
      if (i === 0) {
        setUnitDelta(u, 0, 0);
      } else if (i === sorted.length - 1 && availableSpace >= -1e-4) {
        setUnitDelta(u, 0, 0);
      } else {
        setUnitDelta(u, 0, cursor - u.bounds.y);
      }
      cursor += u.bounds.height + gap;
    }
    return moveDeltaToElements(elements, deltas);
  }

  if (mode === 'packH') {
    const sorted = [...units].sort((a, b) => {
      const ca = a.bounds.x + a.bounds.width / 2;
      const cb = b.bounds.x + b.bounds.width / 2;
      if (Math.abs(ca - cb) > 1e-4) return ca - cb;
      return a.key.localeCompare(b.key);
    });
    let cursor = sorted[0].bounds.x;
    for (const u of sorted) {
      setUnitDelta(u, cursor - u.bounds.x, 0);
      cursor += u.bounds.width + MIN_DISTRIBUTE_GAP;
    }
    return moveDeltaToElements(elements, deltas);
  }

  if (mode === 'packV') {
    const sorted = [...units].sort((a, b) => {
      const ca = a.bounds.y + a.bounds.height / 2;
      const cb = b.bounds.y + b.bounds.height / 2;
      if (Math.abs(ca - cb) > 1e-4) return ca - cb;
      return a.key.localeCompare(b.key);
    });
    let cursor = sorted[0].bounds.y;
    for (const u of sorted) {
      setUnitDelta(u, 0, cursor - u.bounds.y);
      cursor += u.bounds.height + MIN_DISTRIBUTE_GAP;
    }
    return moveDeltaToElements(elements, deltas);
  }

  // Standard 6 edge/center alignments across atomic units
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const u of units) {
    minX = Math.min(minX, u.bounds.x);
    minY = Math.min(minY, u.bounds.y);
    maxX = Math.max(maxX, u.bounds.x + u.bounds.width);
    maxY = Math.max(maxY, u.bounds.y + u.bounds.height);
  }
  const boxCenterX = (minX + maxX) / 2;
  const boxCenterY = (minY + maxY) / 2;

  for (const u of units) {
    const b = u.bounds;
    let dx = 0;
    let dy = 0;
    if (mode === 'left') dx = minX - b.x;
    else if (mode === 'centerX') dx = boxCenterX - (b.x + b.width / 2);
    else if (mode === 'right') dx = maxX - (b.x + b.width);
    else if (mode === 'top') dy = minY - b.y;
    else if (mode === 'centerY') dy = boxCenterY - (b.y + b.height / 2);
    else if (mode === 'bottom') dy = maxY - (b.y + b.height);
    setUnitDelta(u, dx, dy);
  }

  return moveDeltaToElements(elements, deltas);
}
