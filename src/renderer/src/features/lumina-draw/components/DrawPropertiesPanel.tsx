import { memo, useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, Check, Circle, Diamond, Pencil, Square, X } from 'lucide-react';
import { LuminaSelect } from './DrawSelect';
import { DrawColorPicker } from './DrawColorPicker';
import {
  CARD_KINDS, DrawPropertiesActionsSection, DrawPropertiesAlignSection, DrawPropertiesBrushStudio,
  DrawPropertiesGeometrySection, DrawPropertiesOpacityRow, DrawPropertiesTypographySection,
  END_ARROWHEAD_OPTIONS, MiniSeg, START_ARROWHEAD_OPTIONS,
} from './properties/DrawPropertiesParts';
import { RESEARCH_CARD_META } from '../constants/defaults';
import { getElementDisplayName, getOutermostGroupId } from '../geometry/align';
import type {
  AlignMode,
  DrawElement,
  FillStyle,
  RoughnessLevel,
  RoundnessType,
  StrokeStyle,
  StyleConfig,
  ToolId,
} from '../types/draw';

interface DrawPropertiesPanelProps {
  activeTool: ToolId;
  styleConfig: StyleConfig;
  selectedElements: DrawElement[];
  editingGroupId: string | null;
  groupNames: Record<string, string>;
  canResetLayout: boolean;
  isDark?: boolean;
  renameRequestTick?: number;
  onClose?: () => void;
  onChangeStyle: (patch: Partial<StyleConfig> & { curved?: boolean; cardSource?: string }) => void;
  onPreviewStyle?: (patch: Partial<StyleConfig> & { curved?: boolean; cardSource?: string }) => void;
  onCommitPreviewStyle?: () => void;
  onSwapShapeType?: (targetType: 'rectangle' | 'diamond' | 'ellipse') => void;
  onReverseConnectors?: () => void;
  onRenameElement: (elementId: string, name: string) => void;
  onRenameGroup: (groupId: string, name: string) => void;
  onUpdateGeometry?: (
    elementId: string,
    patch: Partial<{ x: number; y: number; width: number; height: number; angleDeg: number }>
  ) => void;
  onAlign: (mode: AlignMode) => void;
  onAutoLayout?: (direction: 'LR' | 'TB') => void;
  onResetLayout?: () => void;
  onGroup: () => void;
  onUngroup: () => void;
  onEnterGroup?: (groupId: string) => void;
  onExitGroup?: () => void;
  onToggleLock: () => void;
  onToggleFrameAttach?: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onReorder: (direction: 'front' | 'forward' | 'backward' | 'back') => void;
}

