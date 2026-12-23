import { memo, useEffect, useRef, useState } from 'react';
import {
  ClipboardCopy,
  Download,
  FileCode2,
  FileJson,
  FileUp,
  FolderOpen,
  Grid,
  HelpCircle,
  Image as ImageIcon,
  Layers,
  LayoutTemplate,
  Lock,
  Magnet,
  Map as MapIcon,
  Menu,
  Minus,
  Palette,
  Play,
  Plus,
  Redo2,
  Scan,
  Search,
  SlidersHorizontal,
  Trash2,
  Undo2,
  Unlock,
  Workflow,
} from 'lucide-react';
import type { DiagramTemplate } from '../templates/starterDiagrams';
import type { GridStyleMode } from '../types/draw';
import { DrawTemplatesMenu } from './DrawTemplatesMenu';

const PAPER_TINT_PRESETS: Array<{ value: string; label: string; swatch: string }> = [
  { value: '', label: 'Auto (Theme)', swatch: 'var(--bg-editor)' },
  { value: '#fdf8ec', label: 'Warm Cream', swatch: '#fdf8ec' },
  { value: '#eef6ff', label: 'Soft Sky', swatch: '#eef6ff' },
  { value: '#eefcf5', label: 'Mint Paper', swatch: '#eefcf5' },
  { value: '#1b2e26', label: 'Chalkboard', swatch: '#1b2e26' },
  { value: '#0f172a', label: 'Midnight', swatch: '#0f172a' },
];

interface DrawFloatingTopControlsProps {
  gridEnabled: boolean;
  gridStyle: GridStyleMode;
  snapToGrid: boolean;
  canvasBg?: string;
  onChangeCanvasBg?: (bg: string) => void;
  slideCount?: number;
  onStartSlides?: () => void;
  onExportSlidesPdf?: () => void;
  elementCount: number;
  activeStrokeColor: string;
  showStyleToggle: boolean;
  propertiesOpen: boolean;
  onToggleProperties: () => void;
  onCycleGridMode: () => void;
  onToggleSnap: () => void;
  onOpenFile: () => void;
  onImportExcalidraw: () => void;
  onSaveJson: () => void;
  onExportExcalidraw: () => void;
  onExportPng: () => void;
  onCopyPng: () => void;
  onExportSvg: () => void;
  onAutoLayoutBoard: (dir: 'LR' | 'TB') => void;
  canResetLayout?: boolean;
  onResetLayout?: () => void;
  onInsertTemplate: (tpl: DiagramTemplate) => void;
  onRequestClear: () => void;
}

/**
 * Minimal, full-bleed floating corner pills (Menu on top-left, Export/Style on top-right)
 * aligned on the exact same row as the centered DrawToolbar — zero stacked top bar bloat.
 */
