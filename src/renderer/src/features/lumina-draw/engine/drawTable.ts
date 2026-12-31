import { getFontCss } from '../constants/defaults';
import { parseMarkdownTableText, splitRowCells } from '../../table/data/tableModel';
import type { DrawElement } from '../types/draw';

export interface DrawTableCell {
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  header: boolean;
}

export function getTableSizes(count: number, sizes?: number[]): number[] {
  if (sizes?.length === count && sizes.every((size) => Number.isFinite(size) && size > 0)) {
    const total = sizes.reduce((sum, size) => sum + size, 0);
    return sizes.map((size) => size / total);
  }
  return Array.from({ length: count }, () => 1 / count);
}

/** Convert a pasted Markdown table to the same format used by spreadsheet paste. */
export function parsePastedDrawTable(value: string): string | null {
  const lines = value.trim().split(/\r?\n/);
  if (lines.length < 2 || !lines[0].includes('|')) return null;
  const delimiter = splitRowCells(lines[1]);
  if (!delimiter.length || !delimiter.every((cell) => /^:?-{3,}:?$/.test(cell))) return null;
  if (lines.some((line) => !line.includes('|'))) return null;
  const model = parseMarkdownTableText(lines.join('\n'));
  return model ? [model.header, ...model.rows].map((row) => row.join('\t')).join('\n') : null;
}

/** Extract tables in document order, ignoring fenced code blocks. */
export function* iterateDrawTables(markdown: string): Generator<string> {
  const lines = markdown.split(/\r?\n/);
  let fence = '';
  for (let i = 0; i < lines.length; i++) {
    const marker = lines[i].match(/^\s*([\x60~]{3,})/);
    if (marker) {
      if (!fence) fence = marker[1][0];
      else if (marker[1][0] === fence) fence = '';
      continue;
    }
    if (fence || i + 1 >= lines.length || !lines[i].includes('|')) continue;
    const pair = parsePastedDrawTable(lines[i] + '\n' + lines[i + 1]);
    if (pair === null) continue;
    let end = i + 2;
    while (end < lines.length && lines[end].trim() && lines[end].includes('|')) end++;
    const table = parsePastedDrawTable(lines.slice(i, end).join('\n'));
    if (table !== null) yield table;
    i = end - 1;
  }
}

export function extractDrawTables(markdown: string): string[] {
  return Array.from(iterateDrawTables(markdown));
}

/** Keep the same grid geometry for the canvas and vector exports. */
export function getDrawTableCells(el: DrawElement): DrawTableCell[] {
  const rows = (el.text ?? '').replace(/\r\n?/g, '\n').split('\n').map((row) => row.split('\t'));
  const columns = rows.reduce((count, row) => Math.max(count, row.length), 1);
  const widths = getTableSizes(columns, el.tableColumnWidths).map((size) => size * el.width);
  const heights = getTableSizes(rows.length, el.tableRowHeights).map((size) => size * el.height);
  const cells: DrawTableCell[] = [];
  let y = el.y;
  rows.forEach((row, rowIndex) => {
    let x = el.x;
    widths.forEach((width, columnIndex) => {
      cells.push({ x, y, width, height: heights[rowIndex], text: row[columnIndex] ?? '', header: rowIndex === 0 });
      x += width;
    });
    y += heights[rowIndex];
  });
  return cells;
}

export function drawTable(
  ctx: CanvasRenderingContext2D,
  el: DrawElement,
  stroke: string,
  fill: string,
  isDark: boolean,
  hideText: boolean
) {
  const fontSize = Math.max(1, el.fontSize);
  const cells = getDrawTableCells(el);
  ctx.save();
  ctx.beginPath();
  ctx.rect(el.x, el.y, el.width, el.height);
  ctx.fillStyle = fill === 'transparent' ? (isDark ? '#20242c' : '#ffffff') : fill;
  ctx.fill();
  ctx.clip();
  for (const cell of cells) {
    ctx.save();
    if (cell.header) {
      ctx.fillStyle = isDark ? 'rgba(96,165,250,0.19)' : 'rgba(59,130,246,0.11)';
      ctx.fillRect(cell.x, cell.y, cell.width, cell.height);
    }
    if (el.strokeWidth > 0 && el.strokeColor !== 'transparent') {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = Math.min(0.65, el.strokeWidth);
      ctx.globalAlpha *= 0.24;
      ctx.beginPath();
      if (cell.x > el.x + 0.01) { ctx.moveTo(cell.x, cell.y); ctx.lineTo(cell.x, cell.y + cell.height); }
      if (cell.y > el.y + 0.01) { ctx.moveTo(cell.x, cell.y); ctx.lineTo(cell.x + cell.width, cell.y); }
      ctx.stroke();
      ctx.globalAlpha /= 0.24;
    }
    if (!hideText && cell.text && cell.width > 8 && cell.height > 4) {
      ctx.beginPath();
      ctx.rect(cell.x + 4, cell.y + 2, cell.width - 8, cell.height - 4);
      ctx.clip();
      ctx.font = getFontCss(el.fontFamily, fontSize, cell.header ? 600 : 400);
      ctx.fillStyle = el.textColor || stroke;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(cell.text, cell.x + 8, cell.y + cell.height / 2);
    }
    ctx.restore();
  }
  ctx.restore();
  if (el.strokeWidth > 0 && el.strokeColor !== 'transparent') {
    ctx.save();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = Math.min(0.8, el.strokeWidth);
    ctx.beginPath();
    ctx.rect(el.x, el.y, el.width, el.height);
    ctx.stroke();
    ctx.restore();
  }
}
