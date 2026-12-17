import { ArrowUpRight, Command, Square, StickyNote } from 'lucide-react';
import type { ToolId } from '../types/draw';

/**
 * Subtle, non-blocking quick-start hint shown only when a Lumina Canvas is completely empty.
 * Vanishes the moment the first element is drawn or inserted.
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
    'pointer-events-auto inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--bg-panel)]/85 border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-main)] hover:border-[var(--border-main)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer backdrop-blur-sm shadow-sm';

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center select-none px-4"
    >
      <div className="flex flex-wrap items-center justify-center gap-1.5">
        <button type="button" onClick={() => onSelectTool('rectangle')} className={chipCls}>
          <Square className="w-3 h-3 text-[var(--text-accent)]" />
          <span>Shape</span>
          <kbd className="ml-0.5 text-[10px] font-mono text-[var(--text-faint)]">R</kbd>
        </button>

        <button type="button" onClick={() => onSelectTool('arrow')} className={chipCls}>
          <ArrowUpRight className="w-3 h-3 text-[var(--text-accent)]" />
          <span>Arrow</span>
          <kbd className="ml-0.5 text-[10px] font-mono text-[var(--text-faint)]">A</kbd>
        </button>

        <button type="button" onClick={() => onSelectTool('sticky')} className={chipCls}>
          <StickyNote className="w-3 h-3 text-[var(--text-accent)]" />
          <span>Sticky</span>
          <kbd className="ml-0.5 text-[10px] font-mono text-[var(--text-faint)]">N</kbd>
        </button>

        <button type="button" onClick={onOpenCommandPalette} className={chipCls}>
          <Command className="w-3 h-3 text-[var(--text-accent)]" />
          <span>Commands</span>
          <kbd className="ml-0.5 text-[10px] font-mono text-[var(--text-faint)]">Ctrl+K</kbd>
        </button>
      </div>

      <p className="mt-2.5 text-[11px] text-[var(--text-faint)] tracking-wide">
        Drag to draw · Drop image or <span className="font-mono">.excalidraw</span> · Click any shape port to quick-connect
      </p>
    </div>
  );
}
