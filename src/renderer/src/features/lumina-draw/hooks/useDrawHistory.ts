import { useCallback, useRef, useState } from 'react';
import type { Camera, DrawElement, GridStyleMode } from '../types/draw';

const MAX_HISTORY = 80;

export interface InitialDrawScene {
  elements: DrawElement[];
  groupNames?: Record<string, string>;
  canvasBg?: string;
  camera?: Camera;
  gridEnabled?: boolean;
  snapToGrid?: boolean;
  gridStyle?: GridStyleMode;
}

/**
 * Pure in-memory per-tab canvas state and undo/redo history.
 * Persistence is owned 100% by Lumina's native `.canvas` file auto-save (never IndexedDB),
 * guaranteeing zero cross-tab leakage, zero stale undo resurrections, and instant load.
 */
export function useDrawHistory(initial?: InitialDrawScene) {
  const [elements, setElementsState] = useState<DrawElement[]>(() => initial?.elements ?? []);
  const [groupNames, setGroupNamesState] = useState<Record<string, string>>(
    () => initial?.groupNames ?? {}
  );
  const [gridEnabled, setGridEnabled] = useState<boolean>(() => initial?.gridEnabled ?? false);
  const [snapToGrid, setSnapToGrid] = useState<boolean>(() => initial?.snapToGrid ?? false);
  const [gridStyle, setGridStyle] = useState<GridStyleMode>(() => initial?.gridStyle ?? 'dots');
  const [canvasBg, setCanvasBg] = useState<string>(() => initial?.canvasBg ?? '');

  const elementsRef = useRef<DrawElement[]>(elements);
  elementsRef.current = elements;

  const pastRef = useRef<DrawElement[][]>([]);
  const futureRef = useRef<DrawElement[][]>([]);
  const [, setHistoryTick] = useState(0);

  const setLiveElements = useCallback(
    (updater: DrawElement[] | ((prev: DrawElement[]) => DrawElement[])) => {
      if (typeof updater === 'function') {
        setElementsState((prev) => {
          const next = updater(prev);
          elementsRef.current = next;
          return next;
        });
      } else {
        elementsRef.current = updater;
        setElementsState(updater);
      }
    },
    []
  );

  const commitSnapshot = useCallback(
    (previousElements: DrawElement[], nextElements: DrawElement[]) => {
      pastRef.current = [...pastRef.current.slice(-(MAX_HISTORY - 1)), previousElements];
      futureRef.current = [];
      elementsRef.current = nextElements;
      setElementsState(nextElements);
      setHistoryTick((t) => t + 1);
    },
    []
  );

  const applyChange = useCallback(
    (updater: (prev: DrawElement[]) => DrawElement[]) => {
      const prev = elementsRef.current;
      const next = updater(prev);
      if (next === prev) return;
      commitSnapshot(prev, next);
    },
    [commitSnapshot]
  );

  const undo = useCallback(() => {
    if (pastRef.current.length === 0) return false;
    const prev = pastRef.current[pastRef.current.length - 1];
    pastRef.current = pastRef.current.slice(0, -1);
    futureRef.current = [elementsRef.current, ...futureRef.current.slice(0, MAX_HISTORY - 1)];
    elementsRef.current = prev;
    setElementsState(prev);
    setHistoryTick((t) => t + 1);
    return true;
  }, []);

  const redo = useCallback(() => {
    if (futureRef.current.length === 0) return false;
    const [next, ...rest] = futureRef.current;
    futureRef.current = rest;
    pastRef.current = [...pastRef.current.slice(-(MAX_HISTORY - 1)), elementsRef.current];
    elementsRef.current = next;
    setElementsState(next);
    setHistoryTick((t) => t + 1);
    return true;
  }, []);

  const resetScene = useCallback((scene: InitialDrawScene) => {
    pastRef.current = [];
    futureRef.current = [];
    elementsRef.current = scene.elements;
    setElementsState(scene.elements);
    setGroupNamesState(scene.groupNames ?? {});
    if (typeof scene.gridEnabled === 'boolean') setGridEnabled(scene.gridEnabled);
    if (typeof scene.snapToGrid === 'boolean') setSnapToGrid(scene.snapToGrid);
    if (scene.gridStyle) setGridStyle(scene.gridStyle);
    setCanvasBg(scene.canvasBg ?? '');
    setHistoryTick((t) => t + 1);
  }, []);

  const renameGroup = useCallback((groupId: string, name: string) => {
    const trimmed = name.trim();
    setGroupNamesState((prev) => {
      const next = { ...prev };
      if (trimmed) {
        next[groupId] = trimmed;
      } else {
        delete next[groupId];
      }
      return next;
    });
  }, []);

  return {
    elements,
    elementsRef,
    groupNames,
    gridEnabled,
    snapToGrid,
    gridStyle,
    canvasBg,
    setLiveElements,
    commitSnapshot,
    applyChange,
    undo,
    redo,
    resetScene,
    canUndo: pastRef.current.length > 0,
    canRedo: futureRef.current.length > 0,
    setGridEnabled,
    setGridStyle,
    setSnapToGrid,
    setCanvasBg,
    renameGroup,
  };
}
