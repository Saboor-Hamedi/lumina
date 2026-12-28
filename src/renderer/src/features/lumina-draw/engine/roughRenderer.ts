import {
  getFontCss,
  resolveBgForTheme,
  resolveLabelColorForFill,
  resolveStrokeForTheme,
} from '../constants/defaults';
import { getConnectorLabelCenter } from '../geometry/arrows';
import { createRng, getElementBounds } from '../geometry/math';
import { measureTextBlock, wrapTextWithCtx } from '../geometry/textMetrics';
import { drawCreativeFreedraw } from './brushRenderer';
import { getCachedImage } from './imageCache';
import { drawTable } from './drawTable';
import { getShapeVariantPaths } from '../geometry/shapeVariants';
import {
  buildConnectorSegmentCoords,
  buildRoughSegmentCoords,
  getCachedHatchSegments,
  getCachedInkData,
} from './pathCache';
import { drawFrame, drawResearchCard, drawStickyNote } from './renderCardsAndFrames';
import type { ArrowheadType, DrawElement, Point, RoughnessLevel, StrokeStyle } from '../types/draw';

function applyStrokeDash(ctx: CanvasRenderingContext2D, style: StrokeStyle, width: number) {
  if (style === 'dashed') {
    ctx.setLineDash([Math.max(8, width * 4), Math.max(6, width * 3)]);
  } else if (style === 'dotted') {
    ctx.setLineDash([Math.max(2, width * 0.8), Math.max(5, width * 2.4)]);
  } else {
    ctx.setLineDash([]);
  }
}

function drawRoughSegment(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  roughness: RoughnessLevel,
  rng: () => number,
  singlePass = false
) {
  if (roughness === 0) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    return;
  }

  const passes = singlePass ? 1 : 2;
  for (let pass = 0; pass < passes; pass += 1) {
    const seg = buildRoughSegmentCoords(x1, y1, x2, y2, roughness, rng);
    ctx.beginPath();
    ctx.moveTo(seg.sx, seg.sy);
    ctx.quadraticCurveTo(seg.mx, seg.my, seg.ex, seg.ey);
    ctx.stroke();
  }
}

function traceRoundedDiamondPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  cornerFrac = 0.14
) {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const verts: Point[] = [
    { x: cx, y },
    { x: x + w, y: cy },
    { x: cx, y: y + h },
    { x, y: cy },
  ];
  ctx.beginPath();
  for (let i = 0; i < 4; i += 1) {
    const prev = verts[(i + 3) % 4];
    const curr = verts[i];
    const next = verts[(i + 1) % 4];
    const before = {
      x: curr.x + (prev.x - curr.x) * cornerFrac,
      y: curr.y + (prev.y - curr.y) * cornerFrac,
    };
    const after = {
      x: curr.x + (next.x - curr.x) * cornerFrac,
      y: curr.y + (next.y - curr.y) * cornerFrac,
    };
    if (i === 0) ctx.moveTo(before.x, before.y);
    else ctx.lineTo(before.x, before.y);
    ctx.quadraticCurveTo(curr.x, curr.y, after.x, after.y);
  }
  ctx.closePath();
}

function traceShapePath(ctx: CanvasRenderingContext2D, el: DrawElement) {
  const { x, y, width: w, height: h } = el;
  ctx.beginPath();

  if (el.type === 'ellipse') {
    ctx.ellipse(x + w / 2, y + h / 2, Math.max(1, w / 2), Math.max(1, h / 2), 0, 0, Math.PI * 2);
    return;
  }

  if (el.type === 'diamond') {
    if (el.roundness === 'round') {
      traceRoundedDiamondPath(ctx, x, y, w, h, 0.14);
      return;
    }
    const cx = x + w / 2;
    const cy = y + h / 2;
    ctx.moveTo(cx, y);
    ctx.lineTo(x + w, cy);
    ctx.lineTo(cx, y + h);
    ctx.lineTo(x, cy);
    ctx.closePath();
    return;
  }

  const radius = el.roundness === 'round' ? Math.min(18, Math.min(w, h) * 0.2) : 0;
  if (radius > 0 && typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, radius);
  } else {
    ctx.rect(x, y, w, h);
  }
}

