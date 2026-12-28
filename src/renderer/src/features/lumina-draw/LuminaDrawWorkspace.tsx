import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { useSettingsStore } from '../../core/store/SettingStore';
import { DrawBottomBar, DrawStudioHeader } from './components/DrawActionsBar';
import type { CanvasContextMenuState } from './components/DrawContextMenu';
import { DrawEmptyState } from './components/DrawEmptyState';
import { DrawEyedropperOverlay, useCanvasEyedropper } from './components/DrawEyedropperOverlay';
import { DrawMinimap } from './components/DrawMinimap';
import { DrawPdfOverlays } from './components/DrawPdfOverlays';
import { buildQuickConnectElements } from './engine/quickConnect';
import { DrawRightDock } from './components/DrawRightDock';
import { DrawSearchOverlay } from './components/DrawSearchOverlay';
import { DrawTextOverlay } from './components/DrawTextOverlay';
import { DrawTableQuickActions } from './components/DrawTableQuickActions';
import { DrawToolbar } from './components/DrawToolbar';
import { DrawWorkspaceModals } from './components/DrawWorkspaceModals';
import { DEFAULT_STYLE } from './constants/defaults';
import { resolveCanvasToolCursor } from './engine/toolCursors';
import { getOutermostGroupId } from './geometry/align';
import { syncBoundConnectors } from './geometry/arrows';
import { getElementCenter } from './geometry/math';
import { useCanvasViewport, useObservedCanvasViewport } from './hooks/useCanvasViewport';
import { useDrawCanvasPaint } from './hooks/useDrawCanvasPaint';
import { safeParseInitialScene, useDrawFileIO } from './hooks/useDrawFileIO';
import { useDrawHistory, type InitialDrawScene } from './hooks/useDrawHistory';
import { useDrawInteraction } from './hooks/useDrawInteraction';
import { useDrawKeyboard } from './hooks/useDrawKeyboard';
import { useDrawSlides } from './hooks/useDrawSlides';
import { useDrawTextEditing } from './hooks/useDrawTextEditing';
import { useDrawTableLinks } from './hooks/useDrawTableLinks';
import { useDrawTheme } from './hooks/useDrawTheme';
import { useDrawWorkspaceActions } from './hooks/useDrawWorkspaceActions';
import type {
  DrawElement,
  DrawGridSettingMode,
  StyleConfig,
  ToolId,
} from './types/draw';

/**
 * Main Lumina Canvas workspace coordinator.
 *
 * Modular architecture (every module < 700 lines):
 * - `hooks/useDrawHistory.ts`          -> Undo/redo stack & scene state
 * - `hooks/useCanvasViewport.ts`       -> Camera pan, smooth stepped zoom, fit-to-bounds
 * - `hooks/useDrawInteraction.ts`      -> rAF-coalesced pointer interaction + `engine/dragStepRunner.ts`
 * - `hooks/useDrawWorkspaceActions.ts` -> Style, swap, reverse, align, auto-layout, group, lock, context menu
 * - `hooks/useDrawFileIO.ts`           -> Auto-save, external sync, paste/drop, native Tauri export dialogs
 * - `components/DrawEyedropperOverlay` -> 1-click live pixel sampler bridged to `DrawColorPicker`
 */

export interface LuminaDrawWorkspaceProps {
  title?: string;
  isActive?: boolean;
  initialContent?: string;
  externalSceneVersion?: number;
  externalContent?: string;
  /** Optional ref populated with an immediate save flusher for zero-loss vault/tab switches. */
  flushSaveRef?: React.MutableRefObject<(() => Promise<void> | void) | null>;
  onSaveContent?: (serializedJson: string) => Promise<void> | void;
  onPreviewContent?: (serializedJson: string) => void;
  onNotify?: (title: string, description: string, variant?: 'info' | 'warning' | 'error') => void;
}

