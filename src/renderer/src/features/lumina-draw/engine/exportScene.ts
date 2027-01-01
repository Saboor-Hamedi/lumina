import { DEFAULT_STYLE } from '../constants/defaults';
import { getSelectionBounds, randomSeed, rotatePoint, uid } from '../geometry/math';
import { renderDrawElement } from './roughRenderer';
import { getDrawTableCells } from './drawTable';
import { isShapeVariant } from '../geometry/shapeVariants';
import type {
  AskLuminaMode,
  Camera,
  DrawElement,
  DrawScene,
  FontFamilyType,
  GridStyleMode,
  Point,
  ResearchCardKind,
} from '../types/draw';

// Re-export SVG serializer so callers importing from `exportScene` stay unchanged
export { exportToSvgString } from './exportSvg';

export function serializeScene(
  elements: DrawElement[],
  gridEnabled: boolean,
  snapToGrid: boolean,
  gridStyle: GridStyleMode = 'dots',
  groupNames?: Record<string, string>,
  canvasBg?: string,
  camera?: Camera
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
    ...(canvasBg ? { canvasBg } : {}),
    ...(camera && Number.isFinite(camera.x) && Number.isFinite(camera.y) && Number.isFinite(camera.zoom)
      ? { camera: { x: Math.round(camera.x * 100) / 100, y: Math.round(camera.y * 100) / 100, zoom: Math.round(camera.zoom * 10000) / 10000 } }
      : {}),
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
  canvasBg?: string;
  camera?: Camera;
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
    'table',
    'arrow',
    'line',
    'freedraw',
    'text',
    'image',
  ]);

  // A newer native drawing may contain elements this version cannot render.
  // Refuse to load it so autosave cannot silently discard those elements.
  if (parsed.type === 'lumina-draw') {
    const ids = new Set<string>();
    for (const item of rawElements) {
      if (!item || typeof item !== 'object') throw new Error('Drawing contains an invalid element.');
      const element = item as Record<string, unknown>;
      if (element.isDeleted === true) continue;
      if (typeof element.type !== 'string' || !supportedTypes.has(element.type)) {
        throw new Error('Drawing contains an unsupported element type.');
      }
      if (typeof element.id === 'string' && element.id) {
        if (ids.has(element.id)) throw new Error('Drawing contains duplicate element IDs.');
        ids.add(element.id);
      }
      if (['x', 'y', 'width', 'height', 'angle'].some((key) =>
        element[key] !== undefined && (typeof element[key] !== 'number' || !Number.isFinite(element[key]))
      )) throw new Error('Drawing contains invalid element coordinates.');
    }
  }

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
      type: (r.table === true && type === 'rectangle' ? 'table' : type) as DrawElement['type'],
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
      brushType: r.brushType === 'pen' || r.brushType === 'highlighter' ||
        r.brushType === 'crayon' || r.brushType === 'rainbow' ? r.brushType : undefined,
      table: type === 'table' || r.table === true ? true : undefined,
      shapeVariant: isShapeVariant(r.shapeVariant) ? r.shapeVariant : undefined,
      tableColumnWidths: Array.isArray(r.tableColumnWidths) ? r.tableColumnWidths.filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0) : undefined,
      tableRowHeights: Array.isArray(r.tableRowHeights) ? r.tableRowHeights.filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0) : undefined,
      tableSource: r.tableSource && typeof r.tableSource === 'object' &&
        typeof (r.tableSource as Record<string, unknown>).noteId === 'string' &&
        typeof (r.tableSource as Record<string, unknown>).index === 'number' &&
        Number.isInteger((r.tableSource as Record<string, unknown>).index) &&
        Number((r.tableSource as Record<string, unknown>).index) >= 0
        ? r.tableSource as DrawElement['tableSource'] : undefined,
      textColor: typeof r.textColor === 'string' ? r.textColor : undefined,
      cardTitle: typeof r.cardTitle === 'string' ? r.cardTitle : undefined,
      cardKind:
        typeof r.cardKind === 'string' && VALID_CARD_KINDS.has(r.cardKind as ResearchCardKind)
          ? (r.cardKind as ResearchCardKind)
          : undefined,
      cardSource: typeof r.cardSource === 'string' ? r.cardSource : undefined,
      cardRefId: typeof r.cardRefId === 'string' ? r.cardRefId : undefined,
      pdfPath: typeof r.pdfPath === 'string' ? r.pdfPath : undefined,
      noteRefId: typeof r.noteRefId === 'string' ? r.noteRefId : undefined,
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
    canvasBg: typeof parsed.canvasBg === 'string' ? parsed.canvasBg : undefined,
    camera: (() => {
      const c = parsed.camera as Record<string, unknown> | undefined;
      if (
        c &&
        typeof c === 'object' &&
        typeof c.x === 'number' && Number.isFinite(c.x) &&
        typeof c.y === 'number' && Number.isFinite(c.y) &&
        typeof c.zoom === 'number' && Number.isFinite(c.zoom) && c.zoom > 0
      ) {
        return { x: c.x, y: c.y, zoom: Math.min(4, Math.max(0.1, c.zoom)) };
      }
      return undefined;
    })(),
    gridEnabled: typeof parsed.gridEnabled === 'boolean' ? parsed.gridEnabled : undefined,
    snapToGrid: typeof parsed.snapToGrid === 'boolean' ? parsed.snapToGrid : undefined,
    // Map legacy 'blueprint' scenes cleanly to 'lines'
    gridStyle:
      gs === 'dots'
        ? 'dots'
        : gs === 'ruled'
          ? 'ruled'
          : gs === 'lines' || gs === 'blueprint'
            ? 'lines'
            : undefined,
    sourceFormat: isExcalidraw ? 'excalidraw' : 'lumina',
  };
}

