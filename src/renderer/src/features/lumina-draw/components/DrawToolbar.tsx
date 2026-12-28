import { memo, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  BookMarked,
  ChevronDown,
  Circle,
  Diamond,
  Eraser,
  Frame,
  Hand,
  ImagePlus,
  Lock,
  LockOpen,
  Minus,
  MousePointer,
  PaintBucket,
  Palette,
  Pencil,
  PenTool,
  Plus,
  Sparkles,
  Square,
  Table2,
  StickyNote,
  Type,
} from 'lucide-react';
import { getCanvasHostRect } from '../geometry/math';
import { COLORING_PAGE_TEMPLATES, COLORING_STICKERS } from '../templates/coloringPages';
import type { DiagramTemplate } from '../templates/starterDiagrams';
import type { FillStyle, ShapeDropType, StyleConfig, ToolId } from '../types/draw';
import { isShapeVariant } from '../geometry/shapeVariants';
import { DrawColorPicker } from './DrawColorPicker';
import { DrawToolPreview } from './DrawToolPreview';
import './drawMenus.css';

interface PrimaryToolDef {
  id: ToolId;
  label: string;
  shortcut: string;
  icon: ReactNode;
}

const PRIMARY_NAV_TOOLS: PrimaryToolDef[] = [
  { id: 'hand', label: 'Hand (Pan)', shortcut: 'H', icon: <Hand className="w-3.5 h-3.5" strokeWidth={1.8} /> },
  { id: 'select', label: 'Selection', shortcut: 'V', icon: <MousePointer className="w-3.5 h-3.5" strokeWidth={1.8} /> },
];

const SHAPE_MENU_TOOLS: PrimaryToolDef[] = [
  { id: 'notebook', label: 'Notebook', shortcut: '', icon: <Square /> },
  { id: 'paperStack', label: 'Paper stack', shortcut: '', icon: <Square /> },
  { id: 'speech', label: 'Speech bubble', shortcut: '', icon: <Square /> },
  { id: 'cloud', label: 'Cloud', shortcut: '', icon: <Square /> },
  { id: 'parallelogram', label: 'Parallelogram', shortcut: '', icon: <Square /> },
  { id: 'trapezoid', label: 'Trapezoid', shortcut: '', icon: <Square /> },
  { id: 'paper', label: 'Ruled paper', shortcut: '', icon: <Square /> },
  { id: 'document', label: 'Document', shortcut: '', icon: <Square /> },
  { id: 'parchment', label: 'Parchment', shortcut: '', icon: <Square /> },
  { id: 'rounded', label: 'Rounded', shortcut: '', icon: <Square /> },
  { id: 'triangle', label: 'Triangle', shortcut: '', icon: <Square /> },
  { id: 'hexagon', label: 'Hexagon', shortcut: '', icon: <Square /> },
  { id: 'cylinder', label: 'Cylinder', shortcut: '', icon: <Square /> },
  { id: 'sketchBox', label: 'Sketch box', shortcut: '', icon: <Square /> },
  { id: 'sketchOval', label: 'Sketch oval', shortcut: '', icon: <Circle /> },
  { id: 'sketchLine', label: 'Sketch line', shortcut: '', icon: <Minus /> },
  { id: 'sketchArrow', label: 'Sketch arrow', shortcut: '', icon: <ArrowRight /> },
  { id: 'rectangle', label: 'Rectangle', shortcut: 'R', icon: <Square className="w-3.5 h-3.5" strokeWidth={1.8} /> },
  { id: 'diamond', label: 'Diamond', shortcut: 'D', icon: <Diamond className="w-3.5 h-3.5" strokeWidth={1.8} /> },
  { id: 'ellipse', label: 'Ellipse', shortcut: 'O', icon: <Circle className="w-3.5 h-3.5" strokeWidth={1.8} /> },
  { id: 'arrow', label: 'Arrow', shortcut: 'A', icon: <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.8} /> },
  { id: 'line', label: 'Line', shortcut: 'L', icon: <Minus className="w-3.5 h-3.5" strokeWidth={1.8} /> },
];

