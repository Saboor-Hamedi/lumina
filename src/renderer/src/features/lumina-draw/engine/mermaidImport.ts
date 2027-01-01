import { DEFAULT_INK_LIGHT } from '../constants/defaults';
import { buildConnectorPoints, getPerimeterPoint, getShapeAnchorNormal } from '../geometry/arrows';
import { randomSeed, uid } from '../geometry/math';
import type { DrawElement } from '../types/draw';

interface ParsedNode {
  key: string;
  label: string;
  shape: 'rectangle' | 'diamond' | 'ellipse' | 'card';
  subgraph?: string;
}

interface ParsedEdge {
  from: string;
  to: string;
  label?: string;
  dashed?: boolean;
  directed: boolean;
}

const NODE_COLORS = [
  { bg: '#dbeafe', stroke: '#2563eb' },
  { bg: '#ccfbf1', stroke: '#0f766e' },
  { bg: '#ede9fe', stroke: '#6d28d9' },
  { bg: '#fef3c7', stroke: '#d97706' },
  { bg: '#ffe4e6', stroke: '#dc2626' },
];

function stripQuotes(s: string): string {
  const t = s.trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    return t.slice(1, -1).trim();
  }
  return t;
}

function parseNodeToken(raw: string): { key: string; label?: string; shape?: ParsedNode['shape'] } | null {
  const clean = raw.trim().replace(/;+$/, '').trim();
  if (!clean) return null;

  // Match shapes: A(("label")), A(["label"]), A[("label")], A{"label"}, A["label"], A("label")
  const patterns: { re: RegExp; shape: ParsedNode['shape'] }[] = [
    { re: /^([A-Za-z0-9_.-]+)\s*\(\((.+)\)\)$/, shape: 'ellipse' },
    { re: /^([A-Za-z0-9_.-]+)\s*\(\[(.+)\]\)$/, shape: 'ellipse' },
    { re: /^([A-Za-z0-9_.-]+)\s*\[\((.+)\)\]$/, shape: 'card' },
    { re: /^([A-Za-z0-9_.-]+)\s*\{\{(.+)\}\}$/, shape: 'diamond' },
    { re: /^([A-Za-z0-9_.-]+)\s*\{(.+)\}$/, shape: 'diamond' },
    { re: /^([A-Za-z0-9_.-]+)\s*\[(.+)\]$/, shape: 'rectangle' },
    { re: /^([A-Za-z0-9_.-]+)\s*\((.+)\)$/, shape: 'rectangle' },
  ];

  for (const { re, shape } of patterns) {
    const m = clean.match(re);
    if (m) {
      return {
        key: m[1].trim(),
        label: stripQuotes(m[2]).replace(/<br\s*\/?>/gi, '\n'),
        shape,
      };
    }
  }

  // Plain label or identifier (supports quick-flow syntax like "User Query -> Search -> Answer")
  if (/^[A-Za-z0-9_.-]+$/.test(clean)) {
    return { key: clean };
  }

  const label = stripQuotes(clean).replace(/<br\s*\/?>/gi, '\n');
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 32);
  if (!slug) return null;
  return { key: `n_${slug}`, label, shape: 'rectangle' };
}

function upsertNode(
  map: Map<string, ParsedNode>,
  token: { key: string; label?: string; shape?: ParsedNode['shape'] },
  subgraph?: string
) {
  const existing = map.get(token.key);
  if (!existing) {
    map.set(token.key, {
      key: token.key,
      label: token.label ?? token.key,
      shape: token.shape ?? 'rectangle',
      subgraph,
    });
  } else {
    if (token.label && existing.label === existing.key) existing.label = token.label;
    if (token.shape) existing.shape = token.shape;
    if (subgraph && !existing.subgraph) existing.subgraph = subgraph;
  }
}

/**
 * Parse Mermaid `sequenceDiagram`, `stateDiagram(-v2)`, `mindmap`,
 * `flowchart LR/TD`, `graph TB`, OR plain arrow shorthand (`Query -> Search -> Answer`)
 * into editable Lumina Canvas nodes, frames, and bound arrows.
 */