function drawFillPattern(ctx: CanvasRenderingContext2D, el: DrawElement, bgColor: string, isDark: boolean) {
  if (!bgColor || bgColor === 'transparent') return;

  if (el.fillStyle === 'solid') {
    ctx.save();
    if (el.roughness === 0) {
      ctx.shadowColor = isDark ? 'rgba(0, 0, 0, 0.34)' : 'rgba(15, 23, 42, 0.08)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 3;
    }
    traceShapePath(ctx, el);
    ctx.fillStyle = bgColor;
    ctx.fill();
    ctx.restore();
    return;
  }

  if (el.fillStyle === 'tint') {
    ctx.save();
    if (el.roughness === 0) {
      ctx.shadowColor = isDark ? 'rgba(0, 0, 0, 0.28)' : 'rgba(15, 23, 42, 0.06)';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 2;
    }
    traceShapePath(ctx, el);
    ctx.globalAlpha *= isDark ? 0.56 : 0.72;
    ctx.fillStyle = bgColor;
    ctx.fill();
    ctx.restore();
    return;
  }

  ctx.save();
  traceShapePath(ctx, el);
  ctx.clip();

  ctx.strokeStyle = bgColor;
  ctx.lineWidth = Math.max(1.3, el.strokeWidth * 0.72);
  ctx.lineCap = 'round';
  ctx.setLineDash([]);

  const segs = getCachedHatchSegments(el);
  ctx.beginPath();
  for (const [x1, y1, x2, y2] of segs) {
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
  }
  ctx.stroke();
  ctx.restore();
}

function drawRoughRectangle(ctx: CanvasRenderingContext2D, el: DrawElement, rng: () => number) {
  const { x, y, width: w, height: h } = el;
  const r = el.roundness === 'round' ? Math.min(18, Math.min(w, h) * 0.2) : 0;

  if (el.roughness === 0 || r > 0) {
    const passes = el.roughness === 0 ? 1 : 2;
    for (let pass = 0; pass < passes; pass += 1) {
      const jitter = el.roughness === 0 ? 0 : (rng() - 0.5) * el.roughness * 1.4;
      ctx.beginPath();
      if (r > 0 && typeof ctx.roundRect === 'function') {
        ctx.roundRect(x + jitter, y - jitter * 0.5, w, h, r);
      } else {
        ctx.rect(x + jitter, y - jitter * 0.5, w, h);
      }
      ctx.stroke();
    }
    return;
  }

  drawRoughSegment(ctx, x, y, x + w, y, el.roughness, rng);
  drawRoughSegment(ctx, x + w, y, x + w, y + h, el.roughness, rng);
  drawRoughSegment(ctx, x + w, y + h, x, y + h, el.roughness, rng);
  drawRoughSegment(ctx, x, y + h, x, y, el.roughness, rng);
}

function drawRoughDiamond(ctx: CanvasRenderingContext2D, el: DrawElement, rng: () => number) {
  if (el.roundness === 'round') {
    const passes = el.roughness === 0 ? 1 : 2;
    for (let pass = 0; pass < passes; pass += 1) {
      const jitter = el.roughness === 0 ? 0 : (rng() - 0.5) * el.roughness * 1.4;
      traceRoundedDiamondPath(ctx, el.x + jitter, el.y - jitter * 0.5, el.width, el.height, 0.14);
      ctx.stroke();
    }
    return;
  }
  const cx = el.x + el.width / 2;
  const cy = el.y + el.height / 2;
  drawRoughSegment(ctx, cx, el.y, el.x + el.width, cy, el.roughness, rng);
  drawRoughSegment(ctx, el.x + el.width, cy, cx, el.y + el.height, el.roughness, rng);
  drawRoughSegment(ctx, cx, el.y + el.height, el.x, cy, el.roughness, rng);
  drawRoughSegment(ctx, el.x, cy, cx, el.y, el.roughness, rng);
}

