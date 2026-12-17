import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getCanvasHostRect } from '../geometry/math';
import { useDrawTheme } from '../hooks/useDrawTheme';
import {
  ArrowDownToLine,
  ArrowUpToLine,
  Copy,
  Download,
  EyeOff,
  FileCode2,
  FolderInput,
  FolderOutput,
  Group,
  Layers,
  Lock,
  LockOpen,
  Maximize2,
  Paintbrush,
  Pencil,
  RotateCcw,
  Scan,
  Trash2,
  Type,
  Ungroup,
} from 'lucide-react';

export interface CanvasContextMenuState {
  x: number;
  y: number;
  hasSelection: boolean;
  selectionCount: number;
  canEditText: boolean;
  canGroup: boolean;
  canUngroup: boolean;
  canEnterGroup: boolean;
  isInGroup: boolean;
  anyLocked: boolean;
  canResetLayout: boolean;
  hasCopiedStyle: boolean;
}

interface DrawContextMenuProps {
  menu: CanvasContextMenuState | null;
  onClose: () => void;
  onRename: () => void;
  onEditText: () => void;
  onDuplicate: () => void;
  onCopyStyle?: () => void;
  onPasteStyle?: () => void;
  onGroup: () => void;
  onUngroup: () => void;
  onEnterGroup: () => void;
  onExitGroup: () => void;
  onReorder: (dir: 'front' | 'forward' | 'backward' | 'back') => void;
  onToggleLock: () => void;
  onHideSelection: () => void;
  onExportSelectionPng?: () => void;
  onExportSelectionSvg?: () => void;
  onResetLayout: () => void;
  onDelete: () => void;
  onSelectAll: () => void;
  onZoomToFit: () => void;
  onToggleLayers: () => void;
}

