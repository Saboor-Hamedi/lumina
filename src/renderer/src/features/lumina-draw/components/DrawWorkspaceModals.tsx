import type React from 'react';
import { Minimize2, Undo2 } from 'lucide-react';
import { DrawCommandPalette, type DrawCommandPaletteProps } from './DrawCommandPalette';
import { DrawConfirmModal } from './DrawConfirmModal';
import { DrawContextMenu, type CanvasContextMenuState } from './DrawContextMenu';
import { DrawShortcutsPopover } from './DrawShortcutsPopover';
import { DrawSlideDeck } from './DrawSlideDeck';
import type { DrawElement } from '../types/draw';

/**
 * Portal/overlay modals, hidden file pickers, and canvas context menu for `LuminaDrawWorkspace`.
 * Extracted so the workspace coordinator stays strictly under 700 lines.
 */

interface DrawWorkspaceModalsProps {
  activeDisplayName: string;
  contextMenu: CanvasContextMenuState | null;
  confirmClearOpen: boolean;
  shortcutsOpen: boolean;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  excalidrawInputRef: React.RefObject<HTMLInputElement | null>;
  imageInputRef: React.RefObject<HTMLInputElement | null>;
  onCloseContextMenu: () => void;
  onRename: () => void;
  onEditText: () => void;
  onDuplicate: () => void;
  onCopyStyle: () => void;
  onPasteStyle: () => void;
  onGroup: () => void;
  onUngroup: () => void;
  onEnterGroup: () => void;
  onExitGroup: () => void;
  onReorder: (dir: 'front' | 'forward' | 'backward' | 'back') => void;
  onToggleLock: () => void;
  onHideSelection: () => void;
  onExportSelectionPng: () => void;
  onExportSelectionSvg: () => void;
  onResetLayout: () => void;
  onDelete: () => void;
  onSelectAll: () => void;
  onZoomToFit: () => void;
  onToggleLayers: () => void;
  onOpenFileChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onInsertImageFile: (file: File) => void;
  onConfirmClear: () => void;
  onCancelClear: () => void;
  onCloseShortcuts: () => void;
  focusMode?: boolean;
  onExitFocusMode?: () => void;
  clearedUndoVisible?: boolean;
  onUndoClear?: () => void;
  onDismissClearBanner?: () => void;
  slideMode?: boolean;
  slideFrames?: DrawElement[];
  slideIndex?: number;
  onChangeSlide?: (idx: number) => void;
  onExportSlidesPdf?: () => void;
  onExitSlides?: () => void;
  commandPalette: DrawCommandPaletteProps;
}

export function DrawWorkspaceModals({
  activeDisplayName,
  contextMenu,
  confirmClearOpen,
  shortcutsOpen,
  fileInputRef,
  excalidrawInputRef,
  imageInputRef,
  onCloseContextMenu,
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
  onOpenFileChange,
  onInsertImageFile,
  onConfirmClear,
  onCancelClear,
  onCloseShortcuts,
  focusMode = false,
  onExitFocusMode,
  clearedUndoVisible = false,
  onUndoClear,
  onDismissClearBanner,
  slideMode = false,
  slideFrames = [],
  slideIndex = 0,
  onChangeSlide,
  onExportSlidesPdf,
  onExitSlides,
  commandPalette,
}: DrawWorkspaceModalsProps) {
  return (
    <>
      <DrawContextMenu
        menu={contextMenu}
        onClose={onCloseContextMenu}
        onRename={onRename}
        onEditText={onEditText}
        onDuplicate={onDuplicate}
        onCopyStyle={onCopyStyle}
        onPasteStyle={onPasteStyle}
        onGroup={onGroup}
        onUngroup={onUngroup}
        onEnterGroup={onEnterGroup}
        onExitGroup={onExitGroup}
        onReorder={onReorder}
        onToggleLock={onToggleLock}
        onHideSelection={onHideSelection}
        onExportSelectionPng={onExportSelectionPng}
        onExportSelectionSvg={onExportSelectionSvg}
        onResetLayout={onResetLayout}
        onDelete={onDelete}
        onSelectAll={onSelectAll}
        onZoomToFit={onZoomToFit}
        onToggleLayers={onToggleLayers}
      />

      <input
        ref={fileInputRef}
        type="file"
        accept=".json,.excalidraw,.canvas"
        onChange={onOpenFileChange}
        className="hidden"
      />
      <input
        ref={excalidrawInputRef}
        type="file"
        accept=".excalidraw,.json"
        onChange={onOpenFileChange}
        className="hidden"
      />
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) onInsertImageFile(f);
        }}
        className="hidden"
      />

      <DrawConfirmModal
        open={confirmClearOpen}
        title={`Clear "${activeDisplayName}"?`}
        description="This removes all elements from this board. You can still undo right after clearing."
        confirmLabel="Clear board"
        variant="danger"
        onConfirm={onConfirmClear}
        onCancel={onCancelClear}
      />

      <DrawShortcutsPopover open={shortcutsOpen} onClose={onCloseShortcuts} />
      <DrawCommandPalette {...commandPalette} />

      {/* Minimal floating exit pill when in Focus / Presentation Mode (Shift+F) */}
      {focusMode && !slideMode && onExitFocusMode && (
        <button
          type="button"
          onClick={onExitFocusMode}
          data-lumina-tooltip="Exit presentation mode (Esc)"
          className="absolute top-3 right-3 z-40 h-7 px-2.5 rounded-full bg-[var(--bg-panel)]/85 hover:bg-[var(--bg-panel)] border border-[var(--border-main)] shadow-md backdrop-blur-md text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-main)] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
        >
          <Minimize2 className="w-3 h-3" />
          <span>Exit Focus</span>
          <kbd className="text-[9.5px] font-mono opacity-65">Esc</kbd>
        </button>
      )}

      {/* Kid-friendly 1-click Undo banner shown right after clearing a board */}
      {clearedUndoVisible && onUndoClear && (
        <div className="pointer-events-none absolute bottom-14 inset-x-0 z-40 flex justify-center">
          <div className="pointer-events-auto flex items-center gap-2.5 h-8 px-3 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-main)] shadow-lg backdrop-blur-md text-xs text-[var(--text-main)]">
            <span className="text-[var(--text-muted)]">Board cleared</span>
            <button
              type="button"
              onClick={onUndoClear}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--text-accent)] text-white text-[11px] font-medium hover:opacity-90 cursor-pointer transition-opacity"
            >
              <Undo2 className="w-3 h-3" />
              <span>Undo</span>
            </button>
            {onDismissClearBanner && (
              <button
                type="button"
                onClick={onDismissClearBanner}
                aria-label="Dismiss"
                className="text-[var(--text-faint)] hover:text-[var(--text-main)] text-xs cursor-pointer px-0.5"
              >
                ×
              </button>
            )}
          </div>
        </div>
      )}
      {slideMode && onChangeSlide && onExportSlidesPdf && onExitSlides && (
        <DrawSlideDeck
          active={slideMode}
          frames={slideFrames}
          slideIndex={slideIndex}
          onChangeSlide={onChangeSlide}
          onExportPdf={onExportSlidesPdf}
          onExit={onExitSlides}
        />
      )}
    </>
  );
}
