import React, { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { PaintBucket } from 'lucide-react';
import {
  FILL_SWATCHES,
  resolveBgForTheme,
  resolveStrokeForTheme,
  STROKE_SWATCHES,
} from '../constants/defaults';
import { getCanvasHostRect } from '../geometry/math';
import type { FillStyle } from '../types/draw';
import {
  DrawColorPad,
  getRegisteredEyedropperLauncher,
  useHasEyedropper,
} from './DrawColorPad';

// Re-export shared color store & HSV utilities so existing imports stay stable
export {
  clearRecentColorsForTest,
  DrawColorPad,
  getRecentColors,
  hexToHsv,
  hsvToHex,
  recordRecentColor,
  registerCanvasEyedropperHandler,
} from './DrawColorPad';

const CHECKER_BG =
  'repeating-conic-gradient(rgba(148,163,184,0.45) 0% 25%, transparent 0% 50%) 50% / 7px 7px';

const FILL_STYLE_OPTIONS: Array<{ value: FillStyle; label: string }> = [
  { value: 'solid', label: 'Solid' },
  { value: 'tint', label: 'Glass' },
  { value: 'hachure', label: 'Hatch' },
  { value: 'cross-hatch', label: 'Cross' },
];

type PalettePresetId = 'default' | 'crayons' | 'pastel' | 'neon' | 'ocean';

const CURATED_PALETTE_PRESETS: Array<{
  id: PalettePresetId;
  label: string;
  colors: DrawColorSwatch[];
}> = [
  { id: 'default', label: 'Std', colors: [] },
  {
    id: 'crayons',
    label: 'Crayons',
    colors: [
      { value: '#ef4444', label: 'Cherry Red', kind: 'solid' },
      { value: '#f97316', label: 'Tangerine', kind: 'solid' },
      { value: '#facc15', label: 'Sunshine', kind: 'solid' },
      { value: '#22c55e', label: 'Grass Green', kind: 'solid' },
      { value: '#3b82f6', label: 'Sky Crayon', kind: 'solid' },
      { value: '#a855f7', label: 'Grape', kind: 'solid' },
      { value: '#ec4899', label: 'Bubblegum', kind: 'solid' },
    ],
  },
  {
    id: 'pastel',
    label: 'Pastel',
    colors: [
      { value: '#fecdd3', label: 'Blush', kind: 'solid' },
      { value: '#fed7aa', label: 'Peach', kind: 'solid' },
      { value: '#fef08a', label: 'Butter', kind: 'solid' },
      { value: '#bbf7d0', label: 'Mint', kind: 'solid' },
      { value: '#bfdbfe', label: 'Baby Blue', kind: 'solid' },
      { value: '#ddd6fe', label: 'Lavender', kind: 'solid' },
      { value: '#fbcfe8', label: 'Cotton Candy', kind: 'solid' },
    ],
  },
  {
    id: 'neon',
    label: 'Neon',
    colors: [
      { value: '#ff2a85', label: 'Hot Pink', kind: 'solid' },
      { value: '#ff6b00', label: 'Laser Orange', kind: 'solid' },
      { value: '#eaff00', label: 'Electric Lime', kind: 'solid' },
      { value: '#00f59b', label: 'Cyber Mint', kind: 'solid' },
      { value: '#00d4ff', label: 'Hyper Cyan', kind: 'solid' },
      { value: '#8b5cf6', label: 'Ultraviolet', kind: 'solid' },
      { value: '#ffffff', label: 'Pure White', kind: 'solid' },
    ],
  },
  {
    id: 'ocean',
    label: 'Ocean',
    colors: [
      { value: '#0f172a', label: 'Abyss', kind: 'solid' },
      { value: '#1e3a8a', label: 'Deep Sea', kind: 'solid' },
      { value: '#0284c7', label: 'Lagoon', kind: 'solid' },
      { value: '#06b6d4', label: 'Surf', kind: 'solid' },
      { value: '#14b8a6', label: 'Coral Reef', kind: 'solid' },
      { value: '#fb7185', label: 'Sea Coral', kind: 'solid' },
      { value: '#fde68a', label: 'Warm Sand', kind: 'solid' },
    ],
  },
];

export interface DrawColorSwatch {
  value: string;
  label: string;
  kind?: 'clear' | 'tint' | 'solid';
}

export interface DrawColorPickerProps {
  mode: 'stroke' | 'fill';
  value: string;
  onChange: (color: string, meta?: { kind?: 'clear' | 'tint' | 'solid' | 'custom' }) => void;
  /** Optional live preview callback while dragging the 2D color pad (avoids undo spam). */
  onPreview?: (color: string, meta?: { kind?: 'clear' | 'tint' | 'solid' | 'custom' }) => void;
  /** Optional commit callback when finishing a 2D color pad drag. */
  onCommitPreview?: () => void;
  isDark?: boolean;
  label?: string;
  tooltip?: string;
  variant?: 'field' | 'icon' | 'dot';
  swatches?: DrawColorSwatch[];
  fillStyle?: FillStyle;
  showFillStyles?: boolean;
  onChangeFillStyle?: (style: FillStyle) => void;
  closeTriggerKey?: string;
  disabled?: boolean;
  className?: string;
}

/**
 * Standalone, lightweight, pure-visual color picker shared across Lumina Canvas
 * (Toolbar, Properties Inspector, and Selection Bar).
 * Opens a viewport-clamped portal popover with quick swatches + Recent strip +
 * 2D HSV pad + hue strip + 1-click Eyedropper, styled with live Lumina CSS variables.
 */
export const DrawColorPicker = memo(function DrawColorPicker({
  mode,
  value,
  onChange,
  onPreview,
  onCommitPreview,
  isDark = false,
  label,
  tooltip,
  variant = 'icon',
  swatches,
  fillStyle = 'solid',
  showFillStyles = false,
  onChangeFillStyle,
  closeTriggerKey,
  disabled = false,
  className = '',
}: DrawColorPickerProps) {
  const [open, setOpen] = useState(false);
  const [activePreset, setActivePreset] = useState<PalettePresetId>('default');
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; flipUp: boolean } | null>(null);
  const hasEyedropper = useHasEyedropper();

  const defaultPalette: DrawColorSwatch[] = swatches ?? (mode === 'fill' ? FILL_SWATCHES : STROKE_SWATCHES);
  const presetEntry = CURATED_PALETTE_PRESETS.find((p) => p.id === activePreset);
  const palette: DrawColorSwatch[] =
    activePreset === 'default' || !presetEntry
      ? defaultPalette
      : mode === 'fill'
        ? [{ value: 'transparent', label: 'No Fill (Transparent)', kind: 'clear' }, ...presetEntry.colors.slice(0, 6)]
        : presetEntry.colors;
  const isTransparent = !value || value === 'transparent';
  const displayColor = isTransparent
    ? 'transparent'
    : mode === 'fill'
      ? resolveBgForTheme(value, isDark)
      : resolveStrokeForTheme(value, isDark);

  const effectiveLabel = label ?? (mode === 'fill' ? 'Fill' : 'Stroke');
  const effectiveTooltip = tooltip ?? `${effectiveLabel} color`;

  const handleLaunchEyedropper = useCallback(() => {
    setOpen(false);
    const applySampled = (hex: string) => {
      onChange(hex, { kind: 'custom' });
    };
    const launcher = getRegisteredEyedropperLauncher();
    if (launcher) {
      launcher(applySampled);
      return;
    }
    const WinEyeDropper = (
      window as unknown as { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } }
    ).EyeDropper;
    if (WinEyeDropper) {
      void new WinEyeDropper()
        .open()
        .then((res) => {
          if (res?.sRGBHex) applySampled(res.sRGBHex);
        })
        .catch(() => {});
    }
  }, [onChange]);

  useEffect(() => {
    setOpen(false);
  }, [closeTriggerKey]);

  useLayoutEffect(() => {
    if (!open || !btnRef.current) {
      setPos(null);
      return;
    }
    const update = () => {
      const btn = btnRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const host = getCanvasHostRect(btn);
      const margin = 8;
      const popW = Math.min(208, Math.max(176, host.width - margin * 2));
      const hasFillBar =
        mode === 'fill' && showFillStyles && !isTransparent && Boolean(onChangeFillStyle);
      const swatchRows = Math.ceil(palette.length / 7);
      const popH = 152 + swatchRows * 28 + (hasFillBar ? 34 : 0);
      const minLeft = host.left + margin;
      const maxLeft = Math.max(minLeft, host.right - popW - margin);
      const left = Math.max(minLeft, Math.min(maxLeft, rect.left + rect.width / 2 - popW / 2));
      const spaceBelow = host.bottom - rect.bottom;
      const spaceAbove = rect.top - host.top;
      const flipUp = spaceBelow < popH + margin && spaceAbove > spaceBelow;
      const top = flipUp
        ? Math.max(host.top + margin + popH, rect.top - 8)
        : Math.min(host.bottom - margin - popH, rect.bottom + 8);
      setPos({
        left,
        top: Math.max(host.top + margin, top),
        flipUp: flipUp && rect.top - 8 - popH >= host.top + margin,
      });
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open, mode, palette.length, showFillStyles, isTransparent, onChangeFillStyle]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || popRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const handleToggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (disabled) return;
    setOpen((v) => !v);
  };

  const swatchPreviewStyle: React.CSSProperties =
    displayColor === 'transparent' ? { background: CHECKER_BG } : { backgroundColor: displayColor };

  return (
    <>
      {variant === 'field' ? (
        <button
          ref={btnRef}
          type="button"
          disabled={disabled}
          onClick={handleToggle}
          onPointerDown={(e) => e.stopPropagation()}
          data-lumina-tooltip={effectiveTooltip}
          aria-label={effectiveTooltip}
          aria-expanded={open}
          className={`flex-1 min-w-0 h-7 px-2 rounded-lg border flex items-center gap-1.5 text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-40 ${
            open
              ? 'border-[var(--text-accent)] bg-[var(--bg-active)] text-[var(--text-main)]'
              : 'border-[var(--border-subtle)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] text-[var(--text-main)]'
          } ${className}`}
        >
          {mode === 'stroke' ? (
            <span
              className="w-3.5 h-3.5 rounded-full shrink-0 border-[2.5px] bg-transparent shadow-2xs"
              style={{ borderColor: displayColor === 'transparent' ? 'var(--text-muted)' : displayColor }}
            />
          ) : (
            <span
              className="w-3.5 h-3.5 rounded-[4px] shrink-0 border border-[var(--border-main)]"
              style={swatchPreviewStyle}
            />
          )}
          <span className="truncate">{effectiveLabel}</span>
        </button>
      ) : variant === 'dot' ? (
        <button
          ref={btnRef}
          type="button"
          disabled={disabled}
          onClick={handleToggle}
          onPointerDown={(e) => e.stopPropagation()}
          data-lumina-tooltip={effectiveTooltip}
          aria-label={effectiveTooltip}
          aria-expanded={open}
          className={`w-3.5 h-3.5 rounded-full shrink-0 border transition-transform cursor-pointer disabled:opacity-40 ${
            open
              ? 'ring-2 ring-[var(--text-accent)] ring-offset-1 ring-offset-[var(--bg-panel)] scale-110 border-white/60'
              : 'border-[var(--border-main)] hover:scale-110'
          } ${className}`}
          style={swatchPreviewStyle}
        />
      ) : (
        <button
          ref={btnRef}
          type="button"
          disabled={disabled}
          onClick={handleToggle}
          onPointerDown={(e) => e.stopPropagation()}
          data-lumina-tooltip={effectiveTooltip}
          aria-label={effectiveTooltip}
          aria-expanded={open}
          className={`h-8 px-1.5 rounded-lg shrink-0 flex items-center justify-center gap-1 transition-all duration-100 active:scale-[0.94] cursor-pointer disabled:opacity-40 ${
            open
              ? 'bg-[var(--bg-active)] text-[var(--text-accent)]'
              : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)]'
          } ${className}`}
        >
          {mode === 'fill' ? (
            <>
              <PaintBucket className="w-3.5 h-3.5 shrink-0" />
              <span
                className="w-3.5 h-3.5 rounded-[4px] border border-[var(--border-main)] shrink-0"
                style={swatchPreviewStyle}
              />
            </>
          ) : (
            <span
              className="w-4 h-4 rounded-full border-[2.5px] shrink-0 shadow-2xs ring-1 ring-[var(--border-subtle)]"
              style={{
                borderColor: displayColor === 'transparent' ? 'var(--text-muted)' : displayColor,
                backgroundColor:
                  displayColor === 'transparent' ? 'transparent' : `${displayColor}22`,
              }}
            />
          )}
        </button>
      )}

      {open &&
        pos &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popRef}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              left: `${Math.round(pos.left)}px`,
              top: `${Math.round(pos.top)}px`,
              transform: pos.flipUp ? 'translateY(-100%)' : undefined,
              width: 208,
            }}
            className="z-[10000] rounded-xl bg-[var(--bg-panel)] border border-[var(--border-main)] shadow-[0_14px_34px_-6px_rgba(0,0,0,0.45)] backdrop-blur-xl p-2.5 space-y-2.5 select-none"
          >
            {/* 1-Click Color Palette Presets */}
            <div className="grid grid-cols-5 gap-0.5 p-0.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)]">
              {CURATED_PALETTE_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setActivePreset(p.id)}
                  className={`h-5 rounded-md text-[9.5px] font-medium cursor-pointer transition-colors ${
                    activePreset === p.id
                      ? 'bg-[var(--text-accent)] text-white shadow-2xs'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {/* Quick Curated Swatches */}
            <div className="grid grid-cols-7 gap-1.5">
              {palette.map((swatch) => {
                const isSelected = value.toLowerCase() === swatch.value.toLowerCase();
                const swDisplay =
                  swatch.value === 'transparent'
                    ? 'transparent'
                    : mode === 'stroke'
                      ? resolveStrokeForTheme(swatch.value, isDark)
                      : swatch.value;
                return (
                  <button
                    key={swatch.value}
                    type="button"
                    onClick={() => {
                      onChange(swatch.value, { kind: swatch.kind });
                    }}
                    data-lumina-tooltip={swatch.label}
                    aria-label={`${effectiveLabel}: ${swatch.label}`}
                    className={`w-[22px] h-[22px] rounded-md border cursor-pointer transition-transform ${
                      isSelected
                        ? 'ring-2 ring-[var(--text-accent)] ring-offset-1 ring-offset-[var(--bg-panel)] scale-105 border-transparent'
                        : 'border-[var(--border-subtle)] hover:scale-105'
                    }`}
                    style={
                      swDisplay === 'transparent'
                        ? { background: CHECKER_BG }
                        : { backgroundColor: swDisplay }
                    }
                  />
                );
              })}
            </div>

            {/* Lightweight Visual 2D Color Pad + Hue Strip + Eyedropper */}
            <DrawColorPad
              value={value.startsWith('#') ? value : mode === 'fill' ? '#2563eb' : '#181b20'}
              onChange={(hex) => {
                if (onPreview) onPreview(hex, { kind: 'custom' });
                else onChange(hex, { kind: 'custom' });
              }}
              onCommitHex={(hex) => {
                if (onCommitPreview) onCommitPreview();
                else onChange(hex, { kind: 'custom' });
              }}
              onPickEyedropper={hasEyedropper ? handleLaunchEyedropper : undefined}
            />

            {/* Optional Fill Style Toggle Bar (Solid / Glass / Hatch / Cross) */}
            {mode === 'fill' && showFillStyles && !isTransparent && onChangeFillStyle && (
              <div className="pt-1 border-t border-[var(--border-subtle)]">
                <div className="p-0.5 rounded-[7px] bg-[var(--bg-card)] grid grid-cols-4 gap-0.5">
                  {FILL_STYLE_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => onChangeFillStyle(opt.value)}
                      className={`h-[22px] rounded-[5px] text-[10px] font-medium transition-colors cursor-pointer ${
                        fillStyle === opt.value
                          ? 'bg-[var(--text-accent)] text-white shadow-2xs'
                          : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-main)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>,
          document.body
        )}
    </>
  );
});
