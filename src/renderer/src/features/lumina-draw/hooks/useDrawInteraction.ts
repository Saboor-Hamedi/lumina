import { useCallback, useMemo, useRef, useState } from 'react';
import type React from 'react';
import {
  applyCreateDragTransform,
  applyCurveHandleTransform,
  applyEndpointTransform,
  applyMoveTransform,
  applyResizeTransform,
  createElementFromStyle,
} from '../engine/dragTransforms';
import {
  type DragSession,
  type HoveredQuickPort,
  resolveHoverState,
  resolveSelectPointerDown,
} from '../engine/pointerHelpers';
import { expandGroupSelection, getEffectiveGroupId } from '../geometry/align';
import {
  findBindTarget,
  findMagneticPortSnap,
  getPerimeterPoint,
  syncBoundConnectors,
} from '../geometry/arrows';
import { computeAlignmentSnap } from '../geometry/guides';
import { elementIntersectsRect, pickElementAtPoint } from '../geometry/hitTest';
import {
  getElementBounds,
  getSelectionBounds,
  normalizeRect,
  snapValue,
} from '../geometry/math';
import type {
  AlignmentGuide,
  Bounds,
  Camera,
  DrawElement,
  EditingTextState,
  LaserPoint,
  Point,
  StyleConfig,
  ToolId,
} from '../types/draw';

interface UseDrawInteractionArgs {
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  elementsRef: React.MutableRefObject<DrawElement[]>;
  selectedIds: string[];
  setSelectedIds: React.Dispatch<React.SetStateAction<string[]>>;
  editingGroupId: string | null;
  setEditingGroupId: React.Dispatch<React.SetStateAction<string | null>>;
  activeTool: ToolId;
  setActiveTool: (tool: ToolId) => void;
  toolLocked: boolean;
  penOnlyDraw: boolean;
  styleConfig: StyleConfig;
  snapToGrid: boolean;
  spacePressed: boolean;
  cameraRef: React.MutableRefObject<Camera>;
  screenToScene: (sx: number, sy: number) => Point;
  panBy: (dx: number, dy: number) => void;
  zoomAtPoint: (sx: number, sy: number, nextZoom: number) => void;
  setLiveElements: (updater: DrawElement[] | ((prev: DrawElement[]) => DrawElement[])) => void;
  commitSnapshot: (prev: DrawElement[], next: DrawElement[]) => void;
  editingTextId?: string | null;
  onStartEditText: (state: EditingTextState) => void;
  onManualEdit?: () => void;
  onCloseContextMenu?: () => void;
}

interface ActivePointer {
  clientX: number;
  clientY: number;
  pointerType: string;
}

