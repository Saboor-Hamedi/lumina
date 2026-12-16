import {
  DEFAULT_STYLE,
  RESEARCH_CARD_META,
  resolveBgForTheme,
  resolveStrokeForTheme,
} from '../constants/defaults';
import { getConnectorLabelCenter } from '../geometry/arrows';
import { getSelectionBounds, randomSeed, uid } from '../geometry/math';
import { measureTextBlock } from '../geometry/textMetrics';
import { buildInkRibbonOutline } from './inkSmoothing';
import { renderDrawElement, wrapTextLines } from './roughRenderer';
import type {
  ArrowheadType,
  AskLuminaMode,
  DrawElement,
  DrawScene,
  FontFamilyType,
  GridStyleMode,
  Point,
  ResearchCardKind,
} from '../types/draw';

export function serializeScene(
  elements: DrawElement[],
  gridEnabled: boolean,
  snapToGrid: boolean,
  gridStyle: GridStyleMode = 'dots',
  groupNames?: Record<string, string>
): string {
  const compactElements = elements.map((el) => {
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(el)) {
      if (v !== undefined && v !== null) clean[k] = v;
    }
    return clean;
  });
  const payload = {
    type: 'lumina-draw',
    version: 2,
    elements: compactElements,
    ...(groupNames && Object.keys(groupNames).length > 0 ? { groupNames } : {}),
    gridEnabled,
    snapToGrid,
    gridStyle,
  };
  return JSON.stringify(payload);
}

function mapFontFromExcalidraw(family: unknown): FontFamilyType {
  if (family === 2 || family === 6 || family === 'sans') return 'sans';
  if (family === 3 || family === 7 || family === 'mono') return 'mono';
  if (family === 'hand' || family === 1 || family === 5) return 'hand';
  return 'sans';
}

function mapArrowheadFromExcalidraw(head: unknown, fallback: DrawElement['endArrowhead'] = 'none'): DrawElement['endArrowhead'] {
  if (head === null || head === undefined || head === 'none') return fallback;
  if (head === 'triangle' || head === 'triangle_outline') return 'triangle';
  if (head === 'dot' || head === 'circle' || head === 'circle_outline' || head === 'bar') return 'dot';
  if (typeof head === 'string') return 'arrow';
  return fallback;
}

const VALID_CARD_KINDS = new Set<ResearchCardKind>(['paper', 'claim', 'query', 'metric', 'code']);

