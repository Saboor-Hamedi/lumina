import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { DrawElement } from '../types/draw';

interface DrawSearchOverlayProps {
  open: boolean;
  elements: DrawElement[];
  onClose: () => void;
  onFocusElement: (el: DrawElement) => void;
}

function getElementSearchLabel(el: DrawElement): string {
  const parts: string[] = [];
  if (el.name?.trim()) parts.push(el.name.trim());
  if (el.type === 'card') {
    if (el.cardTitle?.trim()) parts.push(el.cardTitle.trim());
    if (el.cardSource?.trim()) parts.push(el.cardSource.trim());
    if (el.text?.trim()) parts.push(el.text.trim());
  } else if (el.text?.trim() && el.text.trim() !== el.name?.trim()) {
    parts.push(el.text.trim());
  }
  return parts.join(' — ');
}

export function DrawSearchOverlay({ open, elements, onClose, onFocusElement }: DrawSearchOverlayProps) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }, [open]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const searchable = elements.filter((el) => !el.isHidden && getElementSearchLabel(el).length > 0);
    if (!q) return searchable.slice(0, 8);
    return searchable
      .filter((el) => getElementSearchLabel(el).toLowerCase().includes(q))
      .slice(0, 10);
  }, [elements, query]);

  if (!open) return null;

  return (
    <div className="pointer-events-auto absolute top-[62px] right-3 z-30 w-72 rounded-xl bg-[var(--bg-panel)] border border-[var(--border-main)] shadow-xl backdrop-blur-md overflow-hidden select-none">
      <div className="flex items-center gap-2 px-2.5 py-2 border-b border-[var(--border-main)]">
        <Search className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              onClose();
            } else if (e.key === 'Enter' && matches[0]) {
              e.preventDefault();
              onFocusElement(matches[0]);
              onClose();
            }
          }}
          placeholder="Find node, frame, or card…"
          className="flex-1 min-w-0 bg-transparent text-xs text-[var(--text-main)] outline-none placeholder:text-[#94A3B8]"
        />
        <button
          type="button"
          onClick={onClose}
          aria-label="Close canvas search"
          className="p-0.5 rounded text-[#64748B] hover:text-[#181B20] dark:hover:text-[#ECEFF4] cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="max-h-56 overflow-y-auto divide-y divide-black/[0.05] dark:divide-white/[0.06]">
        {matches.length === 0 ? (
          <div className="px-3 py-4 text-center text-xs text-[var(--text-muted)]">
            No matching elements on this board
          </div>
        ) : (
          matches.map((el) => (
            <button
              key={el.id}
              type="button"
              onClick={() => {
                onFocusElement(el);
                onClose();
              }}
              className="w-full px-3 py-2 text-left hover:bg-black/[0.04] dark:hover:bg-white/[0.06] flex items-center justify-between gap-2 cursor-pointer transition-colors"
            >
              <span className="text-xs text-[var(--text-main)] truncate">
                {getElementSearchLabel(el)}
              </span>
              <span className="text-[10px] font-mono text-[var(--text-muted)] shrink-0">
                {el.type}
              </span>
            </button>
          ))
        )}
      </div>
    </div>
  );
}
