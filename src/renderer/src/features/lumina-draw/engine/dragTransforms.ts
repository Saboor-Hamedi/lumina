import {
  buildConnectorPoints,
  findBindTarget,
  findMagneticPortSnap,
  getPerimeterPoint,
  getShapeAnchorNormal,
  projectCurvePointAcrossChord,
  syncBoundConnectors,
} from '../geometry/arrows';
import {
  getElementCenter,
  normalizeRect,
  randomSeed,
  resizeBoundsByHandle,
  rotatePoint,
  snapValue,
  uid,
} from '../geometry/math';
import { resolveStrokePressure } from './inkSmoothing';
import { isShapeVariant, isSketchConnector } from '../geometry/shapeVariants';
import type { Bounds, DrawElement, HandleId, Point, ShapeVariant, SketchConnectorTool, StyleConfig } from '../types/draw';

function computePointsSpan(pts: Point[]): { width: number; height: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  if (!Number.isFinite(minX)) return { width: 1, height: 1 };
  return {
    width: Math.max(1, Math.round(maxX - minX)),
    height: Math.max(1, Math.round(maxY - minY)),
  };
}

export function createElementFromStyle(
  type: DrawElement['type'] | ShapeVariant | SketchConnectorTool,
  x: number,
  y: number,
  style: StyleConfig
): DrawElement {
  const isLinear = type === 'line' || type === 'arrow' || type === 'freedraw' || isSketchConnector(type);
  const defaultBg = isLinear
    ? 'transparent'
    : type === 'sticky'
      ? style.backgroundColor === 'transparent'
        ? '#fef3c7'
        : style.backgroundColor
      : type === 'frame'
        ? style.backgroundColor === 'transparent'
          ? '#dbeafe'
          : style.backgroundColor
        : style.backgroundColor;

  return {
    id: uid(),
    type: isShapeVariant(type) ? 'rectangle' : isSketchConnector(type) ? (type === 'sketchArrow' ? 'arrow' : 'line') : type,
    shapeVariant: isShapeVariant(type) ? type : undefined,
    table: type === 'table' ? true : undefined,
    x,
    y,
    width: 1,
    height: 1,
    angle: 0,
    seed: randomSeed(),
    strokeColor: type === 'frame' ? '#2563eb' : style.strokeColor,
    backgroundColor: defaultBg,
    fillStyle: style.fillStyle,
    strokeWidth: type === 'frame' ? 1.5 : style.strokeWidth,
    strokeStyle: type === 'frame' ? 'dashed' : style.strokeStyle,
    roughness: isSketchConnector(type) ? 1 : type === 'frame' || type === 'sticky' || type === 'card' ? 0 : style.roughness,
    roundness: style.roundness,
    opacity: style.opacity,
    brushType: type === 'freedraw' ? style.brushType : undefined,
    text: type === 'table' ? 'Column 1\tColumn 2\nItem 1\tItem 2' : type === 'frame' ? 'Section Frame' : undefined,
    cardKind: type === 'card' ? style.cardKind : undefined,
    cardTitle: type === 'card' ? 'Research Insight' : undefined,
    cardSource: type === 'card' ? 'Brinsharp Workspace' : undefined,
    fontFamily: style.fontFamily,
    fontSize: type === 'sticky' ? 15 : type === 'card' ? 16 : style.fontSize,
    textAlign: type === 'sticky' || type === 'frame' || type === 'card' ? 'left' : style.textAlign,
    startArrowhead: type === 'arrow' ? style.startArrowhead : 'none',
    endArrowhead: type === 'sketchArrow' ? 'arrow' : type === 'arrow' ? style.endArrowhead : 'none',
    elbowed: type === 'arrow' ? style.elbowed : false,
    updatedAt: Date.now(),
  };
}

