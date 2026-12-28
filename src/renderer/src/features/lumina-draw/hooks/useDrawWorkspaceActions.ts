import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CanvasContextMenuState } from '../components/DrawContextMenu';
import { cloneElementsPreserveBindings } from '../engine/pointerHelpers';
import {
  alignElements,
  expandGroupSelection,
  getContainedFrameElementIds,
  getOutermostGroupId,
  getParentGroupId,
  groupElements,
  ungroupElements,
} from '../geometry/align';
import { syncBoundConnectors } from '../geometry/arrows';
import { autoLayoutElements } from '../geometry/autoLayout';
import { pickElementAtPoint } from '../geometry/hitTest';
import { applyStylePatchToElements } from '../geometry/textMetrics';
import { copyStyleFromElement, getCopiedStyle, hasCopiedStyle } from './useDrawKeyboard';
import type {
  AlignMode,
  Camera,
  DrawElement,
  EditingTextState,
  Point,
  StyleConfig,
} from '../types/draw';

/**
 * Workspace element-editing actions hook:
 * owns styling, shape swapping, connector reversing, renaming, geometry updates,
 * duplicate/delete/reorder, grouping, locking/hiding, frame attachment, align/auto-layout,
 * format painter, and right-click context menu resolution.
 */

export type DrawNotifyFn = (
  title: string,
  description: string,
  variant?: 'info' | 'warning' | 'error'
) => void;

