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
  Pencil,
  PenTool,
  Plus,
  Sparkles,
  Square,
  StickyNote,
  Type,
} from 'lucide-react';
import { getCanvasHostRect } from '../geometry/math';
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

const PRIMARY_SHAPE_TOOLS: PrimaryToolDef[] = [
  { id: 'rectangle', label: 'Rectangle', shortcut: 'R', icon: <Square className="w-3.5 h-3.5" strokeWidth={1.8} /> },
  { id: 'diamond', label: 'Diamond', shortcut: 'D', icon: <Diamond className="w-3.5 h-3.5" strokeWidth={1.8} /> },
  { id: 'ellipse', label: 'Ellipse', shortcut: 'O', icon: <Circle className="w-3.5 h-3.5" strokeWidth={1.8} /> },
];

const PRIMARY_DRAW_TOOLS: PrimaryToolDef[] = [
  { id: 'arrow', label: 'Arrow', shortcut: 'A', icon: <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.8} /> },
  { id: 'line', label: 'Line', shortcut: 'L', icon: <Minus className="w-3.5 h-3.5" strokeWidth={1.8} /> },
  { id: 'freedraw', label: 'Calligraphy Ink', shortcut: 'P', icon: <Pencil className="w-3.5 h-3.5" strokeWidth={1.8} /> },
  { id: 'text', label: 'Text', shortcut: 'T', icon: <Type className="w-3.5 h-3.5" strokeWidth={1.8} /> },
  { id: 'eraser', label: 'Eraser', shortcut: 'E', icon: <Eraser className="w-3.5 h-3.5" strokeWidth={1.8} /> },
];

const INSERT_EXTRA_TOOLS: Array<{ id: ToolId; label: string; shortcut: string; icon: ReactNode }> = [
  { id: 'frame', label: 'Section Frame', shortcut: 'F', icon: <Frame className="w-3.5 h-3.5" strokeWidth={1.8} /> },
  { id: 'sticky', label: 'Sticky Note', shortcut: 'N', icon: <StickyNote className="w-3.5 h-3.5" strokeWidth={1.8} /> },
  { id: 'card', label: 'Knowledge Card', shortcut: 'C', icon: <BookMarked className="w-3.5 h-3.5" strokeWidth={1.8} /> },
  { id: 'laser', label: 'Laser Pointer', shortcut: 'K', icon: <Sparkles className="w-3.5 h-3.5" strokeWidth={1.8} /> },
];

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
}

