import { useEffect, useRef } from 'react';
import { getActiveShortcut, matchesShortcutEvent } from '../../../core/shortcuts/defaultShortcuts';
import { useSettingsStore } from '../../../core/store/SettingStore';
import { TOOL_LIST } from '../constants/defaults';
import { syncBoundConnectors } from '../geometry/arrows';
import type { DrawElement, StyleConfig, ToolId } from '../types/draw';

export const LUMINA_DRAW_CLIPBOARD_PREFIX = '__LUMINA_DRAW_CLIPBOARD_V1__:';

/** Shared module-level clipboard so copying in one canvas tab/file can paste into another. */
let sharedDrawClipboard: DrawElement[] = [];
/** Shared Format Painter style clipboard (Ctrl+Alt+C / Ctrl+Alt+V). */
let sharedCopiedStyle: Partial<StyleConfig> | null = null;
let pendingPasteFallbackTimer: number | null = null;

export function copyStyleFromElement(el: DrawElement): Partial<StyleConfig> {
  sharedCopiedStyle = {
    strokeColor: el.strokeColor,
    backgroundColor: el.backgroundColor,
    fillStyle: el.fillStyle,
    strokeWidth: el.strokeWidth,
    strokeStyle: el.strokeStyle,
    roughness: el.roughness,
    roundness: el.roundness,
    opacity: el.opacity,
    fontFamily: el.fontFamily,
    fontSize: el.fontSize,
    textAlign: el.textAlign,
    startArrowhead: el.startArrowhead,
    endArrowhead: el.endArrowhead,
    elbowed: el.elbowed,
  };
  return { ...sharedCopiedStyle };
}

export function getCopiedStyle(): Partial<StyleConfig> | null {
  return sharedCopiedStyle ? { ...sharedCopiedStyle } : null;
}

export function hasCopiedStyle(): boolean {
  return sharedCopiedStyle !== null;
}

function cloneClipboardList(elements: DrawElement[]): DrawElement[] {
  return elements.map((el) => ({
    ...el,
    points: el.points ? el.points.map((p) => ({ ...p })) : undefined,
    pressures: el.pressures ? [...el.pressures] : undefined,
    curvePoint: el.curvePoint ? { ...el.curvePoint } : el.curvePoint,
    startBinding: el.startBinding ? { ...el.startBinding } : el.startBinding,
    endBinding: el.endBinding ? { ...el.endBinding } : el.endBinding,
    groupIds: el.groupIds ? [...el.groupIds] : undefined,
  }));
}

export function getSharedDrawClipboard(): DrawElement[] {
  return cloneClipboardList(sharedDrawClipboard);
}

export function setSharedDrawClipboard(elements: DrawElement[]): void {
  sharedDrawClipboard = cloneClipboardList(elements);
}

export function serializeClipboardElements(elements: DrawElement[]): string {
  return `${LUMINA_DRAW_CLIPBOARD_PREFIX}${JSON.stringify(cloneClipboardList(elements))}`;
}

export function parseClipboardElements(raw: string): DrawElement[] | null {
  if (!raw || !raw.startsWith(LUMINA_DRAW_CLIPBOARD_PREFIX)) return null;
  try {
    const parsed = JSON.parse(raw.slice(LUMINA_DRAW_CLIPBOARD_PREFIX.length));
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    return parsed as DrawElement[];
  } catch {
    return null;
  }
}

export function notifyNativePasteHandled(): void {
  if (pendingPasteFallbackTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(pendingPasteFallbackTimer);
    pendingPasteFallbackTimer = null;
  }
}

interface UseDrawKeyboardArgs {
  enabled: boolean;
  elementsRef: React.MutableRefObject<DrawElement[]>;
  selectedIds: string[];
  selectedElements: DrawElement[];
  editingGroupId: string | null;
  viewportSize: { width: number; height: number };
  setSelectedIds: React.Dispatch<React.SetStateAction<string[]>>;
  setActiveTool: (tool: ToolId) => void;
  setToolLocked: React.Dispatch<React.SetStateAction<boolean>>;
  setSpacePressed: React.Dispatch<React.SetStateAction<boolean>>;
  setShortcutsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  undo: () => boolean;
  redo: () => boolean;
  deleteSelection: () => void;
  duplicateSelection: (list?: DrawElement[]) => void;
  reorderSelection: (dir: 'front' | 'forward' | 'backward' | 'back') => void;
  onGroup: () => void;
  onUngroup: () => void;
  onExitGroup: () => void;
  onToggleLockElements: () => void;
  onToggleLayers?: () => void;
  onToggleProperties?: () => void;
  onCopyStyle?: () => void;
  onPasteStyle?: () => void;
  onRenameSelected?: () => void;
  onEditSelectedText?: () => void;
  onOpenSearch?: () => void;
  onOpenCommandPalette?: () => void;
  onToggleFocusMode?: () => void;
  focusMode?: boolean;
  applyChange: (updater: (prev: DrawElement[]) => DrawElement[]) => void;
  resetZoom: (w: number, h: number) => void;
  zoomToFit: (elements: DrawElement[], w: number, h: number) => void;
  onNotify?: (title: string, description: string, variant?: 'info' | 'warning' | 'error') => void;
}