export function useDrawInteraction({
  canvasRef,
  elementsRef,
  selectedIds,
  setSelectedIds,
  editingGroupId,
  setEditingGroupId,
  activeTool,
  setActiveTool,
  toolLocked,
  penOnlyDraw,
  styleConfig,
  snapToGrid,
  spacePressed,
  cameraRef,
  screenToScene,
  panBy,
  zoomAtPoint,
  setLiveElements,
  commitSnapshot,
  editingTextId,
  onStartEditText,
  onManualEdit,
  onCloseContextMenu,
}: UseDrawInteractionArgs) {
  const dragRef = useRef<DragSession>({ mode: 'none' });
  const pointersRef = useRef<Map<number, ActivePointer>>(new Map());
  const [marqueeBox, setMarqueeBox] = useState<Bounds | null>(null);
  const [snapBindTarget, setSnapBindTarget] = useState<DrawElement | null>(null);
  const [snapBindPoint, setSnapBindPoint] = useState<Point | null>(null);
  const [hoveredElementId, setHoveredElementId] = useState<string | null>(null);
  const [hoveredQuickPort, setHoveredQuickPort] = useState<HoveredQuickPort | null>(null);
  const [isInteracting, setIsInteracting] = useState<boolean>(false);
  const [transformHud, setTransformHud] = useState<{ text: string; x: number; y: number } | null>(null);
  const [alignmentGuides, setAlignmentGuides] = useState<AlignmentGuide[]>([]);
  const [eraseHoverIds, setEraseHoverIds] = useState<Set<string>>(() => new Set());
  const [laserPoints, setLaserPoints] = useState<LaserPoint[]>([]);
  const [cursorStyle, setCursorStyle] = useState<string>('default');

  const getLocalScreenPoint = (e: { clientX: number; clientY: number }): Point => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return { x: e.clientX, y: e.clientY };
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const clearTransientOverlays = useCallback(() => {
    setMarqueeBox(null);
    setSnapBindTarget(null);
    setSnapBindPoint(null);
    setTransformHud(null);
    setAlignmentGuides([]);
    setIsInteracting(false);
  }, []);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      onCloseContextMenu?.();
      if (e.button !== 0 && e.button !== 1 && e.pointerType === 'mouse') return;

      // Let clicking canvas while a text editor is open finish committing via blur cleanly without spawning duplicates
      if (editingTextId) return;

      if (activeTool !== 'text') {
        e.currentTarget.setPointerCapture(e.pointerId);
      }
      pointersRef.current.set(e.pointerId, {
        clientX: e.clientX,
        clientY: e.clientY,
        pointerType: e.pointerType,
      });

      if (pointersRef.current.size === 2) {
        const prevDrag = dragRef.current;
        if ('snapshot' in prevDrag) setLiveElements(prevDrag.snapshot);
        clearTransientOverlays();
        const pts = Array.from(pointersRef.current.values());
        dragRef.current = {
          mode: 'pinch',
          lastDist: Math.max(
            10,
            Math.hypot(pts[1].clientX - pts[0].clientX, pts[1].clientY - pts[0].clientY)
          ),
          lastMidX: (pts[0].clientX + pts[1].clientX) / 2,
          lastMidY: (pts[0].clientY + pts[1].clientY) / 2,
        };
        return;
      }

      if (pointersRef.current.size > 2) return;

      const screenPt = getLocalScreenPoint(e);
      const scenePt = screenToScene(screenPt.x, screenPt.y);
      const isTouch = e.pointerType === 'touch';
      const touchScale = isTouch ? 1.85 : 1;
      setHoveredElementId(null);
      setHoveredQuickPort(null);

      if (e.button === 1 || activeTool === 'hand' || spacePressed || (penOnlyDraw && isTouch)) {
        dragRef.current = { mode: 'pan', lastClientX: e.clientX, lastClientY: e.clientY };
        setCursorStyle('grabbing');
        return;
      }

      if (activeTool === 'laser') {
        dragRef.current = { mode: 'laser' };
        setLaserPoints([{ x: scenePt.x, y: scenePt.y, createdAt: Date.now() }]);
        return;
      }

      if (activeTool === 'eraser') {
        const snapshot = elementsRef.current;
        const marked = new Set<string>();
        const hit = pickElementAtPoint(snapshot, scenePt, (10 * touchScale) / cameraRef.current.zoom, []);
        if (hit && !hit.isLocked) marked.add(hit.id);
        dragRef.current = { mode: 'erase', snapshot, markedIds: marked };
        setEraseHoverIds(new Set(marked));
        return;
      }

      if (activeTool === 'text') {
        const snapshot = elementsRef.current;
        const tol = (8 * touchScale) / cameraRef.current.zoom;
        const hit = pickElementAtPoint(snapshot, scenePt, tol, selectedIds);
        if (
          hit &&
          !hit.isLocked &&
          (hit.type === 'text' ||
            hit.type === 'rectangle' ||
            hit.type === 'diamond' ||
            hit.type === 'ellipse' ||
            hit.type === 'frame' ||
            hit.type === 'sticky' ||
            hit.type === 'card' ||
            hit.type === 'arrow' ||
            hit.type === 'line')
        ) {
          setSelectedIds([hit.id]);
          const initialText =
            hit.type === 'card'
              ? [hit.cardTitle, hit.text].filter(Boolean).join('\n')
              : hit.text ?? '';
          onStartEditText({ elementId: hit.id, initialText, isNewTextElement: false });
          if (!toolLocked) setActiveTool('select');
          return;
        }

        const el: DrawElement = {
          ...createElementFromStyle(
            'text',
            snapValue(scenePt.x, snapToGrid),
            snapValue(scenePt.y, snapToGrid),
            styleConfig
          ),
          textAlign: 'left',
          width: 84,
          height: Math.round(styleConfig.fontSize * 1.4),
          text: '',
        };
        setLiveElements([...snapshot, el]);
        setSelectedIds([el.id]);
        onStartEditText({ elementId: el.id, initialText: '', isNewTextElement: true });
        if (!toolLocked) setActiveTool('select');
        return;
      }

      if (activeTool === 'select') {
        const res = resolveSelectPointerDown({
          currentEls: elementsRef.current,
          selectedIds,
          editingGroupId,
          scenePt,
          clientX: e.clientX,
          clientY: e.clientY,
          shiftKey: e.shiftKey,
          altKey: e.altKey,
          deepSelectKey: e.ctrlKey || e.metaKey,
          zoom: cameraRef.current.zoom,
          touchScale,
          styleConfig,
        });
        if (res.nextLiveElements) setLiveElements(res.nextLiveElements);
        if (res.nextSelectedIds) setSelectedIds(res.nextSelectedIds);
        if (res.nextEditingGroupId !== undefined && res.nextEditingGroupId !== editingGroupId) {
          setEditingGroupId(res.nextEditingGroupId);
        }
        dragRef.current = res.drag;
        if (
          res.drag.mode === 'resize' ||
          res.drag.mode === 'rotate' ||
          res.drag.mode === 'endpoint' ||
          res.drag.mode === 'curve' ||
          res.drag.mode === 'create'
        ) {
          setIsInteracting(true);
        }
        return;
      }

      const snapshot = elementsRef.current;
      const sx = activeTool === 'freedraw' ? scenePt.x : snapValue(scenePt.x, snapToGrid);
      const sy = activeTool === 'freedraw' ? scenePt.y : snapValue(scenePt.y, snapToGrid);
      const newEl = createElementFromStyle(activeTool as DrawElement['type'], sx, sy, styleConfig);

      if (activeTool === 'freedraw') {
        newEl.points = [{ x: 0, y: 0 }];
        newEl.pressures = [e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.65];
      } else if (activeTool === 'arrow' || activeTool === 'line') {
        const zoom = cameraRef.current.zoom;
        const bind = findBindTarget(
          scenePt,
          snapshot,
          new Set([newEl.id]),
          24 / Math.max(0.25, zoom)
        );
        const magPort = bind ? findMagneticPortSnap(scenePt, bind.element, zoom, 6) : null;
        const startAnchor = magPort
          ? { x: magPort.perimeterX, y: magPort.perimeterY }
          : bind
            ? getPerimeterPoint(bind.element, scenePt, 6, bind.binding.focus)
            : { x: sx, y: sy };
        newEl.x = startAnchor.x;
        newEl.y = startAnchor.y;
        newEl.startBinding = bind
          ? magPort
            ? { elementId: bind.element.id, focus: magPort.focus, gap: 6 }
            : bind.binding
          : null;
        newEl.points = [
          { x: 0, y: 0 },
          { x: 0, y: 0 },
        ];
        setSnapBindTarget(bind?.element ?? null);
        setSnapBindPoint(bind ? startAnchor : null);
      }

      // Place new Section Frames behind existing elements so they frame content naturally
      setLiveElements(activeTool === 'frame' ? [newEl, ...snapshot] : [...snapshot, newEl]);
      setSelectedIds([]);
      setEditingGroupId(null);
      setIsInteracting(true);
      dragRef.current = {
        mode: 'create',
        snapshot,
        elementId: newEl.id,
        startScene: { x: sx, y: sy },
      };
    },
    [
      activeTool,
      cameraRef,
      clearTransientOverlays,
      editingGroupId,
      editingTextId,
      elementsRef,
      onCloseContextMenu,
      onStartEditText,
      penOnlyDraw,
      screenToScene,
      selectedIds,
      setActiveTool,
      setEditingGroupId,
      setLiveElements,
      setSelectedIds,
      snapToGrid,
      spacePressed,
      styleConfig,
      toolLocked,
    ]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (pointersRef.current.has(e.pointerId)) {
        pointersRef.current.set(e.pointerId, {
          clientX: e.clientX,
          clientY: e.clientY,
          pointerType: e.pointerType,
        });
      }

      const drag = dragRef.current;
      if (drag.mode === 'pinch' && pointersRef.current.size >= 2) {
        const pts = Array.from(pointersRef.current.values());
        const dist = Math.max(
          10,
          Math.hypot(pts[1].clientX - pts[0].clientX, pts[1].clientY - pts[0].clientY)
        );
        const midX = (pts[0].clientX + pts[1].clientX) / 2;
        const midY = (pts[0].clientY + pts[1].clientY) / 2;
        panBy(midX - drag.lastMidX, midY - drag.lastMidY);
        const rect = canvasRef.current?.getBoundingClientRect();
        if (rect && Math.abs(dist - drag.lastDist) > 1) {
          zoomAtPoint(
            midX - rect.left,
            midY - rect.top,
            cameraRef.current.zoom * (dist / drag.lastDist)
          );
        }
        drag.lastDist = dist;
        drag.lastMidX = midX;
        drag.lastMidY = midY;
        return;
      }

      const screenPt = getLocalScreenPoint(e);
      const scenePt = screenToScene(screenPt.x, screenPt.y);

      if (drag.mode === 'none') {
        const hover = resolveHoverState(
          activeTool,
          spacePressed,
          penOnlyDraw,
          e.pointerType,
          elementsRef.current,
          selectedIds,
          scenePt,
          cameraRef.current.zoom
        );
        setCursorStyle((prev) => (prev === hover.cursor ? prev : hover.cursor));
        setHoveredElementId((prev) => (prev === hover.hoveredId ? prev : hover.hoveredId));
        setHoveredQuickPort((prev) => {
          if (
            prev?.elementId === hover.hoveredQuickPort?.elementId &&
            prev?.portId === hover.hoveredQuickPort?.portId
          ) {
            return prev;
          }
          return hover.hoveredQuickPort;
        });
        return;
      }

      if (drag.mode === 'pan') {
        panBy(e.clientX - drag.lastClientX, e.clientY - drag.lastClientY);
        drag.lastClientX = e.clientX;
        drag.lastClientY = e.clientY;
        return;
      }

      if (drag.mode === 'laser') {
        const now = Date.now();
        setLaserPoints((prev) => [
          ...prev.filter((p) => now - p.createdAt < 700),
          { x: scenePt.x, y: scenePt.y, createdAt: now },
        ]);
        return;
      }

      if (drag.mode === 'erase') {
        const curr = elementsRef.current;
        const hit = pickElementAtPoint(curr, scenePt, 10 / cameraRef.current.zoom, []);
        if (hit && !hit.isLocked && !drag.markedIds.has(hit.id)) {
          drag.markedIds.add(hit.id);
          setEraseHoverIds(new Set(drag.markedIds));
        }
        return;
      }

      if (drag.mode === 'marquee') {
        if (Math.hypot(e.clientX - drag.startClientX, e.clientY - drag.startClientY) < 3) return;
        const box = normalizeRect(drag.startScene.x, drag.startScene.y, scenePt.x, scenePt.y);
        setMarqueeBox(box);
        const hits = elementsRef.current
          .filter((el) => !el.isLocked && !el.isHidden && elementIntersectsRect(el, box))
          .map((el) => el.id);
        const expanded = expandGroupSelection(elementsRef.current, hits, editingGroupId);
        setSelectedIds(
          drag.additive ? Array.from(new Set([...drag.baseSelected, ...expanded])) : expanded
        );
        return;
      }

      if (drag.mode === 'move') {
        if (
          !drag.didMove &&
          Math.hypot(e.clientX - drag.startClientX, e.clientY - drag.startClientY) < 3
        ) {
          return;
        }
        if (!drag.didMove) {
          drag.didMove = true;
          setIsInteracting(true);
        }
        let dx = snapValue(scenePt.x - drag.startScene.x, snapToGrid);
        let dy = snapValue(scenePt.y - drag.startScene.y, snapToGrid);

        // Shift locks movement strictly to horizontal or vertical axis
        let axisLock: 'x' | 'y' | null = null;
        if (e.shiftKey) {
          if (Math.abs(dx) >= Math.abs(dy)) {
            dy = 0;
            axisLock = 'x';
          } else {
            dx = 0;
            axisLock = 'y';
          }
        }

        if (!snapToGrid && !e.ctrlKey && !e.metaKey) {
          const snapRes = computeAlignmentSnap(
            {
              x: drag.origBox.x + dx,
              y: drag.origBox.y + dy,
              width: drag.origBox.width,
              height: drag.origBox.height,
            },
            elementsRef.current,
            drag.movingIds,
            cameraRef.current.zoom
          );
          if (axisLock !== 'y') dx += snapRes.snapDx;
          if (axisLock !== 'x') dy += snapRes.snapDy;
          setAlignmentGuides(snapRes.guides);
        } else {
          setAlignmentGuides([]);
        }

        setLiveElements(
          applyMoveTransform(elementsRef.current, drag.origPositions, drag.movingIds, dx, dy)
        );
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
          elementsRef.current,
          drag.origMap,
          drag.origBox,
          drag.handle,
          drag.targetIds,
          scenePt,
          snapToGrid,
          e.shiftKey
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
        if (e.shiftKey) ang = Math.round(ang / (Math.PI / 12)) * (Math.PI / 12);
        const changedSet = new Set([drag.elementId]);
        const nextEls = syncBoundConnectors(
          elementsRef.current.map((el) => (el.id === drag.elementId ? { ...el, angle: ang } : el)),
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
        setLiveElements(applyCurveHandleTransform(elementsRef.current, drag.elementId, scenePt));
        return;
      }

      if (drag.mode === 'endpoint') {
        const res = applyEndpointTransform(
          elementsRef.current,
          drag.elementId,
          drag.endKey,
          scenePt,
          snapToGrid,
          cameraRef.current.zoom
        );
        setLiveElements(res.nextElements);
        setSnapBindTarget(res.bindTarget);
        setSnapBindPoint(res.bindPoint);
        return;
      }

      if (drag.mode === 'create') {
        const res = applyCreateDragTransform(
          elementsRef.current,
          drag.elementId,
          drag.startScene,
          scenePt,
          snapToGrid,
          e.shiftKey,
          e.pressure,
          e.pointerType,
          cameraRef.current.zoom
        );
        setLiveElements(res.nextElements);
        setSnapBindTarget(res.bindTarget);
        setSnapBindPoint(res.bindPoint);
        const created = res.nextElements.find((el) => el.id === drag.elementId);
        if (
          created &&
          (created.type === 'rectangle' ||
            created.type === 'diamond' ||
            created.type === 'ellipse' ||
            created.type === 'frame' ||
            created.type === 'sticky' ||
            created.type === 'card')
        ) {
          setTransformHud({
            text: `${Math.round(created.width)} × ${Math.round(created.height)}`,
            x: created.x + created.width / 2,
            y: created.y + created.height,
          });
        }
      }
    },
    [
      activeTool,
      cameraRef,
      canvasRef,
      editingGroupId,
      elementsRef,
      panBy,
      penOnlyDraw,
      screenToScene,
      selectedIds,
      setLiveElements,
      setSelectedIds,
      snapToGrid,
      spacePressed,
      zoomAtPoint,
    ]
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      pointersRef.current.delete(e.pointerId);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }

      const drag = dragRef.current;
      if (drag.mode === 'pinch' && pointersRef.current.size > 0) return;

      dragRef.current = { mode: 'none' };
      clearTransientOverlays();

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
        const curr = elementsRef.current;
        if (curr !== drag.snapshot) {
          commitSnapshot(drag.snapshot, curr);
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
        const curr = elementsRef.current;
        if (curr !== drag.snapshot) {
          commitSnapshot(drag.snapshot, curr);
          onManualEdit?.();
        }
        return;
      }

      if (drag.mode === 'create') {
        const created = elementsRef.current.find((el) => el.id === drag.elementId);
        let tooTiny = !created;
        if (created) {
          if (created.type === 'freedraw') tooTiny = (created.points?.length ?? 0) < 2;
          else if (created.type === 'arrow' || created.type === 'line') {
            const pts = created.points ?? [];
            const p0 = pts[0] ?? { x: 0, y: 0 };
            const pN = pts[pts.length - 1] ?? p0;
            tooTiny = Math.hypot(pN.x - p0.x, pN.y - p0.y) < 8;
          } else {
            tooTiny = created.width < 8 && created.height < 8;
          }
        }
        if (created && (created.type === 'sticky' || created.type === 'card') && tooTiny) {
          const defW = created.type === 'sticky' ? 210 : 256;
          const defH = created.type === 'sticky' ? 150 : 124;
          const sized = elementsRef.current.map((item) =>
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
        } else if (tooTiny || !created) {
          setLiveElements(drag.snapshot);
          if (!drag.fromQuickLink) setSelectedIds([]);
        } else {
          commitSnapshot(drag.snapshot, elementsRef.current);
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
    },
    [
      activeTool,
      clearTransientOverlays,
      commitSnapshot,
      elementsRef,
      onManualEdit,
      onStartEditText,
      setActiveTool,
      setLiveElements,
      setSelectedIds,
      spacePressed,
      toolLocked,
    ]
  );

  const handleDoubleClick = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      if (editingTextId) return;
      const screenPt = getLocalScreenPoint(e);
      const scenePt = screenToScene(screenPt.x, screenPt.y);
      const tol = 8 / cameraRef.current.zoom;
      const list = elementsRef.current;

      const hit = pickElementAtPoint(list, scenePt, tol, selectedIds);
      if (hit) {
        if (hit.isLocked) return;

        // Figma / Excalidraw-grade group drill-in: double-click enters the effective group
        // so you can cleanly select, move, resize, or style individual children without ungrouping!
        const effGroup = getEffectiveGroupId(hit, editingGroupId);
        if (effGroup && selectedIds.length > 1) {
          setEditingGroupId(effGroup);
          const innerSelection = expandGroupSelection(list, [hit.id], effGroup);
          setSelectedIds(innerSelection);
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
      setLiveElements([...list, el]);
      setSelectedIds([el.id]);
      setEditingGroupId(null);
      onStartEditText({ elementId: el.id, initialText: '', isNewTextElement: true });
    },
    [
      cameraRef,
      editingGroupId,
      editingTextId,
      elementsRef,
      onStartEditText,
      screenToScene,
      selectedIds,
      setEditingGroupId,
      setLiveElements,
      setSelectedIds,
      styleConfig,
    ]
  );

  return useMemo(
    () => ({
      marqueeBox,
      snapBindTarget,
      snapBindPoint,
      hoveredElementId,
      hoveredQuickPort,
      isInteracting,
      transformHud,
      alignmentGuides,
      eraseHoverIds,
      laserPoints,
      setLaserPoints,
      cursorStyle,
      handlePointerDown,
      handlePointerMove,
      handlePointerUp,
      handleDoubleClick,
    }),
    [
      alignmentGuides,
      cursorStyle,
      eraseHoverIds,
      handleDoubleClick,
      handlePointerDown,
      handlePointerMove,
      handlePointerUp,
      hoveredElementId,
      hoveredQuickPort,
      isInteracting,
      laserPoints,
      marqueeBox,
      snapBindPoint,
      snapBindTarget,
      transformHud,
    ]
  );
}
