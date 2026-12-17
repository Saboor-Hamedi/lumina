import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { Pipette } from 'lucide-react';

/**
 * Shared color-picker primitives for Lumina Canvas:
 * - In-memory Recent Colors store (max 7)
 * - Canvas Eyedropper registration bridge
 * - HSV <-> Hex conversion utilities
 * - Lightweight 2D Saturation/Value pad + Hue slider (`DrawColorPad`)
 */

const MAX_RECENT_COLORS = 7;
let recentColorsStore: string[] = [];
const recentColorListeners = new Set<() => void>();

function normalizeHex6(raw: string): string | null {
  const clean = raw.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return `#${clean
      .split('')
      .map((c) => c + c)
      .join('')
      .toLowerCase()}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return `#${clean.toLowerCase()}`;
  }
  return null;
}

/** Record a non-transparent hex color into the shared in-memory Recent Colors strip (max 7). */
export function recordRecentColor(hex: string): string[] {
  const normalized = normalizeHex6(hex);
  if (!normalized) return recentColorsStore;
  const next = [normalized, ...recentColorsStore.filter((c) => c !== normalized)].slice(
    0,
    MAX_RECENT_COLORS
  );
  if (
    next.length === recentColorsStore.length &&
    next.every((c, idx) => c === recentColorsStore[idx])
  ) {
    return recentColorsStore;
  }
  recentColorsStore = next;
  recentColorListeners.forEach((fn) => fn());
  return recentColorsStore;
}

export function getRecentColors(): string[] {
  return recentColorsStore;
}

export function clearRecentColorsForTest(): void {
  recentColorsStore = [];
  recentColorListeners.forEach((fn) => fn());
}

type CanvasEyedropperLauncher = (onPick: (hex: string) => void) => void;
let registeredEyedropperLauncher: CanvasEyedropperLauncher | null = null;
const eyedropperAvailabilityListeners = new Set<() => void>();

/** Register the workspace canvas pixel-sampler so every DrawColorPicker gets 1-click Eyedropper. */
export function registerCanvasEyedropperHandler(handler: CanvasEyedropperLauncher | null): void {
  registeredEyedropperLauncher = handler;
  eyedropperAvailabilityListeners.forEach((fn) => fn());
}

export function getRegisteredEyedropperLauncher(): CanvasEyedropperLauncher | null {
  return registeredEyedropperLauncher;
}

export function useRecentColors(): string[] {
  const [colors, setColors] = useState<string[]>(() => recentColorsStore);
  useEffect(() => {
    const sync = () => setColors(recentColorsStore);
    recentColorListeners.add(sync);
    sync();
    return () => {
      recentColorListeners.delete(sync);
    };
  }, []);
  return colors;
}

export function useHasEyedropper(): boolean {
  const [available, setAvailable] = useState<boolean>(
    () =>
      registeredEyedropperLauncher !== null ||
      (typeof window !== 'undefined' && 'EyeDropper' in window)
  );
  useEffect(() => {
    const sync = () =>
      setAvailable(
        registeredEyedropperLauncher !== null ||
          (typeof window !== 'undefined' && 'EyeDropper' in window)
      );
    eyedropperAvailabilityListeners.add(sync);
    sync();
    return () => {
      eyedropperAvailabilityListeners.delete(sync);
    };
  }, []);
  return available;
}

interface HsvColor {
  h: number; // 0..360
  s: number; // 0..1
  v: number; // 0..1
}

function clamp01(n: number): number {
  return n < 0 ? 0 : n > 1 ? 1 : n;
}

export function hexToHsv(hex: string): HsvColor {
  const clean = hex.trim().replace(/^#/, '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) {
    return { h: 217, s: 0.84, v: 0.92 };
  }
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;

  let h = 0;
  if (d > 1e-6) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }
  const s = max <= 1e-6 ? 0 : d / max;
  return { h, s, v: max };
}

