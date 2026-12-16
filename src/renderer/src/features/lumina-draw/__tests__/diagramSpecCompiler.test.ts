import { describe, it, expect } from 'vitest';
import {
  compileLuminaDrawDiagramSpec,
  MAX_DRAW_DIAGRAM_EDGES,
  MAX_DRAW_DIAGRAM_NODES,
} from '../engine/diagramSpecCompiler';
import { normalizeCanvasContentToLuminaDraw } from '../engine/legacyCanvasAdapter';
import { parseSceneJson } from '../engine/exportScene';
import type { DrawElement } from '../types/draw';

function overlaps(a: DrawElement, b: DrawElement): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

describe('Lumina Draw Semantic Diagram Compiler & Legacy Adapter', () => {
  it('compiles a TB flowchart into native lumina-draw v2 with zero overlapping nodes and bound arrows', () => {
    const scene = compileLuminaDrawDiagramSpec({
      title: 'RAG Pipeline',
      layout: 'flowchart',
      direction: 'TB',
      nodes: [
        { id: 'q', label: 'User Query', shape: 'pill', color: 'blue' },
        { id: 'fts', label: 'Lexical BM25', shape: 'server', description: 'Exact keyword match', color: 'cyan' },
        { id: 'vec', label: 'Vector DB', shape: 'cylinder', description: 'Semantic embeddings', color: 'purple' },
        { id: 'rrf', label: 'RRF Fusion', shape: 'diamond', color: 'orange' },
        { id: 'ans', label: 'Grounded Answer', shape: 'rounded-rectangle', color: 'green' },
      ],
      edges: [
        { from: 'q', to: 'fts', label: 'tokens' },
        { from: 'q', to: 'vec', label: 'embed' },
        { from: 'fts', to: 'rrf' },
        { from: 'vec', to: 'rrf' },
        { from: 'rrf', to: 'ans', label: 'top-k' },
      ],
    });

    expect(scene.type).toBe('lumina-draw');
    expect(scene.version).toBe(2);

    const titleEl = scene.elements.find((e) => e.type === 'text');
    expect(titleEl?.text).toBe('RAG Pipeline');
    expect(titleEl?.fontSize).toBe(22);

    const shapes = scene.elements.filter((e) => e.type !== 'arrow' && e.type !== 'text' && e.type !== 'frame');
    expect(shapes).toHaveLength(5);
    for (let i = 0; i < shapes.length; i++) {
      for (let j = i + 1; j < shapes.length; j++) {
        expect(overlaps(shapes[i], shapes[j])).toBe(false);
      }
    }

    const arrows = scene.elements.filter((e) => e.type === 'arrow');
    expect(arrows).toHaveLength(5);
    const shapeIds = new Set(shapes.map((s) => s.id));
    for (const arrow of arrows) {
      expect(arrow.startBinding?.elementId).toBeTruthy();
      expect(arrow.endBinding?.elementId).toBeTruthy();
      expect(shapeIds.has(arrow.startBinding!.elementId)).toBe(true);
      expect(shapeIds.has(arrow.endBinding!.elementId)).toBe(true);
    }
  });

  it('auto-sizes Section Frames behind grouped member nodes in LR architecture diagrams', () => {
    const scene = compileLuminaDrawDiagramSpec({
      layout: 'architecture',
      direction: 'LR',
      groups: [{ id: 'storage', label: 'Storage Layer', color: 'cyan', nodeIds: ['db', 'cache'] }],
      nodes: [
        { id: 'api', label: 'API Gateway', shape: 'server' },
        { id: 'db', label: 'SQLite', shape: 'cylinder' },
        { id: 'cache', label: 'LRU Cache', shape: 'hexagon' },
      ],
      edges: [
        { from: 'api', to: 'db' },
        { from: 'api', to: 'cache', strokeDash: 'dashed' },
      ],
    });

    const frame = scene.elements.find((e) => e.type === 'frame');
    expect(frame).toBeDefined();
    expect(frame!.text).toBe('Storage Layer');
    expect(scene.elements.indexOf(frame!)).toBe(0);

    const arrows = scene.elements.filter((e) => e.type === 'arrow');
    expect(arrows).toHaveLength(2);
    expect(arrows[0].elbowed).toBe(true);
    expect(arrows[1].strokeStyle).toBe('dashed');
  });

  it('enforces performance node & edge caps', () => {
    const nodes = Array.from({ length: 85 }, (_, i) => ({ id: `n${i}`, label: `Node ${i}` }));
    const edges = Array.from({ length: 140 }, (_, i) => ({ from: `n${i % 50}`, to: `n${(i + 1) % 50}` }));

    const scene = compileLuminaDrawDiagramSpec({ layout: 'mindmap', nodes, edges });
    const shapeCount = scene.elements.filter((e) => e.type !== 'arrow').length;
    const arrowCount = scene.elements.filter((e) => e.type === 'arrow').length;
    expect(shapeCount).toBeLessThanOrEqual(MAX_DRAW_DIAGRAM_NODES);
    expect(arrowCount).toBeLessThanOrEqual(MAX_DRAW_DIAGRAM_EDGES);
  });

  it('migrates legacy .canvas JSON ({ nodes, edges, strokes }) seamlessly into lumina-draw v2', () => {
    const legacyJson = JSON.stringify({
      nodes: [
        { id: 'g1', type: 'group', title: 'Core', x: 40, y: 40, width: 500, height: 220, color: 'cyan' },
        { id: 'n1', type: 'shape', shape: 'rounded-rectangle', text: 'Input', x: 80, y: 100, width: 160, height: 64, color: 'blue' },
        { id: 'n2', type: 'sticky', text: 'Note', x: 320, y: 100, width: 180, height: 100, color: 'yellow' },
      ],
      edges: [
        { id: 'e1', fromNode: 'n1', toNode: 'n2', label: 'flows', lineStyle: 'step', strokeDash: 'dashed', toEnd: 'arrow' },
      ],
      strokes: [
        { id: 's1', color: 'red', strokeWidth: 3, points: [{ x: 10, y: 10 }, { x: 40, y: 50 }] },
      ],
    });

    const migrated = normalizeCanvasContentToLuminaDraw(legacyJson);
    const parsed = parseSceneJson(migrated);
    expect(parsed.sourceFormat).toBe('lumina');
    expect(parsed.elements.some((e) => e.type === 'frame' && e.text === 'Core')).toBe(true);
    expect(parsed.elements.some((e) => e.type === 'rectangle' && e.text === 'Input')).toBe(true);
    expect(parsed.elements.some((e) => e.type === 'sticky' && e.text === 'Note')).toBe(true);
    expect(parsed.elements.some((e) => e.type === 'arrow' && e.text === 'flows' && e.elbowed === true)).toBe(true);
    expect(parsed.elements.some((e) => e.type === 'freedraw')).toBe(true);
  });
});