export function LuminaDrawWorkspace({
  title = 'Untitled Canvas',
  isActive = true,
  initialContent,
  externalSceneVersion = 0,
  externalContent,
  flushSaveRef,
  onSaveContent,
  onPreviewContent,
  onNotify,
}: LuminaDrawWorkspaceProps) {
  const { isDark, surface } = useDrawTheme();
  const savedDrawGridMode = useSettingsStore(
    (state) => state.settings.drawGridMode ?? 'clean'
  ) as DrawGridSettingMode;

  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const excalidrawInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;
  const onSaveContentRef = useRef(onSaveContent);
  onSaveContentRef.current = onSaveContent;
  const onPreviewContentRef = useRef(onPreviewContent);
  onPreviewContentRef.current = onPreviewContent;

  const initialSceneRef = useRef<InitialDrawScene | null>(null);
  if (initialSceneRef.current === null) {
    initialSceneRef.current = safeParseInitialScene(initialContent);
  }

  const [activeTool, setActiveTool] = useState<ToolId>('select');
  const [toolLocked, setToolLocked] = useState(false);
  const [penOnlyDraw, setPenOnlyDraw] = useState(false);
  const [propertiesHidden, setPropertiesHidden] = useState(false);
  const [styleConfig, setStyleConfig] = useState<StyleConfig>(DEFAULT_STYLE);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [spacePressed, setSpacePressed] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [clearedUndoVisible, setClearedUndoVisible] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [minimapOpen, setMinimapOpen] = useState(true);
  const [renameRequestTick, setRenameRequestTick] = useState(0);
  const [contextMenu, setContextMenu] = useState<CanvasContextMenuState | null>(null);

  const handleSelectTool = useCallback((tool: ToolId) => {
    setActiveTool(tool);
    if (tool !== 'select') {
      setSelectedIds([]);
      setEditingGroupId(null);
    }
  }, []);

  const {
    elements, elementsRef, groupNames, renameGroup: setGroupName,
    gridEnabled, setGridEnabled, gridStyle, setGridStyle, snapToGrid, setSnapToGrid,
    canvasBg, setCanvasBg, canUndo, canRedo,
    setLiveElements, commitSnapshot, applyChange, undo, redo, resetScene,
  } = useDrawHistory(initialSceneRef.current);

  // Hydrate and keep grid mode synced with OS app-data settings.json (`drawGridMode`).
  useEffect(() => {
    if (savedDrawGridMode === 'clean') {
      setGridEnabled(false);
    } else {
      setGridEnabled(true);
      setGridStyle(savedDrawGridMode);
    }
  }, [savedDrawGridMode, setGridEnabled, setGridStyle]);

  const {
    camera,
    cameraRef,
    animateCameraTo,
    screenToScene,
    sceneToScreen,
    panBy,
    centerOnPoint,
    zoomAtPoint,
    stepZoom,
    stepZoomCenter,
    resetZoom,
    zoomToFit,
  } = useCanvasViewport(initialSceneRef.current?.camera);

  const viewportSize = useObservedCanvasViewport(containerRef, elementsRef, isActive, zoomToFit, Boolean(initialSceneRef.current?.camera));
  const slides = useDrawSlides({ elements, viewportSize, cameraRef, animateCameraTo, zoomToFit, setFocusMode, setSelectedIds, onNotifyRef });
  const effectiveSurface = useMemo(() => (canvasBg ? { ...surface, bgCanvas: canvasBg } : surface), [canvasBg, surface]);

  const { eyedropperState, setEyedropperState, sampleCanvasPixelHex } =
    useCanvasEyedropper(canvasRef);

  const {
    textAreaRef,
    editingText,
    draftText,
    startEditText,
    handleDraftTextChange,
    linkTable,
    resizeTable,
    finishTableResize,
    tableHistory,
    updateTable,
    commitEditingText,
  } = useDrawTextEditing({
    elementsRef,
    setLiveElements,
    commitSnapshot,
    undo,
    redo,
    setSelectedIds,
  });

  const closeContextMenu = useCallback(() => setContextMenu(null), []);
  const closeConfirmClear = useCallback(() => setConfirmClearOpen(false), []);
  const closeShortcuts = useCallback(() => setShortcutsOpen(false), []);
  const closeSearch = useCallback(() => setSearchOpen(false), []);
  const closeLayers = useCallback(() => setLayersOpen(false), []);

  const actions = useDrawWorkspaceActions({
    canvasRef,
    cameraRef,
    elements,
    elementsRef,
    selectedIds,
    setSelectedIds,
    editingGroupId,
    setEditingGroupId,
    editingText,
    groupNames,
    setGroupName,
    setStyleConfig,
    setContextMenu,
    viewportSize,
    screenToScene,
    setLiveElements,
    commitSnapshot,
    applyChange,
    undo,
    redo,
    zoomToFit,
    startEditText,
    onNotifyRef,
  });

  const interaction = useDrawInteraction({
    canvasRef,
    elementsRef,
    selectedIds,
    setSelectedIds,
    editingGroupId,
    setEditingGroupId,
    activeTool,
    setActiveTool,
    toolLocked,
    penOnlyDraw,
    styleConfig,
    snapToGrid,
    spacePressed,
    cameraRef,
    screenToScene,
    panBy,
    zoomAtPoint,
    setLiveElements,
    commitSnapshot,
    editingTextId: editingText?.elementId ?? null,
    onStartEditText: startEditText,
    onManualEdit: actions.clearLayoutResetBaseline,
    onCloseContextMenu: closeContextMenu,
  });

  useDrawTableLinks(applyChange, editingText, interaction.isInteracting, externalSceneVersion);

  const activeDisplayName = title || 'Untitled Canvas';

  const fileIO = useDrawFileIO({
    initialLoadError: initialSceneRef.current?.loadError,
    canvasRef,
    elements,
    selectedElements: actions.selectedElements,
    elementsRef,
    groupNames,
    gridEnabled,
    gridStyle,
    snapToGrid,
    setSnapToGrid,
    canvasBg,
    camera,
    savedDrawGridMode,
    isDark,
    isActive,
    isInteracting: interaction.isInteracting,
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
    clearLayoutResetBaseline: actions.clearLayoutResetBaseline,
    duplicateSelection: actions.duplicateSelection,
    zoomToFit,
    resetZoom,
  });

  const serializePreviewRef = useRef(fileIO.serializeCurrentScene);
  serializePreviewRef.current = fileIO.serializeCurrentScene;
  const previewTimerRef = useRef<number | null>(null);
  useEffect(() => {
    if (!onPreviewContentRef.current || previewTimerRef.current !== null) return;
    previewTimerRef.current = window.setTimeout(() => {
      previewTimerRef.current = null;
      onPreviewContentRef.current?.(serializePreviewRef.current());
    }, 120);
  }, [elements, groupNames, canvasBg, gridEnabled, gridStyle, snapToGrid]);
  useEffect(() => () => {
    if (previewTimerRef.current !== null) window.clearTimeout(previewTimerRef.current);
  }, []);

  useDrawCanvasPaint({
    canvasRef,
    viewportSize,
    camera,
    isDark,
    surface: effectiveSurface,
    gridEnabled,
    gridStyle,
    activeTool,
    symmetryMode: styleConfig.symmetryMode,
    elements,
    selectedIds,
    editingGroupId,
    groupNames,
    editingTextId: editingText?.elementId ?? null,
    eraseHoverIds: interaction.eraseHoverIds,
    hoveredElementId: interaction.hoveredElementId,
    hoveredQuickPort: interaction.hoveredQuickPort,
    isInteracting: interaction.isInteracting,
    marqueeBox: interaction.marqueeBox,
    snapBindTarget: interaction.snapBindTarget,
    snapBindPoint: interaction.snapBindPoint,
    alignmentGuides: interaction.alignmentGuides,
    transformHud: interaction.transformHud,
    laserPoints: interaction.laserPoints,
    setLaserPoints: interaction.setLaserPoints,
  });

  const handleTriggerRename = useCallback(() => {
    if (actions.selectedElements.length === 0) return;
    setLayersOpen(false);
    setPropertiesHidden(false);
    setRenameRequestTick((t) => t + 1);
  }, [actions.selectedElements.length]);

  const handleOpenSearch = useCallback(() => {
    if (elementsRef.current.length > 0) setSearchOpen(true);
  }, [elementsRef]);

  const handleToggleLayers = useCallback(() => setLayersOpen((v) => !v), []);

  const handleToggleInspector = useCallback(() => {
    setLayersOpen(false);
    setPropertiesHidden((v) => !v);
  }, []);

  // Atomic 10% stepped pinch/wheel zoom (Ctrl/Cmd + scroll or trackpad pinch)
  const handleWheel = useCallback(
    (e: React.WheelEvent<HTMLCanvasElement>) => {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return;
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        if (Math.abs(e.deltaY) < 0.01) return;
        stepZoom(e.deltaY < 0 ? 10 : -10, e.clientX - rect.left, e.clientY - rect.top);
      } else {
        panBy(-e.deltaX, -e.deltaY);
      }
    },
    [panBy, stepZoom]
  );

  // Cycle Dots -> Lines -> Ruled Paper -> Clean -> Dots and persist in settings.json
  const handleCycleGridMode = useCallback(() => {
    const nextMode: DrawGridSettingMode = !gridEnabled
      ? 'dots'
      : gridStyle === 'dots'
        ? 'lines'
        : gridStyle === 'lines'
          ? 'ruled'
          : 'clean';
    if (nextMode === 'clean') setGridEnabled(false);
    else { setGridStyle(nextMode); setGridEnabled(true); }
    void useSettingsStore.getState().updateSetting('drawGridMode', nextMode);
  }, [gridEnabled, gridStyle, setGridEnabled, setGridStyle]);

  const handleFocusElement = useCallback(
    (el: DrawElement) => {
      if (el.isHidden) actions.handleToggleHideIds([el.id]);
      setSelectedIds([el.id]);
      setActiveTool('select');
      const center = getElementCenter(el);
      centerOnPoint(center.x, center.y, viewportSize.width, viewportSize.height);
    },
    [actions, centerOnPoint, viewportSize.height, viewportSize.width]
  );

  const handleLayersSelect = useCallback((ids: string[], nextEditingGroup?: string | null) => {
    setSelectedIds(ids);
    setActiveTool('select');
    if (nextEditingGroup !== undefined) setEditingGroupId(nextEditingGroup);
  }, []);

  useDrawKeyboard({
    enabled: isActive && !editingText && !shortcutsOpen && !confirmClearOpen && !searchOpen && !commandPaletteOpen && !contextMenu && !slides.slideMode,
    elementsRef,
    selectedIds,
    selectedElements: actions.selectedElements,
    editingGroupId,
    viewportSize,
    setSelectedIds,
    setActiveTool: handleSelectTool,
    setToolLocked,
    setSpacePressed,
    setShortcutsOpen,
    undo: actions.handleUndo,
    redo: actions.handleRedo,
    deleteSelection: actions.deleteSelection,
    duplicateSelection: actions.duplicateSelection,
    reorderSelection: actions.reorderSelection,
    onGroup: actions.handleGroup,
    onUngroup: actions.handleUngroup,
    onExitGroup: actions.handleExitGroup,
    onToggleLockElements: actions.handleToggleLockElements,
    onToggleLayers: handleToggleLayers,
    onToggleProperties: handleToggleInspector,
    onCopyStyle: actions.handleCopyStyle,
    onPasteStyle: actions.handlePasteStyle,
    onRenameSelected: handleTriggerRename,
    onOpenSearch: handleOpenSearch,
    onOpenCommandPalette: () => setCommandPaletteOpen((v) => !v),
    onToggleFocusMode: () => setFocusMode((v) => !v),
    focusMode,
    onEditSelectedText: actions.handleEditSelectedText,
    applyChange,
    resetZoom,
    zoomToFit,
    onNotify: onNotifyRef.current,
  });

  const editingElement = editingText
    ? elements.find((el) => el.id === editingText.elementId) ?? null
    : null;
  const hasStyleContext =
    selectedIds.length > 0 ||
    (activeTool !== 'select' &&
      activeTool !== 'hand' &&
      activeTool !== 'eraser' &&
      activeTool !== 'laser');
  const showProperties = hasStyleContext && !propertiesHidden && !layersOpen;
  const activeStrokeColor = actions.selectedElements[0]?.strokeColor ?? styleConfig.strokeColor;

  const singleOuterGroupIdForCtx = useMemo(() => {
    if (actions.selectedElements.length < 2) return null;
    const gids = new Set(actions.selectedElements.map((el) => getOutermostGroupId(el)));
    return gids.size === 1 ? Array.from(gids)[0] ?? null : null;
  }, [actions.selectedElements]);

  const canvasCursor = useMemo(
    () => resolveCanvasToolCursor(activeTool, styleConfig.brushType, styleConfig.strokeColor, styleConfig.backgroundColor, interaction.cursorStyle),
    [activeTool, interaction.cursorStyle, styleConfig.backgroundColor, styleConfig.brushType, styleConfig.strokeColor]
  );

  return (
    <div
      onDragOver={(e) => {
        if (Array.from(e.dataTransfer.types).includes('Files')) e.preventDefault();
      }}
      onDrop={fileIO.handleDropFiles}
      className={`${isDark ? 'dark ' : ''}lumina-draw-root relative flex flex-col w-full h-full overflow-hidden select-none bg-[var(--bg-editor)] text-[var(--text-main)]`}
    >
      <div ref={containerRef} className="relative flex-1 min-h-0 overflow-hidden">
        <DrawEmptyState visible={elements.length === 0 && !editingText} onSelectTool={handleSelectTool} onOpenCommandPalette={() => setCommandPaletteOpen(true)} />
        <canvas
          ref={canvasRef}
          onPointerDown={interaction.handlePointerDown}
          onPointerMove={interaction.handlePointerMove}
          onPointerUp={interaction.handlePointerUp}
          onPointerCancel={interaction.handlePointerUp}
          onDoubleClick={interaction.handleDoubleClick}
          onContextMenu={actions.handleCanvasContextMenu}
          onWheel={handleWheel}
          style={{ cursor: canvasCursor, touchAction: 'none' }}
          className="block w-full h-full"
        />
        <DrawPdfOverlays elements={elements} camera={camera} onUpdateElement={(id, patch) => commitSnapshot(elementsRef.current, elementsRef.current.map((el) => (el.id === id ? { ...el, ...patch, updatedAt: Date.now() } : el)))} onRemoveElement={(id) => commitSnapshot(elementsRef.current, elementsRef.current.filter((el) => el.id !== id))} onQuickConnect={(src, side, pt) => { const added = buildQuickConnectElements(src, side, elementsRef.current, pt); commitSnapshot(elementsRef.current, [...elementsRef.current, ...added]); if (added[0]) setSelectedIds([added[0].id]); }} />

        {!focusMode && (
          <DrawStudioHeader
            gridEnabled={gridEnabled}
            gridStyle={gridStyle}
            snapToGrid={snapToGrid}
            canvasBg={canvasBg}
            onChangeCanvasBg={setCanvasBg}
            slideCount={slides.slideFrames.length}
            onStartSlides={slides.startSlides}
            onExportSlidesPdf={() => void fileIO.handleExportSlidesPdf()}
            elementCount={elements.length}
            activeStrokeColor={activeStrokeColor}
            showStyleToggle={hasStyleContext}
            propertiesOpen={showProperties}
            onToggleProperties={handleToggleInspector}
            onCycleGridMode={handleCycleGridMode}
            onToggleSnap={() => setSnapToGrid((v) => !v)}
            onOpenFile={() => fileInputRef.current?.click()}
            onImportExcalidraw={() => excalidrawInputRef.current?.click()}
            onSaveJson={fileIO.handleSaveJson}
            onExportExcalidraw={fileIO.handleExportExcalidraw}
            onExportPng={() => void fileIO.handleExportPng()}
            onCopyPng={() => void fileIO.handleCopyPng()}
            onExportSvg={fileIO.handleExportSvg}
            onAutoLayoutBoard={actions.handleAutoLayout}
            canResetLayout={actions.canResetLayout}
            onResetLayout={actions.handleResetLayout}
            onInsertTemplate={fileIO.handleInsertTemplate}
            onRequestClear={() => setConfirmClearOpen(true)}
          />
        )}

        <DrawEyedropperOverlay
          state={eyedropperState}
          setState={setEyedropperState}
          samplePixelHex={sampleCanvasPixelHex}
        />

        {!editingText && !interaction.isInteracting && selectedIds.length === 1 && (() => {
          const table = elements.find((el) => el.id === selectedIds[0] && el.table && !el.isLocked);
          if (!table) return null;
          return <DrawTableQuickActions element={table} position={sceneToScreen(table.x, table.y)}
            onEdit={() => startEditText({ elementId: table.id, initialText: table.text ?? '', isNewTextElement: false })}
            onUpdate={(update) => applyChange((current) => syncBoundConnectors(
              current.map((el) => el.id === table.id ? update(el) : el), new Set([table.id])
            ))} />;
        })()}
        {editingElement && (
          <DrawTextOverlay
            element={editingElement}
            sceneToScreen={sceneToScreen}
            zoom={camera.zoom}
            isDark={isDark}
            draftText={draftText}
            textAreaRef={textAreaRef}
            onChange={handleDraftTextChange}
            onLinkTable={linkTable}
            onResizeTable={resizeTable}
            onResizeTableEnd={finishTableResize}
            onUpdateTable={updateTable}
            onTableHistory={tableHistory}
            canUndo={canUndo}
            canRedo={canRedo}
            onCommit={commitEditingText}
          />
        )}

        {!focusMode && (
          <div className="pointer-events-none absolute top-2 inset-x-2.5 z-20 flex justify-center">
            <DrawToolbar
              activeTool={activeTool}
              toolLocked={toolLocked}
              penOnlyDraw={penOnlyDraw}
              isDark={isDark}
              strokeColor={actions.selectedElements[0]?.strokeColor ?? styleConfig.strokeColor}
              backgroundColor={actions.selectedElements[0]?.backgroundColor ?? styleConfig.backgroundColor}
              fillStyle={actions.selectedElements[0]?.fillStyle ?? styleConfig.fillStyle}
              onChangeStyle={actions.handleStyleChange}
              onPreviewStyle={actions.handlePreviewStyle}
              onCommitPreviewStyle={actions.handleCommitPreviewStyle}
              onSelectTool={handleSelectTool}
              onToggleLock={() => setToolLocked((v) => !v)}
              onTogglePenOnly={() => {
                const next = !penOnlyDraw;
                setPenOnlyDraw(next);
                onNotifyRef.current?.(next ? 'Stylus Palm Rejection ON' : 'Touch & Stylus Drawing ON', next ? 'Touch gestures now pan; stylus pen draws' : 'Finger touch and stylus both draw', 'info');
              }}
              onInsertImage={() => imageInputRef.current?.click()}
              onInsertTemplate={fileIO.handleInsertTemplate}
              onDropTemplateAt={fileIO.handleDropTemplateAt}
              onDropShapeAt={(type, x, y) => fileIO.handleDropShapeAt(type, x, y, styleConfig)}
            />
          </div>
        )}

        <DrawRightDock
          showProperties={showProperties && !focusMode}
          layersOpen={layersOpen && !focusMode}
          activeTool={activeTool}
          styleConfig={styleConfig}
          elements={elements}
          selectedIds={selectedIds}
          selectedElements={actions.selectedElements}
          editingGroupId={editingGroupId}
          groupNames={groupNames}
          canResetLayout={actions.canResetLayout}
          isDark={isDark}
          renameRequestTick={renameRequestTick}
          onCloseProperties={() => setPropertiesHidden(true)}
          onCloseLayers={closeLayers}
          onChangeStyle={actions.handleStyleChange}
          onPreviewStyle={actions.handlePreviewStyle}
          onCommitPreviewStyle={actions.handleCommitPreviewStyle}
          onSwapShapeType={actions.handleSwapShapeType}
          onReverseConnectors={actions.handleReverseConnectors}
          onRenameElement={actions.handleRenameElement}
          onRenameGroup={setGroupName}
          onUpdateGeometry={actions.handleUpdateGeometry}
          onAlign={actions.handleAlign}
          onAutoLayout={actions.handleAutoLayout}
          onResetLayout={actions.handleResetLayout}
          onGroup={actions.handleGroup}
          onUngroup={actions.handleUngroup}
          onEnterGroup={actions.handleEnterGroup}
          onExitGroup={actions.handleExitGroup}
          onToggleLock={actions.handleToggleLockElements}
          onToggleLockIds={actions.handleToggleLockIds}
          onToggleHideIds={actions.handleToggleHideIds}
          onToggleFrameAttach={actions.handleToggleFrameAttach}
          onDuplicate={() => actions.duplicateSelection()}
          onDelete={actions.deleteSelection}
          onReorder={actions.reorderSelection}
          onSelectLayerIds={handleLayersSelect}
          onFocusElement={handleFocusElement}
        />

        <DrawSearchOverlay
          open={searchOpen}
          elements={elements}
          onClose={closeSearch}
          onFocusElement={handleFocusElement}
        />

        {actions.canResetLayout && !showProperties && (
          <div className="pointer-events-none absolute bottom-14 inset-x-0 z-20 flex justify-center">
            <button
              type="button"
              onClick={actions.handleResetLayout}
              className="pointer-events-auto h-8 px-3 rounded-xl bg-[var(--bg-panel)] border border-amber-500/35 shadow-lg backdrop-blur-md text-xs font-medium text-amber-700 dark:text-amber-300 hover:bg-amber-500/10 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset align &amp; tidy</span>
            </button>
          </div>
        )}

        {!focusMode && minimapOpen && !layersOpen && !showProperties && elements.length > 0 && viewportSize.width >= 560 && (
          <div className="pointer-events-none absolute bottom-14 right-3 z-20">
            <DrawMinimap
              elements={elements}
              camera={camera}
              viewportWidth={viewportSize.width}
              viewportHeight={viewportSize.height}
              isDark={isDark}
              isInteracting={interaction.isInteracting}
              onNavigateToScene={(sx, sy) => centerOnPoint(sx, sy, viewportSize.width, viewportSize.height)}
            />
          </div>
        )}

        {!focusMode && (
          <DrawBottomBar
            zoom={camera.zoom}
            canUndo={canUndo}
            canRedo={canRedo}
            elementCount={elements.length}
            containerWidth={viewportSize.width}
            gridEnabled={gridEnabled}
            gridStyle={gridStyle}
            minimapOpen={minimapOpen}
            layersOpen={layersOpen}
            onCycleGridMode={handleCycleGridMode}
            onToggleLayers={handleToggleLayers}
            onToggleMinimap={() => setMinimapOpen((v) => !v)}
            onOpenSearch={() => setSearchOpen((v) => !v)}
            onUndo={() => actions.handleUndo()}
            onRedo={() => actions.handleRedo()}
            onZoomIn={() => stepZoomCenter(10, viewportSize.width, viewportSize.height)}
            onZoomOut={() => stepZoomCenter(-10, viewportSize.width, viewportSize.height)}
            onResetZoom={() => resetZoom(viewportSize.width, viewportSize.height)}
            onZoomToFit={() => zoomToFit(elements, viewportSize.width, viewportSize.height)}
            onToggleShortcuts={() => setShortcutsOpen((v) => !v)}
          />
        )}
      </div>

      <DrawWorkspaceModals
        activeDisplayName={activeDisplayName}
        contextMenu={contextMenu}
        confirmClearOpen={confirmClearOpen}
        shortcutsOpen={shortcutsOpen}
        fileInputRef={fileInputRef}
        excalidrawInputRef={excalidrawInputRef}
        imageInputRef={imageInputRef}
        onCloseContextMenu={closeContextMenu}
        onRename={handleTriggerRename}
        onEditText={actions.handleEditSelectedText}
        onDuplicate={() => actions.duplicateSelection()}
        onCopyStyle={actions.handleCopyStyle}
        onPasteStyle={actions.handlePasteStyle}
        onGroup={actions.handleGroup}
        onUngroup={actions.handleUngroup}
        onEnterGroup={() => {
          if (singleOuterGroupIdForCtx) actions.handleEnterGroup(singleOuterGroupIdForCtx);
        }}
        onExitGroup={actions.handleExitGroup}
        onReorder={actions.reorderSelection}
        onToggleLock={actions.handleToggleLockElements}
        onHideSelection={() => actions.handleToggleHideIds(selectedIds)}
        onExportSelectionPng={() => void fileIO.handleExportPng(true)}
        onExportSelectionSvg={() => fileIO.handleExportSvg(true)}
        onResetLayout={actions.handleResetLayout}
        onDelete={actions.deleteSelection}
        onSelectAll={() => setSelectedIds(elementsRef.current.filter((el) => !el.isHidden).map((el) => el.id))}
        onZoomToFit={() => zoomToFit(elementsRef.current, viewportSize.width, viewportSize.height)}
        onToggleLayers={handleToggleLayers}
        onOpenFileChange={(e) => void fileIO.handleOpenFileChange(e)}
        onInsertImageFile={(f) => void fileIO.insertImageFileAt(f, viewportSize.width / 2, viewportSize.height / 2)}
        onConfirmClear={() => {
          actions.clearLayoutResetBaseline();
          commitSnapshot(elementsRef.current, []);
          setSelectedIds([]);
          setEditingGroupId(null);
          setConfirmClearOpen(false);
          setClearedUndoVisible(true);
        }}
        onCancelClear={closeConfirmClear}
        onCloseShortcuts={closeShortcuts}
        focusMode={focusMode}
        onExitFocusMode={() => setFocusMode(false)}
        slideMode={slides.slideMode}
        slideFrames={slides.slideFrames}
        slideIndex={slides.slideIndex}
        onChangeSlide={slides.goToSlide}
        onExportSlidesPdf={() => void fileIO.handleExportSlidesPdf()}
        onExitSlides={slides.exitSlides}
        clearedUndoVisible={clearedUndoVisible && elements.length === 0 && canUndo}
        onUndoClear={() => { actions.handleUndo(); setClearedUndoVisible(false); }}
        onDismissClearBanner={() => setClearedUndoVisible(false)}
        commandPalette={{
          open: commandPaletteOpen, elements, snapToGrid, minimapOpen, layersOpen, focusMode,
          slideFrameCount: slides.slideFrames.length,
          onClose: () => setCommandPaletteOpen(false), onAutoLayout: actions.handleAutoLayout,
          onCycleGridMode: handleCycleGridMode, onToggleSnap: () => setSnapToGrid((v) => !v),
          onToggleMinimap: () => setMinimapOpen((v) => !v), onToggleLayers: handleToggleLayers,
          onToggleFocusMode: () => setFocusMode((v) => !v),
          onStartSlides: slides.startSlides,
          onExportSlidesPdf: () => void fileIO.handleExportSlidesPdf(),
          onZoomToFit: () => zoomToFit(elementsRef.current, viewportSize.width, viewportSize.height),
          onResetZoom: () => resetZoom(viewportSize.width, viewportSize.height),
          onExportPng: () => void fileIO.handleExportPng(false), onCopyPng: () => void fileIO.handleCopyPng(),
          onExportSvg: () => fileIO.handleExportSvg(false), onInsertTemplate: fileIO.handleInsertTemplate,
          onClearBoard: () => setConfirmClearOpen(true), onFocusElement: handleFocusElement,
        }}
      />
    </div>
  );
}
