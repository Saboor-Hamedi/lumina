import type { DrawElement, StyleConfig, ToolId } from '../../types/draw';

/**
 * Pure capability & active-style derivation helper for `DrawPropertiesPanel`.
 * Extracted so `DrawPropertiesPanel.tsx` stays well under the 700-line ceiling.
 */

const TYPE_LABEL_MAP: Record<string, string> = {
  card: 'Card',
  sticky: 'Note',
  frame: 'Frame',
  freedraw: 'Draw',
  fill: 'Fill',
  text: 'Text',
};

export interface DerivedPropertiesMeta {
  current: StyleConfig;
  isCurved: boolean;
  anyLocked: boolean;
  anyGrouped: boolean;
  hasSelection: boolean;
  hasSelectedFrames: boolean;
  frameAttached: boolean;
  hasCards: boolean;
  hasFillBg: boolean;
  hasShapes: boolean;
  hasConnectors: boolean;
  hasStrokeControls: boolean;
  hasTextOrShape: boolean;
  panelTitle: string;
  canShowGeometry: boolean;
}

export function derivePropertiesMeta(params: {
  activeTool: ToolId;
  styleConfig: StyleConfig;
  selectedElements: DrawElement[];
  first: DrawElement | undefined;
  single: DrawElement | null;
  renameTargetCurrent: string | null;
  hasUpdateGeometry: boolean;
}): DerivedPropertiesMeta {
  const { activeTool, styleConfig, selectedElements, first, single, renameTargetCurrent, hasUpdateGeometry } =
    params;

  const current: StyleConfig = first
    ? {
        strokeColor: first.strokeColor,
        backgroundColor: first.backgroundColor,
        fillStyle: first.fillStyle,
        strokeWidth: first.strokeWidth,
        strokeStyle: first.strokeStyle,
        roughness: first.roughness,
        roundness: first.roundness,
        opacity: first.opacity,
        fontFamily: first.fontFamily,
        fontSize: first.fontSize,
        textAlign: first.textAlign,
        startArrowhead: first.startArrowhead ?? 'none',
        endArrowhead: first.endArrowhead ?? (first.type === 'arrow' ? 'arrow' : 'none'),
        elbowed: Boolean(first.elbowed),
        cardKind: first.cardKind ?? 'paper',
        brushType: first.brushType ?? styleConfig.brushType,
        symmetryMode: styleConfig.symmetryMode,
      }
    : styleConfig;

  const isCurved = Boolean(first?.curvePoint && !first?.elbowed);
  const anyLocked = selectedElements.some((el) => el.isLocked);
  const anyGrouped = selectedElements.some((el) => (el.groupIds?.length ?? 0) > 0);
  const hasSelection = selectedElements.length > 0;
  const isShapeTool = activeTool === 'rectangle' || activeTool === 'diamond' || activeTool === 'ellipse';
  const isConnectorTool = activeTool === 'arrow' || activeTool === 'line';
  const isTextTool = activeTool === 'text';
  const isCardTool = activeTool === 'card';
  const isStickyTool = activeTool === 'sticky';
  const isFrameTool = activeTool === 'frame';
  const hasSelectedFrames = hasSelection && selectedElements.some((e) => e.type === 'frame');
  const frameAttached =
    hasSelectedFrames && selectedElements.some((e) => e.type === 'frame' && e.frameMoveChildren === true);

  const hasCards = hasSelection ? selectedElements.some((e) => e.type === 'card') : isCardTool;
  const hasFillBg = hasSelection
    ? selectedElements.some(
        (e) =>
          e.type === 'rectangle' ||
          e.type === 'diamond' ||
          e.type === 'ellipse' ||
          e.type === 'sticky' ||
          e.type === 'frame'
      )
    : isShapeTool || isStickyTool || isFrameTool || activeTool === 'fill';
  const hasShapes = hasSelection
    ? selectedElements.some((e) => e.type === 'rectangle' || e.type === 'diamond' || e.type === 'ellipse')
    : isShapeTool;
  const hasConnectors = hasSelection
    ? selectedElements.some((e) => e.type === 'arrow' || e.type === 'line')
    : isConnectorTool;
  const hasStrokeControls = hasSelection
    ? selectedElements.some((e) => e.type !== 'text' && e.type !== 'image' && e.type !== 'sticky')
    : !isTextTool && !isStickyTool;
  const hasTextOrShape = hasSelection
    ? selectedElements.some(
        (e) =>
          e.type === 'text' ||
          e.type === 'rectangle' ||
          e.type === 'diamond' ||
          e.type === 'ellipse' ||
          e.type === 'sticky' ||
          e.type === 'card' ||
          e.type === 'frame' ||
          e.type === 'arrow' ||
          e.type === 'line'
      )
    : isShapeTool || isConnectorTool || isTextTool || isStickyTool || isCardTool || isFrameTool;

  const panelTitle = renameTargetCurrent
    ? renameTargetCurrent
    : hasSelection
      ? `${selectedElements.length} selected`
      : TYPE_LABEL_MAP[activeTool] ?? `${activeTool[0].toUpperCase()}${activeTool.slice(1)}`;

  const canShowGeometry =
    Boolean(single) &&
    !single!.isLocked &&
    single!.type !== 'arrow' &&
    single!.type !== 'line' &&
    single!.type !== 'freedraw' &&
    hasUpdateGeometry;

  return {
    current,
    isCurved,
    anyLocked,
    anyGrouped,
    hasSelection,
    hasSelectedFrames,
    frameAttached,
    hasCards,
    hasFillBg,
    hasShapes,
    hasConnectors,
    hasStrokeControls,
    hasTextOrShape,
    panelTitle,
    canShowGeometry,
  };
}
