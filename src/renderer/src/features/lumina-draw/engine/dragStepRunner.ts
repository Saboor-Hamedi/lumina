import { expandGroupSelection, getEffectiveGroupId } from '../geometry/align';
import {
  type AnchorPortId,
  buildConnectorPoints,
  getPerimeterPoint,
  syncBoundConnectors,
} from '../geometry/arrows';
import { computeAlignmentSnap } from '../geometry/guides';
import { elementIntersectsRect, pickElementAtPoint } from '../geometry/hitTest';
import { getElementBounds, getSelectionBounds, normalizeRect, snapValue } from '../geometry/math';
import type {
  AlignmentGuide,
  Bounds,
  DrawElement,
  EditingTextState,
  Point,
  StyleConfig,
  ToolId,
} from '../types/draw';
import { buildMirroredFreedrawStrokes } from './brushRenderer';
import {
  applyCurveHandleTransform,
  applyEndpointTransform,
  applyMoveTransform,
  applyResizeTransform,
  createElementFromStyle,
} from './dragTransforms';
import type { DragSession } from './pointerHelpers';

/**
 * Pure per-frame drag step runner invoked by `useDrawInteraction`'s rAF pointermove coalescer.
 * Handles marquee, move (with Shift axis-lock & smart alignment guides), resize, rotate,
 * curve handle, and connector endpoint drags.
 */

export interface CoalescedPointerSample {
  clientX: number;
  clientY: number;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
}

export interface DragStepCallbacks {
  drag: DragSession;
  elements: DrawElement[];
  scenePt: Point;
  sample: CoalescedPointerSample;
  zoom: number;
  snapToGrid: boolean;
  editingGroupId: string | null;
  setIsInteracting: (v: boolean) => void;
  setMarqueeBox: (b: Bounds | null) => void;
  setSelectedIds: (ids: string[]) => void;
  setAlignmentGuides: (g: AlignmentGuide[]) => void;
  setLiveElements: (els: DrawElement[]) => void;
  setTransformHud: (hud: { text: string; x: number; y: number } | null) => void;
  setSnapBindTarget: (t: DrawElement | null) => void;
  setSnapBindPoint: (p: Point | null) => void;
}

