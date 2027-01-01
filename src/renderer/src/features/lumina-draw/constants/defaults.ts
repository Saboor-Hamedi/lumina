import type { ResearchCardKind, StyleConfig, ToolId } from '../types/draw';

export const GRID_SIZE = 20;
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 5;
export const DEFAULT_INK_LIGHT = '#181b20';
export const DEFAULT_INK_DARK = '#eceff4';

export interface ToolMeta {
  id: ToolId;
  label: string;
  shortcut: string;
  numericKey?: string;
  group: 'nav' | 'shape' | 'lumina' | 'draw';
}

export const TOOL_LIST: ToolMeta[] = [
  { id: 'hand', label: 'Hand (Pan)', shortcut: 'H', group: 'nav' },
  { id: 'select', label: 'Selection', shortcut: 'V', numericKey: '1', group: 'nav' },
  { id: 'rectangle', label: 'Rectangle', shortcut: 'R', numericKey: '2', group: 'shape' },
  { id: 'diamond', label: 'Diamond', shortcut: 'D', numericKey: '3', group: 'shape' },
  { id: 'ellipse', label: 'Ellipse', shortcut: 'O', numericKey: '4', group: 'shape' },
  { id: 'arrow', label: 'Arrow', shortcut: 'A', numericKey: '5', group: 'shape' },
  { id: 'line', label: 'Line', shortcut: 'L', numericKey: '6', group: 'shape' },
  { id: 'frame', label: 'Section Frame', shortcut: 'F', group: 'lumina' },
  { id: 'sticky', label: 'Research Note', shortcut: 'N', group: 'lumina' },
  { id: 'card', label: 'Knowledge Card', shortcut: 'C', group: 'lumina' },
  { id: 'freedraw', label: 'Draw Brush', shortcut: 'P', numericKey: '7', group: 'draw' },
  { id: 'fill', label: 'Paint Bucket', shortcut: 'B', group: 'draw' },
  { id: 'text', label: 'Text', shortcut: 'T', numericKey: '8', group: 'draw' },
  { id: 'eraser', label: 'Eraser', shortcut: 'E', numericKey: '9', group: 'draw' },
  { id: 'laser', label: 'Laser Pointer', shortcut: 'K', numericKey: '0', group: 'draw' },
];

export const STROKE_SWATCHES: { value: string; label: string }[] = [
  { value: DEFAULT_INK_LIGHT, label: 'Obsidian Ink' },
  { value: '#2563eb', label: 'Brinsharp Cobalt' },
  { value: '#0f766e', label: 'Deep Teal' },
  { value: '#d97706', label: 'Warm Amber' },
  { value: '#dc2626', label: 'Crimson' },
  { value: '#6d28d9', label: 'Indigo Violet' },
  { value: '#64748b', label: 'Cool Slate' },
];

export const FILL_SWATCHES: { value: string; label: string; kind?: 'clear' | 'tint' | 'solid' }[] = [
  { value: 'transparent', label: 'No Fill (Transparent)', kind: 'clear' },
  { value: '#ffffff', label: 'White', kind: 'solid' },
  { value: '#dbeafe', label: 'Cobalt Mist', kind: 'tint' },
  { value: '#ccfbf1', label: 'Mint Glass', kind: 'tint' },
  { value: '#fef3c7', label: 'Warm Sand', kind: 'tint' },
  { value: '#ffe4e6', label: 'Soft Rose', kind: 'tint' },
  { value: '#ede9fe', label: 'Iris Wash', kind: 'tint' },
  { value: '#2563eb', label: 'Cobalt Blue', kind: 'solid' },
  { value: '#0ea5e9', label: 'Sky Blue', kind: 'solid' },
  { value: '#059669', label: 'Emerald', kind: 'solid' },
  { value: '#d97706', label: 'Amber', kind: 'solid' },
  { value: '#e11d48', label: 'Rose Red', kind: 'solid' },
  { value: '#7c3aed', label: 'Violet', kind: 'solid' },
  { value: '#334155', label: 'Slate', kind: 'solid' },
];

export const RESEARCH_CARD_META: Record<
  ResearchCardKind,
  { label: string; accentLight: string; accentDark: string; tintLight: string; tintDark: string }
