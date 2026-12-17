import type React from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  ArrowDownToLine,
  ArrowUpToLine,
  Copy,
  FolderInput,
  FolderOutput,
  Group,
  Lock,
  LockOpen,
  RotateCcw,
  Trash2,
  Ungroup,
  Workflow,
} from 'lucide-react';
import type { LuminaSelectOption } from '../DrawSelect';
import type {
  AlignMode,
  ArrowheadType,
  BrushType,
  DrawElement,
  FontFamilyType,
  ResearchCardKind,
  StyleConfig,
  SymmetryMode,
  TextAlignType,
} from '../../types/draw';

/**
 * Reusable sub-components and option metadata for `DrawPropertiesPanel`.
 * Extracted to keep the Style Inspector clean and well under 700 lines.
 */

export function MiniSeg({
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
      className={`h-[22px] min-w-0 px-1.5 rounded-[5px] text-[10px] font-medium whitespace-nowrap overflow-hidden transition-colors inline-flex items-center justify-center cursor-pointer ${
        active
          ? 'bg-[var(--text-accent)] text-white shadow-2xs'
          : 'text-[var(--text-main)] opacity-80 hover:opacity-100 hover:bg-[var(--bg-hover)]'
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

export const START_ARROWHEAD_OPTIONS: LuminaSelectOption<ArrowheadType>[] = ARROWHEAD_META.map(
  (opt) => ({
    value: opt.value,
    label: `Start: ${opt.label}`,
    icon: <ArrowheadGlyph type={opt.value} side="start" />,
  })
);

export const END_ARROWHEAD_OPTIONS: LuminaSelectOption<ArrowheadType>[] = ARROWHEAD_META.map(
  (opt) => ({
    value: opt.value,
    label: `End: ${opt.label}`,
    icon: <ArrowheadGlyph type={opt.value} side="end" />,
  })
);

export const CARD_KINDS: ResearchCardKind[] = ['paper', 'claim', 'query', 'metric', 'code'];

interface AlignSectionProps {
  selectedCount: number;
  canResetLayout: boolean;
  iconBtnCls: string;
  onAlign: (mode: AlignMode) => void;
  onAutoLayout?: (direction: 'LR' | 'TB') => void;
  onResetLayout?: () => void;
}

export function DrawPropertiesAlignSection({
  selectedCount,
  canResetLayout,
  iconBtnCls,
  onAlign,
  onAutoLayout,
  onResetLayout,
}: AlignSectionProps) {
  return (
    <div className="pt-1.5 border-t border-[var(--border-main)] space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-medium text-[var(--text-muted)]">Align &amp; tidy</span>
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
        {selectedCount >= 3 && (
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
  );
}

interface ActionsSectionProps {
  selectedElements: DrawElement[];
  hasSelectedFrames: boolean;
  frameAttached: boolean;
  anyLocked: boolean;
  anyGrouped: boolean;
  sharedOuterGroupId: string | null;
  editingGroupId: string | null;
  iconBtnCls: string;
  onToggleFrameAttach?: () => void;
  onReorder: (direction: 'front' | 'forward' | 'backward' | 'back') => void;
  onDuplicate: () => void;
  onToggleLock: () => void;
  onDelete: () => void;
  onGroup: () => void;
  onUngroup: () => void;
  onEnterGroup?: (groupId: string) => void;
  onExitGroup?: () => void;
}

export function DrawPropertiesActionsSection({
  selectedElements,
  hasSelectedFrames,
  frameAttached,
  anyLocked,
  anyGrouped,
  sharedOuterGroupId,
  editingGroupId,
  iconBtnCls,
  onToggleFrameAttach,
  onReorder,
  onDuplicate,
  onToggleLock,
  onDelete,
  onGroup,
  onUngroup,
  onEnterGroup,
  onExitGroup,
}: ActionsSectionProps) {
  const isSingleFrame =
    selectedElements.length === 1 && selectedElements[0].type === 'frame' && !anyGrouped;
  const canShowGroupBtn =
    (selectedElements.length >= 2 && !sharedOuterGroupId) || isSingleFrame;

  return (
    <div className="pt-1.5 border-t border-[var(--border-main)] space-y-1.5">
      {/* Prominent Group / Ungroup controls (also supports 1-click grouping a Frame with its shapes) */}
      {(canShowGroupBtn || anyGrouped || editingGroupId) && (
        <div className="flex items-center gap-1 flex-wrap">
          {canShowGroupBtn && (
            <button
              type="button"
              disabled={anyLocked}
              onClick={onGroup}
              data-lumina-tooltip={
                isSingleFrame
                  ? 'Group frame with all shapes inside so they move & resize together (Ctrl+G)'
                  : 'Group selected shapes together (Ctrl+G)'
              }
              className="flex-1 h-7 px-2 rounded-md bg-[var(--text-accent)]/12 hover:bg-[var(--text-accent)]/20 border border-[var(--text-accent)]/35 text-[10.5px] font-medium text-[var(--text-accent)] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 transition-colors"
            >
              <Group className="w-3.5 h-3.5" />
              <span>{isSingleFrame ? 'Group frame & shapes' : 'Group'}</span>
            </button>
          )}
          {sharedOuterGroupId && onEnterGroup && editingGroupId !== sharedOuterGroupId && (
            <button
              type="button"
              onClick={() => onEnterGroup(sharedOuterGroupId)}
              data-lumina-tooltip="Edit inside group (Double-click)"
              className="flex-1 h-7 px-2 rounded-md bg-violet-500/10 hover:bg-violet-500/18 text-[10.5px] font-medium text-violet-700 dark:text-violet-300 inline-flex items-center justify-center gap-1 cursor-pointer"
            >
              <FolderInput className="w-3.5 h-3.5" />
              <span>Edit inside</span>
            </button>
          )}
          {editingGroupId && onExitGroup && (
            <button
              type="button"
              onClick={onExitGroup}
              data-lumina-tooltip="Exit group (Esc)"
              className="flex-1 h-7 px-2 rounded-md bg-violet-500/10 hover:bg-violet-500/18 text-[10.5px] font-medium text-violet-700 dark:text-violet-300 inline-flex items-center justify-center gap-1 cursor-pointer"
            >
              <FolderOutput className="w-3.5 h-3.5" />
              <span>Exit group</span>
            </button>
          )}
          {anyGrouped && (
            <button
              type="button"
              onClick={onUngroup}
              data-lumina-tooltip="Ungroup selection (Ctrl+Shift+G)"
              className="flex-1 h-7 px-2 rounded-md bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[10.5px] font-medium text-[var(--text-main)] inline-flex items-center justify-center gap-1 cursor-pointer"
            >
              <Ungroup className="w-3.5 h-3.5" />
              <span>Ungroup</span>
            </button>
          )}
        </div>
      )}

      {/* Clean single-row utility bar: Send to back, Bring to front, Duplicate, Lock, Delete */}
      <div className="flex items-center justify-between">
        <button type="button" onClick={() => onReorder('back')} data-lumina-tooltip="Send to back (Ctrl+[)" className={iconBtnCls}>
          <ArrowDownToLine className="w-3.5 h-3.5" />
        </button>
        <button type="button" onClick={() => onReorder('front')} data-lumina-tooltip="Bring to front (Ctrl+])" className={iconBtnCls}>
          <ArrowUpToLine className="w-3.5 h-3.5" />
        </button>
        <button type="button" onClick={onDuplicate} data-lumina-tooltip="Duplicate (Ctrl+D)" className={iconBtnCls}>
          <Copy className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onToggleLock}
          data-lumina-tooltip={anyLocked ? 'Unlock (Ctrl+Shift+L)' : 'Lock (Ctrl+Shift+L)'}
          className={`${iconBtnCls} ${
            anyLocked ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300' : ''
          }`}
        >
          {anyLocked ? <LockOpen className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
        </button>
        <button
          type="button"
          disabled={anyLocked}
          onClick={onDelete}
          data-lumina-tooltip="Delete (Del)"
          className="h-6 w-6 rounded-md hover:bg-rose-500/15 text-rose-600 dark:text-rose-400 inline-flex items-center justify-center cursor-pointer disabled:opacity-35 transition-colors"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

/** Precision X / Y / W / H numeric inputs for a single selected element. */
export function DrawPropertiesGeometrySection({
  element,
  inputCls,
  onUpdateGeometry,
}: {
  element: DrawElement;
  inputCls: string;
  onUpdateGeometry: (
    elementId: string,
    patch: Partial<{ x: number; y: number; width: number; height: number; angleDeg: number }>
  ) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-1">
      <label className="relative block">
        <span className="pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2 text-[9px] font-mono text-[var(--text-faint)]">
          X
        </span>
        <input
          type="number"
          value={Math.round(element.x)}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (Number.isFinite(v)) onUpdateGeometry(element.id, { x: v });
          }}
          className={inputCls}
        />
      </label>
      <label className="relative block">
        <span className="pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2 text-[9px] font-mono text-[var(--text-faint)]">
          Y
        </span>
        <input
          type="number"
          value={Math.round(element.y)}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (Number.isFinite(v)) onUpdateGeometry(element.id, { y: v });
          }}
          className={inputCls}
        />
      </label>
      <label className="relative block">
        <span className="pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2 text-[9px] font-mono text-[var(--text-faint)]">
          W
        </span>
        <input
          type="number"
          min={8}
          value={Math.round(element.width)}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (Number.isFinite(v) && v >= 8) onUpdateGeometry(element.id, { width: v });
          }}
          className={inputCls}
        />
      </label>
      <label className="relative block">
        <span className="pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2 text-[9px] font-mono text-[var(--text-faint)]">
          H
        </span>
        <input
          type="number"
          min={8}
          value={Math.round(element.height)}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (Number.isFinite(v) && v >= 8) onUpdateGeometry(element.id, { height: v });
          }}
          className={inputCls}
        />
      </label>
    </div>
  );
}

/** Compact 2-row typography controls (Font family, Size S/M/L/XL, and Text alignment). */
export function DrawPropertiesTypographySection({
  fontFamily,
  fontSize,
  textAlign,
  showTextAlign,
  trackCls,
  onChangeStyle,
}: {
  fontFamily: FontFamilyType;
  fontSize: number;
  textAlign: TextAlignType;
  showTextAlign: boolean;
  trackCls: string;
  onChangeStyle: (patch: Partial<StyleConfig>) => void;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-1">
        <div className={`${trackCls} grid-cols-3 flex-1`}>
          {(['sans', 'hand', 'mono'] as FontFamilyType[]).map((ff) => (
            <MiniSeg
              key={ff}
              active={fontFamily === ff}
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
              active={Math.abs(fontSize - sz) <= 2}
              onClick={() => onChangeStyle({ fontSize: sz })}
              title={`Size ${sz}px`}
            >
              {idx === 0 ? 'S' : idx === 1 ? 'M' : idx === 2 ? 'L' : 'XL'}
            </MiniSeg>
          ))}
        </div>
        {showTextAlign && (
          <div className={`${trackCls} grid-cols-3 shrink-0`}>
            {(['left', 'center', 'right'] as TextAlignType[]).map((al) => (
              <MiniSeg
                key={al}
                active={textAlign === al}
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
  );
}

/** Single-row inline Opacity slider with live preview + commit on release. */
export function DrawPropertiesOpacityRow({
  opacity,
  onChangeStyle,
  onPreviewStyle,
  onCommitPreviewStyle,
}: {
  opacity: number;
  onChangeStyle: (patch: Partial<StyleConfig>) => void;
  onPreviewStyle?: (patch: Partial<StyleConfig>) => void;
  onCommitPreviewStyle?: () => void;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-[9.5px] font-medium text-[var(--text-muted)] shrink-0">Opacity</span>
      <input
        type="range"
        min={10}
        max={100}
        step={5}
        value={opacity}
        onChange={(e) => {
          const val = Number(e.target.value);
          if (onPreviewStyle) onPreviewStyle({ opacity: val });
          else onChangeStyle({ opacity: val });
        }}
        onPointerUp={() => onCommitPreviewStyle?.()}
        onBlur={() => onCommitPreviewStyle?.()}
        aria-label="Opacity"
        className="flex-1 min-w-0 accent-[var(--text-accent)] cursor-pointer h-1"
      />
      <span className="text-[9.5px] font-mono tabular-nums text-[var(--text-muted)] w-6 text-right shrink-0">
        {opacity}%
      </span>
    </div>
  );
}

/** Compact Creative Brush Studio controls (Brush type + Symmetry Mirror) shown only for Draw tool / Ink strokes. */
export function DrawPropertiesBrushStudio({
  brushType,
  symmetryMode,
  showSymmetry,
  onChangeStyle,
}: {
  brushType: BrushType;
  symmetryMode: SymmetryMode;
  showSymmetry: boolean;
  onChangeStyle: (patch: Partial<StyleConfig>) => void;
}) {
  const track =
    'p-0.5 rounded-[7px] bg-[var(--bg-card)] border border-[var(--border-subtle)] grid gap-0.5';
  return (
    <div className="space-y-1.5">
      <div className={`${track} grid-cols-4`}>
        {(
          [
            { id: 'pen', label: 'Pen', tip: 'Smooth Pencil / Ink Pen' },
            { id: 'highlighter', label: 'Marker', tip: 'Translucent Highlighter Marker' },
            { id: 'crayon', label: 'Crayon', tip: 'Textured Coloring Crayon' },
            { id: 'rainbow', label: 'Magic', tip: 'Rainbow Magic Brush' },
          ] as const
        ).map((b) => (
          <MiniSeg
            key={b.id}
            active={brushType === b.id}
            onClick={() => onChangeStyle({ brushType: b.id })}
            title={b.tip}
            className="px-0 text-[9.5px]"
          >
            {b.label}
          </MiniSeg>
        ))}
      </div>
      {showSymmetry && (
        <div className="flex items-center gap-1.5">
          <span
            className="text-[9.5px] font-medium text-[var(--text-muted)] shrink-0"
            data-lumina-tooltip="Mirror drawing copies your stroke across the canvas"
          >
            Mirror
          </span>
          <div className={`${track} grid-cols-3 flex-1`}>
            {(
              [
                { id: 'none', label: 'Off', tip: 'Normal single-stroke drawing' },
                { id: 'horizontal', label: '2×', tip: 'Mirror 2× (draws left & right sides)' },
                { id: 'quad', label: '4×', tip: 'Mirror 4× (draws all 4 corners)' },
              ] as const
            ).map((m) => (
              <MiniSeg
                key={m.id}
                active={symmetryMode === m.id}
                onClick={() => onChangeStyle({ symmetryMode: m.id })}
                title={m.tip}
                className="px-0 text-[9.5px]"
              >
                {m.label}
              </MiniSeg>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