function drawRoughEllipse(ctx: CanvasRenderingContext2D, el: DrawElement, rng: () => number) {
  const cx = el.x + el.width / 2;
  const cy = el.y + el.height / 2;
  const rx = Math.max(1, el.width / 2);
  const ry = Math.max(1, el.height / 2);

  if (el.roughness === 0) {
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
    return;
  }

  const steps = 28;
  for (let pass = 0; pass < 2; pass += 1) {
    const jScale = el.roughness * 1.35;
    ctx.beginPath();
    for (let i = 0; i <= steps + 1; i += 1) {
      const t = (i / steps) * Math.PI * 2;
      const px = cx + (rx + (rng() - 0.5) * jScale * 1.4) * Math.cos(t);
      const py = cy + (ry + (rng() - 0.5) * jScale * 1.4) * Math.sin(t);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
}

function drawArrowhead(
  ctx: CanvasRenderingContext2D,
  tip: Point,
  from: Point,
  type: ArrowheadType,
  strokeWidth: number
) {
  if (type === 'none') return;
  const angle = Math.atan2(tip.y - from.y, tip.x - from.x);
  const size = Math.max(7.5, strokeWidth * 2.9);

  if (type === 'dot') {
    ctx.save();
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, Math.max(2.8, strokeWidth * 1.4), 0, Math.PI * 2);
    ctx.fillStyle = ctx.strokeStyle;
    ctx.fill();
    ctx.restore();
    return;
  }

  const spread = Math.PI / 6;
  const p1: Point = {
    x: tip.x - size * Math.cos(angle - spread),
    y: tip.y - size * Math.sin(angle - spread),
  };
  const p2: Point = {
    x: tip.x - size * Math.cos(angle + spread),
    y: tip.y - size * Math.sin(angle + spread),
  };

  if (type === 'triangle') {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.closePath();
    ctx.fillStyle = ctx.strokeStyle;
    ctx.fill();
    ctx.restore();
    return;
  }

  ctx.save();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(p1.x, p1.y);
  ctx.lineTo(tip.x, tip.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.stroke();
  ctx.restore();
}

function pullBackEndpoint(tip: Point, neighbor: Point, amount: number): Point {
  const dx = neighbor.x - tip.x;
  const dy = neighbor.y - tip.y;
  const dist = Math.hypot(dx, dy);
  if (dist <= amount + 1) return tip;
  return {
    x: tip.x + (dx / dist) * amount,
    y: tip.y + (dy / dist) * amount,
  };
}

function traceRoundedPolyline(ctx: CanvasRenderingContext2D, pts: Point[], maxRadius: number) {
  if (pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  if (pts.length === 2 || maxRadius <= 0) {
    for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i].x, pts[i].y);
    return;
  }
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
      ctx.lineTo(curr.x, curr.y);
      continue;
    }
    const r = Math.min(maxRadius, len1 * 0.42, len2 * 0.42);
    const beforeX = curr.x - (d1x / len1) * r;
    const beforeY = curr.y - (d1y / len1) * r;
    const afterX = curr.x + (d2x / len2) * r;
    const afterY = curr.y + (d2y / len2) * r;
    ctx.lineTo(beforeX, beforeY);
    ctx.quadraticCurveTo(curr.x, curr.y, afterX, afterY);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x, last.y);
}