> = {
  paper: {
    label: 'Paper',
    accentLight: '#2563eb',
    accentDark: '#60a5fa',
    tintLight: '#eff6ff',
    tintDark: '#17233a',
  },
  claim: {
    label: 'Hypothesis',
    accentLight: '#6d28d9',
    accentDark: '#a78bfa',
    tintLight: '#f5f3ff',
    tintDark: '#231c3a',
  },
  query: {
    label: 'Search Query',
    accentLight: '#0f766e',
    accentDark: '#2dd4bf',
    tintLight: '#f0fdfa',
    tintDark: '#132a2c',
  },
  metric: {
    label: 'Evaluation',
    accentLight: '#b45309',
    accentDark: '#fbbf24',
    tintLight: '#fffbeb',
    tintDark: '#2f2414',
  },
  code: {
    label: 'Pipeline',
    accentLight: '#334155',
    accentDark: '#94a3b8',
    tintLight: '#f8fafc',
    tintDark: '#1b212e',
  },
};

export const DEFAULT_STYLE: StyleConfig = {
  strokeColor: DEFAULT_INK_LIGHT,
  backgroundColor: 'transparent',
  fillStyle: 'tint',
  strokeWidth: 2,
  strokeStyle: 'solid',
  roughness: 0,
  roundness: 'round',
  opacity: 100,
  fontFamily: 'sans',
  fontSize: 18,
  textAlign: 'center',
  startArrowhead: 'none',
  endArrowhead: 'arrow',
  elbowed: false,
  cardKind: 'paper',
  brushType: 'pen',
  symmetryMode: 'none',
};

/**
 * Resolve stored ink color dynamically for light or dark canvas surfaces so
 * default obsidian strokes automatically read crisply in dark mode (and vice versa).
 */
export function resolveStrokeForTheme(color: string, isDark: boolean): string {
  const normalized = color.trim().toLowerCase();
  if (isDark && (normalized === '#1e1e1e' || normalized === '#000000' || normalized === '#181b20')) {
    return DEFAULT_INK_DARK;
  }
  if (!isDark && (normalized === '#eceff4' || normalized === '#ffffff' || normalized === '#f8fafc')) {
    return DEFAULT_INK_LIGHT;
  }
  return color;
}

const DARK_FILL_MAP: Record<string, string> = {
  '#ffc9c9': '#4a2126',
  '#ffe4e6': '#441f27',
  '#b2f2bb': '#1a3f29',
  '#ccfbf1': '#143837',
  '#a5d8ff': '#193554',
  '#dbeafe': '#1a3154',
  '#ffec99': '#473915',
  '#fef3c7': '#423516',
  '#d0bfff': '#332559',
  '#ede9fe': '#2d224f',
};

export function resolveBgForTheme(color: string, isDark: boolean): string {
  if (!color || color === 'transparent') return 'transparent';
  if (!isDark) return color;
  return DARK_FILL_MAP[color.toLowerCase()] ?? color;
}

function hexRelativeLuminance(hex: string): number | null {
  const clean = hex.trim().replace(/^#/, '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return null;
  const toLin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const r = toLin(parseInt(full.slice(0, 2), 16));
  const g = toLin(parseInt(full.slice(2, 4), 16));
  const b = toLin(parseInt(full.slice(4, 6), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Ensure interior shape text & icons stay crisp and legible when a shape has
 * a solid or tinted fill color (e.g. white text on cobalt/slate fills, dark text on white/yellow fills).
 */
export function resolveLabelColorForFill(
  strokeColor: string,
  resolvedBgColor: string,
  fillStyle?: string
): string {
  if (
    !resolvedBgColor ||
    resolvedBgColor === 'transparent' ||
    (fillStyle !== 'solid' && fillStyle !== 'tint')
  ) {
    return strokeColor;
  }
  const bgLum = hexRelativeLuminance(resolvedBgColor);
  const fgLum = hexRelativeLuminance(strokeColor);
  if (bgLum === null || fgLum === null) return strokeColor;
  const contrast = (Math.max(bgLum, fgLum) + 0.05) / (Math.min(bgLum, fgLum) + 0.05);
  if (contrast >= 4.5) return strokeColor;
  return bgLum < 0.36 ? '#ffffff' : DEFAULT_INK_LIGHT;
}

export function getFontCss(family: StyleConfig['fontFamily'], fontSize: number, weight = 500): string {
  switch (family) {
    case 'hand':
      return `${weight} ${fontSize}px "Segoe Print", "Bradley Hand", "Comic Sans MS", "DM Sans", cursive, sans-serif`;
    case 'mono':
      return `${weight} ${fontSize}px "JetBrains Mono", ui-monospace, SFMono-Regular, monospace`;
    case 'sans':
    default:
      return `${weight} ${fontSize}px "Plus Jakarta Sans", "DM Sans", -apple-system, sans-serif`;
  }
}
