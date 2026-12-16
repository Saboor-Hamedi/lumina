import {
  getFontCss,
  RESEARCH_CARD_META,
  resolveBgForTheme,
  resolveStrokeForTheme,
} from '../constants/defaults';
import { getConnectorLabelCenter } from '../geometry/arrows';
import { createRng, getElementBounds } from '../geometry/math';
import { measureTextBlock, wrapTextWithCtx } from '../geometry/textMetrics';
import { getCachedImage } from './imageCache';
import {
  buildConnectorSegmentCoords,
  buildRoughSegmentCoords,
  getCachedHatchSegments,
  getCachedInkData,
} from './pathCache';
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

function traceShapePath(ctx: CanvasRenderingContext2D, el: DrawElement) {
  const { x, y, width: w, height: h } = el;
  ctx.beginPath();

  if (el.type === 'ellipse') {
    ctx.ellipse(x + w / 2, y + h / 2, Math.max(1, w / 2), Math.max(1, h / 2), 0, 0, Math.PI * 2);
    return;
  }

  if (el.type === 'diamond') {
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
    traceShapePath(ctx, el);
    ctx.fillStyle = bgColor;
    ctx.fill();
    ctx.restore();
    return;
  }

  if (el.fillStyle === 'tint') {
    ctx.save();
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

/** Lumina Section Frame: architectural stage container with crisp top title header. */
function drawFrame(
  ctx: CanvasRenderingContext2D,
  el: DrawElement,
  stroke: string,
  bg: string,
  isDark: boolean,
  hideText: boolean
) {
  const { x, y, width: w, height: h } = el;
  const r = 12;

  ctx.save();
  // Subtle translucent fill
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);

  ctx.save();
  if (bg && bg !== 'transparent') {
    ctx.globalAlpha *= isDark ? 0.24 : 0.32;
    ctx.fillStyle = bg;
  } else {
    ctx.fillStyle = isDark ? 'rgba(148, 163, 184, 0.05)' : 'rgba(15, 23, 42, 0.025)';
  }
  ctx.fill();
  ctx.restore();

  // Outer hairline / dashed architectural border
  applyStrokeDash(ctx, el.strokeStyle === 'solid' ? 'dashed' : el.strokeStyle, Math.max(1.2, el.strokeWidth * 0.8));
  ctx.strokeStyle = stroke;
  ctx.globalAlpha *= isDark ? 0.58 : 0.45;
  ctx.lineWidth = Math.max(1.25, el.strokeWidth * 0.8);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // Top header bar separator + editorial title
  const headerH = 30;
  ctx.save();
  ctx.strokeStyle = stroke;
  ctx.globalAlpha *= isDark ? 0.18 : 0.14;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + 12, y + headerH);
  ctx.lineTo(x + w - 12, y + headerH);
  ctx.stroke();
  ctx.restore();

  if (!hideText) {
    const label = el.text?.trim() || 'Section Frame';
    ctx.save();
    ctx.font = getFontCss(el.fontFamily === 'hand' ? 'sans' : el.fontFamily, Math.min(15, Math.max(12, el.fontSize - 3)), 600);
    ctx.fillStyle = stroke;
    ctx.globalAlpha *= el.text?.trim() ? 0.92 : 0.48;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.beginPath();
    ctx.rect(x + 12, y, Math.max(20, w - 24), headerH);
    ctx.clip();
    ctx.fillText(label, x + 14, y + headerH / 2 + 1);
    ctx.restore();
  }
}

