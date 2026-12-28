import { useEffect } from 'react';
import { useWorkspaceStore } from '../../../core/store/workspaceStore';
import { iterateDrawTables } from '../engine/drawTable';
import type { DrawElement, EditingTextState } from '../types/draw';

export function useDrawTableLinks(
  applyChange: (update: (elements: DrawElement[]) => DrawElement[]) => void,
  editingText: EditingTextState | null,
  isInteracting: boolean,
  externalSceneVersion: number
) {
  const notes = useWorkspaceStore((state) => state.notes);
  useEffect(() => {
    if (isInteracting) return;
    const timer = window.setTimeout(() => applyChange((elements) => {
      const tables = new Map<string, string | undefined>();
      let changed = false;
      const next = elements.map((element) => {
        const source = element.tableSource;
        if (!element.table || !source || editingText?.elementId === element.id) return element;
        const key = JSON.stringify([source.noteId, source.index]);
        if (!tables.has(key)) {
          const note = notes.find((item) => item.id === source.noteId);
          if (!note?.code || note.isPartial || note.isOversized) return element;
          let index = 0;
          let found: string | undefined;
          for (const table of iterateDrawTables(note.code)) {
            if (index++ === source.index) { found = table; break; }
          }
          tables.set(key, found);
        }
        const text = tables.get(key);
        if (text === undefined || text === element.text) return element;
        changed = true;
        return { ...element, text, updatedAt: Date.now() };
      });
      return changed ? next : elements;
    }), 300);
    return () => window.clearTimeout(timer);
  }, [applyChange, editingText, externalSceneVersion, isInteracting, notes]);
}
