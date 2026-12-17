import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { DrawConfirmModal } from './components/DrawConfirmModal';
import { useDrawTheme } from './hooks/useDrawTheme';
import { DrawBottomBar, DrawStudioHeader } from './components/DrawActionsBar';
import { DrawContextMenu, type CanvasContextMenuState } from './components/DrawContextMenu';
import { DrawLayersPanel } from './components/DrawLayersPanel';
import { DrawMinimap } from './components/DrawMinimap';
import { DrawPropertiesPanel } from './components/DrawPropertiesPanel';
import { DrawSearchOverlay } from './components/DrawSearchOverlay';
import { DrawSelectionMiniBar } from './components/DrawSelectionMiniBar';
import { DrawShortcutsPopover } from './components/DrawShortcutsPopover';
import { DrawTextOverlay } from './components/DrawTextOverlay';
import { DrawToolbar } from './components/DrawToolbar';
import { DEFAULT_STYLE } from './constants/defaults';
import {
  renderBackgroundAndGrid,
  renderLaserTrail,
  renderSelectionAndGuides,
} from './engine/canvasOverlays';
import {
  exportToPngBlob,
  exportToSvgString,
  parseSceneJson,
  saveExportedFileWithDialog,
  serializeExcalidrawScene,
  serializeScene,
} from './engine/exportScene';
import { createImageElementFromBlob } from './engine/imageCache';
import { cloneElementsPreserveBindings } from './engine/pointerHelpers';
import { renderDrawElement } from './engine/roughRenderer';
import {
  alignElements,
  expandGroupSelection,
  getOutermostGroupId,
  getParentGroupId,
  groupElements,
  ungroupElements,
} from './geometry/align';
import { syncBoundConnectors } from './geometry/arrows';
import { autoLayoutElements } from './geometry/autoLayout';
import { pickElementAtPoint } from './geometry/hitTest';
import { getElementBounds, getElementCenter, getSelectionBounds } from './geometry/math';
import {
  applyStylePatchToElements,
  computeAutoSizedElementForText,
  resolveCommittedTextElements,
} from './geometry/textMetrics';
import { useCanvasViewport } from './hooks/useCanvasViewport';
import { useDrawHistory, type InitialDrawScene } from './hooks/useDrawHistory';
import { useDrawInteraction } from './hooks/useDrawInteraction';
import {
  copyStyleFromElement,
  getCopiedStyle,
  getSharedDrawClipboard,
  hasCopiedStyle,
  notifyNativePasteHandled,
  parseClipboardElements,
  useDrawKeyboard,
} from './hooks/useDrawKeyboard';
import { useSettingsStore } from '../../core/store/SettingStore';
import { type DiagramTemplate } from './templates/starterDiagrams';
import type {
  AlignMode,
  DrawElement,
  DrawGridSettingMode,
  EditingTextState,
  StyleConfig,
  ToolId,
} from './types/draw';

export interface LuminaDrawWorkspaceProps {
  title?: string;
  isActive?: boolean;
  initialContent?: string;
  externalSceneVersion?: number;
  externalContent?: string;
  /** Optional ref populated with an immediate save flusher for zero-loss vault/tab switches. */
  flushSaveRef?: React.MutableRefObject<(() => Promise<void> | void) | null>;
  onSaveContent?: (serializedJson: string) => Promise<void> | void;
  onNotify?: (title: string, description: string, variant?: 'info' | 'warning' | 'error') => void;
}

function safeParseInitialScene(raw?: string): InitialDrawScene {
  if (!raw || !raw.trim()) {
    return { elements: [], gridEnabled: true, snapToGrid: false, gridStyle: 'dots' };
  }
  try {
    const parsed = parseSceneJson(raw);
    return {
      elements: parsed.elements,
      groupNames: parsed.groupNames,
      gridEnabled: parsed.gridEnabled ?? true,
      snapToGrid: parsed.snapToGrid ?? false,
      gridStyle: parsed.gridStyle ?? 'dots',
    };
  } catch {
    return { elements: [], gridEnabled: true, snapToGrid: false, gridStyle: 'dots' };
  }
}

function cloneElementsSnapshot(list: DrawElement[]): DrawElement[] {
  return list.map((el) => ({
    ...el,
    points: el.points ? el.points.map((p) => ({ ...p })) : undefined,
    pressures: el.pressures ? [...el.pressures] : undefined,
    curvePoint: el.curvePoint ? { ...el.curvePoint } : el.curvePoint,
    startBinding: el.startBinding ? { ...el.startBinding } : el.startBinding,
    endBinding: el.endBinding ? { ...el.endBinding } : el.endBinding,
    groupIds: el.groupIds ? [...el.groupIds] : undefined,
  }));
}

