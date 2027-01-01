import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CornerUpLeft, Languages } from 'lucide-react';
import { LuminaTranslatePanel } from './LuminaTranslatePanel';
import './translatePanel.css';

/**
 * Reusable floating selection toolbar for both Lumina AI responses and the Markdown Editor.
 * - `scope="chat"` (default): Watches `.chat-row.assistant .chat-bubble`; **Reply** quotes into Composer.
 * - `scope="editor"`: Watches `.cm-editor .cm-content`; **Reply** opens `InlineLumina` anchored to the selection.
 * - **Translate** is identical everywhere: opens `LuminaTranslatePanel` (Cambridge Dictionary for single words, 14-language Translate for phrases).
 */

export interface LuminaSelectionToolbarProps {
  scope?: 'chat' | 'editor';
  active?: boolean;
}

interface ToolbarState {
  text: string;
  x: number;
  y: number;
  rect: {
    top: number;
    bottom: number;
    left: number;
    right: number;
    width: number;
    height: number;
  };
}

export const LuminaSelectionToolbar: React.FC<LuminaSelectionToolbarProps> = ({
  scope = 'chat',
  active = true,
}) => {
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
    if (!active) {
      setToolbar(null);
      setTranslateModal(null);
      return;
    }

    const selector =
      scope === 'editor'
        ? '.cm-editor .cm-content'
        : '.chat-row.assistant .chat-bubble';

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

      // Never pop over InlineLumina, the translate modal, or inside tables (tables have their own toolbar & link menu)
      if (
        anchorEl?.closest('.inline-lumina-modal, .lumina-tr-panel, .cm-atomic-table, .cm-table-link-popover') ||
        focusEl?.closest('.inline-lumina-modal, .lumina-tr-panel, .cm-atomic-table, .cm-table-link-popover')
      ) {
        setToolbar(null);
        return;
      }

      const inScope =
        Boolean(anchorEl?.closest(selector)) ||
        Boolean(focusEl?.closest(selector));
      if (!inScope) {
        setToolbar(null);
        return;
      }

      const domRect = sel.getRangeAt(0).getBoundingClientRect();
      if (domRect.width === 0 && domRect.height === 0) {
        setToolbar(null);
        return;
      }
      const vw = document.documentElement.clientWidth || window.innerWidth;
      const vh = document.documentElement.clientHeight || window.innerHeight;
      const centerX = Math.max(92, Math.min(vw - 92, domRect.left + domRect.width / 2));
      const inTable = Boolean(anchorEl?.closest('.cm-atomic-table') || focusEl?.closest('.cm-atomic-table'));
      const formatBar = inTable ? document.getElementById('table-formatting-toolbar') : null;
      const formatRect = formatBar && getComputedStyle(formatBar).display !== 'none'
        ? formatBar.getBoundingClientRect() : null;
      // Stack selection actions above the formatting bar when both are visible.
      const upperEdge = formatRect && formatRect.top < domRect.top ? formatRect.top : domRect.top;
      const lowerEdge = formatRect ? Math.max(domRect.bottom, formatRect.bottom) : domRect.bottom;
      const topY = upperEdge >= 46 ? upperEdge - 38 : Math.min(vh - 38, lowerEdge + 8);
      setToolbar({
        text,
        x: centerX,
        y: topY,
        rect: {
          top: domRect.top,
          bottom: domRect.bottom,
          left: domRect.left,
          right: domRect.right,
          width: domRect.width,
          height: domRect.height,
        },
      });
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
  }, [scope, active]);

  if (typeof document === 'undefined' || !active) return null;

  const handleReply = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!toolbar) return;

    if (scope === 'editor') {
      window.dispatchEvent(
        new CustomEvent('open-inline-lumina', {
          detail: { anchorRect: toolbar.rect },
        })
      );
    } else {
      window.dispatchEvent(
        new CustomEvent('lumina:composer-quote-reply', { detail: { text: toolbar.text } })
      );
      window.getSelection()?.removeAllRanges();
    }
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
            style={{ left: `${translateModal.x}px`, top: `${translateModal.y}px`, maxHeight: `calc(100vh - ${translateModal.y + 12}px)` }}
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