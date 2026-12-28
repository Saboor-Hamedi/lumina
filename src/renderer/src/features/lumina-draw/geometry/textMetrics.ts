import { getFontCss } from '../constants/defaults';
import type { FontFamilyType } from '../types/draw';

let sharedMeasureCtx: CanvasRenderingContext2D | null | undefined;

function getMeasureCtx(): CanvasRenderingContext2D | null {
  if (sharedMeasureCtx !== undefined) return sharedMeasureCtx;
  if (typeof document === 'undefined') {
    sharedMeasureCtx = null;
    return null;
  }
  sharedMeasureCtx = document.createElement('canvas').getContext('2d');
  return sharedMeasureCtx;
}

export function wrapTextWithCtx(
  ctx: CanvasRenderingContext2D | null,
  text: string,
  maxWidth: number,
  fallbackCharWidth = 10
): string[] {
  const paragraphs = text.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    if (!para) {
      lines.push('');
      continue;
    }
    if (!Number.isFinite(maxWidth) || maxWidth <= 20) {
      lines.push(para);
      continue;
    }
    const words = para.split(' ');
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      const w = ctx ? ctx.measureText(candidate).width : candidate.length * fallbackCharWidth;
      if (w <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = word;
      }
    }
    lines.push(current);
  }
  return lines;
}

export interface MeasuredTextBlock {
  lines: string[];
  width: number;
  height: number;
  lineHeight: number;
}

/**
 * Measure exact rendered text bounds using the active canvas font metrics
 * (falling back cleanly to monospace estimation in Node unit tests).
 */
export function measureTextBlock(
  text: string,
  fontFamily: FontFamilyType,
  fontSize: number,
  maxWidth = Infinity
): MeasuredTextBlock {
  const lineHeight = fontSize * 1.28;
  const ctx = getMeasureCtx();
  if (ctx) {
    ctx.font = getFontCss(fontFamily, fontSize);
  }
  const fallbackChar = fontSize * (fontFamily === 'mono' ? 0.62 : 0.56);
  const lines = wrapTextWithCtx(ctx, text, maxWidth, fallbackChar);
  let maxLineW = 0;
  for (const ln of lines) {
    const w = ctx ? ctx.measureText(ln).width : ln.length * fallbackChar;
    if (w > maxLineW) maxLineW = w;
  }
  // Exact visual text height without trailing extra leading below the last line
  // so shape & connector labels have perfectly symmetric top/bottom padding.
  const visualHeight = lines.length <= 1 ? fontSize : (lines.length - 1) * lineHeight + fontSize;
  return {
    lines,
    width: Math.max(24, Math.ceil(maxLineW) + 8),
    height: Math.max(Math.ceil(fontSize), Math.ceil(visualHeight)),
    lineHeight,
  };
}

import { buildConnectorPoints, syncBoundConnectors } from './arrows';
import type { DrawElement, StyleConfig } from '../types/draw';

/**
 * Computes auto-grown bounds for an element as the user types its label so
 * text never clips or overflows out of a small shape, sticky, card, or text node.
 * Preserves the element's center on shapes so growth feels natural and anchored.
 */
export function computeAutoSizedElementForText(el: DrawElement, rawText: string): DrawElement {
  if (el.table) return el;
  if (el.type === 'text') {
    const measured = measureTextBlock(rawText || ' ', el.fontFamily, el.fontSize);
    return {
      ...el,
      width: Math.max(36, measured.width),
      height: Math.max(Math.ceil(el.fontSize * 1.28), measured.height),
    };
  }

  if (el.type === 'rectangle' || el.type === 'ellipse' || el.type === 'diamond') {
    if (!rawText) return el;
    const fontSize = Math.min(el.fontSize, 22);
    const padX = el.type === 'diamond' ? Math.max(36, el.width * 0.26) : 24;
    const padY = el.type === 'diamond' ? 28 : 18;
    // Measure unwrapped width first so short/medium labels expand width gracefully up to 340px
    const unwrapped = measureTextBlock(rawText, el.fontFamily, fontSize, Infinity);
    const targetWrapW = Math.max(
      Math.max(48, el.width - padX),
      Math.min(320, unwrapped.width)
    );
    const measured = measureTextBlock(rawText, el.fontFamily, fontSize, targetWrapW);
    const minNeededW = Math.ceil(measured.width + padX);
    const minNeededH = Math.ceil(measured.height + padY);
    const nextW = Math.max(el.width, minNeededW);
    const nextH = Math.max(el.height, minNeededH);
    if (nextW === el.width && nextH === el.height) return el;

    // Grow symmetrically around the shape's center
    const cx = el.x + el.width / 2;
    const cy = el.y + el.height / 2;
    return {
      ...el,
      x: Math.round(cx - nextW / 2),
      y: Math.round(cy - nextH / 2),
      width: nextW,
      height: nextH,
    };
  }

  if (el.type === 'sticky') {
    if (!rawText) return el;
    const fontSize = Math.min(el.fontSize, 20);
    const innerW = Math.max(40, el.width - 32);
    const measured = measureTextBlock(rawText, el.fontFamily, fontSize, innerW);
    const nextH = Math.max(el.height, Math.ceil(measured.height + 36));
    return nextH === el.height ? el : { ...el, height: nextH };
  }

  if (el.type === 'card') {
    if (!rawText) return el;
    const innerW = Math.max(40, el.width - 24);
    const fontSize = Math.min(15, Math.max(12.5, el.fontSize - 2));
    const measured = measureTextBlock(rawText, 'sans', fontSize, innerW);
    const nextH = Math.max(el.height, Math.ceil(measured.height + 54));
    return nextH === el.height ? el : { ...el, height: nextH };
  }

  return el;
}

