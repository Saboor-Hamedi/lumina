import type React from 'react';
import { useCallback, useEffect, useRef } from 'react';
import {
  exportToPngBlob,
  exportToSvgString,
  parseSceneJson,
  saveExportedFileWithDialog,
  serializeExcalidrawScene,
  serializeScene,
} from '../engine/exportScene';
import { exportSlidesToPdf, getOrderedSlideFrames } from '../engine/exportSlidesPdf';
import { createDroppedSnippetCards, createPdfReferenceCard, registerExternalPdfBlob } from '../engine/pdfCanvasCard';
import { createElementFromStyle } from '../engine/dragTransforms';
import { createImageElementFromBlob } from '../engine/imageCache';
import { getSelectionBounds } from '../geometry/math';
import { isShapeVariant, isSketchConnector } from '../geometry/shapeVariants';
import type { DiagramTemplate } from '../templates/starterDiagrams';
import type {
  Camera,
  DrawElement,
  DrawGridSettingMode,
  EditingTextState,
  GridStyleMode,
  Point,
  ShapeDropType,
  ShapeVariant,
  StyleConfig,
  ToolId,
} from '../types/draw';
import type { InitialDrawScene } from './useDrawHistory';
import {
  getSharedDrawClipboard,
  notifyNativePasteHandled,
  parseClipboardElements,
} from './useDrawKeyboard';
import type { DrawNotifyFn } from './useDrawWorkspaceActions';

/**
 * File I/O, auto-save, clipboard paste, drag-drop, and native OS export dialogs for Lumina Canvas.
 * Extracted from `LuminaDrawWorkspace.tsx` to keep workspace modules concise (<700 lines).
 */

export function safeParseInitialScene(raw?: string): InitialDrawScene {
  if (!raw || !raw.trim()) {
    return { elements: [], gridEnabled: false, snapToGrid: false, gridStyle: 'dots' };
  }
  try {
    const parsed = parseSceneJson(raw);
    return {
      elements: parsed.elements,
      groupNames: parsed.groupNames,
      canvasBg: parsed.canvasBg,
      camera: parsed.camera,
      gridEnabled: parsed.gridEnabled ?? false,
      snapToGrid: parsed.snapToGrid ?? false,
      gridStyle: parsed.gridStyle ?? 'dots',
    };
  } catch (error) {
    return {
      elements: [], gridEnabled: false, snapToGrid: false, gridStyle: 'dots',
      loadError: error instanceof Error ? error.message : 'Invalid drawing file',
    };
  }
}

interface UseDrawFileIOArgs {
  initialLoadError?: string;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  elements: DrawElement[];
  selectedElements: DrawElement[];
  elementsRef: React.MutableRefObject<DrawElement[]>;
  groupNames: Record<string, string>;
  canvasBg?: string;
  camera?: Camera;
  gridEnabled: boolean;
  gridStyle: GridStyleMode;
  snapToGrid: boolean;
  setSnapToGrid: React.Dispatch<React.SetStateAction<boolean>>;
  savedDrawGridMode: DrawGridSettingMode;
  isDark: boolean;
  isActive: boolean;
  isInteracting: boolean;
  editingText: EditingTextState | null;
  searchOpen: boolean;
  activeDisplayName: string;
  externalContent?: string;
  externalSceneVersion: number;
  onSaveContentRef: React.MutableRefObject<((content: string) => void | Promise<void>) | undefined>;
  flushSaveRef?: React.MutableRefObject<(() => Promise<void> | void) | null>;
  onNotifyRef: React.MutableRefObject<DrawNotifyFn | undefined>;
  viewportSize: { width: number; height: number };
  screenToScene: (sx: number, sy: number) => Point;
  applyChange: (updater: (prev: DrawElement[]) => DrawElement[]) => void;
  commitSnapshot: (prev: DrawElement[], next: DrawElement[]) => void;
  resetScene: (scene: InitialDrawScene) => void;
  setSelectedIds: React.Dispatch<React.SetStateAction<string[]>>;
  setEditingGroupId: React.Dispatch<React.SetStateAction<string | null>>;
  setActiveTool: React.Dispatch<React.SetStateAction<ToolId>>;
  clearLayoutResetBaseline: () => void;
  duplicateSelection: (sourceList?: DrawElement[]) => void;
  zoomToFit: (els: DrawElement[], viewW: number, viewH: number, maxFitZoom?: number) => void;
  resetZoom: (viewW: number, viewH: number) => void;
}

