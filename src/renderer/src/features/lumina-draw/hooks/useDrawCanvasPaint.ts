import type React from 'react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  renderRuledPaperOverlay,
  renderSymmetryGuideOverlay,
} from '../engine/brushRenderer';
import {
  renderBackgroundAndGrid,
  renderLaserTrail,
  renderSelectionAndGuides,
} from '../engine/canvasOverlays';
import type { HoveredQuickPort } from '../engine/pointerHelpers';
import { renderDrawElement } from '../engine/roughRenderer';
import { getVisualElementBounds } from '../geometry/math';
import type {
  AlignmentGuide,
  Bounds,
  Camera,
  DrawElement,
  GridStyleMode,
  LaserPoint,
  Point,
  SymmetryMode,
  ToolId,
} from '../types/draw';

/**
 * Synchronous 2D canvas painting hook with viewport culling and laser-trail decay loop.
 * Pairs `useLayoutEffect` painting with `useDrawInteraction`'s rAF-coalesced pointermove
 * for zero extra frame latency during drags, resizes, and pans.
 */

interface UseDrawCanvasPaintArgs {
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  viewportSize: { width: number; height: number };
  camera: Camera;
  isDark: boolean;
  surface: { bgCanvas: string; accentRgb: string };
  gridEnabled: boolean;
  gridStyle: GridStyleMode;
  activeTool?: ToolId;
  symmetryMode?: SymmetryMode;
  elements: DrawElement[];
  selectedIds: string[];
  editingGroupId: string | null;
  groupNames: Record<string, string>;
  editingTextId: string | null;
  eraseHoverIds: Set<string>;
  hoveredElementId: string | null;
  hoveredQuickPort: HoveredQuickPort | null;
  isInteracting: boolean;
  marqueeBox: Bounds | null;
  snapBindTarget: DrawElement | null;
  snapBindPoint: Point | null;
  alignmentGuides: AlignmentGuide[];
  transformHud: { text: string; x: number; y: number } | null;
  laserPoints: LaserPoint[];
  setLaserPoints: React.Dispatch<React.SetStateAction<LaserPoint[]>>;
}

export function useDrawCanvasPaint({
  canvasRef,
  viewportSize,
  camera,
  isDark,
  surface,
  gridEnabled,
  gridStyle,
  activeTool,
  symmetryMode = 'none',
  elements,
  selectedIds,
  editingGroupId,
  groupNames,
  editingTextId,
  eraseHoverIds,
  hoveredElementId,
  hoveredQuickPort,
  isInteracting,
  marqueeBox,
  snapBindTarget,
  snapBindPoint,
  alignmentGuides,
  transformHud,
  laserPoints,
  setLaserPoints,
}: UseDrawCanvasPaintArgs): void {
  const [imageTick, setImageTick] = useState(0);
  const handleImageReady = useCallback(() => setImageTick((t) => t + 1), []);

  const paintCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const w = viewportSize.width;
    const h = viewportSize.height;
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    renderBackgroundAndGrid(
      ctx,
      w,
      h,
      camera,
      isDark,
      gridEnabled && gridStyle !== 'ruled',
      gridStyle === 'ruled' ? 'dots' : gridStyle,
      { bgCanvas: surface.bgCanvas, accentRgb: surface.accentRgb }
    );
    if (gridEnabled && gridStyle === 'ruled') {
      renderRuledPaperOverlay(ctx, w, h, camera, isDark);
    }
    if (activeTool === 'freedraw' && symmetryMode !== 'none') {
      renderSymmetryGuideOverlay(ctx, w, h, symmetryMode, surface.accentRgb);
    }

    ctx.save();
    ctx.translate(camera.x, camera.y);
    ctx.scale(camera.zoom, camera.zoom);

    // Viewport culling for 60-120fps panning & zooming on large diagrams
    const pad = 140 / Math.max(0.1, camera.zoom);
    const viewMinX = -camera.x / camera.zoom - pad;
    const viewMinY = -camera.y / camera.zoom - pad;
    const viewMaxX = (-camera.x + w) / camera.zoom + pad;
    const viewMaxY = (-camera.y + h) / camera.zoom + pad;

    for (const el of elements) {
      if (el.isHidden) continue;
      if (el.table && editingTextId === el.id) continue;
      const b = getVisualElementBounds(el);
      if (
        b.x + b.width < viewMinX ||
        b.x > viewMaxX ||
        b.y + b.height < viewMinY ||
        b.y > viewMaxY
      ) {
        continue;
      }
      renderDrawElement(
        ctx,
        el,
        isDark,
        eraseHoverIds.has(el.id),
        editingTextId === el.id,
        handleImageReady
      );
    }

    const selectedSet = new Set(selectedIds);
    const selectedEls = elements.filter((el) => selectedSet.has(el.id) && !el.isHidden && !(el.table && editingTextId === el.id));
    const hoveredEl = hoveredElementId
      ? elements.find((el) => el.id === hoveredElementId && !el.isHidden && !(el.table && editingTextId === el.id)) ?? null
      : null;

    renderSelectionAndGuides(
      ctx,
      selectedEls,
      marqueeBox,
      snapBindTarget,
      alignmentGuides,
      camera.zoom,
      isDark,
      hoveredEl,
      snapBindPoint,
      transformHud,
      elements,
      editingGroupId,
      groupNames,
      isInteracting,
      hoveredQuickPort
    );

    if (laserPoints.length > 0) {
      renderLaserTrail(ctx, laserPoints, Date.now(), camera.zoom);
    }
    ctx.restore();
    ctx.restore();
  }, [
    alignmentGuides,
    camera,
    canvasRef,
    editingGroupId,
    editingTextId,
    elements,
    eraseHoverIds,
    gridEnabled,
    gridStyle,
    groupNames,
    handleImageReady,
    hoveredElementId,
    hoveredQuickPort,
    imageTick,
    isDark,
    isInteracting,
    laserPoints,
    marqueeBox,
    selectedIds,
    snapBindPoint,
    snapBindTarget,
    surface,
    transformHud,
    viewportSize.height,
    viewportSize.width,
  ]);

  useLayoutEffect(() => {
    paintCanvas();
  }, [paintCanvas]);

  const laserPointsRef = useRef(laserPoints);
  laserPointsRef.current = laserPoints;
  const paintCanvasRef = useRef(paintCanvas);
  paintCanvasRef.current = paintCanvas;
  const hasLaserPoints = laserPoints.length > 0;

  useEffect(() => {
    if (!hasLaserPoints) return;
    let rafId = 0;
    const tick = () => {
      const now = Date.now();
      const pts = laserPointsRef.current;
      if (pts.length === 0 || pts.every((p) => now - p.createdAt >= 650)) {
        setLaserPoints((prev) => (prev.length === 0 ? prev : []));
        return;
      }
      paintCanvasRef.current();
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [hasLaserPoints, setLaserPoints]);
}
