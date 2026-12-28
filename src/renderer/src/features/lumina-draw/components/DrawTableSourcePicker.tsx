import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, FileText, Search, Unlink } from 'lucide-react';
import { useWorkspaceStore } from '../../../core/store/workspaceStore';
import { iterateDrawTables } from '../engine/drawTable';
import type { DrawTableSource } from '../types/draw';

interface TableOption {
  source: DrawTableSource;
  label: string;
  preview: string;
  text: string;
}

const RESULT_LIMIT = 20;

export function DrawTableSourcePicker({
  source, onSelect,
}: {
  source?: DrawTableSource;
  onSelect: (source?: DrawTableSource, text?: string) => void;
}) {
  const notes = useWorkspaceStore((state) => state.notes);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const search = useDeferredValue(query.trim().toLowerCase());
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const selected = useMemo(() => {
    if (!source) return null;
    const note = notes.find((item) => item.id === source.noteId);
    return note ? `${note.title || note.fileName || 'Untitled'} · Table ${source.index + 1}` : 'Source unavailable';
  }, [notes, source]);

  const options = useMemo<TableOption[]>(() => {
    if (!open) return [];
    const results: TableOption[] = [];
    for (const note of notes) {
      if (!note.code || note.isPartial || note.isOversized) continue;
      const label = note.title || note.fileName || 'Untitled';
      const titleMatches = !search || label.toLowerCase().includes(search);
      if (!titleMatches && !note.code.toLowerCase().includes(search)) continue;
      let index = 0;
      for (const text of iterateDrawTables(note.code)) {
        if (titleMatches || text.toLowerCase().includes(search)) {
          results.push({ source: { noteId: note.id, index }, label, text, preview: text.split('\n')[0].replace(/\t/g, ' · ') });
          if (results.length === RESULT_LIMIT) return results;
        }
        index++;
      }
    }
    return results;
  }, [notes, open, search]);

  useEffect(() => {
    if (!open) return;
    const close = (event: globalThis.PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close, true);
    return () => document.removeEventListener('pointerdown', close, true);
  }, [open]);

  function close() {
    setOpen(false);
    setQuery('');
    trigger.current?.focus();
  }

  return (
    <div ref={root} className="relative mb-3" onKeyDown={(event) => {
      if (open && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
    }}>
      <button ref={trigger} type="button" onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-2 border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-1.5 text-left text-xs text-[var(--text-main)]">
        <FileText size={15} className="shrink-0 text-[var(--text-accent)]" />
        <span className="min-w-0 flex-1 truncate">{selected || 'Link a table from a note'}</span>
        <ChevronDown size={14} />
      </button>
      {open && (
        <div className="absolute left-0 right-0 top-full z-30 mt-1 border border-[var(--border-main)] bg-[var(--bg-panel)] p-2 shadow-lg">
          <div className="flex items-center gap-2 border border-[var(--border-subtle)] px-2">
            <Search size={15} className="text-[var(--text-faint)]" />
            <input autoFocus value={query} onChange={(event) => setQuery(event.target.value)}
              placeholder="Search notes and tables" aria-label="Search notes and tables"
              className="min-w-0 flex-1 bg-transparent py-2 text-sm text-[var(--text-main)] outline-none" />
          </div>
          <div className="max-h-60 overflow-y-auto pt-1">
            {source && <button type="button" onClick={() => { onSelect(); close(); }}
              className="flex w-full items-center gap-2 px-2 py-1.5 text-left text-xs hover:bg-[var(--bg-hover)]">
              <Unlink size={14} /> Make independent
            </button>}
            {options.map((option) => {
              const active = source?.noteId === option.source.noteId && source.index === option.source.index;
              return <button key={JSON.stringify(option.source)} type="button"
                onClick={() => { onSelect(option.source, option.text); close(); }}
                className="flex w-full items-center gap-2 px-2 py-1.5 text-left hover:bg-[var(--bg-hover)]">
                <FileText size={16} className="shrink-0 text-[var(--text-accent)]" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-semibold text-[var(--text-main)]">{option.label} · Table {option.source.index + 1}</span>
                  <span className="block truncate text-[11px] text-[var(--text-faint)]">{option.preview}</span>
                </span>
                {active && <Check size={14} />}
              </button>;
            })}
            {!options.length && <p className="px-2 py-3 text-xs text-[var(--text-faint)]">No matching tables.</p>}
          </div>
          <div className="border-t border-[var(--border-subtle)] px-2 pt-2 text-[10px] text-[var(--text-faint)]">Showing up to 20 tables. Search to find more.</div>
        </div>
      )}
    </div>
  );
}
