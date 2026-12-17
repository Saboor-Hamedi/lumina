import { getFontCss, RESEARCH_CARD_META } from '../constants/defaults';
import { wrapTextWithCtx } from '../geometry/textMetrics';
import type { DrawElement, StrokeStyle } from '../types/draw';

/**
 * Specialized canvas renderers for Lumina's editorial container elements:
 * - Section Frame (`drawFrame`)
 * - Research Sticky Note (`drawStickyNote`)
 * - Knowledge Card (`drawResearchCard`)
 *
 * Extracted from `engine/roughRenderer.ts` to keep renderer modules concise (<700 lines).
 */

function applyFrameStrokeDash(ctx: CanvasRenderingContext2D, style: StrokeStyle, width: number) {
  if (style === 'dashed') {
    ctx.setLineDash([Math.max(8, width * 4), Math.max(6, width * 3)]);
  } else if (style === 'dotted') {
    ctx.setLineDash([Math.max(1.5, width * 0.9), Math.max(5, width * 2.5)]);
  } else {
    ctx.setLineDash([]);
  }
}

/** Lumina Section Frame: crisp grouping container with header title & translucent backdrop. */
export function drawFrame(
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
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);

  ctx.save();
  if (bg && bg !== 'transparent') {
    ctx.globalAlpha *= el.fillStyle === 'solid' ? 0.94 : isDark ? 0.24 : 0.32;
    ctx.fillStyle = bg;
  } else {
    ctx.fillStyle = isDark ? 'rgba(148, 163, 184, 0.05)' : 'rgba(15, 23, 42, 0.025)';
  }
  ctx.fill();
  ctx.restore();

  applyFrameStrokeDash(
    ctx,
    el.strokeStyle === 'solid' ? 'dashed' : el.strokeStyle,
    Math.max(1.2, el.strokeWidth * 0.8)
  );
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
    ctx.font = getFontCss(
      el.fontFamily === 'hand' ? 'sans' : el.fontFamily,
      Math.min(15, Math.max(12, el.fontSize - 3)),
      600
    );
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
export function drawStickyNote(
  ctx: CanvasRenderingContext2D,
  el: DrawElement,
  _stroke: string,
  bg: string,
  isDark: boolean,
  hideText: boolean
) {
  const { x, y, width: w, height: h } = el;
  const fold = Math.min(20, Math.min(w, h) * 0.16);
  const paperBg = bg && bg !== 'transparent' ? bg : isDark ? '#3f3518' : '#fef3c7';

  ctx.save();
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
export function drawResearchCard(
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

  ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.07)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x, y + headerH);
  ctx.lineTo(x + w, y + headerH);
  ctx.stroke();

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
    const bodyText = el.cardTitle?.trim() ? rawText : linesAll.slice(1).join('\n').trim();

    const titleSize = Math.min(16, Math.max(13, el.fontSize - 2));
    ctx.font = getFontCss('sans', titleSize, 600);
    ctx.fillStyle = isDark ? '#f1f5f9' : '#0f172a';
    ctx.textBaseline = 'top';
    const titleLines = wrapTextWithCtx(ctx, title, maxW).slice(0, 2);
    for (const ln of titleLines) {
      ctx.fillText(ln, x + padX, cursorY);
      cursorY += titleSize * 1.28;
    }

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