export function hsvToHex(h: number, s: number, v: number): string {
  const hh = ((h % 360) + 360) % 360;
  const ss = clamp01(s);
  const vv = clamp01(v);
  const c = vv * ss;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = vv - c;

  let r = 0;
  let g = 0;
  let b = 0;
  if (hh < 60) {
    r = c;
    g = x;
  } else if (hh < 120) {
    r = x;
    g = c;
  } else if (hh < 180) {
    g = c;
    b = x;
  } else if (hh < 240) {
    g = x;
    b = c;
  } else if (hh < 300) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }

  const toHex = (ch: number) =>
    Math.round(clamp01(ch + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

const HUE_LINEAR =
  'linear-gradient(to right, #ff0000 0%, #ffff00 17%, #00ff00 33%, #00ffff 50%, #0000ff 67%, #ff00ff 83%, #ff0000 100%)';

interface DrawColorPadProps {
  value: string;
  onChange: (hex: string) => void;
  onCommitHex?: (hex: string) => void;
  onPickEyedropper?: () => void;
}

/**
 * Ultra-lightweight pure-visual 2D Saturation/Value pad + Hue slider (+ optional Eyedropper).
 * Zero native OS dialog, zero number inputs, rAF-throttled 60fps dragging.
 */
export const DrawColorPad = memo(function DrawColorPad({
  value,
  onChange,
  onCommitHex,
  onPickEyedropper,
}: DrawColorPadProps) {
  const [hsv, setHsv] = useState<HsvColor>(() =>
    value && value.startsWith('#') ? hexToHsv(value) : { h: 217, s: 0.84, v: 0.92 }
  );
  const draggingRef = useRef<'sv' | 'hue' | null>(null);
  const hsvRef = useRef(hsv);
  hsvRef.current = hsv;
  const padRef = useRef<HTMLDivElement>(null);
  const hueRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);
  const pendingHexRef = useRef<string | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (draggingRef.current) return;
    if (!value || !value.startsWith('#')) return;
    const parsed = hexToHsv(value);
    setHsv((prev) => (parsed.s < 0.01 ? { h: prev.h, s: parsed.s, v: parsed.v } : parsed));
  }, [value]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const emitHex = useCallback((hex: string) => {
    pendingHexRef.current = hex;
    if (rafRef.current === null) {
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        if (pendingHexRef.current) {
          onChangeRef.current(pendingHexRef.current);
          pendingHexRef.current = null;
        }
      });
    }
  }, []);

  const updateSvFromClient = useCallback(
    (clientX: number, clientY: number) => {
      const el = padRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const s = clamp01((clientX - rect.left) / Math.max(1, rect.width));
      const v = clamp01(1 - (clientY - rect.top) / Math.max(1, rect.height));
      const next: HsvColor = { h: hsvRef.current.h, s, v };
      hsvRef.current = next;
      setHsv(next);
      emitHex(hsvToHex(next.h, next.s, next.v));
    },
    [emitHex]
  );

  const updateHueFromClient = useCallback(
    (clientX: number) => {
      const el = hueRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const ratio = clamp01((clientX - rect.left) / Math.max(1, rect.width));
      const h = ratio * 360;
      const s = hsvRef.current.s < 0.02 && hsvRef.current.v > 0.95 ? 0.78 : hsvRef.current.s;
      const v = hsvRef.current.v < 0.02 ? 0.85 : hsvRef.current.v;
      const next: HsvColor = { h, s, v };
      hsvRef.current = next;
      setHsv(next);
      emitHex(hsvToHex(next.h, next.s, next.v));
    },
    [emitHex]
  );

  const pureHueHex = hsvToHex(hsv.h, 1, 1);
  const currentHex = hsvToHex(hsv.h, hsv.s, hsv.v);

  return (
    <div className="space-y-2 select-none">
      {/* 2D Saturation / Brightness Gradient Pad */}
      <div
        ref={padRef}
        role="slider"
        aria-label="Color saturation and brightness"
        aria-valuetext={currentHex}
        tabIndex={0}
        onPointerDown={(e) => {
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          draggingRef.current = 'sv';
          updateSvFromClient(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (draggingRef.current !== 'sv') return;
          updateSvFromClient(e.clientX, e.clientY);
        }}
        onPointerUp={(e) => {
          if (draggingRef.current === 'sv') {
            draggingRef.current = null;
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId);
            }
            onCommitHex?.(hsvToHex(hsvRef.current.h, hsvRef.current.s, hsvRef.current.v));
          }
        }}
        onPointerCancel={() => {
          draggingRef.current = null;
        }}
        style={{
          backgroundColor: pureHueHex,
          backgroundImage:
            'linear-gradient(to top, #000000, transparent), linear-gradient(to right, #ffffff, transparent)',
        }}
        className="relative w-full h-[94px] rounded-lg overflow-hidden cursor-crosshair ring-1 ring-inset ring-[var(--border-subtle)] touch-none"
      >
        <span
          style={{
            left: `${hsv.s * 100}%`,
            top: `${(1 - hsv.v) * 100}%`,
            backgroundColor: currentHex,
          }}
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full border-2 border-white shadow-[0_1px_4px_rgba(0,0,0,0.45)]"
        />
      </div>

      {/* Slim Rainbow Hue Strip + 1-click Canvas Eyedropper */}
      <div className="flex items-center gap-2">
        {onPickEyedropper && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onPickEyedropper();
            }}
            data-lumina-tooltip="Pick color from canvas"
            aria-label="Pick color from canvas"
            className="w-6 h-6 rounded-md shrink-0 flex items-center justify-center bg-[var(--bg-card)] text-[var(--text-muted)] hover:bg-[var(--bg-active)] hover:text-[var(--text-accent)] transition-colors cursor-pointer"
          >
            <Pipette className="w-3.5 h-3.5" />
          </button>
        )}
        <div
          ref={hueRef}
          role="slider"
          aria-label="Color hue"
          aria-valuemin={0}
          aria-valuemax={360}
          aria-valuenow={Math.round(hsv.h)}
          tabIndex={0}
          onPointerDown={(e) => {
            e.stopPropagation();
            e.currentTarget.setPointerCapture(e.pointerId);
            draggingRef.current = 'hue';
            updateHueFromClient(e.clientX);
          }}
          onPointerMove={(e) => {
            if (draggingRef.current !== 'hue') return;
            updateHueFromClient(e.clientX);
          }}
          onPointerUp={(e) => {
            if (draggingRef.current === 'hue') {
              draggingRef.current = null;
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
              onCommitHex?.(hsvToHex(hsvRef.current.h, hsvRef.current.s, hsvRef.current.v));
            }
          }}
          onPointerCancel={() => {
            draggingRef.current = null;
          }}
          style={{ background: HUE_LINEAR }}
          className="relative flex-1 h-3 rounded-full cursor-pointer ring-1 ring-inset ring-[var(--border-subtle)] touch-none"
        >
          <span
            style={{
              left: `${(hsv.h / 360) * 100}%`,
              backgroundColor: pureHueHex,
            }}
            className="pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full border-2 border-white shadow-[0_1px_3px_rgba(0,0,0,0.45)]"
          />
        </div>
      </div>
    </div>
  );
});
