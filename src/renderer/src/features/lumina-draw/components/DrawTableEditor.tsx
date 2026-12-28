import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { Check, Eraser, Redo2, Undo2 } from 'lucide-react';
import { getTableSizes, parsePastedDrawTable } from '../engine/drawTable';
import type { DrawElement, DrawTableSource, Point } from '../types/draw';
import { DrawTableSourcePicker } from './DrawTableSourcePicker';

interface Props {
  element: DrawElement;
  draft: string;
  position: Point;
  zoom: number;
  onChange: (text: string) => void;
  onCommit: () => void;
  onLink?: (source?: DrawTableSource, text?: string) => void;
  onResize?: (layout: Pick<DrawElement, 'tableColumnWidths' | 'tableRowHeights'>) => void;
  onResizeEnd?: () => void;
  onUpdate?: (patch: Partial<DrawElement>) => void;
  onHistory?: (direction: 'undo' | 'redo') => void;
  canUndo?: boolean;
  canRedo?: boolean;
}

function DirectionIcon({ direction, action }: { direction: 'across' | 'down'; action: 'add' | 'remove' }) {
  return (
    <svg viewBox="0 0 20 18" width="18" height="16" className="inline mr-1" aria-hidden="true">
      <rect x="1" y="2" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1" />
      <rect x={direction === 'down' ? 5.3 : 1} y={direction === 'across' ? 6.3 : 2}
        width={direction === 'down' ? 4.4 : 13} height={direction === 'across' ? 4.4 : 13}
        fill="currentColor" opacity=".3" />
      <path d="M5.3 2v13M9.7 2v13M1 6.3h13M1 10.7h13" stroke="currentColor" strokeWidth=".8" />
      <path d={action === 'add' ? 'M15 5h4M17 3v4' : 'M15 5h4'} stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

export function DrawTableEditor({ element, draft, position, zoom, onChange, onCommit, onLink, onResize, onResizeEnd, onUpdate, onHistory, canUndo, canRedo }: Props) {
  const rawRows = draft.replace(/\r\n?/g, '\n').split('\n').map((row) => row.split('\t'));
  const columns = rawRows.reduce((count, row) => Math.max(count, row.length), 1);
  const rows = rawRows.map((row) => Array.from({ length: columns }, (_, col) => row[col] ?? ''));
  const widths = getTableSizes(columns, element.tableColumnWidths);
  const heights = getTableSizes(rows.length, element.tableRowHeights);
  const [selected, setSelected] = useState({ row: 0, col: 0 });
  const [selectionMode, setSelectionMode] = useState<'cell' | 'row' | 'column'>('cell');
  const gridRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [panelSize, setPanelSize] = useState({ width: 260, height: 180, parentWidth: Infinity, parentHeight: Infinity });
  useLayoutEffect(() => {
    const panel = panelRef.current;
    const parent = panel?.offsetParent as HTMLElement | null;
    if (!panel || !parent) return;
    const measure = () => setPanelSize({
      width: panel.offsetWidth, height: panel.offsetHeight,
      parentWidth: parent.clientWidth, parentHeight: parent.clientHeight,
    });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(panel);
    observer.observe(parent);
    return () => observer.disconnect();
  }, []);
  const drag = useRef<{ axis: 'column' | 'row'; index: number; start: number; extent: number; sizes: number[] } | null>(null);
  const row = Math.min(selected.row, rows.length - 1);
  const col = Math.min(selected.col, columns - 1);
  const emit = (next: string[][]) => onChange(next.map((line) => line.join('\t')).join('\n'));

  function changeCell(r: number, c: number, value: string) {
    const next = rows.map((line) => line.slice());
    next[r][c] = value.replace(/[\t\r\n]/g, ' ');
    emit(next);
  }

  function insert(axis: 'column' | 'row') {
    const next = rows.map((line) => line.slice());
    const layout: Partial<DrawElement> = {};
    if (axis === 'column') {
      next.forEach((line) => line.splice(col + 1, 0, ''));
      const sizes = widths.slice();
      sizes.splice(col + 1, 0, sizes[col] / 2);
      sizes[col] /= 2;
      layout.tableColumnWidths = sizes;
      setSelected({ row, col: col + 1 });
    } else {
      next.splice(row + 1, 0, Array(columns).fill(''));
      const sizes = heights.slice();
      sizes.splice(row + 1, 0, sizes[row] / 2);
      sizes[row] /= 2;
      layout.tableRowHeights = sizes;
      setSelected({ row: row + 1, col });
    }
    const text = next.map((line) => line.join('\t')).join('\n');
    if (onUpdate) onUpdate({ ...layout, text, tableSource: undefined });
    else emit(next);
  }

  function remove(axis: 'column' | 'row') {
    const next = rows.map((line) => line.slice());
    const layout: Partial<DrawElement> = {};
    if (axis === 'column' && columns > 1) {
      next.forEach((line) => line.splice(col, 1));
      layout.tableColumnWidths = widths.filter((_, i) => i !== col);
      setSelected({ row, col: Math.max(0, col - 1) });
    } else if (axis === 'row' && rows.length > 1) {
      next.splice(row, 1);
      layout.tableRowHeights = heights.filter((_, i) => i !== row);
      setSelected({ row: Math.max(0, row - 1), col });
    } else return;
    const text = next.map((line) => line.join('\t')).join('\n');
    if (onUpdate) onUpdate({ ...layout, text, tableSource: undefined });
    else emit(next);
  }

  function clearSelection() {
    const next = rows.map((line, r) => line.map((value, c) =>
      (selectionMode === 'row' ? r === row : selectionMode === 'column' ? c === col : r === row && c === col) ? '' : value
    ));
    emit(next);
  }

  function startResize(event: PointerEvent<HTMLDivElement>, axis: 'column' | 'row', index: number) {
    event.preventDefault();
    event.stopPropagation();
    const rect = gridRef.current?.getBoundingClientRect();
    if (!rect) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      axis, index, start: axis === 'column' ? event.clientX : event.clientY,
      extent: axis === 'column' ? rect.width : rect.height,
      sizes: (axis === 'column' ? widths : heights).slice(),
    };
  }

  function moveResize(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current;
    if (!current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const delta = ((current.axis === 'column' ? event.clientX : event.clientY) - current.start) / Math.max(1, current.extent);
    const sizes = current.sizes.slice();
    const total = sizes[current.index] + sizes[current.index + 1];
    const min = Math.min(total / 3, (current.axis === 'column' ? 36 : 24) / Math.max(1, current.extent));
    sizes[current.index] = Math.max(min, Math.min(total - min, sizes[current.index] + delta));
    sizes[current.index + 1] = total - sizes[current.index];
    onResize?.(current.axis === 'column' ? { tableColumnWidths: sizes } : { tableRowHeights: sizes });
  }

  const button = 'px-2 py-1 text-xs font-medium text-[var(--text-main)] hover:bg-[var(--bg-hover)] disabled:opacity-35 disabled:cursor-not-allowed';
  return (
    <div ref={panelRef}
      className="absolute z-30 border border-[var(--border-main)] bg-[var(--bg-panel)] p-2 shadow-lg"
      style={{
        left: Math.max(4, Math.min(position.x, panelSize.parentWidth - panelSize.width - 4)),
        top: Math.max(4, Math.min(position.y, panelSize.parentHeight - panelSize.height - 4)),
        width: Math.max(260, Math.min(560, element.width * zoom + 24)),
        maxWidth: 'calc(100% - 8px)', maxHeight: 'calc(100% - 8px)', overflowY: 'auto',
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if ((e.target as HTMLElement).getAttribute('aria-label') === 'Search notes and tables') return;
        if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'z' || e.key.toLowerCase() === 'y')) {
          e.preventDefault();
          onHistory?.(e.key.toLowerCase() === 'y' || e.shiftKey ? 'redo' : 'undo');
          return;
        }
        if (e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && e.key === 'Enter')) { e.preventDefault(); onCommit(); }
      }}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onCommit(); }}
    >
      <div className="mb-2 flex items-center justify-between">
        <div className="text-sm font-semibold text-[var(--text-main)]">Edit table</div>
        <div className="flex items-center gap-1">
          <button type="button" className={button} disabled={!canUndo} onClick={() => onHistory?.('undo')} title="Undo (Ctrl+Z)"><Undo2 size={14} /></button>
          <button type="button" className={button} disabled={!canRedo} onClick={() => onHistory?.('redo')} title="Redo (Ctrl+Shift+Z)"><Redo2 size={14} /></button>
          <button type="button" className={button} onClick={onCommit}><Check size={14} className="inline mr-1" />Done</button>
        </div>
      </div>
      {onLink && <details className="mb-1 text-xs text-[var(--text-muted)]">
        <summary className="cursor-pointer py-1">Link to a note</summary>
        <DrawTableSourcePicker source={element.tableSource} onSelect={onLink} />
      </details>}
      {element.tableSource && <div className="mb-2 text-[11px] text-[var(--text-faint)]">Synced from the note. Editing a cell makes this table independent.</div>}
      <div className="max-h-80 overflow-auto border border-[var(--border-subtle)]">
        <div className="flex border-b border-[var(--border-subtle)] bg-[var(--bg-card)]" style={{ minWidth: columns * 48 + 28 }}>
          <div className="w-7 shrink-0 border-r border-[var(--border-subtle)]" />
          {widths.map((width, c) => (
            <button key={c} type="button" aria-label={`Select column ${c + 1}`}
              onClick={() => { setSelected({ row, col: c }); setSelectionMode('column'); }}
              className={`min-w-0 border-r border-[var(--border-subtle)] py-1 text-[10px] font-medium hover:bg-[var(--bg-hover)] ${selectionMode === 'column' && col === c ? 'bg-[var(--text-accent)] text-white' : 'text-[var(--text-muted)]'}`}
              style={{ flex: `${width} 1 0` }}>{c + 1}</button>
          ))}
        </div>
        <div className="flex" style={{ minWidth: columns * 48 + 28 }}>
        <div className="flex w-7 shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-card)]">
          {heights.map((height, r) => (
            <button key={r} type="button" aria-label={`Select row ${r + 1}`}
              onClick={() => { setSelected({ row: r, col }); setSelectionMode('row'); }}
              className={`min-h-0 border-b border-[var(--border-subtle)] text-[10px] hover:bg-[var(--bg-hover)] ${selectionMode === 'row' && row === r ? 'bg-[var(--text-accent)] text-white' : 'text-[var(--text-muted)]'}`}
              style={{ flex: `${height} 1 0` }}>{r + 1}</button>
          ))}
        </div>
        <div ref={gridRef} className="relative grid min-w-0" style={{
          flex: '1 1 0',
          gridTemplateColumns: widths.map((w) => `${w}fr`).join(' '),
          gridTemplateRows: heights.map((h) => `${h}fr`).join(' '),
          height: Math.max(rows.length * 26, Math.min(320, element.height * zoom)),
        }}>
          {rows.map((line, r) => line.map((value, c) => (
            <input
              key={`${r}:${c}`}
              autoFocus={r === 0 && c === 0}
              aria-label={`Row ${r + 1}, column ${c + 1}`}
              value={value}
              onFocus={() => { setSelected({ row: r, col: c }); setSelectionMode('cell'); }}
              onChange={(e) => changeCell(r, c, e.target.value)}
              onPaste={(e) => {
                const plain = e.clipboardData.getData('text/plain');
                const pasted = parsePastedDrawTable(plain) ?? plain.replace(/\r\n?/g, '\n').replace(/\n$/, '');
                if (!/[\t\n]/.test(pasted)) return;
                e.preventDefault();
                const data = pasted.split('\n').map((line) => line.split('\t'));
                const count = Math.max(columns, ...data.map((line) => c + line.length));
                const next = Array.from({ length: Math.max(rows.length, r + data.length) }, (_, ri) =>
                  Array.from({ length: count }, (_, ci) => rows[ri]?.[ci] ?? ''));
                data.forEach((line, ri) => line.forEach((text, ci) => { next[r + ri][c + ci] = text; }));
                emit(next);
              }}
              className={`min-w-0 border-b border-r border-[var(--border-subtle)] px-1.5 py-1 text-xs text-[var(--text-main)] outline-none focus:ring-1 focus:ring-inset focus:ring-[var(--text-accent)] ${r === 0 ? 'bg-[var(--bg-card)] font-semibold' : 'bg-[var(--bg-main)]'} ${(selectionMode === 'row' && r === row) || (selectionMode === 'column' && c === col) ? 'bg-[var(--text-accent)]/15' : ''} ${selectionMode === 'cell' && r === row && c === col ? 'ring-1 ring-inset ring-[var(--text-accent)]' : ''}`}
            />
          )))}
          {widths.slice(0, -1).map((_, i) => (
            <div key={`resize-col-${i}`} title="Drag to resize columns" className="absolute top-0 bottom-0 z-10 w-2 -translate-x-1 cursor-col-resize touch-none hover:bg-[var(--text-accent)]/40"
              style={{ left: `${widths.slice(0, i + 1).reduce((a, b) => a + b, 0) * 100}%` }}
              onPointerDown={(e) => startResize(e, 'column', i)} onPointerMove={moveResize}
              onPointerUp={() => { drag.current = null; onResizeEnd?.(); }} onPointerCancel={() => { drag.current = null; onResizeEnd?.(); }} />
          ))}
          {heights.slice(0, -1).map((_, i) => (
            <div key={`resize-row-${i}`} title="Drag to resize rows" className="absolute left-0 right-0 z-10 h-2 -translate-y-1 cursor-row-resize touch-none hover:bg-[var(--text-accent)]/40"
              style={{ top: `${heights.slice(0, i + 1).reduce((a, b) => a + b, 0) * 100}%` }}
              onPointerDown={(e) => startResize(e, 'row', i)} onPointerMove={moveResize}
              onPointerUp={() => { drag.current = null; onResizeEnd?.(); }} onPointerCancel={() => { drag.current = null; onResizeEnd?.(); }} />
          ))}
        </div>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1">
        <button type="button" className={button} onClick={() => insert('row')}><DirectionIcon direction="across" action="add" />Add below</button>
        <button type="button" className={button} onClick={() => insert('column')}><DirectionIcon direction="down" action="add" />Add to right</button>
        <button type="button" className={button} disabled={rows.length <= 1 || selectionMode === 'column'} onClick={() => remove('row')} title="Remove the selected line across"><DirectionIcon direction="across" action="remove" />Remove across</button>
        <button type="button" className={button} disabled={columns <= 1 || selectionMode === 'row'} onClick={() => remove('column')} title="Remove the selected line down"><DirectionIcon direction="down" action="remove" />Remove down</button>
        <button type="button" className={button} onClick={clearSelection}><Eraser size={13} className="inline mr-1" />Clear selection</button>
      </div>
      <div className="mt-1 text-[11px] text-[var(--text-muted)]">Select a number at the top or left to change the whole line. Drag a divider to resize.</div>
    </div>
  );
}
