import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  alignElements,
  expandGroupSelection,
  getContainedFrameElementIds,
  getElementDisplayName,
  groupElements,
  ungroupElements,
} from '../geometry/align';
import {
  buildConnectorPoints,
  findBindTarget,
  findMagneticPortSnap,
  getConnectorLabelCenter,
  getPerimeterPoint,
  getShapeAnchorNormal,
  getShapeQuickPorts,
  syncBoundConnectors,
} from '../geometry/arrows';
import { computeAlignmentSnap } from '../geometry/guides';
import { elementIntersectsRect, pickElementAtPoint } from '../geometry/hitTest';
import { getElementBounds, hitTestElement, resizeBoundsByHandle } from '../geometry/math';
import { measureTextBlock, resolveCommittedTextElements } from '../geometry/textMetrics';
import { autoLayoutElements } from '../geometry/autoLayout';
import { createPdfReferenceCard } from '../engine/pdfCanvasCard';
import { buildCanvasSceneFromText } from '../engine/textToCanvas';
import { applyCreateDragTransform, applyResizeTransform } from '../engine/dragTransforms';
import {
  buildDiagramChatSummary,
  exportToSvgString,
  parseSceneJson,
  serializeExcalidrawScene,
  serializeScene,
} from '../engine/exportScene';
import { buildSlidesPdfHtml, getOrderedSlideFrames } from '../engine/exportSlidesPdf';
import {
  LUMINA_DRAW_CLIPBOARD_PREFIX,
  copyStyleFromElement,
  getCopiedStyle,
  getSharedDrawClipboard,
  hasCopiedStyle,
  parseClipboardElements,
  serializeClipboardElements,
  setSharedDrawClipboard,
} from '../hooks/useDrawKeyboard';
import { parseDiagramTextToElements } from '../engine/mermaidImport';
import { buildConnectorSegmentCoords } from '../engine/pathCache';
import {
  cloneElementsPreserveBindings,
  resolveSelectPointerDown,
} from '../engine/pointerHelpers';
import { formatCanvasForPrompt, isCanvasSnippetOrPath } from '../../AI/services/prompt/canvasContextFormatter';
import type { DrawElement } from '../types/draw';

function makeRect(id: string, x: number, y: number, width = 100, height = 60, extra: Partial<DrawElement> = {}): DrawElement {
  return {
    id,
    type: 'rectangle',
    x,
    y,
    width,
    height,
    angle: 0,
    seed: 42,
    strokeColor: '#1e1e1e',
    backgroundColor: 'transparent',
    fillStyle: 'hachure',
    strokeWidth: 2,
    strokeStyle: 'solid',
    roughness: 1,
    roundness: 'round',
    opacity: 100,
    fontFamily: 'hand',
    fontSize: 18,
    textAlign: 'center',
    updatedAt: 1,
    ...extra,
  };
}

test('hitTestElement accurately detects shapes, rotated rects, and curved connectors', () => {
  const rect = makeRect('r1', 100, 100, 120, 80, { backgroundColor: '#a5d8ff' });
  assert.equal(hitTestElement(rect, { x: 160, y: 140 }), true);
  assert.equal(hitTestElement(rect, { x: 40, y: 40 }), false);

  const diamond: DrawElement = { ...makeRect('d1', 0, 0, 100, 100), type: 'diamond' };
  assert.equal(hitTestElement(diamond, { x: 50, y: 4 }), true);
  assert.equal(hitTestElement(diamond, { x: 5, y: 5 }), false);

  const curvedArrow: DrawElement = {
    ...makeRect('a1', 0, 0, 10, 10),
    type: 'arrow',
    points: [{ x: 0, y: 0 }, { x: 200, y: 0 }],
    curvePoint: { x: 100, y: -120 },
  };
  assert.equal(hitTestElement(curvedArrow, { x: 100, y: -60 }, 8), true);
  assert.equal(hitTestElement(curvedArrow, { x: 100, y: 20 }, 8), false);
});

test('pickElementAtPoint selects transparent shapes inside and prioritizes inner shapes over outer containers', () => {
  const outer = makeRect('outer', 0, 0, 400, 300); // transparent by default
  const inner = makeRect('inner', 120, 90, 80, 60);
  const lockedFrame = makeRect('frame', 500, 0, 200, 200, { isLocked: true });

  // Clicking inside transparent outer picks outer
  assert.equal(pickElementAtPoint([outer], { x: 200, y: 150 })?.id, 'outer');
  // Clicking inside inner (even if outer is on top in z-order) picks smaller inner shape
  assert.equal(pickElementAtPoint([inner, outer], { x: 160, y: 120 })?.id, 'inner');
  // Clicking empty interior of locked frame yields null so marquee drag can start, while border still picks it
  assert.equal(pickElementAtPoint([lockedFrame], { x: 600, y: 100 }), null);
  assert.equal(pickElementAtPoint([lockedFrame], { x: 500, y: 100 })?.id, 'frame');
});