export function parseSceneJson(rawText: string): {
  elements: DrawElement[];
  groupNames?: Record<string, string>;
  gridEnabled?: boolean;
  snapToGrid?: boolean;
  gridStyle?: GridStyleMode;
  sourceFormat?: 'lumina' | 'excalidraw';
} {
  const parsed = JSON.parse(rawText) as Record<string, unknown>;
  const rawElements = Array.isArray(parsed?.elements) ? parsed.elements : null;
  if (!rawElements) {
    throw new Error('File does not contain a valid elements array.');
  }

  const isExcalidraw = parsed.type === 'excalidraw';
  const rawFiles =
    parsed.files && typeof parsed.files === 'object' && !Array.isArray(parsed.files)
      ? (parsed.files as Record<string, { dataURL?: string }>)
      : {};

  // Excalidraw stores shape/arrow labels as separate text elements referencing `containerId`.
  // Merge them cleanly into their parent elements so moved shapes keep their labels attached.
  const boundTextByContainer = new Map<
    string,
    { text: string; fontFamily: FontFamilyType; fontSize: number; textAlign: DrawElement['textAlign'] }
  >();
  const consumedBoundTextIds = new Set<string>();
  const rawIdSet = new Set<string>();
  for (const item of rawElements) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (r.isDeleted === true) continue;
    if (typeof r.id === 'string' && r.id) rawIdSet.add(r.id);
  }
  for (const item of rawElements) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (r.isDeleted === true) continue;
    if (
      r.type === 'text' &&
      typeof r.containerId === 'string' &&
      r.containerId &&
      rawIdSet.has(r.containerId)
    ) {
      const txt = typeof r.originalText === 'string' ? r.originalText : typeof r.text === 'string' ? r.text : '';
      boundTextByContainer.set(r.containerId, {
        text: txt,
        fontFamily: mapFontFromExcalidraw(r.fontFamily),
        fontSize: Number(r.fontSize) || 18,
        textAlign: r.textAlign === 'left' || r.textAlign === 'right' ? r.textAlign : 'center',
      });
      if (typeof r.id === 'string') consumedBoundTextIds.add(r.id);
    }
  }

  const supportedTypes = new Set([
    'rectangle',
    'diamond',
    'ellipse',
    'frame',
    'sticky',
    'card',
    'arrow',
    'line',
    'freedraw',
    'text',
    'image',
  ]);

  const elements: DrawElement[] = [];
  for (const item of rawElements) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (r.isDeleted === true) continue;
    if (typeof r.id === 'string' && consumedBoundTextIds.has(r.id)) continue;

    const rawType = typeof r.type === 'string' ? r.type : '';
    const type = rawType === 'magicframe' ? 'frame' : rawType;
    if (!supportedTypes.has(type)) continue;

    const id = typeof r.id === 'string' && r.id ? r.id : uid();
    const pointsRaw = Array.isArray(r.points) ? r.points : undefined;
    let points: Point[] | undefined = pointsRaw
      ?.map((pt) => {
        if (Array.isArray(pt) && pt.length >= 2) {
          return { x: Number(pt[0]) || 0, y: Number(pt[1]) || 0 };
        }
        if (pt && typeof pt === 'object' && 'x' in pt && 'y' in pt) {
          return { x: Number((pt as Point).x) || 0, y: Number((pt as Point).y) || 0 };
        }
        return null;
      })
      .filter((p): p is Point => p !== null);

    let curvePoint: Point | null =
      r.curvePoint && typeof r.curvePoint === 'object' ? (r.curvePoint as Point) : null;

    // Convert Excalidraw 3-point curved arrow/line into a smooth quadratic curvePoint
    const isElbowed = Boolean(r.elbowed);
    if (
      (type === 'arrow' || type === 'line') &&
      !isElbowed &&
      !curvePoint &&
      points &&
      points.length === 3
    ) {
      const [p0, pMid, p2] = points;
      const chordMidX = (p0.x + p2.x) / 2;
      const chordMidY = (p0.y + p2.y) / 2;
      if (Math.hypot(pMid.x - chordMidX, pMid.y - chordMidY) > 4) {
        curvePoint = {
          x: 2 * pMid.x - chordMidX,
          y: 2 * pMid.y - chordMidY,
        };
        points = [p0, p2];
      }
    }

    const rawFill = r.fillStyle;
    const fillStyle: DrawElement['fillStyle'] =
      rawFill === 'solid' || rawFill === 'cross-hatch' || rawFill === 'hachure' || rawFill === 'tint'
        ? rawFill
        : rawFill === 'zigzag'
          ? 'hachure'
          : isExcalidraw
            ? 'hachure'
            : 'tint';

    const boundText = boundTextByContainer.get(id);
    const resolvedText =
      typeof r.text === 'string'
        ? r.text
        : boundText?.text ??
          (type === 'frame' && typeof r.name === 'string' ? r.name : undefined);

    const fileId = typeof r.fileId === 'string' ? r.fileId : '';
    const imageDataUrl =
      typeof r.imageDataUrl === 'string'
        ? r.imageDataUrl
        : fileId && typeof rawFiles[fileId]?.dataURL === 'string'
          ? rawFiles[fileId].dataURL
          : undefined;

    const rawStartBinding =
      r.startBinding && typeof r.startBinding === 'object'
        ? (r.startBinding as Record<string, unknown>)
        : null;
    const rawEndBinding =
      r.endBinding && typeof r.endBinding === 'object'
        ? (r.endBinding as Record<string, unknown>)
        : null;

    const startBinding =
      rawStartBinding && typeof rawStartBinding.elementId === 'string'
        ? {
            elementId: rawStartBinding.elementId,
            focus: Number(rawStartBinding.focus) || 0,
            gap: Math.max(2, Number(rawStartBinding.gap) || 6),
          }
        : null;
    const endBinding =
      rawEndBinding && typeof rawEndBinding.elementId === 'string'
        ? {
            elementId: rawEndBinding.elementId,
            focus: Number(rawEndBinding.focus) || 0,
            gap: Math.max(2, Number(rawEndBinding.gap) || 6),
          }
        : null;

    elements.push({
      id,
      type: type as DrawElement['type'],
      name: typeof r.name === 'string' && r.name.trim() ? r.name.trim() : undefined,
      x: Number(r.x) || 0,
      y: Number(r.y) || 0,
      width: Math.max(4, Math.abs(Number(r.width) || 40)),
      height: Math.max(4, Math.abs(Number(r.height) || 40)),
      angle: Number(r.angle) || 0,
      seed: Number(r.seed) || randomSeed(),
      strokeColor: typeof r.strokeColor === 'string' ? r.strokeColor : DEFAULT_STYLE.strokeColor,
      backgroundColor: typeof r.backgroundColor === 'string' ? r.backgroundColor : 'transparent',
      fillStyle,
      strokeWidth: Number(r.strokeWidth) || 2,
      strokeStyle: r.strokeStyle === 'dashed' || r.strokeStyle === 'dotted' ? r.strokeStyle : 'solid',
      roughness: r.roughness === 0 || r.roughness === 1 || r.roughness === 2 ? r.roughness : 0,
      roundness: r.roundness === 'sharp' || r.roundness === null ? 'sharp' : 'round',
      opacity: typeof r.opacity === 'number' ? Math.max(10, Math.min(100, r.opacity)) : 100,
      points,
      pressures: Array.isArray(r.pressures) ? r.pressures.map(Number) : undefined,
      curvePoint,
      imageDataUrl,
      naturalWidth: typeof r.naturalWidth === 'number' ? r.naturalWidth : undefined,
      naturalHeight: typeof r.naturalHeight === 'number' ? r.naturalHeight : undefined,
      text: resolvedText,
      cardTitle: typeof r.cardTitle === 'string' ? r.cardTitle : undefined,
      cardKind:
        typeof r.cardKind === 'string' && VALID_CARD_KINDS.has(r.cardKind as ResearchCardKind)
          ? (r.cardKind as ResearchCardKind)
          : undefined,
      cardSource: typeof r.cardSource === 'string' ? r.cardSource : undefined,
      cardRefId: typeof r.cardRefId === 'string' ? r.cardRefId : undefined,
      fontFamily: boundText ? boundText.fontFamily : mapFontFromExcalidraw(r.fontFamily),
      fontSize: boundText ? boundText.fontSize : Number(r.fontSize) || 18,
      textAlign: boundText
        ? boundText.textAlign
        : r.textAlign === 'left' || r.textAlign === 'right'
          ? r.textAlign
          : 'center',
      startArrowhead: mapArrowheadFromExcalidraw(r.startArrowhead, 'none'),
      endArrowhead: mapArrowheadFromExcalidraw(r.endArrowhead, type === 'arrow' ? 'arrow' : 'none'),
      elbowed: isElbowed,
      startBinding,
      endBinding,
      groupIds: Array.isArray(r.groupIds) ? r.groupIds.map(String) : undefined,
      isLocked: Boolean(r.isLocked || r.locked),
      isHidden: Boolean(r.isHidden),
      frameMoveChildren: r.frameMoveChildren === true ? true : undefined,
      updatedAt: Number(r.updatedAt) || Date.now(),
    });
  }

  const gs = parsed.gridStyle;
  const rawGroupNames =
    parsed.groupNames && typeof parsed.groupNames === 'object' && !Array.isArray(parsed.groupNames)
      ? Object.fromEntries(
          Object.entries(parsed.groupNames as Record<string, unknown>)
            .filter(([, v]) => typeof v === 'string' && v.trim().length > 0)
            .map(([k, v]) => [k, (v as string).trim()])
        )
      : undefined;
  return {
    elements,
    groupNames: rawGroupNames,
    gridEnabled: typeof parsed.gridEnabled === 'boolean' ? parsed.gridEnabled : undefined,
    snapToGrid: typeof parsed.snapToGrid === 'boolean' ? parsed.snapToGrid : undefined,
    // Map legacy 'blueprint' scenes cleanly to 'lines'
    gridStyle: gs === 'dots' ? 'dots' : gs === 'lines' || gs === 'blueprint' ? 'lines' : undefined,
    sourceFormat: isExcalidraw ? 'excalidraw' : 'lumina',
  };
}

