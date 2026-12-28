import React from 'react';
import { getFontCss, resolveStrokeForTheme } from '../constants/defaults';
import { getConnectorLabelCenter } from '../geometry/arrows';
import { measureTextBlock } from '../geometry/textMetrics';
import type { DrawElement, DrawTableSource, Point } from '../types/draw';
import { DrawTableEditor } from './DrawTableEditor';

interface DrawTextOverlayProps {
  element: DrawElement;
  sceneToScreen: (sx: number, sy: number) => Point;
  zoom: number;
  isDark: boolean;
  draftText: string;
  textAreaRef: React.RefObject<HTMLTextAreaElement | null>;
  onChange: (val: string) => void;
  onCommit: () => void;
  onLinkTable?: (source?: DrawTableSource, text?: string) => void;
  onResizeTable?: (layout: Pick<DrawElement, 'tableColumnWidths' | 'tableRowHeights'>) => void;
  onResizeTableEnd?: () => void;
  onUpdateTable?: (patch: Partial<DrawElement>) => void;
  onTableHistory?: (direction: 'undo' | 'redo') => void;
  canUndo?: boolean;
  canRedo?: boolean;
}

export function DrawTextOverlay({
  element,
  sceneToScreen,
  zoom,
  isDark,
  draftText,
  textAreaRef,
  onChange,
  onCommit,
  onLinkTable,
  onResizeTable,
  onResizeTableEnd,
  onUpdateTable,
  onTableHistory,
  canUndo,
  canRedo,
}: DrawTextOverlayProps) {
  if (element.table) {
    return (
      <DrawTableEditor element={element} draft={draftText} position={sceneToScreen(element.x, element.y)}
        zoom={zoom} onChange={onChange} onCommit={onCommit} onLink={onLinkTable} onResize={onResizeTable}
        onResizeEnd={onResizeTableEnd} onUpdate={onUpdateTable} onHistory={onTableHistory}
        canUndo={canUndo} canRedo={canRedo} />
    );
  }
  const isConnector = element.type === 'arrow' || element.type === 'line';
  const isShape = element.type === 'rectangle' || element.type === 'diamond' || element.type === 'ellipse';
  const isFrame = element.type === 'frame';
  const isSticky = element.type === 'sticky';
  const isCard = element.type === 'card';

  const baseFontSize = isFrame
    ? Math.min(15, Math.max(12, element.fontSize - 3))
    : isCard
      ? Math.min(15, Math.max(12.5, element.fontSize - 2))
      : isSticky
        ? Math.min(element.fontSize, 20)
        : isConnector
          ? Math.min(element.fontSize, 18)
          : isShape
            ? Math.min(element.fontSize, 22)
            : element.fontSize;

  const horizPad = element.type === 'diamond' ? Math.max(24, element.width * 0.26) : isSticky ? 32 : isCard ? 24 : 20;
  const maxWrapScene = isConnector
    ? 280
    : isShape || isSticky || isCard || isFrame
      ? Math.max(48, element.width - horizPad)
      : Infinity;
  const sampleText = draftText.length > 0 ? draftText : 'Label';
  const measured = measureTextBlock(sampleText, element.fontFamily, baseFontSize, maxWrapScene);

  // Auto-grow editor width & height smoothly with symmetric padding (zero bottom gap)
  const editorWidthPx = isConnector
    ? Math.max(80, (measured.width + 18) * zoom)
    : isShape
      ? Math.max(64, Math.max(maxWrapScene, measured.width + 6) * zoom)
      : isSticky || isCard || isFrame
        ? Math.max(64, maxWrapScene * zoom)
        : Math.max(88, (measured.width + 16) * zoom);
  const exactTextHeightPx = measured.height * zoom;
  const editorHeightPx = isFrame
    ? Math.max(22 * zoom, baseFontSize * 1.3 * zoom)
    : isSticky
      ? Math.max((element.height - 32) * zoom, exactTextHeightPx + 4)
      : isCard
        ? Math.max((element.height - 42) * zoom, exactTextHeightPx + 4)
        : isConnector
          ? Math.max(baseFontSize * 1.28 * zoom + 8, exactTextHeightPx + 8)
          : Math.max(baseFontSize * 1.28 * zoom, exactTextHeightPx + 2);

  let leftPx = 0;
  let topPx = 0;
  let transform = '';

  if (isConnector) {
    const pt = getConnectorLabelCenter(element);
    const mid = sceneToScreen(pt.x, pt.y);
    leftPx = mid.x;
    topPx = mid.y;
    transform = 'translate(-50%, -50%)';
  } else if (isFrame) {
    const pos = sceneToScreen(element.x + 14, element.y + 6);
    leftPx = pos.x;
    topPx = pos.y;
  } else if (isSticky) {
    const pos = sceneToScreen(element.x + 16, element.y + 16);
    leftPx = pos.x;
    topPx = pos.y;
    if (element.angle) transform = `rotate(${element.angle}rad)`;
  } else if (isCard) {
    const pos = sceneToScreen(element.x + 12, element.y + 38);
    leftPx = pos.x;
    topPx = pos.y;
    if (element.angle) transform = `rotate(${element.angle}rad)`;
  } else if (isShape) {
    const center = sceneToScreen(element.x + element.width / 2, element.y + element.height / 2);
    leftPx = center.x;
    topPx = center.y;
    transform = element.angle
      ? `translate(-50%, -50%) rotate(${element.angle}rad)`
      : 'translate(-50%, -50%)';
  } else {
    const pos = sceneToScreen(element.x, element.y);
    leftPx = pos.x;
    topPx = pos.y;
    if (element.textAlign === 'center') {
      leftPx = sceneToScreen(element.x + element.width / 2, element.y).x;
      transform = element.angle
        ? `translate(-50%, 0) rotate(${element.angle}rad)`
        : 'translate(-50%, 0)';
    } else if (element.textAlign === 'right') {
      leftPx = sceneToScreen(element.x + element.width, element.y).x;
      transform = element.angle
        ? `translate(-100%, 0) rotate(${element.angle}rad)`
        : 'translate(-100%, 0)';
    } else if (element.angle) {
      transform = `rotate(${element.angle}rad)`;
    }
  }

  const textColor = isSticky
    ? isDark
      ? '#f8fafc'
      : '#1e293b'
    : isCard
      ? isDark
        ? '#f1f5f9'
        : '#0f172a'
      : resolveStrokeForTheme(element.strokeColor, isDark);

  return (
    <textarea
      ref={textAreaRef}
      value={draftText}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onCommit}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && e.key === 'Enter')) {
          e.preventDefault();
          e.stopPropagation();
          onCommit();
        }
      }}
      placeholder={
        isCard
          ? 'Card title on first line\nDetails or findings below…'
          : isFrame
            ? 'Section title…'
            : isSticky
              ? 'Write research note…'
              : isConnector || isShape
                ? ''
                : 'Type text…'
      }
      rows={Math.max(1, measured.lines.length)}
      style={{
        left: leftPx,
        top: topPx,
        width: editorWidthPx,
        height: editorHeightPx,
        transform: transform || undefined,
        transformOrigin: isShape || isConnector ? 'center center' : 'top left',
        font: getFontCss(
          isFrame || isCard ? 'sans' : element.fontFamily,
          baseFontSize * zoom,
          isFrame ? 600 : 500
        ),
        lineHeight: 1.28,
        color: textColor,
        textAlign: isConnector || isShape ? 'center' : isFrame || isSticky || isCard ? 'left' : element.textAlign,
      }}
      className={`absolute z-30 outline-none resize-none overflow-hidden m-0 box-border ${
        isConnector
          ? 'px-2 py-1 bg-transparent border-0'
          : isShape
            ? 'p-0 bg-transparent border-0 border-b border-[var(--text-accent)]/50'
            : 'p-0 bg-transparent border-0'
      }`}
    />
  );
}