export function resolveCommittedTextElements(
  currentEls: DrawElement[],
  targetId: string,
  rawText: string,
  isNewText: boolean
): { changed: boolean; prevSnapshot: DrawElement[]; nextElements: DrawElement[]; clearedSelection: boolean } {
  if (isNewText && !rawText.trim()) {
    return {
      changed: false,
      prevSnapshot: currentEls,
      nextElements: currentEls.filter((el) => el.id !== targetId),
      clearedSelection: true,
    };
  }

  const prevTarget = currentEls.find((el) => el.id === targetId);
  if (!isNewText && prevTarget) {
    const prevCombined =
      prevTarget.type === 'card'
        ? [prevTarget.cardTitle, prevTarget.text].filter(Boolean).join('\n')
        : prevTarget.text ?? '';
    if (prevCombined === rawText) {
      return { changed: false, prevSnapshot: currentEls, nextElements: currentEls, clearedSelection: false };
    }
  }
  if (!isNewText && prevTarget?.type === 'text' && !rawText.trim()) {
    return {
      changed: true,
      prevSnapshot: currentEls,
      nextElements: currentEls.filter((el) => el.id !== targetId),
      clearedSelection: true,
    };
  }

  const mapped = currentEls.map((el) => {
    if (el.id !== targetId) return el;
    const sized = computeAutoSizedElementForText(el, rawText);
    if (el.type === 'text') {
      return { ...sized, text: rawText, updatedAt: Date.now() };
    }
    if (el.type === 'card') {
      const lines = rawText.split('\n');
      const title = (lines[0] ?? '').trim() || 'Knowledge Card';
      const body = lines.slice(1).join('\n').trim();
      return { ...sized, cardTitle: title, text: body, updatedAt: Date.now() };
    }
    return { ...sized, text: rawText, updatedAt: Date.now() };
  });

  const nextElements = syncBoundConnectors(mapped, new Set([targetId]));

  return {
    changed: true,
    prevSnapshot: isNewText ? currentEls.filter((el) => el.id !== targetId) : currentEls,
    nextElements,
    clearedSelection: false,
  };
}

export function applyStylePatchToElements(
  elements: DrawElement[],
  selectedIds: string[],
  patch: Partial<StyleConfig> & { curved?: boolean; cardSource?: string }
): DrawElement[] {
  const { curved, ...stylePatch } = patch;
  const selSet = new Set(selectedIds);
  return elements.map((el) => {
    if (!selSet.has(el.id) || el.isLocked) return el;
    const next: DrawElement = { ...el, ...stylePatch, updatedAt: Date.now() };
    if (el.type === 'text' && el.text && ('fontSize' in stylePatch || 'fontFamily' in stylePatch)) {
      const measured = measureTextBlock(el.text, next.fontFamily, next.fontSize);
      next.width = measured.width;
      next.height = measured.height;
    }
    if ((el.type === 'arrow' || el.type === 'line') && el.points && el.points.length >= 2) {
      const p0 = { x: el.x + el.points[0].x, y: el.y + el.points[0].y };
      const p1 = { x: el.x + el.points[el.points.length - 1].x, y: el.y + el.points[el.points.length - 1].y };
      if (curved === true) {
        const dx = p1.x - p0.x;
        const dy = p1.y - p0.y;
        const len = Math.max(1, Math.hypot(dx, dy));
        const offset = Math.min(80, Math.max(24, len * 0.2));
        next.elbowed = false;
        next.points = [{ x: 0, y: 0 }, { x: dx, y: dy }];
        next.curvePoint = { x: dx / 2 - (dy / len) * offset, y: dy / 2 + (dx / len) * offset };
      } else if (curved === false || 'elbowed' in stylePatch) {
        const routed = buildConnectorPoints(p0, p1, Boolean(next.elbowed));
        next.x = routed.x;
        next.y = routed.y;
        next.points = routed.points;
        next.curvePoint = null;
      }
    }
    return next;
  });
}
