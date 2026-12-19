import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  Download,
  FileCode2,
  FileDown,
  Grid3X3,
  Layers,
  LayoutGrid,
  Magnet,
  Map as MapIcon,
  Maximize2,
  Presentation,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { COLORING_PAGE_TEMPLATES } from '../templates/coloringPages';
import { STARTER_TEMPLATES, type DiagramTemplate } from '../templates/starterDiagrams';
import type { DrawElement } from '../types/draw';

/**
 * Keyboard-first Canvas Command Palette (`Ctrl+K` or `/`), clamped inside `.lumina-draw-root`.
 * Provides instant fuzzy access to layout, export, view toggles, templates, and element jump.
 */

export interface DrawCommandPaletteProps {
  open: boolean;
  elements: DrawElement[];
  snapToGrid: boolean;
  minimapOpen: boolean;
  layersOpen: boolean;
  focusMode?: boolean;
  slideFrameCount?: number;
  onClose: () => void;
  onAutoLayout: (dir: 'LR' | 'TB') => void;
  onCycleGridMode: () => void;
  onToggleSnap: () => void;
  onToggleMinimap: () => void;
  onToggleLayers: () => void;
  onToggleFocusMode?: () => void;
  onStartSlides?: () => void;
  onExportSlidesPdf?: () => void;
  onZoomToFit: () => void;
  onResetZoom: () => void;
  onExportPng: () => void;
  onCopyPng: () => void;
  onExportSvg: () => void;
  onInsertTemplate: (tpl: DiagramTemplate) => void;
  onClearBoard: () => void;
  onFocusElement: (el: DrawElement) => void;
}

interface PaletteItem {
  id: string;
  group: 'Actions' | 'Templates' | 'Elements';
  label: string;
  hint?: string;
  keywords: string;
  icon: React.ReactNode;
  danger?: boolean;
  run: () => void;
}