/** Export Lumina elements into standard `.excalidraw` JSON for 2-way Excalidraw compatibility. */
export function serializeExcalidrawScene(elements: DrawElement[]): string {
  const outElements: Record<string, unknown>[] = [];
  const files: Record<string, unknown> = {};

  // Excalidraw has no table type. Export cells as grouped, editable rectangles.
  const exportElements = elements.flatMap((el): DrawElement[] => {
    if (el.isHidden) return [];
    if (!el.table) return [el];
    const center = { x: el.x + el.width / 2, y: el.y + el.height / 2 };
    return getDrawTableCells(el).map((cell, index) => {
      const position = rotatePoint(
        { x: cell.x + cell.width / 2, y: cell.y + cell.height / 2 }, center, el.angle
      );
      return {
        ...el, table: undefined, type: 'rectangle', id: `${el.id}_cell_${index}`,
        x: position.x - cell.width / 2, y: position.y - cell.height / 2,
        width: cell.width, height: cell.height, text: cell.text,
        groupIds: [...(el.groupIds ?? []), `table_${el.id}`],
      };
    });
  });
  for (const el of exportElements) {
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

export function exportToPngBlob(
  elements: DrawElement[],
  isDark: boolean,
  includeBackground = true,
  canvasBg?: string
): Promise<Blob> {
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
      ctx.fillStyle = canvasBg || (isDark ? '#0f1219' : '#f9fafc');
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

export function getAskLuminaPromptHint(mode: AskLuminaMode): string {
  switch (mode) {
    case 'implement':
      return 'Turn this Brinsharp Canvas architecture into clean, runnable code (or SQL/pipeline steps) matching each stage:';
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
  const stats = `Brinsharp Canvas "${boardName}" (${elements.length} elements: ${nodes.length} nodes/cards/notes, ${frames.length} sections, ${arrows.length} connectors)${sectionsNote}`;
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
    title: options?.title ?? 'Save Brinsharp Canvas',
    filterName: options?.filterName ?? 'Brinsharp Canvas JSON',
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