/** Export Lumina elements into standard `.excalidraw` JSON for 2-way Excalidraw compatibility. */
export function serializeExcalidrawScene(elements: DrawElement[]): string {
  const outElements: Record<string, unknown>[] = [];
  const files: Record<string, unknown> = {};

  for (const el of elements) {
    if (el.isHidden) continue;
    const exType =
      el.type === 'sticky' || el.type === 'card'
        ? 'rectangle'
        : el.type;

    const boundTextId =
      el.text && (exType === 'rectangle' || exType === 'diamond' || exType === 'ellipse' || exType === 'arrow' || exType === 'line')
        ? `${el.id}_txt`
        : null;

    let fileId: string | undefined;
    if (el.type === 'image' && el.imageDataUrl) {
      fileId = `file_${el.id}`;
      files[fileId] = {
        id: fileId,
        dataURL: el.imageDataUrl,
        mimeType: el.imageDataUrl.startsWith('data:image/jpeg') ? 'image/jpeg' : 'image/png',
        created: el.updatedAt || Date.now(),
      };
    }

    const base: Record<string, unknown> = {
      id: el.id,
      type: exType,
      x: el.x,
      y: el.y,
      width: el.width,
      height: el.height,
      angle: el.angle,
      strokeColor: el.strokeColor,
      backgroundColor: el.backgroundColor,
      fillStyle: el.fillStyle === 'tint' ? 'solid' : el.fillStyle,
      strokeWidth: el.strokeWidth,
      strokeStyle: el.strokeStyle,
      roughness: el.roughness,
      opacity: el.opacity,
      groupIds: el.groupIds ?? [],
      roundness: el.roundness === 'sharp' ? null : { type: 3 },
      seed: el.seed,
      version: 1,
      versionNonce: el.seed,
      isDeleted: false,
      boundElements: boundTextId ? [{ id: boundTextId, type: 'text' }] : null,
      updated: el.updatedAt || Date.now(),
      locked: Boolean(el.isLocked),
    };

    if (exType === 'frame') {
      base.name = el.text || el.name || 'Section Frame';
    }
    if (fileId) {
      base.fileId = fileId;
    }
    if ((exType === 'arrow' || exType === 'line' || exType === 'freedraw') && el.points) {
      if ((exType === 'arrow' || exType === 'line') && el.curvePoint && !el.elbowed && el.points.length >= 2) {
        const p0 = el.points[0];
        const p1 = el.points[el.points.length - 1];
        const midX = 0.25 * p0.x + 0.5 * el.curvePoint.x + 0.25 * p1.x;
        const midY = 0.25 * p0.y + 0.5 * el.curvePoint.y + 0.25 * p1.y;
        base.points = [
          [p0.x, p0.y],
          [midX, midY],
          [p1.x, p1.y],
        ];
      } else {
        base.points = el.points.map((p) => [p.x, p.y]);
      }
      base.startArrowhead = el.startArrowhead === 'none' ? null : el.startArrowhead ?? null;
      base.endArrowhead = el.endArrowhead === 'none' ? null : el.endArrowhead ?? (exType === 'arrow' ? 'arrow' : null);
      base.startBinding = el.startBinding ?? null;
      base.endBinding = el.endBinding ?? null;
      base.elbowed = Boolean(el.elbowed);
    }
    if (exType === 'text') {
      base.text = el.text ?? '';
      base.originalText = el.text ?? '';
      base.fontSize = el.fontSize;
      base.fontFamily = el.fontFamily === 'mono' ? 3 : el.fontFamily === 'sans' ? 2 : 1;
      base.textAlign = el.textAlign;
      base.verticalAlign = 'top';
      base.containerId = null;
    }

    outElements.push(base);

    if (boundTextId) {
      const labelText =
        el.type === 'card'
          ? [el.cardTitle, el.text].filter(Boolean).join('\n')
          : el.text ?? '';
      outElements.push({
        id: boundTextId,
        type: 'text',
        x: el.x + 8,
        y: el.y + 8,
        width: Math.max(24, el.width - 16),
        height: Math.max(20, el.height - 16),
        angle: el.angle,
        strokeColor: el.strokeColor,
        backgroundColor: 'transparent',
        fillStyle: 'solid',
        strokeWidth: 1,
        strokeStyle: 'solid',
        roughness: 0,
        opacity: el.opacity,
        groupIds: el.groupIds ?? [],
        roundness: null,
        seed: el.seed + 1,
        version: 1,
        versionNonce: el.seed + 1,
        isDeleted: false,
        boundElements: null,
        updated: el.updatedAt || Date.now(),
        locked: Boolean(el.isLocked),
        text: labelText,
        originalText: labelText,
        fontSize: el.fontSize,
        fontFamily: el.fontFamily === 'mono' ? 3 : el.fontFamily === 'sans' ? 2 : 1,
        textAlign: el.textAlign,
        verticalAlign: 'middle',
        containerId: el.id,
      });
    }
  }

  return JSON.stringify(
    {
      type: 'excalidraw',
      version: 2,
      source: 'lumina-chatbot',
      elements: outElements,
      appState: { gridSize: null, viewBackgroundColor: '#ffffff' },
      files,
    },
    null,
    2
  );
}

