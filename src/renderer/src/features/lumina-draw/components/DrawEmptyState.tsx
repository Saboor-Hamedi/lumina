import { ArrowUpRight, Command, Square, StickyNote } from 'lucide-react';
import type { ToolId } from '../types/draw';

/**
 * Minimal, transparent placeholder + 4 tiny quick-start chips shown on a blank canvas.
 * No overlay layer or backdrop — leaves the clean whiteboard fully visible and vanishes
 * the instant the user draws or inserts the first element.
 */
interface DrawEmptyStateProps {
  visible: boolean;
  onSelectTool: (tool: ToolId) => void;
  onOpenCommandPalette: () => void;
}

export function DrawEmptyState({
  visible,
  onSelectTool,
  onOpenCommandPalette,
}: DrawEmptyStateProps) {
  if (!visible) return null;

  const chipCls =
    'pointer-events-auto inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[var(--border-subtle)]/70 text-[10.5px] font-medium text-[var(--text-faint)] hover:text-[var(--text-main)] hover:border-[var(--border-main)] hover:bg-[var(--bg-hover)]/60 transition-colors cursor-pointer';

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 flex flex-col items-center gap-2 select-none"
    >
      <p className="text-xs font-medium text-[var(--text-faint)]/80 tracking-wide">
        Start drawing, drop a file, or pick a tool
      </p>

      <div className="flex items-center justify-center gap-1.5">
        <button type="button" onClick={() => onSelectTool('rectangle')} className={chipCls}>
          <Square className="w-2.5 h-2.5 text-[var(--text-accent)]/80" />
          <span>Shape</span>
          <kbd className="text-[9.5px] font-mono opacity-65">R</kbd>
        </button>

        <button type="button" onClick={() => onSelectTool('arrow')} className={chipCls}>
          <ArrowUpRight className="w-2.5 h-2.5 text-[var(--text-accent)]/80" />
          <span>Arrow</span>
          <kbd className="text-[9.5px] font-mono opacity-65">A</kbd>
        </button>

        <button type="button" onClick={() => onSelectTool('sticky')} className={chipCls}>
          <StickyNote className="w-2.5 h-2.5 text-[var(--text-accent)]/80" />
          <span>Sticky</span>
          <kbd className="text-[9.5px] font-mono opacity-65">N</kbd>
        </button>

        <button type="button" onClick={onOpenCommandPalette} className={chipCls}>
          <Command className="w-2.5 h-2.5 text-[var(--text-accent)]/80" />
          <span>Commands</span>
          <kbd className="text-[9.5px] font-mono opacity-65">Ctrl+K</kbd>
        </button>
      </div>
    </div>
  );
}
