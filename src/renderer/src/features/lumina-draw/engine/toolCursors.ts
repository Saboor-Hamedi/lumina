import type { BrushType, ToolId } from '../types/draw';

/**
 * Lightweight SVG data-URI custom cursors for Lumina Canvas drawing tools.
 * Gives kids & creators immediate tactile feedback (Pencil, Marker, Crayon, Magic Rainbow,
 * Paint Bucket, Eraser) tinted with their active color, with zero runtime overhead.
 */

function toCursorUrl(svg: string, hotX: number, hotY: number, fallback = 'crosshair'): string {
  return `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}") ${hotX} ${hotY}, ${fallback}`;
}

function safeColor(hex: string | undefined, fallback: string): string {
  if (!hex || hex === 'transparent') return fallback;
  return /^#[0-9a-fA-F]{3,8}$/.test(hex) ? hex : fallback;
}

export function resolveCanvasToolCursor(
  activeTool: ToolId,
  brushType: BrushType,
  strokeColor: string,
  backgroundColor: string,
  interactionCursor: string
): string {
  // Always respect active drag/pan/resize/grab cursors from pointer interaction
  if (
    interactionCursor === 'grabbing' ||
    interactionCursor === 'grab' ||
    interactionCursor === 'move' ||
    interactionCursor.endsWith('-resize')
  ) {
    return interactionCursor;
  }

  const ink = safeColor(strokeColor, '#2563eb');
  const fill = safeColor(backgroundColor, ink);

  if (activeTool === 'freedraw') {
    if (brushType === 'crayon') {
      // Chunky tilted crayon with tip at (3, 21)
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M3 21l2.4-6.2L15.6 4.6a2.2 2.2 0 0 1 3.1 0l.7.7a2.2 2.2 0 0 1 0 3.1L9.2 18.6z" fill="${ink}" stroke="#111827" stroke-width="1.5" stroke-linejoin="round"/><path d="M12.5 7.7l3.8 3.8M7.5 12.7l3.8 3.8" stroke="#ffffff" stroke-width="1.4" stroke-linecap="round"/><path d="M3 21l3.6-1.2-2.4-2.4z" fill="#111827"/></svg>`;
      return toCursorUrl(svg, 3, 21);
    }
    if (brushType === 'highlighter') {
      // Wide chisel-tip marker with tip at (3, 21)
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M4 20l4.5-1.2 11-11a2 2 0 0 0 0-2.8l-1.5-1.5a2 2 0 0 0-2.8 0l-11 11z" fill="${ink}" fill-opacity="0.88" stroke="#111827" stroke-width="1.5" stroke-linejoin="round"/><path d="M2.5 21.5l3.2-1.2-2-2z" fill="${ink}" stroke="#111827" stroke-width="1.2"/></svg>`;
      return toCursorUrl(svg, 3, 21);
    }
    if (brushType === 'rainbow') {
      // Magic rainbow brush/wand with tip at (3, 21)
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><defs><linearGradient id="rb" x1="0" y1="1" x2="1" y2="0"><stop offset="0%" stop-color="#f43f5e"/><stop offset="35%" stop-color="#f59e0b"/><stop offset="68%" stop-color="#10b981"/><stop offset="100%" stop-color="#6366f1"/></linearGradient></defs><path d="M3 21l2.8-6.4L15.5 4.9a2 2 0 0 1 2.8 0l.8.8a2 2 0 0 1 0 2.8l-9.7 9.7z" fill="url(#rb)" stroke="#111827" stroke-width="1.4" stroke-linejoin="round"/><path d="M18 2l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z" fill="#facc15" stroke="#111827" stroke-width="0.8"/></svg>`;
      return toCursorUrl(svg, 3, 21);
    }
    // Crisp Pencil / Pen with tip at (2, 22)
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M2.5 21.5l1.6-5.5L16.3 3.8a1.9 1.9 0 0 1 2.7 0l1.2 1.2a1.9 1.9 0 0 1 0 2.7L8 19.9z" fill="#fbbf24" stroke="#111827" stroke-width="1.5" stroke-linejoin="round"/><path d="M14.5 5.6l3.9 3.9" stroke="#f43f5e" stroke-width="2.6"/><path d="M2.5 21.5l3.5-1.1-2.4-2.4z" fill="${ink}"/></svg>`;
    return toCursorUrl(svg, 2, 22);
  }

  if (activeTool === 'fill') {
    // Tilted Paint Bucket pouring drop at (3, 19)
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M5 13.5l7.2-7.2a1.6 1.6 0 0 1 2.3 0l5.2 5.2a1.6 1.6 0 0 1 0 2.3l-5.6 5.6a1.6 1.6 0 0 1-2.3 0L5 13.5z" fill="#ffffff" stroke="#111827" stroke-width="1.5" stroke-linejoin="round"/><path d="M6.5 13.5h11.2l-3.6 3.6a1.2 1.2 0 0 1-1.7 0z" fill="${fill}"/><path d="M3.5 16.5c1.5 2.2 1.8 3.6 0 4.8-1.8-1.2-1.5-2.6 0-4.8z" fill="${fill}" stroke="#111827" stroke-width="1.1"/></svg>`;
    return toCursorUrl(svg, 3, 20);
  }

  if (activeTool === 'eraser') {
    // Clean pink angled eraser with contact edge at (5, 19)
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M5.2 19.5l-2.2-2.2a2 2 0 0 1 0-2.8l9.2-9.2a2 2 0 0 1 2.8 0l5.5 5.5a2 2 0 0 1 0 2.8L13.8 20.3H6.5z" fill="#fda4af" stroke="#111827" stroke-width="1.5" stroke-linejoin="round"/><path d="M9.5 8l6.5 6.5" stroke="#ffffff" stroke-width="1.5"/><path d="M4 20.5h15" stroke="#111827" stroke-width="1.5" stroke-linecap="round"/></svg>`;
    return toCursorUrl(svg, 5, 19);
  }

  return interactionCursor;
}