export function exportToPngBlob(elements: DrawElement[], isDark: boolean, includeBackground = true): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const visible = elements.filter((el) => !el.isHidden);
    const bounds = getSelectionBounds(visible) ?? { x: 0, y: 0, width: 800, height: 500 };
    const pad = 32;
    const scale = 2;
    const width = Math.max(120, Math.ceil(bounds.width + pad * 2));
    const height = Math.max(120, Math.ceil(bounds.height + pad * 2));

    const canvas = document.createElement('canvas');
    canvas.width = width * scale;
    canvas.height = height * scale;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      reject(new Error('Canvas 2D context unavailable for PNG export.'));
      return;
    }

    ctx.scale(scale, scale);
    if (includeBackground) {
      ctx.fillStyle = isDark ? '#0f1219' : '#f9fafc';
      ctx.fillRect(0, 0, width, height);
    }

    ctx.translate(pad - bounds.x, pad - bounds.y);
    for (const el of elements) renderDrawElement(ctx, el, isDark);

    canvas.toBlob((blob) => {
      if (!blob) reject(new Error('Failed to encode PNG image.'));
      else resolve(blob);
    }, 'image/png');
  });
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildRoundedDiamondSvgPath(x: number, y: number, w: number, h: number, cornerFrac = 0.14): string {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const verts: Point[] = [
    { x: cx, y },
    { x: x + w, y: cy },
    { x: cx, y: y + h },
    { x, y: cy },
  ];
  const cmds: string[] = [];
  for (let i = 0; i < 4; i += 1) {
    const prev = verts[(i + 3) % 4];
    const curr = verts[i];
    const next = verts[(i + 1) % 4];
    const bx = curr.x + (prev.x - curr.x) * cornerFrac;
    const by = curr.y + (prev.y - curr.y) * cornerFrac;
    const ax = curr.x + (next.x - curr.x) * cornerFrac;
    const ay = curr.y + (next.y - curr.y) * cornerFrac;
    cmds.push(`${i === 0 ? 'M' : 'L'} ${bx.toFixed(1)} ${by.toFixed(1)}`);
    cmds.push(`Q ${curr.x.toFixed(1)} ${curr.y.toFixed(1)} ${ax.toFixed(1)} ${ay.toFixed(1)}`);
  }
  cmds.push('Z');
  return cmds.join(' ');
}

function buildRoundedPolylineSvgPath(pts: Point[], maxRadius: number): string {
  if (pts.length < 2) return '';
  if (pts.length === 2 || maxRadius <= 0) {
    return pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  }
  const cmds: string[] = [`M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`];
  for (let i = 1; i < pts.length - 1; i += 1) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const next = pts[i + 1];
    const d1x = curr.x - prev.x;
    const d1y = curr.y - prev.y;
    const d2x = next.x - curr.x;
    const d2y = next.y - curr.y;
    const len1 = Math.hypot(d1x, d1y);
    const len2 = Math.hypot(d2x, d2y);
    if (len1 < 1 || len2 < 1) {
      cmds.push(`L ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`);
      continue;
    }
    const r = Math.min(maxRadius, len1 * 0.42, len2 * 0.42);
    const bx = curr.x - (d1x / len1) * r;
    const by = curr.y - (d1y / len1) * r;
    const ax = curr.x + (d2x / len2) * r;
    const ay = curr.y + (d2y / len2) * r;
    cmds.push(`L ${bx.toFixed(1)} ${by.toFixed(1)}`);
    cmds.push(`Q ${curr.x.toFixed(1)} ${curr.y.toFixed(1)} ${ax.toFixed(1)} ${ay.toFixed(1)}`);
  }
  const last = pts[pts.length - 1];
  cmds.push(`L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`);
  return cmds.join(' ');
}