export function useDrawFileIO({
  initialLoadError,
  canvasRef,
  elements,
  selectedElements,
  elementsRef,
  groupNames,
  canvasBg = '',
  camera,
  gridEnabled,
  gridStyle,
  snapToGrid,
  setSnapToGrid,
  savedDrawGridMode,
  isDark,
  isActive,
  isInteracting,
  editingText,
  searchOpen,
  activeDisplayName,
  externalContent,
  externalSceneVersion,
  onSaveContentRef,
  flushSaveRef,
  onNotifyRef,
  viewportSize,
  screenToScene,
  applyChange,
  commitSnapshot,
  resetScene,
  setSelectedIds,
  setEditingGroupId,
  setActiveTool,
  clearLayoutResetBaseline,
  duplicateSelection,
  zoomToFit,
  resetZoom,
}: UseDrawFileIOArgs) {
  const serializeCurrentScene = useCallback((): string => {
    return serializeScene(elementsRef.current, gridEnabled, snapToGrid, gridStyle, groupNames, canvasBg, camera);
  }, [camera, canvasBg, elementsRef, gridEnabled, gridStyle, groupNames, snapToGrid]);

  const lastExternalVersionRef = useRef<number>(externalSceneVersion);
  const saveBlockedRef = useRef(Boolean(initialLoadError));
  const initialErrorReportedRef = useRef(false);
  const suppressNextAutosaveRef = useRef<boolean>(true);
  const pendingSaveTimerRef = useRef<number | null>(null);
  const viewportSizeRef = useRef(viewportSize);
  viewportSizeRef.current = viewportSize;

  useEffect(() => {
    if (!initialLoadError || initialErrorReportedRef.current) return;
    initialErrorReportedRef.current = true;
    onNotifyRef.current?.('Drawing could not be loaded', `${initialLoadError} Saving is paused until a valid drawing is loaded.`, 'error');
  }, [initialLoadError, onNotifyRef]);

  // Sync ONLY when external content updates (e.g. AI Agent or MCP updates an open canvas)
  useEffect(() => {
    if (externalSceneVersion === lastExternalVersionRef.current) return;
    lastExternalVersionRef.current = externalSceneVersion;

    clearLayoutResetBaseline();
    const parsed = safeParseInitialScene(externalContent);
    if (parsed.loadError) {
      saveBlockedRef.current = true;
      onNotifyRef.current?.('Drawing update could not be loaded', `${parsed.loadError} Saving is paused until a valid drawing is loaded.`, 'error');
      return;
    }
    saveBlockedRef.current = false;
    suppressNextAutosaveRef.current = true;
    resetScene({
      ...parsed,
      gridEnabled: savedDrawGridMode !== 'clean',
      gridStyle: savedDrawGridMode === 'clean' ? 'dots' : savedDrawGridMode,
    });
    setSelectedIds([]);
    setEditingGroupId(null);
    setActiveTool('select');
    const vp = viewportSizeRef.current;
    if (parsed.elements.length > 0) zoomToFit(parsed.elements, vp.width, vp.height, 1.0);
    else resetZoom(vp.width, vp.height);
  }, [
    clearLayoutResetBaseline,
    externalContent,
    externalSceneVersion,
    onNotifyRef,
    resetScene,
    resetZoom,
    savedDrawGridMode,
    setActiveTool,
    setEditingGroupId,
    setSelectedIds,
    zoomToFit,
  ]);

  const latestSceneMetaRef = useRef({ gridEnabled, snapToGrid, gridStyle, groupNames, canvasBg, camera });
  latestSceneMetaRef.current = { gridEnabled, snapToGrid, gridStyle, groupNames, canvasBg, camera };

  const flushSaveNow = useCallback(async () => {
    if (pendingSaveTimerRef.current !== null) {
      window.clearTimeout(pendingSaveTimerRef.current);
      pendingSaveTimerRef.current = null;
    }
    if (saveBlockedRef.current || !onSaveContentRef.current) return;
    const meta = latestSceneMetaRef.current;
    const payload = serializeScene(
      elementsRef.current,
      meta.gridEnabled,
      meta.snapToGrid,
      meta.gridStyle,
      meta.groupNames,
      meta.canvasBg,
      meta.camera
    );
    await onSaveContentRef.current(payload);
  }, [elementsRef, onSaveContentRef]);

  useEffect(() => {
    if (!flushSaveRef) return;
    flushSaveRef.current = flushSaveNow;
    return () => {
      if (flushSaveRef.current === flushSaveNow) flushSaveRef.current = null;
    };
  }, [flushSaveNow, flushSaveRef]);

  // Note-identical 250ms debounced auto-save
  useEffect(() => {
    if (!onSaveContentRef.current || isInteracting || editingText) return;
    if (suppressNextAutosaveRef.current) {
      suppressNextAutosaveRef.current = false;
      return;
    }
    pendingSaveTimerRef.current = window.setTimeout(() => {
      pendingSaveTimerRef.current = null;
      if (saveBlockedRef.current) return;
      void onSaveContentRef.current?.(serializeCurrentScene());
    }, 250);
    return () => {
      if (pendingSaveTimerRef.current !== null) {
        window.clearTimeout(pendingSaveTimerRef.current);
        pendingSaveTimerRef.current = null;
      }
    };
  }, [
    camera,
    editingText,
    elements,
    gridEnabled,
    gridStyle,
    groupNames,
    isInteracting,
    onSaveContentRef,
    serializeCurrentScene,
    snapToGrid,
  ]);

  // Flush pending unsaved changes immediately on unmount
  useEffect(() => {
    return () => {
      if (pendingSaveTimerRef.current !== null) {
        window.clearTimeout(pendingSaveTimerRef.current);
        pendingSaveTimerRef.current = null;
        if (!saveBlockedRef.current && onSaveContentRef.current) {
          const meta = latestSceneMetaRef.current;
          void onSaveContentRef.current(
            serializeScene(
              elementsRef.current,
              meta.gridEnabled,
              meta.snapToGrid,
              meta.gridStyle,
              meta.groupNames,
              meta.canvasBg,
              meta.camera
            )
          );
        }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Ctrl+S / Cmd+S immediate flush
  useEffect(() => {
    if (!isActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void flushSaveNow();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [flushSaveNow, isActive]);

  const insertImageFileAt = useCallback(
    async (file: Blob, screenX: number, screenY: number) => {
      try {
        clearLayoutResetBaseline();
        const pt = screenToScene(screenX, screenY);
        const imgEl = await createImageElementFromBlob(file, pt.x, pt.y);
        applyChange((prev) => [...prev, imgEl]);
        setSelectedIds([imgEl.id]);
        setActiveTool('select');
      } catch (err) {
        onNotifyRef.current?.(
          'Image failed',
          err instanceof Error ? err.message : 'Unable to insert image',
          'error'
        );
      }
    },
    [applyChange, clearLayoutResetBaseline, onNotifyRef, screenToScene, setActiveTool, setSelectedIds]
  );

  // Global paste: images, cross-vault Lumina clipboard, and in-memory clipboard fallback
  useEffect(() => {
    if (!isActive) return;
    const onPaste = (e: ClipboardEvent) => {
      if (editingText || searchOpen) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }

      const imgItem = Array.from(e.clipboardData?.items ?? []).find((item) =>
        item.type.startsWith('image/')
      );
      const blob = imgItem?.getAsFile();
      if (blob) {
        notifyNativePasteHandled();
        e.preventDefault();
        void insertImageFileAt(blob, viewportSize.width / 2, viewportSize.height / 2);
        return;
      }

      const clipboardEls = parseClipboardElements(e.clipboardData?.getData('text/plain') ?? '');
      if (clipboardEls && clipboardEls.length > 0) {
        notifyNativePasteHandled();
        e.preventDefault();
        duplicateSelection(clipboardEls);
        return;
      }

      const sharedEls = getSharedDrawClipboard();
      if (sharedEls.length > 0) {
        notifyNativePasteHandled();
        e.preventDefault();
        duplicateSelection(sharedEls);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [
    duplicateSelection,
    editingText,
    insertImageFileAt,
    isActive,
    searchOpen,
    viewportSize.height,
    viewportSize.width,
  ]);

  const handleInsertImportedElements = useCallback(
    (incoming: DrawElement[], label: string) => {
      if (incoming.length === 0) return;
      clearLayoutResetBaseline();
      const existing = elementsRef.current;
      let shifted = incoming;

      if (existing.length > 0) {
        const existingBounds = getSelectionBounds(existing);
        const incomingBounds = getSelectionBounds(incoming);
        if (existingBounds && incomingBounds) {
          const dx = Math.round(existingBounds.x + existingBounds.width + 72 - incomingBounds.x);
          const dy = Math.round(existingBounds.y - incomingBounds.y);
          shifted = incoming.map((el) => ({ ...el, x: el.x + dx, y: el.y + dy }));
        }
      }

      const incomingFrames = shifted.filter((el) => el.type === 'frame');
      const incomingOther = shifted.filter((el) => el.type !== 'frame');
      commitSnapshot(existing, [...incomingFrames, ...existing, ...incomingOther]);
      setSelectedIds(shifted.map((el) => el.id));
      setEditingGroupId(null);
      setActiveTool('select');
      zoomToFit(shifted, viewportSize.width, viewportSize.height);
      onNotifyRef.current?.('Inserted onto canvas', label, 'info');
    },
    [
      clearLayoutResetBaseline,
      commitSnapshot,
      elementsRef,
      onNotifyRef,
      setActiveTool,
      setEditingGroupId,
      setSelectedIds,
      viewportSize.height,
      viewportSize.width,
      zoomToFit,
    ]
  );

  const importDiagramTextFile = useCallback(
    async (fileName: string, rawText: string) => {
      try {
        clearLayoutResetBaseline();
        const parsed = parseSceneJson(rawText);
        saveBlockedRef.current = false;
        commitSnapshot(elementsRef.current, parsed.elements);
        if (typeof parsed.snapToGrid === 'boolean') setSnapToGrid(parsed.snapToGrid);
        setSelectedIds([]);
        setEditingGroupId(null);
        zoomToFit(parsed.elements, viewportSize.width, viewportSize.height);
        onNotifyRef.current?.(
          parsed.sourceFormat === 'excalidraw' ? 'Excalidraw imported' : 'Scene imported',
          `Loaded ${parsed.elements.length} element(s) from ${fileName}`,
          'info'
        );
      } catch (err) {
        onNotifyRef.current?.(
          'Import failed',
          err instanceof Error ? err.message : 'Invalid drawing file',
          'error'
        );
      }
    },
    [
      clearLayoutResetBaseline,
      commitSnapshot,
      elementsRef,
      onNotifyRef,
      setEditingGroupId,
      setSelectedIds,
      setSnapToGrid,
      viewportSize.height,
      viewportSize.width,
      zoomToFit,
    ]
  );

  const handleDropFiles = (e: React.DragEvent<HTMLDivElement>) => {
    const files = Array.from(e.dataTransfer.files);
    if (files.length === 0) return;

    const diagramFile = files.find((f) => /\.(excalidraw|json|canvas)$/i.test(f.name));
    if (diagramFile) {
      e.preventDefault();
      void diagramFile.text().then((raw) => importDiagramTextFile(diagramFile.name, raw));
      return;
    }

    const pdfFile = files.find((f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
    if (pdfFile) {
      e.preventDefault(); clearLayoutResetBaseline();
      const rect = canvasRef.current?.getBoundingClientRect();
      const pt = screenToScene(rect ? e.clientX - rect.left : viewportSize.width / 2, rect ? e.clientY - rect.top : viewportSize.height / 2);
      const card = createPdfReferenceCard(pdfFile.name, pdfFile.size, pt.x, pt.y, isDark);
      registerExternalPdfBlob(card.id, pdfFile);
      commitSnapshot(elementsRef.current, [...elementsRef.current, card]);
      setSelectedIds([card.id]); setEditingGroupId(null); setActiveTool('select');
      onNotifyRef.current?.('PDF card added', `Linked "${card.cardTitle}" on canvas`, 'info');
      return;
    }

    const imgFile = files.find((f) => f.type.startsWith('image/'));
    if (!imgFile) return;
    e.preventDefault();
    const rect = canvasRef.current?.getBoundingClientRect();
    void insertImageFileAt(
      imgFile,
      rect ? e.clientX - rect.left : viewportSize.width / 2,
      rect ? e.clientY - rect.top : viewportSize.height / 2
    );
  };

  // Accept notes & PDFs dragged from the sidebar/FileExplorer (`lumina:canvas-drop-item`)
  useEffect(() => {
    if (!isActive) return;
    const onCanvasDrop = (ev: Event) => {
      const detail = (ev as CustomEvent<{ snippets?: any[]; clientX?: number; clientY?: number }>).detail;
      if (!detail?.snippets?.length) return;
      const rect = canvasRef.current?.getBoundingClientRect();
      const pt = screenToScene(rect ? (detail.clientX ?? rect.left + rect.width / 2) - rect.left : viewportSize.width / 2, rect ? (detail.clientY ?? rect.top + rect.height / 2) - rect.top : viewportSize.height / 2);
      const cards = createDroppedSnippetCards(detail.snippets, pt.x, pt.y, isDark);
      clearLayoutResetBaseline(); commitSnapshot(elementsRef.current, [...elementsRef.current, ...cards]); setSelectedIds(cards.map((c) => c.id)); setEditingGroupId(null); setActiveTool('select');
    };
    window.addEventListener('lumina:canvas-drop-item', onCanvasDrop);
    return () => window.removeEventListener('lumina:canvas-drop-item', onCanvasDrop);
  }, [canvasRef, clearLayoutResetBaseline, commitSnapshot, elementsRef, isActive, isDark, screenToScene, setActiveTool, setEditingGroupId, setSelectedIds, viewportSize.height, viewportSize.width]);

  const handleOpenFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await importDiagramTextFile(file.name, await file.text());
  };

  const handleExportPng = async (selectionOnly = false) => {
    try {
      const target = selectionOnly && selectedElements.length > 0 ? selectedElements : elements;
      const suffix = selectionOnly && selectedElements.length > 0 ? '-selection' : '';
      const blob = await exportToPngBlob(target, isDark, true, canvasBg);
      const res = await saveExportedFileWithDialog(
        blob,
        `${activeDisplayName.toLowerCase().replace(/\s+/g, '-')}${suffix}.png`
      );
      if (res.saved) {
        onNotifyRef.current?.(
          selectionOnly ? 'Selection PNG exported' : 'PNG exported',
          selectionOnly ? `Saved ${target.length} selected element(s) as 2x PNG` : 'Saved 2x high-resolution PNG',
          'info'
        );
      }
    } catch (err) {
      onNotifyRef.current?.('Export failed', err instanceof Error ? err.message : 'Could not export PNG', 'error');
    }
  };

  const handleCopyPng = async () => {
    try {
      const blob = await exportToPngBlob(elements, isDark, true, canvasBg);
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        onNotifyRef.current?.('Copied PNG', 'Diagram copied to clipboard', 'info');
      } else {
        const res = await saveExportedFileWithDialog(blob, `${activeDisplayName}.png`);
        if (res.saved) onNotifyRef.current?.('PNG exported', 'Saved PNG image', 'info');
      }
    } catch {
      void handleExportPng(false);
    }
  };

  const handleExportSvg = (selectionOnly = false) => {
    void (async () => {
      try {
        const target = selectionOnly && selectedElements.length > 0 ? selectedElements : elements;
        const suffix = selectionOnly && selectedElements.length > 0 ? '-selection' : '';
        const svg = exportToSvgString(target, isDark, true, canvasBg);
        const res = await saveExportedFileWithDialog(
          new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }),
          `${activeDisplayName}${suffix}.svg`
        );
        if (res.saved) {
          onNotifyRef.current?.(
            selectionOnly ? 'Selection SVG exported' : 'SVG exported',
            selectionOnly ? `Saved ${target.length} selected element(s) as vector SVG` : 'Saved clean vector SVG',
            'info'
          );
        }
      } catch (err) {
        onNotifyRef.current?.('Export failed', err instanceof Error ? err.message : 'Could not export SVG', 'error');
      }
    })();
  };

  const handleSaveJson = () => {
    void (async () => {
      try {
        const json = serializeScene(elements, gridEnabled, snapToGrid, gridStyle, groupNames, canvasBg);
        const res = await saveExportedFileWithDialog(
          new Blob([json], { type: 'application/json' }),
          `${activeDisplayName}.lumina.json`
        );
        if (res.saved) onNotifyRef.current?.('Scene saved', `Saved ${activeDisplayName}.lumina.json`, 'info');
      } catch (err) {
        onNotifyRef.current?.('Export failed', err instanceof Error ? err.message : 'Could not save scene', 'error');
      }
    })();
  };

  const handleExportExcalidraw = () => {
    void (async () => {
      try {
        const json = serializeExcalidrawScene(elements);
        const res = await saveExportedFileWithDialog(
          new Blob([json], { type: 'application/json' }),
          `${activeDisplayName}.excalidraw`
        );
        if (res.saved) onNotifyRef.current?.('Excalidraw exported', `Saved ${activeDisplayName}.excalidraw`, 'info');
      } catch (err) {
        onNotifyRef.current?.('Export failed', err instanceof Error ? err.message : 'Could not export Excalidraw file', 'error');
      }
    })();
  };

  /** Places elements centered at the given scene point without touching camera zoom or pan. */
  const placeElementsAtScenePoint = useCallback(
    (incoming: DrawElement[], scenePt: Point) => {
      if (incoming.length === 0) return;
      clearLayoutResetBaseline();
      const bounds = getSelectionBounds(incoming);
      const dx = bounds ? Math.round(scenePt.x - (bounds.x + bounds.width / 2)) : 0;
      const dy = bounds ? Math.round(scenePt.y - (bounds.y + bounds.height / 2)) : 0;
      const placed = incoming.map((el) => ({ ...el, x: el.x + dx, y: el.y + dy }));
      const existing = elementsRef.current;
      commitSnapshot(existing, [...existing, ...placed]);
      setSelectedIds(placed.map((el) => el.id));
      setEditingGroupId(null);
      setActiveTool('select');
    },
    [clearLayoutResetBaseline, commitSnapshot, elementsRef, setActiveTool, setEditingGroupId, setSelectedIds]
  );

  const handleInsertTemplate = (tpl: DiagramTemplate) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    const center = rect ? screenToScene(rect.width / 2, rect.height / 2) : { x: 0, y: 0 };
    placeElementsAtScenePoint(tpl.createElements(), center);
  };

  /** Smoothly drops a coloring page or sticker centered right at the released pointer coordinates. */
  const handleDropTemplateAt = useCallback(
    (tpl: DiagramTemplate, clientX: number, clientY: number) => {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return handleInsertTemplate(tpl);
      placeElementsAtScenePoint(tpl.createElements(), screenToScene(clientX - rect.left, clientY - rect.top));
    },
    [canvasRef, placeElementsAtScenePoint, screenToScene]
  );

  /** Smoothly drops a single shape/sticky/card centered right at the released pointer coordinates. */
  const handleDropShapeAt = useCallback(
    (
      type: ShapeDropType,
      clientX: number,
      clientY: number,
      styleConfig: StyleConfig
    ) => {
      const rect = canvasRef.current?.getBoundingClientRect();
      const scenePt = rect
        ? screenToScene(clientX - rect.left, clientY - rect.top)
        : screenToScene(viewportSize.width / 2, viewportSize.height / 2);
      const dims: Record<Exclude<ShapeDropType, ShapeVariant>, [number, number]> = {
        rectangle: [160, 96],
        ellipse: [148, 104],
        diamond: [136, 112],
        sticky: [210, 150],
        card: [256, 124],
        arrow: [160, 64],
        line: [160, 64],
        sketchLine: [160, 64],
        sketchArrow: [160, 64],
      };
      const [w, h] = isShapeVariant(type) ? [160, 112] : dims[type];
      const base = createElementFromStyle(
        type,
        Math.round(scenePt.x - w / 2),
        Math.round(scenePt.y - h / 2),
        styleConfig
      );
      const placed: DrawElement = { ...base, width: w, height: h,
        ...(type === 'line' || type === 'arrow' || isSketchConnector(type) ? { points: [{ x: 0, y: h }, { x: w, y: 0 }] } : {}) };
      clearLayoutResetBaseline();
      const existing = elementsRef.current;
      commitSnapshot(existing, [...existing, placed]);
      setSelectedIds([placed.id]);
      setEditingGroupId(null);
      setActiveTool('select');
    },
    [
      canvasRef,
      clearLayoutResetBaseline,
      commitSnapshot,
      elementsRef,
      screenToScene,
      setActiveTool,
      setEditingGroupId,
      setSelectedIds,
      viewportSize.height,
      viewportSize.width,
    ]
  );

  const handleExportSlidesPdf = useCallback(async () => {
    try {
      const frames = getOrderedSlideFrames(elementsRef.current);
      const res = await exportSlidesToPdf(
        elementsRef.current,
        frames,
        activeDisplayName,
        isDark,
        canvasBg
      );
      if (res.saved) {
        onNotifyRef.current?.(
          'PDF exported',
          `Saved ${res.slideCount} slide page(s) to PDF`,
          'info'
        );
      }
    } catch (err) {
      onNotifyRef.current?.(
        'PDF export failed',
        err instanceof Error ? err.message : 'Could not export PDF',
        'error'
      );
    }
  }, [activeDisplayName, canvasBg, elementsRef, isDark, onNotifyRef]);

  return {
    serializeCurrentScene,
    insertImageFileAt,
    handleDropFiles,
    handleOpenFileChange,
    handleExportPng,
    handleCopyPng,
    handleExportSvg,
    handleSaveJson,
    handleExportExcalidraw,
    handleInsertTemplate,
    handleDropTemplateAt,
    handleDropShapeAt,
    handleExportSlidesPdf,
  };
}
