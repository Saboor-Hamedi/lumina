import { useCallback, useRef, useState, type SetStateAction } from 'react';
import type { Camera, DrawElement, GridStyleMode } from '../types/draw';

const MAX_HISTORY = 300;

interface DrawHistoryEntry {
  elements: DrawElement[];
  groupNames: Record<string, string>;
  canvasBg: string;
}

export interface InitialDrawScene {
  elements: DrawElement[];
  loadError?: string;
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
  const [canvasBg, setCanvasBgState] = useState<string>(() => initial?.canvasBg ?? '');

  const elementsRef = useRef<DrawElement[]>(elements);
  elementsRef.current = elements;

  const metadataRef = useRef({ groupNames, canvasBg });
  const pastRef = useRef<DrawHistoryEntry[]>([]);
  const futureRef = useRef<DrawHistoryEntry[]>([]);
  const [, setHistoryTick] = useState(0);

  const recordHistory = useCallback((previous: DrawHistoryEntry) => {
    pastRef.current = [...pastRef.current.slice(-(MAX_HISTORY - 1)), previous];
    futureRef.current = [];
    setHistoryTick((t) => t + 1);
  }, []);

  const restoreHistory = useCallback((entry: DrawHistoryEntry) => {
    elementsRef.current = entry.elements;
    metadataRef.current = { groupNames: entry.groupNames, canvasBg: entry.canvasBg };
    setElementsState(entry.elements);
    setGroupNamesState(entry.groupNames);
    setCanvasBgState(entry.canvasBg);
    setHistoryTick((t) => t + 1);
  }, []);

  const setLiveElements = useCallback(
    (updater: DrawElement[] | ((prev: DrawElement[]) => DrawElement[])) => {
      const next = typeof updater === 'function' ? updater(elementsRef.current) : updater;
      elementsRef.current = next;
      setElementsState(next);
    },
    []
  );

  const commitSnapshot = useCallback(
    (previousElements: DrawElement[], nextElements: DrawElement[]) => {
      recordHistory({ elements: previousElements, ...metadataRef.current });
      elementsRef.current = nextElements;
      setElementsState(nextElements);
    },
    [recordHistory]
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
    futureRef.current = [{ elements: elementsRef.current, ...metadataRef.current }, ...futureRef.current.slice(0, MAX_HISTORY - 1)];
    restoreHistory(prev);
    return true;
  }, [restoreHistory]);

  const redo = useCallback(() => {
    if (futureRef.current.length === 0) return false;
    const [next, ...rest] = futureRef.current;
    futureRef.current = rest;
    pastRef.current = [...pastRef.current.slice(-(MAX_HISTORY - 1)), { elements: elementsRef.current, ...metadataRef.current }];
    restoreHistory(next);
    return true;
  }, [restoreHistory]);

  const resetScene = useCallback((scene: InitialDrawScene) => {
    pastRef.current = [];
    futureRef.current = [];
    elementsRef.current = scene.elements;
    setElementsState(scene.elements);
    setGroupNamesState(scene.groupNames ?? {});
    if (typeof scene.gridEnabled === 'boolean') setGridEnabled(scene.gridEnabled);
    if (typeof scene.snapToGrid === 'boolean') setSnapToGrid(scene.snapToGrid);
    if (scene.gridStyle) setGridStyle(scene.gridStyle);
    metadataRef.current = { groupNames: scene.groupNames ?? {}, canvasBg: scene.canvasBg ?? '' };
    setCanvasBgState(scene.canvasBg ?? '');
    setHistoryTick((t) => t + 1);
  }, []);

  const renameGroup = useCallback((groupId: string, name: string) => {
    const trimmed = name.trim();
    const previous = metadataRef.current;
    if ((previous.groupNames[groupId] ?? '') === trimmed) return;
    const next = { ...previous.groupNames };
    if (trimmed) next[groupId] = trimmed;
    else delete next[groupId];
    recordHistory({ elements: elementsRef.current, ...previous });
    metadataRef.current = { ...previous, groupNames: next };
    setGroupNamesState(next);
  }, [recordHistory]);

  const setCanvasBg = useCallback((value: SetStateAction<string>) => {
    const previous = metadataRef.current;
    const next = typeof value === 'function' ? value(previous.canvasBg) : value;
    if (next === previous.canvasBg) return;
    recordHistory({ elements: elementsRef.current, ...previous });
    metadataRef.current = { ...previous, canvasBg: next };
    setCanvasBgState(next);
  }, [recordHistory]);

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
