import { DEFAULT_INK_LIGHT } from '../constants/defaults';
import { buildConnectorPoints, getPerimeterPoint, getShapeAnchorNormal } from '../geometry/arrows';
import { randomSeed, uid } from '../geometry/math';
import type { DrawElement, ResearchCardKind } from '../types/draw';
import { TEMPLATE_WRITE_TEMPLATES } from './templateWrite';

export interface DiagramTemplate {
  id: string;
  label: string;
  category: string;
  description: string;
  createElements: () => DrawElement[];
}

function makeShape(
  type: 'rectangle' | 'diamond' | 'ellipse',
  x: number,
  y: number,
  width: number,
  height: number,
  text: string,
  backgroundColor: string,
  strokeColor = DEFAULT_INK_LIGHT
): DrawElement {
  return {
    id: uid(),
    type,
    x,
    y,
    width,
    height,
    angle: 0,
    seed: randomSeed(),
    strokeColor,
    backgroundColor,
    fillStyle: 'tint',
    strokeWidth: 2,
    strokeStyle: 'solid',
    roughness: 0,
    roundness: 'round',
    opacity: 100,
    text,
    fontFamily: 'sans',
    fontSize: 16,
    textAlign: 'center',
    updatedAt: Date.now(),
  };
}

function makeFrame(
  x: number,
  y: number,
  width: number,
  height: number,
  title: string,
  backgroundColor = '#dbeafe',
  strokeColor = '#2563eb'
): DrawElement {
  return {
    id: uid(),
    type: 'frame',
    x,
    y,
    width,
    height,
    angle: 0,
    seed: randomSeed(),
    strokeColor,
    backgroundColor,
    fillStyle: 'tint',
    strokeWidth: 1.5,
    strokeStyle: 'dashed',
    roughness: 0,
    roundness: 'round',
    opacity: 100,
    text: title,
    fontFamily: 'sans',
    fontSize: 14,
    textAlign: 'left',
    updatedAt: Date.now(),
  };
}

function makeCard(
  x: number,
  y: number,
  width: number,
  height: number,
  cardKind: ResearchCardKind,
  cardTitle: string,
  cardSource: string,
  body: string
): DrawElement {
  return {
    id: uid(),
    type: 'card',
    x,
    y,
    width,
    height,
    angle: 0,
    seed: randomSeed(),
    strokeColor: DEFAULT_INK_LIGHT,
    backgroundColor: 'transparent',
    fillStyle: 'tint',
    strokeWidth: 1.5,
    strokeStyle: 'solid',
    roughness: 0,
    roundness: 'round',
    opacity: 100,
    cardKind,
    cardTitle,
    cardSource,
    text: body,
    fontFamily: 'sans',
    fontSize: 15,
    textAlign: 'left',
    updatedAt: Date.now(),
  };
}

function makeSticky(
  x: number,
  y: number,
  width: number,
  height: number,
  text: string,
  backgroundColor = '#fef3c7'
): DrawElement {
  return {
    id: uid(),
    type: 'sticky',
    x,
    y,
    width,
    height,
    angle: 0,
    seed: randomSeed(),
    strokeColor: DEFAULT_INK_LIGHT,
    backgroundColor,
    fillStyle: 'solid',
    strokeWidth: 1.5,
    strokeStyle: 'solid',
    roughness: 0,
    roundness: 'sharp',
    opacity: 100,
    text,
    fontFamily: 'sans',
    fontSize: 14,
    textAlign: 'left',
    updatedAt: Date.now(),
  };
}

