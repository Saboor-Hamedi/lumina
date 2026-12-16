import { Fragment, memo, type ReactNode } from 'react';
import {
  ArrowRight,
  BookMarked,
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
  Sparkles,
  Square,
  StickyNote,
  Type,
} from 'lucide-react';
import { TOOL_LIST } from '../constants/defaults';
import type { ToolId } from '../types/draw';

const TOOL_ICONS: Record<ToolId, ReactNode> = {
  hand: <Hand className="w-4 h-4" strokeWidth={1.8} />,
  select: <MousePointer className="w-4 h-4" strokeWidth={1.8} />,
  rectangle: <Square className="w-4 h-4" strokeWidth={1.8} />,
  diamond: <Diamond className="w-4 h-4" strokeWidth={1.8} />,
  ellipse: <Circle className="w-4 h-4" strokeWidth={1.8} />,
  arrow: <ArrowRight className="w-4 h-4" strokeWidth={1.8} />,
  line: <Minus className="w-4 h-4" strokeWidth={1.8} />,
  frame: <Frame className="w-4 h-4" strokeWidth={1.8} />,
  sticky: <StickyNote className="w-4 h-4" strokeWidth={1.8} />,
  card: <BookMarked className="w-4 h-4" strokeWidth={1.8} />,
  freedraw: <Pencil className="w-4 h-4" strokeWidth={1.8} />,
  text: <Type className="w-4 h-4" strokeWidth={1.8} />,
  eraser: <Eraser className="w-4 h-4" strokeWidth={1.8} />,
  laser: <Sparkles className="w-4 h-4" strokeWidth={1.8} />,
};

interface DrawToolbarProps {
  activeTool: ToolId;
  toolLocked: boolean;
  penOnlyDraw: boolean;
  onSelectTool: (tool: ToolId) => void;
  onToggleLock: () => void;
  onTogglePenOnly: () => void;
  onInsertImage: () => void;
}

export const DrawToolbar = memo(function DrawToolbar({
  activeTool,
  toolLocked,
  penOnlyDraw,
  onSelectTool,
  onToggleLock,
  onTogglePenOnly,
  onInsertImage,
}: DrawToolbarProps) {
  return (
    <div
      className="pointer-events-auto flex items-center gap-0.5 px-1.5 py-1 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-main)] shadow-[0_8px_28px_rgba(0,0,0,0.22)] backdrop-blur-md select-none overflow-x-auto max-w-[calc(100%-6.5rem)] [scrollbar-width:none]"
      role="toolbar"
      aria-label="Drawing tools"
    >
      <button
        type="button"
        onClick={onToggleLock}
        data-lumina-tooltip={toolLocked ? 'Unlock active tool (Q)' : 'Keep selected tool active after drawing (Q)'}
        aria-label="Keep selected tool active"
        aria-pressed={toolLocked}
        className={`w-7 h-7 shrink-0 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
          toolLocked
            ? 'bg-[var(--bg-active)] text-[var(--text-accent)]'
            : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-main)]'
        }`}
      >
        {toolLocked ? <Lock className="w-3.5 h-3.5" /> : <LockOpen className="w-3.5 h-3.5" />}
      </button>

      <div className="w-px h-4 shrink-0 bg-[var(--border-subtle)] mx-0.5" />

      {TOOL_LIST.map((tool, idx) => {
        const isActive = activeTool === tool.id;
        const prevGroup = idx > 0 ? TOOL_LIST[idx - 1].group : tool.group;
        const showDivider = idx > 0 && prevGroup !== tool.group && (tool.group === 'lumina' || prevGroup === 'lumina');
        return (
          <Fragment key={tool.id}>
            {showDivider && (
              <div className="w-px h-4 shrink-0 bg-[var(--border-subtle)] mx-0.5" />
            )}
            <button
              type="button"
              onClick={() => onSelectTool(tool.id)}
              data-lumina-tooltip={`${tool.label} (${tool.numericKey ? `${tool.numericKey} or ${tool.shortcut}` : tool.shortcut})`}
              aria-label={tool.label}
              aria-pressed={isActive}
              className={`relative w-7 h-7 shrink-0 rounded-lg flex items-center justify-center transition-all duration-100 active:scale-[0.94] cursor-pointer ${
                isActive
                  ? 'bg-[var(--text-accent)] text-white shadow-sm ring-1 ring-inset ring-white/20'
                  : tool.group === 'lumina'
                    ? 'text-[var(--text-accent)] hover:bg-[var(--bg-hover)]'
                    : 'text-[var(--text-main)] opacity-85 hover:opacity-100 hover:bg-[var(--bg-hover)]'
              }`}
            >
              {TOOL_ICONS[tool.id]}
              <span
                className={`absolute bottom-0.5 right-0.5 text-[8px] leading-none font-mono ${
                  isActive ? 'text-white/80' : 'text-[var(--text-faint)]'
                }`}
              >
                {tool.numericKey ?? tool.shortcut}
              </span>
            </button>
          </Fragment>
        );
      })}

      <div className="w-px h-4 shrink-0 bg-[var(--border-subtle)] mx-0.5" />

      <button
        type="button"
        onClick={onInsertImage}
        data-lumina-tooltip="Insert image (or paste/drop PNG, JPG, SVG)"
        aria-label="Insert image"
        className="w-7 h-7 shrink-0 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)] cursor-pointer transition-colors"
      >
        <ImagePlus className="w-3.5 h-3.5" strokeWidth={1.8} />
      </button>

      <button
        type="button"
        onClick={onTogglePenOnly}
        data-lumina-tooltip={
          penOnlyDraw
            ? 'Palm Rejection ON: Stylus draws, fingers pan & pinch'
            : 'Touch & Stylus both draw (click for Stylus-only palm rejection)'
        }
        aria-label="Toggle stylus palm rejection"
        aria-pressed={penOnlyDraw}
        className={`w-7 h-7 shrink-0 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
          penOnlyDraw
            ? 'bg-[var(--bg-active)] text-[var(--text-accent)]'
            : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)]'
        }`}
      >
        <PenTool className="w-3.5 h-3.5" strokeWidth={1.8} />
      </button>
    </div>
  );
});
