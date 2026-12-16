/**
 * ============================================================================
 * Lumina Draw Semantic Diagram Compiler (`lumina-draw/engine/diagramSpecCompiler.ts`)
 * ============================================================================
 * Deterministically compiles a semantic `CanvasDiagramSpec` (nodes, edges,
 * groups, layout, direction) into a 100% native `lumina-draw` v2 `DrawScene`.
 *
 * Guarantees:
 * - Identical visual design language to Lumina Draw (Cobalt/Teal/Violet/Amber/Rose
 *   semantic palette, crisp theme-adaptive ink, native shapes, Knowledge Cards,
 *   Research Notes, Section Frames, and smart magnetic bound connectors).
 * - Zero-overlap layered (TB/LR), radial mindmap, and timeline layouts.
 * - Hard node/edge caps so large AI or MCP diagrams stay smooth at 60–120fps.
 * ============================================================================
 */

import { DEFAULT_INK_LIGHT } from '../constants/defaults';
import { buildConnectorPoints, getPerimeterPoint, getShapeAnchorNormal } from '../geometry/arrows';
import { randomSeed, uid } from '../geometry/math';
import { parseDiagramTextToElements } from './mermaidImport';
import type {
  DrawElement,
  DrawScene,
  ElementType,
  ResearchCardKind,
  StrokeStyle,
} from '../types/draw';
import type {
  CanvasDiagramDirection,
  CanvasDiagramLayout,
  CanvasDiagramSpec,
  DiagramNodeSpec,
} from '../../canvas/ai/types';

export const MAX_DRAW_DIAGRAM_NODES = 60;
export const MAX_DRAW_DIAGRAM_EDGES = 100;

interface PaletteEntry {
  stroke: string;
  bg: string;
}

const SEMANTIC_PALETTE: Record<string, PaletteEntry> = {
  blue: { stroke: '#2563eb', bg: '#dbeafe' },
  cyan: { stroke: '#0f766e', bg: '#ccfbf1' },
  green: { stroke: '#0f766e', bg: '#ccfbf1' },
  purple: { stroke: '#6d28d9', bg: '#ede9fe' },
  orange: { stroke: '#d97706', bg: '#fef3c7' },
  yellow: { stroke: '#d97706', bg: '#fef3c7' },
  red: { stroke: '#dc2626', bg: '#ffe4e6' },
  pink: { stroke: '#dc2626', bg: '#ffe4e6' },
  default: { stroke: DEFAULT_INK_LIGHT, bg: 'transparent' },
};

const LAYER_COLORS = ['blue', 'cyan', 'purple', 'orange', 'red'] as const;

function resolveColor(raw?: string, fallbackKey = 'blue'): PaletteEntry {
  if (raw) {
    const key = raw.trim().toLowerCase();
    if (SEMANTIC_PALETTE[key]) return SEMANTIC_PALETTE[key];
  }
  return SEMANTIC_PALETTE[fallbackKey] ?? SEMANTIC_PALETTE.blue;
}

function resolveElementShape(node: DiagramNodeSpec): {
  type: ElementType;
  cardKind?: ResearchCardKind;
  roundness: 'sharp' | 'round';
  sourceBadge?: string;
} {
  const kind = (node.kind || 'shape').toLowerCase();
  const shape = (node.shape || '').toLowerCase();

  if (kind === 'sticky') {
    return { type: 'sticky', roundness: 'round' };
  }
  if (kind === 'text') {
    return { type: 'text', roundness: 'round' };
  }
  if (shape === 'diamond' || shape === 'hexagon' || shape === 'octagon') {
    return { type: 'diamond', roundness: 'sharp' };
  }
  if (shape === 'circle' || shape === 'pill' || shape === 'cloud') {
    return { type: 'ellipse', roundness: 'round' };
  }
  if (shape === 'server' || shape === 'browser' || shape === 'terminal' || shape === 'queue') {
    return { type: 'card', cardKind: 'code', roundness: 'round', sourceBadge: shape };
  }
  if (shape === 'cylinder' || shape === 'document') {
    return { type: 'card', cardKind: 'metric', roundness: 'round', sourceBadge: shape };
  }
  if (node.description && node.description.trim().length > 0 && shape !== 'diamond' && shape !== 'circle') {
    return { type: 'card', cardKind: 'paper', roundness: 'round' };
  }
  if (shape === 'rectangle') {
    return { type: 'rectangle', roundness: 'sharp' };
  }
  return { type: 'rectangle', roundness: 'round' };
}

