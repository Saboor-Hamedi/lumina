import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { marked } from 'marked';
import { BookOpen, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, ExternalLink, FileText, GripHorizontal, X } from 'lucide-react';
import { useWorkspaceStore } from '../../../core/store/workspaceStore';
import { getCachedPdfUrl, resolvePdfBlobUrl } from '../engine/pdfCanvasCard';
import type { CardinalSide } from '../engine/quickConnect';
import type { Camera, DrawElement } from '../types/draw';

/**
 * Ultra-lightweight live scrollable overlays for PDFs and full Markdown Notes on Lumina Canvas.
 *
 * Performance:
 * - Dragging and resizing mutate the card's DOM `transform` / `width` / `height` directly
 *   (zero React re-renders or canvas redraws per pointer frame) and commit once on `pointerup`.
 * - Notes render via lightweight cached `marked` HTML — zero CodeMirror instances per card.
 * - `contain: layout style paint` isolates repaints so panning/drawing stays smooth.
 */

interface DrawPdfOverlaysProps {
  elements: DrawElement[];
  camera: Camera;
  onUpdateElement: (id: string, patch: Partial<DrawElement>) => void;
  onRemoveElement: (id: string) => void;
  onQuickConnect?: (source: DrawElement, side: CardinalSide, dropScenePoint?: { x: number; y: number }) => void;
}

const NOTE_HTML_CACHE = new Map<string, string>();
const MAX_NOTE_CACHE = 40;

function renderSafeMarkdown(raw: string, cacheKey: string): string {
  const hit = NOTE_HTML_CACHE.get(cacheKey);
  if (hit) return hit;

  const stripped = raw.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n+|$)/, '');
  let html = '';
  try {
    html = String(marked.parse(stripped, { gfm: true, breaks: false }));
  } catch {
    html = `<p>${stripped.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`;
  }
  const safe = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  if (NOTE_HTML_CACHE.size >= MAX_NOTE_CACHE) {
    const oldest = NOTE_HTML_CACHE.keys().next().value;
    if (oldest) NOTE_HTML_CACHE.delete(oldest);
  }
  NOTE_HTML_CACHE.set(cacheKey, safe);
  return safe;
}