export function runCoalescedDragSample({
  drag,
  elements,
  scenePt,
  sample,
  zoom,
  snapToGrid,
  editingGroupId,
  setIsInteracting,
  setMarqueeBox,
  setSelectedIds,
  setAlignmentGuides,
  setLiveElements,
  setTransformHud,
  setSnapBindTarget,
  setSnapBindPoint,
}: DragStepCallbacks): void {
  if (drag.mode === 'marquee') {
    if (Math.hypot(sample.clientX - drag.startClientX, sample.clientY - drag.startClientY) < 3) {
      return;
    }
    const box = normalizeRect(drag.startScene.x, drag.startScene.y, scenePt.x, scenePt.y);
    setMarqueeBox(box);
    // Include locked elements in marquee selection so users can batch-select and unlock
    // multiple locked shapes at once (move/resize/delete still guard against `isLocked`).
    const hits = elements
      .filter((el) => !el.isHidden && elementIntersectsRect(el, box))
      .map((el) => el.id);
    const expanded = expandGroupSelection(elements, hits, editingGroupId);
    setSelectedIds(
      drag.additive ? Array.from(new Set([...drag.baseSelected, ...expanded])) : expanded
    );
    return;
  }

  if (drag.mode === 'move') {
    if (
      !drag.didMove &&
      Math.hypot(sample.clientX - drag.startClientX, sample.clientY - drag.startClientY) < 3
    ) {
      return;
    }
    if (!drag.didMove) {
      drag.didMove = true;
      setIsInteracting(true);
    }
    let dx = snapValue(scenePt.x - drag.startScene.x, snapToGrid);
    let dy = snapValue(scenePt.y - drag.startScene.y, snapToGrid);

    let axisLock: 'x' | 'y' | null = null;
    if (sample.shiftKey) {
      if (Math.abs(dx) >= Math.abs(dy)) {
        dy = 0;
        axisLock = 'x';
      } else {
        dx = 0;
        axisLock = 'y';
      }
    }

    if (!snapToGrid && !sample.ctrlKey && !sample.metaKey) {
      const snapRes = computeAlignmentSnap(
        {
          x: drag.origBox.x + dx,
          y: drag.origBox.y + dy,
          width: drag.origBox.width,
          height: drag.origBox.height,
        },
        drag.baseElements,
        drag.movingIds,
        zoom
      );
      const rawX = drag.origBox.x + dx;
      const rawY = drag.origBox.y + dy;
      const release = 10 / Math.max(0.25, zoom);
      if (drag.snapX !== undefined && Math.abs(drag.snapX - rawX) > release) drag.snapX = undefined;
      if (drag.snapY !== undefined && Math.abs(drag.snapY - rawY) > release) drag.snapY = undefined;
      if (axisLock !== 'y') {
        if (drag.snapX === undefined && (snapRes.snapDx !== 0 || snapRes.guides.some((g) => g.orientation === 'vertical' && g.kind === 'align'))) {
          drag.snapX = rawX + snapRes.snapDx;
        }
        dx += drag.snapX === undefined ? 0 : drag.snapX - rawX;
      } else drag.snapX = undefined;
      if (axisLock !== 'x') {
        if (drag.snapY === undefined && (snapRes.snapDy !== 0 || snapRes.guides.some((g) => g.orientation === 'horizontal' && g.kind === 'align'))) {
          drag.snapY = rawY + snapRes.snapDy;
        }
        dy += drag.snapY === undefined ? 0 : drag.snapY - rawY;
      } else drag.snapY = undefined;
      setAlignmentGuides(snapRes.guides);
    } else {
      drag.snapX = undefined;
      drag.snapY = undefined;
      setAlignmentGuides([]);
    }

    if (!drag.lastDelta || drag.lastDelta.x !== dx || drag.lastDelta.y !== dy) {
      // Always transform the pointer-down scene, including bound connectors.
      // Re-routing an already transformed path on each frame accumulates drift.
      setLiveElements(applyMoveTransform(drag.baseElements, drag.origPositions, drag.movingIds, dx, dy));
      drag.lastDelta = { x: dx, y: dy };
    }
    const nx = Math.round(drag.origBox.x + dx);
    const ny = Math.round(drag.origBox.y + dy);
    const hudLabel =
      axisLock === 'x'
        ? `↔ ${Math.round(dx) >= 0 ? '+' : ''}${Math.round(dx)}px`
        : axisLock === 'y'
          ? `↕ ${Math.round(dy) >= 0 ? '+' : ''}${Math.round(dy)}px`
          : `${nx}, ${ny}`;
    setTransformHud({
      text: hudLabel,
      x: drag.origBox.x + dx + drag.origBox.width / 2,
      y: drag.origBox.y + dy + drag.origBox.height,
    });
    return;
  }

  if (drag.mode === 'resize') {
    const nextEls = applyResizeTransform(
      drag.snapshot,
      drag.origMap,
      drag.origBox,
      drag.handle,
      drag.targetIds,
      scenePt,
      snapToGrid,
      sample.shiftKey
    );
    setLiveElements(nextEls);
    const targetEls = nextEls.filter((el) => drag.targetIds.includes(el.id));
    const b = getSelectionBounds(targetEls);
    if (b) {
      setTransformHud({
        text: `${Math.round(b.width)} × ${Math.round(b.height)}`,
        x: b.x + b.width / 2,
        y: b.y + b.height,
      });
    }
    return;
  }

  if (drag.mode === 'rotate') {
    let ang =
      Math.atan2(scenePt.y - drag.center.y, scenePt.x - drag.center.x) + drag.startAngleOffset;
    if (sample.shiftKey) ang = Math.round(ang / (Math.PI / 12)) * (Math.PI / 12);
    const changedSet = new Set([drag.elementId]);
    const nextEls = syncBoundConnectors(
      drag.snapshot.map((el) => (el.id === drag.elementId ? { ...el, angle: ang } : el)),
      changedSet
    );
    setLiveElements(nextEls);
    const deg = Math.round((((ang * 180) / Math.PI) % 360 + 360) % 360);
    const target = nextEls.find((el) => el.id === drag.elementId);
    if (target) {
      const b = getElementBounds(target);
      setTransformHud({ text: `${deg}°`, x: b.x + b.width / 2, y: b.y + b.height });
    }
    return;
  }

  if (drag.mode === 'curve') {
    setLiveElements(applyCurveHandleTransform(drag.snapshot, drag.elementId, scenePt));
    return;
  }

  if (drag.mode === 'endpoint') {
    const res = applyEndpointTransform(
      drag.snapshot,
      drag.elementId,
      drag.endKey,
      scenePt,
      snapToGrid,
      zoom
    );
    setLiveElements(res.nextElements);
    setSnapBindTarget(res.bindTarget);
    setSnapBindPoint(res.bindPoint);
  }
}