/** Lumina Research Note (Sticky): tactile paper note with subtle dog-ear fold & soft shadow. */
function drawStickyNote(
  ctx: CanvasRenderingContext2D,
  el: DrawElement,
  stroke: string,
  bg: string,
  isDark: boolean,
  hideText: boolean
) {
  const { x, y, width: w, height: h } = el;
  const fold = Math.min(20, Math.min(w, h) * 0.16);
  const paperBg =
    bg && bg !== 'transparent'
      ? bg
      : isDark
        ? '#3f3518'
        : '#fef3c7';

  ctx.save();
  // Soft elevation shadow
  ctx.shadowColor = isDark ? 'rgba(0, 0, 0, 0.42)' : 'rgba(15, 23, 42, 0.12)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 5;

  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h - fold);
  ctx.lineTo(x + w - fold, y + h);
  ctx.lineTo(x, y + h);
  ctx.closePath();
  ctx.fillStyle = paperBg;
  ctx.fill();
  ctx.restore();

  // Crisp hairline perimeter
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h - fold);
  ctx.lineTo(x + w - fold, y + h);
  ctx.lineTo(x, y + h);
  ctx.closePath();
  ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(15, 23, 42, 0.12)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Folded dog-ear corner triangle
  ctx.beginPath();
  ctx.moveTo(x + w - fold, y + h);
  ctx.lineTo(x + w - fold, y + h - fold);
  ctx.lineTo(x + w, y + h - fold);
  ctx.closePath();
  ctx.fillStyle = isDark ? 'rgba(0, 0, 0, 0.28)' : 'rgba(15, 23, 42, 0.08)';
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  if (!hideText && el.text) {
    ctx.save();
    const fontSize = Math.min(el.fontSize, 20);
    ctx.font = getFontCss(el.fontFamily, fontSize, 500);
    ctx.fillStyle = isDark ? '#f8fafc' : '#1e293b';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    const pad = 16;
    const lineHeight = fontSize * 1.34;
    const lines = wrapTextWithCtx(ctx, el.text, Math.max(24, w - pad * 2));
    ctx.beginPath();
    ctx.rect(x + pad, y + pad, Math.max(20, w - pad * 2), Math.max(20, h - pad * 2 - 4));
    ctx.clip();
    lines.forEach((line, idx) => {
      ctx.fillText(line, x + pad, y + pad + idx * lineHeight);
    });
    ctx.restore();
  } else if (!hideText) {
    ctx.save();
    ctx.font = getFontCss('sans', 13, 500);
    ctx.fillStyle = isDark ? 'rgba(248,250,252,0.36)' : 'rgba(30,41,59,0.35)';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillText('Double-click to write note…', x + 16, y + 16);
    ctx.restore();
  }
}