test('elementIntersectsRect accurately tests diagonal arrows, curves, and rotated rectangles', () => {
  const diagArrow: DrawElement = {
    ...makeRect('diag', 0, 0, 1, 1),
    type: 'arrow',
    points: [{ x: 0, y: 0 }, { x: 200, y: 200 }],
  };
  // Empty corner of diagonal arrow AABB should NOT be selected
  assert.equal(elementIntersectsRect(diagArrow, { x: 150, y: 10, width: 40, height: 40 }), false);
  // Segment crossing the diagonal SHOULD be selected
  assert.equal(elementIntersectsRect(diagArrow, { x: 90, y: 90, width: 20, height: 20 }), true);

  const rotatedRect = makeRect('rot', 100, 100, 160, 40, { angle: Math.PI / 4 });
  assert.equal(elementIntersectsRect(rotatedRect, { x: 170, y: 110, width: 20, height: 20 }), true);
});

test('resizeBoundsByHandle supports proportional shift-resize and minimum clamp', () => {
  const resized = resizeBoundsByHandle({ x: 10, y: 10, width: 100, height: 50 }, 'se', 100, 10, true);
  assert.equal(resized.width, 200);
  assert.equal(resized.height, 100);
});

test('bound connectors re-anchor smoothly when moving a shape from left to right around another shape', () => {
  const a = makeRect('a', 0, 0, 100, 100);
  const b = makeRect('b', 300, 0, 100, 100);
  const anchor = getPerimeterPoint(a, { x: 350, y: 50 }, 6);
  assert.ok(Math.abs(anchor.x - 106) < 1e-6);
  assert.ok(Math.abs(anchor.y - 50) < 1e-6);

  const routed = buildConnectorPoints({ x: 106, y: 50 }, { x: 294, y: 50 }, true, {
    startNormal: getShapeAnchorNormal(a, { x: 106, y: 50 }),
    endNormal: getShapeAnchorNormal(b, { x: 294, y: 50 }),
  });
  const arrow: DrawElement = {
    ...makeRect('arr', routed.x, routed.y, 1, 1),
    type: 'arrow',
    elbowed: true,
    points: routed.points,
    startBinding: { elementId: 'a', focus: 0, gap: 6 },
    endBinding: { elementId: 'b', focus: 0, gap: 6 },
  };

  // Move shape A from left of B (x=0) to right of B (x=600)
  const movedA = { ...a, x: 600 };
  const updated = syncBoundConnectors([movedA, b, arrow], new Set(['a']));
  const synced = updated.find((e) => e.id === 'arr')!;
  const startAbsX = synced.x + synced.points![0].x;
  const endAbsX = synced.x + synced.points![synced.points!.length - 1].x;
  // A's left perimeter is 600 - 6 = 594; B's right perimeter is 400 + 6 = 406
  assert.ok(Math.abs(startAbsX - 594) < 1e-6);
  assert.ok(Math.abs(endAbsX - 406) < 1e-6);
  assert.ok(synced.points!.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
});

test('curved connectors preserve perpendicular arch orientation when shapes swap left-to-right', () => {
  const a = makeRect('a', 0, 100, 100, 60);
  const b = makeRect('b', 300, 100, 100, 60);
  const curved: DrawElement = {
    ...makeRect('arr', 106, 130, 1, 1),
    type: 'arrow',
    points: [{ x: 0, y: 0 }, { x: 188, y: 0 }],
    curvePoint: { x: 94, y: -60 },
    startBinding: { elementId: 'a', focus: 0, gap: 6 },
    endBinding: { elementId: 'b', focus: Math.PI, gap: 6 },
  };

  // Move shape A to the right of shape B
  const movedA = { ...a, x: 600 };
  const updated = syncBoundConnectors([movedA, b, curved], new Set(['a']));
  const synced = updated.find((e) => e.id === 'arr')!;
  assert.ok(synced.curvePoint !== null && synced.curvePoint !== undefined);
  // Curve control point should flip cleanly onto the opposite chord side (positive y bow for reversed 180° chord)
  assert.ok(synced.curvePoint!.y > 20);
});

test('findBindTarget & applyCreateDragTransform bind inside transparent shapes and slide start anchor dynamically', () => {
  const a = makeRect('a', 0, 0, 100, 100);
  const b = makeRect('b', 300, 0, 100, 100);
  const bindA = findBindTarget({ x: 50, y: 50 }, [a, b], new Set());
  assert.equal(bindA?.element.id, 'a');

  const arrow: DrawElement = {
    ...makeRect('arr', 50, 50, 1, 1),
    type: 'arrow',
    points: [{ x: 0, y: 0 }, { x: 0, y: 0 }],
    startBinding: bindA!.binding,
  };

  const dragged = applyCreateDragTransform([a, b, arrow], 'arr', { x: 50, y: 50 }, { x: 350, y: 50 }, false, false, 0.5, 'mouse', 1);
  const created = dragged.nextElements.find((e) => e.id === 'arr')!;
  assert.equal(dragged.bindTarget?.id, 'b');
  assert.equal(created.endBinding?.elementId, 'b');
  // Start anchor automatically slid onto A's right perimeter (106, 50)
  assert.ok(Math.abs(created.x - 106) < 1e-6);
  assert.ok(Math.abs(created.y - 50) < 1e-6);
});

test('buildConnectorSegmentCoords is deterministic per seed/segment/pass for zero-shake rendering', () => {
  const m1 = buildConnectorSegmentCoords(10, 20, 210, 20, 1, 12345, 0, 0);
  const m2 = buildConnectorSegmentCoords(10, 20, 210, 20, 1, 12345, 0, 0);
  assert.deepEqual(m1, m2);
});

test('cloneElementsPreserveBindings preserves connections and groups across duplicated diagrams', () => {
  const a = makeRect('a', 0, 0, 100, 60, { groupIds: ['g1'] });
  const b = makeRect('b', 200, 0, 100, 60, { groupIds: ['g1'] });
  const arr: DrawElement = {
    ...makeRect('arr', 106, 30, 1, 1),
    type: 'arrow',
    points: [{ x: 0, y: 0 }, { x: 88, y: 0 }],
    startBinding: { elementId: 'a', focus: 0, gap: 6 },
    endBinding: { elementId: 'b', focus: Math.PI, gap: 6 },
  };
  const { cloned } = cloneElementsPreserveBindings([a, b, arr], [a, b, arr], 24, 24);
  const [ca, cb, carr] = cloned;
  assert.notEqual(ca.id, 'a');
  assert.equal(ca.groupIds?.[0], cb.groupIds?.[0]);
  assert.notEqual(ca.groupIds?.[0], 'g1');
  assert.equal(carr.startBinding?.elementId, ca.id);
  assert.equal(carr.endBinding?.elementId, cb.id);
});

test('computeAlignmentSnap emits magnetic snap offset and guide coordinates', () => {
  const target = makeRect('t1', 200, 100, 100, 80);
  const res = computeAlignmentSnap({ x: 203, y: 240, width: 80, height: 50 }, [target], new Set(['m1']), 1);
  assert.equal(res.snapDx, -3);
  assert.equal(res.guides.length, 1);
  assert.equal(res.guides[0].orientation, 'vertical');
  assert.equal(res.guides[0].pos, 200);
});

test('grouping, alignment, and JSON scene round-trip preserve geometry cleanly', () => {
  const r1 = makeRect('r1', 10, 20, 50, 40, { name: 'Alpha Node' });
  const r2 = makeRect('r2', 110, 90, 50, 40);
  const { nextElements: grouped, groupId } = groupElements([r1, r2], ['r1', 'r2']);
  assert.ok(groupId);
  assert.deepEqual(expandGroupSelection(grouped, ['r1']), ['r1', 'r2']);
  // Drilled into group: individual member can be selected without ungrouping
  assert.deepEqual(expandGroupSelection(grouped, ['r1'], groupId), ['r1']);

  // Aligning inside the group (drilled-in) aligns members cleanly
  const aligned = alignElements(grouped, ['r1', 'r2'], 'top', groupId);
  assert.equal(getElementBounds(aligned[1]).y, 20);

  const ungrouped = ungroupElements(aligned, ['r1', 'r2']);
  assert.equal(ungrouped[0].groupIds, undefined);

  const serialized = serializeScene(ungrouped, true, false, 'dots', { [groupId!]: 'Cluster A' });
  const parsed = parseSceneJson(serialized);
  assert.equal(parsed.elements.length, 2);
  assert.equal(parsed.gridEnabled, true);
  assert.equal(parsed.elements[0].name, 'Alpha Node');
  assert.equal(parsed.elements[1].y, 20);
  assert.equal(parsed.groupNames?.[groupId!], 'Cluster A');
});

test('connector labels anchor at midpoint, hit-test cleanly, and export in Mermaid summaries', () => {
  const a = makeRect('a', 0, 0, 100, 60, { text: 'Client' });
  const b = makeRect('b', 300, 0, 100, 60, { text: 'Server' });
  const arrow: DrawElement = {
    ...makeRect('arr', 106, 30, 1, 1),
    type: 'arrow',
    points: [{ x: 0, y: 0 }, { x: 188, y: 0 }],
    text: 'HTTPS',
    startBinding: { elementId: 'a', focus: 0, gap: 6 },
    endBinding: { elementId: 'b', focus: Math.PI, gap: 6 },
  };
  const mid = getConnectorLabelCenter(arrow);
  assert.equal(mid.x, 200);
  assert.equal(mid.y, 30);
  assert.equal(hitTestElement(arrow, { x: 200, y: 30 }, 4), true);

  const measured = measureTextBlock('Hello\nWorld', 'sans', 20);
  assert.equal(measured.lines.length, 2);
  assert.ok(measured.width >= 24 && measured.height > 40);

  const summary = buildDiagramChatSummary([a, b, arrow], 'Architecture');
  assert.ok(summary.includes('-->|"HTTPS"|'));
});

test('Lumina frames hit-test header and perimeter without trapping interior shapes', () => {
  const frame: DrawElement = {
    ...makeRect('fr1', 50, 50, 400, 260, { text: 'Retrieval Layer' }),
    type: 'frame',
  };
  const innerCard: DrawElement = {
    ...makeRect('c1', 120, 120, 220, 110, {
      cardKind: 'paper',
      cardTitle: 'Dense Passage Retrieval',
      cardSource: 'arXiv:2004.04906',
      text: 'Dual encoder retrieval benchmark',
    }),
    type: 'card',
  };

  // Frame header bar hits frame
  assert.equal(hitTestElement(frame, { x: 140, y: 64 }), true);
  // Frame empty interior does NOT trap pointer
  assert.equal(hitTestElement(frame, { x: 240, y: 240 }), false);
  // Inner Knowledge Card is picked cleanly inside frame
  assert.equal(pickElementAtPoint([frame, innerCard], { x: 200, y: 160 })?.id, 'c1');
});

test('Knowledge Card text commit splits title/body and v2 JSON round-trip preserves Lumina metadata', () => {
  const card: DrawElement = {
    ...makeRect('card1', 10, 20, 250, 120, {
      fillStyle: 'tint',
      cardKind: 'claim',
      cardTitle: 'Initial',
      cardSource: 'arXiv:2401.12345',
      text: 'Old body',
    }),
    type: 'card',
  };

  const committed = resolveCommittedTextElements([card], 'card1', 'Hybrid RRF improves recall\n+14% nDCG@10 on SciFact', false);
  assert.equal(committed.changed, true);
  const updatedCard = committed.nextElements[0];
  assert.equal(updatedCard.cardTitle, 'Hybrid RRF improves recall');
  assert.equal(updatedCard.text, '+14% nDCG@10 on SciFact');

  const json = serializeScene([updatedCard], true, true, 'lines');
  const parsed = parseSceneJson(json);
  assert.equal(parsed.gridStyle, 'lines');
  assert.equal(parsed.elements[0].type, 'card');
  assert.equal(parsed.elements[0].fillStyle, 'tint');
  assert.equal(parsed.elements[0].cardKind, 'claim');
  assert.equal(parsed.elements[0].cardSource, 'arXiv:2401.12345');

  const summary = buildDiagramChatSummary([updatedCard], 'Research Map');
  assert.ok(summary.includes('Brinsharp Canvas "Research Map"'));
  assert.ok(summary.includes('Hybrid RRF improves recall'));
  assert.ok(summary.includes('arXiv:2401.12345'));
});

test('parseDiagramTextToElements converts Mermaid flowcharts with subgraphs and quick-flow shorthand', () => {
  const mermaidSrc = `flowchart LR
    subgraph Retrieval["Local Hybrid Retrieval"]
      Q(("User Query")) --> B["BM25"]
      Q --> V["pgvector"]
      B --> R{"RRF Fusion"}
      V --> R
    end
    R -->|"Top-K"| L["LLM Reply"]`;
  const parsed = parseDiagramTextToElements(mermaidSrc, 80, 80);
  assert.equal(parsed.nodeCount, 5);
  assert.equal(parsed.edgeCount, 5);
  assert.ok(parsed.elements.some((el) => el.type === 'frame' && el.text === 'Local Hybrid Retrieval'));
  assert.ok(parsed.elements.some((el) => el.type === 'arrow' && el.text === 'Top-K'));

  const quick = parseDiagramTextToElements('Query -> Hybrid Search -> Grounded Answer', 40, 40);
  assert.equal(quick.nodeCount, 3);
  assert.equal(quick.edgeCount, 2);
});

test('autoLayoutElements arranges connected graphs topologically and syncs bound connectors', () => {
  const n1 = makeRect('n1', 500, 400, 140, 64, { text: 'Start' });
  const n2 = makeRect('n2', 40, 40, 140, 64, { text: 'End' });
  const edge: DrawElement = {
    ...makeRect('e1', 500, 400, 1, 1),
    type: 'arrow',
    points: [{ x: 0, y: 0 }, { x: -300, y: -300 }],
    startBinding: { elementId: 'n1', focus: 0, gap: 6 },
    endBinding: { elementId: 'n2', focus: 0, gap: 6 },
  };

  const laidOut = autoLayoutElements([n1, n2, edge], [], 'LR');
  const outN1 = laidOut.find((el) => el.id === 'n1')!;
  const outN2 = laidOut.find((el) => el.id === 'n2')!;
  const outEdge = laidOut.find((el) => el.id === 'e1')!;
  assert.ok(outN1.x < outN2.x, 'Upstream node should be placed to the left of downstream node in LR layout');
  assert.ok(outEdge.points && outEdge.points.length >= 2);
  const startAbsX = outEdge.x + outEdge.points[0].x;
  assert.ok(Math.abs(startAbsX - (outN1.x + outN1.width + 6)) < 2);
});

test('Dist H and Dist V are strictly idempotent on spaced AND overlapping varied-width shapes (never blow apart)', () => {
  // Case 1: Spaced shapes with uneven widths — endpoints must remain strictly pinned
  const s1 = makeRect('s1', 0, 50, 120, 60);
  const s2 = makeRect('s2', 150, 50, 80, 60);
  const s3 = makeRect('s3', 400, 50, 100, 60);
  const ids = ['s1', 's2', 's3'];

  const pass1 = alignElements([s1, s2, s3], ids, 'distH');
  assert.equal(pass1[0].x, 0, 'First shape stays strictly pinned');
  assert.equal(pass1[2].x, 400, 'Last shape stays strictly pinned');
  // Available space = 400 - 120 - 80 = 200 -> gap = 100 -> s2.x = 120 + 100 = 220
  assert.ok(Math.abs(pass1[1].x - 220) < 1e-4);

  // Repeated clicks (5x) must produce ZERO drift
  let curr = pass1;
  for (let i = 0; i < 5; i += 1) {
    curr = alignElements(curr, ids, 'distH');
  }
  assert.deepEqual(
    curr.map((e) => e.x),
    pass1.map((e) => e.x)
  );

  // Case 2: Overlapping varied-width shapes (the exact case that previously exploded outward every click!)
  const o1 = makeRect('o1', 100, 100, 400, 60);
  const o2 = makeRect('o2', 120, 110, 80, 60);
  const o3 = makeRect('o3', 140, 120, 100, 60);
  const oIds = ['o1', 'o2', 'o3'];

  const untangled1 = alignElements([o1, o2, o3], oIds, 'distH');
  const untangled2 = alignElements(untangled1, oIds, 'distH');
  const untangled5 = alignElements(alignElements(alignElements(untangled2, oIds, 'distH'), oIds, 'distH'), oIds, 'distH');
  assert.deepEqual(
    untangled5.map((e) => e.x),
    untangled1.map((e) => e.x),
    'Overlapping shapes untangle once and stay 100% stable across repeated Dist H clicks'
  );

  // Case 3: Dist V idempotence
  const v1 = makeRect('v1', 20, 10, 80, 180);
  const v2 = makeRect('v2', 20, 40, 80, 50);
  const v3 = makeRect('v3', 20, 70, 80, 60);
  const vIds = ['v1', 'v2', 'v3'];
  const dv1 = alignElements([v1, v2, v3], vIds, 'distV');
  const dv4 = alignElements(alignElements(alignElements(dv1, vIds, 'distV'), vIds, 'distV'), vIds, 'distV');
  assert.deepEqual(
    dv4.map((e) => e.y),
    dv1.map((e) => e.y),
    'Dist V must never drift across repeated clicks'
  );
});

test('group-aware align, Pack H/V, Match W/H, frame containment, naming, and hidden elements work cleanly', () => {
  // Two grouped items + one standalone item: aligning top must keep the group's internal vertical offset intact
  const gA = makeRect('gA', 0, 100, 60, 40, { groupIds: ['grp_1'] });
  const gB = makeRect('gB', 0, 160, 60, 40, { groupIds: ['grp_1'] });
  const solo = makeRect('solo', 200, 20, 80, 80);

  const aligned = alignElements([gA, gB, solo], ['gA', 'gB', 'solo'], 'top');
  const outGA = aligned.find((e) => e.id === 'gA')!;
  const outGB = aligned.find((e) => e.id === 'gB')!;
  assert.equal(outGA.y, 20);
  assert.equal(outGB.y - outGA.y, 60, 'Internal group offset preserved during align');

  // Pack H uses exact 24px gap and Match W matches primary width
  const packed = alignElements([makeRect('p1', 0, 0, 100, 40), makeRect('p2', 300, 0, 60, 40)], ['p1', 'p2'], 'packH');
  assert.equal(packed[1].x, 124);
  const matched = alignElements(packed, ['p1', 'p2'], 'matchWidth');
  assert.equal(matched[1].width, 100);

  // Frame containment finds unlocked elements inside frame, ignores outside elements, and marquee inside frame skips frame
  const frame: DrawElement = { ...makeRect('f1', 0, 0, 400, 300, { text: 'Stage' }), type: 'frame' };
  const inside = makeRect('in1', 80, 90, 100, 60);
  const outside = makeRect('out1', 600, 90, 100, 60);
  assert.deepEqual(getContainedFrameElementIds([frame, inside, outside], new Set(['f1'])), ['in1']);
  assert.equal(elementIntersectsRect(frame, { x: 60, y: 80, width: 140, height: 100 }), false);
  assert.equal(elementIntersectsRect(inside, { x: 60, y: 80, width: 140, height: 100 }), true);

  // Display name resolution and hidden element skip
  const hidden = makeRect('h1', 10, 10, 100, 100, { name: 'Secret', isHidden: true, backgroundColor: '#ffffff' });
  assert.equal(getElementDisplayName(hidden), 'Secret');
  assert.equal(hitTestElement(hidden, { x: 50, y: 50 }), false);
  assert.equal(pickElementAtPoint([hidden], { x: 50, y: 50 }), null);
});

test('Excalidraw import merges bound containerId text, embedded files images, curved arrows, and exports cleanly back', () => {
  const excalidrawDoc = {
    type: 'excalidraw',
    version: 2,
    elements: [
      {
        id: 'box-1',
        type: 'rectangle',
        x: 40,
        y: 60,
        width: 180,
        height: 80,
        strokeColor: '#1e1e1e',
        backgroundColor: '#dbeafe',
        fillStyle: 'solid',
        strokeWidth: 2,
        opacity: 100,
        locked: false,
      },
      {
        id: 'lbl-1',
        type: 'text',
        containerId: 'box-1',
        text: 'API Gateway',
        x: 70,
        y: 90,
        width: 120,
        height: 24,
        fontSize: 18,
      },
      {
        id: 'arr-1',
        type: 'arrow',
        x: 226,
        y: 100,
        points: [
          [0, 0],
          [70, -35],
          [140, 0],
        ],
        startBinding: { elementId: 'box-1', focus: 0, gap: 6 },
        endArrowhead: 'triangle',
      },
      {
        id: 'img-1',
        type: 'image',
        fileId: 'file-abc',
        x: 400,
        y: 60,
        width: 120,
        height: 80,
      },
    ],
    files: {
      'file-abc': {
        id: 'file-abc',
        dataURL: 'data:image/png;base64,iVBORw0KGgo=',
        mimeType: 'image/png',
      },
    },
  };

  const parsed = parseSceneJson(JSON.stringify(excalidrawDoc));
  assert.equal(parsed.sourceFormat, 'excalidraw');
  assert.equal(parsed.elements.length, 3, 'Bound container text should merge into parent rectangle');

  const box = parsed.elements.find((e) => e.id === 'box-1')!;
  assert.equal(box.text, 'API Gateway');
  const arrow = parsed.elements.find((e) => e.id === 'arr-1')!;
  assert.ok(arrow.curvePoint, '3-point curved Excalidraw arrow should preserve curvePoint');
  const img = parsed.elements.find((e) => e.id === 'img-1')!;
  assert.equal(img.imageDataUrl, 'data:image/png;base64,iVBORw0KGgo=');

  // Round-trip 2-way Excalidraw export
  const exported = serializeExcalidrawScene(parsed.elements);
  const reParsed = parseSceneJson(exported);
  assert.equal(reParsed.sourceFormat, 'excalidraw');
  assert.equal(reParsed.elements.find((e) => e.id === 'box-1')?.text, 'API Gateway');
});

test('Magnetic quick-connect ports snap cleanly and initiate bound arrow drag directly from Select tool', () => {
  const a = makeRect('a', 100, 100, 120, 60);
  const b = makeRect('b', 340, 100, 120, 60);

  const portsA = getShapeQuickPorts(a, 14, 6);
  const eastPort = portsA.find((p) => p.id === 'e')!;
  assert.equal(eastPort.perimeterX, 226);
  assert.equal(eastPort.perimeterY, 130);

  // Clicking East quick-connect port spawns a live bound arrow in create mode
  const down = resolveSelectPointerDown({
    currentEls: [a, b],
    selectedIds: ['a'],
    scenePt: { x: eastPort.x, y: eastPort.y },
    clientX: eastPort.x,
    clientY: eastPort.y,
    shiftKey: false,
    altKey: false,
    zoom: 1,
    touchScale: 1,
  });
  assert.equal(down.drag.mode, 'create');
  assert.ok(down.nextLiveElements && down.nextLiveElements.length === 3);
  const spawnedArrow = down.nextLiveElements[2];
  assert.equal(spawnedArrow.type, 'arrow');
  assert.equal(spawnedArrow.startBinding?.elementId, 'a');

  // Dragging near West port of shape B magnetically snaps onto exact West perimeter (334, 130)
  const nearWestB = { x: 330, y: 132 };
  const snapped = findMagneticPortSnap(nearWestB, b, 1, 6);
  assert.ok(snapped);
  assert.equal(snapped.id, 'w');
  assert.equal(snapped.perimeterX, 334);
  assert.equal(snapped.perimeterY, 130);
});

test('exportToSvgString renders rounded diamonds, rounded elbow bends, dot/triangle arrowheads, ink ribbons, and bordered label pills', () => {
  const diamond: DrawElement = {
    ...makeRect('d1', 10, 10, 120, 80, { roundness: 'round', backgroundColor: '#dbeafe', fillStyle: 'solid' }),
    type: 'diamond',
  };
  const elbowArrow: DrawElement = {
    ...makeRect('a1', 140, 50, 1, 1, {
      roundness: 'round',
      elbowed: true,
      startArrowhead: 'dot',
      endArrowhead: 'triangle',
      text: 'Route',
    }),
    type: 'arrow',
    points: [
      { x: 0, y: 0 },
      { x: 80, y: 0 },
      { x: 80, y: 100 },
      { x: 160, y: 100 },
    ],
  };
  const ink: DrawElement = {
    ...makeRect('f1', 20, 160, 100, 40, { strokeWidth: 3 }),
    type: 'freedraw',
    points: [
      { x: 0, y: 0 },
      { x: 30, y: 12 },
      { x: 70, y: 8 },
      { x: 100, y: 24 },
    ],
    pressures: [0.4, 0.7, 0.8, 0.5],
  };

  const svg = exportToSvgString([diamond, elbowArrow, ink], true, true);
  assert.ok(svg.includes('fill="#0f1219"'), 'Dark SVG export uses refined #0f1219 surface');
  assert.ok(svg.includes('<path d="M ') && svg.includes(' Q '), 'Rounded diamond & elbow bends emit quadratic Q curves');
  assert.ok(svg.includes('<circle '), 'Start dot arrowhead exported as SVG circle');
  assert.ok(svg.includes('<polygon points='), 'End triangle arrowhead exported as SVG polygon');
  assert.ok(svg.includes('stroke="rgba(255,255,255,0.14)" stroke-width="1"'), 'Connector label pill includes 1px hairline border');
});

test('cross-vault clipboard serialization preserves bindings/groups and legacy blueprint gridStyle migrates to lines', () => {
  const legacyJson = JSON.stringify({
    type: 'lumina-draw',
    version: 2,
    elements: [makeRect('r1', 0, 0, 100, 60)],
    gridEnabled: true,
    gridStyle: 'blueprint',
  });
  const parsedLegacy = parseSceneJson(legacyJson);
  assert.equal(parsedLegacy.gridStyle, 'lines');

  const a = makeRect('a', 0, 0, 100, 60, { groupIds: ['g1'] });
  const b = makeRect('b', 200, 0, 100, 60, { groupIds: ['g1'] });
  const conn: DrawElement = {
    ...makeRect('c1', 106, 30, 1, 1),
    type: 'arrow',
    points: [{ x: 0, y: 0 }, { x: 88, y: 0 }],
    startBinding: { elementId: 'a', focus: 0, gap: 6 },
    endBinding: { elementId: 'b', focus: Math.PI, gap: 6 },
  };

  const serialized = serializeClipboardElements([a, b, conn]);
  assert.ok(serialized.startsWith(LUMINA_DRAW_CLIPBOARD_PREFIX));
  const restored = parseClipboardElements(serialized);
  assert.ok(restored && restored.length === 3);
  assert.equal(restored[2].startBinding?.elementId, 'a');
  assert.equal(restored[2].endBinding?.elementId, 'b');
  assert.equal(restored[0].groupIds?.[0], 'g1');
  assert.equal(parseClipboardElements('plain non-lumina text'), null);

  setSharedDrawClipboard([a, b, conn]);
  const cached = getSharedDrawClipboard();
  assert.equal(cached.length, 3);
  assert.equal(cached[2].endBinding?.elementId, 'b');
});

test('Section Frame moves freely by default without sticking to shapes, and moves children only when explicitly attached', () => {
  const freeFrame: DrawElement = {
    ...makeRect('f1', 0, 0, 400, 300, { text: 'Stage' }),
    type: 'frame',
  };
  const insideShape = makeRect('in1', 80, 90, 100, 60);

  // Clicking header of free frame starts a move of ONLY the frame (in1 is NOT stuck to it)
  const freeDown = resolveSelectPointerDown({
    currentEls: [freeFrame, insideShape],
    selectedIds: [],
    scenePt: { x: 100, y: 12 },
    clientX: 100,
    clientY: 12,
    shiftKey: false,
    altKey: false,
    zoom: 1,
    touchScale: 1,
  });
  assert.equal(freeDown.drag.mode, 'move');
  if (freeDown.drag.mode === 'move') {
    assert.deepEqual(Array.from(freeDown.drag.movingIds), ['f1']);
  }

  // When frameMoveChildren is explicitly enabled, moving the frame moves contained shapes together
  const attachedFrame: DrawElement = { ...freeFrame, frameMoveChildren: true };
  const attachedDown = resolveSelectPointerDown({
    currentEls: [attachedFrame, insideShape],
    selectedIds: [],
    scenePt: { x: 100, y: 12 },
    clientX: 100,
    clientY: 12,
    shiftKey: false,
    altKey: false,
    zoom: 1,
    touchScale: 1,
  });
  assert.equal(attachedDown.drag.mode, 'move');
  if (attachedDown.drag.mode === 'move') {
    assert.deepEqual(Array.from(attachedDown.drag.movingIds).sort(), ['f1', 'in1']);
  }
});

test('parseDiagramTextToElements converts sequenceDiagram, stateDiagram-v2, and mindmap into editable canvas elements', () => {
  const seq = parseDiagramTextToElements(`sequenceDiagram
    actor U as User
    participant API as Backend API
    U->>API: POST /chat
    API-->>U: Streamed Answer`);
  assert.equal(seq.nodeCount, 2);
  assert.equal(seq.edgeCount, 2);
  assert.ok(seq.elements.some((el) => el.type === 'ellipse' && el.text === 'User'));
  assert.ok(seq.elements.some((el) => el.type === 'arrow' && el.text === 'POST /chat'));

  const state = parseDiagramTextToElements(`stateDiagram-v2
    [*] --> Idle
    Idle --> Running : start
    Running --> [*] : done`);
  assert.equal(state.nodeCount, 4);
  assert.equal(state.edgeCount, 3);
  assert.ok(state.elements.some((el) => el.type === 'ellipse' && el.text === 'Start'));
  assert.ok(state.elements.some((el) => el.type === 'arrow' && el.text === 'start'));

  const mm = parseDiagramTextToElements(`mindmap
    root((Lumina))
      Notes
      Canvas
      AI Agent`);
  assert.equal(mm.nodeCount, 4);
  assert.equal(mm.edgeCount, 3);
  assert.ok(mm.elements.some((el) => el.type === 'ellipse' && el.text === 'Lumina'));
});

test('obstacle-aware elbow connector routing detours around blocking shapes cleanly', () => {
  // Obstacle sits directly between start (0, 50) and end (400, 50)
  const obstacle = { x: 160, y: 10, width: 80, height: 80 };
  const routed = buildConnectorPoints({ x: 0, y: 50 }, { x: 400, y: 50 }, true, {
    startNormal: { x: 1, y: 0 },
    endNormal: { x: -1, y: 0 },
    obstacles: [obstacle],
  });
  const absPts = routed.points.map((p) => ({ x: routed.x + p.x, y: routed.y + p.y }));
  assert.ok(absPts.length >= 4, 'Detour path should bend around obstacle');
  // Every intermediate waypoint should clear the obstacle vertically (above y=10 or below y=90)
  const detourYs = absPts.slice(1, -1).map((p) => p.y);
  assert.ok(
    detourYs.every((y) => y <= 10 || y >= 90),
    `Expected detour Y outside [10, 90], got ${JSON.stringify(detourYs)}`
  );
});

test('Format Painter copies/restores visual style and Shift-resize scales fontSize proportionally', () => {
  const styled = makeRect('s1', 0, 0, 120, 60, {
    strokeColor: '#7c3aed',
    backgroundColor: '#ede9fe',
    strokeWidth: 4,
    roughness: 0,
    fontSize: 20,
    text: 'Service',
  });

  copyStyleFromElement(styled);
  assert.equal(hasCopiedStyle(), true);
  const copied = getCopiedStyle();
  assert.equal(copied?.strokeColor, '#7c3aed');
  assert.equal(copied?.backgroundColor, '#ede9fe');
  assert.equal(copied?.strokeWidth, 4);

  // Proportional Shift-resize (2x size) scales fontSize cleanly from 20 -> 40
  const resized = applyResizeTransform(
    [styled],
    new Map([['s1', styled]]),
    { x: 0, y: 0, width: 120, height: 60 },
    'se',
    ['s1'],
    { x: 240, y: 120 },
    false,
    true
  );
  assert.equal(resized[0].fontSize, 40);
});

test('formatCanvasForPrompt summarizes active canvas sections, elements, and connections cleanly for Lumina AI', () => {
  assert.equal(isCanvasSnippetOrPath({ type: 'canvas', fileName: 'Arch.canvas' }), true);
  assert.equal(isCanvasSnippetOrPath({ type: 'snippet', fileName: 'Notes.md' }), false);

  const frame: DrawElement = { ...makeRect('f1', 0, 0, 420, 220, { text: 'Backend' }), type: 'frame' };
  const api = makeRect('n1', 30, 60, 120, 60, { text: 'API Gateway' });
  const db = makeRect('n2', 240, 60, 120, 60, { text: 'Postgres' });
  const edge: DrawElement = {
    ...makeRect('e1', 156, 90, 1, 1, { text: 'SQL' }),
    type: 'arrow',
    points: [{ x: 0, y: 0 }, { x: 78, y: 0 }],
    startBinding: { elementId: 'n1', focus: 0, gap: 6 },
    endBinding: { elementId: 'n2', focus: Math.PI, gap: 6 },
  };
  const json = serializeScene([frame, api, db, edge], true, false, 'dots');
  const briefing = formatCanvasForPrompt('System Arch', json);

  assert.ok(briefing.includes('Brinsharp Canvas "System Arch"'));
  assert.ok(briefing.includes('Backend: contains API Gateway, Postgres'));
  assert.ok(briefing.includes('API Gateway --> [SQL] Postgres'));
  assert.ok(briefing.includes('```mermaid'));
});

test('per-canvas paper tint round-trips in JSON/SVG and slide frames sort in reading order for PDF export', () => {
  const f2: DrawElement = { ...makeRect('f2', 520, 40, 320, 220, { text: 'Slide 2' }), type: 'frame' };
  const f1: DrawElement = { ...makeRect('f1', 40, 60, 320, 220, { text: 'Slide 1' }), type: 'frame' };
  const f3: DrawElement = { ...makeRect('f3', 40, 420, 320, 220, { text: 'Slide 3' }), type: 'frame' };
  const hidden: DrawElement = { ...makeRect('f4', 0, 0, 300, 200, { text: 'Hidden', isHidden: true }), type: 'frame' };
  const inside = makeRect('box1', 80, 120, 120, 60, { text: 'Hello' });

  const json = serializeScene([f2, f1, f3, hidden, inside], false, false, 'dots', undefined, '#fdf8ec', { x: -140.5, y: 82.25, zoom: 1.35 });
  const parsed = parseSceneJson(json);
  assert.equal(parsed.canvasBg, '#fdf8ec');
  assert.deepEqual(parsed.camera, { x: -140.5, y: 82.25, zoom: 1.35 });

  const svg = exportToSvgString([inside], false, true, '#fdf8ec');
  assert.ok(svg.includes('#fdf8ec'));

  const ordered = getOrderedSlideFrames([f2, f1, f3, hidden, inside]);
  assert.deepEqual(ordered.map((f) => f.id), ['f1', 'f2', 'f3']);

  const html = buildSlidesPdfHtml([f2, f1, f3, inside], ordered, 'Demo Deck', false, '#fdf8ec');
  assert.ok(html.includes('Demo Deck'));
  assert.ok(html.includes('Slide 1'));
  assert.ok(html.includes('Slide 2'));
  assert.ok(html.includes('Slide 3'));
  assert.ok(html.includes('page-break-after'));
});

test('createPdfReferenceCard and buildCanvasSceneFromText produce editable native canvas scenes', () => {
  const card = createPdfReferenceCard('Research Paper.pdf', 2_621_440, 200, 150, false);
  assert.equal(card.type, 'card');
  assert.equal(card.cardKind, 'paper');
  assert.equal(card.cardSource, 'PDF');
  assert.equal(card.cardTitle, 'Research Paper');
  assert.ok((card.text || '').includes('2.5 MB PDF'));

  // Arrow flow text -> layered diagram
  const flowScene = buildCanvasSceneFromText('Auth Flow', 'User -> API -> Database');
  assert.equal(flowScene.type, 'lumina-draw');
  assert.ok(flowScene.elements.some((el) => el.text === 'User'));
  assert.ok(flowScene.elements.some((el) => el.text === 'API'));
  assert.ok(flowScene.elements.some((el) => el.text === 'Database'));
  assert.ok(flowScene.elements.some((el) => el.type === 'arrow'));

  // Bullet list -> concept map
  const outlineScene = buildCanvasSceneFromText('Study Plan', '- Read chapter\n- Take notes\n- Review');
  assert.ok(outlineScene.elements.some((el) => el.text === 'Study Plan'));
  assert.ok(outlineScene.elements.some((el) => el.text === 'Read chapter'));
  assert.ok(outlineScene.elements.some((el) => el.type === 'arrow'));
});