const PRIMARY_DRAW_TOOLS: PrimaryToolDef[] = [
  { id: 'freedraw', label: 'Draw Brush', shortcut: 'P', icon: <Pencil className="w-3.5 h-3.5" strokeWidth={1.8} /> },
  { id: 'fill', label: 'Paint Bucket', shortcut: 'B', icon: <PaintBucket className="w-3.5 h-3.5" strokeWidth={1.8} /> },
  { id: 'text', label: 'Text', shortcut: 'T', icon: <Type className="w-3.5 h-3.5" strokeWidth={1.8} /> },
  { id: 'eraser', label: 'Eraser', shortcut: 'E', icon: <Eraser className="w-3.5 h-3.5" strokeWidth={1.8} /> },
];

const INSERT_EXTRA_TOOLS: PrimaryToolDef[] = [
  { id: 'table', label: 'Table', shortcut: '', icon: <Table2 className="w-3.5 h-3.5" strokeWidth={1.8} /> },
  { id: 'frame', label: 'Section Frame', shortcut: 'F', icon: <Frame className="w-3.5 h-3.5" strokeWidth={1.8} /> },
  { id: 'sticky', label: 'Sticky Note', shortcut: 'N', icon: <StickyNote className="w-3.5 h-3.5" strokeWidth={1.8} /> },
  { id: 'card', label: 'Knowledge Card', shortcut: 'C', icon: <BookMarked className="w-3.5 h-3.5" strokeWidth={1.8} /> },
  { id: 'laser', label: 'Laser Pointer', shortcut: 'K', icon: <Sparkles className="w-3.5 h-3.5" strokeWidth={1.8} /> },
];

const COLORING_ICONS: Record<string, string> = {
  'color-cat': '🐱',
  'color-butterfly': '🦋',
  'color-dino': '🦕',
  'color-rocket': '🚀',
  'color-whale': '🐳',
  'color-rainbow': '🌈',
};

const SHAPE_TOOL_IDS = new Set<ToolId>(SHAPE_MENU_TOOLS.map((t) => t.id));
const INSERT_TOOL_IDS = new Set<ToolId>(INSERT_EXTRA_TOOLS.map((t) => t.id));

interface DrawToolbarProps {
  activeTool: ToolId;
  toolLocked: boolean;
  penOnlyDraw: boolean;
  isDark?: boolean;
  strokeColor?: string;
  backgroundColor?: string;
  fillStyle?: FillStyle;
  onChangeStyle?: (patch: Partial<StyleConfig>) => void;
  onPreviewStyle?: (patch: Partial<StyleConfig>) => void;
  onCommitPreviewStyle?: () => void;
  onSelectTool: (tool: ToolId) => void;
  onToggleLock: () => void;
  onTogglePenOnly: () => void;
  onInsertImage: () => void;
  onInsertTemplate?: (tpl: DiagramTemplate) => void;
  onDropTemplateAt?: (tpl: DiagramTemplate, clientX: number, clientY: number) => void;
  onDropShapeAt?: (
    type: ShapeDropType,
    clientX: number,
    clientY: number
  ) => void;
}

type ToolbarMenuId = 'shapes' | 'coloring' | 'insert';

/**
 * Decluttered, kid-friendly floating canvas toolbar:
 * Nav | Shapes dropdown | Coloring Art dropdown | Draw · Bucket · Text · Eraser | + More | Colors.
 * All popovers clamp strictly inside `.lumina-draw-root` and support touchscreens cleanly.
 */