function buildInkOutlineSvgPath(outline: Point[]): string {
  if (outline.length < 3) return '';
  const mid0x = (outline[0].x + outline[1].x) / 2;
  const mid0y = (outline[0].y + outline[1].y) / 2;
  const cmds: string[] = [`M ${mid0x.toFixed(1)} ${mid0y.toFixed(1)}`];
  for (let i = 1; i < outline.length; i += 1) {
    const p0 = outline[i];
    const p1 = outline[(i + 1) % outline.length];
    cmds.push(
      `Q ${p0.x.toFixed(1)} ${p0.y.toFixed(1)} ${((p0.x + p1.x) / 2).toFixed(1)} ${((p0.y + p1.y) / 2).toFixed(1)}`
    );
  }
  cmds.push('Z');
  return cmds.join(' ');
}

function pullBackSvgPoint(tip: Point, neighbor: Point, amount: number): Point {
  const dx = neighbor.x - tip.x;
  const dy = neighbor.y - tip.y;
  const dist = Math.hypot(dx, dy);
  if (dist <= amount + 1) return tip;
  return {
    x: tip.x + (dx / dist) * amount,
    y: tip.y + (dy / dist) * amount,
  };
}

function buildSvgArrowhead(
  tip: Point,
  from: Point,
  type: ArrowheadType,
  stroke: string,
  strokeWidth: number
): string | null {
  if (type === 'none') return null;
  if (type === 'dot') {
    const r = Math.max(4, strokeWidth * 2);
    return `<circle cx="${tip.x.toFixed(1)}" cy="${tip.y.toFixed(1)}" r="${r.toFixed(1)}" fill="${stroke}" />`;
  }
  const ang = Math.atan2(tip.y - from.y, tip.x - from.x);
  const sz = Math.max(11, strokeWidth * 4.2);
  const p1x = tip.x - sz * Math.cos(ang - Math.PI / 6);
  const p1y = tip.y - sz * Math.sin(ang - Math.PI / 6);
  const p2x = tip.x - sz * Math.cos(ang + Math.PI / 6);
  const p2y = tip.y - sz * Math.sin(ang + Math.PI / 6);
  if (type === 'triangle') {
    return `<polygon points="${tip.x.toFixed(1)},${tip.y.toFixed(1)} ${p1x.toFixed(1)},${p1y.toFixed(1)} ${p2x.toFixed(1)},${p2y.toFixed(1)}" fill="${stroke}" />`;
  }
  return `<path d="M ${p1x.toFixed(1)} ${p1y.toFixed(1)} L ${tip.x.toFixed(1)} ${tip.y.toFixed(1)} L ${p2x.toFixed(1)} ${p2y.toFixed(1)}" fill="none" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" />`;
}

