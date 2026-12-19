import type { CanvasDiagramSpec, DiagramEdgeSpec, DiagramNodeSpec } from '../../canvas/ai/types';
import { compileLuminaDrawDiagramSpec } from './diagramSpecCompiler';
import { parseDiagramTextToElements } from './mermaidImport';
import type { DrawScene } from '../types/draw';

/**
 * Deterministic, 100% offline "Explain Visually" compiler.
 * Turns selected note text (Mermaid blocks, arrow flows, headings, bullet lists,
 * or prose paragraphs) into a native editable Lumina Canvas `DrawScene`.
 */

const NODE_COLORS = ['blue', 'cyan', 'purple', 'orange', 'red'] as const;

function cleanLabel(raw: string, maxLen = 42): string {
  const cleaned = raw
    .replace(/^[-*+]\s+/, '')
    .replace(/^\d+[.)]\s+/, '')
    .replace(/^#+\s+/, '')
    .replace(/^\[[ xX]\]\s+/, '')
    .replace(/[*_`~]/g, '')
    .replace(/!\[\[([^|\]]+)(?:\|[^\]]*)?\]\]/g, '$1')
    .replace(/\[\[([^|\]]+)(?:\|([^\]]*))?\]\]/g, (_, target, alias) => String(alias || target))
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1).trim()}…`;
}

function buildFlowSpec(title: string, lines: string[]): CanvasDiagramSpec | null {
  const arrowLines = lines.filter((l) => /\s*(?:->|→|=>)\s*/.test(l));
  if (arrowLines.length === 0) return null;

  const nodesByLabel = new Map<string, DiagramNodeSpec>();
  const edges: DiagramEdgeSpec[] = [];

  for (const line of arrowLines) {
    const parts = line
      .split(/\s*(?:->|→|=>)\s*/)
      .map((p) => cleanLabel(p, 36))
      .filter(Boolean);
    if (parts.length < 2) continue;
    for (let i = 0; i < parts.length; i++) {
      const lbl = parts[i];
      const key = lbl.toLowerCase();
      if (!nodesByLabel.has(key)) {
        nodesByLabel.set(key, {
          id: `n${nodesByLabel.size + 1}`,
          label: lbl,
          shape: i === 0 || i === parts.length - 1 ? 'rounded-rectangle' : 'rectangle',
          color: NODE_COLORS[nodesByLabel.size % NODE_COLORS.length],
        });
      }
      if (i > 0) {
        const from = nodesByLabel.get(parts[i - 1].toLowerCase())!;
        const to = nodesByLabel.get(key)!;
        edges.push({ from: from.id, to: to.id });
      }
    }
  }

  const nodes = Array.from(nodesByLabel.values());
  if (nodes.length < 2 || edges.length === 0) return null;

  return {
    title,
    layout: 'flowchart',
    direction: 'LR',
    nodes,
    edges,
  };
}

function buildOutlineSpec(title: string, lines: string[]): CanvasDiagramSpec {
  const rootLabel = cleanLabel(title || 'Concept Map', 36) || 'Concept Map';
  const nodes: DiagramNodeSpec[] = [
    { id: 'root', label: rootLabel, shape: 'rounded-rectangle', color: 'blue' },
  ];
  const edges: DiagramEdgeSpec[] = [];

  let currentBranchId = 'root';
  let idx = 0;

  for (const raw of lines) {
    if (idx >= 18) break;
    const trimmed = raw.trim();
    if (!trimmed) continue;

    if (/^#{1,6}\s+/.test(trimmed)) {
      const label = cleanLabel(trimmed, 36);
      if (!label || label.toLowerCase() === rootLabel.toLowerCase()) continue;
      idx += 1;
      const id = `n${idx}`;
      nodes.push({ id, label, shape: 'rectangle', color: NODE_COLORS[idx % NODE_COLORS.length] });
      edges.push({ from: 'root', to: id });
      currentBranchId = id;
      continue;
    }

    if (/^([-*+]|\d+[.)])\s+/.test(trimmed)) {
      const label = cleanLabel(trimmed, 38);
      if (!label) continue;
      idx += 1;
      const id = `n${idx}`;
      nodes.push({ id, label, shape: 'rectangle', color: NODE_COLORS[idx % NODE_COLORS.length] });
      edges.push({ from: currentBranchId, to: id });
      continue;
    }

    // Prose sentence fallback
    const sentences = trimmed
      .split(/(?<=[.!?])\s+/)
      .map((s) => cleanLabel(s, 40))
      .filter((s) => s.length >= 4);
    for (const s of sentences) {
      if (idx >= 12) break;
      idx += 1;
      const id = `n${idx}`;
      nodes.push({ id, label: s, shape: 'rectangle', color: NODE_COLORS[idx % NODE_COLORS.length] });
      edges.push({ from: currentBranchId, to: id });
    }
  }

  return {
    title: rootLabel,
    layout: nodes.length <= 7 ? 'mindmap' : 'concept-map',
    direction: 'TB',
    nodes,
    edges,
  };
}

export function buildCanvasSceneFromText(title: string, rawText: string): DrawScene {
  const source = (rawText || '').trim();
  const baseTitle = cleanLabel(title || 'Visual Map', 36) || 'Visual Map';

  // 1. If the text contains a Mermaid code block, import it directly as editable shapes
  const mermaidMatch = source.match(/```mermaid\s*\r?\n([\s\S]*?)```/i);
  if (mermaidMatch?.[1]) {
    const imported = parseDiagramTextToElements(mermaidMatch[1].trim());
    if (imported.elements.length > 0) {
      return {
        type: 'lumina-draw',
        version: 2,
        elements: imported.elements,
        gridEnabled: false,
        snapToGrid: false,
      };
    }
  }

  const lines = source
    .replace(/^---[\s\S]*?---\s*/m, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  // 2. If the text expresses explicit flows (`A -> B -> C`), build a left-to-right flow diagram
  const flowSpec = buildFlowSpec(baseTitle, lines);
  if (flowSpec) {
    return compileLuminaDrawDiagramSpec(flowSpec);
  }

  // 3. Otherwise build a clean concept map from headings, bullets, or sentences
  return compileLuminaDrawDiagramSpec(buildOutlineSpec(baseTitle, lines));
}