export function applyMoveTransform(
  elements: DrawElement[],
  origPositions: Map<string, { x: number; y: number }>,
  movingIds: Set<string>,
  dx: number,
  dy: number
): DrawElement[] {
  const now = Date.now();
  // Connectors that are moved together with BOTH of their bound endpoints translate cleanly in lockstep,
  // preserving custom curve handles and manual bends without re-routing distortion.
  const lockedMovingConnectorIds = new Set<string>();
  const moved = elements.map((el) => {
    const orig = origPositions.get(el.id);
    if (!orig) return el;
    if (el.type === 'arrow' || el.type === 'line') {
      const startCoMoved = !el.startBinding || movingIds.has(el.startBinding.elementId);
      const endCoMoved = !el.endBinding || movingIds.has(el.endBinding.elementId);
      if (startCoMoved && endCoMoved) {
        lockedMovingConnectorIds.add(el.id);
      }
    }
    return { ...el, x: orig.x + dx, y: orig.y + dy, updatedAt: now };
  });

  if (lockedMovingConnectorIds.size === 0) {
    return syncBoundConnectors(moved, movingIds);
  }

  const synced = syncBoundConnectors(moved, movingIds);
  return synced.map((el, idx) => (lockedMovingConnectorIds.has(el.id) ? moved[idx] : el));
}

export function applyResizeTransform(
  elements: DrawElement[],
  origMap: Map<string, DrawElement>,
  origBox: Bounds,
  handle: HandleId,
  targetIds: string[],
  scenePt: Point,
  snapToGrid: boolean,
  keepRatio: boolean
): DrawElement[] {
  const sx = snapValue(scenePt.x, snapToGrid);
  const sy = snapValue(scenePt.y, snapToGrid);
  const changedSet = new Set(targetIds);

  // Single rotated shape resize: operate in element's local unrotated frame
  if (origMap.size === 1) {
    const singleOrig = origMap.get(targetIds[0]);
    if (singleOrig && singleOrig.angle !== 0) {
      const center = { x: origBox.x + origBox.width / 2, y: origBox.y + origBox.height / 2 };
      const localPt = rotatePoint({ x: sx, y: sy }, center, -singleOrig.angle);
      let ldx = 0;
      let ldy = 0;
      if (handle.includes('w')) ldx = localPt.x - origBox.x;
      if (handle.includes('e')) ldx = localPt.x - (origBox.x + origBox.width);
      if (handle.includes('n')) ldy = localPt.y - origBox.y;
      if (handle.includes('s')) ldy = localPt.y - (origBox.y + origBox.height);

      const nextLocal = resizeBoundsByHandle(origBox, handle, ldx, ldy, keepRatio);
      const localNewCenter = {
        x: nextLocal.x + nextLocal.width / 2,
        y: nextLocal.y + nextLocal.height / 2,
      };
      const worldNewCenter = rotatePoint(localNewCenter, center, singleOrig.angle);
      const scaleX = nextLocal.width / Math.max(1, origBox.width);
      const scaleY = nextLocal.height / Math.max(1, origBox.height);

      const fontScale = keepRatio ? Math.sqrt(Math.max(0.1, scaleX * scaleY)) : 1;

      const resizedSingle = elements.map((el) => {
        if (el.id !== singleOrig.id) return el;
        const nextFontSize =
          keepRatio && (singleOrig.type === 'text' || Boolean(singleOrig.text))
            ? Math.max(10, Math.min(72, Math.round(singleOrig.fontSize * fontScale)))
            : singleOrig.fontSize;
        return {
          ...singleOrig,
          x: worldNewCenter.x - nextLocal.width / 2,
          y: worldNewCenter.y - nextLocal.height / 2,
          width: Math.max(8, nextLocal.width),
          height: Math.max(8, nextLocal.height),
          fontSize: nextFontSize,
          points: singleOrig.points?.map((p) => ({ x: p.x * scaleX, y: p.y * scaleY })),
          curvePoint: singleOrig.curvePoint
            ? { x: singleOrig.curvePoint.x * scaleX, y: singleOrig.curvePoint.y * scaleY }
            : null,
          updatedAt: Date.now(),
        };
      });
      return syncBoundConnectors(resizedSingle, changedSet);
    }
  }

  let dx = 0;
  let dy = 0;
  if (handle.includes('w')) dx = sx - origBox.x;
  if (handle.includes('e')) dx = sx - (origBox.x + origBox.width);
  if (handle.includes('n')) dy = sy - origBox.y;
  if (handle.includes('s')) dy = sy - (origBox.y + origBox.height);

  const nextBox = resizeBoundsByHandle(origBox, handle, dx, dy, keepRatio);
  const scaleX = nextBox.width / Math.max(1, origBox.width);
  const scaleY = nextBox.height / Math.max(1, origBox.height);

  const fontScale = keepRatio ? Math.sqrt(Math.max(0.1, scaleX * scaleY)) : 1;

  const resized = elements.map((el) => {
    const origEl = origMap.get(el.id);
    if (!origEl) return el;
    const relX = origEl.x - origBox.x;
    const relY = origEl.y - origBox.y;
    const nextFontSize =
      keepRatio && (origEl.type === 'text' || Boolean(origEl.text))
        ? Math.max(10, Math.min(72, Math.round(origEl.fontSize * fontScale)))
        : origEl.fontSize;
    return {
      ...origEl,
      x: nextBox.x + relX * scaleX,
      y: nextBox.y + relY * scaleY,
      width: Math.max(8, origEl.width * scaleX),
      height: Math.max(8, origEl.height * scaleY),
      fontSize: nextFontSize,
      points: origEl.points?.map((p) => ({ x: p.x * scaleX, y: p.y * scaleY })),
      curvePoint: origEl.curvePoint
        ? { x: origEl.curvePoint.x * scaleX, y: origEl.curvePoint.y * scaleY }
        : null,
      updatedAt: Date.now(),
    };
  });

  return syncBoundConnectors(resized, changedSet);
}