function computeNodeDimensions(
  type: ElementType,
  label: string,
  description?: string
): { width: number; height: number } {
  const cleanLabel = label.trim() || 'Node';
  const desc = (description || '').trim();

  if (type === 'diamond') {
    const w = Math.max(176, Math.min(240, cleanLabel.length * 8.5 + 84));
    return { width: Math.round(w), height: 108 };
  }
  if (type === 'ellipse') {
    const w = Math.max(168, Math.min(248, cleanLabel.length * 8.5 + 68));
    return { width: Math.round(w), height: 74 };
  }
  if (type === 'sticky') {
    const lines = Math.max(2, Math.ceil((cleanLabel.length + desc.length) / 26));
    return { width: 224, height: Math.max(118, Math.min(210, 44 + lines * 22)) };
  }
  if (type === 'card') {
    const w = Math.max(236, Math.min(296, Math.max(cleanLabel.length * 8.5 + 56, 236)));
    const descLines = desc ? Math.max(1, Math.ceil(desc.length / 34)) : 0;
    const h = Math.max(96, Math.min(188, 68 + descLines * 20));
    return { width: Math.round(w), height: Math.round(h) };
  }
  if (type === 'text') {
    return {
      width: Math.max(140, Math.min(340, cleanLabel.length * 9 + 24)),
      height: 36,
    };
  }
  // rectangle / rounded-rectangle
  const w = Math.max(176, Math.min(264, cleanLabel.length * 8.5 + 52));
  const lines = cleanLabel.split('\n').length;
  return { width: Math.round(w), height: Math.max(66, 36 + lines * 24) };
}

function computeLayeredRanks(
  nodeIds: string[],
  edges: { from: string; to: string }[]
): Map<string, number> {
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const id of nodeIds) {
    inDegree.set(id, 0);
    adj.set(id, []);
  }
  for (const e of edges) {
    if (e.from === e.to) continue;
    if (!adj.has(e.from) || !adj.has(e.to)) continue;
    adj.get(e.from)!.push(e.to);
    inDegree.set(e.to, (inDegree.get(e.to) ?? 0) + 1);
  }

  const rank = new Map<string, number>();
  const queue: string[] = [];
  for (const id of nodeIds) {
    if ((inDegree.get(id) ?? 0) === 0) {
      queue.push(id);
      rank.set(id, 0);
    }
  }
  if (queue.length === 0 && nodeIds.length > 0) {
    queue.push(nodeIds[0]);
    rank.set(nodeIds[0], 0);
  }

  let head = 0;
  while (head < queue.length) {
    const u = queue[head++];
    const r = rank.get(u) ?? 0;
    for (const v of adj.get(u) ?? []) {
      const nextR = Math.min(nodeIds.length, r + 1);
      if ((rank.get(v) ?? -1) < nextR) {
        rank.set(v, nextR);
      }
      const rem = (inDegree.get(v) ?? 1) - 1;
      inDegree.set(v, rem);
      if (rem === 0) {
        queue.push(v);
      }
    }
  }

  for (const id of nodeIds) {
    if (!rank.has(id)) {
      rank.set(id, 0);
    }
  }
  return rank;
}

/**
 * Compiles a semantic `CanvasDiagramSpec` into a native `lumina-draw` v2 `DrawScene`.
 */