function makeArrowBetween(
  from: DrawElement,
  to: DrawElement,
  opts?: { elbowed?: boolean; label?: string; dashed?: boolean }
): DrawElement {
  const fromCenter = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
  const toCenter = { x: to.x + to.width / 2, y: to.y + to.height / 2 };
  const start = getPerimeterPoint(from, toCenter, 6);
  const end = getPerimeterPoint(to, fromCenter, 6);
  const elbowed = Boolean(opts?.elbowed);
  const routed = buildConnectorPoints(start, end, elbowed, {
    startNormal: getShapeAnchorNormal(from, start),
    endNormal: getShapeAnchorNormal(to, end),
  });

  return {
    id: uid(),
    type: 'arrow',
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
    strokeStyle: opts?.dashed ? 'dashed' : 'solid',
    roughness: 0,
    roundness: 'round',
    opacity: 100,
    points: routed.points,
    text: opts?.label,
    fontFamily: 'sans',
    fontSize: 13,
    textAlign: 'center',
    startArrowhead: 'none',
    endArrowhead: 'arrow',
    elbowed,
    startBinding: { elementId: from.id, focus: 0, gap: 6 },
    endBinding: { elementId: to.id, focus: Math.PI, gap: 6 },
    updatedAt: Date.now(),
  };
}