export function applyEndpointTransform(
  elements: DrawElement[],
  elementId: string,
  endKey: 'start' | 'end',
  scenePt: Point,
  snapToGrid: boolean,
  zoom = 1
): { nextElements: DrawElement[]; bindTarget: DrawElement | null; bindPoint: Point | null } {
  const maxGap = 24 / Math.max(0.25, zoom);
  const byId = new Map(elements.map((e) => [e.id, e]));
  const current = byId.get(elementId);
  const otherBoundId =
    endKey === 'start' ? current?.endBinding?.elementId : current?.startBinding?.elementId;
  const exclude = new Set([elementId]);
  const bind = findBindTarget(scenePt, elements, exclude, maxGap);
  const effectiveBind = bind && bind.element.id === otherBoundId ? null : bind;
  const magPort = effectiveBind
    ? findMagneticPortSnap(scenePt, effectiveBind.element, zoom, 6)
    : null;
  const effectiveBinding = effectiveBind
    ? magPort
      ? { elementId: effectiveBind.element.id, focus: magPort.focus, gap: 6 }
      : effectiveBind.binding
    : null;
  let bindPoint: Point | null = null;

  const nextElements = elements.map((el) => {
    if (el.id !== elementId || !el.points || el.points.length < 2) return el;
    const currStart = { x: el.x + el.points[0].x, y: el.y + el.points[0].y };
    const currEnd = {
      x: el.x + el.points[el.points.length - 1].x,
      y: el.y + el.points[el.points.length - 1].y,
    };

    const startTarget =
      endKey === 'start'
        ? effectiveBind?.element
        : el.startBinding
          ? byId.get(el.startBinding.elementId)
          : undefined;
    const endTarget =
      endKey === 'end'
        ? effectiveBind?.element
        : el.endBinding
          ? byId.get(el.endBinding.elementId)
          : undefined;

    const rawPt = { x: snapValue(scenePt.x, snapToGrid), y: snapValue(scenePt.y, snapToGrid) };
    const nextStart =
      endKey === 'start' && magPort
        ? { x: magPort.perimeterX, y: magPort.perimeterY }
        : startTarget
          ? getPerimeterPoint(
              startTarget,
              endKey === 'end' && magPort
                ? { x: magPort.perimeterX, y: magPort.perimeterY }
                : endTarget
                  ? getElementCenter(endTarget)
                  : endKey === 'start'
                    ? currEnd
                    : rawPt,
              6
            )
          : endKey === 'start'
            ? rawPt
            : currStart;
    const nextEnd =
      endKey === 'end' && magPort
        ? { x: magPort.perimeterX, y: magPort.perimeterY }
        : endTarget
          ? getPerimeterPoint(
              endTarget,
              endKey === 'start' && magPort
                ? { x: magPort.perimeterX, y: magPort.perimeterY }
                : startTarget
                  ? getElementCenter(startTarget)
                  : endKey === 'end'
                    ? currStart
                    : rawPt,
              6
            )
          : endKey === 'end'
            ? rawPt
            : currEnd;

    if (effectiveBind) {
      bindPoint = endKey === 'start' ? nextStart : nextEnd;
    }

    const nextCurve =
      el.curvePoint && !el.elbowed
        ? projectCurvePointAcrossChord(
            el.curvePoint,
            { x: el.x, y: el.y },
            currStart,
            currEnd,
            nextStart,
            nextEnd
          )
        : null;

    const routed = buildConnectorPoints(nextStart, nextEnd, Boolean(el.elbowed), {
      startNormal:
        endKey === 'start' && magPort
          ? magPort.normal
          : startTarget
            ? getShapeAnchorNormal(startTarget, nextStart)
            : null,
      endNormal:
        endKey === 'end' && magPort
          ? magPort.normal
          : endTarget
            ? getShapeAnchorNormal(endTarget, nextEnd)
            : null,
      prevPoints: el.points,
    });

    const span = computePointsSpan(routed.points);
    return {
      ...el,
      x: routed.x,
      y: routed.y,
      width: span.width,
      height: span.height,
      points: routed.points,
      curvePoint: nextCurve,
      startBinding: endKey === 'start' ? effectiveBinding : el.startBinding,
      endBinding: endKey === 'end' ? effectiveBinding : el.endBinding,
      updatedAt: Date.now(),
    };
  });

  return { nextElements, bindTarget: effectiveBind?.element ?? null, bindPoint };
}