export function cloneElementsSnapshot(list: DrawElement[]): DrawElement[] {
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

interface UseDrawWorkspaceActionsArgs {
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  cameraRef: React.MutableRefObject<Camera>;
  elements: DrawElement[];
  elementsRef: React.MutableRefObject<DrawElement[]>;
  selectedIds: string[];
  setSelectedIds: React.Dispatch<React.SetStateAction<string[]>>;
  editingGroupId: string | null;
  setEditingGroupId: React.Dispatch<React.SetStateAction<string | null>>;
  editingText: EditingTextState | null;
  groupNames: Record<string, string>;
  setGroupName: (groupId: string, name: string) => void;
  setStyleConfig: React.Dispatch<React.SetStateAction<StyleConfig>>;
  setContextMenu: React.Dispatch<React.SetStateAction<CanvasContextMenuState | null>>;
  viewportSize: { width: number; height: number };
  screenToScene: (sx: number, sy: number) => Point;
  setLiveElements: (updater: DrawElement[] | ((prev: DrawElement[]) => DrawElement[])) => void;
  commitSnapshot: (prev: DrawElement[], next: DrawElement[]) => void;
  applyChange: (updater: (prev: DrawElement[]) => DrawElement[]) => void;
  undo: () => boolean;
  redo: () => boolean;
  zoomToFit: (els: DrawElement[], viewW: number, viewH: number, maxFitZoom?: number) => void;
  startEditText: (state: EditingTextState) => void;
  onNotifyRef: React.MutableRefObject<DrawNotifyFn | undefined>;
}

export function useDrawWorkspaceActions({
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
}: UseDrawWorkspaceActionsArgs) {
  const layoutResetBaselineRef = useRef<DrawElement[] | null>(null);
  const layoutResetScopeKeyRef = useRef<string | null>(null);
  const [canResetLayout, setCanResetLayout] = useState(false);

  const clearLayoutResetBaseline = useCallback(() => {
    layoutResetBaselineRef.current = null;
    layoutResetScopeKeyRef.current = null;
    setCanResetLayout(false);
  }, []);

  const selectedElements = useMemo(
    () => elements.filter((el) => selectedIds.includes(el.id) && !el.isHidden),
    [elements, selectedIds]
  );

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
    [elementsRef, selectedIds, setLiveElements, setStyleConfig]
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
    [applyChange, selectedIds, setStyleConfig]
  );

  const handleSwapShapeType = useCallback(
    (targetType: 'rectangle' | 'diamond' | 'ellipse') => {
      if (selectedIds.length === 0) return;
      const idSet = new Set(selectedIds);
      applyChange((prev) => {
        const changed = new Set<string>();
        const next = prev.map((el) => {
          if (
            !idSet.has(el.id) ||
            el.isLocked ||
            (el.type !== 'rectangle' && el.type !== 'diamond' && el.type !== 'ellipse') ||
            el.type === targetType
          ) {
            return el;
          }
          changed.add(el.id);
          return { ...el, type: targetType, updatedAt: Date.now() };
        });
        return changed.size > 0 ? syncBoundConnectors(next, changed) : prev;
      });
    },
    [applyChange, selectedIds]
  );

  const handleReverseConnectors = useCallback(() => {
    if (selectedIds.length === 0) return;
    const idSet = new Set(selectedIds);
    applyChange((prev) =>
      prev.map((el) => {
        if (!idSet.has(el.id) || el.isLocked || (el.type !== 'arrow' && el.type !== 'line')) {
          return el;
        }
        const pts = el.points && el.points.length >= 2 ? [...el.points].reverse() : el.points;
        const first = pts?.[0];
        const normalizedPts =
          pts && first ? pts.map((p) => ({ x: p.x - first.x, y: p.y - first.y })) : pts;
        const nextX = first ? el.x + first.x : el.x;
        const nextY = first ? el.y + first.y : el.y;
        const nextCurve =
          el.curvePoint && first
            ? { x: el.curvePoint.x - first.x, y: el.curvePoint.y - first.y }
            : el.curvePoint;
        return {
          ...el,
          x: nextX,
          y: nextY,
          points: normalizedPts,
          curvePoint: nextCurve,
          startBinding: el.endBinding ?? null,
          endBinding: el.startBinding ?? null,
          startArrowhead: el.endArrowhead ?? 'none',
          endArrowhead: el.startArrowhead ?? 'none',
          updatedAt: Date.now(),
        };
      })
    );
  }, [applyChange, selectedIds]);

  const handleRenameElement = useCallback(
    (elementId: string, name: string) => {
      const clean = name.trim();
      applyChange((prev) =>
        prev.map((el) =>
          el.id === elementId ? { ...el, name: clean || undefined, updatedAt: Date.now() } : el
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
            angle: patch.angleDeg !== undefined ? (patch.angleDeg * Math.PI) / 180 : el.angle,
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
    // Cascade-delete any unlocked arrow/line connectors attached to deleted shapes
    for (const el of elementsRef.current) {
      if (el.isLocked || (el.type !== 'arrow' && el.type !== 'line')) continue;
      if (
        (el.startBinding && del.has(el.startBinding.elementId)) ||
        (el.endBinding && del.has(el.endBinding.elementId))
      ) {
        del.add(el.id);
      }
    }
    clearLayoutResetBaseline();
    applyChange((prev) => prev.filter((el) => !del.has(el.id)));
    setSelectedIds((prev) => prev.filter((id) => !del.has(id)));
  }, [applyChange, clearLayoutResetBaseline, elementsRef, selectedIds, setSelectedIds]);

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
    [applyChange, clearLayoutResetBaseline, elementsRef, selectedIds, setSelectedIds]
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
    let targetIds = selectedIds;
    // If a single Frame is selected, group the Frame together with all unlocked shapes inside it
    if (selectedIds.length === 1) {
      const single = elementsRef.current.find((el) => el.id === selectedIds[0]);
      if (single?.type === 'frame') {
        const contained = getContainedFrameElementIds(elementsRef.current, new Set([single.id]));
        if (contained.length > 0) {
          targetIds = [single.id, ...contained];
        } else {
          onNotifyRef.current?.('Nothing inside frame', 'Place shapes inside the frame to group them together', 'info');
          return;
        }
      }
    }
    const res = groupElements(elementsRef.current, targetIds);
    if (res.nextElements === elementsRef.current) return;
    // Clear legacy frameMoveChildren on grouped frames so moving the group over other drawings never sticks to them
    const targetSet = new Set(targetIds);
    const cleanedElements = res.nextElements.map((el) =>
      targetSet.has(el.id) && el.type === 'frame' && el.frameMoveChildren
        ? { ...el, frameMoveChildren: false }
        : el
    );
    commitSnapshot(elementsRef.current, cleanedElements);
    setSelectedIds(targetIds);
    if (res.groupId) {
      setGroupName(res.groupId, `Group ${Object.keys(groupNames).length + 1}`);
    }
    onNotifyRef.current?.('Grouped', `${targetIds.length} elements grouped`, 'info');
  }, [commitSnapshot, elementsRef, groupNames, onNotifyRef, selectedIds, setGroupName, setSelectedIds]);

  const handleUngroup = useCallback(() => {
    const next = ungroupElements(elementsRef.current, selectedIds);
    if (next === elementsRef.current) return;
    commitSnapshot(elementsRef.current, next);
    setEditingGroupId(null);
    onNotifyRef.current?.('Ungrouped', 'Selection ungrouped', 'info');
  }, [commitSnapshot, elementsRef, onNotifyRef, selectedIds, setEditingGroupId]);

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
    [elementsRef, setEditingGroupId, setSelectedIds]
  );

  const handleExitGroup = useCallback(() => {
    if (!editingGroupId) return;
    setEditingGroupId(getParentGroupId(elementsRef.current, editingGroupId));
    const members = elementsRef.current
      .filter((el) => !el.isHidden && el.groupIds?.includes(editingGroupId))
      .map((el) => el.id);
    if (members.length > 0) setSelectedIds(members);
  }, [editingGroupId, elementsRef, setEditingGroupId, setSelectedIds]);

  const handleToggleLockIds = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      const shouldLock = !elementsRef.current.some((el) => idSet.has(el.id) && el.isLocked);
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

  const handleToggleFrameAttach = useCallback(() => {
    const frameIds = new Set(
      elementsRef.current
        .filter((el) => selectedIds.includes(el.id) && el.type === 'frame' && !el.isLocked)
        .map((el) => el.id)
    );
    if (frameIds.size === 0) return;
    const nextAttach = !elementsRef.current.some(
      (el) => frameIds.has(el.id) && el.frameMoveChildren === true
    );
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
      if (shouldHide) setSelectedIds((prev) => prev.filter((id) => !idSet.has(id)));
    },
    [applyChange, elementsRef, setSelectedIds]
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
      onNotifyRef,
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
  }, [clearLayoutResetBaseline, commitSnapshot, elementsRef, onNotifyRef]);

  const handleUndo = useCallback(() => {
    clearLayoutResetBaseline();
    return undo();
  }, [clearLayoutResetBaseline, undo]);

  const handleRedo = useCallback(() => {
    clearLayoutResetBaseline();
    return redo();
  }, [clearLayoutResetBaseline, redo]);

  const handleCopyStyle = useCallback(() => {
    const primary = selectedElements[0];
    if (!primary) return;
    copyStyleFromElement(primary);
    onNotifyRef.current?.('Style copied', 'Select shapes and press Ctrl+Alt+V to paste style', 'info');
  }, [onNotifyRef, selectedElements]);

  const handlePasteStyle = useCallback(() => {
    const style = getCopiedStyle();
    if (!style || selectedIds.length === 0) return;
    handleStyleChange(style);
    onNotifyRef.current?.('Style pasted', `Applied style to ${selectedIds.length} element(s)`, 'info');
  }, [handleStyleChange, onNotifyRef, selectedIds.length]);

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
      target.type === 'card' || target.type === 'table'
    ) {
      const initialText =
        target.type === 'card'
          ? [target.cardTitle, target.text].filter(Boolean).join('\n')
          : target.text ?? '';
      startEditText({ elementId: target.id, initialText, isNewTextElement: false });
    }
  }, [selectedElements, startEditText]);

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
        singleEl && !singleEl.isLocked && singleEl.type !== 'freedraw' && singleEl.type !== 'image'
      );

      const singleFrameCanGroup = Boolean(
        singleEl?.type === 'frame' &&
          getContainedFrameElementIds(elementsRef.current, new Set([singleEl.id])).length > 0
      );

      setContextMenu({
        x: e.clientX,
        y: e.clientY,
        hasSelection: selEls.length > 0,
        selectionCount: selEls.length,
        canEditText,
        canGroup: (selEls.length >= 2 && !singleOuterGroup) || singleFrameCanGroup,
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
      canvasRef,
      editingGroupId,
      editingText,
      elementsRef,
      screenToScene,
      selectedIds,
      setContextMenu,
      setEditingGroupId,
      setSelectedIds,
    ]
  );

  return {
    selectedElements,
    canResetLayout,
    clearLayoutResetBaseline,
    handlePreviewStyle,
    handleCommitPreviewStyle,
    handleStyleChange,
    handleSwapShapeType,
    handleReverseConnectors,
    handleRenameElement,
    handleUpdateGeometry,
    deleteSelection,
    duplicateSelection,
    reorderSelection,
    handleGroup,
    handleUngroup,
    handleEnterGroup,
    handleExitGroup,
    handleToggleLockIds,
    handleToggleLockElements,
    handleToggleFrameAttach,
    handleToggleHideIds,
    handleAlign,
    handleAutoLayout,
    handleResetLayout,
    handleUndo,
    handleRedo,
    handleCopyStyle,
    handlePasteStyle,
    handleEditSelectedText,
    handleCanvasContextMenu,
  };
}