function preprocessSpecialMermaidSyntax(rawLines: string[]): string[] {
  if (rawLines.length === 0) return rawLines;
  const first = rawLines[0].toLowerCase();

  // 1. Sequence diagram -> participants + labeled directed arrows
  if (first.startsWith('sequencediagram')) {
    const out: string[] = ['flowchart LR'];
    for (let i = 1; i < rawLines.length; i += 1) {
      const line = rawLines[i];
      const partMatch = line.match(/^(?:participant|actor)\s+([A-Za-z0-9_.-]+)(?:\s+as\s+(.+))?$/i);
      if (partMatch) {
        const id = partMatch[1];
        const label = stripQuotes(partMatch[2] || id);
        out.push(
          line.toLowerCase().startsWith('actor') ? `${id}(("${label}"))` : `${id}["${label}"]`
        );
        continue;
      }
      const msgMatch = line.match(
        /^([A-Za-z0-9_.]+(?:-[A-Za-z0-9_.]+)*)\s*(-->>|->>|-->|->|--x|-x)\s*[+-]?([A-Za-z0-9_.]+(?:-[A-Za-z0-9_.]+)*)\s*:\s*(.+)$/i
      );
      if (msgMatch) {
        const [, from, op, to, msg] = msgMatch;
        const dashed = op.startsWith('--');
        const arrow = dashed ? '-.->' : '-->';
        const cleanMsg = stripQuotes(msg).replace(/\|/g, '/');
        out.push(`${from} ${arrow}|"${cleanMsg}"| ${to}`);
      }
    }
    return out;
  }

  // 2. State diagram -> Start/End ellipses + state nodes + labeled transitions
  if (first.startsWith('statediagram')) {
    const out: string[] = ['flowchart TB'];
    let sawStart = false;
    let sawEnd = false;
    for (let i = 1; i < rawLines.length; i += 1) {
      const line = rawLines[i];
      const aliasMatch = line.match(/^state\s+"([^"]+)"\s+as\s+([A-Za-z0-9_.-]+)$/i);
      if (aliasMatch) {
        out.push(`${aliasMatch[2]}["${aliasMatch[1]}"]`);
        continue;
      }
      const transMatch = line.match(
        /^(\[\*\]|[A-Za-z0-9_.-]+)\s*-->\s*(\[\*\]|[A-Za-z0-9_.-]+)(?:\s*:\s*(.+))?$/
      );
      if (transMatch) {
        let [, from, to, label] = transMatch;
        if (from === '[*]') {
          from = '__start';
          if (!sawStart) {
            out.push('__start(("Start"))');
            sawStart = true;
          }
        }
        if (to === '[*]') {
          to = '__end';
          if (!sawEnd) {
            out.push('__end(("End"))');
            sawEnd = true;
          }
        }
        const cleanLabel = label ? stripQuotes(label).replace(/\|/g, '/') : '';
        out.push(cleanLabel ? `${from} -->|"${cleanLabel}"| ${to}` : `${from} --> ${to}`);
      }
    }
    return out;
  }

  return rawLines;
}