function drawConnector(ctx: CanvasRenderingContext2D, el: DrawElement) {
  const pts = el.points ?? [];
  if (pts.length < 2) return;
  const abs = pts.map((p) => ({ x: el.x + p.x, y: el.y + p.y }));
  const p0 = abs[0];
  const pLast = abs[abs.length - 1];

  const startHead = el.startArrowhead ?? 'none';
  const endHead = el.endArrowhead ?? (el.type === 'arrow' ? 'arrow' : 'none');
  const trianglePullback = Math.max(4, el.strokeWidth * 1.45);

  let startTangentFrom = abs[1];
  let endTangentFrom = abs[abs.length - 2];

  if (el.curvePoint && !el.elbowed) {
    const ctrl = { x: el.x + el.curvePoint.x, y: el.y + el.curvePoint.y };
    const shaftStart = startHead === 'triangle' ? pullBackEndpoint(p0, ctrl, trianglePullback) : p0;
    const shaftEnd = endHead === 'triangle' ? pullBackEndpoint(pLast, ctrl, trianglePullback) : pLast;
    const chordDx = shaftEnd.x - shaftStart.x;
    const chordDy = shaftEnd.y - shaftStart.y;
    const chordLen = Math.max(1, Math.hypot(chordDx, chordDy));
    const nx = -chordDy / chordLen;
    const ny = chordDx / chordLen;
    const passes = el.roughness === 0 ? 1 : 2;
    for (let pass = 0; pass < passes; pass += 1) {
      const bow = el.roughness === 0 ? 0 : (pass === 0 ? 0.65 : -0.65) * el.roughness * 0.9;
      ctx.beginPath();
      ctx.moveTo(shaftStart.x, shaftStart.y);
      ctx.quadraticCurveTo(ctrl.x + nx * bow, ctrl.y + ny * bow, shaftEnd.x, shaftEnd.y);
      ctx.stroke();
    }
    startTangentFrom = ctrl;
    endTangentFrom = ctrl;
  } else {
    const shaftPts = abs.map((p) => ({ ...p }));
    if (startHead === 'triangle') {
      shaftPts[0] = pullBackEndpoint(shaftPts[0], shaftPts[1], trianglePullback);
    }
    if (endHead === 'triangle') {
      const lastIdx = shaftPts.length - 1;
      shaftPts[lastIdx] = pullBackEndpoint(shaftPts[lastIdx], shaftPts[lastIdx - 1], trianglePullback);
    }

    const useRoundedBends = shaftPts.length >= 3 && el.roundness !== 'sharp';
    if (useRoundedBends) {
      const maxRadius = el.roughness === 0 ? 14 : 12;
      const passes = el.roughness === 0 ? 1 : 2;
      for (let pass = 0; pass < passes; pass += 1) {
        const offset = el.roughness === 0 ? 0 : (pass === 0 ? 0.45 : -0.45) * el.roughness;
        const shifted = offset === 0 ? shaftPts : shaftPts.map((p) => ({ x: p.x + offset, y: p.y - offset }));
        traceRoundedPolyline(ctx, shifted, maxRadius);
        ctx.stroke();
      }
    } else {
      const passes = el.roughness === 0 ? 1 : 2;
      for (let i = 0; i < shaftPts.length - 1; i += 1) {
        const a = shaftPts[i];
        const b = shaftPts[i + 1];
        if (el.roughness === 0) {
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        } else {
          for (let pass = 0; pass < passes; pass += 1) {
            const mid = buildConnectorSegmentCoords(a.x, a.y, b.x, b.y, el.roughness, el.seed, i, pass);
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.quadraticCurveTo(mid.mx, mid.my, b.x, b.y);
            ctx.stroke();
          }
        }
      }
    }
  }

  if (el.type === 'arrow' || startHead !== 'none' || endHead !== 'none') {
    drawArrowhead(ctx, p0, startTangentFrom, startHead, el.strokeWidth);
    drawArrowhead(ctx, pLast, endTangentFrom, endHead, el.strokeWidth);
  }
}

