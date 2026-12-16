import { memo, useEffect, useRef, useState } from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  ArrowDownToLine,
  ArrowUpToLine,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  FolderInput,
  FolderOutput,
  Group,
  Link2,
  Lock,
  LockOpen,
  Pencil,
  RotateCcw,
  Trash2,
  Ungroup,
  Unlink,
  Workflow,
  X,
} from 'lucide-react';
import { LuminaSelect, type LuminaSelectOption } from './DrawSelect';
import { FILL_SWATCHES, RESEARCH_CARD_META, STROKE_SWATCHES } from '../constants/defaults';
import { getElementDisplayName, getOutermostGroupId } from '../geometry/align';
import type {
  AlignMode,
  ArrowheadType,
  DrawElement,
  FillStyle,
  FontFamilyType,
  ResearchCardKind,
  RoughnessLevel,
  RoundnessType,
  StrokeStyle,
  StyleConfig,
  TextAlignType,
  ToolId,
} from '../types/draw';

interface DrawPropertiesPanelProps {
  activeTool: ToolId;
  styleConfig: StyleConfig;
  selectedElements: DrawElement[];
  editingGroupId: string | null;
  groupNames: Record<string, string>;
  canResetLayout: boolean;
  renameRequestTick?: number;
  onClose?: () => void;
  onChangeStyle: (patch: Partial<StyleConfig> & { curved?: boolean; cardSource?: string }) => void;
  onPreviewStyle?: (patch: Partial<StyleConfig> & { curved?: boolean; cardSource?: string }) => void;
  onCommitPreviewStyle?: () => void;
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

function MiniSeg({
  active,
  onClick,
  children,
  title,
  className = '',
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  title?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-lumina-tooltip={title}
      className={`h-[22px] px-1.5 rounded-[5px] text-[10px] font-medium whitespace-nowrap transition-colors inline-flex items-center justify-center cursor-pointer ${
        active
          ? 'bg-[#2563EB] text-white dark:bg-[#3B82F6] shadow-2xs'
          : 'text-[var(--text-main)] hover:bg-black/[0.06] dark:hover:bg-white/[0.08]'
      } ${className}`}
    >
      {children}
    </button>
  );
}

function ArrowheadGlyph({ type, side }: { type: ArrowheadType; side: 'start' | 'end' }) {
  return (
    <svg
      width="32"
      height="12"
      viewBox="0 0 32 12"
      fill="none"
      aria-hidden="true"
      className="block shrink-0"
    >
      {side === 'start' ? (
        <>
          <line
            x1={type === 'none' ? 2 : type === 'dot' ? 7 : 4}
            y1="6"
            x2="30"
            y2="6"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          {type === 'arrow' && (
            <path
              d="M9.5 2.2L3.2 6L9.5 9.8"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
          {type === 'triangle' && <path d="M2.5 6L10 2V10L2.5 6Z" fill="currentColor" />}
          {type === 'dot' && <circle cx="5.5" cy="6" r="2.75" fill="currentColor" />}
        </>
      ) : (
        <>
          <line
            x1="2"
            y1="6"
            x2={type === 'none' ? 30 : type === 'dot' ? 25 : 28}
            y2="6"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          {type === 'arrow' && (
            <path
              d="M22.5 2.2L28.8 6L22.5 9.8"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
          {type === 'triangle' && <path d="M29.5 6L22 2V10L29.5 6Z" fill="currentColor" />}
          {type === 'dot' && <circle cx="26.5" cy="6" r="2.75" fill="currentColor" />}
        </>
      )}
    </svg>
  );
}

const ARROWHEAD_META: { value: ArrowheadType; label: string }[] = [
  { value: 'none', label: 'Plain line' },
  { value: 'arrow', label: 'Open arrow' },
  { value: 'triangle', label: 'Solid arrow' },
  { value: 'dot', label: 'Dot' },
];

const START_ARROWHEAD_OPTIONS: LuminaSelectOption<ArrowheadType>[] = ARROWHEAD_META.map((opt) => ({
  value: opt.value,
  label: `Start: ${opt.label}`,
  icon: <ArrowheadGlyph type={opt.value} side="start" />,
}));

const END_ARROWHEAD_OPTIONS: LuminaSelectOption<ArrowheadType>[] = ARROWHEAD_META.map((opt) => ({
  value: opt.value,
  label: `End: ${opt.label}`,
  icon: <ArrowheadGlyph type={opt.value} side="end" />,
}));

const CARD_KINDS: ResearchCardKind[] = ['paper', 'claim', 'query', 'metric', 'code'];

export const DrawPropertiesPanel = memo(function DrawPropertiesPanel({
  activeTool,
  styleConfig,
  selectedElements,
  editingGroupId,
  groupNames,
  canResetLayout,
  renameRequestTick = 0,
  onClose,
  onChangeStyle,
  onPreviewStyle,
  onCommitPreviewStyle,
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
  const [customStrokeOpen, setCustomStrokeOpen] = useState(false);
  const [hexDraft, setHexDraft] = useState('');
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
    : isShapeTool || isStickyTool || isFrameTool;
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
    freedraw: 'Ink',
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
    'p-0.5 rounded-[7px] bg-black/[0.04] dark:bg-white/[0.05] grid gap-0.5';
  const iconBtnCls =
    'h-6 w-6 rounded-md hover:bg-[var(--bg-hover)] text-[var(--text-main)] inline-flex items-center justify-center cursor-pointer transition-colors';
  const geomInputCls =
    'w-full h-[22px] pl-4 pr-1 rounded-[5px] border border-[var(--border-main)] bg-black/[0.025] dark:bg-white/[0.04] text-[10px] font-mono tabular-nums text-[var(--text-main)] outline-none focus:border-[var(--text-accent)] dark:focus:border-[#60A5FA]';

  return (
    <aside
      aria-label="Shape properties"
      className="pointer-events-auto w-[188px] sm:w-[196px] max-w-[calc(100vw-24px)] max-h-full overflow-y-auto island-scroll rounded-xl bg-white/94 dark:bg-[#151923]/94 border border-[var(--border-main)] shadow-[0_6px_20px_-6px_rgba(15,23,42,0.14)] dark:shadow-[0_8px_24px_-6px_rgba(0,0,0,0.5)] backdrop-blur-md p-2.5 space-y-2 select-none"
    >
      {/* Compact Header with Inline Rename + Dimensions Chip */}
      <div className="flex items-center justify-between gap-1 pb-1.5 border-b border-[var(--border-main)]">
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
        <div className="grid grid-cols-2 gap-1">
          <label className="relative block">
            <span className="pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2 text-[9px] font-mono text-[#8E95A5]">
              X
            </span>
            <input
              type="number"
              value={Math.round(single.x)}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) onUpdateGeometry(single.id, { x: v });
              }}
              className={geomInputCls}
            />
          </label>
          <label className="relative block">
            <span className="pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2 text-[9px] font-mono text-[#8E95A5]">
              Y
            </span>
            <input
              type="number"
              value={Math.round(single.y)}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) onUpdateGeometry(single.id, { y: v });
              }}
              className={geomInputCls}
            />
          </label>
          <label className="relative block">
            <span className="pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2 text-[9px] font-mono text-[#8E95A5]">
              W
            </span>
            <input
              type="number"
              min={8}
              value={Math.round(single.width)}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= 8) onUpdateGeometry(single.id, { width: v });
              }}
              className={geomInputCls}
            />
          </label>
          <label className="relative block">
            <span className="pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2 text-[9px] font-mono text-[#8E95A5]">
              H
            </span>
            <input
              type="number"
              min={8}
              value={Math.round(single.height)}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= 8) onUpdateGeometry(single.id, { height: v });
              }}
              className={geomInputCls}
            />
          </label>
        </div>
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

      {/* Stroke Color */}
      {!isStickyTool && !(hasSelection && selectedElements.every((e) => e.type === 'sticky')) && (
        <div className="space-y-1">
          <div className="text-[10px] font-medium text-[var(--text-muted)]">Stroke</div>
          <div className="flex items-center gap-1 flex-wrap">
            {STROKE_SWATCHES.map((s) => (
              <button
                key={s.value}
                type="button"
                onClick={() => onChangeStyle({ strokeColor: s.value })}
                data-lumina-tooltip={`Stroke: ${s.label}`}
                aria-label={`Stroke ${s.label}`}
                className={`w-[18px] h-[18px] rounded-[5px] border cursor-pointer transition-transform ${
                  current.strokeColor.toLowerCase() === s.value.toLowerCase()
                    ? 'ring-2 ring-[#2563EB] dark:ring-[#60A5FA] ring-offset-1 dark:ring-offset-[#151923] scale-105'
                    : 'border-black/15 dark:border-white/15 hover:scale-105'
                }`}
                style={{ backgroundColor: s.value }}
              />
            ))}
            <button
              type="button"
              onClick={() => {
                setHexDraft(current.strokeColor.startsWith('#') ? current.strokeColor : '#181b20');
                setCustomStrokeOpen((v) => !v);
              }}
              data-lumina-tooltip="More stroke colors"
              aria-label="More stroke colors"
              className="w-[18px] h-[18px] rounded-[5px] border border-[var(--border-main)] flex items-center justify-center text-[10px] font-mono text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)] cursor-pointer"
              style={{
                background:
                  'conic-gradient(from 0deg, #ef4444, #f59e0b, #10b981, #3b82f6, #8b5cf6, #ec4899, #ef4444)',
              }}
            />
          </div>
          {customStrokeOpen && (
            <div className="p-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] space-y-1.5">
              <div className="grid grid-cols-6 gap-1">
                {[
                  '#181b20', '#475569', '#94a3b8', '#f8fafc', '#2563eb', '#0284c7',
                  '#0f766e', '#16a34a', '#ca8a04', '#ea580c', '#dc2626', '#db2777',
                  '#7c3aed', '#4f46e5', '#06b6d4', '#84cc16', '#f59e0b', '#e11d48',
                ].map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => {
                      onChangeStyle({ strokeColor: hex });
                      setCustomStrokeOpen(false);
                    }}
                    data-lumina-tooltip={`Stroke ${hex}`}
                    className="w-5 h-5 rounded border border-[var(--border-main)] cursor-pointer hover:scale-110 transition-transform"
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
              <form
                className="flex items-center gap-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = hexDraft.trim();
                  if (/^#[0-9a-fA-F]{3,8}$/.test(clean)) {
                    onChangeStyle({ strokeColor: clean });
                    setCustomStrokeOpen(false);
                  }
                }}
              >
                <input
                  type="text"
                  value={hexDraft}
                  onChange={(e) => setHexDraft(e.target.value)}
                  placeholder="#2563eb"
                  className="flex-1 min-w-0 h-6 px-1.5 rounded bg-[var(--bg-editor)] border border-[var(--border-main)] text-[10.5px] font-mono text-[var(--text-main)] outline-none focus:border-[var(--text-accent)]"
                />
                <button
                  type="submit"
                  className="h-6 px-2 rounded bg-[var(--text-accent)] text-white text-[10px] font-medium cursor-pointer"
                >
                  Apply
                </button>
              </form>
            </div>
          )}
        </div>
      )}

      {/* Fill Color & Pattern */}
      {hasFillBg && (
        <div className="space-y-1">
          <div className="text-[10px] font-medium text-[var(--text-muted)]">
            {isStickyTool || (hasSelection && selectedElements.every((e) => e.type === 'sticky'))
              ? 'Paper'
              : 'Fill'}
          </div>
          <div className="flex items-center gap-1 flex-wrap">
            {FILL_SWATCHES.map((s) => (
              <button
                key={s.value}
                type="button"
                onClick={() => onChangeStyle({ backgroundColor: s.value })}
                data-lumina-tooltip={`Fill: ${s.label}`}
                aria-label={`Fill ${s.label}`}
                className={`w-[18px] h-[18px] rounded-[5px] border cursor-pointer transition-transform ${
                  current.backgroundColor.toLowerCase() === s.value.toLowerCase()
                    ? 'ring-2 ring-[#2563EB] dark:ring-[#60A5FA] ring-offset-1 dark:ring-offset-[#151923] scale-105'
                    : 'border-black/15 dark:border-white/15 hover:scale-105'
                }`}
                style={{
                  background:
                    s.value === 'transparent'
                      ? 'repeating-conic-gradient(#cbd5e1 0% 25%, transparent 0% 50%) 50% / 7px 7px'
                      : s.value,
                }}
              />
            ))}
          </div>

          {hasShapes && current.backgroundColor !== 'transparent' && (
            <div className={`${trackCls} grid-cols-4`}>
              {(['tint', 'solid', 'hachure', 'cross-hatch'] as FillStyle[]).map((fill) => (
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
      )}

      {/* Compact Visual Stroke Width + Dash Row */}
      {hasStrokeControls && !hasCards && (
        <div className="space-y-1">
          <div className="grid grid-cols-2 gap-1">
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
            <div className="flex items-center gap-1">
              <div className={`${trackCls} grid-cols-3 flex-1`}>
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

      {/* Connectors: Routing & Arrowheads */}
      {hasConnectors && (
        <div className="space-y-1">
          <div className={`${trackCls} grid-cols-3`}>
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
        <div className="space-y-1">
          <div className="flex items-center gap-1">
            <div className={`${trackCls} grid-cols-3 flex-1`}>
              {(['sans', 'hand', 'mono'] as FontFamilyType[]).map((ff) => (
                <MiniSeg
                  key={ff}
                  active={current.fontFamily === ff}
                  onClick={() => onChangeStyle({ fontFamily: ff })}
                  title={`Font: ${ff}`}
                >
                  {ff === 'hand' ? 'Hand' : ff === 'sans' ? 'Sans' : 'Mono'}
                </MiniSeg>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-1">
            <div className={`${trackCls} grid-cols-4 flex-1`}>
              {[14, 18, 26, 34].map((sz, idx) => (
                <MiniSeg
                  key={sz}
                  active={Math.abs(current.fontSize - sz) <= 2}
                  onClick={() => onChangeStyle({ fontSize: sz })}
                  title={`Size ${sz}px`}
                >
                  {idx === 0 ? 'S' : idx === 1 ? 'M' : idx === 2 ? 'L' : 'XL'}
                </MiniSeg>
              ))}
            </div>
            {selectedElements.some((e) => e.type === 'text') && (
              <div className={`${trackCls} grid-cols-3 shrink-0`}>
                {(['left', 'center', 'right'] as TextAlignType[]).map((al) => (
                  <MiniSeg
                    key={al}
                    active={current.textAlign === al}
                    onClick={() => onChangeStyle({ textAlign: al })}
                    title={`Align ${al}`}
                    className="px-1"
                  >
                    {al[0].toUpperCase()}
                  </MiniSeg>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Single-Row Inline Opacity Slider */}
      <div className="flex items-center gap-2 pt-0.5">
        <span className="text-[10px] font-medium text-[var(--text-muted)] shrink-0">
          Opacity
        </span>
        <input
          type="range"
          min={10}
          max={100}
          step={5}
          value={current.opacity}
          onChange={(e) => {
            const val = Number(e.target.value);
            if (onPreviewStyle) {
              onPreviewStyle({ opacity: val });
            } else {
              onChangeStyle({ opacity: val });
            }
          }}
          onPointerUp={() => onCommitPreviewStyle?.()}
          onBlur={() => onCommitPreviewStyle?.()}
          aria-label="Opacity"
          className="flex-1 min-w-0 accent-[var(--text-accent)] cursor-pointer h-1"
        />
        <span className="text-[10px] font-mono tabular-nums text-[var(--text-muted)] w-7 text-right shrink-0">
          {current.opacity}%
        </span>
      </div>

      {/* Align & Tidy (2+ elements) */}
      {selectedElements.length >= 2 && (
        <div className="pt-1.5 border-t border-[var(--border-main)] space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-medium text-[var(--text-muted)]">
              Align &amp; tidy
            </span>
            {canResetLayout && onResetLayout && (
              <button
                type="button"
                onClick={onResetLayout}
                data-lumina-tooltip="Restore original positions"
                className="px-1.5 py-0.5 rounded bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 text-[9.5px] font-medium inline-flex items-center gap-0.5 cursor-pointer"
              >
                <RotateCcw className="w-2.5 h-2.5" />
                <span>Reset</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-6 gap-0.5">
            <button type="button" onClick={() => onAlign('left')} data-lumina-tooltip="Align left" className={iconBtnCls}>
              <AlignStartVertical className="w-3 h-3" />
            </button>
            <button type="button" onClick={() => onAlign('centerX')} data-lumina-tooltip="Align center X" className={iconBtnCls}>
              <AlignCenterVertical className="w-3 h-3" />
            </button>
            <button type="button" onClick={() => onAlign('right')} data-lumina-tooltip="Align right" className={iconBtnCls}>
              <AlignEndVertical className="w-3 h-3" />
            </button>
            <button type="button" onClick={() => onAlign('top')} data-lumina-tooltip="Align top" className={iconBtnCls}>
              <AlignStartHorizontal className="w-3 h-3" />
            </button>
            <button type="button" onClick={() => onAlign('centerY')} data-lumina-tooltip="Align middle Y" className={iconBtnCls}>
              <AlignCenterHorizontal className="w-3 h-3" />
            </button>
            <button type="button" onClick={() => onAlign('bottom')} data-lumina-tooltip="Align bottom" className={iconBtnCls}>
              <AlignEndHorizontal className="w-3 h-3" />
            </button>
          </div>

          <div className="flex items-center gap-1 flex-wrap">
            {selectedElements.length >= 3 && (
              <>
                <MiniSeg active={false} onClick={() => onAlign('distH')} title="Distribute horizontally" className="bg-[var(--bg-card)]">
                  Dist H
                </MiniSeg>
                <MiniSeg active={false} onClick={() => onAlign('distV')} title="Distribute vertically" className="bg-[var(--bg-card)]">
                  Dist V
                </MiniSeg>
              </>
            )}
            <MiniSeg active={false} onClick={() => onAlign('packH')} title="Pack horizontally" className="bg-[var(--bg-card)]">
              Pack H
            </MiniSeg>
            <MiniSeg active={false} onClick={() => onAlign('packV')} title="Pack vertically" className="bg-[var(--bg-card)]">
              Pack V
            </MiniSeg>
            <MiniSeg active={false} onClick={() => onAlign('matchWidth')} title="Match width" className="bg-[var(--bg-card)]">
              =W
            </MiniSeg>
            <MiniSeg active={false} onClick={() => onAlign('matchHeight')} title="Match height" className="bg-[var(--bg-card)]">
              =H
            </MiniSeg>
            {onAutoLayout && (
              <>
                <MiniSeg active={false} onClick={() => onAutoLayout('LR')} title="Auto-flow left to right" className="bg-[var(--bg-card)] gap-0.5">
                  <Workflow className="w-2.5 h-2.5" />
                  LR
                </MiniSeg>
                <MiniSeg active={false} onClick={() => onAutoLayout('TB')} title="Auto-flow top to bottom" className="bg-[var(--bg-card)] gap-0.5">
                  <Workflow className="w-2.5 h-2.5 rotate-90" />
                  TB
                </MiniSeg>
              </>
            )}
          </div>
        </div>
      )}

      {/* Compact Single-Row Actions Bar (Order, Duplicate, Lock, Delete + Group) */}
      {selectedElements.length > 0 && (
        <div className="pt-1.5 border-t border-[var(--border-main)] space-y-1">
          {/* Opt-in Section Frame contents attachment toggle */}
          {hasSelectedFrames && onToggleFrameAttach && (
            <button
              type="button"
              disabled={anyLocked}
              onClick={onToggleFrameAttach}
              data-lumina-tooltip={
                frameAttached
                  ? 'Moving shapes with frame — click to detach'
                  : 'Frame moves freely — click to move shapes inside with it'
              }
              className={`w-full h-6 px-2 rounded-md text-[10px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-40 ${
                frameAttached
                  ? 'bg-[var(--bg-active)] text-[var(--text-accent)]'
                  : 'bg-black/[0.045] dark:bg-white/[0.06] hover:bg-[var(--bg-hover)] text-[var(--text-main)]'
              }`}
            >
              {frameAttached ? <Link2 className="w-3 h-3" /> : <Unlink className="w-3 h-3" />}
              <span>{frameAttached ? 'Attached to shapes' : 'Move frame freely'}</span>
            </button>
          )}

          <div className="flex items-center justify-between">
            <button type="button" onClick={() => onReorder('back')} data-lumina-tooltip="Send to back (Ctrl+[)" className={iconBtnCls}>
              <ArrowDownToLine className="w-3 h-3" />
            </button>
            <button type="button" onClick={() => onReorder('backward')} data-lumina-tooltip="Send backward ([)" className={iconBtnCls}>
              <ChevronDown className="w-3 h-3" />
            </button>
            <button type="button" onClick={() => onReorder('forward')} data-lumina-tooltip="Bring forward (])" className={iconBtnCls}>
              <ChevronUp className="w-3 h-3" />
            </button>
            <button type="button" onClick={() => onReorder('front')} data-lumina-tooltip="Bring to front (Ctrl+])" className={iconBtnCls}>
              <ArrowUpToLine className="w-3 h-3" />
            </button>
            <button type="button" onClick={onDuplicate} data-lumina-tooltip="Duplicate (Ctrl+D)" className={iconBtnCls}>
              <Copy className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={onToggleLock}
              data-lumina-tooltip={anyLocked ? 'Unlock (Ctrl+Shift+L)' : 'Lock (Ctrl+Shift+L)'}
              className={`${iconBtnCls} ${
                anyLocked ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300' : ''
              }`}
            >
              {anyLocked ? <LockOpen className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
            </button>
            <button
              type="button"
              disabled={anyLocked}
              onClick={onDelete}
              data-lumina-tooltip="Delete (Del)"
              className="h-6 w-6 rounded-md hover:bg-rose-500/15 text-rose-600 dark:text-rose-400 inline-flex items-center justify-center cursor-pointer disabled:opacity-35 transition-colors"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>

          {(selectedElements.length >= 2 || anyGrouped || editingGroupId) && (
            <div className="flex items-center gap-1 flex-wrap">
              {selectedElements.length >= 2 && !sharedOuterGroupId && (
                <button
                  type="button"
                  onClick={onGroup}
                  data-lumina-tooltip="Group selection (Ctrl+G)"
                  className="flex-1 h-6 px-1.5 rounded-md bg-black/[0.045] dark:bg-white/[0.06] hover:bg-black/[0.08] dark:hover:bg-white/[0.11] text-[10px] font-medium text-[#334155] dark:text-[#CBD5E1] inline-flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Group className="w-3 h-3" />
                  <span>Group</span>
                </button>
              )}
              {sharedOuterGroupId && onEnterGroup && editingGroupId !== sharedOuterGroupId && (
                <button
                  type="button"
                  onClick={() => onEnterGroup(sharedOuterGroupId)}
                  data-lumina-tooltip="Edit inside group (Double-click)"
                  className="flex-1 h-6 px-1.5 rounded-md bg-violet-500/10 hover:bg-violet-500/18 text-[10px] font-medium text-violet-700 dark:text-violet-300 inline-flex items-center justify-center gap-1 cursor-pointer"
                >
                  <FolderInput className="w-3 h-3" />
                  <span>Edit inside</span>
                </button>
              )}
              {editingGroupId && onExitGroup && (
                <button
                  type="button"
                  onClick={onExitGroup}
                  data-lumina-tooltip="Exit group (Esc)"
                  className="flex-1 h-6 px-1.5 rounded-md bg-violet-500/10 hover:bg-violet-500/18 text-[10px] font-medium text-violet-700 dark:text-violet-300 inline-flex items-center justify-center gap-1 cursor-pointer"
                >
                  <FolderOutput className="w-3 h-3" />
                  <span>Exit group</span>
                </button>
              )}
              {anyGrouped && (
                <button
                  type="button"
                  onClick={onUngroup}
                  data-lumina-tooltip="Ungroup selection (Ctrl+Shift+G)"
                  className="flex-1 h-6 px-1.5 rounded-md bg-black/[0.045] dark:bg-white/[0.06] hover:bg-black/[0.08] dark:hover:bg-white/[0.11] text-[10px] font-medium text-[#334155] dark:text-[#CBD5E1] inline-flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Ungroup className="w-3 h-3" />
                  <span>Ungroup</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </aside>
  );
});
