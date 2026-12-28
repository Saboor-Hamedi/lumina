import type React from 'react';
import { useCallback, useRef, useState } from 'react';
import { syncBoundConnectors } from '../geometry/arrows';
import {
  computeAutoSizedElementForText,
  resolveCommittedTextElements,
} from '../geometry/textMetrics';
import type { DrawElement, DrawTableSource, EditingTextState } from '../types/draw';

/**
 * Inline canvas text-editing hook with live keystroke auto-grow and single-snapshot undo commit.
 * Extracted from `LuminaDrawWorkspace.tsx` to keep the workspace coordinator concise (<700 lines).
 */

interface UseDrawTextEditingArgs {
  elementsRef: React.MutableRefObject<DrawElement[]>;
  setLiveElements: (updater: DrawElement[] | ((prev: DrawElement[]) => DrawElement[])) => void;
  commitSnapshot: (prev: DrawElement[], next: DrawElement[]) => void;
  undo: () => boolean;
  redo: () => boolean;
  setSelectedIds: React.Dispatch<React.SetStateAction<string[]>>;
}

export function useDrawTextEditing({
  elementsRef,
  setLiveElements,
  commitSnapshot,
  undo,
  redo,
  setSelectedIds,
}: UseDrawTextEditingArgs) {
  const textAreaRef = useRef<HTMLTextAreaElement>(null);
  const committingTextRef = useRef(false);
  const preEditTextSnapshotRef = useRef<DrawElement[] | null>(null);
  const tableLinkChangedRef = useRef(false);
  const tableResizeBaseRef = useRef<DrawElement[] | null>(null);
  const [editingText, setEditingText] = useState<EditingTextState | null>(null);
  const [draftText, setDraftText] = useState('');

  const startEditText = useCallback(
    (state: EditingTextState) => {
      committingTextRef.current = false;
      tableLinkChangedRef.current = false;
      tableResizeBaseRef.current = null;
      preEditTextSnapshotRef.current = elementsRef.current;
      setEditingText(state);
      setDraftText(state.initialText);
      window.setTimeout(() => {
        textAreaRef.current?.focus();
        textAreaRef.current?.select();
      }, 0);
    },
    [elementsRef]
  );

  const updateTable = useCallback((patch: Partial<DrawElement>) => {
    if (!editingText) return;
    const prev = elementsRef.current;
    const target = prev.find((el) => el.id === editingText.elementId);
    if (!target?.table) return;
    const next = prev.map((el) => el === target ? { ...el, ...patch, updatedAt: Date.now() } : el);
    commitSnapshot(prev, next);
    if (patch.text !== undefined) setDraftText(patch.text);
  }, [editingText, elementsRef, commitSnapshot]);

  const handleDraftTextChange = useCallback(
    (val: string) => {
      if (editingText && elementsRef.current.find((el) => el.id === editingText.elementId)?.table) {
        updateTable({ text: val, tableSource: undefined });
        return;
      }
      setDraftText(val);
      if (!editingText) return;
      const targetId = editingText.elementId;
      const target = elementsRef.current.find((el) => el.id === targetId);
      if (target?.tableSource) {
        tableLinkChangedRef.current = true;
        setLiveElements((prev) => prev.map((el) =>
          el.id === targetId ? { ...el, tableSource: undefined } : el
        ));
      }
      setLiveElements((prev) => {
        const target = prev.find((el) => el.id === targetId);
        if (!target) return prev;
        const resized = computeAutoSizedElementForText(target, val);
        if (resized === target) return prev;
        const next = prev.map((el) => (el.id === targetId ? resized : el));
        return syncBoundConnectors(next, new Set([targetId]));
      });
    },
    [editingText, elementsRef, setLiveElements, updateTable]
  );

  const linkTable = useCallback((source?: DrawTableSource, text?: string) => {
    if (!editingText) return;
    updateTable({ tableSource: source, ...(text !== undefined ? { text } : {}) });
  }, [editingText, updateTable]);

  const resizeTable = useCallback((layout: Pick<DrawElement, 'tableColumnWidths' | 'tableRowHeights'>) => {
    if (!editingText) return;
    if (!tableResizeBaseRef.current) tableResizeBaseRef.current = elementsRef.current;
    const targetId = editingText.elementId;
    setLiveElements((prev) => prev.map((el) =>
      el.id === targetId && el.table ? { ...el, ...layout } : el
    ));
  }, [editingText, elementsRef, setLiveElements]);

  const finishTableResize = useCallback(() => {
    const base = tableResizeBaseRef.current;
    tableResizeBaseRef.current = null;
    if (base && base !== elementsRef.current) commitSnapshot(base, elementsRef.current);
  }, [elementsRef, commitSnapshot]);

  const tableHistory = useCallback((direction: 'undo' | 'redo') => {
    finishTableResize();
    const changed = direction === 'undo' ? undo() : redo();
    if (changed && editingText) {
      const target = elementsRef.current.find((el) => el.id === editingText.elementId);
      if (target?.table) setDraftText(target.text ?? '');
      else { setEditingText(null); setDraftText(''); }
    }
  }, [finishTableResize, undo, redo, editingText, elementsRef]);

  const commitEditingText = useCallback(() => {
    if (!editingText || committingTextRef.current) return;
    committingTextRef.current = true;
    const target = elementsRef.current.find((el) => el.id === editingText.elementId);
    if (target?.table) {
      finishTableResize();
      preEditTextSnapshotRef.current = null;
      setEditingText(null);
      setDraftText('');
      return;
    }
    const baseSnapshot = preEditTextSnapshotRef.current ?? elementsRef.current;
    preEditTextSnapshotRef.current = null;
    const res = resolveCommittedTextElements(
      elementsRef.current,
      editingText.elementId,
      draftText,
      editingText.isNewTextElement
    );
    if (res.changed || tableLinkChangedRef.current) {
      commitSnapshot(editingText.isNewTextElement ? res.prevSnapshot : baseSnapshot, res.nextElements);
    } else if (res.nextElements !== elementsRef.current) {
      setLiveElements(res.nextElements);
    }
    if (res.clearedSelection) {
      setSelectedIds((ids) => ids.filter((id) => id !== editingText.elementId));
    }
    setEditingText(null);
    setDraftText('');
  }, [commitSnapshot, draftText, editingText, elementsRef, setLiveElements, setSelectedIds, finishTableResize]);

  return {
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
  };
}