function preprocessMindmapSyntax(sourceText: string): string[] | null {
  const rawLines = sourceText
    .replace(/^```(?:mermaid)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0 && !l.trim().startsWith('%%'));
  if (rawLines.length === 0 || !rawLines[0].trim().toLowerCase().startsWith('mindmap')) {
    return null;
  }

  const out: string[] = ['flowchart LR'];
  const stack: Array<{ indent: number; id: string }> = [];
  let seq = 0;

  for (let i = 1; i < rawLines.length; i += 1) {
    const raw = rawLines[i];
    const indent = raw.search(/\S/);
    const trimmed = raw.trim();
    if (!trimmed) continue;

    seq += 1;
    const id = `mm_${seq}`;
    const cleanLabel = trimmed
      .replace(/^root\s*\(\((.+)\)\)$/i, '$1')
      .replace(/^root\s*\((.+)\)$/i, '$1')
      .replace(/^\(\((.+)\)\)$/, '$1')
      .replace(/^\((.+)\)$/, '$1')
      .replace(/^\[(.+)\]$/, '$1')
      .replace(/^::icon\(.*\)$/, '')
      .trim();
    if (!cleanLabel) continue;

    while (stack.length > 0 && stack[stack.length - 1].indent >= indent) {
      stack.pop();
    }

    if (stack.length === 0) {
      out.push(`${id}(("${cleanLabel}"))`);
    } else {
      const parent = stack[stack.length - 1];
      out.push(`${parent.id} --> ${id}["${cleanLabel}"]`);
    }
    stack.push({ indent, id });
  }

  return out;
}

export function parseDiagramTextToElements(
  sourceText: string,
  originX = 100,
  originY = 100
): { elements: DrawElement[]; nodeCount: number; edgeCount: number; direction: 'LR' | 'TB' } {
  const mindmapLines = preprocessMindmapSyntax(sourceText);
  const rawLines =
    mindmapLines ??
    preprocessSpecialMermaidSyntax(
      sourceText
        .replace(/^```(?:mermaid)?\s*/i, '')
        .replace(/```\s*$/i, '')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l.length > 0 && !l.startsWith('%%'))
    );

  let direction: 'LR' | 'TB' = 'LR';
  const nodes = new Map<string, ParsedNode>();
  const edges: ParsedEdge[] = [];
  const subgraphs: string[] = [];
  let activeSubgraph: string | undefined;

  const edgeSplitRe = /\s+(-->|==>|-\.->|---|->|--\s+[^-]+\s+-->)\s+/;

  for (const line of rawLines) {
    const dirMatch = line.match(/^(?:flowchart|graph)\s+(LR|RL|TB|TD|BT)\b/i);
    if (dirMatch) {
      const d = dirMatch[1].toUpperCase();
      direction = d === 'TB' || d === 'TD' || d === 'BT' ? 'TB' : 'LR';
      continue;
    }

    if (/^(?:classDef|class|style|linkStyle|click|direction)\b/i.test(line)) {
      continue;
    }

    const subMatch = line.match(/^subgraph\s+(?:[A-Za-z0-9_-]+\s*\[(.+)\]|(.+))$/i);
    if (subMatch) {
      activeSubgraph = stripQuotes(subMatch[1] ?? subMatch[2] ?? 'Group');
      if (!subgraphs.includes(activeSubgraph)) subgraphs.push(activeSubgraph);
      continue;
    }

    if (/^end$/i.test(line)) {
      activeSubgraph = undefined;
      continue;
    }

    // Handle chained edges on one line: A --> B -->|label| C
    if (edgeSplitRe.test(line) || /-->|-\.->|==>|->|---/.test(line)) {
      // Tokenize sequentially by arrow operators
      const edgeOpRe = /(-->|==>|-\.->|---|->)(?:\|([^|]+)\|)?|--\s+([^-\n]+?)\s+-->/g;
      let lastIndex = 0;
      const chainNodes: ReturnType<typeof parseNodeToken>[] = [];
      const chainOps: { label?: string; dashed: boolean; directed: boolean }[] = [];

      let match: RegExpExecArray | null;
      while ((match = edgeOpRe.exec(line)) !== null) {
        const leftPart = line.slice(lastIndex, match.index).trim();
        if (leftPart) {
          chainNodes.push(parseNodeToken(leftPart));
        }
        const op = match[1] ?? '-->';
        const pipeLabel = match[2]?.trim();
        const inlineLabel = match[3]?.trim();
        chainOps.push({
          label: pipeLabel ? stripQuotes(pipeLabel) : inlineLabel ? stripQuotes(inlineLabel) : undefined,
          dashed: op === '-.->',
          directed: op !== '---',
        });
        lastIndex = match.index + match[0].length;
      }

      const tailPart = line.slice(lastIndex).trim();
      if (tailPart) {
        chainNodes.push(parseNodeToken(tailPart));
      }

      for (let i = 0; i < chainNodes.length; i += 1) {
        const tok = chainNodes[i];
        if (tok) upsertNode(nodes, tok, activeSubgraph);
        if (i > 0 && chainNodes[i - 1] && tok && chainOps[i - 1]) {
          const prevTok = chainNodes[i - 1]!;
          const op = chainOps[i - 1];
          edges.push({
            from: prevTok.key,
            to: tok.key,
            label: op.label,
            dashed: op.dashed,
            directed: op.directed,
          });
        }
      }
      continue;
    }

    // Standalone node declaration
    const single = parseNodeToken(line);
    if (single) {
      upsertNode(nodes, single, activeSubgraph);
    }
  }

  const nodeList = Array.from(nodes.values());
  if (nodeList.length === 0) {
    return { elements: [], nodeCount: 0, edgeCount: 0, direction };
  }

  // Topological BFS layering
  const inDegree = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  for (const n of nodeList) {
    inDegree.set(n.key, 0);
    outgoing.set(n.key, []);
  }
  for (const e of edges) {
    if (e.from === e.to) continue;
    outgoing.get(e.from)?.push(e.to);
    inDegree.set(e.to, (inDegree.get(e.to) ?? 0) + 1);
  }

  const layerOf = new Map<string, number>();
  const queue: string[] = [];
  for (const n of nodeList) {
    if ((inDegree.get(n.key) ?? 0) === 0) {
      layerOf.set(n.key, 0);
      queue.push(n.key);
    }
  }
  if (queue.length === 0) {
    layerOf.set(nodeList[0].key, 0);
    queue.push(nodeList[0].key);
  }

  let safety = 0;
  while (queue.length > 0 && safety < nodeList.length * 16) {
    safety += 1;
    const curr = queue.shift()!;
    const currLayer = layerOf.get(curr) ?? 0;
    for (const next of outgoing.get(curr) ?? []) {
      const existing = layerOf.get(next);
      if (existing === undefined || (existing < currLayer + 1 && currLayer < nodeList.length)) {
        layerOf.set(next, currLayer + 1);
        queue.push(next);
      }
    }
  }

  for (const n of nodeList) {
    if (!layerOf.has(n.key)) layerOf.set(n.key, 0);
  }

  const layers = new Map<number, ParsedNode[]>();
  for (const n of nodeList) {
    const l = layerOf.get(n.key) ?? 0;
    const arr = layers.get(l) ?? [];
    arr.push(n);
    layers.set(l, arr);
  }

  const sortedLayerIndices = Array.from(layers.keys()).sort((a, b) => a - b);
  const gapPrimary = direction === 'LR' ? 250 : 148;
  const gapSecondary = direction === 'LR' ? 128 : 230;

  const elementByKey = new Map<string, DrawElement>();
  const shapeElements: DrawElement[] = [];

  for (const lIdx of sortedLayerIndices) {
    const bucket = layers.get(lIdx) ?? [];
    const palette = NODE_COLORS[lIdx % NODE_COLORS.length];
    const totalSpan = (bucket.length - 1) * gapSecondary;

    bucket.forEach((node, idx) => {
      const labelLen = node.label.length;
      const w = node.shape === 'diamond' ? 168 : Math.min(220, Math.max(156, labelLen * 8 + 42));
      const h = node.shape === 'diamond' ? 104 : node.shape === 'card' ? 92 : 72;

      const secondaryOffset = idx * gapSecondary - totalSpan / 2;
      const cx = direction === 'LR' ? originX + lIdx * gapPrimary : originX + 260 + secondaryOffset;
      const cy = direction === 'LR' ? originY + 180 + secondaryOffset : originY + lIdx * gapPrimary;

      const el: DrawElement = {
        id: uid(),
        type: node.shape,
        x: Math.round(cx - w / 2),
        y: Math.round(cy - h / 2),
        width: w,
        height: h,
        angle: 0,
        seed: randomSeed(),
        strokeColor: palette.stroke,
        backgroundColor: palette.bg,
        fillStyle: 'tint',
        strokeWidth: 2,
        strokeStyle: 'solid',
        roughness: 0,
        roundness: 'round',
        opacity: 100,
        text: node.shape === 'card' ? '' : node.label,
        cardTitle: node.shape === 'card' ? node.label : undefined,
        cardKind: node.shape === 'card' ? 'code' : undefined,
        cardSource: node.shape === 'card' ? 'Storage / Data' : undefined,
        fontFamily: 'sans',
        fontSize: 16,
        textAlign: 'center',
        updatedAt: Date.now(),
      };
      elementByKey.set(node.key, el);
      shapeElements.push(el);
    });
  }

  // Create Section Frames around subgraphs (placed behind nodes in z-order)
  const frameElements: DrawElement[] = [];
  for (const subTitle of subgraphs) {
    const members = nodeList
      .filter((n) => n.subgraph === subTitle)
      .map((n) => elementByKey.get(n.key))
      .filter((el): el is DrawElement => Boolean(el));
    if (members.length === 0) continue;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const m of members) {
      minX = Math.min(minX, m.x);
      minY = Math.min(minY, m.y);
      maxX = Math.max(maxX, m.x + m.width);
      maxY = Math.max(maxY, m.y + m.height);
    }
    const padX = 28;
    const padTop = 44;
    const padBottom = 26;
    frameElements.push({
      id: uid(),
      type: 'frame',
      x: Math.round(minX - padX),
      y: Math.round(minY - padTop),
      width: Math.round(maxX - minX + padX * 2),
      height: Math.round(maxY - minY + padTop + padBottom),
      angle: 0,
      seed: randomSeed(),
      strokeColor: '#2563eb',
      backgroundColor: '#dbeafe',
      fillStyle: 'tint',
      strokeWidth: 1.5,
      strokeStyle: 'dashed',
      roughness: 0,
      roundness: 'round',
      opacity: 100,
      text: subTitle,
      fontFamily: 'sans',
      fontSize: 14,
      textAlign: 'left',
      updatedAt: Date.now(),
    });
  }

  // Build bound connectors
  const connectorElements: DrawElement[] = [];
  for (const edge of edges) {
    const src = elementByKey.get(edge.from);
    const dst = elementByKey.get(edge.to);
    if (!src || !dst) continue;

    const srcCenter = { x: src.x + src.width / 2, y: src.y + src.height / 2 };
    const dstCenter = { x: dst.x + dst.width / 2, y: dst.y + dst.height / 2 };
    const startPt = getPerimeterPoint(src, dstCenter, 6);
    const endPt = getPerimeterPoint(dst, srcCenter, 6);
    const routed = buildConnectorPoints(startPt, endPt, false, {
      startNormal: getShapeAnchorNormal(src, startPt),
      endNormal: getShapeAnchorNormal(dst, endPt),
    });

    connectorElements.push({
      id: uid(),
      type: edge.directed ? 'arrow' : 'line',
      x: routed.x,
      y: routed.y,
      width: 1,
      height: 1,
      angle: 0,
      seed: randomSeed(),
      strokeColor: DEFAULT_INK_LIGHT,
      backgroundColor: 'transparent',
      fillStyle: 'tint',
      strokeWidth: 2,
      strokeStyle: edge.dashed ? 'dashed' : 'solid',
      roughness: 0,
      roundness: 'round',
      opacity: 100,
      points: routed.points,
      text: edge.label,
      fontFamily: 'sans',
      fontSize: 14,
      textAlign: 'center',
      startArrowhead: 'none',
      endArrowhead: edge.directed ? 'arrow' : 'none',
      elbowed: false,
      startBinding: { elementId: src.id, focus: 0, gap: 6 },
      endBinding: { elementId: dst.id, focus: Math.PI, gap: 6 },
      updatedAt: Date.now(),
    });
  }

  return {
    elements: [...frameElements, ...shapeElements, ...connectorElements],
    nodeCount: shapeElements.length,
    edgeCount: connectorElements.length,
    direction,
  };
}