export const DrawToolbar = memo(function DrawToolbar({
  activeTool,
  toolLocked,
  penOnlyDraw,
  isDark = false,
  strokeColor = '#181b20',
  backgroundColor = 'transparent',
  fillStyle = 'tint',
  onChangeStyle,
  onPreviewStyle,
  onCommitPreviewStyle,
  onSelectTool,
  onToggleLock,
  onTogglePenOnly,
  onInsertImage,
  onInsertTemplate,
  onDropTemplateAt,
  onDropShapeAt,
}: DrawToolbarProps) {
  const [openMenu, setOpenMenu] = useState<ToolbarMenuId | null>(null);
  const [menuPos, setMenuPos] = useState<{ menu: ToolbarMenuId; top: number; left: number; maxHeight: number; above: boolean } | null>(null);
  const [dragGhost, setDragGhost] = useState<{
    icon: string;
    label: string;
    tool?: ToolId;
    x: number;
    y: number;
  } | null>(null);
  const shapesBtnRef = useRef<HTMLButtonElement | null>(null);
  const coloringBtnRef = useRef<HTMLButtonElement | null>(null);
  const insertBtnRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const activeShapeTool = SHAPE_MENU_TOOLS.find((t) => t.id === activeTool) ?? null;
  const activeInsertTool = INSERT_EXTRA_TOOLS.find((t) => t.id === activeTool) ?? null;

  useLayoutEffect(() => {
    if (!openMenu) return;
    const anchor =
      openMenu === 'shapes'
        ? shapesBtnRef.current
        : openMenu === 'coloring'
          ? coloringBtnRef.current
          : insertBtnRef.current;
    const panel = popoverRef.current;
    if (!anchor || !panel) return;
    const positionMenu = () => {
      const rect = anchor.getBoundingClientRect();
      const host = getCanvasHostRect(anchor);
      const popW = panel.offsetWidth;
      const popH = panel.scrollHeight;
      const minLeft = host.left + 8;
      const maxLeft = Math.max(minLeft, host.right - popW - 8);
      const left = Math.max(minLeft, Math.min(maxLeft, rect.left + rect.width / 2 - popW / 2));
      const below = Math.max(0, host.bottom - rect.bottom - 16);
      const aboveSpace = Math.max(0, rect.top - host.top - 16);
      const above = below < Math.min(popH, 160) && aboveSpace > below;
      const maxHeight = Math.max(80, Math.floor(above ? aboveSpace : below));
      const top = above ? Math.max(host.top + 8, rect.top - 8 - Math.min(popH, maxHeight)) : rect.bottom + 8;
      setMenuPos((prev) => prev?.menu === openMenu && prev.top === top && prev.left === left &&
        prev.maxHeight === maxHeight && prev.above === above ? prev : { menu: openMenu, top, left, maxHeight, above });
    };
    positionMenu();
    const observer = new ResizeObserver(positionMenu);
    observer.observe(panel);
    observer.observe(anchor);
    const host = anchor.closest('.lumina-draw-root');
    if (host) observer.observe(host);
    window.addEventListener('resize', positionMenu);
    window.addEventListener('scroll', positionMenu, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', positionMenu);
      window.removeEventListener('scroll', positionMenu, true);
    };
  }, [openMenu]);

  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (e: PointerEvent) => {
      const t = e.target as Node | null;
      if (
        shapesBtnRef.current?.contains(t) ||
        coloringBtnRef.current?.contains(t) ||
        insertBtnRef.current?.contains(t) ||
        popoverRef.current?.contains(t)
      ) {
        return;
      }
      setOpenMenu(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenu]);

  const toggleMenu = (id: ToolbarMenuId) => setOpenMenu((cur) => (cur === id ? null : id));

  /**
   * Unified mouse + touch drag-to-place for Coloring Art & Stickers:
   * - Drag (> 6px): closes menu, shows floating cursor ghost, drops centered right where released.
   * - Quick click/tap (<= 6px): inserts immediately.
   */
  const startTemplateDrag = (
    tpl: DiagramTemplate,
    icon: string,
    e: React.PointerEvent<HTMLButtonElement>
  ) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    let dragging = false;

    const onMove = (ev: PointerEvent) => {
      if (!dragging && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 6) {
        dragging = true;
        setOpenMenu(null);
      }
      if (dragging) {
        setDragGhost({ icon, label: tpl.label, x: ev.clientX, y: ev.clientY });
      }
    };

    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setDragGhost(null);
      if (dragging) {
        if (onDropTemplateAt) onDropTemplateAt(tpl, ev.clientX, ev.clientY);
        else onInsertTemplate?.(tpl);
      } else {
        setOpenMenu(null);
        onInsertTemplate?.(tpl);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  /** Unified mouse + touch drag-to-place for Rectangle, Diamond, Ellipse, Sticky, and Card. */
  const startShapeDrag = (
    shapeType: ShapeDropType,
    label: string,
    glyph: string,
    e: React.PointerEvent<HTMLButtonElement>
  ) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    let dragging = false;

    const onMove = (ev: PointerEvent) => {
      if (!dragging && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 6) {
        dragging = true;
        setOpenMenu(null);
      }
      if (dragging) {
        setDragGhost({ icon: glyph, label, tool: shapeType, x: ev.clientX, y: ev.clientY });
      }
    };

    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setDragGhost(null);
      if (dragging && onDropShapeAt) {
        onDropShapeAt(shapeType, ev.clientX, ev.clientY);
      } else {
        onSelectTool(shapeType);
        setOpenMenu(null);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const renderToolBtn = (tool: PrimaryToolDef) => {
    const isActive = activeTool === tool.id;
    return (
      <button
        key={tool.id}
        type="button"
        onClick={() => {
          setOpenMenu(null);
          onSelectTool(tool.id);
        }}
        data-lumina-tooltip={`${tool.label} (${tool.shortcut})`}
        aria-label={tool.label}
        aria-pressed={isActive}
        className={`relative w-6 h-6 shrink-0 rounded-md flex items-center justify-center touch-manipulation transition-[background-color,color,transform] duration-150 active:scale-[0.94] cursor-pointer ${
          isActive
            ? 'bg-[var(--text-accent)] text-white shadow-sm ring-1 ring-inset ring-white/20'
            : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)]'
        }`}
      >
        {tool.icon}
      </button>
    );
  };

  const dropBtnCls = (active: boolean, opened: boolean) =>
    `relative h-7 px-1.5 shrink-0 rounded-lg flex items-center justify-center gap-0.5 touch-manipulation transition-[background-color,color,transform] duration-150 active:scale-[0.94] cursor-pointer ${
      active
        ? 'bg-[var(--text-accent)] text-white shadow-sm ring-1 ring-inset ring-white/20'
        : opened
          ? 'bg-[var(--bg-active)] text-[var(--text-main)]'
          : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)]'
    }`;

  return (
    <div
      className="pointer-events-auto h-[30px] box-border flex items-center gap-0.5 px-1 rounded-[10px] bg-[var(--bg-panel)] border border-[var(--border-main)] shadow-[0_8px_22px_-8px_rgba(0,0,0,0.32)] backdrop-blur-md select-none overflow-x-auto max-w-[calc(100%-6rem)] [scrollbar-width:none]"
      role="toolbar"
      aria-label="Drawing tools"
    >
      {PRIMARY_NAV_TOOLS.map(renderToolBtn)}

      <div className="w-px h-4 shrink-0 bg-[var(--border-subtle)] mx-0.5" />

      {/* Compact Shapes & Connectors Dropdown */}
      <button
        ref={shapesBtnRef}
        type="button"
        onClick={() => toggleMenu('shapes')}
        data-lumina-tooltip={activeShapeTool ? `${activeShapeTool.label} · All Shapes` : 'Shapes & Lines (R, D, O, A, L)'}
        aria-label="Shapes and lines"
        aria-expanded={openMenu === 'shapes'}
        aria-pressed={SHAPE_TOOL_IDS.has(activeTool)}
        className={dropBtnCls(SHAPE_TOOL_IDS.has(activeTool), openMenu === 'shapes')}
      >
        {activeShapeTool && (isShapeVariant(activeShapeTool.id) || activeShapeTool.id === 'sketchLine' || activeShapeTool.id === 'sketchArrow')
          ? <span className="h-5 w-5 [&>svg]:h-5"><DrawToolPreview tool={activeShapeTool.id} /></span>
          : activeShapeTool ? activeShapeTool.icon : <Square className="w-3.5 h-3.5" strokeWidth={1.8} />}
        <ChevronDown className="w-2.5 h-2.5 opacity-75" />
      </button>

      {/* Kid-Friendly Coloring Shapes & Animals Dropdown */}
      {onInsertTemplate && (
        <button
          ref={coloringBtnRef}
          type="button"
          onClick={() => toggleMenu('coloring')}
          data-lumina-tooltip="Coloring Art & Animals"
          aria-label="Coloring art and animals"
          aria-expanded={openMenu === 'coloring'}
          className={dropBtnCls(false, openMenu === 'coloring')}
        >
          <Palette className="w-3.5 h-3.5" strokeWidth={1.8} />
          <ChevronDown className="w-2.5 h-2.5 opacity-75" />
        </button>
      )}

      <div className="w-px h-4 shrink-0 bg-[var(--border-subtle)] mx-0.5" />

      {PRIMARY_DRAW_TOOLS.map(renderToolBtn)}

      {/* Compact Insert & More Flyout */}
      <button
        ref={insertBtnRef}
        type="button"
        onClick={() => toggleMenu('insert')}
        data-lumina-tooltip={
          activeInsertTool
            ? `${activeInsertTool.label} · Insert & More`
            : 'Insert Frame, Note, Card, Image & Options'
        }
        aria-label="Insert elements and tool options"
        aria-expanded={openMenu === 'insert'}
        aria-pressed={INSERT_TOOL_IDS.has(activeTool)}
        className={dropBtnCls(INSERT_TOOL_IDS.has(activeTool), openMenu === 'insert')}
      >
        {activeInsertTool ? activeInsertTool.icon : <Plus className="w-3.5 h-3.5" strokeWidth={2} />}
        <ChevronDown className="w-2.5 h-2.5 opacity-75" />
        {(toolLocked || penOnlyDraw) && !INSERT_TOOL_IDS.has(activeTool) && (
          <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-[var(--text-accent)]" />
        )}
      </button>

      {onChangeStyle && (
        <>
          <div className="w-px h-4 shrink-0 bg-[var(--border-subtle)] mx-0.5" />
          <DrawColorPicker
            mode="stroke"
            variant="icon"
            value={strokeColor}
            isDark={isDark}
            onChange={(hex) => onChangeStyle({ strokeColor: hex })}
            onPreview={onPreviewStyle ? (hex) => onPreviewStyle({ strokeColor: hex }) : undefined}
            onCommitPreview={onCommitPreviewStyle}
            className="!w-7 !h-7"
          />
          <DrawColorPicker
            mode="fill"
            variant="icon"
            value={backgroundColor}
            isDark={isDark}
            fillStyle={fillStyle}
            showFillStyles
            onChangeFillStyle={(fill) => onChangeStyle({ fillStyle: fill })}
            onChange={(color, meta) => {
              const patch: Partial<StyleConfig> = { backgroundColor: color };
              if (
                (meta?.kind === 'solid' || meta?.kind === 'custom') &&
                backgroundColor === 'transparent' &&
                fillStyle === 'tint'
              ) {
                patch.fillStyle = 'solid';
              }
              onChangeStyle(patch);
            }}
            onPreview={
              onPreviewStyle
                ? (color, meta) => {
                    const patch: Partial<StyleConfig> = { backgroundColor: color };
                    if (
                      (meta?.kind === 'solid' || meta?.kind === 'custom') &&
                      backgroundColor === 'transparent' &&
                      fillStyle === 'tint'
                    ) {
                      patch.fillStyle = 'solid';
                    }
                    onPreviewStyle(patch);
                  }
                : undefined
            }
            onCommitPreview={onCommitPreviewStyle}
            className="!h-7"
          />
        </>
      )}

      {openMenu &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            key={openMenu}
            ref={popoverRef}
            style={{
              top: menuPos?.top ?? 0, left: menuPos?.left ?? 0,
              maxHeight: menuPos?.maxHeight, visibility: menuPos?.menu === openMenu ? 'visible' : 'hidden',
              '--draw-menu-offset': menuPos?.above ? '6px' : '-6px',
            } as React.CSSProperties}
            onPointerDown={(e) => e.stopPropagation()}
            className={`draw-menu-popover fixed z-[9999] p-1.5 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-main)] shadow-[0_14px_34px_-6px_rgba(0,0,0,0.45)] backdrop-blur-xl select-none ${
              openMenu === 'coloring' ? 'w-[236px]' : 'w-[360px] min-w-[min(300px,90vw)] max-w-[90vw] max-h-[70vh] overflow-y-auto island-scroll'
            }`}
          >
            {openMenu === 'shapes' && (
              <div className="flex flex-col gap-2">
              <div className="px-2 pt-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">Shapes &amp; lines</div>
              <div className="grid grid-cols-3 gap-1.5">
              {SHAPE_MENU_TOOLS.map((item) => {
                const isSelected = activeTool === item.id;
                const dragGlyph =
                  item.id === 'rectangle' ? '▭' : item.id === 'diamond' ? '◇' : item.id === 'ellipse' ? '◯' :
                    item.id === 'arrow' || item.id === 'sketchArrow' ? '↗' :
                    item.id === 'line' || item.id === 'sketchLine' ? '╱' :
                    isShapeVariant(item.id) ? '▤' : null;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onPointerDown={
                      dragGlyph && onDropShapeAt
                        ? (e) =>
                            startShapeDrag(
                              item.id as ShapeDropType,
                              item.label,
                              dragGlyph,
                              e
                            )
                        : undefined
                    }
                    onClick={(event) => {
                      if (dragGlyph && onDropShapeAt && event.detail !== 0) return;
                      onSelectTool(item.id);
                      setOpenMenu(null);
                    }}
                    data-lumina-tooltip={dragGlyph ? `${item.label} (drag to drop or click)` : `${item.label} (${item.shortcut})`}
                    className={`min-w-0 px-1.5 py-1.5 rounded-lg flex flex-col items-center border border-[var(--border-subtle)] text-xs cursor-pointer transition-colors touch-none ${
                      isSelected
                        ? 'bg-[var(--text-accent)] text-white'
                        : 'text-[var(--text-main)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <DrawToolPreview tool={item.id} />
                    <span className="text-[10px] font-medium">{item.label}</span>
                  </button>
                );
              })}
              </div>
              <div className="px-2 pb-1 text-[11px] text-[var(--text-muted)]">Drag a preview onto the canvas, or click to place it.</div>
              </div>
            )}

            {openMenu === 'coloring' && onInsertTemplate && (
              <div>
                <div className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-faint)]">
                  Drag or tap to place
                </div>
                <div className="grid grid-cols-2 gap-1">
                  {COLORING_PAGE_TEMPLATES.map((tpl) => {
                    const icon = COLORING_ICONS[tpl.id] ?? '🎨';
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onPointerDown={(e) => startTemplateDrag(tpl, icon, e)}
                        data-lumina-tooltip={`${tpl.description} (drag onto canvas)`}
                        className="px-2 py-2 rounded-lg flex items-center gap-1.5 text-xs text-[var(--text-main)] bg-[var(--bg-card)]/60 hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] cursor-grab active:cursor-grabbing transition-colors touch-none"
                      >
                        <span className="text-sm leading-none">{icon}</span>
                        <span className="truncate font-medium">{tpl.label}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="mt-2 pt-1.5 border-t border-[var(--border-subtle)]">
                  <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-faint)]">
                    Stickers
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {COLORING_STICKERS.map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onPointerDown={(e) => startTemplateDrag(st, st.label, e)}
                        data-lumina-tooltip={`${st.description} (drag onto canvas)`}
                        className="h-8 rounded-lg flex items-center justify-center text-base bg-[var(--bg-card)]/60 hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] cursor-grab active:cursor-grabbing transition-colors touch-none"
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {openMenu === 'insert' && (
              <>
              <div className="px-2 pb-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">Add to canvas</div>
              <div className="grid grid-cols-2 gap-1.5">
                {INSERT_EXTRA_TOOLS.map((item) => {
                  const isSelected = activeTool === item.id;
                  const dragGlyph = item.id === 'sticky' ? '📝' : item.id === 'card' ? '🗂️' : null;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onPointerDown={
                        dragGlyph && onDropShapeAt
                          ? (e) => startShapeDrag(item.id as 'sticky' | 'card', item.label, dragGlyph, e)
                          : undefined
                      }
                      onClick={(event) => {
                        if (dragGlyph && onDropShapeAt && event.detail !== 0) return;
                        onSelectTool(item.id);
                        setOpenMenu(null);
                      }}
                      className={`min-w-0 px-1.5 py-1.5 rounded-lg flex flex-col items-center border border-[var(--border-subtle)] text-xs cursor-pointer transition-colors touch-none ${
                        isSelected
                          ? 'bg-[var(--text-accent)] text-white'
                          : 'text-[var(--text-main)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <DrawToolPreview tool={item.id} />
                      <span className="font-medium text-center">{item.label}</span>
                    </button>
                  );
                })}
                <button type="button" onClick={() => { setOpenMenu(null); onInsertImage(); }}
                  className="min-w-0 rounded-lg border border-[var(--border-subtle)] px-1.5 py-1.5 text-xs text-[var(--text-main)] hover:bg-[var(--bg-hover)]">
                  <span className="flex h-12 items-center justify-center"><ImagePlus size={30} strokeWidth={1.4} /></span>
                  <span className="font-medium">Image</span>
                </button>
              </div>
              <div className="mt-2 space-y-0.5 border-t border-[var(--border-subtle)] pt-1">
                <button
                  type="button"
                  onClick={onToggleLock}
                  className="w-full px-2 py-1.5 rounded-lg flex items-center justify-between text-xs text-[var(--text-main)] hover:bg-[var(--bg-hover)] cursor-pointer transition-colors"
                >
                  <span className="inline-flex items-center gap-2">
                    {toolLocked ? <Lock className="w-3.5 h-3.5 text-[var(--text-accent)]" /> : <LockOpen className="w-3.5 h-3.5 text-[var(--text-muted)]" />}
                    <span>Keep tool active</span>
                  </span>
                  <span className="text-[10px] font-mono text-[var(--text-faint)]">{toolLocked ? 'On' : 'Q'}</span>
                </button>
                <button
                  type="button"
                  onClick={onTogglePenOnly}
                  className="w-full px-2 py-1.5 rounded-lg flex items-center justify-between text-xs text-[var(--text-main)] hover:bg-[var(--bg-hover)] cursor-pointer transition-colors"
                >
                  <span className="inline-flex items-center gap-2">
                    <PenTool className={`w-3.5 h-3.5 ${penOnlyDraw ? 'text-[var(--text-accent)]' : 'text-[var(--text-muted)]'}`} />
                    <span>Stylus palm rejection</span>
                  </span>
                  <span className="text-[10px] font-mono text-[var(--text-faint)]">{penOnlyDraw ? 'On' : 'Off'}</span>
                </button>
              </div>
              </>
            )}
          </div>,
          document.body
        )}
      {dragGhost &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            style={{ left: dragGhost.x, top: dragGhost.y, transform: 'translate(-50%, -50%)' }}
            className="pointer-events-none fixed z-[10000] px-2.5 py-1.5 rounded-xl bg-[var(--bg-panel)]/95 border border-[var(--text-accent)] shadow-xl backdrop-blur-md flex items-center gap-1.5 text-xs font-medium text-[var(--text-main)] select-none"
          >
            {dragGhost.tool ? <span className="w-12"><DrawToolPreview tool={dragGhost.tool} /></span> :
              <span className="text-base leading-none">{dragGhost.icon}</span>}
            {dragGhost.label !== dragGhost.icon && <span>{dragGhost.label}</span>}
          </div>,
          document.body
        )}
    </div>
  );
});