export interface CanvasDoubleClickArgs {
  elements: DrawElement[];
  scenePt: Point;
  zoom: number;
  selectedIds: string[];
  editingGroupId: string | null;
  styleConfig: StyleConfig;
  setEditingGroupId: (id: string | null) => void;
  setSelectedIds: (ids: string[]) => void;
  setLiveElements: (els: DrawElement[]) => void;
  onStartEditText: (state: EditingTextState) => void;
}

/**
 * Handles double-click on the canvas:
 * - Drills into a grouped selection when double-clicking a group child
 * - Opens inline text editing on text/shapes/frames/stickies/cards/connectors
 * - Creates a new standalone text label on empty canvas
 */
export function runCanvasDoubleClick({
  elements,
  scenePt,
  zoom,
  selectedIds,
  editingGroupId,
  styleConfig,
  setEditingGroupId,
  setSelectedIds,
  setLiveElements,
  onStartEditText,
}: CanvasDoubleClickArgs): void {
  const tol = 8 / zoom;
  const hit = pickElementAtPoint(elements, scenePt, tol, selectedIds);
  if (hit) {
    if (hit.isLocked) return;

    const effGroup = getEffectiveGroupId(hit, editingGroupId);
    if (effGroup && selectedIds.length > 1) {
      setEditingGroupId(effGroup);
      setSelectedIds(expandGroupSelection(elements, [hit.id], effGroup));
      return;
    }

    if (
      hit.type === 'text' ||
      hit.type === 'rectangle' ||
      hit.type === 'diamond' ||
      hit.type === 'ellipse' ||
      hit.type === 'frame' ||
      hit.type === 'sticky' ||
      hit.type === 'card' ||
      hit.type === 'table' ||
      hit.type === 'arrow' ||
      hit.type === 'line'
    ) {
      setSelectedIds([hit.id]);
      const initialText =
        hit.type === 'card'
          ? [hit.cardTitle, hit.text].filter(Boolean).join('\n')
          : hit.text ?? '';
      onStartEditText({ elementId: hit.id, initialText, isNewTextElement: false });
    }
    return;
  }

  const el: DrawElement = {
    ...createElementFromStyle('text', scenePt.x, scenePt.y, styleConfig),
    textAlign: 'left',
    width: 84,
    height: Math.round(styleConfig.fontSize * 1.4),
    text: '',
  };
  setLiveElements([...elements, el]);
  setSelectedIds([el.id]);
  setEditingGroupId(null);
  onStartEditText({ elementId: el.id, initialText: '', isNewTextElement: true });
}

export interface PointerUpCommitArgs {
  drag: DragSession;
  elements: DrawElement[];
  activeTool: ToolId;
  toolLocked: boolean;
  spacePressed: boolean;
  styleConfig: StyleConfig;
  symmetryAxis?: Point;
  setCursorStyle: (cursor: string) => void;
  setEraseHoverIds: (ids: Set<string>) => void;
  setSelectedIds: (updater: string[] | ((prev: string[]) => string[])) => void;
  setLiveElements: (els: DrawElement[]) => void;
  setActiveTool: (tool: ToolId) => void;
  commitSnapshot: (prev: DrawElement[], next: DrawElement[]) => void;
  onManualEdit?: () => void;
  onStartEditText: (state: EditingTextState) => void;
}

/**
 * Click-to-spawn helper: when the user clicks a shape's quick-link port dot without dragging,
 * creates a matching sibling shape offset 96px along the port normal and connects them with a bound arrow.
 */