/**
 * Compact, grouped floating canvas toolbar adapted from lumina-chatbot's studio UI:
 * Nav | Core Shapes | Draw | Insert & More (+) flyout | Quick Stroke & Fill pickers.
 * Strictly themed with Lumina CSS variables and `data-lumina-tooltip`.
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
}: DrawToolbarProps) {
  const [insertOpen, setInsertOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const insertBtnRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const activeInsertTool = INSERT_EXTRA_TOOLS.find((t) => t.id === activeTool) ?? null;

  useEffect(() => {
    if (!insertOpen) return;
    const btn = insertBtnRef.current;
    if (btn) {
      const rect = btn.getBoundingClientRect();
      const host = getCanvasHostRect(btn);
      const popW = Math.min(210, Math.max(176, host.width - 16));
      const popH = 268;
      const minLeft = host.left + 8;
      const maxLeft = Math.max(minLeft, host.right - popW - 8);
      const left = Math.max(minLeft, Math.min(maxLeft, rect.left + rect.width / 2 - popW / 2));
      const top = Math.min(Math.max(host.top + 8, rect.bottom + 8), Math.max(host.top + 8, host.bottom - popH - 8));
      setMenuPos({ top, left });
    }
    const onPointerDown = (e: PointerEvent) => {
      const t = e.target as Node | null;
      if (insertBtnRef.current?.contains(t) || popoverRef.current?.contains(t)) return;
      setInsertOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setInsertOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [insertOpen]);

  const renderToolBtn = (tool: PrimaryToolDef) => {
    const isActive = activeTool === tool.id;
    return (
      <button
        key={tool.id}
        type="button"
        onClick={() => onSelectTool(tool.id)}
        data-lumina-tooltip={`${tool.label} (${tool.shortcut})`}
        aria-label={tool.label}
        aria-pressed={isActive}
        className={`relative w-7 h-7 shrink-0 rounded-lg flex items-center justify-center transition-[background-color,color,transform] duration-150 active:scale-[0.94] cursor-pointer ${
          isActive
            ? 'bg-[var(--text-accent)] text-white shadow-sm ring-1 ring-inset ring-white/20'
            : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)]'
        }`}
      >
        {tool.icon}
      </button>
    );
  };

  return (
    <div
      className="pointer-events-auto h-[34px] box-border flex items-center gap-0.5 px-1 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-main)] shadow-[0_8px_22px_-8px_rgba(0,0,0,0.32)] backdrop-blur-md select-none overflow-x-auto max-w-[calc(100%-6rem)] [scrollbar-width:none]"
      role="toolbar"
      aria-label="Drawing tools"
    >
      {PRIMARY_NAV_TOOLS.map(renderToolBtn)}

      <div className="w-px h-4 shrink-0 bg-[var(--border-subtle)] mx-0.5" />

      {PRIMARY_SHAPE_TOOLS.map(renderToolBtn)}

      <div className="w-px h-4 shrink-0 bg-[var(--border-subtle)] mx-0.5" />

      {PRIMARY_DRAW_TOOLS.map(renderToolBtn)}

      {/* Compact Insert & More Flyout (Frames, Notes, Cards, Laser, Image, Tool Lock, Palm Rejection) */}
      <button
        ref={insertBtnRef}
        type="button"
        onClick={() => setInsertOpen((v) => !v)}
        data-lumina-tooltip={
          activeInsertTool
            ? `${activeInsertTool.label} · Insert & More`
            : 'Insert Frame, Note, Card, Image & Options'
        }
        aria-label="Insert elements and tool options"
        aria-expanded={insertOpen}
        aria-pressed={INSERT_TOOL_IDS.has(activeTool)}
        className={`relative h-7 px-1 shrink-0 rounded-lg flex items-center justify-center gap-0.5 transition-[background-color,color,transform] duration-150 active:scale-[0.94] cursor-pointer ${
          INSERT_TOOL_IDS.has(activeTool)
            ? 'bg-[var(--text-accent)] text-white shadow-sm ring-1 ring-inset ring-white/20'
            : insertOpen
              ? 'bg-[var(--bg-active)] text-[var(--text-main)]'
              : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)]'
        }`}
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

      {insertOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            style={{ top: menuPos.top, left: menuPos.left }}
            onPointerDown={(e) => e.stopPropagation()}
            className="fixed z-[9999] w-[216px] p-1.5 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-main)] shadow-[0_14px_34px_-6px_rgba(0,0,0,0.45)] backdrop-blur-xl select-none space-y-0.5"
          >
            {INSERT_EXTRA_TOOLS.map((item) => {
              const isSelected = activeTool === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onSelectTool(item.id);
                    setInsertOpen(false);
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
                  <kbd
                    className={`text-[10px] font-mono ${
                      isSelected ? 'text-white/80' : 'text-[var(--text-faint)]'
                    }`}
                  >
                    {item.shortcut}
                  </kbd>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setInsertOpen(false);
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
                {toolLocked ? (
                  <Lock className="w-3.5 h-3.5 text-[var(--text-accent)]" />
                ) : (
                  <LockOpen className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                )}
                <span>Keep tool active</span>
              </span>
              <span className="text-[10px] font-mono text-[var(--text-faint)]">
                {toolLocked ? 'On' : 'Q'}
              </span>
            </button>
            <button
              type="button"
              onClick={onTogglePenOnly}
              className="w-full px-2 py-1.5 rounded-lg flex items-center justify-between text-xs text-[var(--text-main)] hover:bg-[var(--bg-hover)] cursor-pointer transition-colors"
            >
              <span className="inline-flex items-center gap-2">
                <PenTool
                  className={`w-3.5 h-3.5 ${
                    penOnlyDraw ? 'text-[var(--text-accent)]' : 'text-[var(--text-muted)]'
                  }`}
                />
                <span>Stylus palm rejection</span>
              </span>
              <span className="text-[10px] font-mono text-[var(--text-faint)]">
                {penOnlyDraw ? 'On' : 'Off'}
              </span>
            </button>
          </div>,
          document.body
        )}
    </div>
  );
});
