import { useEffect, useRef } from 'react';
import { ChevronLeft, ChevronRight, FileDown, X } from 'lucide-react';
import type { DrawElement } from '../types/draw';

/**
 * Floating bottom-center Slide Presenter HUD for stepping through Section Frames
 * (`ArrowLeft` / `ArrowRight` / `Space` / `Escape`) and exporting all frames to PDF.
 */

interface DrawSlideDeckProps {
  active: boolean;
  frames: DrawElement[];
  slideIndex: number;
  onChangeSlide: (nextIndex: number) => void;
  onExportPdf: () => void;
  onExit: () => void;
}

export function DrawSlideDeck({
  active,
  frames,
  slideIndex,
  onChangeSlide,
  onExportPdf,
  onExit,
}: DrawSlideDeckProps) {
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onExit();
      } else if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') {
        e.preventDefault();
        if (slideIndex < frames.length - 1) onChangeSlide(slideIndex + 1);
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        if (slideIndex > 0) onChangeSlide(slideIndex - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [active, frames.length, onChangeSlide, onExit, slideIndex]);

  const touchStartXRef = useRef<number | null>(null);

  if (!active || frames.length === 0) return null;

  const safeIndex = Math.max(0, Math.min(slideIndex, frames.length - 1));
  const current = frames[safeIndex];
  const slideLabel = current?.text?.trim() || current?.name?.trim() || `Slide ${safeIndex + 1}`;
  const btnCls =
    'min-w-[32px] min-h-[32px] sm:min-w-[28px] sm:min-h-[28px] w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-colors touch-manipulation';

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const startX = touchStartXRef.current;
    touchStartXRef.current = null;
    if (startX === null) return;
    const endX = e.changedTouches[0]?.clientX;
    if (typeof endX !== 'number') return;
    const dx = endX - startX;
    if (Math.abs(dx) < 40) return;
    if (dx < 0 && safeIndex < frames.length - 1) onChangeSlide(safeIndex + 1);
    else if (dx > 0 && safeIndex > 0) onChangeSlide(safeIndex - 1);
  };

  return (
    <div className="pointer-events-none absolute bottom-4 inset-x-0 z-40 flex justify-center select-none px-3">
      <div
        role="region"
        aria-label="Slide deck controls"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className="pointer-events-auto flex items-center gap-1 px-2 py-1 rounded-xl bg-[var(--bg-panel)]/92 border border-[var(--border-main)] shadow-xl backdrop-blur-md touch-pan-y"
      >
        <button
          type="button"
          disabled={safeIndex <= 0}
          onClick={() => onChangeSlide(safeIndex - 1)}
          data-lumina-tooltip="Previous slide (←)"
          aria-label="Previous slide"
          className={btnCls}
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        <div className="px-2 flex items-center gap-2 text-xs" aria-live="polite" aria-atomic="true">
          <span className="font-mono text-[11px] text-[var(--text-accent)] tabular-nums">
            {safeIndex + 1} / {frames.length}
          </span>
          <span className="max-w-[140px] sm:max-w-[180px] truncate font-medium text-[var(--text-main)]">
            {slideLabel}
          </span>
        </div>

        <button
          type="button"
          disabled={safeIndex >= frames.length - 1}
          onClick={() => onChangeSlide(safeIndex + 1)}
          data-lumina-tooltip="Next slide (→)"
          aria-label="Next slide"
          className={btnCls}
        >
          <ChevronRight className="w-4 h-4" />
        </button>

        <div className="w-px h-4 bg-[var(--border-subtle)] mx-0.5" />

        <button
          type="button"
          onClick={onExportPdf}
          data-lumina-tooltip="Export all slides to PDF"
          aria-label="Export slides to PDF"
          className="min-h-[32px] sm:min-h-[28px] h-7 px-2 rounded-lg text-[11px] font-medium text-[var(--text-main)] hover:bg-[var(--bg-hover)] inline-flex items-center gap-1 cursor-pointer transition-colors touch-manipulation"
        >
          <FileDown className="w-3.5 h-3.5 text-[var(--text-accent)]" />
          <span>PDF</span>
        </button>

        <button
          type="button"
          onClick={onExit}
          data-lumina-tooltip="Exit presentation (Esc)"
          aria-label="Exit presentation"
          className={btnCls}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