function spawnConnectedNodeFromPort(
  snapshot: DrawElement[],
  sourceInfo: { elementId: string; portId: AnchorPortId; normal: Point; focus: number },
  styleConfig: StyleConfig
): { nextElements: DrawElement[]; newNode: DrawElement } | null {
  const source = snapshot.find((el) => el.id === sourceInfo.elementId);
  if (!source) return null;

  const sb = getElementBounds(source);
  const w = Math.max(104, Math.round(sb.width));
  const h = Math.max(56, Math.round(sb.height));
  const gap = 96;

  // Pick a matching sibling shape type (rectangles/ellipses/diamonds/stickies clone themselves; other types spawn a rectangle).
  const spawnType: DrawElement['type'] =
    source.table || source.type === 'table' ? 'table' :
    source.type === 'ellipse' || source.type === 'diamond' || source.type === 'sticky' ||
    source.type === 'rectangle' || source.type === 'card' || source.type === 'frame'
      ? source.type
      : 'rectangle';

  const nx = sourceInfo.normal.x;
  const ny = sourceInfo.normal.y;
  const srcCx = sb.x + sb.width / 2;
  const srcCy = sb.y + sb.height / 2;
  const targetCx = srcCx + nx * (sb.width / 2 + gap + w / 2);
  const targetCy = srcCy + ny * (sb.height / 2 + gap + h / 2);
  const targetX = Math.round(targetCx - w / 2);
  const targetY = Math.round(targetCy - h / 2);

  const inheritedStyle: StyleConfig = {
    ...styleConfig,
    strokeColor: source.strokeColor,
    backgroundColor: source.backgroundColor,
    fillStyle: source.fillStyle,
    strokeWidth: source.strokeWidth,
    strokeStyle: source.strokeStyle,
    roughness: source.roughness,
    roundness: source.roundness,
    opacity: source.opacity,
    fontFamily: source.fontFamily ?? styleConfig.fontFamily,
    fontSize: source.fontSize ?? styleConfig.fontSize,
  };

  const baseNode = createElementFromStyle(spawnType, targetX, targetY, inheritedStyle);
  const newNode: DrawElement = {
    ...baseNode,
    x: targetX,
    y: targetY,
    width: w,
    height: h,
    text: spawnType === 'table' ? source.text : '',
    shapeVariant: spawnType === 'rectangle' ? source.shapeVariant : undefined,
    tableColumnWidths: spawnType === 'table' ? source.tableColumnWidths?.slice() : undefined,
    tableRowHeights: spawnType === 'table' ? source.tableRowHeights?.slice() : undefined,
    cardTitle: spawnType === 'card' ? source.cardTitle : undefined,
  };

  const oppositeFocus = Math.atan2(-ny, -nx);
  const startAbs = getPerimeterPoint(source, { x: targetCx, y: targetCy }, 6, sourceInfo.focus);
  const endAbs = getPerimeterPoint(newNode, { x: srcCx, y: srcCy }, 6, oppositeFocus);
  const elbowed = Boolean(styleConfig.elbowed);
  const routed = buildConnectorPoints(startAbs, endAbs, elbowed);
  const arrowBase = createElementFromStyle('arrow', routed.x, routed.y, styleConfig);
  const arrow: DrawElement = {
    ...arrowBase,
    x: routed.x,
    y: routed.y,
    points: routed.points,
    width: Math.abs(endAbs.x - startAbs.x),
    height: Math.abs(endAbs.y - startAbs.y),
    elbowed,
    startBinding: { elementId: source.id, focus: sourceInfo.focus, gap: 6 },
    endBinding: { elementId: newNode.id, focus: oppositeFocus, gap: 6 },
    startArrowhead: styleConfig.startArrowhead,
    endArrowhead: styleConfig.endArrowhead === 'none' ? 'arrow' : styleConfig.endArrowhead,
  };

  return {
    nextElements: [...snapshot, newNode, arrow],
    newNode,
  };
}