export function exportToSvgString(elements: DrawElement[], isDark: boolean, includeBackground = true): string {
  const visible = elements.filter((el) => !el.isHidden);
  const bounds = getSelectionBounds(visible) ?? { x: 0, y: 0, width: 800, height: 500 };
  const pad = 32;
  const vx = bounds.x - pad;
  const vy = bounds.y - pad;
  const vw = Math.max(120, Math.ceil(bounds.width + pad * 2));
  const vh = Math.max(120, Math.ceil(bounds.height + pad * 2));

  const measureCtx = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
  const body: string[] = [];
  if (includeBackground) {
    body.push(`<rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="${isDark ? '#0f1219' : '#f9fafc'}" />`);
  }

  for (const el of visible) {
    const stroke = resolveStrokeForTheme(el.strokeColor, isDark);
    const fill = resolveBgForTheme(el.backgroundColor, isDark);
    const fillOp = el.fillStyle === 'tint' ? ` fill-opacity="${isDark ? '0.56' : '0.72'}"` : '';
    const dashAttr =
      el.strokeStyle === 'dashed'
        ? ` stroke-dasharray="${Math.max(8, el.strokeWidth * 4)} ${Math.max(6, el.strokeWidth * 3)}"`
        : el.strokeStyle === 'dotted'
          ? ` stroke-dasharray="${Math.max(2, el.strokeWidth)} ${Math.max(5, el.strokeWidth * 2.4)}"`
          : '';
    const cx = el.x + el.width / 2;
    const cy = el.y + el.height / 2;
    const rot = el.angle ? ` transform="rotate(${((el.angle * 180) / Math.PI).toFixed(2)} ${cx} ${cy})"` : '';
    const op = ` opacity="${(el.opacity / 100).toFixed(2)}"`;

    if (el.type === 'frame') {
      const frameBg = fill === 'transparent' ? (isDark ? '#94a3b8' : '#0f172a') : fill;
      const frameOp = fill === 'transparent' ? '0.05' : isDark ? '0.22' : '0.3';
      body.push(
        `<g${op}${rot}><rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="12" fill="${frameBg}" fill-opacity="${frameOp}" stroke="${stroke}" stroke-opacity="0.5" stroke-width="1.5" stroke-dasharray="8 6" />`
      );
      body.push(
        `<line x1="${el.x + 12}" y1="${el.y + 30}" x2="${el.x + el.width - 12}" y2="${el.y + 30}" stroke="${stroke}" stroke-opacity="0.16" stroke-width="1" />`
      );
      body.push(
        `<text x="${el.x + 14}" y="${el.y + 19}" fill="${stroke}" font-size="13" font-weight="600" font-family="Plus Jakarta Sans, sans-serif">${escapeXml(el.text || 'Section Frame')}</text></g>`
      );
      continue;
    }

    if (el.type === 'sticky') {
      const noteBg = fill === 'transparent' ? (isDark ? '#3f3518' : '#fef3c7') : fill;
      const fold = Math.min(20, Math.min(el.width, el.height) * 0.16);
      const pts = `${el.x},${el.y} ${el.x + el.width},${el.y} ${el.x + el.width},${el.y + el.height - fold} ${el.x + el.width - fold},${el.y + el.height} ${el.x},${el.y + el.height}`;
      body.push(`<g${op}${rot}><polygon points="${pts}" fill="${noteBg}" stroke="${isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.12)'}" stroke-width="1" />`);
      if (el.text) {
        const lines = el.text.split('\n');
        const fSize = Math.min(el.fontSize, 20);
        lines.forEach((ln, idx) => {
          body.push(
            `<text x="${el.x + 16}" y="${el.y + 16 + fSize + idx * fSize * 1.34}" fill="${isDark ? '#f8fafc' : '#1e293b'}" font-size="${fSize}" font-family="Plus Jakarta Sans, sans-serif">${escapeXml(ln)}</text>`
          );
        });
      }
      body.push('</g>');
      continue;
    }

    if (el.type === 'card') {
      const meta = RESEARCH_CARD_META[el.cardKind ?? 'paper'];
      const accent = isDark ? meta.accentDark : meta.accentLight;
      const tint = isDark ? meta.tintDark : meta.tintLight;
      const surface = isDark ? '#181c26' : '#ffffff';
      const title = el.cardTitle?.trim() || (el.text?.split('\n')[0] ?? 'Knowledge Card');
      const sourceText = `${meta.label}${el.cardSource ? ` · ${el.cardSource}` : ''}`;
      body.push(`<g${op}${rot}><rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="10" fill="${surface}" stroke="${accent}" stroke-opacity="0.4" stroke-width="1.5" />`);
      body.push(`<rect x="${el.x + 1}" y="${el.y + 1}" width="${Math.max(1, el.width - 2)}" height="27" rx="9" fill="${tint}" />`);
      body.push(`<text x="${el.x + 12}" y="${el.y + 18}" fill="${accent}" font-size="10.5" font-weight="600" font-family="JetBrains Mono, monospace">${escapeXml(sourceText)}</text>`);
      body.push(`<text x="${el.x + 12}" y="${el.y + 50}" fill="${isDark ? '#f1f5f9' : '#0f172a'}" font-size="14" font-weight="600" font-family="Plus Jakarta Sans, sans-serif">${escapeXml(title)}</text></g>`);
      continue;
    }

    if (el.type === 'image' && el.imageDataUrl) {
      body.push(
        `<g${op}${rot}><image x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" href="${escapeXml(el.imageDataUrl)}" preserveAspectRatio="none" />`
      );
    } else if (el.type === 'rectangle') {
      const rx = el.roundness === 'round' ? Math.min(18, Math.min(el.width, el.height) * 0.2) : 0;
      body.push(
        `<g${op}${rot}><rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="${rx}" fill="${fill === 'transparent' ? 'none' : fill}"${fillOp} stroke="${stroke}" stroke-width="${el.strokeWidth}"${dashAttr} />`
      );
    } else if (el.type === 'ellipse') {
      body.push(
        `<g${op}${rot}><ellipse cx="${cx}" cy="${cy}" rx="${el.width / 2}" ry="${el.height / 2}" fill="${fill === 'transparent' ? 'none' : fill}"${fillOp} stroke="${stroke}" stroke-width="${el.strokeWidth}"${dashAttr} />`
      );
    } else if (el.type === 'diamond') {
      if (el.roundness === 'round') {
        const d = buildRoundedDiamondSvgPath(el.x, el.y, el.width, el.height, 0.14);
        body.push(
          `<g${op}${rot}><path d="${d}" fill="${fill === 'transparent' ? 'none' : fill}"${fillOp} stroke="${stroke}" stroke-width="${el.strokeWidth}" stroke-linejoin="round"${dashAttr} />`
        );
      } else {
        const pts = `${cx},${el.y} ${el.x + el.width},${cy} ${cx},${el.y + el.height} ${el.x},${cy}`;
        body.push(
          `<g${op}${rot}><polygon points="${pts}" fill="${fill === 'transparent' ? 'none' : fill}"${fillOp} stroke="${stroke}" stroke-width="${el.strokeWidth}" stroke-linejoin="round"${dashAttr} />`
        );
      }
    } else if (el.type === 'freedraw' && el.points && el.points.length >= 1) {
      const outline = buildInkRibbonOutline(el.points, el.pressures, el.strokeWidth, el.x, el.y);
      const d = buildInkOutlineSvgPath(outline);
      if (d) {
        body.push(`<g${op}${rot}><path d="${d}" fill="${stroke}" />`);
      } else {
        body.push(`<g${op}${rot}>`);
      }
    } else if ((el.type === 'line' || el.type === 'arrow') && el.points && el.points.length >= 2) {
      const absPts = el.points.map((p) => ({ x: el.x + p.x, y: el.y + p.y }));
      const p0 = absPts[0];
      const pLast = absPts[absPts.length - 1];
      const startHead = el.startArrowhead ?? 'none';
      const endHead = el.endArrowhead ?? (el.type === 'arrow' ? 'arrow' : 'none');
      const pullback = Math.max(4, el.strokeWidth * 1.45);

      let startTangentFrom = absPts[1];
      let endTangentFrom = absPts[absPts.length - 2];
      let d: string;

      if (el.curvePoint && !el.elbowed) {
        const ctrl = { x: el.x + el.curvePoint.x, y: el.y + el.curvePoint.y };
        const s0 = startHead === 'triangle' ? pullBackSvgPoint(p0, ctrl, pullback) : p0;
        const s1 = endHead === 'triangle' ? pullBackSvgPoint(pLast, ctrl, pullback) : pLast;
        d = `M ${s0.x.toFixed(1)} ${s0.y.toFixed(1)} Q ${ctrl.x.toFixed(1)} ${ctrl.y.toFixed(1)} ${s1.x.toFixed(1)} ${s1.y.toFixed(1)}`;
        startTangentFrom = ctrl;
        endTangentFrom = ctrl;
      } else {
        const shaftPts = absPts.map((p) => ({ ...p }));
        if (startHead === 'triangle') {
          shaftPts[0] = pullBackSvgPoint(shaftPts[0], shaftPts[1], pullback);
        }
        if (endHead === 'triangle') {
          const lastIdx = shaftPts.length - 1;
          shaftPts[lastIdx] = pullBackSvgPoint(shaftPts[lastIdx], shaftPts[lastIdx - 1], pullback);
        }
        const radius = shaftPts.length >= 3 && el.roundness !== 'sharp' ? 14 : 0;
        d = buildRoundedPolylineSvgPath(shaftPts, radius);
      }

      body.push(`<g${op}${rot}><path d="${d}" fill="none" stroke="${stroke}" stroke-width="${el.strokeWidth}" stroke-linecap="round" stroke-linejoin="round"${dashAttr} />`);
      const startSvg = buildSvgArrowhead(p0, startTangentFrom, startHead, stroke, el.strokeWidth);
      if (startSvg) body.push(startSvg);
      const endSvg = buildSvgArrowhead(pLast, endTangentFrom, endHead, stroke, el.strokeWidth);
      if (endSvg) body.push(endSvg);
    } else {
      body.push(`<g${op}${rot}>`);
    }

    if (el.text) {
      const ff = el.fontFamily === 'mono' ? 'JetBrains Mono, monospace' : el.fontFamily === 'sans' ? 'Plus Jakarta Sans, sans-serif' : 'Segoe Print, cursive, sans-serif';
      if (el.type === 'arrow' || el.type === 'line') {
        const mid = getConnectorLabelCenter(el);
        const fSize = Math.min(el.fontSize, 18);
        const measured = measureTextBlock(el.text, el.fontFamily, fSize, 220);
        const bgHex = isDark ? '#0f1219' : '#f9fafc';
        const pillBorder = isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.14)';
        const boxW = measured.width + 14;
        const boxH = measured.height + 6;
        body.push(`<rect x="${(mid.x - boxW / 2).toFixed(1)}" y="${(mid.y - boxH / 2).toFixed(1)}" width="${boxW.toFixed(1)}" height="${boxH.toFixed(1)}" rx="6" fill="${bgHex}" fill-opacity="0.94" stroke="${pillBorder}" stroke-width="1" />`);
        const startY = mid.y - measured.height / 2 + fSize * 0.85;
        measured.lines.forEach((ln, idx) => {
          body.push(`<text x="${mid.x.toFixed(1)}" y="${(startY + idx * measured.lineHeight).toFixed(1)}" fill="${stroke}" font-size="${fSize}" font-family="${ff}" text-anchor="middle">${escapeXml(ln)}</text>`);
        });
      } else {
        const isShape = el.type !== 'text';
        const fSize = isShape ? Math.min(el.fontSize, 22) : el.fontSize;
        const lh = fSize * 1.28;
        let lines = el.text.split('\n');
        if (measureCtx && isShape) {
          measureCtx.font = `500 ${fSize}px sans-serif`;
          lines = wrapTextLines(measureCtx, el.text, Math.max(24, el.width - 20));
        }
        const totalH = lines.length * lh;
        const startY = (isShape ? el.y + (el.height - totalH) / 2 : el.y) + fSize * 0.85;
        const tx = isShape ? cx : el.textAlign === 'center' ? cx : el.textAlign === 'right' ? el.x + el.width : el.x;
        const anchor = isShape || el.textAlign === 'center' ? 'middle' : el.textAlign === 'right' ? 'end' : 'start';
        lines.forEach((ln, idx) => {
          body.push(`<text x="${tx.toFixed(1)}" y="${(startY + idx * lh).toFixed(1)}" fill="${stroke}" font-size="${fSize}" font-family="${ff}" text-anchor="${anchor}">${escapeXml(ln)}</text>`);
        });
      }
    }
    body.push('</g>');
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx} ${vy} ${vw} ${vh}" width="${vw}" height="${vh}">\n${body.join('\n')}\n</svg>`;
}

