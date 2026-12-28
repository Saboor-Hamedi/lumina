import {
  RESEARCH_CARD_META,
  resolveBgForTheme,
  resolveLabelColorForFill,
  resolveStrokeForTheme,
} from '../constants/defaults';
import { getConnectorLabelCenter } from '../geometry/arrows';
import { getSelectionBounds } from '../geometry/math';
import { measureTextBlock } from '../geometry/textMetrics';
import type { ArrowheadType, DrawElement, Point } from '../types/draw';
import { buildCreativeFreedrawSvg } from './brushRenderer';
import { buildInkRibbonOutline } from './inkSmoothing';
import { wrapTextLines } from './roughRenderer';
import { getDrawTableCells } from './drawTable';
import { getShapeVariantPaths } from '../geometry/shapeVariants';

/**
 * Clean vector SVG serializer with visual parity to Lumina Canvas 2D rendering
 * (rounded diamonds, rounded elbow bends, tip-compensated arrowheads, calligraphy ink ribbons).
 * Extracted from `engine/exportScene.ts` to keep export modules under 700 lines.
 */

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

export interface SvgThemeSurface {
  bgCanvas?: string;
  bgPanel?: string;
  textMain?: string;
  accent?: string;
}

export function exportToSvgString(
  elements: DrawElement[],
  isDark: boolean,
  includeBackground = true,
  canvasBg?: string,
  themeSurface?: SvgThemeSurface
): string {
  const visible = elements.filter((el) => !el.isHidden);
  const bounds = getSelectionBounds(visible) ?? { x: 0, y: 0, width: 800, height: 500 };
  const pad = 32;
  const vx = bounds.x - pad;
  const vy = bounds.y - pad;
  const vw = Math.max(120, Math.ceil(bounds.width + pad * 2));
  const vh = Math.max(120, Math.ceil(bounds.height + pad * 2));

  const resolvedCanvasBg = canvasBg || themeSurface?.bgCanvas || (isDark ? '#0f1219' : '#f9fafc');
  const resolvedPanelBg = themeSurface?.bgPanel || (isDark ? '#181c26' : '#ffffff');
  const resolvedTextMain = themeSurface?.textMain || (isDark ? '#f1f5f9' : '#181b20');

  const measureCtx =
    typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
  const defs: string[] = [];
  const patternIds = new Map<string, string>();
  const getHatchPatternId = (color: string, cross: boolean): string => {
    const key = `${cross ? 'x' : 'h'}:${color}`;
    const existing = patternIds.get(key);
    if (existing) return existing;
    const id = `lumina-pat-${patternIds.size}`;
    patternIds.set(key, id);
    const lines = cross
      ? `<path d="M 0 8 L 8 0 M -2 2 L 2 -2 M 6 10 L 10 6 M 0 0 L 8 8 M -2 6 L 2 10 M 6 -2 L 10 2" stroke="${color}" stroke-width="1.35" stroke-opacity="0.72" />`
      : `<path d="M 0 8 L 8 0 M -2 2 L 2 -2 M 6 10 L 10 6" stroke="${color}" stroke-width="1.35" stroke-opacity="0.72" />`;
    defs.push(`<pattern id="${id}" width="8" height="8" patternUnits="userSpaceOnUse">${lines}</pattern>`);
    return id;
  };

  const body: string[] = [];
  if (includeBackground) {
    body.push(
      `<rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="${resolvedCanvasBg}" />`
    );
  }

  for (const el of visible) {
    const rawStroke = resolveStrokeForTheme(el.strokeColor, isDark);
    const isDefaultInk =
      el.strokeColor.toLowerCase() === '#1e1e1e' ||
      el.strokeColor.toLowerCase() === '#181b20' ||
      el.strokeColor.toLowerCase() === '#eceff4' ||
      el.strokeColor.toLowerCase() === '#f8fafc';
    const stroke = isDefaultInk && themeSurface?.textMain ? resolvedTextMain : rawStroke;
    const fill = resolveBgForTheme(el.backgroundColor, isDark);
    const useHatch =
      fill !== 'transparent' && (el.fillStyle === 'hachure' || el.fillStyle === 'cross-hatch');
    const shapeFillAttr =
      fill === 'transparent'
        ? 'none'
        : useHatch
          ? `url(#${getHatchPatternId(fill, el.fillStyle === 'cross-hatch')})`
          : fill;
    const fillOp =
      !useHatch && el.fillStyle === 'tint' ? ` fill-opacity="${isDark ? '0.56' : '0.72'}"` : '';
    const strokeAttrs =
      el.strokeWidth <= 0
        ? ' stroke="none" stroke-width="0"'
        : ` stroke="${stroke}" stroke-width="${el.strokeWidth}"`;
    const dashAttr =
      el.strokeStyle === 'dashed'
        ? ` stroke-dasharray="${Math.max(8, el.strokeWidth * 4)} ${Math.max(6, el.strokeWidth * 3)}"`
        : el.strokeStyle === 'dotted'
          ? ` stroke-dasharray="${Math.max(2, el.strokeWidth)} ${Math.max(5, el.strokeWidth * 2.4)}"`
          : '';
    const cx = el.x + el.width / 2;
    const cy = el.y + el.height / 2;
    const rot = el.angle
      ? ` transform="rotate(${((el.angle * 180) / Math.PI).toFixed(2)} ${cx} ${cy})"`
      : '';
    const op = ` opacity="${(el.opacity / 100).toFixed(2)}"`;

    if (el.table) {
      body.push(`<g${op}${rot}>`);
      const tableBg = fill === 'transparent' ? (isDark ? '#20242c' : '#ffffff') : fill;
      const family = el.fontFamily === 'mono' ? 'monospace' : el.fontFamily === 'hand' ? 'cursive' : 'sans-serif';
      const radius = 0;
      const clipId = `table-clip-${el.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
      body.push(`<defs><clipPath id="${clipId}"><rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="${radius}" /></clipPath></defs>`);
      body.push(`<rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="${radius}" fill="${escapeXml(tableBg)}" /><g clip-path="url(#${clipId})">`);
      for (const cell of getDrawTableCells(el)) {
        body.push(`<svg x="${cell.x}" y="${cell.y}" width="${cell.width}" height="${cell.height}" overflow="hidden">`);
        if (cell.header) body.push(`<rect width="${cell.width}" height="${cell.height}" fill="${isDark ? '#60a5fa' : '#3b82f6'}" fill-opacity="${isDark ? 0.19 : 0.11}" />`);
        if (el.strokeWidth > 0 && el.strokeColor !== 'transparent') {
          const path = [
            cell.x > el.x + 0.01 ? `M0 0V${cell.height}` : '',
            cell.y > el.y + 0.01 ? `M0 0H${cell.width}` : '',
          ].join(' ');
          body.push(`<path d="${path}" fill="none" stroke="${escapeXml(stroke)}" stroke-width="${Math.min(0.65, el.strokeWidth)}" stroke-opacity="0.24" />`);
        }
        if (cell.text) body.push(`<text x="8" y="${cell.height / 2}" dominant-baseline="middle" font-size="${el.fontSize}" font-family="${family}" font-weight="${cell.header ? 600 : 400}" fill="${escapeXml(el.textColor || stroke)}">${escapeXml(cell.text)}</text>`);
        body.push('</svg>');
      }
      body.push('</g>');
      if (el.strokeWidth > 0 && el.strokeColor !== 'transparent') {
        body.push(`<rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="${radius}" fill="none" stroke="${escapeXml(stroke)}" stroke-width="${Math.min(0.8, el.strokeWidth)}" />`);
      }
      body.push('</g>');
      continue;
    }

    if (el.type === 'frame') {
      const frameBg = fill === 'transparent' ? resolvedPanelBg : fill;
      const frameOp = fill === 'transparent' ? '0.88' : '0.94';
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
      body.push(
        `<g${op}${rot}><polygon points="${pts}" fill="${noteBg}" stroke="${isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.12)'}" stroke-width="1" />`
      );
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
      const surface = resolvedPanelBg;
      const title = el.cardTitle?.trim() || (el.text?.split('\n')[0] ?? 'Knowledge Card');
      const sourceText = `${meta.label}${el.cardSource ? ` · ${el.cardSource}` : ''}`;
      body.push(
        `<g${op}${rot}><rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="10" fill="${surface}" stroke="${accent}" stroke-opacity="0.4" stroke-width="1.5" />`
      );
      body.push(
        `<rect x="${el.x + 1}" y="${el.y + 1}" width="${Math.max(1, el.width - 2)}" height="27" rx="9" fill="${tint}" />`
      );
      body.push(
        `<text x="${el.x + 12}" y="${el.y + 18}" fill="${accent}" font-size="10.5" font-weight="600" font-family="JetBrains Mono, monospace">${escapeXml(sourceText)}</text>`
      );
      body.push(
        `<text x="${el.x + 12}" y="${el.y + 50}" fill="${resolvedTextMain}" font-size="14" font-weight="600" font-family="Plus Jakarta Sans, sans-serif">${escapeXml(title)}</text></g>`
      );
      continue;
    }

    if (el.shapeVariant) {
      const paths = getShapeVariantPaths(el.shapeVariant, el);
      const paper = ['paper', 'document', 'parchment', 'notebook', 'paperStack'].includes(el.shapeVariant);
      const variantFill = fill === 'transparent' && paper ? (isDark ? '#39352d' : '#fff9eb') : shapeFillAttr;
      body.push(`<g${op}${rot}><path d="${paths.outline}" fill="${variantFill}"${strokeAttrs}${dashAttr} />`);
      for (const detail of paths.details) {
        body.push(`<path d="${detail}" fill="none"${strokeAttrs} stroke-opacity="0.42" />`);
      }
    } else if (el.type === 'image' && el.imageDataUrl) {
      body.push(
        `<g${op}${rot}><image x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" href="${escapeXml(el.imageDataUrl)}" preserveAspectRatio="none" />`
      );
    } else if (el.type === 'rectangle') {
      const rx = el.roundness === 'round' ? Math.min(18, Math.min(el.width, el.height) * 0.2) : 0;
      body.push(
        `<g${op}${rot}><rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="${rx}" fill="${shapeFillAttr}"${fillOp}${strokeAttrs}${dashAttr} />`
      );
    } else if (el.type === 'ellipse') {
      body.push(
        `<g${op}${rot}><ellipse cx="${cx}" cy="${cy}" rx="${el.width / 2}" ry="${el.height / 2}" fill="${shapeFillAttr}"${fillOp}${strokeAttrs}${dashAttr} />`
      );
    } else if (el.type === 'diamond') {
      if (el.roundness === 'round') {
        const d = buildRoundedDiamondSvgPath(el.x, el.y, el.width, el.height, 0.14);
        body.push(
          `<g${op}${rot}><path d="${d}" fill="${shapeFillAttr}"${fillOp}${strokeAttrs} stroke-linejoin="round"${dashAttr} />`
        );
      } else {
        const pts = `${cx},${el.y} ${el.x + el.width},${cy} ${cx},${el.y + el.height} ${el.x},${cy}`;
        body.push(
          `<g${op}${rot}><polygon points="${pts}" fill="${shapeFillAttr}"${fillOp}${strokeAttrs} stroke-linejoin="round"${dashAttr} />`
        );
      }
    } else if (el.type === 'freedraw' && el.points && el.points.length >= 1) {
      const creative = buildCreativeFreedrawSvg(el, stroke, op, rot);
      if (creative) {
        body.push(creative);
      } else {
        const outline = buildInkRibbonOutline(el.points, el.pressures, el.strokeWidth, el.x, el.y);
        const d = buildInkOutlineSvgPath(outline);
        body.push(d ? `<g${op}${rot}><path d="${d}" fill="${stroke}" />` : `<g${op}${rot}>`);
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

      body.push(
        `<g${op}${rot}><path d="${d}" fill="none" stroke="${stroke}" stroke-width="${el.strokeWidth}" stroke-linecap="round" stroke-linejoin="round"${dashAttr} />`
      );
      const startSvg = buildSvgArrowhead(p0, startTangentFrom, startHead, stroke, el.strokeWidth);
      if (startSvg) body.push(startSvg);
      const endSvg = buildSvgArrowhead(pLast, endTangentFrom, endHead, stroke, el.strokeWidth);
      if (endSvg) body.push(endSvg);
    } else {
      body.push(`<g${op}${rot}>`);
    }

    if (el.text) {
      const ff =
        el.fontFamily === 'mono'
          ? 'JetBrains Mono, monospace'
          : el.fontFamily === 'sans'
            ? 'Plus Jakarta Sans, sans-serif'
            : 'Segoe Print, cursive, sans-serif';
      if (el.type === 'arrow' || el.type === 'line') {
        const mid = getConnectorLabelCenter(el);
        const fSize = Math.min(el.fontSize, 18);
        const measured = measureTextBlock(el.text, el.fontFamily, fSize, 220);
        const bgHex = resolvedCanvasBg;
        const pillBorder = isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.14)';
        const boxW = measured.width + 14;
        const boxH = measured.height + 6;
        body.push(
          `<rect x="${(mid.x - boxW / 2).toFixed(1)}" y="${(mid.y - boxH / 2).toFixed(1)}" width="${boxW.toFixed(1)}" height="${boxH.toFixed(1)}" rx="6" fill="${bgHex}" fill-opacity="0.94" stroke="${pillBorder}" stroke-width="1" />`
        );
        const startY = mid.y - measured.height / 2 + fSize * 0.85;
        measured.lines.forEach((ln, idx) => {
          body.push(
            `<text x="${mid.x.toFixed(1)}" y="${(startY + idx * measured.lineHeight).toFixed(1)}" fill="${stroke}" font-size="${fSize}" font-family="${ff}" text-anchor="middle">${escapeXml(ln)}</text>`
          );
        });
      } else {
        const isShape = el.type !== 'text';
        const isBorderlessSticker = isShape && el.strokeWidth <= 0 && fill === 'transparent';
        const textFill = isShape ? resolveLabelColorForFill(stroke, fill, el.fillStyle) : stroke;
        const fSize = isShape && !isBorderlessSticker ? Math.min(el.fontSize, 22) : el.fontSize;
        const lh = fSize * 1.28;
        let lines = el.text.split('\n');
        if (measureCtx && isShape) {
          measureCtx.font = `500 ${fSize}px sans-serif`;
          lines = wrapTextLines(measureCtx, el.text, Math.max(24, el.width - 20));
        }
        const totalH = lines.length * lh;
        const startY = (isShape ? el.y + (el.height - totalH) / 2 : el.y) + fSize * 0.85;
        const tx = isShape
          ? cx
          : el.textAlign === 'center'
            ? cx
            : el.textAlign === 'right'
              ? el.x + el.width
              : el.x;
        const anchor =
          isShape || el.textAlign === 'center'
            ? 'middle'
            : el.textAlign === 'right'
              ? 'end'
              : 'start';
        lines.forEach((ln, idx) => {
          body.push(
            `<text x="${tx.toFixed(1)}" y="${(startY + idx * lh).toFixed(1)}" fill="${textFill}" font-size="${fSize}" font-family="${ff}" text-anchor="${anchor}">${escapeXml(ln)}</text>`
          );
        });
      }
    }
    body.push('</g>');
  }

  const defsBlock = defs.length > 0 ? `<defs>${defs.join('')}</defs>\n` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx} ${vy} ${vw} ${vh}" width="${vw}" height="${vh}">\n${defsBlock}${body.join('\n')}\n</svg>`;
}
