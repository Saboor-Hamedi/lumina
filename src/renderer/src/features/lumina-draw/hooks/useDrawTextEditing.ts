import type React from 'react';
import { useCallback, useRef, useState } from 'react';
import { syncBoundConnectors } from '../geometry/arrows';
import {
  computeAutoSizedElementForText,
  resolveCommittedTextElements,
} from '../geometry/textMetrics';
import type { DrawElement, EditingTextState } from '../types/draw';

/**
 * Inline canvas text-editing hook with live keystroke auto-grow and single-snapshot undo commit.
 * Extracted from `LuminaDrawWorkspace.tsx` to keep the workspace coordinator concise (<700 lines).
 */

interface UseDrawTextEditingArgs {
  elementsRef: React.MutableRefObject<DrawElement[]>;
  setLiveElements: (updater: DrawElement[] | ((prev: DrawElement[]) => DrawElement[])) => void;
  commitSnapshot: (prev: DrawElement[], next: DrawElement[]) => void;
  setSelectedIds: React.Dispatch<React.SetStateAction<string[]>>;
}

export function useDrawTextEditing({
  elementsRef,
  setLiveElements,
  commitSnapshot,
  setSelectedIds,
}: UseDrawTextEditingArgs) {
  const textAreaRef = useRef<HTMLTextAreaElement>(null);
  const committingTextRef = useRef(false);
  const preEditTextSnapshotRef = useRef<DrawElement[] | null>(null);
  const [editingText, setEditingText] = useState<EditingTextState | null>(null);
  const [draftText, setDraftText] = useState('');

  const startEditText = useCallback(
    (state: EditingTextState) => {
      committingTextRef.current = false;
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

  const handleDraftTextChange = useCallback(
    (val: string) => {
      setDraftText(val);
      if (!editingText) return;
      const targetId = editingText.elementId;
      setLiveElements((prev) => {
        const target = prev.find((el) => el.id === targetId);
        if (!target) return prev;
        const resized = computeAutoSizedElementForText(target, val);
        if (resized === target) return prev;
        const next = prev.map((el) => (el.id === targetId ? resized : el));
        return syncBoundConnectors(next, new Set([targetId]));
      });
    },
    [editingText, setLiveElements]
  );

  const commitEditingText = useCallback(() => {
    if (!editingText || committingTextRef.current) return;
    committingTextRef.current = true;
    const baseSnapshot = preEditTextSnapshotRef.current ?? elementsRef.current;
    preEditTextSnapshotRef.current = null;
    const res = resolveCommittedTextElements(
      elementsRef.current,
      editingText.elementId,
      draftText,
      editingText.isNewTextElement
    );
    if (res.changed) {
      commitSnapshot(editingText.isNewTextElement ? res.prevSnapshot : baseSnapshot, res.nextElements);
    } else if (res.nextElements !== elementsRef.current) {
      setLiveElements(res.nextElements);
    }
    if (res.clearedSelection) {
      setSelectedIds((ids) => ids.filter((id) => id !== editingText.elementId));
    }
    setEditingText(null);
    setDraftText('');
  }, [commitSnapshot, draftText, editingText, elementsRef, setLiveElements, setSelectedIds]);

  return {
    textAreaRef,
    editingText,
    draftText,
    startEditText,
    handleDraftTextChange,
    commitEditingText,
  };
}