function drawFreedraw(ctx: CanvasRenderingContext2D, el: DrawElement) {
  const pts = el.points ?? [];
  if (pts.length === 0) return;

  const { outline, path } = getCachedInkData(el);
  ctx.save();
  ctx.fillStyle = ctx.strokeStyle;
  if (path) {
    ctx.fill(path);
  } else if (outline.length >= 3) {
    ctx.beginPath();
    ctx.moveTo(outline[0].x, outline[0].y);
    for (let i = 1; i < outline.length; i += 1) ctx.lineTo(outline[i].x, outline[i].y);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawEmbeddedImage(
  ctx: CanvasRenderingContext2D,
  el: DrawElement,
  isDark: boolean,
  onImageReady?: () => void
) {
  if (!el.imageDataUrl) return;
  const img = getCachedImage(el.imageDataUrl, onImageReady);
  ctx.save();
  traceShapePath(ctx, el);
  ctx.clip();
  if (img) {
    ctx.drawImage(img, el.x, el.y, el.width, el.height);
  } else {
    ctx.fillStyle = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.05)';
    ctx.fillRect(el.x, el.y, el.width, el.height);
  }
  ctx.restore();
}

export function wrapTextLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  return wrapTextWithCtx(ctx, text, maxWidth);
}

function drawElementText(ctx: CanvasRenderingContext2D, el: DrawElement, strokeColor: string, isShapeLabel: boolean) {
  if (!el.text) return;
  ctx.save();
  const isBorderlessSticker = isShapeLabel && el.strokeWidth === 0;
  const fontSize = isShapeLabel && !isBorderlessSticker ? Math.min(el.fontSize, 22) : el.fontSize;
  ctx.font = getFontCss(el.fontFamily, fontSize);
  ctx.fillStyle = strokeColor === 'transparent' ? '#181b20' : strokeColor;

  const lineHeight = fontSize * 1.28;
  const horizPad = el.type === 'diamond' ? Math.max(24, el.width * 0.26) : 20;
  const maxWidth = isShapeLabel ? Math.max(24, el.width - horizPad) : Infinity;
  const lines = wrapTextWithCtx(ctx, el.text, maxWidth);

  const align = isShapeLabel ? 'center' : el.textAlign;
  ctx.textAlign = align;

  const anchorX =
    align === 'center' ? el.x + el.width / 2 : align === 'right' ? el.x + el.width : el.x;

  if (isShapeLabel) {
    // Symmetric vertical centering using middle baseline — eliminates bottom padding gap
    ctx.textBaseline = 'middle';
    const centerY = el.y + el.height / 2;
    const halfSpan = ((lines.length - 1) * lineHeight) / 2;
    lines.forEach((line, idx) => {
      ctx.fillText(line, anchorX, centerY - halfSpan + idx * lineHeight);
    });
  } else {
    ctx.textBaseline = 'top';
    lines.forEach((line, idx) => {
      ctx.fillText(line, anchorX, el.y + idx * lineHeight);
    });
  }
  ctx.restore();
}

function drawConnectorLabel(ctx: CanvasRenderingContext2D, el: DrawElement, strokeColor: string, isDark: boolean) {
  if (!el.text) return;
  const mid = getConnectorLabelCenter(el);
  const fontSize = Math.min(el.fontSize, 13.5);
  const measured = measureTextBlock(el.text, el.fontFamily, fontSize, 240);

  ctx.save();
  const padX = 7;
  const padY = 2.5;
  const boxW = measured.width + padX * 2;
  const boxH = measured.height + padY * 2;
  // Subtle rounded pill mask so the arrow line doesn't cut through text (no bulky box border)
  ctx.fillStyle = isDark ? 'rgba(15, 18, 25, 0.88)' : 'rgba(249, 250, 252, 0.92)';
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(mid.x - boxW / 2, mid.y - boxH / 2, boxW, boxH, 999);
  } else {
    ctx.rect(mid.x - boxW / 2, mid.y - boxH / 2, boxW, boxH);
  }
  ctx.fill();

  ctx.font = getFontCss(el.fontFamily, fontSize, 500);
  ctx.fillStyle = strokeColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const halfSpan = ((measured.lines.length - 1) * measured.lineHeight) / 2;
  measured.lines.forEach((line, idx) => {
    ctx.fillText(line, mid.x, mid.y - halfSpan + idx * measured.lineHeight);
  });
  ctx.restore();
}

