import { memo, type ReactNode, useEffect, useRef, useState } from 'react';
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
  StickyNote,
  Type,
} from 'lucide-react';
import { getCanvasHostRect } from '../geometry/math';
import { COLORING_PAGE_TEMPLATES } from '../templates/coloringPages';
import type { DiagramTemplate } from '../templates/starterDiagrams';
import type { FillStyle, StyleConfig, ToolId } from '../types/draw';
import { DrawColorPicker } from './DrawColorPicker';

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
}: DrawToolbarProps) {
  const [openMenu, setOpenMenu] = useState<ToolbarMenuId | null>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const shapesBtnRef = useRef<HTMLButtonElement | null>(null);
  const coloringBtnRef = useRef<HTMLButtonElement | null>(null);
  const insertBtnRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const activeShapeTool = SHAPE_MENU_TOOLS.find((t) => t.id === activeTool) ?? null;
  const activeInsertTool = INSERT_EXTRA_TOOLS.find((t) => t.id === activeTool) ?? null;

  useEffect(() => {
    if (!openMenu) return;
    const anchor =
      openMenu === 'shapes'
        ? shapesBtnRef.current
        : openMenu === 'coloring'
          ? coloringBtnRef.current
          : insertBtnRef.current;
    if (anchor) {
      const rect = anchor.getBoundingClientRect();
      const host = getCanvasHostRect(anchor);
      const popW = openMenu === 'coloring' ? 236 : 210;
      const popH = openMenu === 'coloring' ? 190 : 268;
      const minLeft = host.left + 8;
      const maxLeft = Math.max(minLeft, host.right - popW - 8);
      const left = Math.max(minLeft, Math.min(maxLeft, rect.left + rect.width / 2 - popW / 2));
      const top = Math.min(
        Math.max(host.top + 8, rect.bottom + 8),
        Math.max(host.top + 8, host.bottom - popH - 8)
      );
      setMenuPos({ top, left });
    }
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
        className={`relative w-7 h-7 shrink-0 rounded-lg flex items-center justify-center touch-manipulation transition-[background-color,color,transform] duration-150 active:scale-[0.94] cursor-pointer ${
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
      className="pointer-events-auto h-[34px] box-border flex items-center gap-0.5 px-1 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-main)] shadow-[0_8px_22px_-8px_rgba(0,0,0,0.32)] backdrop-blur-md select-none overflow-x-auto max-w-[calc(100%-6rem)] [scrollbar-width:none]"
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
        {activeShapeTool ? activeShapeTool.icon : <Square className="w-3.5 h-3.5" strokeWidth={1.8} />}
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
            ref={popoverRef}
            style={{ top: menuPos.top, left: menuPos.left }}
            onPointerDown={(e) => e.stopPropagation()}
            className={`fixed z-[9999] p-1.5 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-main)] shadow-[0_14px_34px_-6px_rgba(0,0,0,0.45)] backdrop-blur-xl select-none ${
              openMenu === 'coloring' ? 'w-[236px]' : 'w-[210px] space-y-0.5'
            }`}
          >
            {openMenu === 'shapes' &&
              SHAPE_MENU_TOOLS.map((item) => {
                const isSelected = activeTool === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectTool(item.id);
                      setOpenMenu(null);
                    }}
                    className={`w-full px-2 py-1.5 rounded-lg flex items-center justify-between text-xs cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-[var(--text-accent)] text-white'
                        : 'text-[var(--text-main)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2">
                      {item.icon}
                      <span>{item.label}</span>
                    </span>
                    <kbd className={`text-[10px] font-mono ${isSelected ? 'text-white/80' : 'text-[var(--text-faint)]'}`}>
                      {item.shortcut}
                    </kbd>
                  </button>
                );
              })}

            {openMenu === 'coloring' && onInsertTemplate && (
              <div>
                <div className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-faint)]">
                  Tap to drop &amp; color
                </div>
                <div className="grid grid-cols-2 gap-1">
                  {COLORING_PAGE_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => {
                        setOpenMenu(null);
                        onInsertTemplate(tpl);
                      }}
                      data-lumina-tooltip={tpl.description}
                      className="px-2 py-2 rounded-lg flex items-center gap-1.5 text-xs text-[var(--text-main)] bg-[var(--bg-card)]/60 hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] cursor-pointer transition-colors touch-manipulation"
                    >
                      <span className="text-sm leading-none">{COLORING_ICONS[tpl.id] ?? '🎨'}</span>
                      <span className="truncate font-medium">{tpl.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {openMenu === 'insert' && (
              <>
                {INSERT_EXTRA_TOOLS.map((item) => {
                  const isSelected = activeTool === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onSelectTool(item.id);
                        setOpenMenu(null);
                      }}
                      className={`w-full px-2 py-1.5 rounded-lg flex items-center justify-between text-xs cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-[var(--text-accent)] text-white'
                          : 'text-[var(--text-main)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2">
                        {item.icon}
                        <span>{item.label}</span>
                      </span>
                      <kbd className={`text-[10px] font-mono ${isSelected ? 'text-white/80' : 'text-[var(--text-faint)]'}`}>
                        {item.shortcut}
                      </kbd>
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    onInsertImage();
                  }}
                  className="w-full px-2 py-1.5 rounded-lg flex items-center justify-between text-xs text-[var(--text-main)] hover:bg-[var(--bg-hover)] cursor-pointer transition-colors"
                >
                  <span className="inline-flex items-center gap-2">
                    <ImagePlus className="w-4 h-4 text-[var(--text-muted)]" strokeWidth={1.8} />
                    <span>Insert Image</span>
                  </span>
                </button>
                <div className="my-1 border-t border-[var(--border-subtle)]" />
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
              </>
            )}
          </div>,
          document.body
        )}
    </div>
  );
});