export function DrawCommandPalette({
  open,
  elements,
  snapToGrid,
  minimapOpen,
  layersOpen,
  focusMode = false,
  slideFrameCount = 0,
  onClose,
  onAutoLayout,
  onCycleGridMode,
  onToggleSnap,
  onToggleMinimap,
  onToggleLayers,
  onToggleFocusMode,
  onStartSlides,
  onExportSlidesPdf,
  onZoomToFit,
  onResetZoom,
  onExportPng,
  onCopyPng,
  onExportSvg,
  onInsertTemplate,
  onClearBoard,
  onFocusElement,
}: DrawCommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    const id = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(id);
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const actions: PaletteItem[] = [
      {
        id: 'tidy-lr',
        group: 'Actions',
        label: 'Auto-tidy layout (Left → Right)',
        keywords: 'tidy layout align horizontal lr flow arrange',
        icon: <LayoutGrid className="w-3.5 h-3.5" />,
        run: () => onAutoLayout('LR'),
      },
      {
        id: 'tidy-tb',
        group: 'Actions',
        label: 'Auto-tidy layout (Top → Bottom)',
        keywords: 'tidy layout align vertical tb flow arrange',
        icon: <LayoutGrid className="w-3.5 h-3.5" />,
        run: () => onAutoLayout('TB'),
      },
      {
        id: 'zoom-fit',
        group: 'Actions',
        label: 'Zoom to fit all elements',
        hint: 'Shift+1',
        keywords: 'zoom fit view center frame',
        icon: <Maximize2 className="w-3.5 h-3.5" />,
        run: onZoomToFit,
      },
      {
        id: 'zoom-reset',
        group: 'Actions',
        label: 'Reset zoom to 100%',
        hint: 'Ctrl+0',
        keywords: 'zoom reset 100 actual size',
        icon: <RotateCcw className="w-3.5 h-3.5" />,
        run: onResetZoom,
      },
      {
        id: 'grid-cycle',
        group: 'Actions',
        label: 'Cycle grid surface (Dots / Lines / Clean)',
        keywords: 'grid dots lines clean background surface',
        icon: <Grid3X3 className="w-3.5 h-3.5" />,
        run: onCycleGridMode,
      },
      {
        id: 'snap-toggle',
        group: 'Actions',
        label: snapToGrid ? 'Disable snap to grid' : 'Enable snap to grid',
        keywords: 'snap grid magnet align',
        icon: <Magnet className="w-3.5 h-3.5" />,
        run: onToggleSnap,
      },
      {
        id: 'layers-toggle',
        group: 'Actions',
        label: layersOpen ? 'Hide layers panel' : 'Show layers panel',
        hint: 'Ctrl+⇧+O',
        keywords: 'layers outline sidebar tree',
        icon: <Layers className="w-3.5 h-3.5" />,
        run: onToggleLayers,
      },
      ...(onToggleFocusMode
        ? [
            {
              id: 'focus-mode',
              group: 'Actions' as const,
              label: focusMode ? 'Exit presentation / focus mode' : 'Enter presentation / focus mode',
              hint: 'Shift+F',
              keywords: 'focus presentation fullscreen hide ui clean zen',
              icon: <Maximize2 className="w-3.5 h-3.5" />,
              run: onToggleFocusMode,
            },
          ]
        : []),
      ...(onStartSlides
        ? [
            {
              id: 'present-slides',
              group: 'Actions' as const,
              label: 'Present slides',
              hint: slideFrameCount > 0 ? `${slideFrameCount} slide${slideFrameCount === 1 ? '' : 's'}` : 'Frames',
              keywords: 'present slides deck slideshow frames play keynote',
              icon: <Presentation className="w-3.5 h-3.5" />,
              run: onStartSlides,
            },
          ]
        : []),
      ...(onExportSlidesPdf
        ? [
            {
              id: 'export-slides-pdf',
              group: 'Actions' as const,
              label: 'Export slides (PDF)',
              hint: slideFrameCount > 0 ? `${slideFrameCount} pg` : 'PDF',
              keywords: 'export pdf slides deck print document save',
              icon: <FileDown className="w-3.5 h-3.5" />,
              run: onExportSlidesPdf,
            },
          ]
        : []),
      {
        id: 'minimap-toggle',
        group: 'Actions',
        label: minimapOpen ? 'Hide minimap' : 'Show minimap',
        keywords: 'minimap navigator overview map',
        icon: <MapIcon className="w-3.5 h-3.5" />,
        run: onToggleMinimap,
      },
      {
        id: 'export-png',
        group: 'Actions',
        label: 'Export PNG (2x)',
        keywords: 'export png image save download picture',
        icon: <Download className="w-3.5 h-3.5" />,
        run: onExportPng,
      },
      {
        id: 'copy-png',
        group: 'Actions',
        label: 'Copy PNG to clipboard',
        keywords: 'copy png image clipboard screenshot',
        icon: <Copy className="w-3.5 h-3.5" />,
        run: onCopyPng,
      },
      {
        id: 'export-svg',
        group: 'Actions',
        label: 'Export vector SVG',
        keywords: 'export svg vector save download',
        icon: <FileCode2 className="w-3.5 h-3.5" />,
        run: onExportSvg,
      },
      {
        id: 'clear-board',
        group: 'Actions',
        label: 'Clear board…',
        keywords: 'clear reset empty delete all',
        icon: <Trash2 className="w-3.5 h-3.5" />,
        danger: true,
        run: onClearBoard,
      },
    ];

    const templates: PaletteItem[] = [
      ...STARTER_TEMPLATES.map((tpl) => ({
        id: `tpl-${tpl.id}`,
        group: 'Templates' as const,
        label: `Insert template: ${tpl.label}`,
        keywords: `template starter diagram ${tpl.label.toLowerCase()}`,
        icon: <Sparkles className="w-3.5 h-3.5 text-[var(--text-accent)]" />,
        run: () => onInsertTemplate(tpl),
      })),
      ...COLORING_PAGE_TEMPLATES.map((tpl) => ({
        id: `color-${tpl.id}`,
        group: 'Templates' as const,
        label: `Coloring page: ${tpl.label}`,
        keywords: `coloring page kids draw animal color ${tpl.label.toLowerCase()} ${tpl.description.toLowerCase()}`,
        icon: <Sparkles className="w-3.5 h-3.5 text-[var(--text-accent)]" />,
        run: () => onInsertTemplate(tpl),
      })),
    ];

    const namedElements: PaletteItem[] = elements
      .filter((el) => (el.name || el.text || el.cardTitle || '').trim().length > 0)
      .slice(0, 40)
      .map((el) => {
        const label = (el.name || el.cardTitle || el.text || el.type).trim().split('\n')[0].slice(0, 48);
        return {
          id: `el-${el.id}`,
          group: 'Elements',
          label,
          hint: el.type,
          keywords: `${label.toLowerCase()} ${el.type} ${(el.text ?? '').toLowerCase()}`,
          icon: <Search className="w-3.5 h-3.5" />,
          run: () => onFocusElement(el),
        };
      });

    return [...actions, ...templates, ...namedElements];
  }, [
    elements,
    focusMode,
    layersOpen,
    minimapOpen,
    onAutoLayout,
    onClearBoard,
    onCopyPng,
    onCycleGridMode,
    onExportPng,
    onExportSlidesPdf,
    onExportSvg,
    onFocusElement,
    onInsertTemplate,
    onResetZoom,
    onStartSlides,
    onToggleFocusMode,
    onToggleLayers,
    onToggleMinimap,
    onToggleSnap,
    onZoomToFit,
    slideFrameCount,
    snapToGrid,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    const tokens = q.split(/\s+/);
    return items.filter((item) => {
      const hay = `${item.label.toLowerCase()} ${item.keywords}`;
      return tokens.every((t) => hay.includes(t));
    });
  }, [items, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  const execute = (item?: PaletteItem) => {
    if (!item) return;
    onClose();
    item.run();
  };

  return (
    <div
      className="absolute inset-0 z-50 flex items-start justify-center pt-16 px-4 bg-black/25 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-label="Canvas command palette"
        className="w-full max-w-md rounded-xl bg-[var(--bg-panel)] border border-[var(--border-main)] shadow-2xl overflow-hidden flex flex-col"
      >
        <div className="flex items-center gap-2 px-3 py-2.5 border-b border-[var(--border-subtle)]">
          <Search className="w-3.5 h-3.5 text-[var(--text-faint)] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIndex((i) => (filtered.length > 0 ? (i + 1) % filtered.length : 0));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIndex((i) => (filtered.length > 0 ? (i - 1 + filtered.length) % filtered.length : 0));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                execute(filtered[activeIndex]);
              }
            }}
            placeholder="Run a canvas command or jump to a shape…"
            className="w-full bg-transparent text-xs text-[var(--text-main)] placeholder:text-[var(--text-faint)] outline-none"
          />
          <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-faint)]">
            Esc
          </kbd>
        </div>

        <div className="max-h-72 overflow-y-auto p-1.5 space-y-0.5">
          {filtered.length === 0 ? (
            <div className="px-3 py-6 text-center text-xs text-[var(--text-faint)]">
              No matching commands or elements
            </div>
          ) : (
            filtered.map((item, idx) => {
              const active = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => execute(item)}
                  className={`w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-xs text-left cursor-pointer transition-colors ${
                    active
                      ? 'bg-[var(--bg-hover)] text-[var(--text-main)]'
                      : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)]'
                  } ${item.danger ? 'text-rose-500 dark:text-rose-400' : ''}`}
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <span className="shrink-0 opacity-75">{item.icon}</span>
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span className="shrink-0 text-[10px] font-mono text-[var(--text-faint)]">
                    {item.hint ?? item.group}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