export function renderDrawElement(
  ctx: CanvasRenderingContext2D,
  el: DrawElement,
  isDark: boolean,
  dimmedForErase = false,
  hideText = false,
  onImageReady?: () => void
) {
  if (el.isHidden) return;
  const stroke = resolveStrokeForTheme(el.strokeColor, isDark);
  const bg = resolveBgForTheme(el.backgroundColor, isDark);
  const bounds = getElementBounds(el);
  const centerX = bounds.x + bounds.width / 2;
  const centerY = bounds.y + bounds.height / 2;
  const rng = createRng(el.seed);

  ctx.save();
  ctx.globalAlpha = (el.opacity / 100) * (dimmedForErase ? 0.3 : 1);

  if (el.angle) {
    ctx.translate(centerX, centerY);
    ctx.rotate(el.angle);
    ctx.translate(-centerX, -centerY);
  }

  ctx.strokeStyle = stroke;
  ctx.lineWidth = el.strokeWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (el.table) {
    drawTable(ctx, el, stroke, bg, isDark, hideText);
  } else if (el.type === 'frame') {
    drawFrame(ctx, el, stroke, bg, isDark, hideText);
  } else if (el.type === 'sticky') {
    drawStickyNote(ctx, el, stroke, bg, isDark, hideText);
  } else if (el.type === 'card') {
    drawResearchCard(ctx, el, stroke, isDark, hideText);
  } else if (el.shapeVariant) {
    const paths = getShapeVariantPaths(el.shapeVariant, el);
    const paper = ['paper', 'document', 'parchment', 'notebook', 'paperStack'].includes(el.shapeVariant);
    const outline = new Path2D(paths.outline);
    if (bg !== 'transparent' || paper) {
      ctx.fillStyle = bg !== 'transparent' ? bg : isDark ? '#39352d' : '#fff9eb';
      ctx.fill(outline);
    }
    if (el.strokeWidth > 0 && el.strokeColor !== 'transparent') {
      applyStrokeDash(ctx, el.strokeStyle, el.strokeWidth);
      ctx.stroke(outline);
      ctx.save();
      ctx.globalAlpha *= 0.42;
      ctx.lineWidth = Math.min(1.25, el.strokeWidth);
      for (const detail of paths.details) ctx.stroke(new Path2D(detail));
      ctx.restore();
    }
    if (!hideText && el.text) drawElementText(ctx, el, el.textColor || stroke, true);
  } else if (el.type === 'rectangle' || el.type === 'diamond' || el.type === 'ellipse') {
    drawFillPattern(ctx, el, bg, isDark);
    if (el.strokeWidth > 0 && el.strokeColor !== 'transparent') {
      applyStrokeDash(ctx, el.strokeStyle, el.strokeWidth);
      if (el.type === 'rectangle') drawRoughRectangle(ctx, el, rng);
      else if (el.type === 'diamond') drawRoughDiamond(ctx, el, rng);
      else drawRoughEllipse(ctx, el, rng);
    }
    if (!hideText && el.text) {
      drawElementText(ctx, el, el.textColor || resolveLabelColorForFill(stroke, bg, el.fillStyle), true);
    }
  } else if (el.type === 'arrow' || el.type === 'line') {
    applyStrokeDash(ctx, el.strokeStyle, el.strokeWidth);
    drawConnector(ctx, el);
    if (!hideText && el.text) drawConnectorLabel(ctx, el, el.textColor || stroke, isDark);
  } else if (el.type === 'freedraw') {
    if ((el.brushType && el.brushType !== 'pen') || (el.points && el.points.length === 1)) {
      drawCreativeFreedraw(ctx, el);
    } else {
      drawFreedraw(ctx, el);
    }
  } else if (el.type === 'image') {
    drawEmbeddedImage(ctx, el, isDark, onImageReady);
  } else if (el.type === 'text' && !hideText) {
    drawElementText(ctx, el, el.textColor || stroke, false);
  }

  ctx.restore();
}
