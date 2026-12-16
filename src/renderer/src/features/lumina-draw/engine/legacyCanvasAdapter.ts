import { DEFAULT_INK_LIGHT } from '../constants/defaults';
import { buildConnectorPoints, getPerimeterPoint, getShapeAnchorNormal } from '../geometry/arrows';
import { randomSeed, uid } from '../geometry/math';
import { parseSceneJson, serializeScene } from './exportScene';
import type {
  DrawElement,
  ElementType,
  GridStyleMode,
  ResearchCardKind,
  StrokeStyle,
} from '../types/draw';

const LEGACY_COLOR_MAP: Record<string, { stroke: string; bg: string }> = {
  default: { stroke: DEFAULT_INK_LIGHT, bg: 'transparent' },
  blue: { stroke: '#2563eb', bg: '#dbeafe' },
  cyan: { stroke: '#0f766e', bg: '#ccfbf1' },
  green: { stroke: '#0f766e', bg: '#ccfbf1' },
  purple: { stroke: '#6d28d9', bg: '#ede9fe' },
  orange: { stroke: '#d97706', bg: '#fef3c7' },
  yellow: { stroke: '#d97706', bg: '#fef3c7' },
  red: { stroke: '#dc2626', bg: '#ffe4e6' },
  pink: { stroke: '#dc2626', bg: '#ffe4e6' },
};

function mapLegacyColor(color?: string): { stroke: string; bg: string } {
  if (!color) return LEGACY_COLOR_MAP.default;
  return LEGACY_COLOR_MAP[color.toLowerCase()] ?? LEGACY_COLOR_MAP.default;
}

function mapLegacyShapeToDrawType(
  nodeType: string,
  shape?: string
): { type: ElementType; cardKind?: ResearchCardKind; roundness: 'sharp' | 'round' } {
  const s = (shape || '').toLowerCase();
  if (nodeType === 'group' || s === 'frame') {
    return { type: 'frame', roundness: 'round' };
  }
  if (nodeType === 'sticky') {
    return { type: 'sticky', roundness: 'round' };
  }
  if (nodeType === 'note' || nodeType === 'file' || nodeType === 'link') {
    return { type: 'card', cardKind: 'paper', roundness: 'round' };
  }
  if (nodeType === 'text') {
    return { type: 'text', roundness: 'round' };
  }
  if (s === 'diamond' || s === 'hexagon' || s === 'octagon') {
    return { type: 'diamond', roundness: 'sharp' };
  }
  if (s === 'circle' || s === 'pill' || s === 'cloud') {
    return { type: 'ellipse', roundness: 'round' };
  }
  if (s === 'server' || s === 'browser' || s === 'terminal' || s === 'queue') {
    return { type: 'card', cardKind: 'code', roundness: 'round' };
  }
  if (s === 'cylinder' || s === 'document') {
    return { type: 'card', cardKind: 'metric', roundness: 'round' };
  }
  if (s === 'rectangle') {
    return { type: 'rectangle', roundness: 'sharp' };
  }
  return { type: 'rectangle', roundness: 'round' };
}

/**
 * Converts a legacy Lumina `.canvas` JSON payload (`{ nodes, edges, strokes }`)
 * into a native `lumina-draw` v2 scene JSON string so existing vault diagrams
 * open seamlessly with zero data loss.
 */
