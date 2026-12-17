import type React from 'react';
import { useCallback, useEffect, useState } from 'react';
import { getCanvasHostRect } from '../geometry/math';
import { registerCanvasEyedropperHandler } from './DrawColorPicker';

/**
 * Live 1-click Canvas Eyedropper hook + overlay.
 * Registers with `DrawColorPicker` so any stroke/fill picker on the toolbar or
 * inspector can sample exact pixel colors from the active canvas surface.
 */

export interface EyedropperState {
  callback: (hex: string) => void;
  hoverHex: string | null;
  clientX: number;
  clientY: number;
}

export function useCanvasEyedropper(canvasRef: React.RefObject<HTMLCanvasElement | null>) {
  const [eyedropperState, setEyedropperState] = useState<EyedropperState | null>(null);

  useEffect(() => {
    registerCanvasEyedropperHandler((cb) => {
      setEyedropperState({ callback: cb, hoverHex: null, clientX: -1, clientY: -1 });
    });
    return () => registerCanvasEyedropperHandler(null);
  }, []);

  useEffect(() => {
    if (!eyedropperState) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setEyedropperState(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [eyedropperState]);

  const sampleCanvasPixelHex = useCallback(
    (clientX: number, clientY: number): string | null => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const px = Math.floor((clientX - rect.left) * dpr);
      const py = Math.floor((clientY - rect.top) * dpr);
      if (px < 0 || py < 0 || px >= canvas.width || py >= canvas.height) return null;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      try {
        const [r, g, b] = ctx.getImageData(px, py, 1, 1).data;
        const toHex = (n: number) => n.toString(16).padStart(2, '0');
        return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
      } catch {
        return null;
      }
    },
    [canvasRef]
  );

  return { eyedropperState, setEyedropperState, sampleCanvasPixelHex };
}

export function DrawEyedropperOverlay({
  state,
  setState,
  samplePixelHex,
}: {
  state: EyedropperState | null;
  setState: React.Dispatch<React.SetStateAction<EyedropperState | null>>;
  samplePixelHex: (clientX: number, clientY: number) => string | null;
}) {
  if (!state) return null;
  return (
    <div
      onPointerMove={(e) => {
        const hex = samplePixelHex(e.clientX, e.clientY);
        setState((prev) =>
          prev ? { ...prev, hoverHex: hex, clientX: e.clientX, clientY: e.clientY } : null
        );
      }}
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.button === 2) {
          setState(null);
          return;
        }
        const hex = samplePixelHex(e.clientX, e.clientY) ?? state.hoverHex;
        const cb = state.callback;
        setState(null);
        if (hex) cb(hex);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        setState(null);
      }}
      style={{ cursor: 'crosshair' }}
      className="absolute inset-0 z-50 bg-transparent"
    >
      {state.hoverHex && state.clientX >= 0 && (() => {
        const host = getCanvasHostRect();
        const left = Math.max(host.left + 8, Math.min(host.right - 52, state.clientX + 16));
        const top = Math.max(host.top + 8, Math.min(host.bottom - 40, state.clientY - 46));
        return (
          <div
            style={{ position: 'fixed', left, top }}
            className="pointer-events-none flex items-center gap-1.5 px-2 py-1 rounded-full bg-[var(--bg-panel)] border border-[var(--border-main)] shadow-lg backdrop-blur-md"
          >
            <span
              className="w-5 h-5 rounded-full border-2 border-white shadow-sm"
              style={{ backgroundColor: state.hoverHex }}
            />
          </div>
        );
      })()}
    </div>
  );
}