export const DrawPropertiesPanel = memo(function DrawPropertiesPanel({
  activeTool,
  styleConfig,
  selectedElements,
  editingGroupId,
  groupNames,
  canResetLayout,
  isDark = false,
  renameRequestTick = 0,
  onClose,
  onChangeStyle,
  onPreviewStyle,
  onCommitPreviewStyle,
  onSwapShapeType,
  onReverseConnectors,
  onRenameElement,
  onRenameGroup,
  onUpdateGeometry,
  onAlign,
  onAutoLayout,
  onResetLayout,
  onGroup,
  onUngroup,
  onEnterGroup,
  onExitGroup,
  onToggleLock,
  onToggleFrameAttach,
  onDuplicate,
  onDelete,
  onReorder,
}: DrawPropertiesPanelProps) {
  const first = selectedElements[0];
  const single = selectedElements.length === 1 ? selectedElements[0] : null;

  const sharedOuterGroupId = (() => {
    if (selectedElements.length < 2) return null;
    const gids = new Set(selectedElements.map((el) => getOutermostGroupId(el)));
    if (gids.size === 1) {
      const only = Array.from(gids)[0];
      return only ?? null;
    }
    return null;
  })();

  const [isRenamingHeader, setIsRenamingHeader] = useState(false);
  const [headerNameDraft, setHeaderNameDraft] = useState('');
  const [geomExpanded, setGeomExpanded] = useState(false);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const lastRenameTickRef = useRef(renameRequestTick);

  const renameTarget = single
    ? { kind: 'element' as const, id: single.id, current: single.name || getElementDisplayName(single) }
    : sharedOuterGroupId
      ? { kind: 'group' as const, id: sharedOuterGroupId, current: groupNames[sharedOuterGroupId] || 'Group' }
      : null;

  useEffect(() => {
    if (renameRequestTick !== lastRenameTickRef.current) {
      lastRenameTickRef.current = renameRequestTick;
      if (renameTarget) {
        setHeaderNameDraft(renameTarget.current);
        setIsRenamingHeader(true);
        window.setTimeout(() => {
          renameInputRef.current?.focus();
          renameInputRef.current?.select();
        }, 0);
      }
    }
  }, [renameRequestTick, renameTarget]);

  const renameTargetKey = renameTarget ? `${renameTarget.kind}:${renameTarget.id}` : '';
  useEffect(() => {
    setIsRenamingHeader(false);
  }, [renameTargetKey]);

  const commitHeaderRename = () => {
    if (renameTarget) {
      const val = headerNameDraft.trim();
      if (renameTarget.kind === 'element') onRenameElement(renameTarget.id, val);
      else onRenameGroup(renameTarget.id, val);
    }
    setIsRenamingHeader(false);
  };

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
    ? selectedElements.some(
        (e) => e.type === 'rectangle' || e.type === 'diamond' || e.type === 'ellipse'
      )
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

  const typeLabelMap: Record<string, string> = {
    card: 'Card',
    sticky: 'Note',
    frame: 'Frame',
    freedraw: 'Draw',
    fill: 'Fill',
    text: 'Text',
  };

  const panelTitle = renameTarget
    ? renameTarget.current
    : hasSelection
      ? `${selectedElements.length} selected`
      : typeLabelMap[activeTool] ?? `${activeTool[0].toUpperCase()}${activeTool.slice(1)}`;

  const canShowGeometry =
    Boolean(single) &&
    !single!.isLocked &&
    single!.type !== 'arrow' &&
    single!.type !== 'line' &&
    single!.type !== 'freedraw' &&
    Boolean(onUpdateGeometry);

  const trackCls =
    'p-0.5 rounded-[7px] bg-[var(--bg-card)] border border-[var(--border-subtle)] grid gap-0.5';
  const iconBtnCls =
    'h-6 w-6 rounded-md hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text-main)] inline-flex items-center justify-center cursor-pointer transition-colors';
  const geomInputCls =
    'w-full h-[22px] pl-4 pr-1 rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-editor)] text-[10px] font-mono tabular-nums text-[var(--text-main)] outline-none focus:border-[var(--text-accent)]';

  const handleFillColorChange = (
    color: string,
    meta?: { kind?: 'clear' | 'tint' | 'solid' | 'custom' },
    preview = false
  ) => {
    const patch: Partial<StyleConfig> = { backgroundColor: color };
    if (
      (meta?.kind === 'solid' || meta?.kind === 'custom') &&
      current.backgroundColor === 'transparent' &&
      current.fillStyle === 'tint'
    ) {
      patch.fillStyle = 'solid';
    }
    if (preview && onPreviewStyle) onPreviewStyle(patch);
    else onChangeStyle(patch);
  };

  return (
    <aside
      aria-label="Shape properties"
      className="pointer-events-auto w-[216px] max-w-[calc(100%-24px)] max-h-full overflow-y-auto island-scroll rounded-xl bg-[var(--bg-panel)] border border-[var(--border-main)] shadow-[0_12px_32px_-8px_rgba(0,0,0,0.42)] backdrop-blur-xl p-2.5 space-y-2.5 select-none"
    >
      {/* Compact Header with Inline Rename + Dimensions Chip */}
      <div className="flex items-center justify-between gap-1.5 pb-1.5 border-b border-[var(--border-subtle)]">
        {isRenamingHeader && renameTarget ? (
          <form
            className="flex-1 min-w-0 flex items-center gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              commitHeaderRename();
            }}
          >
            <input
              ref={renameInputRef}
              autoFocus
              value={headerNameDraft}
              onChange={(e) => setHeaderNameDraft(e.target.value)}
              onBlur={commitHeaderRename}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setIsRenamingHeader(false);
                }
              }}
              className="flex-1 min-w-0 h-5 px-1.5 rounded border border-[var(--text-accent)] bg-[var(--bg-editor)] text-[11px] font-medium text-[var(--text-main)] outline-none"
            />
            <button type="submit" aria-label="Save name" className="p-0.5 text-emerald-600 cursor-pointer">
              <Check className="w-3 h-3" />
            </button>
          </form>
        ) : (
          <div className="flex items-center gap-1 min-w-0 flex-1">
            <span
              onDoubleClick={() => {
                if (!renameTarget) return;
                setHeaderNameDraft(renameTarget.current);
                setIsRenamingHeader(true);
              }}
              data-lumina-tooltip={renameTarget ? 'Double-click or press F2 to rename' : panelTitle}
              className={`text-[11px] font-semibold tracking-[-0.01em] truncate ${
                sharedOuterGroupId
                  ? 'text-violet-700 dark:text-violet-300'
                  : 'text-[var(--text-main)]'
              } ${renameTarget ? 'cursor-text' : ''}`}
            >
              {panelTitle}
            </span>
            {renameTarget && (
              <button
                type="button"
                onClick={() => {
                  setHeaderNameDraft(renameTarget.current);
                  setIsRenamingHeader(true);
                  window.setTimeout(() => {
                    renameInputRef.current?.focus();
                    renameInputRef.current?.select();
                  }, 0);
                }}
                data-lumina-tooltip="Rename (F2)"
                aria-label="Rename selection"
                className="p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer shrink-0"
              >
                <Pencil className="w-2.5 h-2.5" />
              </button>
            )}
          </div>
        )}

        {canShowGeometry && single && (
          <button
            type="button"
            onClick={() => setGeomExpanded((v) => !v)}
            data-lumina-tooltip="Toggle X / Y / W / H geometry"
            className={`px-1 py-0.5 rounded text-[9.5px] font-mono tabular-nums transition-colors cursor-pointer shrink-0 ${
              geomExpanded
                ? 'bg-[var(--bg-active)] text-[var(--text-accent)]'
                : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            {Math.round(single.width)}×{Math.round(single.height)}
          </button>
        )}

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            data-lumina-tooltip="Close Style Inspector (I)"
            aria-label="Close style inspector"
            className="p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer shrink-0"
          >
            <X className="w-3 h-3" />
          </button>
        )}
      </div>

      {/* Collapsible Precision Geometry */}
      {geomExpanded && canShowGeometry && single && onUpdateGeometry && (
        <DrawPropertiesGeometrySection
          element={single}
          inputCls={geomInputCls}
          onUpdateGeometry={onUpdateGeometry}
        />
      )}

      {/* Card Type */}
      {hasCards && (
        <div className="space-y-1">
          <div className="flex items-center gap-0.5 flex-wrap">
            {CARD_KINDS.map((kind) => (
              <MiniSeg
                key={kind}
                active={current.cardKind === kind}
                onClick={() => onChangeStyle({ cardKind: kind })}
                title={RESEARCH_CARD_META[kind].label}
              >
                {RESEARCH_CARD_META[kind].label}
              </MiniSeg>
            ))}
          </div>
          {first?.type === 'card' && (
            <input
              type="text"
              value={first.cardSource ?? ''}
              onChange={(e) => onChangeStyle({ cardSource: e.target.value })}
              placeholder="Source (e.g. arXiv:2501…)"
              className="w-full h-6 px-2 rounded-md border border-[var(--border-main)] bg-black/[0.025] dark:bg-white/[0.04] text-[10px] font-mono text-[var(--text-main)] outline-none focus:border-[var(--text-accent)]"
            />
          )}
        </div>
      )}

      {/* 1-Click Shape Swapper (Rectangle / Diamond / Ellipse) */}
      {hasSelection && hasShapes && !anyLocked && onSwapShapeType && (
        <div className={`${trackCls} grid-cols-3`} data-lumina-tooltip="Swap shape type">
          {(
            [
              { type: 'rectangle', label: 'Rectangle', icon: <Square className="w-3 h-3" /> },
              { type: 'diamond', label: 'Diamond', icon: <Diamond className="w-3 h-3" /> },
              { type: 'ellipse', label: 'Ellipse', icon: <Circle className="w-3 h-3" /> },
            ] as const
          ).map((opt) => {
            const isGeo = (t: DrawElement['type']) =>
              t === 'rectangle' || t === 'diamond' || t === 'ellipse';
            const active =
              selectedElements.every((el) => !isGeo(el.type) || el.type === opt.type) &&
              selectedElements.some((el) => el.type === opt.type);
            return (
              <MiniSeg
                key={opt.type}
                active={active}
                onClick={() => onSwapShapeType(opt.type)}
                title={`Switch to ${opt.label}`}
                className="px-0"
              >
                {opt.icon}
              </MiniSeg>
            );
          })}
        </div>
      )}

      {(activeTool === 'freedraw' || (hasSelection && selectedElements.every((e) => e.type === 'freedraw'))) && (
        <DrawPropertiesBrushStudio brushType={first?.brushType ?? styleConfig.brushType} symmetryMode={styleConfig.symmetryMode} showSymmetry={activeTool === 'freedraw'} onChangeStyle={onChangeStyle} />
      )}

      {/* Compact Standalone Stroke & Fill Color Pickers (Portal Popover + Eyedropper) */}
      {(() => {
        const isOnlySticky =
          isStickyTool || (hasSelection && selectedElements.every((e) => e.type === 'sticky'));
        const showStroke = !isOnlySticky;
        if (!showStroke && !hasFillBg) return null;
        return (
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5">
              {showStroke && (
                <DrawColorPicker
                  mode="stroke"
                  variant="field"
                  label="Stroke"
                  value={current.strokeColor}
                  isDark={isDark}
                  onChange={(hex) => onChangeStyle({ strokeColor: hex })}
                  onPreview={onPreviewStyle ? (hex) => onPreviewStyle({ strokeColor: hex }) : undefined}
                  onCommitPreview={onCommitPreviewStyle}
                />
              )}
              {hasFillBg && (
                <DrawColorPicker
                  mode="fill"
                  variant="field"
                  label={isOnlySticky ? 'Paper' : 'Fill'}
                  value={current.backgroundColor}
                  isDark={isDark}
                  fillStyle={current.fillStyle}
                  showFillStyles={hasShapes}
                  onChangeFillStyle={(fill) => onChangeStyle({ fillStyle: fill })}
                  onChange={(color, meta) => handleFillColorChange(color, meta, false)}
                  onPreview={
                    onPreviewStyle
                      ? (color, meta) => handleFillColorChange(color, meta, true)
                      : undefined
                  }
                  onCommitPreview={onCommitPreviewStyle}
                />
              )}
            </div>

            {hasFillBg && hasShapes && current.backgroundColor !== 'transparent' && (
              <div className={`${trackCls} grid-cols-4`}>
                {(['solid', 'tint', 'hachure', 'cross-hatch'] as FillStyle[]).map((fill) => (
                  <MiniSeg
                    key={fill}
                    active={current.fillStyle === fill}
                    onClick={() => onChangeStyle({ fillStyle: fill })}
                    title={fill}
                  >
                    {fill === 'tint'
                      ? 'Glass'
                      : fill === 'cross-hatch'
                        ? 'Cross'
                        : fill === 'hachure'
                          ? 'Hatch'
                          : 'Solid'}
                  </MiniSeg>
                ))}
              </div>
            )}
          </div>
        );
      })()}

      {/* Compact Visual Stroke Width + Dash Row */}
      {hasStrokeControls && !hasCards && (
        <div className="pt-1.5 border-t border-[var(--border-subtle)] space-y-1.5">
          <div className="grid grid-cols-2 gap-1.5">
            <div className={`${trackCls} grid-cols-3`} data-lumina-tooltip="Stroke width">
              {[1.5, 2.5, 4.5].map((w, idx) => {
                const active = Math.abs(current.strokeWidth - w) < 0.6;
                return (
                  <MiniSeg
                    key={w}
                    active={active}
                    onClick={() => onChangeStyle({ strokeWidth: w })}
                    title={idx === 0 ? 'Thin' : idx === 1 ? 'Medium' : 'Bold'}
                  >
                    <span
                      className="block w-3.5 rounded-full bg-current"
                      style={{ height: idx === 0 ? 1.5 : idx === 1 ? 2.5 : 4 }}
                    />
                  </MiniSeg>
                );
              })}
            </div>

            <div className={`${trackCls} grid-cols-3`} data-lumina-tooltip="Stroke style">
              {(['solid', 'dashed', 'dotted'] as StrokeStyle[]).map((st) => (
                <MiniSeg
                  key={st}
                  active={current.strokeStyle === st}
                  onClick={() => onChangeStyle({ strokeStyle: st })}
                  title={st[0].toUpperCase() + st.slice(1)}
                >
                  <span
                    className="block w-3.5 border-t-[1.75px] border-current"
                    style={{ borderTopStyle: st }}
                  />
                </MiniSeg>
              ))}
            </div>
          </div>

          {/* Compact Finish + Edges */}
          {(hasShapes || hasConnectors || activeTool === 'freedraw') && (
            <div className="flex items-center gap-1.5">
              <div className={`${trackCls} grid-cols-3 flex-1 min-w-0`}>
                {([0, 1, 2] as RoughnessLevel[]).map((r) => (
                  <MiniSeg
                    key={r}
                    active={current.roughness === r}
                    onClick={() => onChangeStyle({ roughness: r })}
                    title={r === 0 ? 'Crisp vector' : r === 1 ? 'Sketch' : 'Loose hand-drawn'}
                  >
                    {r === 0 ? 'Crisp' : r === 1 ? 'Sketch' : 'Loose'}
                  </MiniSeg>
                ))}
              </div>
              {hasShapes && (
                <div className={`${trackCls} grid-cols-2 shrink-0`}>
                  {(['sharp', 'round'] as RoundnessType[]).map((rnd) => (
                    <MiniSeg
                      key={rnd}
                      active={current.roundness === rnd}
                      onClick={() => onChangeStyle({ roundness: rnd })}
                      title={rnd === 'sharp' ? 'Sharp corners' : 'Rounded corners'}
                      className="px-1.5"
                    >
                      <span
                        className={`block w-2.5 h-2.5 border-[1.4px] border-current ${
                          rnd === 'round' ? 'rounded-[3px]' : 'rounded-[0.5px]'
                        }`}
                      />
                    </MiniSeg>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Connectors: Routing, Reverse & Arrowheads */}
      {hasConnectors && (
        <div className="pt-1.5 border-t border-[var(--border-subtle)] space-y-1.5">
          <div className="flex items-center gap-1.5">
            <div className={`${trackCls} grid-cols-3 flex-1`}>
              <MiniSeg
                active={!current.elbowed && !isCurved}
                onClick={() => onChangeStyle({ elbowed: false, curved: false })}
                title="Straight line"
              >
                Direct
              </MiniSeg>
              <MiniSeg
                active={isCurved}
                onClick={() => onChangeStyle({ elbowed: false, curved: true })}
                title="Curved Bezier"
              >
                Curved
              </MiniSeg>
              <MiniSeg
                active={current.elbowed}
                onClick={() => onChangeStyle({ elbowed: true, curved: false })}
                title="Orthogonal elbow"
              >
                Elbow
              </MiniSeg>
            </div>
            {hasSelection && !anyLocked && onReverseConnectors && (
              <button
                type="button"
                onClick={onReverseConnectors}
                data-lumina-tooltip="Reverse connector direction"
                aria-label="Reverse connector direction"
                className="h-[24px] w-[24px] shrink-0 rounded-[6px] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text-main)] inline-flex items-center justify-center cursor-pointer transition-colors"
              >
                <ArrowLeftRight className="w-3 h-3" />
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-1">
            <LuminaSelect
              value={current.startArrowhead}
              options={START_ARROWHEAD_OPTIONS}
              onChange={(val) => onChangeStyle({ startArrowhead: val })}
              ariaLabel="Start arrowhead"
              size="xs"
              iconOnly
              menuColumns={2}
              minMenuWidth={112}
              className="w-full"
            />
            <LuminaSelect
              value={current.endArrowhead}
              options={END_ARROWHEAD_OPTIONS}
              onChange={(val) => onChangeStyle({ endArrowhead: val })}
              ariaLabel="End arrowhead"
              size="xs"
              iconOnly
              menuColumns={2}
              minMenuWidth={112}
              align="right"
              className="w-full"
            />
          </div>
        </div>
      )}

      {/* Typography (Compact 2-row block) */}
      {hasTextOrShape && (
        <DrawPropertiesTypographySection
          fontFamily={current.fontFamily}
          fontSize={current.fontSize}
          textAlign={current.textAlign}
          showTextAlign={selectedElements.some((e) => e.type === 'text')}
          trackCls={trackCls}
          onChangeStyle={onChangeStyle}
        />
      )}

      {/* Single-Row Inline Opacity Slider */}
      <DrawPropertiesOpacityRow
        opacity={current.opacity}
        onChangeStyle={onChangeStyle}
        onPreviewStyle={onPreviewStyle}
        onCommitPreviewStyle={onCommitPreviewStyle}
      />

      {/* Align & Tidy (2+ elements) */}
      {selectedElements.length >= 2 && (
        <DrawPropertiesAlignSection
          selectedCount={selectedElements.length}
          canResetLayout={canResetLayout}
          iconBtnCls={iconBtnCls}
          onAlign={onAlign}
          onAutoLayout={onAutoLayout}
          onResetLayout={onResetLayout}
        />
      )}

      {/* Compact Single-Row Actions Bar (Order, Duplicate, Lock, Delete + Group) */}
      {selectedElements.length > 0 && (
        <DrawPropertiesActionsSection
          selectedElements={selectedElements}
          hasSelectedFrames={hasSelectedFrames}
          frameAttached={frameAttached}
          anyLocked={anyLocked}
          anyGrouped={anyGrouped}
          sharedOuterGroupId={sharedOuterGroupId}
          editingGroupId={editingGroupId}
          iconBtnCls={iconBtnCls}
          onToggleFrameAttach={onToggleFrameAttach}
          onReorder={onReorder}
          onDuplicate={onDuplicate}
          onToggleLock={onToggleLock}
          onDelete={onDelete}
          onGroup={onGroup}
          onUngroup={onUngroup}
          onEnterGroup={onEnterGroup}
          onExitGroup={onExitGroup}
        />
      )}
    </aside>
  );
});
