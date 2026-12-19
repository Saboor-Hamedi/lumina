import { getElementBounds } from '../geometry/math';
import type { DrawElement } from '../types/draw';
import { exportToSvgString, type SvgThemeSurface } from './exportSvg';

/**
 * Multi-Frame Slide Deck helpers & native PDF exporter for Lumina Canvas.
 *
 * Treats every visible Section Frame (`type === 'frame'`) as a slide ordered naturally
 * top-to-bottom (120px row bands), then left-to-right. Exports each slide as a crisp
 * full-bleed landscape vector page via Tauri's native `export_pick_save_path` + `export_render_pdf`.
 */

export function getOrderedSlideFrames(elements: DrawElement[]): DrawElement[] {
  const frames = elements.filter((el) => el.type === 'frame' && !el.isHidden);
  const byY = [...frames].sort((a, b) => a.y - b.y);
  const rows: DrawElement[][] = [];
  for (const frame of byY) {
    const lastRow = rows[rows.length - 1];
    if (lastRow && Math.abs(frame.y - lastRow[0].y) <= 120) {
      lastRow.push(frame);
    } else {
      rows.push([frame]);
    }
  }
  return rows.flatMap((row) => row.sort((a, b) => a.x - b.x));
}

function getElementsInsideFrame(elements: DrawElement[], frame: DrawElement): DrawElement[] {
  const fb = getElementBounds(frame);
  return elements.filter((el) => {
    if (el.isHidden) return false;
    if (el.id === frame.id) return true;
    const b = getElementBounds(el);
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height / 2;
    return cx >= fb.x && cx <= fb.x + fb.width && cy >= fb.y && cy <= fb.y + fb.height;
  });
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sanitizeCssColor(value: string | undefined, fallback: string): string {
  const trimmed = (value || '').trim();
  if (!trimmed) return fallback;
  // Block characters that could break out of a CSS declaration inside <style>
  if (/[;{}<>]/.test(trimmed)) return fallback;
  return trimmed;
}

export function buildSlidesPdfHtml(
  elements: DrawElement[],
  frames: DrawElement[],
  title: string,
  isDark: boolean,
  canvasBg?: string,
  themeSurface?: SvgThemeSurface
): string {
  const pageBg = sanitizeCssColor(canvasBg, isDark ? '#0f1219' : '#ffffff');
  const textCol = sanitizeCssColor(themeSurface?.textMain, isDark ? '#cbd5e1' : '#475569');

  const slides = frames.length > 0 ? frames : [null];
  const pagesHtml = slides
    .map((frame, idx) => {
      const slideEls = frame ? getElementsInsideFrame(elements, frame) : elements.filter((e) => !e.isHidden);
      const svg =
        slideEls.length > 0
          ? exportToSvgString(slideEls, isDark, true, pageBg, themeSurface)
          : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 450" width="800" height="450"><rect width="800" height="450" fill="${escapeHtml(pageBg)}"/></svg>`;
      const slideTitle = frame?.text?.trim() || frame?.name?.trim() || `${title} — Slide ${idx + 1}`;
      return `
      <section class="slide-page">
        <div class="slide-stage">${svg}</div>
        <footer class="slide-footer">
          <span>${escapeHtml(slideTitle)}</span>
          <span>${idx + 1} / ${slides.length}</span>
        </footer>
      </section>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page { size: landscape; margin: 0; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: 100%; height: 100%; background: ${pageBg}; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .slide-page {
      width: 100vw;
      height: 100vh;
      display: flex;
      flex-direction: column;
      background: ${pageBg};
      page-break-after: always;
      break-after: page;
      padding: 20px 28px 14px;
      overflow: hidden;
    }
    .slide-page:last-child { page-break-after: auto; break-after: auto; }
    .slide-stage {
      flex: 1;
      min-height: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
    }
    .slide-stage svg {
      max-width: 100%;
      max-height: 100%;
      width: auto;
      height: auto;
      object-fit: contain;
    }
    .slide-footer {
      display: flex;
      justify-content: space-between;
      font-size: 11px;
      color: ${textCol};
      opacity: 0.72;
      padding-top: 8px;
      flex-shrink: 0;
    }
  </style>
</head>
<body>${pagesHtml}</body>
</html>`;
}

export async function exportSlidesToPdf(
  elements: DrawElement[],
  frames: DrawElement[],
  title: string,
  isDark: boolean,
  canvasBg?: string,
  themeSurface?: SvgThemeSurface
): Promise<{ saved: boolean; slideCount: number }> {
  const html = buildSlidesPdfHtml(elements, frames, title, isDark, canvasBg, themeSurface);
  const slideCount = Math.max(1, frames.length);
  const safeName = `${title.toLowerCase().replace(/[^a-z0-9-_]+/gi, '-') || 'canvas'}-slides.pdf`;

  const isTauri =
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__);

  if (isTauri) {
    const { invoke } = await import('@tauri-apps/api/core');
    const filePath = await invoke<string | null>('export_pick_save_path', {
      title: 'Export Canvas Slides as PDF',
      defaultName: safeName,
      filterName: 'PDF Document',
      extensions: ['pdf'],
    });
    if (!filePath) return { saved: false, slideCount };
    await invoke('export_render_pdf', { html, filePath, landscape: true });
    return { saved: true, slideCount };
  }

  // Fallback for browser preview: open a clean printable window
  const w = window.open('', '_blank', 'width=1024,height=700');
  if (w) {
    w.document.write(html);
    w.document.close();
    w.focus();
    w.print();
    return { saved: true, slideCount };
  }
  return { saved: false, slideCount };
}
