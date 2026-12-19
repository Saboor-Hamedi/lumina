import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CornerUpLeft, Languages } from 'lucide-react';
import { LuminaTranslatePanel } from './LuminaTranslatePanel';
import './translatePanel.css';

/**
 * Floating selection toolbar for Lumina AI assistant responses (like Claude / Antigravity).
 * Selecting any word, line, or paragraph inside a response shows two crisp buttons:
 * - **Translate**: Opens a clean, borderless floating translate & dictionary modal.
 * - **Reply**: Quotes the exact selection into the Lumina composer and focuses it.
 */

interface ToolbarState {
  text: string;
  x: number;
  y: number;
}

export const LuminaSelectionToolbar: React.FC = () => {
  const [toolbar, setToolbar] = useState<ToolbarState | null>(null);
  const [translateModal, setTranslateModal] = useState<{
    text: string;
    x: number;
    y: number;
    initialTab: 'translate' | 'dictionary';
  } | null>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const readSelection = () => {
      if (typeof window === 'undefined') return;
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
        setToolbar(null);
        return;
      }
      const text = sel.toString().trim();
      if (!text) {
        setToolbar(null);
        return;
      }
      const anchorEl =
        sel.anchorNode?.nodeType === Node.ELEMENT_NODE
          ? (sel.anchorNode as Element)
          : sel.anchorNode?.parentElement;
      const focusEl =
        sel.focusNode?.nodeType === Node.ELEMENT_NODE
          ? (sel.focusNode as Element)
          : sel.focusNode?.parentElement;

      const inAssistant =
        Boolean(anchorEl?.closest('.chat-row.assistant .chat-bubble')) ||
        Boolean(focusEl?.closest('.chat-row.assistant .chat-bubble'));
      if (!inAssistant) {
        setToolbar(null);
        return;
      }

      const rect = sel.getRangeAt(0).getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        setToolbar(null);
        return;
      }
      const vw = document.documentElement.clientWidth || window.innerWidth;
      const vh = document.documentElement.clientHeight || window.innerHeight;
      const centerX = Math.max(92, Math.min(vw - 92, rect.left + rect.width / 2));
      const preferBelow = rect.top < 52;
      const topY = preferBelow
        ? Math.min(vh - 40, rect.bottom + 8)
        : Math.max(12, rect.top - 40);
      setToolbar({ text, x: centerX, y: topY });
    };

    const onMouseUp = (e: MouseEvent) => {
      if (barRef.current?.contains(e.target as Node)) return;
      if (modalRef.current?.contains(e.target as Node)) return;
      window.setTimeout(readSelection, 10);
    };
    const onMouseDown = (e: MouseEvent) => {
      if (barRef.current?.contains(e.target as Node)) return;
      if (modalRef.current?.contains(e.target as Node)) return;
      setToolbar(null);
    };
    const onScroll = () => setToolbar(null);

    document.addEventListener('mouseup', onMouseUp);
    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('mouseup', onMouseUp);
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, []);

  if (typeof document === 'undefined') return null;

  const handleReply = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!toolbar) return;
    window.dispatchEvent(
      new CustomEvent('lumina:composer-quote-reply', { detail: { text: toolbar.text } })
    );
    window.getSelection()?.removeAllRanges();
    setToolbar(null);
  };

  const handleTranslate = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!toolbar) return;
    const isSingleWord = /^\s*[A-Za-z][A-Za-z'-]{1,}\s*$/.test(toolbar.text);
    const estWidth = 340;
    const estHeight = 290;
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const vh = document.documentElement.clientHeight || window.innerHeight;
    const spaceBelow = vh - (toolbar.y + 38);
    const spaceAbove = toolbar.y - 12;
    const modalY =
      spaceBelow >= estHeight || spaceBelow >= spaceAbove
        ? Math.max(12, Math.min(vh - estHeight - 12, toolbar.y + 38))
        : Math.max(12, toolbar.y - estHeight - 8);
    const modalX = Math.max(12, Math.min(vw - estWidth - 12, toolbar.x - estWidth / 2));
    setTranslateModal({
      text: toolbar.text,
      x: modalX,
      y: modalY,
      initialTab: isSingleWord ? 'dictionary' : 'translate',
    });
    setToolbar(null);
  };

  return createPortal(
    <>
      {toolbar && (
        <div
          ref={barRef}
          className="lumina-sel-toolbar"
          style={{ left: `${toolbar.x}px`, top: `${toolbar.y}px` }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <button
            type="button"
            className="lumina-sel-btn"
            onClick={handleTranslate}
            aria-label="Translate selection"
          >
            <Languages size={12.5} />
            <span>Translate</span>
          </button>
          <span className="lumina-sel-sep" aria-hidden="true" />
          <button
            type="button"
            className="lumina-sel-btn"
            onClick={handleReply}
            aria-label="Reply to selection"
          >
            <CornerUpLeft size={12.5} />
            <span>Reply</span>
          </button>
        </div>
      )}

      {translateModal && (
        <div
          className="lumina-tr-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setTranslateModal(null);
          }}
        >
          <div
            ref={modalRef}
            className="lumina-tr-float"
            style={{ left: `${translateModal.x}px`, top: `${translateModal.y}px` }}
          >
            <LuminaTranslatePanel
              sourceText={translateModal.text}
              initialTab={translateModal.initialTab}
              onClose={() => setTranslateModal(null)}
            />
          </div>
        </div>
      )}
    </>,
    document.body
  );
};

export default LuminaSelectionToolbar;