/** Lumina Knowledge Card: structured research entity (Paper, Hypothesis, Query, Evaluation, Pipeline). */
function drawResearchCard(
  ctx: CanvasRenderingContext2D,
  el: DrawElement,
  stroke: string,
  isDark: boolean,
  hideText: boolean
) {
  const { x, y, width: w, height: h } = el;
  const kind = el.cardKind ?? 'paper';
  const meta = RESEARCH_CARD_META[kind];
  const accent = isDark ? meta.accentDark : meta.accentLight;
  const headerTint = isDark ? meta.tintDark : meta.tintLight;
  const r = 10;
  const headerH = 28;

  // Card surface
  ctx.save();
  ctx.shadowColor = isDark ? 'rgba(0, 0, 0, 0.45)' : 'rgba(15, 23, 42, 0.08)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 4;
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
  ctx.fillStyle = isDark ? '#181c26' : '#ffffff';
  ctx.fill();
  ctx.restore();

  // Tinted header strip clipped inside rounded card
  ctx.save();
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
  ctx.clip();

  ctx.fillStyle = headerTint;
  ctx.fillRect(x, y, w, headerH);

  // Subtle horizontal divider below header
  ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.07)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x, y + headerH);
  ctx.lineTo(x + w, y + headerH);
  ctx.stroke();

  // Header metadata text (clean unboxed typographic separator: Kind · Source)
  ctx.font = getFontCss('mono', 10.5, 600);
  ctx.fillStyle = accent;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const sourceSuffix = el.cardSource?.trim() ? ` · ${el.cardSource.trim()}` : '';
  ctx.fillText(`${meta.label}${sourceSuffix}`, x + 12, y + headerH / 2 + 0.5);

  if (!hideText) {
    const padX = 12;
    let cursorY = y + headerH + 10;
    const maxW = Math.max(40, w - padX * 2);

    const rawText = el.text?.trim() ?? '';
    const linesAll = rawText ? rawText.split('\n') : [];
    const title = el.cardTitle?.trim() || linesAll[0] || 'Knowledge Card';
    const bodyText = el.cardTitle?.trim()
      ? rawText
      : linesAll.slice(1).join('\n').trim();

    // Card title
    const titleSize = Math.min(16, Math.max(13, el.fontSize - 2));
    ctx.font = getFontCss('sans', titleSize, 600);
    ctx.fillStyle = isDark ? '#f1f5f9' : '#0f172a';
    ctx.textBaseline = 'top';
    const titleLines = wrapTextWithCtx(ctx, title, maxW).slice(0, 2);
    for (const ln of titleLines) {
      ctx.fillText(ln, x + padX, cursorY);
      cursorY += titleSize * 1.28;
    }

    // Body summary
    if (bodyText && cursorY < y + h - 12) {
      cursorY += 4;
      const bodySize = Math.max(11.5, titleSize - 2.5);
      ctx.font = getFontCss(el.fontFamily === 'mono' ? 'mono' : 'sans', bodySize, 400);
      ctx.fillStyle = isDark ? '#94a3b8' : '#475569';
      const bodyLines = wrapTextWithCtx(ctx, bodyText, maxW);
      const bodyLH = bodySize * 1.38;
      for (const ln of bodyLines) {
        if (cursorY + bodyLH > y + h - 8) break;
        ctx.fillText(ln, x + padX, cursorY);
        cursorY += bodyLH;
      }
    }
  }
  ctx.restore();

  // Outer card hairline border
  ctx.save();
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
  ctx.strokeStyle = stroke !== '#181b20' && stroke !== '#eceff4' ? stroke : accent;
  ctx.globalAlpha *= isDark ? 0.45 : 0.34;
  ctx.lineWidth = Math.max(1.25, el.strokeWidth * 0.75);
  ctx.stroke();
  ctx.restore();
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
  const size = Math.max(11, strokeWidth * 4.2);

  if (type === 'dot') {
    ctx.save();
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, Math.max(4, strokeWidth * 2), 0, Math.PI * 2);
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

