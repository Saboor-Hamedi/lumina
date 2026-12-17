import type React from 'react';
import { DrawCommandPalette, type DrawCommandPaletteProps } from './DrawCommandPalette';
import { DrawConfirmModal } from './DrawConfirmModal';
import { DrawContextMenu, type CanvasContextMenuState } from './DrawContextMenu';
import { DrawShortcutsPopover } from './DrawShortcutsPopover';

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
    </>
  );
}