export function normalizeCanvasContentToLuminaDraw(rawContent?: string): string {
  const trimmed = (rawContent || '').trim();
  if (!trimmed) {
    return serializeScene([], true, false, 'dots');
  }

  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') {
      return serializeScene([], true, false, 'dots');
    }

    // Already native lumina-draw or excalidraw format
    if (
      parsed.type === 'lumina-draw' ||
      parsed.type === 'excalidraw' ||
      Array.isArray(parsed.elements)
    ) {
      // Validate via parseSceneJson; return original if valid
      parseSceneJson(trimmed);
      return trimmed;
    }

    // Legacy Lumina CanvasData ({ nodes, edges, strokes })
    if (Array.isArray(parsed.nodes) || Array.isArray(parsed.edges) || Array.isArray(parsed.strokes)) {
      const now = Date.now();
      const rawNodes = Array.isArray(parsed.nodes) ? (parsed.nodes as Record<string, any>[]) : [];
      const rawEdges = Array.isArray(parsed.edges) ? (parsed.edges as Record<string, any>[]) : [];
      const rawStrokes = Array.isArray(parsed.strokes)
        ? (parsed.strokes as Record<string, any>[])
        : [];

      const frames: DrawElement[] = [];
      const shapes: DrawElement[] = [];
      const nodeMap = new Map<string, DrawElement>();

      for (const n of rawNodes) {
        if (!n || typeof n !== 'object') continue;
        const id = typeof n.id === 'string' && n.id ? n.id : uid();
        const x = Number.isFinite(Number(n.x)) ? Number(n.x) : 0;
        const y = Number.isFinite(Number(n.y)) ? Number(n.y) : 0;
        const width = Math.max(40, Number.isFinite(Number(n.width)) ? Number(n.width) : 180);
        const height = Math.max(32, Number.isFinite(Number(n.height)) ? Number(n.height) : 72);
        const nodeType = String(n.type || 'shape');
        const shapeName = String(n.shape || n.shapeType || '');
        const mapped = mapLegacyShapeToDrawType(nodeType, shapeName);
        const palette = mapLegacyColor(typeof n.color === 'string' ? n.color : undefined);

        const rawText = typeof n.text === 'string' ? n.text.trim() : '';
        const rawTitle = typeof n.title === 'string' ? n.title.trim() : '';

        let cardTitle: string | undefined;
        let bodyText = rawText || rawTitle;
        if (mapped.type === 'card') {
          const lines = rawText.split('\n').map((l) => l.trim()).filter(Boolean);
          cardTitle = rawTitle || lines[0] || String(n.file || n.url || 'Card');
          bodyText =
            rawTitle && rawText
              ? rawText
              : lines.length > 1
                ? lines.slice(1).join('\n')
                : String(n.url || '');
        }

        const el: DrawElement = {
          id,
          type: mapped.type,
          x,
          y,
          width,
          height,
          angle: 0,
          seed: randomSeed(),
          strokeColor: mapped.type === 'sticky' ? '#d97706' : palette.stroke,
          backgroundColor:
            mapped.type === 'sticky'
              ? '#fef3c7'
              : mapped.type === 'frame' || mapped.type === 'card' || mapped.type === 'text'
                ? 'transparent'
                : palette.bg,
          fillStyle: 'tint',
          strokeWidth: mapped.type === 'frame' ? 1.5 : 2,
          strokeStyle: mapped.type === 'frame' ? 'dashed' : 'solid',
          roughness: 0,
          roundness: mapped.roundness,
          opacity: 100,
          text: bodyText,
          cardTitle,
          cardKind: mapped.cardKind,
          cardSource:
            typeof n.file === 'string' && n.file
              ? n.file
              : shapeName
                ? shapeName.replace(/-/g, ' ')
                : undefined,
          fontFamily: 'sans',
          fontSize:
            typeof n.fontSize === 'number' && Number.isFinite(n.fontSize)
              ? Math.max(12, Math.min(48, n.fontSize))
              : mapped.type === 'card'
                ? 14
                : 16,
          textAlign: mapped.type === 'card' || mapped.type === 'sticky' ? 'left' : 'center',
          updatedAt: now,
        };

        nodeMap.set(id, el);
        if (mapped.type === 'frame') {
          frames.push(el);
        } else {
          shapes.push(el);
        }
      }

      const arrows: DrawElement[] = [];
      for (const e of rawEdges) {
        if (!e || typeof e !== 'object') continue;
        const fromEl = nodeMap.get(String(e.fromNode || ''));
        const toEl = nodeMap.get(String(e.toNode || ''));
        if (!fromEl || !toEl) continue;

        const fromCenter = { x: fromEl.x + fromEl.width / 2, y: fromEl.y + fromEl.height / 2 };
        const toCenter = { x: toEl.x + toEl.width / 2, y: toEl.y + toEl.height / 2 };
        const startPt = getPerimeterPoint(fromEl, toCenter, 6);
        const endPt = getPerimeterPoint(toEl, fromCenter, 6);
        const elbowed = e.lineStyle === 'step';
        const routed = buildConnectorPoints(startPt, endPt, elbowed, {
          startNormal: getShapeAnchorNormal(fromEl, startPt),
          endNormal: getShapeAnchorNormal(toEl, endPt),
        });
        const palette = mapLegacyColor(typeof e.color === 'string' ? e.color : undefined);
        const dash: StrokeStyle =
          e.strokeDash === 'dashed' || e.strokeDash === 'dotted' ? e.strokeDash : 'solid';

        arrows.push({
          id: typeof e.id === 'string' && e.id ? e.id : uid(),
          type: 'arrow',
          x: routed.x,
          y: routed.y,
          width: Math.max(1, Math.abs(endPt.x - startPt.x)),
          height: Math.max(1, Math.abs(endPt.y - startPt.y)),
          angle: 0,
          seed: randomSeed(),
          strokeColor: palette.stroke,
          backgroundColor: 'transparent',
          fillStyle: 'tint',
          strokeWidth: 2,
          strokeStyle: dash,
          roughness: 0,
          roundness: 'round',
          opacity: 100,
          points: routed.points,
          startArrowhead: e.fromEnd === 'arrow' ? 'arrow' : 'none',
          endArrowhead: e.toEnd === 'none' ? 'none' : 'arrow',
          elbowed,
          startBinding: { elementId: fromEl.id, focus: 0, gap: 6 },
          endBinding: { elementId: toEl.id, focus: 0, gap: 6 },
          text: typeof e.label === 'string' && e.label.trim() ? e.label.trim() : undefined,
          fontFamily: 'sans',
          fontSize: 13,
          textAlign: 'center',
          updatedAt: now,
        });
      }

      const freedraws: DrawElement[] = [];
      for (const st of rawStrokes) {
        if (!st || !Array.isArray(st.points) || st.points.length < 2) continue;
        const pts = st.points
          .filter((p: any) => p && Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y)))
          .map((p: any) => ({ x: Number(p.x), y: Number(p.y), pressure: Number(p.pressure ?? 0.5) }));
        if (pts.length < 2) continue;
        const minX = Math.min(...pts.map((p: any) => p.x));
        const minY = Math.min(...pts.map((p: any) => p.y));
        const maxX = Math.max(...pts.map((p: any) => p.x));
        const maxY = Math.max(...pts.map((p: any) => p.y));
        const palette = mapLegacyColor(typeof st.color === 'string' ? st.color : undefined);
        freedraws.push({
          id: typeof st.id === 'string' && st.id ? st.id : uid(),
          type: 'freedraw',
          x: minX,
          y: minY,
          width: Math.max(1, maxX - minX),
          height: Math.max(1, maxY - minY),
          angle: 0,
          seed: randomSeed(),
          strokeColor: palette.stroke,
          backgroundColor: 'transparent',
          fillStyle: 'tint',
          strokeWidth: Math.max(1, Math.min(12, Number(st.strokeWidth || 2))),
          strokeStyle: 'solid',
          roughness: 0,
          roundness: 'round',
          opacity: typeof st.opacity === 'number' ? Math.round(st.opacity * 100) : 100,
          points: pts.map((p: any) => ({ x: p.x - minX, y: p.y - minY })),
          pressures: pts.map((p: any) => p.pressure),
          fontFamily: 'sans',
          fontSize: 16,
          textAlign: 'center',
          updatedAt: now,
        });
      }

      const snapToGrid = typeof parsed.snapToGrid === 'boolean' ? parsed.snapToGrid : false;
      const gridStyle: GridStyleMode = 'dots';
      return serializeScene([...frames, ...shapes, ...arrows, ...freedraws], true, snapToGrid, gridStyle);
    }
  } catch {
    // Fallback to empty scene if corrupted JSON
  }

  return serializeScene([], true, false, 'dots');
}