export const DrawStudioHeader = memo(function DrawStudioHeader({
  gridEnabled,
  gridStyle,
  snapToGrid,
  canvasBg = '',
  onChangeCanvasBg,
  slideCount = 0,
  onStartSlides,
  onExportSlidesPdf,
  elementCount,
  activeStrokeColor,
  showStyleToggle,
  propertiesOpen,
  onToggleProperties,
  onCycleGridMode,
  onToggleSnap,
  onOpenFile,
  onImportExcalidraw,
  onSaveJson,
  onExportExcalidraw,
  onExportPng,
  onCopyPng,
  onExportSvg,
  onAutoLayoutBoard,
  canResetLayout,
  onResetLayout,
  onInsertTemplate,
  onRequestClear,
}: DrawFloatingTopControlsProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [templatesExpanded, setTemplatesExpanded] = useState(false);
  const [coloringExpanded, setColoringExpanded] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [canvasFocusLocked, setCanvasFocusLocked] = useState<boolean>(() =>
    typeof window !== 'undefined' ? Boolean((window as any).__luminaCanvasFocusLocked) : false
  );
  const menuRef = useRef<HTMLDivElement>(null);
  const exportRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    (window as any).__luminaCanvasFocusLocked = canvasFocusLocked;
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.canvasFocusLocked = canvasFocusLocked ? 'true' : 'false';
    }
    window.dispatchEvent(
      new CustomEvent('lumina-canvas-focus-lock', { detail: { locked: canvasFocusLocked } })
    );
  }, [canvasFocusLocked]);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined') {
        (window as any).__luminaCanvasFocusLocked = false;
      }
      if (typeof document !== 'undefined') {
        delete document.documentElement.dataset.canvasFocusLocked;
      }
    };
  }, []);

  useEffect(() => {
    if (!menuOpen && !exportOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuOpen && menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
        setTemplatesExpanded(false);
        setColoringExpanded(false);
      }
      if (exportOpen && exportRef.current && !exportRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [exportOpen, menuOpen]);

  const pillBtnCls =
    'w-[30px] h-[30px] box-border rounded-[10px] bg-[var(--bg-panel)] border border-[var(--border-main)] shadow-md backdrop-blur-md flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)] cursor-pointer transition-colors shrink-0';

  const menuItemCls =
    'w-full px-2.5 py-1.5 rounded-lg flex items-center gap-2 text-xs text-[var(--text-main)] hover:bg-[var(--bg-hover)] cursor-pointer text-left transition-colors';

  const popoverCls =
    'absolute top-[36px] rounded-xl bg-[var(--bg-panel)] border border-[var(--border-main)] shadow-xl p-1.5 space-y-0.5 z-50';

  const gridLabel = !gridEnabled ? 'Clean' : gridStyle === 'dots' ? 'Dots' : 'Lines';

  return (
    <>
      {/* Top-Left: Compact Floating Menu Pill */}
      <div ref={menuRef} className="pointer-events-auto absolute top-2 left-2.5 z-30 select-none">
        <button
          type="button"
          onClick={() => {
            setExportOpen(false);
            setMenuOpen((v) => !v);
          }}
          data-lumina-tooltip="Canvas menu, grid, layout & templates"
          aria-label="Canvas menu"
          aria-expanded={menuOpen}
          className={`${pillBtnCls} ${menuOpen ? 'border-[var(--text-accent)] text-[var(--text-accent)]' : ''}`}
        >
          <Menu className="w-3.5 h-3.5" />
        </button>

        {menuOpen && (
          <div className={`${popoverCls} left-0 w-60`}>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onOpenFile();
              }}
              className={menuItemCls}
            >
              <FolderOpen className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              <span>Open (.json / .canvas)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onImportExcalidraw();
              }}
              className={menuItemCls}
            >
              <FileUp className="w-3.5 h-3.5 text-[var(--text-accent)]" />
              <span>Import .excalidraw</span>
            </button>
            <div className="my-1 border-t border-[var(--border-subtle)]" />
            <button type="button" onClick={onCycleGridMode} className={menuItemCls}>
              <Grid className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              <span className="flex-1">Grid surface</span>
              <span className="text-[11px] font-mono tabular-nums text-[var(--text-accent)]">
                {gridLabel}
              </span>
            </button>
            <button type="button" onClick={onToggleSnap} className={menuItemCls}>
              <Magnet className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              <span className="flex-1">Snap to grid</span>
              <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)]">
                {snapToGrid ? 'On' : 'Off'}
              </span>
            </button>
            <button
              type="button"
              disabled={elementCount < 2}
              onClick={() => {
                setMenuOpen(false);
                onAutoLayoutBoard('LR');
              }}
              className={`${menuItemCls} disabled:opacity-40 disabled:cursor-not-allowed`}
            >
              <Workflow className="w-3.5 h-3.5 text-[var(--text-accent)]" />
              <span>Auto-tidy layout</span>
            </button>
            {canResetLayout && onResetLayout && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onResetLayout();
                }}
                className={`${menuItemCls} text-amber-500 font-medium`}
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span>Reset layout</span>
              </button>
            )}
            <div className="my-1 border-t border-[var(--border-subtle)]" />
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setColoringExpanded(false);
                  setTemplatesExpanded((v) => !v);
                }}
                className={`${menuItemCls} ${templatesExpanded ? 'bg-[var(--bg-hover)] text-[var(--text-accent)]' : ''}`}
              >
                <LayoutTemplate className="w-3.5 h-3.5 text-[var(--text-accent)]" />
                <span className="flex-1">Templates</span>
                <span className="text-[11px] font-mono text-[var(--text-muted)]">›</span>
              </button>
              {templatesExpanded && (
                <div className="absolute left-full top-0 ml-1.5 z-50">
                  <DrawTemplatesMenu
                    onSelect={(tpl) => {
                      setMenuOpen(false);
                      setTemplatesExpanded(false);
                      onInsertTemplate(tpl);
                    }}
                  />
                </div>
              )}
            </div>
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setTemplatesExpanded(false);
                  setColoringExpanded((v) => !v);
                }}
                className={`${menuItemCls} ${coloringExpanded ? 'bg-[var(--bg-hover)] text-[var(--text-accent)]' : ''}`}
              >
                <Palette className="w-3.5 h-3.5 text-[var(--text-accent)]" />
                <span className="flex-1">Coloring pages</span>
                <span className="text-[11px] font-mono text-[var(--text-muted)]">›</span>
              </button>
              {coloringExpanded && (
                <div className="absolute left-full top-0 ml-1.5 z-50">
                  <DrawTemplatesMenu
                    variant="coloring"
                    onSelect={(tpl) => {
                      setMenuOpen(false);
                      setColoringExpanded(false);
                      onInsertTemplate(tpl);
                    }}
                  />
                </div>
              )}
            </div>
            {onChangeCanvasBg && (
              <div className="px-2 py-1.5">
                <div className="text-[10px] font-medium text-[var(--text-muted)] mb-1">Paper tint</div>
                <div className="flex items-center gap-1.5">
                  {PAPER_TINT_PRESETS.map((p) => {
                    const active = (canvasBg || '') === p.value;
                    return (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => onChangeCanvasBg(p.value)}
                        data-lumina-tooltip={p.label}
                        aria-label={`Paper tint: ${p.label}`}
                        className={`w-5 h-5 rounded-md border cursor-pointer transition-transform ${
                          active
                            ? 'ring-2 ring-[var(--text-accent)] ring-offset-1 ring-offset-[var(--bg-panel)] scale-105 border-transparent'
                            : 'border-[var(--border-main)] hover:scale-105'
                        }`}
                        style={{ backgroundColor: p.swatch }}
                      />
                    );
                  })}
                </div>
              </div>
            )}
            {onStartSlides && slideCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onStartSlides();
                }}
                className={menuItemCls}
              >
                <Play className="w-3.5 h-3.5 text-[var(--text-accent)]" />
                <span className="flex-1">Present slides</span>
                <span className="text-[10px] font-mono text-[var(--text-muted)]">{slideCount}</span>
              </button>
            )}
            <div className="my-1 border-t border-[var(--border-subtle)]" />
            <button
              type="button"
              disabled={elementCount === 0}
              onClick={() => {
                setMenuOpen(false);
                onRequestClear();
              }}
              className={`${menuItemCls} text-rose-500 disabled:opacity-40 disabled:cursor-not-allowed`}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear canvas</span>
            </button>
          </div>
        )}
      </div>

      {/* Top-Right: Canvas Focus Lock + Compact Style Toggle + Export Pill */}
      <div className="pointer-events-auto absolute top-2 right-2.5 z-30 flex items-center gap-1 select-none">
        <button
          type="button"
          onClick={() => setCanvasFocusLocked((v) => !v)}
          data-lumina-tooltip={
            canvasFocusLocked
              ? 'Canvas focus locked — click to unlock'
              : 'Lock focus inside Canvas (blocks outside shortcuts)'
          }
          aria-label={canvasFocusLocked ? 'Unlock Canvas focus' : 'Lock Canvas focus'}
          aria-pressed={canvasFocusLocked}
          data-testid="canvas-focus-lock-btn"
          className={`w-[30px] h-[30px] box-border rounded-[10px] border shadow-md backdrop-blur-md flex items-center justify-center cursor-pointer transition-colors shrink-0 ${
            canvasFocusLocked
              ? 'bg-[var(--text-accent)] border-[var(--text-accent)] text-white'
              : 'bg-[var(--bg-panel)] border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)]'
          }`}
        >
          {canvasFocusLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
        </button>

        {showStyleToggle && !propertiesOpen && (
          <button
            type="button"
            onClick={onToggleProperties}
            data-lumina-tooltip="Show style inspector"
            aria-label="Show style inspector"
            className="h-[30px] box-border px-2 rounded-[10px] bg-[var(--bg-panel)] border border-[var(--border-main)] shadow-md backdrop-blur-md flex items-center gap-1.5 text-[var(--text-main)] hover:bg-[var(--bg-hover)] cursor-pointer transition-colors"
          >
            <span
              className="w-2.5 h-2.5 rounded-sm border border-[var(--border-main)] shrink-0"
              style={{ backgroundColor: activeStrokeColor }}
            />
            <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--text-muted)]" />
          </button>
        )}

        <div ref={exportRef} className="relative">
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              setExportOpen((v) => !v);
            }}
            data-lumina-tooltip="Export PNG, SVG, or scene file"
            aria-label="Export options"
            aria-expanded={exportOpen}
            className={`${pillBtnCls} ${exportOpen ? 'border-[var(--text-accent)] text-[var(--text-accent)]' : ''}`}
          >
            <Download className="w-3.5 h-3.5" />
          </button>

          {exportOpen && (
            <div className={`${popoverCls} right-0 w-52`}>
              <button
                type="button"
                disabled={elementCount === 0}
                onClick={() => {
                  setExportOpen(false);
                  onExportPng();
                }}
                className={`${menuItemCls} disabled:opacity-40 disabled:cursor-not-allowed`}
              >
                <ImageIcon className="w-3.5 h-3.5 text-[var(--text-accent)]" />
                <span>Export PNG (2x)</span>
              </button>
              <button
                type="button"
                disabled={elementCount === 0}
                onClick={() => {
                  setExportOpen(false);
                  onCopyPng();
                }}
                className={`${menuItemCls} disabled:opacity-40 disabled:cursor-not-allowed`}
              >
                <ClipboardCopy className="w-3.5 h-3.5 text-[var(--text-accent)]" />
                <span>Copy PNG to clipboard</span>
              </button>
              <button
                type="button"
                disabled={elementCount === 0}
                onClick={() => {
                  setExportOpen(false);
                  onExportSvg();
                }}
                className={`${menuItemCls} disabled:opacity-40 disabled:cursor-not-allowed`}
              >
                <FileCode2 className="w-3.5 h-3.5 text-[var(--text-accent)]" />
                <span>Export vector SVG</span>
              </button>
              {onExportSlidesPdf && (
                <button
                  type="button"
                  disabled={elementCount === 0}
                  onClick={() => {
                    setExportOpen(false);
                    onExportSlidesPdf();
                  }}
                  className={`${menuItemCls} disabled:opacity-40 disabled:cursor-not-allowed`}
                >
                  <FileUp className="w-3.5 h-3.5 text-[var(--text-accent)]" />
                  <span>{slideCount > 0 ? `Export ${slideCount} slides (PDF)` : 'Export board as PDF'}</span>
                </button>
              )}
              <div className="my-1 border-t border-[var(--border-subtle)]" />
              <button
                type="button"
                onClick={() => {
                  setExportOpen(false);
                  onSaveJson();
                }}
                className={menuItemCls}
              >
                <FileJson className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                <span>Download .lumina.json</span>
              </button>
              <button
                type="button"
                disabled={elementCount === 0}
                onClick={() => {
                  setExportOpen(false);
                  onExportExcalidraw();
                }}
                className={`${menuItemCls} disabled:opacity-40 disabled:cursor-not-allowed`}
              >
                <FileJson className="w-3.5 h-3.5 text-[var(--text-accent)]" />
                <span>Export .excalidraw</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </>
  );
});

