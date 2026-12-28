import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type React from 'react';
import {
  applyCreateDragTransform,
  createElementFromStyle,
} from '../engine/dragTransforms';
import { applyPaintBucketFill } from '../engine/brushRenderer';
import {
  finalizePointerUpDrag,
  runCanvasDoubleClick,
  runCoalescedDragSample,
  type CoalescedPointerSample,
} from '../engine/dragStepRunner';
import {
  type DragSession,
  type HoveredQuickPort,
  resolveHoverState,
  resolveSelectPointerDown,
} from '../engine/pointerHelpers';
import { getEffectiveGroupId } from '../geometry/align';
import {
  findBindTarget,
  findMagneticPortSnap,
  getPerimeterPoint,
} from '../geometry/arrows';
import { pickElementAtPoint } from '../geometry/hitTest';
import { snapValue } from '../geometry/math';
import { isSketchConnector } from '../geometry/shapeVariants';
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
  /** Coalesce high-frequency pointermove events (120-1000Hz) into 1 rAF tick per frame. */
  const pendingMoveRef = useRef<{
    clientX: number;
    clientY: number;
    shiftKey: boolean;
    ctrlKey: boolean;
    metaKey: boolean;
  } | null>(null);
  const moveRafRef = useRef<number | null>(null);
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

  useEffect(() => {
    return () => {
      if (moveRafRef.current !== null) {
        window.cancelAnimationFrame(moveRafRef.current);
        moveRafRef.current = null;
      }
      pendingMoveRef.current = null;
    };
  }, []);

  const getLocalScreenPoint = useCallback(
    (e: { clientX: number; clientY: number }): Point => {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return { x: e.clientX, y: e.clientY };
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    },
    [canvasRef]
  );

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

      if (activeTool === 'fill') {
        const next = applyPaintBucketFill(elementsRef.current, scenePt, cameraRef.current.zoom, touchScale, styleConfig);
        if (next) { commitSnapshot(elementsRef.current, next); onManualEdit?.(); }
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
            hit.type === 'table' ||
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
      } else if (activeTool === 'arrow' || activeTool === 'line' || isSketchConnector(activeTool)) {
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

  const applyCoalescedDragSample = useCallback(
    (sample: CoalescedPointerSample) => {
      const screenPt = getLocalScreenPoint(sample);
      const scenePt = screenToScene(screenPt.x, screenPt.y);
      runCoalescedDragSample({
        drag: dragRef.current,
        elements: elementsRef.current,
        scenePt,
        sample,
        zoom: cameraRef.current.zoom,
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
      });
    },
    [
      activeTool,
      cameraRef,
      editingGroupId,
      elementsRef,
      getLocalScreenPoint,
      screenToScene,
      setLiveElements,
      setSelectedIds,
      snapToGrid,
    ]
  );

  const flushPendingMove = useCallback(() => {
    if (moveRafRef.current !== null) {
      window.cancelAnimationFrame(moveRafRef.current);
      moveRafRef.current = null;
    }
    const pending = pendingMoveRef.current;
    if (!pending) return;
    pendingMoveRef.current = null;
    applyCoalescedDragSample(pending);
  }, [applyCoalescedDragSample]);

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

      if (
        drag.mode === 'marquee' ||
        drag.mode === 'move' ||
        drag.mode === 'resize' ||
        drag.mode === 'rotate' ||
        drag.mode === 'curve' ||
        drag.mode === 'endpoint'
      ) {
        pendingMoveRef.current = {
          clientX: e.clientX,
          clientY: e.clientY,
          shiftKey: e.shiftKey,
          ctrlKey: e.ctrlKey,
          metaKey: e.metaKey,
        };
        if (moveRafRef.current === null) {
          moveRafRef.current = window.requestAnimationFrame(() => {
            moveRafRef.current = null;
            const sample = pendingMoveRef.current;
            if (!sample) return;
            pendingMoveRef.current = null;
            applyCoalescedDragSample(sample);
          });
        }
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
        if (res.nextElements === elementsRef.current) return;
        setLiveElements(res.nextElements);
        if (activeTool === 'arrow' || activeTool === 'line' || isSketchConnector(activeTool)) {
          setSnapBindTarget(res.bindTarget);
          setSnapBindPoint(res.bindPoint);
        }
        const created = res.nextElements.find((el) => el.id === drag.elementId);
        if (
          created &&
          (created.type === 'rectangle' ||
            created.type === 'diamond' ||
            created.type === 'ellipse' ||
            created.type === 'frame' ||
            created.type === 'sticky' ||
            created.type === 'table' ||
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
      applyCoalescedDragSample,
      cameraRef,
      canvasRef,
      editingGroupId,
      elementsRef,
      getLocalScreenPoint,
      panBy,
      penOnlyDraw,
      screenToScene,
      selectedIds,
      setLiveElements,
      snapToGrid,
      spacePressed,
      zoomAtPoint,
    ]
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      flushPendingMove();
      pointersRef.current.delete(e.pointerId);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }

      const drag = dragRef.current;
      if (drag.mode === 'pinch' && pointersRef.current.size > 0) return;

      dragRef.current = { mode: 'none' };
      clearTransientOverlays();

      const rect = canvasRef.current?.getBoundingClientRect();
      const symmetryAxis = rect ? screenToScene(rect.width / 2, rect.height / 2) : undefined;
      finalizePointerUpDrag({
        drag, elements: elementsRef.current, activeTool, toolLocked, spacePressed, styleConfig, symmetryAxis,
        setCursorStyle, setEraseHoverIds, setSelectedIds, setLiveElements, setActiveTool, commitSnapshot, onManualEdit, onStartEditText,
      });
    },
    [
      activeTool, canvasRef, clearTransientOverlays, commitSnapshot, elementsRef, flushPendingMove,
      onManualEdit, onStartEditText, screenToScene, setActiveTool, setLiveElements, setSelectedIds,
      spacePressed, styleConfig, toolLocked,
    ]
  );

  const handleDoubleClick = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      if (editingTextId || activeTool === 'fill') return;
      const screenPt = getLocalScreenPoint(e);
      runCanvasDoubleClick({
        elements: elementsRef.current,
        scenePt: screenToScene(screenPt.x, screenPt.y),
        zoom: cameraRef.current.zoom,
        selectedIds,
        editingGroupId,
        styleConfig,
        setEditingGroupId,
        setSelectedIds,
        setLiveElements,
        onStartEditText,
      });
    },
    [
      activeTool,
      cameraRef,
      editingGroupId,
      editingTextId,
      elementsRef,
      getLocalScreenPoint,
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