/** Adjust quadratic Bezier control point so curve midpoint passes directly under `scenePt`. */
export function applyCurveHandleTransform(
  elements: DrawElement[],
  elementId: string,
  scenePt: Point
): DrawElement[] {
  return elements.map((el) => {
    if (el.id !== elementId || !el.points || el.points.length < 2) return el;
    const p0 = { x: el.x + el.points[0].x, y: el.y + el.points[0].y };
    const p1 = { x: el.x + el.points[el.points.length - 1].x, y: el.y + el.points[el.points.length - 1].y };
    const ctrlAbsX = 2 * scenePt.x - 0.5 * (p0.x + p1.x);
    const ctrlAbsY = 2 * scenePt.y - 0.5 * (p0.y + p1.y);
    return {
      ...el,
      elbowed: false,
      curvePoint: { x: ctrlAbsX - el.x, y: ctrlAbsY - el.y },
      updatedAt: Date.now(),
    };
  });
}

export function applyCreateDragTransform(
  elements: DrawElement[],
  elementId: string,
  startScene: Point,
  scenePt: Point,
  snapToGrid: boolean,
  shiftKey: boolean,
  rawPressure: number,
  pointerType: string,
  zoom = 1
): { nextElements: DrawElement[]; bindTarget: DrawElement | null; bindPoint: Point | null } {
  let bindTarget: DrawElement | null = null;
  let bindPoint: Point | null = null;
  const maxGap = 24 / Math.max(0.25, zoom);
  const byId = new Map(elements.map((e) => [e.id, e]));

  let mutated = false;
  const nextElements = elements.map((el) => {
    if (el.id !== elementId) return el;

    if (el.type === 'freedraw') {
      const pts = el.points ?? [{ x: 0, y: 0 }];
      const pressures = el.pressures ?? [0.6];
      const last = pts[pts.length - 1];
      const relX = scenePt.x - el.x;
      const relY = scenePt.y - el.y;
      const dx = relX - last.x;
      const dy = relY - last.y;
      if (Math.hypot(dx, dy) < 2.6) return el;
      mutated = true;
      const p = resolveStrokePressure(rawPressure, pointerType, dx, dy, pressures[pressures.length - 1] ?? 0.6);
      const nextPts = [...pts, { x: relX, y: relY }];
      const span = computePointsSpan(nextPts);
      return { ...el, width: span.width, height: span.height, points: nextPts, pressures: [...pressures, p] };
    }
    mutated = true;

    if (el.type === 'arrow' || el.type === 'line') {
      const exclude = new Set([el.id]);
      if (el.startBinding) exclude.add(el.startBinding.elementId);
      const bind = shiftKey ? null : findBindTarget(scenePt, elements, exclude, maxGap);
      const magPort = bind ? findMagneticPortSnap(scenePt, bind.element, zoom, 6) : null;
      bindTarget = bind?.element ?? null;

      const startTarget = el.startBinding ? byId.get(el.startBinding.elementId) : undefined;
      let endPt = { x: snapValue(scenePt.x, snapToGrid), y: snapValue(scenePt.y, snapToGrid) };

      const startAbs = startTarget
        ? getPerimeterPoint(
            startTarget,
            magPort
              ? { x: magPort.perimeterX, y: magPort.perimeterY }
              : bind
                ? getElementCenter(bind.element)
                : endPt,
            el.startBinding?.gap ?? 6,
            el.startBinding?.focus ?? 0
          )
        : startScene;

      let effectiveEndBinding = bind?.binding ?? null;

      if (shiftKey) {
        const dx = endPt.x - startAbs.x;
        const dy = endPt.y - startAbs.y;
        const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
        const len = Math.hypot(dx, dy);
        endPt = { x: startAbs.x + Math.cos(ang) * len, y: startAbs.y + Math.sin(ang) * len };
      } else if (bind && magPort) {
        endPt = { x: magPort.perimeterX, y: magPort.perimeterY };
        effectiveEndBinding = { elementId: bind.element.id, focus: magPort.focus, gap: 6 };
        bindPoint = endPt;
      } else if (bind) {
        endPt = getPerimeterPoint(
          bind.element,
          startTarget ? getElementCenter(startTarget) : startAbs,
          bind.binding.gap,
          bind.binding.focus
        );
        bindPoint = endPt;
      }

      const routed = buildConnectorPoints(startAbs, endPt, Boolean(el.elbowed), {
        startNormal: startTarget ? getShapeAnchorNormal(startTarget, startAbs) : null,
        endNormal: magPort
          ? magPort.normal
          : bind
            ? getShapeAnchorNormal(bind.element, endPt)
            : null,
        prevPoints: el.points,
      });

      const span = computePointsSpan(routed.points);
      return {
        ...el,
        x: routed.x,
        y: routed.y,
        width: span.width,
        height: span.height,
        points: routed.points,
        endBinding: effectiveEndBinding,
      };
    }

    const endX = snapValue(scenePt.x, snapToGrid);
    const endY = snapValue(scenePt.y, snapToGrid);
    let w = endX - startScene.x;
    let h = endY - startScene.y;
    if (shiftKey) {
      const side = Math.max(Math.abs(w), Math.abs(h));
      w = (w < 0 ? -1 : 1) * side;
      h = (h < 0 ? -1 : 1) * side;
    }
    const rect = normalizeRect(startScene.x, startScene.y, startScene.x + w, startScene.y + h);
    return {
      ...el,
      x: rect.x,
      y: rect.y,
      width: Math.max(4, rect.width),
      height: Math.max(4, rect.height),
    };
  });

  return { nextElements: mutated ? nextElements : elements, bindTarget, bindPoint };
}