const EmbeddedNoteBody: React.FC<{ noteId: string; fallbackText: string }> = memo(
  ({ noteId, fallbackText }) => {
    const note = useWorkspaceStore((s) => (s.notes || []).find((n: any) => n.id === noteId));
    const raw = (note as any)?.code || (note as any)?.content || fallbackText || '';
    const cacheKey = `${noteId}:${(note as any)?.timestamp || 0}:${raw.length}`;

    const html = useMemo(() => renderSafeMarkdown(raw, cacheKey), [raw, cacheKey]);

    return (
      <div
        className="w-full h-full overflow-y-auto px-3.5 py-2.5 text-[12.5px] leading-[1.6] text-[var(--text-main)] select-text cursor-text [&>h1]:text-[15px] [&>h1]:font-bold [&>h1]:mb-2 [&>h2]:text-[13.5px] [&>h2]:font-semibold [&>h2]:mt-3 [&>h2]:mb-1.5 [&>h3]:text-[12.5px] [&>h3]:font-semibold [&>h3]:mt-2.5 [&>h3]:mb-1 [&>p]:mb-2 [&>ul]:list-disc [&>ul]:pl-4 [&>ul]:mb-2 [&>ol]:list-decimal [&>ol]:pl-4 [&>ol]:mb-2 [&>blockquote]:border-l-2 [&>blockquote]:border-[var(--text-accent)] [&>blockquote]:pl-2.5 [&>blockquote]:opacity-80 [&>blockquote]:my-2 [&>pre]:p-2 [&>pre]:rounded [&>pre]:bg-[var(--bg-panel)] [&>pre]:overflow-x-auto [&>pre]:text-[11px] [&>pre]:mb-2 [&_code]:font-mono [&_code]:text-[11.5px] [&_code]:text-[var(--text-accent)] [&_table]:w-full [&_table]:border-collapse [&_table]:text-[11px] [&_table]:my-2 [&_th]:border [&_th]:border-[var(--border-subtle)] [&_th]:px-1.5 [&_th]:py-1 [&_th]:bg-[var(--bg-panel)] [&_td]:border [&_td]:border-[var(--border-subtle)] [&_td]:px-1.5 [&_td]:py-1 [&_img]:max-w-full [&_img]:rounded"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  }
);
EmbeddedNoteBody.displayName = 'EmbeddedNoteBody';

const EmbeddedDocCard: React.FC<{
  el: DrawElement;
  camera: Camera;
  onUpdate: (patch: Partial<DrawElement>) => void;
  onRemove: () => void;
  onQuickConnect?: (side: CardinalSide, dropScenePoint?: { x: number; y: number }) => void;
}> = memo(({ el, camera, onUpdate, onRemove, onQuickConnect }) => {
  const isPdf = Boolean(el.pdfPath);
  const cardRef = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState<string | null>(() =>
    isPdf ? getCachedPdfUrl(el.id, el.pdfPath) : null
  );
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!isPdf) return;
    let alive = true;
    const hit = getCachedPdfUrl(el.id, el.pdfPath);
    if (hit) {
      setUrl(hit);
      setFailed(false);
      return;
    }
    void resolvePdfBlobUrl(el.id, el.pdfPath).then((resolved) => {
      if (!alive) return;
      if (resolved) {
        setUrl(resolved);
        setFailed(false);
      } else {
        setFailed(true);
      }
    });
    return () => {
      alive = false;
    };
  }, [el.id, el.pdfPath, isPdf]);

  // Direct DOM transform during drag -> zero React re-renders per frame, commit once on pointerup
  const startDrag = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const card = cardRef.current;
    if (!card) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const origX = el.x;
    const origY = el.y;
    const zoom = camera.zoom || 1;
    let nextX = origX;
    let nextY = origY;
    card.style.willChange = 'transform';

    const onMove = (mv: PointerEvent) => {
      nextX = Math.round(origX + (mv.clientX - startX) / zoom);
      nextY = Math.round(origY + (mv.clientY - startY) / zoom);
      card.style.left = `${nextX * zoom + camera.x}px`;
      card.style.top = `${nextY * zoom + camera.y}px`;
    };
    const onUp = () => {
      card.style.willChange = 'auto';
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (nextX !== origX || nextY !== origY) {
        onUpdate({ x: nextX, y: nextY });
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Direct DOM width/height during resize -> zero React re-renders per frame, commit once on pointerup
  const startResize = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const card = cardRef.current;
    if (!card) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const origW = Math.max(220, el.width);
    const origH = Math.max(200, el.height);
    const zoom = camera.zoom || 1;
    let nextW = origW;
    let nextH = origH;

    const onMove = (mv: PointerEvent) => {
      nextW = Math.max(220, Math.round(origW + (mv.clientX - startX) / zoom));
      nextH = Math.max(200, Math.round(origH + (mv.clientY - startY) / zoom));
      card.style.width = `${nextW * zoom}px`;
      card.style.height = `${nextH * zoom}px`;
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (nextW !== origW || nextH !== origH) {
        onUpdate({ width: nextW, height: nextH });
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const openInTab = () => {
    const notes = useWorkspaceStore.getState().notes || [];
    if (el.noteRefId) {
      const found = notes.find((n: any) => n.id === el.noteRefId);
      if (found) {
        useWorkspaceStore.getState().setSelectedNote(found);
        return;
      }
    }
    const target = (el.pdfPath || el.cardTitle || '').toLowerCase();
    const match = notes.find((n: any) => {
      const fn = String(n.fileName || '').toLowerCase();
      const title = String(n.title || '').toLowerCase();
      const rel = String(
        n.relativePath || (n.folderId ? `${n.folderId}/${n.fileName}` : n.fileName) || ''
      ).toLowerCase();
      return (
        n.type === 'pdf' &&
        (rel === target || fn === target || title === target || target.endsWith(fn))
      );
    });
    if (match) useWorkspaceStore.getState().setSelectedNote(match);
  };

  const startQuickConnect = (side: CardinalSide) => (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    if (!onQuickConnect) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const host = cardRef.current?.closest('.lumina-draw-root') as HTMLElement | null;

    const onUp = (up: PointerEvent) => {
      window.removeEventListener('pointerup', onUp);
      const moved = Math.hypot(up.clientX - startX, up.clientY - startY);
      if (moved >= 10 && host) {
        const r = host.getBoundingClientRect();
        const zoom = camera.zoom || 1;
        onQuickConnect(side, {
          x: (up.clientX - r.left - camera.x) / zoom,
          y: (up.clientY - r.top - camera.y) / zoom,
        });
      } else {
        onQuickConnect(side);
      }
    };
    window.addEventListener('pointerup', onUp);
  };

  const zoom = camera.zoom || 1;
  const left = el.x * zoom + camera.x;
  const top = el.y * zoom + camera.y;
  const w = Math.max(220, el.width) * zoom;
  const h = Math.max(200, el.height) * zoom;

  const arrowBtnBase =
    'opacity-0 group-hover/doc:opacity-100 focus-visible:opacity-100 absolute w-5 h-5 rounded-full flex items-center justify-center bg-[var(--bg-panel)] border border-[var(--text-accent)]/60 text-[var(--text-accent)] hover:bg-[var(--text-accent)] hover:text-white shadow-sm transition-all cursor-crosshair touch-none z-20';

  return (
    <div
      ref={cardRef}
      style={{
        position: 'absolute',
        left,
        top,
        width: w,
        height: h,
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      className="group/doc pointer-events-auto flex flex-col rounded-lg border border-[var(--border-main)] bg-[var(--bg-panel)] shadow-lg"
    >
      {onQuickConnect && (
        <>
          <button type="button" onPointerDown={startQuickConnect('n')} aria-label="Connect top" title="Click to add linked node or drag to connect" className={`${arrowBtnBase} -top-6 left-1/2 -translate-x-1/2`}><ChevronUp className="w-3.5 h-3.5" /></button>
          <button type="button" onPointerDown={startQuickConnect('e')} aria-label="Connect right" title="Click to add linked node or drag to connect" className={`${arrowBtnBase} top-1/2 -right-6 -translate-y-1/2`}><ChevronRight className="w-3.5 h-3.5" /></button>
          <button type="button" onPointerDown={startQuickConnect('s')} aria-label="Connect bottom" title="Click to add linked node or drag to connect" className={`${arrowBtnBase} -bottom-6 left-1/2 -translate-x-1/2`}><ChevronDown className="w-3.5 h-3.5" /></button>
          <button type="button" onPointerDown={startQuickConnect('w')} aria-label="Connect left" title="Click to add linked node or drag to connect" className={`${arrowBtnBase} top-1/2 -left-6 -translate-y-1/2`}><ChevronLeft className="w-3.5 h-3.5" /></button>
        </>
      )}
      <div
        onPointerDown={startDrag}
        title="Drag to move"
        className="h-7 shrink-0 px-2 flex items-center justify-between gap-2 rounded-t-lg bg-[var(--bg-panel)] border-b border-[var(--border-subtle)] cursor-grab active:cursor-grabbing select-none touch-none"
      >
        <div className="flex items-center gap-1.5 min-w-0 text-[11px] font-medium text-[var(--text-main)]">
          <GripHorizontal className="w-3.5 h-3.5 text-[var(--text-faint)] shrink-0" />
          {isPdf ? (
            <FileText className="w-3.5 h-3.5 text-[var(--text-accent)] shrink-0" />
          ) : (
            <BookOpen className="w-3.5 h-3.5 text-[var(--text-accent)] shrink-0" />
          )}
          <span className="truncate">{el.cardTitle || el.name || (isPdf ? 'PDF' : 'Note')}</span>
        </div>
        <div
          className="flex items-center gap-0.5 shrink-0"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={openInTab}
            data-lumina-tooltip={isPdf ? 'Open PDF in tab' : 'Open note in tab'}
            aria-label={isPdf ? 'Open PDF in tab' : 'Open note in tab'}
            className="w-5 h-5 rounded flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-accent)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <ExternalLink className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={onRemove}
            data-lumina-tooltip="Remove from canvas"
            aria-label="Remove from canvas"
            className="w-5 h-5 rounded flex items-center justify-center text-[var(--text-muted)] hover:text-rose-500 hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      </div>

      <div className="relative flex-1 min-h-0 rounded-b-lg overflow-hidden bg-[var(--bg-editor)]">
        {isPdf ? (
          url ? (
            <iframe
              src={url}
              title={el.cardTitle || 'PDF preview'}
              loading="lazy"
              className="w-full h-full border-0 bg-white"
            />
          ) : failed ? (
            <div className="w-full h-full flex items-center justify-center p-4 text-center text-xs text-[var(--text-muted)]">
              Could not load PDF preview. Click Open to view in a tab.
            </div>
          ) : (
            <div className="w-full h-full flex items-center justify-center text-xs text-[var(--text-faint)]">
              Loading PDF…
            </div>
          )
        ) : (
          <EmbeddedNoteBody noteId={el.noteRefId || ''} fallbackText={el.text || ''} />
        )}
        <div
          onPointerDown={startResize}
          title="Drag to resize"
          className="absolute right-0 bottom-0 w-4 h-4 cursor-nwse-resize touch-none"
          style={{
            background:
              'linear-gradient(135deg, transparent 50%, color-mix(in srgb, var(--text-accent) 60%, transparent) 50%)',
          }}
        />
      </div>
    </div>
  );
});
EmbeddedDocCard.displayName = 'EmbeddedDocCard';

export function DrawPdfOverlays({
  elements,
  camera,
  onUpdateElement,
  onRemoveElement,
  onQuickConnect,
}: DrawPdfOverlaysProps) {
  const embedded = elements.filter(
    (el) => !el.isHidden && (Boolean(el.pdfPath) || Boolean(el.noteRefId))
  );
  if (embedded.length === 0) return null;

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden z-10">
      {embedded.map((el) => (
        <EmbeddedDocCard
          key={el.id}
          el={el}
          camera={camera}
          onUpdate={(patch) => onUpdateElement(el.id, patch)}
          onRemove={() => onRemoveElement(el.id)}
          onQuickConnect={onQuickConnect ? (side, pt) => onQuickConnect(el, side, pt) : undefined}
        />
      ))}
    </div>
  );
}