export function LuminaDrawWorkspace({
  title = 'Untitled Canvas',
  isActive = true,
  initialContent,
  externalSceneVersion = 0,
  externalContent,
  flushSaveRef,
  onSaveContent,
  onNotify,
}: LuminaDrawWorkspaceProps) {
  const { isDark, surface } = useDrawTheme();
  const savedDrawGridMode = useSettingsStore(
    (state) => state.settings.drawGridMode ?? 'dots'
  ) as DrawGridSettingMode;

  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const excalidrawInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const textAreaRef = useRef<HTMLTextAreaElement>(null);

  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;
  const onSaveContentRef = useRef(onSaveContent);
  onSaveContentRef.current = onSaveContent;

  const initialSceneRef = useRef<InitialDrawScene | null>(null);
  if (initialSceneRef.current === null) {
    initialSceneRef.current = safeParseInitialScene(initialContent);
  }

  const [viewportSize, setViewportSize] = useState({ width: 960, height: 640 });
  const [activeTool, setActiveTool] = useState<ToolId>('select');
  const [toolLocked, setToolLocked] = useState(false);
  const [penOnlyDraw, setPenOnlyDraw] = useState(false);
  const [propertiesHidden, setPropertiesHidden] = useState(false);
  const [styleConfig, setStyleConfig] = useState<StyleConfig>(DEFAULT_STYLE);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [spacePressed, setSpacePressed] = useState(false);
  const [editingText, setEditingText] = useState<EditingTextState | null>(null);
  const [draftText, setDraftText] = useState('');
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [minimapOpen, setMinimapOpen] = useState(true);
  const [imageTick, setImageTick] = useState(0);
  const [renameRequestTick, setRenameRequestTick] = useState(0);
  const [contextMenu, setContextMenu] = useState<CanvasContextMenuState | null>(null);

  // Baseline snapshot captured BEFORE the first Align / Distribute / Pack / Match / Flow operation
  // so the user can experiment freely and click Reset once to restore the exact normal state.
  const layoutResetBaselineRef = useRef<DrawElement[] | null>(null);
  const layoutResetScopeKeyRef = useRef<string>('');
  const [canResetLayout, setCanResetLayout] = useState(false);

  const clearLayoutResetBaseline = useCallback(() => {
    if (layoutResetBaselineRef.current !== null) {
      layoutResetBaselineRef.current = null;
      layoutResetScopeKeyRef.current = '';
      setCanResetLayout(false);
    }
  }, []);

  const handleSelectTool = useCallback((tool: ToolId) => {
    setActiveTool(tool);
    if (tool !== 'select') {
      setSelectedIds([]);
      setEditingGroupId(null);
    }
  }, []);

  const {
    elements,
    elementsRef,
    groupNames,
    renameGroup: setGroupName,
    gridEnabled,
    setGridEnabled,
    gridStyle,
    setGridStyle,
    snapToGrid,
    setSnapToGrid,
    canUndo,
    canRedo,
    setLiveElements,
    commitSnapshot,
    applyChange,
    undo,
    redo,
    resetScene,
  } = useDrawHistory(initialSceneRef.current);

  // Hydrate and keep grid mode synced with OS app-data settings.json (`drawGridMode`).
  // Loading or importing a vault scene must never overwrite the user's saved grid preference.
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
    screenToScene,
    sceneToScreen,
    panBy,
    centerOnPoint,
    zoomAtPoint,
    zoomByFactor,
    resetZoom,
    zoomToFit,
  } = useCanvasViewport();

  const committingTextRef = useRef(false);
  const preEditTextSnapshotRef = useRef<DrawElement[] | null>(null);

  const startEditText = useCallback((state: EditingTextState) => {
    committingTextRef.current = false;
    preEditTextSnapshotRef.current = elementsRef.current;
    setEditingText(state);
    setDraftText(state.initialText);
    window.setTimeout(() => {
      textAreaRef.current?.focus();
      textAreaRef.current?.select();
    }, 0);
  }, [elementsRef]);

  // Live auto-grow shapes, stickies, cards, and text boxes as the user types
  const handleDraftTextChange = useCallback(
    (nextVal: string) => {
      setDraftText(nextVal);
      if (!editingText) return;
      const targetId = editingText.elementId;
      setLiveElements((prev) => {
        let resized = false;
        const mapped = prev.map((el) => {
          if (el.id !== targetId) return el;
          const nextEl = computeAutoSizedElementForText(el, nextVal);
          if (nextEl !== el) resized = true;
          return nextEl;
        });
        return resized ? syncBoundConnectors(mapped, new Set([targetId])) : prev;
      });
    },
    [editingText, setLiveElements]
  );

  const commitEditingText = useCallback(() => {
    if (!editingText || committingTextRef.current) return;
    committingTextRef.current = true;
    const rawText = draftText;
    const targetId = editingText.elementId;
    const isNewText = editingText.isNewTextElement;
    const originalSnap = preEditTextSnapshotRef.current ?? elementsRef.current;
    preEditTextSnapshotRef.current = null;
    setEditingText(null);

    const res = resolveCommittedTextElements(elementsRef.current, targetId, rawText, isNewText);
    if (!res.changed) {
      if (res.clearedSelection) {
        setLiveElements(res.nextElements);
        setSelectedIds([]);
      }
      return;
    }

    const undoBaseline = isNewText
      ? originalSnap.filter((el) => el.id !== targetId)
      : originalSnap;
    commitSnapshot(undoBaseline, res.nextElements);
    if (res.clearedSelection) setSelectedIds([]);
  }, [commitSnapshot, draftText, editingText, elementsRef, setLiveElements]);

  const closeContextMenu = useCallback(() => setContextMenu(null), []);
  const closeConfirmClear = useCallback(() => setConfirmClearOpen(false), []);
  const closeShortcuts = useCallback(() => setShortcutsOpen(false), []);
  const closeSearch = useCallback(() => setSearchOpen(false), []);
  const closeLayers = useCallback(() => setLayersOpen(false), []);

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
    onManualEdit: clearLayoutResetBaseline,
    onCloseContextMenu: closeContextMenu,
  });

  const hasMeasuredViewportRef = useRef(false);
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      const nextW = Math.floor(rect.width);
      const nextH = Math.floor(rect.height);
      if (nextW > 0 && nextH > 0) {
        hasMeasuredViewportRef.current = true;
        setViewportSize((prev) =>
          prev.width === nextW && prev.height === nextH ? prev : { width: nextW, height: nextH }
        );
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isActive]);

  const handleImageReady = useCallback(() => {
    setImageTick((t) => t + 1);
  }, []);

  const paintCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const w = viewportSize.width;
    const h = viewportSize.height;
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    renderBackgroundAndGrid(ctx, w, h, camera, isDark, gridEnabled, gridStyle, {
      bgCanvas: surface.bgCanvas,
      accentRgb: surface.accentRgb,
    });

    ctx.save();
    ctx.translate(camera.x, camera.y);
    ctx.scale(camera.zoom, camera.zoom);

    // Viewport culling for 60-120fps panning & zooming on large diagrams
    const pad = 140 / Math.max(0.1, camera.zoom);
    const viewMinX = -camera.x / camera.zoom - pad;
    const viewMinY = -camera.y / camera.zoom - pad;
    const viewMaxX = (-camera.x + w) / camera.zoom + pad;
    const viewMaxY = (-camera.y + h) / camera.zoom + pad;

    for (const el of elements) {
      const b = getElementBounds(el);
      if (
        b.x + b.width < viewMinX ||
        b.x > viewMaxX ||
        b.y + b.height < viewMinY ||
        b.y > viewMaxY
      ) {
        continue;
      }
      renderDrawElement(
        ctx,
        el,
        isDark,
        interaction.eraseHoverIds.has(el.id),
        editingText?.elementId === el.id,
        handleImageReady
      );
    }

    const selectedSet = new Set(selectedIds);
    const selectedEls = elements.filter((el) => selectedSet.has(el.id) && !el.isHidden);
    const hoveredEl = interaction.hoveredElementId
      ? elements.find((el) => el.id === interaction.hoveredElementId && !el.isHidden) ?? null
      : null;
    renderSelectionAndGuides(
      ctx,
      selectedEls,
      interaction.marqueeBox,
      interaction.snapBindTarget,
      interaction.alignmentGuides,
      camera.zoom,
      isDark,
      hoveredEl,
      interaction.snapBindPoint,
      interaction.transformHud,
      elements,
      editingGroupId,
      groupNames,
      interaction.isInteracting,
      interaction.hoveredQuickPort
    );

    if (interaction.laserPoints.length > 0) {
      renderLaserTrail(ctx, interaction.laserPoints, Date.now(), camera.zoom);
    }
    ctx.restore();
    ctx.restore();
  }, [
    camera,
    editingGroupId,
    editingText?.elementId,
    elements,
    gridEnabled,
    gridStyle,
    groupNames,
    handleImageReady,
    imageTick,
    interaction.alignmentGuides,
    interaction.eraseHoverIds,
    interaction.hoveredElementId,
    interaction.hoveredQuickPort,
    interaction.isInteracting,
    interaction.laserPoints,
    interaction.marqueeBox,
    interaction.snapBindPoint,
    interaction.snapBindTarget,
    interaction.transformHud,
    isDark,
    surface,
    selectedIds,
    viewportSize.height,
    viewportSize.width,
  ]);

  useEffect(() => {
    const rafId = window.requestAnimationFrame(() => {
      paintCanvas();
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [paintCanvas]);

  const laserPointsRef = useRef(interaction.laserPoints);
  laserPointsRef.current = interaction.laserPoints;
  const paintCanvasRef = useRef(paintCanvas);
  paintCanvasRef.current = paintCanvas;
  const setLaserPoints = interaction.setLaserPoints;
  const hasLaserPoints = interaction.laserPoints.length > 0;

  useEffect(() => {
    if (!hasLaserPoints) return;
    let rafId = 0;
    const tick = () => {
      const now = Date.now();
      const pts = laserPointsRef.current;
      if (pts.length === 0 || pts.every((p) => now - p.createdAt >= 650)) {
        setLaserPoints((prev) => (prev.length === 0 ? prev : []));
        return;
      }
      paintCanvasRef.current();
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [hasLaserPoints, setLaserPoints]);

  const selectedElements = useMemo(
    () => elements.filter((el) => selectedIds.includes(el.id) && !el.isHidden),
    [elements, selectedIds]
  );

  // Clear layout reset baseline if user switches to a completely different selection set
  const selectionScopeKey = useMemo(() => [...selectedIds].sort().join(','), [selectedIds]);
  useEffect(() => {
    if (
      layoutResetBaselineRef.current !== null &&
      layoutResetScopeKeyRef.current !== 'board' &&
      layoutResetScopeKeyRef.current !== selectionScopeKey
    ) {
      clearLayoutResetBaseline();
    }
  }, [clearLayoutResetBaseline, selectionScopeKey]);

  const previewStyleSnapshotRef = useRef<DrawElement[] | null>(null);
  const handlePreviewStyle = useCallback(
    (patch: Partial<StyleConfig> & { curved?: boolean; cardSource?: string }) => {
      const { curved: _curved, cardSource: _cardSource, ...stylePatch } = patch;
      if (Object.keys(stylePatch).length > 0) {
        setStyleConfig((prev) => ({ ...prev, ...stylePatch }));
      }
      if (selectedIds.length === 0) return;
      if (!previewStyleSnapshotRef.current) {
        previewStyleSnapshotRef.current = elementsRef.current;
      }
      setLiveElements((prev) => applyStylePatchToElements(prev, selectedIds, patch));
    },
    [elementsRef, selectedIds, setLiveElements]
  );

  const handleCommitPreviewStyle = useCallback(() => {
    const snap = previewStyleSnapshotRef.current;
    previewStyleSnapshotRef.current = null;
    if (snap && elementsRef.current !== snap) {
      commitSnapshot(snap, elementsRef.current);
    }
  }, [commitSnapshot, elementsRef]);

  const handleStyleChange = useCallback(
    (patch: Partial<StyleConfig> & { curved?: boolean; cardSource?: string }) => {
      const { curved: _curved, cardSource: _cardSource, ...stylePatch } = patch;
      if (Object.keys(stylePatch).length > 0) {
        setStyleConfig((prev) => ({ ...prev, ...stylePatch }));
      }
      if (selectedIds.length === 0) return;
      applyChange((prev) => applyStylePatchToElements(prev, selectedIds, patch));
    },
    [applyChange, selectedIds]
  );

  const handleRenameElement = useCallback(
    (elementId: string, name: string) => {
      const clean = name.trim();
      applyChange((prev) =>
        prev.map((el) =>
          el.id === elementId
            ? { ...el, name: clean || undefined, updatedAt: Date.now() }
            : el
        )
      );
    },
    [applyChange]
  );

  const handleUpdateGeometry = useCallback(
    (
      elementId: string,
      patch: Partial<{ x: number; y: number; width: number; height: number; angleDeg: number }>
    ) => {
      clearLayoutResetBaseline();
      applyChange((prev) => {
        const next = prev.map((el) => {
          if (el.id !== elementId || el.isLocked) return el;
          return {
            ...el,
            x: patch.x ?? el.x,
            y: patch.y ?? el.y,
            width: patch.width !== undefined ? Math.max(8, patch.width) : el.width,
            height: patch.height !== undefined ? Math.max(8, patch.height) : el.height,
            angle:
              patch.angleDeg !== undefined ? (patch.angleDeg * Math.PI) / 180 : el.angle,
            updatedAt: Date.now(),
          };
        });
        return syncBoundConnectors(next, new Set([elementId]));
      });
    },
    [applyChange, clearLayoutResetBaseline]
  );

  const deleteSelection = useCallback(() => {
    const del = new Set(
      elementsRef.current
        .filter((e) => selectedIds.includes(e.id) && !e.isLocked)
        .map((e) => e.id)
    );
    if (del.size === 0) return;
    clearLayoutResetBaseline();
    applyChange((prev) =>
      prev
        .filter((el) => !del.has(el.id))
        .map((el) => ({
          ...el,
          startBinding: el.startBinding && del.has(el.startBinding.elementId) ? null : el.startBinding,
          endBinding: el.endBinding && del.has(el.endBinding.elementId) ? null : el.endBinding,
        }))
    );
    setSelectedIds((prev) => prev.filter((id) => !del.has(id)));
  }, [applyChange, clearLayoutResetBaseline, elementsRef, selectedIds]);

  const duplicateSelection = useCallback(
    (sourceList?: DrawElement[]) => {
      const selSet = new Set(selectedIds);
      const targets =
        sourceList ?? elementsRef.current.filter((el) => selSet.has(el.id) && !el.isHidden);
      if (targets.length === 0) return;
      clearLayoutResetBaseline();
      const cloned = cloneElementsPreserveBindings(elementsRef.current, targets, 24, 24);
      applyChange((prev) => [...prev, ...cloned.cloned]);
      setSelectedIds(cloned.clonedIds);
    },
    [applyChange, clearLayoutResetBaseline, elementsRef, selectedIds]
  );

  const reorderSelection = useCallback(
    (direction: 'front' | 'forward' | 'backward' | 'back') => {
      if (selectedIds.length === 0) return;
      const selSet = new Set(selectedIds);
      applyChange((prev) => {
        const next = [...prev];
        if (direction === 'front') {
          return [...next.filter((e) => !selSet.has(e.id)), ...next.filter((e) => selSet.has(e.id))];
        }
        if (direction === 'back') {
          return [...next.filter((e) => selSet.has(e.id)), ...next.filter((e) => !selSet.has(e.id))];
        }
        if (direction === 'forward') {
          for (let i = next.length - 2; i >= 0; i -= 1) {
            if (selSet.has(next[i].id) && !selSet.has(next[i + 1].id)) {
              [next[i], next[i + 1]] = [next[i + 1], next[i]];
            }
          }
          return next;
        }
        for (let i = 1; i < next.length; i += 1) {
          if (selSet.has(next[i].id) && !selSet.has(next[i - 1].id)) {
            [next[i], next[i - 1]] = [next[i - 1], next[i]];
          }
        }
        return next;
      });
    },
    [applyChange, selectedIds]
  );

  const handleGroup = useCallback(() => {
    const res = groupElements(elementsRef.current, selectedIds);
    if (res.nextElements === elementsRef.current) return;
    commitSnapshot(elementsRef.current, res.nextElements);
    if (res.groupId) {
      const existingCount = Object.keys(groupNames).length;
      setGroupName(res.groupId, `Group ${existingCount + 1}`);
    }
    onNotifyRef.current?.('Grouped', `${selectedIds.length} elements grouped`, 'info');
  }, [commitSnapshot, elementsRef, groupNames, selectedIds, setGroupName]);

  const handleUngroup = useCallback(() => {
    const next = ungroupElements(elementsRef.current, selectedIds);
    if (next === elementsRef.current) return;
    commitSnapshot(elementsRef.current, next);
    setEditingGroupId(null);
    onNotifyRef.current?.('Ungrouped', 'Selection ungrouped', 'info');
  }, [commitSnapshot, elementsRef, selectedIds]);

  const handleEnterGroup = useCallback(
    (groupId: string) => {
      setEditingGroupId(groupId);
      const firstMember = elementsRef.current.find(
        (el) => !el.isHidden && el.groupIds?.includes(groupId)
      );
      if (firstMember) {
        setSelectedIds(expandGroupSelection(elementsRef.current, [firstMember.id], groupId));
      }
    },
    [elementsRef]
  );

  const handleExitGroup = useCallback(() => {
    if (!editingGroupId) return;
    const parent = getParentGroupId(elementsRef.current, editingGroupId);
    setEditingGroupId(parent);
    const groupMembers = elementsRef.current
      .filter((el) => !el.isHidden && el.groupIds?.includes(editingGroupId))
      .map((el) => el.id);
    if (groupMembers.length > 0) {
      setSelectedIds(groupMembers);
    }
  }, [editingGroupId, elementsRef]);

  const handleToggleLockIds = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      const targets = elementsRef.current.filter((el) => idSet.has(el.id));
      const shouldLock = !targets.some((el) => el.isLocked);
      applyChange((prev) =>
        prev.map((el) =>
          idSet.has(el.id) ? { ...el, isLocked: shouldLock, updatedAt: Date.now() } : el
        )
      );
    },
    [applyChange, elementsRef]
  );

  const handleToggleLockElements = useCallback(() => {
    handleToggleLockIds(selectedIds);
  }, [handleToggleLockIds, selectedIds]);

  // Opt-in toggle for Section Frames: attach/detach contained shapes when moving the frame
  const handleToggleFrameAttach = useCallback(() => {
    const frameIds = new Set(
      elementsRef.current
        .filter((el) => selectedIds.includes(el.id) && el.type === 'frame' && !el.isLocked)
        .map((el) => el.id)
    );
    if (frameIds.size === 0) return;
    const anyAttached = elementsRef.current.some(
      (el) => frameIds.has(el.id) && el.frameMoveChildren === true
    );
    const nextAttach = !anyAttached;
    applyChange((prev) =>
      prev.map((el) =>
        frameIds.has(el.id)
          ? { ...el, frameMoveChildren: nextAttach, updatedAt: Date.now() }
          : el
      )
    );
  }, [applyChange, elementsRef, selectedIds]);

  const handleToggleHideIds = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      const targets = elementsRef.current.filter((el) => idSet.has(el.id));
      const shouldHide = !targets.every((el) => el.isHidden);
      applyChange((prev) =>
        prev.map((el) =>
          idSet.has(el.id) ? { ...el, isHidden: shouldHide, updatedAt: Date.now() } : el
        )
      );
      if (shouldHide) {
        setSelectedIds((prev) => prev.filter((id) => !idSet.has(id)));
      }
    },
    [applyChange, elementsRef]
  );

  const handleAlign = useCallback(
    (mode: AlignMode) => {
      const current = elementsRef.current;
      const next = alignElements(current, selectedIds, mode, editingGroupId);
      if (next === current) return;
      if (layoutResetBaselineRef.current === null) {
        layoutResetBaselineRef.current = cloneElementsSnapshot(current);
        layoutResetScopeKeyRef.current = selectionScopeKey;
        setCanResetLayout(true);
      }
      commitSnapshot(current, next);
    },
    [commitSnapshot, editingGroupId, elementsRef, selectedIds, selectionScopeKey]
  );

  const handleAutoLayout = useCallback(
    (direction: 'LR' | 'TB') => {
      const current = elementsRef.current;
      if (current.length < 2) return;
      const next = autoLayoutElements(current, selectedIds, direction);
      if (next === current) return;
      if (layoutResetBaselineRef.current === null) {
        layoutResetBaselineRef.current = cloneElementsSnapshot(current);
        layoutResetScopeKeyRef.current = selectedIds.length >= 2 ? selectionScopeKey : 'board';
        setCanResetLayout(true);
      }
      commitSnapshot(current, next);
      zoomToFit(next, viewportSize.width, viewportSize.height);
      onNotifyRef.current?.(
        direction === 'LR' ? 'Arranged left-to-right' : 'Arranged top-to-bottom',
        'Click Reset anytime to restore original positions',
        'info'
      );
    },
    [
      commitSnapshot,
      elementsRef,
      selectedIds,
      selectionScopeKey,
      viewportSize.height,
      viewportSize.width,
      zoomToFit,
    ]
  );

  const handleResetLayout = useCallback(() => {
    const baseline = layoutResetBaselineRef.current;
    if (!baseline) return;
    commitSnapshot(elementsRef.current, cloneElementsSnapshot(baseline));
    clearLayoutResetBaseline();
    onNotifyRef.current?.('Layout reset', 'Restored elements to their original positions', 'info');
  }, [clearLayoutResetBaseline, commitSnapshot, elementsRef]);

  const handleUndo = useCallback(() => {
    clearLayoutResetBaseline();
    return undo();
  }, [clearLayoutResetBaseline, undo]);

  const handleRedo = useCallback(() => {
    clearLayoutResetBaseline();
    return redo();
  }, [clearLayoutResetBaseline, redo]);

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
      const combined = [...incomingFrames, ...existing, ...incomingOther];
      commitSnapshot(existing, combined);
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
      viewportSize.height,
      viewportSize.width,
      zoomToFit,
    ]
  );

  const handleTriggerRename = useCallback(() => {
    if (selectedElements.length === 0) return;
    setPropertiesHidden(false);
    setRenameRequestTick((t) => t + 1);
  }, [selectedElements.length]);

  const handleEditSelectedText = useCallback(() => {
    const target = selectedElements[0];
    if (!target || target.isLocked) return;
    if (
      target.type === 'text' ||
      target.type === 'rectangle' ||
      target.type === 'diamond' ||
      target.type === 'ellipse' ||
      target.type === 'arrow' ||
      target.type === 'line' ||
      target.type === 'frame' ||
      target.type === 'sticky' ||
      target.type === 'card'
    ) {
      const initialText =
        target.type === 'card'
          ? [target.cardTitle, target.text].filter(Boolean).join('\n')
          : target.text ?? '';
      startEditText({ elementId: target.id, initialText, isNewTextElement: false });
    }
  }, [selectedElements, startEditText]);

  const handleOpenSearch = useCallback(() => {
    if (elementsRef.current.length > 0) setSearchOpen(true);
  }, [elementsRef]);

  const handleToggleLayers = useCallback(() => setLayersOpen((v) => !v), []);

  // Format Painter: Copy Style (Ctrl+Alt+C) & Paste Style (Ctrl+Alt+V)
  const handleCopyStyle = useCallback(() => {
    const primary = selectedElements[0];
    if (!primary) return;
    copyStyleFromElement(primary);
    onNotifyRef.current?.('Style copied', 'Select shapes and press Ctrl+Alt+V to paste style', 'info');
  }, [selectedElements]);

  const handlePasteStyle = useCallback(() => {
    const style = getCopiedStyle();
    if (!style || selectedIds.length === 0) return;
    handleStyleChange(style);
    onNotifyRef.current?.('Style pasted', `Applied style to ${selectedIds.length} element(s)`, 'info');
  }, [handleStyleChange, selectedIds.length]);

  useDrawKeyboard({
    enabled:
      isActive &&
      !editingText &&
      !shortcutsOpen &&
      !confirmClearOpen &&
      !searchOpen &&
      !contextMenu,
    elementsRef,
    selectedIds,
    selectedElements,
    editingGroupId,
    viewportSize,
    setSelectedIds,
    setActiveTool: handleSelectTool,
    setToolLocked,
    setSpacePressed,
    setShortcutsOpen,
    undo: handleUndo,
    redo: handleRedo,
    deleteSelection,
    duplicateSelection,
    reorderSelection,
    onGroup: handleGroup,
    onUngroup: handleUngroup,
    onExitGroup: handleExitGroup,
    onToggleLockElements: handleToggleLockElements,
    onToggleLayers: handleToggleLayers,
    onToggleProperties: () => setPropertiesHidden((v) => !v),
    onCopyStyle: handleCopyStyle,
    onPasteStyle: handlePasteStyle,
    onRenameSelected: handleTriggerRename,
    onOpenSearch: handleOpenSearch,
    onEditSelectedText: handleEditSelectedText,
    applyChange,
    resetZoom,
    zoomToFit,
    onNotify: onNotifyRef.current,
  });

  const handleCanvasContextMenu = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      e.preventDefault();
      e.stopPropagation();
      if (editingText) return;

      const rect = canvasRef.current?.getBoundingClientRect();
      const sx = rect ? e.clientX - rect.left : e.clientX;
      const sy = rect ? e.clientY - rect.top : e.clientY;
      const scenePt = screenToScene(sx, sy);
      const tol = 8 / cameraRef.current.zoom;
      const hit = pickElementAtPoint(elementsRef.current, scenePt, tol, selectedIds);

      let activeSelIds = selectedIds;
      if (hit && !selectedIds.includes(hit.id)) {
        const nextEditing =
          editingGroupId && !hit.groupIds?.includes(editingGroupId) ? null : editingGroupId;
        if (nextEditing !== editingGroupId) setEditingGroupId(nextEditing);
        activeSelIds = expandGroupSelection(elementsRef.current, [hit.id], nextEditing);
        setSelectedIds(activeSelIds);
      } else if (!hit) {
        activeSelIds = [];
        setSelectedIds([]);
      }

      const selEls = elementsRef.current.filter(
        (el) => activeSelIds.includes(el.id) && !el.isHidden
      );
      const outerGroups = new Set(selEls.map((el) => getOutermostGroupId(el)));
      const singleOuterGroup =
        selEls.length >= 2 && outerGroups.size === 1 ? Array.from(outerGroups)[0] : null;
      const singleEl = selEls.length === 1 ? selEls[0] : null;
      const canEditText = Boolean(
        singleEl &&
          !singleEl.isLocked &&
          singleEl.type !== 'freedraw' &&
          singleEl.type !== 'image'
      );

      setContextMenu({
        x: e.clientX,
        y: e.clientY,
        hasSelection: selEls.length > 0,
        selectionCount: selEls.length,
        canEditText,
        canGroup: selEls.length >= 2 && !singleOuterGroup,
        canUngroup: selEls.some((el) => (el.groupIds?.length ?? 0) > 0),
        canEnterGroup: Boolean(singleOuterGroup && editingGroupId !== singleOuterGroup),
        isInGroup: Boolean(editingGroupId),
        anyLocked: selEls.some((el) => el.isLocked),
        canResetLayout,
        hasCopiedStyle: hasCopiedStyle(),
      });
    },
    [
      cameraRef,
      canResetLayout,
      editingGroupId,
      editingText,
      elementsRef,
      screenToScene,
      selectedIds,
    ]
  );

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
    [applyChange, clearLayoutResetBaseline, screenToScene]
  );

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

      // Priority 1: External clipboard images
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

      // Priority 2: Cross-board / cross-vault Lumina Draw clipboard payload
      const textData = e.clipboardData?.getData('text/plain') ?? '';
      const clipboardEls = parseClipboardElements(textData);
      if (clipboardEls && clipboardEls.length > 0) {
        notifyNativePasteHandled();
        e.preventDefault();
        duplicateSelection(clipboardEls);
        return;
      }

      // Priority 3: Shared in-memory clipboard fallback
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

  const handleWheel = useCallback(
    (e: React.WheelEvent<HTMLCanvasElement>) => {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return;
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        zoomAtPoint(
          e.clientX - rect.left,
          e.clientY - rect.top,
          cameraRef.current.zoom * (e.deltaY < 0 ? 1.1 : 0.91)
        );
      } else {
        panBy(-e.deltaX, -e.deltaY);
      }
    },
    [cameraRef, panBy, zoomAtPoint]
  );

  const serializeCurrentScene = useCallback((): string => {
    return serializeScene(elementsRef.current, gridEnabled, snapToGrid, gridStyle, groupNames);
  }, [elementsRef, gridEnabled, gridStyle, groupNames, snapToGrid]);

  // Fit initial non-empty diagram once viewport is genuinely visible and measured
  const didInitialFitRef = useRef(false);
  useEffect(() => {
    if (didInitialFitRef.current) return;
    if (!isActive || !hasMeasuredViewportRef.current) return;
    if (viewportSize.width <= 0 || viewportSize.height <= 0) return;
    didInitialFitRef.current = true;
    if (elementsRef.current.length > 0) {
      zoomToFit(elementsRef.current, viewportSize.width, viewportSize.height);
    }
  }, [elementsRef, isActive, viewportSize.height, viewportSize.width, zoomToFit]);

  // Sync ONLY when external content updates (e.g. AI Agent or MCP updates an already-open canvas)
  const lastExternalVersionRef = useRef<number>(externalSceneVersion);
  const suppressNextAutosaveRef = useRef<boolean>(true);
  const pendingSaveTimerRef = useRef<number | null>(null);
  const viewportSizeRef = useRef(viewportSize);
  viewportSizeRef.current = viewportSize;

  useEffect(() => {
    if (externalSceneVersion === lastExternalVersionRef.current) return;
    lastExternalVersionRef.current = externalSceneVersion;

    clearLayoutResetBaseline();
    const parsed = safeParseInitialScene(externalContent);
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
    if (parsed.elements.length > 0) {
      zoomToFit(parsed.elements, vp.width, vp.height, 1.0);
    } else {
      resetZoom(vp.width, vp.height);
    }
  }, [
    clearLayoutResetBaseline,
    externalContent,
    externalSceneVersion,
    resetScene,
    resetZoom,
    savedDrawGridMode,
    zoomToFit,
  ]);

  // Seamless note-identical auto-save (250ms debounce + immediate flush on unmount/Ctrl+S/vault switch)
  const latestSceneMetaRef = useRef({ gridEnabled, snapToGrid, gridStyle, groupNames });
  latestSceneMetaRef.current = { gridEnabled, snapToGrid, gridStyle, groupNames };

  const flushSaveNow = useCallback(async () => {
    if (pendingSaveTimerRef.current !== null) {
      window.clearTimeout(pendingSaveTimerRef.current);
      pendingSaveTimerRef.current = null;
    }
    if (!onSaveContentRef.current) return;
    const meta = latestSceneMetaRef.current;
    const payload = serializeScene(
      elementsRef.current,
      meta.gridEnabled,
      meta.snapToGrid,
      meta.gridStyle,
      meta.groupNames
    );
    await onSaveContentRef.current(payload);
  }, [elementsRef]);

  useEffect(() => {
    if (!flushSaveRef) return;
    flushSaveRef.current = flushSaveNow;
    return () => {
      if (flushSaveRef.current === flushSaveNow) {
        flushSaveRef.current = null;
      }
    };
  }, [flushSaveNow, flushSaveRef]);

  useEffect(() => {
    if (!onSaveContentRef.current) return;
    if (interaction.isInteracting || editingText) return;
    if (suppressNextAutosaveRef.current) {
      suppressNextAutosaveRef.current = false;
      return;
    }

    pendingSaveTimerRef.current = window.setTimeout(() => {
      pendingSaveTimerRef.current = null;
      const payload = serializeCurrentScene();
      void onSaveContentRef.current?.(payload);
    }, 250);
    return () => {
      if (pendingSaveTimerRef.current !== null) {
        window.clearTimeout(pendingSaveTimerRef.current);
        pendingSaveTimerRef.current = null;
      }
    };
  }, [
    editingText,
    elements,
    gridEnabled,
    gridStyle,
    groupNames,
    interaction.isInteracting,
    serializeCurrentScene,
    snapToGrid,
  ]);

  // Flush any pending unsaved changes immediately when closing tab / unmounting
  useEffect(() => {
    return () => {
      if (pendingSaveTimerRef.current !== null) {
        window.clearTimeout(pendingSaveTimerRef.current);
        pendingSaveTimerRef.current = null;
        if (onSaveContentRef.current) {
          const meta = latestSceneMetaRef.current;
          void onSaveContentRef.current(
            serializeScene(
              elementsRef.current,
              meta.gridEnabled,
              meta.snapToGrid,
              meta.gridStyle,
              meta.groupNames
            )
          );
        }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Ctrl+S / Cmd+S saves immediately
  useEffect(() => {
    if (!isActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        flushSaveNow();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [flushSaveNow, isActive]);

  const importDiagramTextFile = useCallback(
    async (fileName: string, rawText: string) => {
      try {
        clearLayoutResetBaseline();
        const parsed = parseSceneJson(rawText);
        commitSnapshot(elementsRef.current, parsed.elements);
        // Preserve user's saved `drawGridMode` preference from settings.json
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
      setGridEnabled,
      setGridStyle,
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

  const handleOpenFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await importDiagramTextFile(file.name, await file.text());
  };

  const activeDisplayName = title || 'Untitled Canvas';

  const handleExportPng = async () => {
    try {
      const blob = await exportToPngBlob(elements, isDark, true);
      const res = await saveExportedFileWithDialog(
        blob,
        `${activeDisplayName.toLowerCase().replace(/\s+/g, '-')}.png`
      );
      if (res.saved) {
        onNotifyRef.current?.('PNG exported', 'Saved 2x high-resolution PNG', 'info');
      }
    } catch (err) {
      onNotifyRef.current?.(
        'Export failed',
        err instanceof Error ? err.message : 'Could not export PNG',
        'error'
      );
    }
  };

  const handleCopyPng = async () => {
    try {
      const blob = await exportToPngBlob(elements, isDark, true);
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        onNotifyRef.current?.('Copied PNG', 'Diagram copied to clipboard', 'info');
      } else {
        const res = await saveExportedFileWithDialog(blob, `${activeDisplayName}.png`);
        if (res.saved) {
          onNotifyRef.current?.('PNG exported', 'Saved PNG image', 'info');
        }
      }
    } catch {
      void handleExportPng();
    }
  };

  const handleInsertTemplate = (tpl: DiagramTemplate) => {
    const nextEls = tpl.createElements();
    handleInsertImportedElements(nextEls, `Template: ${tpl.label}`);
  };

  // Cycle strictly Dots -> Lines -> Clean -> Dots and persist in OS app-data settings.json
  const handleCycleGridMode = useCallback(() => {
    const nextMode: DrawGridSettingMode = !gridEnabled
      ? 'dots'
      : gridStyle === 'dots'
        ? 'lines'
        : 'clean';

    if (nextMode === 'clean') {
      setGridEnabled(false);
    } else {
      setGridStyle(nextMode);
      setGridEnabled(true);
    }
    void useSettingsStore.getState().updateSetting('drawGridMode', nextMode);
  }, [gridEnabled, gridStyle, setGridEnabled, setGridStyle]);

  const handleFocusElement = useCallback(
    (el: DrawElement) => {
      if (el.isHidden) {
        handleToggleHideIds([el.id]);
      }
      setSelectedIds([el.id]);
      setActiveTool('select');
      const center = getElementCenter(el);
      centerOnPoint(center.x, center.y, viewportSize.width, viewportSize.height);
    },
    [centerOnPoint, handleToggleHideIds, viewportSize.height, viewportSize.width]
  );

  const handleLayersSelect = useCallback(
    (ids: string[], nextEditingGroup?: string | null) => {
      setSelectedIds(ids);
      setActiveTool('select');
      if (nextEditingGroup !== undefined) {
        setEditingGroupId(nextEditingGroup);
      }
    },
    []
  );

  const editingElement = editingText
    ? elements.find((el) => el.id === editingText.elementId) ?? null
    : null;
  const hasStyleContext =
    selectedIds.length > 0 ||
    (activeTool !== 'select' &&
      activeTool !== 'hand' &&
      activeTool !== 'eraser' &&
      activeTool !== 'laser');
  const showProperties = hasStyleContext && !propertiesHidden;
  const activeStrokeColor = selectedElements[0]?.strokeColor ?? styleConfig.strokeColor;

  const singleOuterGroupIdForCtx = useMemo(() => {
    if (selectedElements.length < 2) return null;
    const gids = new Set(selectedElements.map((el) => getOutermostGroupId(el)));
    return gids.size === 1 ? Array.from(gids)[0] ?? null : null;
  }, [selectedElements]);

  return (
    <div
      onDragOver={(e) => {
        if (Array.from(e.dataTransfer.types).includes('Files')) e.preventDefault();
      }}
      onDrop={handleDropFiles}
      className={`${isDark ? 'dark ' : ''}lumina-draw-root flex flex-col w-full h-full overflow-hidden select-none bg-[var(--bg-editor)] text-[var(--text-main)]`}
    >
      <div ref={containerRef} className="relative flex-1 min-h-0 overflow-hidden">
        <canvas
          ref={canvasRef}
          onPointerDown={interaction.handlePointerDown}
          onPointerMove={interaction.handlePointerMove}
          onPointerUp={interaction.handlePointerUp}
          onPointerCancel={interaction.handlePointerUp}
          onDoubleClick={interaction.handleDoubleClick}
          onContextMenu={handleCanvasContextMenu}
          onWheel={handleWheel}
          style={{ cursor: interaction.cursorStyle, touchAction: 'none' }}
          className="absolute inset-0 block w-full h-full"
        />

        <DrawStudioHeader
          gridEnabled={gridEnabled}
          gridStyle={gridStyle}
          snapToGrid={snapToGrid}
          elementCount={elements.length}
          activeStrokeColor={activeStrokeColor}
          showStyleToggle={hasStyleContext}
          propertiesOpen={!propertiesHidden}
          onToggleProperties={() => setPropertiesHidden((v) => !v)}
          onCycleGridMode={handleCycleGridMode}
          onToggleSnap={() => setSnapToGrid((v) => !v)}
          onOpenFile={() => fileInputRef.current?.click()}
          onImportExcalidraw={() => excalidrawInputRef.current?.click()}
          onSaveJson={() => {
            void (async () => {
              try {
                const json = serializeScene(elements, gridEnabled, snapToGrid, gridStyle, groupNames);
                const res = await saveExportedFileWithDialog(
                  new Blob([json], { type: 'application/json' }),
                  `${activeDisplayName}.lumina.json`
                );
                if (res.saved) {
                  onNotifyRef.current?.('Scene saved', `Saved ${activeDisplayName}.lumina.json`, 'info');
                }
              } catch (err) {
                onNotifyRef.current?.(
                  'Export failed',
                  err instanceof Error ? err.message : 'Could not save scene',
                  'error'
                );
              }
            })();
          }}
          onExportExcalidraw={() => {
            void (async () => {
              try {
                const json = serializeExcalidrawScene(elements);
                const res = await saveExportedFileWithDialog(
                  new Blob([json], { type: 'application/json' }),
                  `${activeDisplayName}.excalidraw`
                );
                if (res.saved) {
                  onNotifyRef.current?.(
                    'Excalidraw exported',
                    `Saved ${activeDisplayName}.excalidraw`,
                    'info'
                  );
                }
              } catch (err) {
                onNotifyRef.current?.(
                  'Export failed',
                  err instanceof Error ? err.message : 'Could not export Excalidraw file',
                  'error'
                );
              }
            })();
          }}
          onExportPng={() => void handleExportPng()}
          onCopyPng={() => void handleCopyPng()}
          onExportSvg={() => {
            void (async () => {
              try {
                const svg = exportToSvgString(elements, isDark, true);
                const res = await saveExportedFileWithDialog(
                  new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }),
                  `${activeDisplayName}.svg`
                );
                if (res.saved) {
                  onNotifyRef.current?.('SVG exported', 'Saved clean vector SVG', 'info');
                }
              } catch (err) {
                onNotifyRef.current?.(
                  'Export failed',
                  err instanceof Error ? err.message : 'Could not export SVG',
                  'error'
                );
              }
            })();
          }}
          onAutoLayoutBoard={handleAutoLayout}
          canResetLayout={canResetLayout}
          onResetLayout={handleResetLayout}
          onInsertTemplate={handleInsertTemplate}
          onRequestClear={() => setConfirmClearOpen(true)}
        />

        {editingElement && (
          <DrawTextOverlay
            element={editingElement}
            sceneToScreen={sceneToScreen}
            zoom={camera.zoom}
            isDark={isDark}
            draftText={draftText}
            textAreaRef={textAreaRef}
            onChange={handleDraftTextChange}
            onCommit={commitEditingText}
          />
        )}

        {selectedElements.length > 0 &&
          !interaction.isInteracting &&
          !editingText &&
          !contextMenu && (
            <DrawSelectionMiniBar
              selectedElements={selectedElements}
              sceneToScreen={sceneToScreen}
              viewportSize={viewportSize}
              isDark={isDark}
              propertiesOpen={showProperties}
              onChangeStyle={handleStyleChange}
              onDuplicate={() => duplicateSelection()}
              onBringToFront={() => reorderSelection('front')}
              onToggleLock={handleToggleLockElements}
              onToggleFrameAttach={handleToggleFrameAttach}
              onToggleProperties={() => setPropertiesHidden((v) => !v)}
              onDelete={deleteSelection}
            />
          )}

        <div className="pointer-events-none absolute top-3 inset-x-3 z-20 flex justify-center">
          <DrawToolbar
            activeTool={activeTool}
            toolLocked={toolLocked}
            penOnlyDraw={penOnlyDraw}
            onSelectTool={handleSelectTool}
            onToggleLock={() => setToolLocked((v) => !v)}
            onTogglePenOnly={() => {
              const next = !penOnlyDraw;
              setPenOnlyDraw(next);
              onNotifyRef.current?.(
                next ? 'Stylus Palm Rejection ON' : 'Touch & Stylus Drawing ON',
                next
                  ? 'Touch gestures now pan; stylus pen draws'
                  : 'Finger touch and stylus both draw',
                'info'
              );
            }}
            onInsertImage={() => imageInputRef.current?.click()}
          />
        </div>

        {showProperties && (
          <div className="pointer-events-none absolute top-[52px] left-3 bottom-14 z-20 flex items-start">
            <DrawPropertiesPanel
              activeTool={activeTool}
              styleConfig={styleConfig}
              selectedElements={selectedElements}
              editingGroupId={editingGroupId}
              groupNames={groupNames}
              canResetLayout={canResetLayout}
              renameRequestTick={renameRequestTick}
              onClose={() => setPropertiesHidden(true)}
              onChangeStyle={handleStyleChange}
              onPreviewStyle={handlePreviewStyle}
              onCommitPreviewStyle={handleCommitPreviewStyle}
              onRenameElement={handleRenameElement}
              onRenameGroup={setGroupName}
              onUpdateGeometry={handleUpdateGeometry}
              onAlign={handleAlign}
              onAutoLayout={handleAutoLayout}
              onResetLayout={handleResetLayout}
              onGroup={handleGroup}
              onUngroup={handleUngroup}
              onEnterGroup={handleEnterGroup}
              onExitGroup={handleExitGroup}
              onToggleLock={handleToggleLockElements}
              onToggleFrameAttach={handleToggleFrameAttach}
              onDuplicate={() => duplicateSelection()}
              onDelete={deleteSelection}
              onReorder={reorderSelection}
            />
          </div>
        )}

        {layersOpen && (
          <div className="pointer-events-none absolute top-[52px] right-3 bottom-14 z-20 flex items-start">
            <DrawLayersPanel
              open={layersOpen}
              elements={elements}
              selectedIds={selectedIds}
              editingGroupId={editingGroupId}
              groupNames={groupNames}
              onClose={closeLayers}
              onSelectIds={handleLayersSelect}
              onFocusElement={handleFocusElement}
              onRenameElement={handleRenameElement}
              onRenameGroup={setGroupName}
              onToggleLockIds={handleToggleLockIds}
              onToggleHideIds={handleToggleHideIds}
              onReorder={reorderSelection}
              onGroup={handleGroup}
              onUngroup={handleUngroup}
              onDelete={deleteSelection}
            />
          </div>
        )}

        <DrawSearchOverlay
          open={searchOpen}
          elements={elements}
          onClose={closeSearch}
          onFocusElement={handleFocusElement}
        />

        {/* Floating 1-click Reset bar when a layout change is active and Properties panel isn't visible */}
        {canResetLayout && !showProperties && (
          <div className="pointer-events-none absolute bottom-14 inset-x-0 z-20 flex justify-center">
            <button
              type="button"
              onClick={handleResetLayout}
              className="pointer-events-auto h-8 px-3 rounded-xl bg-white/95 dark:bg-[#171b25]/95 border border-amber-500/35 shadow-lg backdrop-blur-md text-xs font-medium text-amber-700 dark:text-amber-300 hover:bg-amber-500/10 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset align &amp; tidy</span>
            </button>
          </div>
        )}

        {minimapOpen && !layersOpen && elements.length > 0 && viewportSize.width >= 560 && (
          <div className="pointer-events-none absolute bottom-14 right-3 z-20">
            <DrawMinimap
              elements={elements}
              camera={camera}
              viewportWidth={viewportSize.width}
              viewportHeight={viewportSize.height}
              isDark={isDark}
              isInteracting={interaction.isInteracting}
              onNavigateToScene={(sx, sy) =>
                centerOnPoint(sx, sy, viewportSize.width, viewportSize.height)
              }
            />
          </div>
        )}

        <DrawBottomBar
          zoom={camera.zoom}
          canUndo={canUndo}
          canRedo={canRedo}
          elementCount={elements.length}
          containerWidth={viewportSize.width}
          minimapOpen={minimapOpen}
          layersOpen={layersOpen}
          onToggleLayers={handleToggleLayers}
          onToggleMinimap={() => setMinimapOpen((v) => !v)}
          onOpenSearch={() => setSearchOpen((v) => !v)}
          onUndo={() => handleUndo()}
          onRedo={() => handleRedo()}
          onZoomIn={() => zoomByFactor(1.15, viewportSize.width, viewportSize.height)}
          onZoomOut={() => zoomByFactor(0.87, viewportSize.width, viewportSize.height)}
          onResetZoom={() => resetZoom(viewportSize.width, viewportSize.height)}
          onZoomToFit={() => zoomToFit(elements, viewportSize.width, viewportSize.height)}
          onToggleShortcuts={() => setShortcutsOpen((v) => !v)}
        />
      </div>

      <DrawContextMenu
        menu={contextMenu}
        onClose={closeContextMenu}
        onRename={handleTriggerRename}
        onEditText={handleEditSelectedText}
        onDuplicate={() => duplicateSelection()}
        onCopyStyle={handleCopyStyle}
        onPasteStyle={handlePasteStyle}
        onGroup={handleGroup}
        onUngroup={handleUngroup}
        onEnterGroup={() => {
          if (singleOuterGroupIdForCtx) handleEnterGroup(singleOuterGroupIdForCtx);
        }}
        onExitGroup={handleExitGroup}
        onReorder={reorderSelection}
        onToggleLock={handleToggleLockElements}
        onHideSelection={() => handleToggleHideIds(selectedIds)}
        onResetLayout={handleResetLayout}
        onDelete={deleteSelection}
        onSelectAll={() =>
          setSelectedIds(elementsRef.current.filter((el) => !el.isHidden).map((el) => el.id))
        }
        onZoomToFit={() => zoomToFit(elementsRef.current, viewportSize.width, viewportSize.height)}
        onToggleLayers={handleToggleLayers}
      />

      <input
        ref={fileInputRef}
        type="file"
        accept=".json,.excalidraw,.canvas"
        onChange={(e) => void handleOpenFileChange(e)}
        className="hidden"
      />
      <input
        ref={excalidrawInputRef}
        type="file"
        accept=".excalidraw,.json"
        onChange={(e) => void handleOpenFileChange(e)}
        className="hidden"
      />
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void insertImageFileAt(f, viewportSize.width / 2, viewportSize.height / 2);
        }}
        className="hidden"
      />

      <DrawConfirmModal
        open={confirmClearOpen}
        title={`Clear "${activeDisplayName}"?`}
        description="This removes all elements from this board. You can still undo right after clearing."
        confirmLabel="Clear board"
        variant="danger"
        onConfirm={() => {
          clearLayoutResetBaseline();
          commitSnapshot(elementsRef.current, []);
          setSelectedIds([]);
          setEditingGroupId(null);
          setConfirmClearOpen(false);
        }}
        onCancel={closeConfirmClear}
      />

      <DrawShortcutsPopover open={shortcutsOpen} onClose={closeShortcuts} />
    </div>
  );
}