export function DrawContextMenu({
  menu,
  onClose,
  onRename,
  onEditText,
  onDuplicate,
  onCopyStyle,
  onPasteStyle,
  onGroup,
  onUngroup,
  onEnterGroup,
  onExitGroup,
  onReorder,
  onToggleLock,
  onHideSelection,
  onExportSelectionPng,
  onExportSelectionSvg,
  onResetLayout,
  onDelete,
  onSelectAll,
  onZoomToFit,
  onToggleLayers,
}: DrawContextMenuProps) {
  const { isDark } = useDrawTheme();
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    if (!menu) {
      setPos(null);
      return;
    }
    const el = ref.current;
    const host = getCanvasHostRect(el);
    const w = el?.offsetWidth ?? 210;
    const h = el?.offsetHeight ?? 280;
    const minLeft = host.left + 8;
    const maxLeft = Math.max(minLeft, host.right - w - 8);
    const minTop = host.top + 8;
    const maxTop = Math.max(minTop, host.bottom - h - 8);
    const left = Math.max(minLeft, Math.min(menu.x, maxLeft));
    const top = Math.max(minTop, Math.min(menu.y, maxTop));
    setPos({ left, top });
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [menu, onClose]);

  if (!menu || typeof document === 'undefined') return null;

  const itemCls =
    'w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-3 text-xs text-[var(--text-main)] hover:bg-[var(--bg-hover)] cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed';

  const run = (fn: () => void) => {
    onClose();
    fn();
  };

  return createPortal(
    <div className={isDark ? 'dark' : ''}>
    <div
      ref={ref}
      role="menu"
      style={{
        left: `${pos?.left ?? menu.x}px`,
        top: `${pos?.top ?? menu.y}px`,
      }}
      onContextMenu={(e) => e.preventDefault()}
      className="fixed z-[90] w-56 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-main)] shadow-2xl backdrop-blur-md p-1.5 space-y-0.5 select-none"
    >
      {menu.hasSelection ? (
        <>
          <button type="button" onClick={() => run(onRename)} className={itemCls}>
            <span className="inline-flex items-center gap-2">
              <Pencil className="w-3.5 h-3.5 text-[#64748B]" />
              <span>Rename</span>
            </span>
            <kbd className="text-[10px] font-mono text-[#64748B]">F2</kbd>
          </button>

          {menu.canEditText && (
            <button type="button" onClick={() => run(onEditText)} className={itemCls}>
              <span className="inline-flex items-center gap-2">
                <Type className="w-3.5 h-3.5 text-[#64748B]" />
                <span>Edit label</span>
              </span>
              <kbd className="text-[10px] font-mono text-[#64748B]">Enter</kbd>
            </button>
          )}

          <button type="button" onClick={() => run(onDuplicate)} className={itemCls}>
            <span className="inline-flex items-center gap-2">
              <Copy className="w-3.5 h-3.5 text-[#64748B]" />
              <span>Duplicate</span>
            </span>
            <kbd className="text-[10px] font-mono text-[#64748B]">Ctrl+D</kbd>
          </button>

          {onCopyStyle && (
            <button type="button" onClick={() => run(onCopyStyle)} className={itemCls}>
              <span className="inline-flex items-center gap-2">
                <Paintbrush className="w-3.5 h-3.5 text-[#64748B]" />
                <span>Copy style</span>
              </span>
              <kbd className="text-[10px] font-mono text-[#64748B]">Ctrl+Alt+C</kbd>
            </button>
          )}

          {onPasteStyle && menu.hasCopiedStyle && (
            <button
              type="button"
              disabled={menu.anyLocked}
              onClick={() => run(onPasteStyle)}
              className={itemCls}
            >
              <span className="inline-flex items-center gap-2">
                <Paintbrush className="w-3.5 h-3.5 text-[var(--text-accent)]" />
                <span>Paste style</span>
              </span>
              <kbd className="text-[10px] font-mono text-[#64748B]">Ctrl+Alt+V</kbd>
            </button>
          )}

          <div className="my-1 border-t border-[var(--border-main)]" />

          {menu.canGroup && (
            <button type="button" onClick={() => run(onGroup)} className={itemCls}>
              <span className="inline-flex items-center gap-2">
                <Group className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />
                <span>Group</span>
              </span>
              <kbd className="text-[10px] font-mono text-[#64748B]">Ctrl+G</kbd>
            </button>
          )}

          {menu.canUngroup && (
            <button type="button" onClick={() => run(onUngroup)} className={itemCls}>
              <span className="inline-flex items-center gap-2">
                <Ungroup className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />
                <span>Ungroup</span>
              </span>
              <kbd className="text-[10px] font-mono text-[#64748B]">Ctrl+⇧+G</kbd>
            </button>
          )}

          {menu.canEnterGroup && (
            <button type="button" onClick={() => run(onEnterGroup)} className={itemCls}>
              <span className="inline-flex items-center gap-2">
                <FolderInput className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />
                <span>Edit inside group</span>
              </span>
              <kbd className="text-[10px] font-mono text-[#64748B]">2×Click</kbd>
            </button>
          )}

          {menu.isInGroup && (
            <button type="button" onClick={() => run(onExitGroup)} className={itemCls}>
              <span className="inline-flex items-center gap-2">
                <FolderOutput className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />
                <span>Exit group</span>
              </span>
              <kbd className="text-[10px] font-mono text-[#64748B]">Esc</kbd>
            </button>
          )}

          <div className="my-1 border-t border-[var(--border-main)]" />

          <button type="button" onClick={() => run(() => onReorder('front'))} className={itemCls}>
            <span className="inline-flex items-center gap-2">
              <ArrowUpToLine className="w-3.5 h-3.5 text-[#64748B]" />
              <span>Bring to front</span>
            </span>
            <kbd className="text-[10px] font-mono text-[#64748B]">Ctrl+]</kbd>
          </button>

          <button type="button" onClick={() => run(() => onReorder('back'))} className={itemCls}>
            <span className="inline-flex items-center gap-2">
              <ArrowDownToLine className="w-3.5 h-3.5 text-[#64748B]" />
              <span>Send to back</span>
            </span>
            <kbd className="text-[10px] font-mono text-[#64748B]">Ctrl+[</kbd>
          </button>

          {menu.canResetLayout && (
            <>
              <div className="my-1 border-t border-[var(--border-main)]" />
              <button
                type="button"
                onClick={() => run(onResetLayout)}
                className={`${itemCls} text-[var(--text-accent)] font-medium`}
              >
                <span className="inline-flex items-center gap-2">
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset align &amp; tidy</span>
                </span>
              </button>
            </>
          )}

          <div className="my-1 border-t border-[var(--border-main)]" />

          <button type="button" onClick={() => run(onToggleLock)} className={itemCls}>
            <span className="inline-flex items-center gap-2">
              {menu.anyLocked ? (
                <LockOpen className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              ) : (
                <Lock className="w-3.5 h-3.5 text-[#64748B]" />
              )}
              <span>{menu.anyLocked ? 'Unlock' : 'Lock'}</span>
            </span>
            <kbd className="text-[10px] font-mono text-[#64748B]">Ctrl+⇧+L</kbd>
          </button>

          <button type="button" onClick={() => run(onHideSelection)} className={itemCls}>
            <span className="inline-flex items-center gap-2">
              <EyeOff className="w-3.5 h-3.5 text-[#64748B]" />
              <span>Hide in layers</span>
            </span>
          </button>

          {(onExportSelectionPng || onExportSelectionSvg) && (
            <>
              <div className="my-1 border-t border-[var(--border-main)]" />
              {onExportSelectionPng && (
                <button type="button" onClick={() => run(onExportSelectionPng)} className={itemCls}>
                  <span className="inline-flex items-center gap-2">
                    <Download className="w-3.5 h-3.5 text-[#64748B]" />
                    <span>Export selection PNG</span>
                  </span>
                </button>
              )}
              {onExportSelectionSvg && (
                <button type="button" onClick={() => run(onExportSelectionSvg)} className={itemCls}>
                  <span className="inline-flex items-center gap-2">
                    <FileCode2 className="w-3.5 h-3.5 text-[#64748B]" />
                    <span>Export selection SVG</span>
                  </span>
                </button>
              )}
            </>
          )}

          <button
            type="button"
            disabled={menu.anyLocked}
            onClick={() => run(onDelete)}
            className={`${itemCls} text-rose-600 dark:text-rose-400 hover:bg-rose-500/[0.12]`}
          >
            <span className="inline-flex items-center gap-2">
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </span>
            <kbd className="text-[10px] font-mono">Del</kbd>
          </button>
        </>
      ) : (
        <>
          <button type="button" onClick={() => run(onSelectAll)} className={itemCls}>
            <span className="inline-flex items-center gap-2">
              <Scan className="w-3.5 h-3.5 text-[#64748B]" />
              <span>Select all</span>
            </span>
            <kbd className="text-[10px] font-mono text-[#64748B]">Ctrl+A</kbd>
          </button>
          <button type="button" onClick={() => run(onZoomToFit)} className={itemCls}>
            <span className="inline-flex items-center gap-2">
              <Maximize2 className="w-3.5 h-3.5 text-[#64748B]" />
              <span>Zoom to fit</span>
            </span>
            <kbd className="text-[10px] font-mono text-[#64748B]">Shift+1</kbd>
          </button>
          <button type="button" onClick={() => run(onToggleLayers)} className={itemCls}>
            <span className="inline-flex items-center gap-2">
              <Layers className="w-3.5 h-3.5 text-[#64748B]" />
              <span>Toggle layers panel</span>
            </span>
            <kbd className="text-[10px] font-mono text-[#64748B]">Ctrl+⇧+O</kbd>
          </button>
          {menu.canResetLayout && (
            <>
              <div className="my-1 border-t border-[var(--border-main)]" />
              <button
                type="button"
                onClick={() => run(onResetLayout)}
                className={`${itemCls} text-[var(--text-accent)] font-medium`}
              >
                <span className="inline-flex items-center gap-2">
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset align &amp; tidy</span>
                </span>
              </button>
            </>
          )}
        </>
      )}
    </div>
    </div>,
    document.body
  );
}