/** Finalizes an active drag session on pointer-up, committing undo snapshots when changed. */
export function finalizePointerUpDrag({
  drag,
  elements,
  activeTool,
  toolLocked,
  spacePressed,
  styleConfig,
  symmetryAxis,
  setCursorStyle,
  setEraseHoverIds,
  setSelectedIds,
  setLiveElements,
  setActiveTool,
  commitSnapshot,
  onManualEdit,
  onStartEditText,
}: PointerUpCommitArgs): void {
  if (drag.mode === 'pan' || drag.mode === 'pinch') {
    setCursorStyle(activeTool === 'hand' || spacePressed ? 'grab' : 'default');
    return;
  }

  if (drag.mode === 'erase') {
    if (drag.markedIds.size > 0) {
      const next = drag.snapshot.filter((el) => !drag.markedIds.has(el.id));
      commitSnapshot(drag.snapshot, next);
      onManualEdit?.();
      setSelectedIds((prev) => prev.filter((id) => !drag.markedIds.has(id)));
    }
    setEraseHoverIds(new Set());
    return;
  }

  if (drag.mode === 'move') {
    if (!drag.didMove) {
      if (drag.altClone) setLiveElements(drag.snapshot);
      if (drag.pendingClickIds) setSelectedIds(drag.pendingClickIds);
      return;
    }
    if (elements !== drag.snapshot) {
      commitSnapshot(drag.snapshot, elements);
      onManualEdit?.();
    }
    return;
  }

  if (
    drag.mode === 'resize' ||
    drag.mode === 'rotate' ||
    drag.mode === 'endpoint' ||
    drag.mode === 'curve'
  ) {
    if (elements !== drag.snapshot) {
      commitSnapshot(drag.snapshot, elements);
      onManualEdit?.();
    }
    return;
  }

  if (drag.mode === 'create') {
    const created = elements.find((el) => el.id === drag.elementId);
    let tooTiny = !created;
    if (created) {
      if (created.type === 'freedraw') tooTiny = (created.points?.length ?? 0) < 1;
      else if (created.type === 'arrow' || created.type === 'line') {
        const pts = created.points ?? [];
        const p0 = pts[0] ?? { x: 0, y: 0 };
        const pN = pts[pts.length - 1] ?? p0;
        tooTiny = Math.hypot(pN.x - p0.x, pN.y - p0.y) < 8;
      } else {
        tooTiny = created.width < 8 && created.height < 8;
      }
    }
    if (created?.table && tooTiny) {
      const sized = elements.map((item) =>
        item.id === created.id ? { ...item, width: 280, height: 100 } : item
      );
      commitSnapshot(drag.snapshot, sized);
      onManualEdit?.();
      setSelectedIds([created.id]);
      if (!toolLocked) setActiveTool('select');
    } else if (created && (created.type === 'sticky' || created.type === 'card') && tooTiny) {
      const defW = created.type === 'sticky' ? 210 : 256;
      const defH = created.type === 'sticky' ? 150 : 124;
      const sized = elements.map((item) =>
        item.id === created.id ? { ...item, width: defW, height: defH } : item
      );
      commitSnapshot(drag.snapshot, sized);
      onManualEdit?.();
      setSelectedIds([created.id]);
      if (!toolLocked) setActiveTool('select');
      onStartEditText({
        elementId: created.id,
        initialText: created.type === 'card' ? `${created.cardTitle ?? 'Research Insight'}\n` : '',
        isNewTextElement: false,
      });
    } else if (tooTiny && drag.fromQuickLink && drag.quickLinkSource) {
      const spawned = spawnConnectedNodeFromPort(drag.snapshot, drag.quickLinkSource, styleConfig);
      if (spawned) {
        commitSnapshot(drag.snapshot, spawned.nextElements);
        onManualEdit?.();
        setSelectedIds([spawned.newNode.id]);
      } else {
        setLiveElements(drag.snapshot);
      }
    } else if (tooTiny || !created) {
      setLiveElements(drag.snapshot);
      if (!drag.fromQuickLink) setSelectedIds([]);
    } else {
      const mirrored =
        created.type === 'freedraw' && styleConfig.symmetryMode !== 'none' && symmetryAxis
          ? buildMirroredFreedrawStrokes(created, styleConfig.symmetryMode, symmetryAxis)
          : [];
      const finalElements = mirrored.length > 0 ? [...elements, ...mirrored] : elements;
      commitSnapshot(drag.snapshot, finalElements);
      onManualEdit?.();
      if (drag.fromQuickLink) {
        setSelectedIds([created.id]);
      } else if (activeTool === 'freedraw') {
        setSelectedIds([]);
      } else if (!toolLocked) {
        setSelectedIds([created.id]);
        setActiveTool('select');
      } else {
        setSelectedIds([]);
      }
    }
  }
}