interface DrawBottomBarProps {
  zoom: number;
  canUndo: boolean;
  canRedo: boolean;
  elementCount: number;
  containerWidth: number;
  gridEnabled: boolean;
  gridStyle: GridStyleMode;
  minimapOpen: boolean;
  layersOpen: boolean;
  onCycleGridMode: () => void;
  onToggleLayers: () => void;
  onToggleMinimap: () => void;
  onOpenSearch: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetZoom: () => void;
  onZoomToFit: () => void;
  onToggleShortcuts: () => void;
}

export const DrawBottomBar = memo(function DrawBottomBar({
  zoom,
  canUndo,
  canRedo,
  elementCount,
  containerWidth,
  gridEnabled,
  gridStyle,
  minimapOpen,
  layersOpen,
  onCycleGridMode,
  onToggleLayers,
  onToggleMinimap,
  onOpenSearch,
  onUndo,
  onRedo,
  onZoomIn,
  onZoomOut,
  onResetZoom,
  onZoomToFit,
  onToggleShortcuts,
}: DrawBottomBarProps) {
  const surfaceModeLabel = !gridEnabled
    ? 'Clean'
    : gridStyle === 'dots'
      ? 'Dots'
      : gridStyle === 'ruled'
        ? 'Ruled Paper'
        : 'Lines';
  const ultraNarrow = containerWidth < 460;
  const dockCls =
    'flex items-center gap-0.5 h-[30px] box-border px-1 rounded-[10px] bg-[var(--bg-panel)] border border-[var(--border-main)] shadow-[0_8px_22px_-6px_rgba(0,0,0,0.32)] backdrop-blur-md';
  const btnCls =
    'w-6 h-6 rounded-md flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed transition-[background-color,color,transform] duration-150 active:scale-[0.94]';

  return (
    <div className="pointer-events-none absolute bottom-2 inset-x-2.5 z-20 flex items-center justify-between gap-2 select-none">
      {/* Unified Bottom-Left Dock: Undo/Redo + Stepped Zoom */}
      <div className={`pointer-events-auto ${dockCls}`}>
        <button
          type="button"
          disabled={!canUndo}
          onClick={onUndo}
          data-lumina-tooltip="Undo (Ctrl+Z)"
          aria-label="Undo"
          className={btnCls}
        >
          <Undo2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          disabled={!canRedo}
          onClick={onRedo}
          data-lumina-tooltip="Redo (Ctrl+Y)"
          aria-label="Redo"
          className={btnCls}
        >
          <Redo2 className="w-3.5 h-3.5" />
        </button>
        <div className="w-px h-4 bg-[var(--border-subtle)] mx-0.5" />
        <button
          type="button"
          onClick={onZoomOut}
          data-lumina-tooltip="Zoom out (-10%)"
          aria-label="Zoom out"
          className={btnCls}
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onResetZoom}
          onDoubleClick={(e) => {
            e.stopPropagation();
            if (elementCount > 0) onZoomToFit();
          }}
          data-lumina-tooltip="Click: 100% · Double-click: Fit all (Ctrl+0)"
          className="min-w-[44px] h-7 px-1 rounded-lg text-[11px] font-mono tabular-nums text-[var(--text-main)] hover:bg-[var(--bg-hover)] cursor-pointer transition-colors"
        >
          {Math.round(zoom * 100)}%
        </button>
        <button
          type="button"
          onClick={onZoomIn}
          data-lumina-tooltip="Zoom in (+10%)"
          aria-label="Zoom in"
          className={btnCls}
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
        {!ultraNarrow && (
          <button
            type="button"
            onClick={onZoomToFit}
            disabled={elementCount === 0}
            data-lumina-tooltip="Zoom to fit content (Shift+1)"
            aria-label="Zoom to fit"
            className={btnCls}
          >
            <Scan className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Unified Bottom-Right Dock: Surface, Layers, Search, Minimap, Shortcuts (158px exact match with Minimap) */}
      <div
        className={`pointer-events-auto ${dockCls} ${
          !ultraNarrow ? 'w-[158px] box-border justify-between' : ''
        }`}
      >
        <button
          type="button"
          onClick={onCycleGridMode}
          data-lumina-tooltip={`Canvas surface: ${surfaceModeLabel} (click to switch)`}
          aria-label={`Canvas surface: ${surfaceModeLabel}`}
          className={`${btnCls} ${
            gridEnabled ? 'bg-[var(--bg-active)] text-[var(--text-accent)]' : ''
          }`}
        >
          {!gridEnabled ? (
            <span className="w-3.5 h-3.5 rounded-[3px] border-[1.5px] border-current block" />
          ) : gridStyle === 'dots' ? (
            <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">
              <circle cx="3" cy="3" r="1.25" />
              <circle cx="7" cy="3" r="1.25" />
              <circle cx="11" cy="3" r="1.25" />
              <circle cx="3" cy="7" r="1.25" />
              <circle cx="7" cy="7" r="1.25" />
              <circle cx="11" cy="7" r="1.25" />
              <circle cx="3" cy="11" r="1.25" />
              <circle cx="7" cy="11" r="1.25" />
              <circle cx="11" cy="11" r="1.25" />
            </svg>
          ) : (
            <Grid className="w-3.5 h-3.5" />
          )}
        </button>
        {!ultraNarrow && (
          <>
            <button
              type="button"
              onClick={onToggleLayers}
              data-lumina-tooltip={layersOpen ? 'Hide layers (Ctrl+Shift+O)' : 'Layers & groups (Ctrl+Shift+O)'}
              aria-label="Toggle layers panel"
              aria-pressed={layersOpen}
              className={`${btnCls} ${
                layersOpen ? 'bg-[var(--bg-active)] text-[var(--text-accent)]' : ''
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={elementCount === 0}
              onClick={onOpenSearch}
              data-lumina-tooltip="Find node or card on canvas (Ctrl+F)"
              aria-label="Find on canvas"
              className={btnCls}
            >
              <Search className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onToggleMinimap}
              data-lumina-tooltip={minimapOpen ? 'Hide minimap' : 'Show canvas minimap'}
              aria-label="Toggle canvas minimap"
              aria-pressed={minimapOpen}
              className={`${btnCls} ${
                minimapOpen ? 'bg-[var(--bg-active)] text-[var(--text-accent)]' : ''
              }`}
            >
              <MapIcon className="w-3.5 h-3.5" />
            </button>
          </>
        )}
        <button
          type="button"
          onClick={onToggleShortcuts}
          data-lumina-tooltip="Canvas keyboard & touch shortcuts (?)"
          aria-label="Canvas keyboard shortcuts"
          className={btnCls}
        >
          <HelpCircle className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
});