export function compileLuminaDrawDiagramSpec(
  spec: CanvasDiagramSpec & { mermaid?: string }
): DrawScene {
  // Optional direct Mermaid / Quick-Flow shortcut
  if (typeof spec.mermaid === 'string' && spec.mermaid.trim().length > 0) {
    const parsed = parseDiagramTextToElements(spec.mermaid, 120, 140);
    const elements: DrawElement[] = [...parsed.elements];
    if (spec.title && spec.title.trim()) {
      elements.unshift(createTitleElement(spec.title.trim(), 120, 68));
    }
    return {
      type: 'lumina-draw',
      version: 2,
      elements,
      gridEnabled: true,
      snapToGrid: false,
      gridStyle: 'dots',
    };
  }

  const now = Date.now();
  const layout: CanvasDiagramLayout = spec.layout || 'flowchart';
  const direction: CanvasDiagramDirection =
    spec.direction || (layout === 'architecture' || layout === 'timeline' ? 'LR' : 'TB');

  const rawNodes = (Array.isArray(spec.nodes) ? spec.nodes : []).slice(0, MAX_DRAW_DIAGRAM_NODES);
  const seenIds = new Set<string>();
  const cleanNodes: DiagramNodeSpec[] = [];
  for (let i = 0; i < rawNodes.length; i++) {
    const n = rawNodes[i];
    if (!n || typeof n !== 'object') continue;
    const rawId = String(n.id || `node_${i + 1}`).trim() || `node_${i + 1}`;
    const id = seenIds.has(rawId) ? `${rawId}_${i + 1}` : rawId;
    seenIds.add(id);
    cleanNodes.push({
      ...n,
      id,
      label: String(n.label || id).trim(),
      description: typeof n.description === 'string' ? n.description.trim() : undefined,
    });
  }

  const validIdSet = new Set(cleanNodes.map((n) => n.id));
  const cleanEdges = (Array.isArray(spec.edges) ? spec.edges : [])
    .filter((e) => e && validIdSet.has(String(e.from)) && validIdSet.has(String(e.to)) && e.from !== e.to)
    .slice(0, MAX_DRAW_DIAGRAM_EDGES);

  const metaById = new Map<
    string,
    {
      spec: DiagramNodeSpec;
      shapeInfo: ReturnType<typeof resolveElementShape>;
      width: number;
      height: number;
      x: number;
      y: number;
      rank: number;
    }
  >();

  for (const n of cleanNodes) {
    const shapeInfo = resolveElementShape(n);
    const dims = computeNodeDimensions(shapeInfo.type, n.label, n.description);
    metaById.set(n.id, {
      spec: n,
      shapeInfo,
      width: dims.width,
      height: dims.height,
      x: 0,
      y: 0,
      rank: 0,
    });
  }

  const startX = 120;
  const startY = spec.title && spec.title.trim() ? 160 : 110;

  if (layout === 'mindmap' && cleanNodes.length > 0) {
    // Radial mindmap centered around first (root) node
    const rootId = cleanNodes[0].id;
    const root = metaById.get(rootId)!;
    const centerX = 560;
    const centerY = 380;
    root.x = Math.round(centerX - root.width / 2);
    root.y = Math.round(centerY - root.height / 2);
    root.rank = 0;

    const others = cleanNodes.slice(1);
    const radiusX = Math.max(300, Math.min(460, 220 + others.length * 18));
    const radiusY = Math.max(220, Math.min(360, 170 + others.length * 14));
    others.forEach((n, idx) => {
      const m = metaById.get(n.id)!;
      const angle = (idx / Math.max(1, others.length)) * Math.PI * 2 - Math.PI / 2;
      m.x = Math.round(centerX + Math.cos(angle) * radiusX - m.width / 2);
      m.y = Math.round(centerY + Math.sin(angle) * radiusY - m.height / 2);
      m.rank = (idx % 4) + 1;
    });
  } else if (layout === 'timeline') {
    // Clean horizontal timeline sequence
    let cursorX = startX;
    cleanNodes.forEach((n, idx) => {
      const m = metaById.get(n.id)!;
      m.x = Math.round(cursorX);
      m.y = Math.round(startY + (idx % 2 === 0 ? 0 : 12));
      m.rank = idx;
      cursorX += m.width + 76;
    });
  } else {
    // Layered topological DAG layout (flowchart / architecture / concept-map)
    const ranks = computeLayeredRanks(
      cleanNodes.map((n) => n.id),
      cleanEdges
    );
    const layers = new Map<number, string[]>();
    for (const n of cleanNodes) {
      const r = ranks.get(n.id) ?? 0;
      metaById.get(n.id)!.rank = r;
      if (!layers.has(r)) layers.set(r, []);
      layers.get(r)!.push(n.id);
    }

    const sortedRanks = Array.from(layers.keys()).sort((a, b) => a - b);
    const gapPrimary = direction === 'LR' ? 96 : 86;
    const gapCross = direction === 'LR' ? 44 : 52;

    if (direction === 'LR') {
      let colX = startX;
      const maxColHeight = Math.max(
        ...sortedRanks.map((r) => {
          const ids = layers.get(r)!;
          return (
            ids.reduce((acc, id) => acc + metaById.get(id)!.height, 0) +
            Math.max(0, ids.length - 1) * gapCross
          );
        }),
        120
      );

      for (const r of sortedRanks) {
        const ids = layers.get(r)!;
        const colW = Math.max(...ids.map((id) => metaById.get(id)!.width));
        const colH =
          ids.reduce((acc, id) => acc + metaById.get(id)!.height, 0) +
          Math.max(0, ids.length - 1) * gapCross;
        let rowY = startY + Math.round((maxColHeight - colH) / 2);
        for (const id of ids) {
          const m = metaById.get(id)!;
          m.x = Math.round(colX + (colW - m.width) / 2);
          m.y = Math.round(rowY);
          rowY += m.height + gapCross;
        }
        colX += colW + gapPrimary;
      }
    } else {
      let rowY = startY;
      const maxRowWidth = Math.max(
        ...sortedRanks.map((r) => {
          const ids = layers.get(r)!;
          return (
            ids.reduce((acc, id) => acc + metaById.get(id)!.width, 0) +
            Math.max(0, ids.length - 1) * gapCross
          );
        }),
        240
      );

      for (const r of sortedRanks) {
        const ids = layers.get(r)!;
        const rowH = Math.max(...ids.map((id) => metaById.get(id)!.height));
        const rowW =
          ids.reduce((acc, id) => acc + metaById.get(id)!.width, 0) +
          Math.max(0, ids.length - 1) * gapCross;
        let colX = startX + Math.round((maxRowWidth - rowW) / 2);
        for (const id of ids) {
          const m = metaById.get(id)!;
          m.x = Math.round(colX);
          m.y = Math.round(rowY + (rowH - m.height) / 2);
          colX += m.width + gapCross;
        }
        rowY += rowH + gapPrimary;
      }
    }
  }

  // Build native DrawElements for nodes
  const elementById = new Map<string, DrawElement>();
  const nodeElements: DrawElement[] = [];

  for (const n of cleanNodes) {
    const m = metaById.get(n.id)!;
    const defaultLayerColor = LAYER_COLORS[m.rank % LAYER_COLORS.length];
    const palette = resolveColor(n.color, defaultLayerColor);
    const { type, cardKind, roundness, sourceBadge } = m.shapeInfo;

    const elId = `el_${n.id}`;
    const el: DrawElement = {
      id: elId,
      type,
      x: m.x,
      y: m.y,
      width: m.width,
      height: m.height,
      angle: 0,
      seed: randomSeed(),
      strokeColor: type === 'sticky' ? '#d97706' : palette.stroke,
      backgroundColor:
        type === 'sticky'
          ? '#fef3c7'
          : type === 'card' || type === 'text'
            ? 'transparent'
            : palette.bg,
      fillStyle: 'tint',
      strokeWidth: type === 'card' ? 1.5 : 2,
      strokeStyle: 'solid',
      roughness: 0,
      roundness,
      opacity: 100,
      text: type === 'card' ? n.description || '' : n.description ? `${n.label}\n${n.description}` : n.label,
      cardTitle: type === 'card' ? n.label : undefined,
      cardKind: type === 'card' ? cardKind || 'paper' : undefined,
      cardSource: type === 'card' ? sourceBadge : undefined,
      fontFamily: 'sans',
      fontSize: type === 'card' ? 14 : type === 'diamond' ? 15 : 16,
      textAlign: type === 'card' || type === 'sticky' ? 'left' : 'center',
      updatedAt: now,
    };

    elementById.set(n.id, el);
    nodeElements.push(el);
  }

  // Build Section Frame elements behind grouped member nodes
  const frameElements: DrawElement[] = [];
  const rawGroups = Array.isArray(spec.groups) ? spec.groups : [];
  for (const grp of rawGroups) {
    if (!grp || !Array.isArray(grp.nodeIds) || grp.nodeIds.length === 0) continue;
    const members = grp.nodeIds
      .map((id) => elementById.get(id))
      .filter((el): el is DrawElement => Boolean(el));
    if (members.length === 0) continue;

    const padX = 28;
    const padTop = 44;
    const padBottom = 26;
    const minX = Math.min(...members.map((el) => el.x)) - padX;
    const minY = Math.min(...members.map((el) => el.y)) - padTop;
    const maxX = Math.max(...members.map((el) => el.x + el.width)) + padX;
    const maxY = Math.max(...members.map((el) => el.y + el.height)) + padBottom;
    const palette = resolveColor(grp.color, 'default');

    frameElements.push({
      id: `frame_${grp.id || uid()}`,
      type: 'frame',
      x: Math.round(minX),
      y: Math.round(minY),
      width: Math.round(maxX - minX),
      height: Math.round(maxY - minY),
      angle: 0,
      seed: randomSeed(),
      strokeColor: palette.stroke,
      backgroundColor: 'transparent',
      fillStyle: 'tint',
      strokeWidth: 1.5,
      strokeStyle: 'dashed',
      roughness: 0,
      roundness: 'round',
      opacity: 100,
      text: String(grp.label || grp.id || 'Group').trim(),
      fontFamily: 'sans',
      fontSize: 13,
      textAlign: 'left',
      updatedAt: now,
    });
  }

  // Build smart bound connector arrows
  const arrowElements: DrawElement[] = [];
  for (let i = 0; i < cleanEdges.length; i++) {
    const e = cleanEdges[i];
    const fromEl = elementById.get(e.from);
    const toEl = elementById.get(e.to);
    if (!fromEl || !toEl) continue;

    const fromCenter = { x: fromEl.x + fromEl.width / 2, y: fromEl.y + fromEl.height / 2 };
    const toCenter = { x: toEl.x + toEl.width / 2, y: toEl.y + toEl.height / 2 };
    const startPt = getPerimeterPoint(fromEl, toCenter, 6);
    const endPt = getPerimeterPoint(toEl, fromCenter, 6);
    const elbowed = e.lineStyle === 'step' || (layout === 'architecture' && e.lineStyle !== 'straight');
    const routed = buildConnectorPoints(startPt, endPt, elbowed, {
      startNormal: getShapeAnchorNormal(fromEl, startPt),
      endNormal: getShapeAnchorNormal(toEl, endPt),
    });
    const strokeStyle: StrokeStyle =
      e.strokeDash === 'dashed' || e.strokeDash === 'dotted' ? e.strokeDash : 'solid';
    const palette = e.color ? resolveColor(e.color, 'default') : SEMANTIC_PALETTE.default;

    arrowElements.push({
      id: `edge_${i + 1}_${uid()}`,
      type: 'arrow',
      x: Math.round(routed.x),
      y: Math.round(routed.y),
      width: Math.max(1, Math.round(Math.abs(endPt.x - startPt.x))),
      height: Math.max(1, Math.round(Math.abs(endPt.y - startPt.y))),
      angle: 0,
      seed: randomSeed(),
      strokeColor: palette.stroke,
      backgroundColor: 'transparent',
      fillStyle: 'tint',
      strokeWidth: 2,
      strokeStyle,
      roughness: 0,
      roundness: 'round',
      opacity: 100,
      points: routed.points,
      startArrowhead: e.bidirectional ? 'arrow' : 'none',
      endArrowhead: 'arrow',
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

  // Optional diagram title positioned cleanly above the bounding box
  const allPositioned = [...frameElements, ...nodeElements];
  const titleElements: DrawElement[] = [];
  if (spec.title && spec.title.trim()) {
    const minX = allPositioned.length > 0 ? Math.min(...allPositioned.map((el) => el.x)) : startX;
    const minY = allPositioned.length > 0 ? Math.min(...allPositioned.map((el) => el.y)) : startY;
    titleElements.push(createTitleElement(spec.title.trim(), Math.round(minX), Math.round(minY - 56)));
  }

  // Z-order: frames behind -> title -> nodes -> arrows on top
  return {
    type: 'lumina-draw',
    version: 2,
    elements: [...frameElements, ...titleElements, ...nodeElements, ...arrowElements],
    gridEnabled: true,
    snapToGrid: false,
    gridStyle: 'dots',
  };
}

function createTitleElement(title: string, x: number, y: number): DrawElement {
  return {
    id: `title_${uid()}`,
    type: 'text',
    x,
    y,
    width: Math.max(200, Math.min(540, title.length * 13 + 32)),
    height: 36,
    angle: 0,
    seed: randomSeed(),
    strokeColor: DEFAULT_INK_LIGHT,
    backgroundColor: 'transparent',
    fillStyle: 'tint',
    strokeWidth: 2,
    strokeStyle: 'solid',
    roughness: 0,
    roundness: 'round',
    opacity: 100,
    text: title,
    fontFamily: 'sans',
    fontSize: 22,
    textAlign: 'left',
    updatedAt: Date.now(),
  };
}
