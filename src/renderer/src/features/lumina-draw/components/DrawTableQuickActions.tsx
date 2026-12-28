import { Pencil, Plus, Rows3, Columns3 } from 'lucide-react';
import { getTableSizes } from '../engine/drawTable';
import type { DrawElement, Point } from '../types/draw';

export function DrawTableQuickActions({ element, position, onUpdate, onEdit }: {
  element: DrawElement;
  position: Point;
  onUpdate: (update: (el: DrawElement) => DrawElement) => void;
  onEdit: () => void;
}) {
  function add(axis: 'row' | 'column') {
    onUpdate((el) => {
      const raw = (el.text ?? '').split('\n').map((line) => line.split('\t'));
      const columns = raw.reduce((n, line) => Math.max(n, line.length), 1);
      const rows = raw.map((line) => Array.from({ length: columns }, (_, i) => line[i] ?? ''));
      if (axis === 'row') {
        const sizes = getTableSizes(rows.length, el.tableRowHeights);
        rows.push(Array(columns).fill(''));
        return { ...el, text: rows.map((line) => line.join('\t')).join('\n'), tableSource: undefined,
          height: el.height * (rows.length / (rows.length - 1)),
          tableRowHeights: [...sizes, 1 / (rows.length - 1)], updatedAt: Date.now() };
      }
      const sizes = getTableSizes(columns, el.tableColumnWidths);
      rows.forEach((line) => line.push(''));
      return { ...el, text: rows.map((line) => line.join('\t')).join('\n'), tableSource: undefined,
        width: el.width * ((columns + 1) / columns),
        tableColumnWidths: [...sizes, 1 / columns], updatedAt: Date.now() };
    });
  }
  const button = 'flex items-center gap-1 px-1.5 py-1 text-xs font-medium text-[var(--text-main)] hover:bg-[var(--bg-hover)]';
  return (
    <div className="absolute z-20 flex items-center gap-0.5 border border-[var(--border-main)] bg-[var(--bg-panel)] p-0.5 shadow-md"
      style={{ left: position.x, top: position.y - 8, transform: 'translateY(-100%)' }}
      onPointerDown={(e) => e.stopPropagation()}>
      <button type="button" className={button} onClick={onEdit}><Pencil size={13} />Edit cells</button>
      <button type="button" className={button} onClick={() => add('row')}><Plus size={12} /><Rows3 size={14} />Row</button>
      <button type="button" className={button} onClick={() => add('column')}><Plus size={12} /><Columns3 size={14} />Column</button>
    </div>
  );
}