export const STARTER_TEMPLATES: DiagramTemplate[] = [
  {
    id: 'lumina-rag',
    label: 'Hybrid RAG Pipeline',
    category: 'Brinsharp Core',
    description: 'BM25 + pgvector retrieval, RRF fusion, AI Judge & cited reply',
    createElements: () => {
      const fRetrieve = makeFrame(260, 26, 446, 286, '01. Local Hybrid Retrieval (PostgreSQL)', '#ccfbf1', '#0f766e');
      const fSynth = makeFrame(746, 26, 280, 286, '02. Grounded Synthesis', '#ede9fe', '#6d28d9');

      const query = makeCard(
        20,
        118,
        196,
        106,
        'query',
        'Research Query',
        'Chat Composer',
        'Ask across ingested arXiv PDFs & notes'
      );
      const bm25 = makeShape('rectangle', 292, 82, 168, 70, 'BM25 Lexical\n(tsvector)', '#ccfbf1', '#0f766e');
      const dense = makeShape('rectangle', 292, 198, 168, 70, 'Dense Vector\n(pgvector)', '#dbeafe', '#2563eb');
      const rrf = makeShape('diamond', 512, 114, 164, 114, 'RRF Fusion\nα = 0.5', '#fef3c7', '#d97706');
      const llm = makeCard(
        772,
        74,
        228,
        96,
        'code',
        'LLM Synthesis',
        'DeepSeek / Local',
        'Grounded reply with inline [1] citations'
      );
      const judge = makeCard(
        772,
        198,
        228,
        90,
        'metric',
        'AI / Human Judge',
        'Quality Audit',
        'Checks faithfulness & citation recall'
      );

      return [
        fRetrieve,
        fSynth,
        query,
        bm25,
        dense,
        rrf,
        llm,
        judge,
        makeArrowBetween(query, bm25, { elbowed: true }),
        makeArrowBetween(query, dense, { elbowed: true }),
        makeArrowBetween(bm25, rrf),
        makeArrowBetween(dense, rrf),
        makeArrowBetween(rrf, llm, { label: 'Top-K' }),
        makeArrowBetween(llm, judge, { label: 'Verify', dashed: true }),
      ];
    },
  },
  {
    id: 'paper-synthesis',
    label: 'Paper Synthesis Map',
    category: 'Research',
    description: 'Break down an arXiv paper into hypothesis, method & findings',
    createElements: () => {
      const fEvidence = makeFrame(330, 30, 560, 320, 'Evidence & Evaluation Notes', '#fef3c7', '#d97706');
      const paper = makeCard(
        30,
        120,
        250,
        136,
        'paper',
        'Primary Research Paper',
        'arXiv · Corpus',
        'Double-click to replace with your target paper title, authors, and core thesis.'
      );
      const hyp = makeCard(
        360,
        82,
        235,
        104,
        'claim',
        'Core Hypothesis',
        'Section 1',
        'What specific limitation or gap does this paper solve?'
      );
      const metric = makeCard(
        360,
        214,
        235,
        108,
        'metric',
        'Key Benchmarks',
        'Results Table',
        'Recall@10, latency, or ablation deltas vs. baselines.'
      );
      const note = makeSticky(
        640,
        92,
        220,
        104,
        'Open questions:\n• Does it generalize offline?\n• What chunk size works best?',
        '#fef3c7'
      );
      const takeaway = makeSticky(
        640,
        216,
        220,
        104,
        'Actionable takeaway:\nTest this method inside Brinsharp Search Lab.',
        '#ccfbf1'
      );

      return [
        fEvidence,
        paper,
        hyp,
        metric,
        note,
        takeaway,
        makeArrowBetween(paper, hyp),
        makeArrowBetween(paper, metric),
        makeArrowBetween(hyp, note, { dashed: true }),
        makeArrowBetween(metric, takeaway),
      ];
    },
  },
  {
    id: 'agent-loop',
    label: 'Agentic Tool Loop',
    category: 'Workflow',
    description: 'Planner, tool routing (DB / Web / DuckDB) & verification loop',
    createElements: () => {
      const prompt = makeShape('ellipse', 40, 146, 152, 68, 'User Prompt', '#dbeafe', '#2563eb');
      const planner = makeShape('diamond', 250, 122, 168, 116, 'Needs Tool?', '#fef3c7', '#d97706');
      const sqlTool = makeCard(486, 40, 210, 88, 'code', 'DuckDB / SQL', 'Local Sandbox', 'Analyze CSV & Parquet locally');
      const searchTool = makeCard(486, 144, 210, 88, 'query', 'Corpus Search', 'pgvector', 'Fetch grounded paper passages');
      const webTool = makeCard(486, 248, 210, 88, 'paper', 'Web Scraper', 'Live URLs', 'Extract clean article context');
      const reply = makeShape('rectangle', 760, 146, 176, 72, 'Streamed\nFinal Answer', '#ede9fe', '#6d28d9');

      return [
        prompt,
        planner,
        sqlTool,
        searchTool,
        webTool,
        reply,
        makeArrowBetween(prompt, planner),
        makeArrowBetween(planner, sqlTool, { elbowed: true, label: 'Data' }),
        makeArrowBetween(planner, searchTool, { label: 'Docs' }),
        makeArrowBetween(planner, webTool, { elbowed: true, label: 'URL' }),
        makeArrowBetween(sqlTool, reply, { elbowed: true }),
        makeArrowBetween(searchTool, reply),
        makeArrowBetween(webTool, reply, { elbowed: true }),
      ];
    },
  },
  {
    id: 'desktop-architecture',
    label: 'Local-First Architecture',
    category: 'System',
    description: 'Tauri desktop shell, loopback API, PostgreSQL & local GGUF',
    createElements: () => {
      const fLocal = makeFrame(46, 28, 760, 296, '100% Local Machine (Encrypted App-Data)', '#dbeafe', '#2563eb');
      const client = makeShape('rectangle', 82, 140, 174, 80, 'Tauri Desktop UI\n(React + Canvas)', '#dbeafe', '#2563eb');
      const api = makeShape('rectangle', 324, 140, 176, 80, 'Loopback API\n(127.0.0.1:3000)', '#fef3c7', '#d97706');
      const db = makeCard(566, 74, 210, 92, 'code', 'PostgreSQL + pgvector', 'Local DB', 'Papers, chunks, chat threads');
      const engine = makeCard(566, 198, 210, 92, 'paper', 'llama.cpp / Cloud', 'Provider Router', 'Offline GGUF or BYO API key');

      return [
        fLocal,
        client,
        api,
        db,
        engine,
        makeArrowBetween(client, api, { elbowed: true, label: 'SSE' }),
        makeArrowBetween(api, db, { elbowed: true }),
        makeArrowBetween(api, engine, { elbowed: true }),
      ];
    },
  },
  ...TEMPLATE_WRITE_TEMPLATES,
];