function drawConnector(ctx: CanvasRenderingContext2D, el: DrawElement) {
  const pts = el.points ?? [];
  if (pts.length < 2) return;
  const abs = pts.map((p) => ({ x: el.x + p.x, y: el.y + p.y }));
  const p0 = abs[0];
  const pLast = abs[abs.length - 1];

  let startTangentFrom = abs[1];
  let endTangentFrom = abs[abs.length - 2];

  if (el.curvePoint && !el.elbowed) {
    const ctrl = { x: el.x + el.curvePoint.x, y: el.y + el.curvePoint.y };
    const chordDx = pLast.x - p0.x;
    const chordDy = pLast.y - p0.y;
    const chordLen = Math.max(1, Math.hypot(chordDx, chordDy));
    const nx = -chordDy / chordLen;
    const ny = chordDx / chordLen;
    const passes = el.roughness === 0 ? 1 : 2;
    for (let pass = 0; pass < passes; pass += 1) {
      const bow = el.roughness === 0 ? 0 : (pass === 0 ? 0.65 : -0.65) * el.roughness * 0.9;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.quadraticCurveTo(ctrl.x + nx * bow, ctrl.y + ny * bow, pLast.x, pLast.y);
      ctx.stroke();
    }
    startTangentFrom = ctrl;
    endTangentFrom = ctrl;
  } else {
    const passes = el.roughness === 0 ? 1 : 2;
    for (let i = 0; i < abs.length - 1; i += 1) {
      const a = abs[i];
      const b = abs[i + 1];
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

  if (el.type === 'arrow' || el.startArrowhead !== 'none' || el.endArrowhead !== 'none') {
    const startHead = el.startArrowhead ?? 'none';
    const endHead = el.endArrowhead ?? (el.type === 'arrow' ? 'arrow' : 'none');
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
  const fontSize = isShapeLabel ? Math.min(el.fontSize, 22) : el.fontSize;
  ctx.font = getFontCss(el.fontFamily, fontSize);
  ctx.fillStyle = strokeColor;
  ctx.textBaseline = 'top';

  const lineHeight = fontSize * 1.28;
  const horizPad = el.type === 'diamond' ? Math.max(20, el.width * 0.28) : 20;
  const maxWidth = isShapeLabel ? Math.max(24, el.width - horizPad) : Infinity;
  const lines = wrapTextWithCtx(ctx, el.text, maxWidth);
  const totalHeight = lines.length * lineHeight;

  const align = isShapeLabel ? 'center' : el.textAlign;
  ctx.textAlign = align;

  const anchorX =
    align === 'center' ? el.x + el.width / 2 : align === 'right' ? el.x + el.width : el.x;
  const startY = isShapeLabel ? el.y + (el.height - totalHeight) / 2 : el.y;

  lines.forEach((line, idx) => {
    ctx.fillText(line, anchorX, startY + idx * lineHeight);
  });
  ctx.restore();
}

function drawConnectorLabel(ctx: CanvasRenderingContext2D, el: DrawElement, strokeColor: string, isDark: boolean) {
  if (!el.text) return;
  const mid = getConnectorLabelCenter(el);
  const fontSize = Math.min(el.fontSize, 18);
  const measured = measureTextBlock(el.text, el.fontFamily, fontSize, 220);

  ctx.save();
  const padX = 7;
  const padY = 3;
  const boxW = measured.width + padX * 2;
  const boxH = measured.height + padY * 2;
  ctx.fillStyle = isDark ? 'rgba(16, 19, 26, 0.94)' : 'rgba(248, 250, 252, 0.95)';
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(mid.x - boxW / 2, mid.y - boxH / 2, boxW, boxH, 6);
  } else {
    ctx.rect(mid.x - boxW / 2, mid.y - boxH / 2, boxW, boxH);
  }
  ctx.fill();

  ctx.font = getFontCss(el.fontFamily, fontSize);
  ctx.fillStyle = strokeColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const startY = mid.y - measured.height / 2;
  measured.lines.forEach((line, idx) => {
    ctx.fillText(line, mid.x, startY + idx * measured.lineHeight);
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

  if (el.type === 'frame') {
    drawFrame(ctx, el, stroke, bg, isDark, hideText);
  } else if (el.type === 'sticky') {
    drawStickyNote(ctx, el, stroke, bg, isDark, hideText);
  } else if (el.type === 'card') {
    drawResearchCard(ctx, el, stroke, isDark, hideText);
  } else if (el.type === 'rectangle' || el.type === 'diamond' || el.type === 'ellipse') {
    drawFillPattern(ctx, el, bg, isDark);
    applyStrokeDash(ctx, el.strokeStyle, el.strokeWidth);
    if (el.type === 'rectangle') drawRoughRectangle(ctx, el, rng);
    else if (el.type === 'diamond') drawRoughDiamond(ctx, el, rng);
    else drawRoughEllipse(ctx, el, rng);
    if (!hideText && el.text) drawElementText(ctx, el, stroke, true);
  } else if (el.type === 'arrow' || el.type === 'line') {
    applyStrokeDash(ctx, el.strokeStyle, el.strokeWidth);
    drawConnector(ctx, el);
    if (!hideText && el.text) drawConnectorLabel(ctx, el, stroke, isDark);
  } else if (el.type === 'freedraw') {
    drawFreedraw(ctx, el);
  } else if (el.type === 'image') {
    drawEmbeddedImage(ctx, el, isDark, onImageReady);
  } else if (el.type === 'text' && !hideText) {
    drawElementText(ctx, el, stroke, false);
  }

  ctx.restore();
}