export function getAskLuminaPromptHint(mode: AskLuminaMode): string {
  switch (mode) {
    case 'implement':
      return 'Turn this Lumina Canvas architecture into clean, runnable code (or SQL/pipeline steps) matching each stage:';
    case 'papers':
      return 'Search our knowledge corpus and suggest relevant research papers, methods, or citations for the concepts in this board:';
    case 'analyze':
    default:
      return 'Analyze, critique, and suggest improvements for this diagram:';
  }
}

/** Generate clean structured Mermaid + Lumina Research Card/Note inventory for sending a canvas to Chat. */
export function buildDiagramChatSummary(elements: DrawElement[], boardName: string): string {
  const nodes = elements.filter(
    (e) =>
      e.type === 'rectangle' ||
      e.type === 'diamond' ||
      e.type === 'ellipse' ||
      e.type === 'card' ||
      e.type === 'sticky' ||
      e.type === 'text'
  );
  const frames = elements.filter((e) => e.type === 'frame');
  const arrows = elements.filter((e) => e.type === 'arrow' || e.type === 'line');
  const idToAlias = new Map<string, string>();
  const nodeLines: string[] = [];

  nodes.forEach((node, idx) => {
    const alias = `N${idx + 1}`;
    idToAlias.set(node.id, alias);
    const rawLabel =
      node.type === 'card'
        ? [node.cardTitle, node.cardSource ? `(${node.cardSource})` : '', node.text].filter(Boolean).join(' — ')
        : node.text || `${node.type} ${idx + 1}`;
    const label = rawLabel.replace(/[\r\n]+/g, ' ').replace(/"/g, "'").trim().slice(0, 140);
    if (node.type === 'diamond') nodeLines.push(`  ${alias}{"${label}"}`);
    else if (node.type === 'ellipse') nodeLines.push(`  ${alias}(("${label}"))`);
    else nodeLines.push(`  ${alias}["${label}"]`);
  });

  const edgeLines: string[] = [];
  arrows.forEach((conn) => {
    const src = conn.startBinding?.elementId ? idToAlias.get(conn.startBinding.elementId) : undefined;
    const dst = conn.endBinding?.elementId ? idToAlias.get(conn.endBinding.elementId) : undefined;
    if (src && dst) {
      const edgeText = conn.text?.replace(/[\r\n]+/g, ' ').replace(/"/g, "'").trim();
      const op = conn.type === 'arrow' ? (conn.strokeStyle === 'dashed' ? '-.->' : '-->') : '---';
      edgeLines.push(edgeText ? `  ${src} ${op}|"${edgeText}"| ${dst}` : `  ${src} ${op} ${dst}`);
    }
  });

  const sectionsNote =
    frames.length > 0
      ? `\nSections: ${frames.map((f) => f.text?.trim() || 'Untitled Frame').join(', ')}`
      : '';
  const stats = `Lumina Canvas "${boardName}" (${elements.length} elements: ${nodes.length} nodes/cards/notes, ${frames.length} sections, ${arrows.length} connectors)${sectionsNote}`;
  if (nodeLines.length > 0) {
    return `${stats}\n\n\`\`\`mermaid\nflowchart LR\n${nodeLines.join('\n')}${edgeLines.length ? `\n${edgeLines.join('\n')}` : ''}\n\`\`\``;
  }
  return stats;
}

export interface SaveExportDialogOptions {
  title?: string;
  filterName?: string;
  extensions?: string[];
}

export interface SaveExportResult {
  saved: boolean;
  canceled: boolean;
  filePath?: string;
}

function inferExportDialogMeta(filename: string, options?: SaveExportDialogOptions) {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.png')) {
    return {
      title: options?.title ?? 'Export PNG Image',
      filterName: options?.filterName ?? 'PNG Image',
      extensions: options?.extensions ?? ['png'],
      isBinary: true,
    };
  }
  if (lower.endsWith('.svg')) {
    return {
      title: options?.title ?? 'Export Vector SVG',
      filterName: options?.filterName ?? 'SVG Vector Image',
      extensions: options?.extensions ?? ['svg'],
      isBinary: false,
    };
  }
  if (lower.endsWith('.excalidraw')) {
    return {
      title: options?.title ?? 'Export Excalidraw Scene',
      filterName: options?.filterName ?? 'Excalidraw File',
      extensions: options?.extensions ?? ['excalidraw', 'json'],
      isBinary: false,
    };
  }
  return {
    title: options?.title ?? 'Save Lumina Canvas',
    filterName: options?.filterName ?? 'Lumina Canvas JSON',
    extensions: options?.extensions ?? ['json'],
    isBinary: false,
  };
}

/**
 * Opens the native OS Save File Picker dialog in Tauri so users can choose their
 * preferred destination path instead of silently dumping into Downloads.
 * Falls back to a browser `<a download>` link only outside Tauri.
 */
export async function saveExportedFileWithDialog(
  blob: Blob,
  filename: string,
  options?: SaveExportDialogOptions
): Promise<SaveExportResult> {
  const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
  if (isTauri) {
    const { invoke } = await import('@tauri-apps/api/core');
    const meta = inferExportDialogMeta(filename, options);
    const filePath = await invoke<string | null>('export_pick_save_path', {
      title: meta.title,
      defaultName: filename,
      filterName: meta.filterName,
      extensions: meta.extensions,
    });
    if (!filePath) {
      return { saved: false, canceled: true };
    }
    if (meta.isBinary) {
      const bytes = Array.from(new Uint8Array(await blob.arrayBuffer()));
      await invoke('export_write_file', { filePath, bytes });
    } else {
      const content = await blob.text();
      await invoke('export_write_file', { filePath, content });
    }
    return { saved: true, canceled: false, filePath };
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { saved: true, canceled: false };
}

export function triggerFileDownload(
  blob: Blob,
  filename: string,
  options?: SaveExportDialogOptions
): Promise<SaveExportResult> {
  return saveExportedFileWithDialog(blob, filename, options);
}