export function useDrawKeyboard(args: UseDrawKeyboardArgs) {
  const argsRef = useRef(args);
  argsRef.current = args;

  useEffect(() => {
    if (!args.enabled) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const a = argsRef.current;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }

      if (e.code === 'Space' && !e.repeat) {
        a.setSpacePressed(true);
        return;
      }

      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) a.redo();
        else a.undo();
        return;
      }
      if (mod && key === 'y') {
        e.preventDefault();
        a.redo();
        return;
      }
      const customShortcuts = useSettingsStore.getState?.()?.settings?.shortcuts;
      const hitShortcut = (id: string) =>
        matchesShortcutEvent(e, getActiveShortcut(id, customShortcuts));

      if (hitShortcut('canvasUngroup') || (mod && e.shiftKey && key === 'g')) {
        e.preventDefault();
        e.stopPropagation();
        a.onUngroup();
        return;
      }
      if (hitShortcut('canvasGroup') || (mod && !e.shiftKey && key === 'g')) {
        e.preventDefault();
        a.onGroup();
        return;
      }
      if (hitShortcut('canvasLock') || (mod && e.shiftKey && key === 'l')) {
        e.preventDefault();
        a.onToggleLockElements();
        return;
      }
      if (hitShortcut('canvasLayers') || (mod && e.shiftKey && key === 'o')) {
        if (a.onToggleLayers) {
          e.preventDefault();
          a.onToggleLayers();
        }
        return;
      }
      if (hitShortcut('canvasDuplicate')) {
        e.preventDefault();
        e.stopPropagation();
        if (a.selectedElements.length > 0) {
          a.duplicateSelection();
        }
        return;
      }
      if ((hitShortcut('canvasCommandPalette') || (mod && key === 'k')) && a.onOpenCommandPalette) {
        e.preventDefault();
        a.onOpenCommandPalette();
        return;
      }
      if (hitShortcut('canvasZoomReset')) {
        e.preventDefault();
        a.resetZoom(a.viewportSize.width, a.viewportSize.height);
        return;
      }
      if (hitShortcut('canvasZoomFit') || (e.shiftKey && e.key === '!')) {
        e.preventDefault();
        a.zoomToFit(a.elementsRef.current, a.viewportSize.width, a.viewportSize.height);
        return;
      }
      if (hitShortcut('canvasBringFront')) {
        e.preventDefault();
        a.reorderSelection('front');
        return;
      }
      if (hitShortcut('canvasSendBack')) {
        e.preventDefault();
        a.reorderSelection('back');
        return;
      }
      if (hitShortcut('canvasKeepTool')) {
        e.preventDefault();
        a.setToolLocked((v) => !v);
        return;
      }
      if (hitShortcut('canvasInspector') && a.onToggleProperties) {
        e.preventDefault();
        a.onToggleProperties();
        return;
      }
      if (hitShortcut('canvasFocusMode') && a.onToggleFocusMode) {
        e.preventDefault();
        a.onToggleFocusMode();
        return;
      }

      // Check customizable Canvas tool shortcuts from Settings -> Shortcuts
      const canvasToolMap: Array<[string, ToolId]> = [
        ['canvasHand', 'hand'],
        ['canvasSelect', 'select'],
        ['canvasRectangle', 'rectangle'],
        ['canvasDiamond', 'diamond'],
        ['canvasEllipse', 'ellipse'],
        ['canvasArrow', 'arrow'],
        ['canvasLine', 'line'],
        ['canvasFrame', 'frame'],
        ['canvasSticky', 'sticky'],
        ['canvasCard', 'card'],
        ['canvasDraw', 'freedraw'],
        ['canvasFill', 'fill'],
        ['canvasText', 'text'],
        ['canvasEraser', 'eraser'],
        ['canvasLaser', 'laser'],
      ];
      for (const [shortcutId, toolId] of canvasToolMap) {
        if (hitShortcut(shortcutId)) {
          e.preventDefault();
          a.setActiveTool(toolId);
          return;
        }
      }

      if (mod && key === 'a') {
        e.preventDefault();
        a.setSelectedIds(a.elementsRef.current.filter((el) => !el.isHidden).map((el) => el.id));
        return;
      }
      if (mod && e.altKey && key === 'c') {
        if (a.selectedElements.length > 0 && a.onCopyStyle) {
          e.preventDefault();
          a.onCopyStyle();
        }
        return;
      }
      if (mod && e.altKey && key === 'v') {
        if (a.selectedElements.length > 0 && a.onPasteStyle) {
          e.preventDefault();
          a.onPasteStyle();
        }
        return;
      }
      if (mod && key === 'c') {
        if (a.selectedElements.length > 0) {
          e.preventDefault();
          setSharedDrawClipboard(a.selectedElements);
          const payload = serializeClipboardElements(a.selectedElements);
          if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
            void navigator.clipboard.writeText(payload).catch(() => {});
          }
          a.onNotify?.('Copied', `${a.selectedElements.length} element(s) copied`, 'info');
        }
        return;
      }
      if (mod && key === 'v') {
        // Allow native `paste` event to run first (for images & cross-vault system clipboard).
        // If a non-editable canvas doesn't dispatch `paste`, fall back to shared in-memory clipboard.
        if (sharedDrawClipboard.length > 0 && typeof window !== 'undefined') {
          notifyNativePasteHandled();
          pendingPasteFallbackTimer = window.setTimeout(() => {
            pendingPasteFallbackTimer = null;
            const cached = getSharedDrawClipboard();
            if (cached.length > 0) {
              argsRef.current.duplicateSelection(cached);
            }
          }, 60);
        }
        return;
      }
      if (mod && key === 'd') {
        if (a.selectedElements.length > 0) {
          e.preventDefault();
          a.duplicateSelection();
        }
        return;
      }
      if (mod && key === 'f') {
        if (a.onOpenSearch) {
          e.preventDefault();
          a.onOpenSearch();
        }
        return;
      }
      if (mod && key === 'k' && a.onOpenCommandPalette) {
        e.preventDefault();
        a.onOpenCommandPalette();
        return;
      }
      if (mod && key === '0') {
        e.preventDefault();
        a.resetZoom(a.viewportSize.width, a.viewportSize.height);
        return;
      }
      if (mod && e.key === ']') {
        e.preventDefault();
        a.reorderSelection('front');
        return;
      }
      if (mod && e.key === '[') {
        e.preventDefault();
        a.reorderSelection('back');
        return;
      }
      if (e.shiftKey && e.key === '!') {
        e.preventDefault();
        a.zoomToFit(a.elementsRef.current, a.viewportSize.width, a.viewportSize.height);
        return;
      }
      if (mod) return;

      if (e.key === 'F2' && a.selectedIds.length > 0 && a.onRenameSelected) {
        e.preventDefault();
        a.onRenameSelected();
        return;
      }
      if (e.key === '?' || (e.shiftKey && e.key === '/')) {
        e.preventDefault();
        a.setShortcutsOpen(true);
        return;
      }
      if (e.key === '/' && !e.shiftKey && a.onOpenCommandPalette) {
        e.preventDefault();
        a.onOpenCommandPalette();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (a.selectedIds.length > 0) {
          e.preventDefault();
          a.deleteSelection();
        }
        return;
      }
      if (e.key === 'Escape') {
        if (a.focusMode && a.onToggleFocusMode) {
          e.preventDefault();
          a.onToggleFocusMode();
          return;
        }
        if (a.editingGroupId) {
          a.onExitGroup();
          return;
        }
        a.setSelectedIds([]);
        a.setActiveTool('select');
        return;
      }
      if (
        e.key === 'Enter' &&
        a.selectedElements.length === 1 &&
        !a.selectedElements[0].isLocked &&
        a.onEditSelectedText
      ) {
        e.preventDefault();
        a.onEditSelectedText();
        return;
      }
      if (e.key === ']') {
        a.reorderSelection('forward');
        return;
      }
      if (e.key === '[') {
        a.reorderSelection('backward');
        return;
      }
      if (key === 'q') {
        a.setToolLocked((v) => !v);
        return;
      }
      if (key === 'i' && a.onToggleProperties) {
        e.preventDefault();
        a.onToggleProperties();
        return;
      }
      if (
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key) &&
        a.selectedIds.length > 0
      ) {
        if (a.selectedElements.some((el) => el.isLocked)) return;
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        a.applyChange((prev) => {
          const moveSet = new Set(a.selectedIds);
          return syncBoundConnectors(
            prev.map((el) =>
              moveSet.has(el.id) && !el.isLocked ? { ...el, x: el.x + dx, y: el.y + dy } : el
            ),
            moveSet
          );
        });
        return;
      }

      const matchedTool = TOOL_LIST.find(
        (t) => t.shortcut.toLowerCase() === key || t.numericKey === key
      );
      if (matchedTool) {
        a.setActiveTool(matchedTool.id);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') argsRef.current.setSpacePressed(false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [args.enabled]);
}
