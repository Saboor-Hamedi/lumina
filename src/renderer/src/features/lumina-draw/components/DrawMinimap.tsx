import React, { memo, useCallback, useEffect, useRef } from 'react';
import { RESEARCH_CARD_META, resolveBgForTheme, resolveStrokeForTheme } from '../constants/defaults';
import { getElementBounds, getSelectionBounds } from '../geometry/math';
import type { Camera, DrawElement } from '../types/draw';

interface DrawMinimapProps {
  elements: DrawElement[];
  camera: Camera;
  viewportWidth: number;
  viewportHeight: number;
  isDark: boolean;
  isInteracting?: boolean;
  onNavigateToScene: (sceneX: number, sceneY: number) => void;
}

// 144px canvas + 12px (p-1.5) + 2px border = 158px exact match with the bottom-right dock beneath it
const MAP_W = 144;
const MAP_H = 92;
const MAP_PAD = 10;

export const DrawMinimap = memo(function DrawMinimap({
  elements,
  camera,
  viewportWidth,
  viewportHeight,
  isDark,
  isInteracting = false,
  onNavigateToScene,
}: DrawMinimapProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const draggingRef = useRef(false);
  const transformRef = useRef({ minX: 0, minY: 0, scale: 1, offsetX: 0, offsetY: 0 });

  useEffect(() => {
    if (isInteracting) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(MAP_W * dpr);
    canvas.height = Math.floor(MAP_H * dpr);
    ctx.save();
    ctx.scale(dpr, dpr);

    ctx.clearRect(0, 0, MAP_W, MAP_H);

    // Combine content bounds + current viewport bounds so viewport rect is always visible
    const viewLeft = -camera.x / camera.zoom;
    const viewTop = -camera.y / camera.zoom;
    const viewW = viewportWidth / camera.zoom;
    const viewH = viewportHeight / camera.zoom;

    const content = getSelectionBounds(elements);
    let minX = viewLeft;
    let minY = viewTop;
    let maxX = viewLeft + viewW;
    let maxY = viewTop + viewH;

    if (content) {
      minX = Math.min(minX, content.x - 40);
      minY = Math.min(minY, content.y - 40);
      maxX = Math.max(maxX, content.x + content.width + 40);
      maxY = Math.max(maxY, content.y + content.height + 40);
    }

    const spanW = Math.max(100, maxX - minX);
    const spanH = Math.max(100, maxY - minY);
    const scale = Math.min((MAP_W - MAP_PAD * 2) / spanW, (MAP_H - MAP_PAD * 2) / spanH);
    const offsetX = (MAP_W - spanW * scale) / 2;
    const offsetY = (MAP_H - spanH * scale) / 2;

    transformRef.current = { minX, minY, scale, offsetX, offsetY };

    const toMiniX = (sx: number) => offsetX + (sx - minX) * scale;
    const toMiniY = (sy: number) => offsetY + (sy - minY) * scale;

    for (const el of elements) {
      const b = getElementBounds(el);
      const x = toMiniX(b.x);
      const y = toMiniY(b.y);
      const w = Math.max(2, b.width * scale);
      const h = Math.max(2, b.height * scale);

      if (el.type === 'frame') {
        ctx.strokeStyle = isDark ? 'rgba(96, 165, 250, 0.45)' : 'rgba(37, 99, 235, 0.4)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x, y, w, h);
        continue;
      }

      if (el.type === 'arrow' || el.type === 'line') {
        const pts = el.points ?? [];
        if (pts.length >= 2) {
          ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.55)' : 'rgba(71, 85, 105, 0.5)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          pts.forEach((pt, idx) => {
            const mx = toMiniX(el.x + pt.x);
            const my = toMiniY(el.y + pt.y);
            if (idx === 0) ctx.moveTo(mx, my);
            else ctx.lineTo(mx, my);
          });
          ctx.stroke();
        }
        continue;
      }

      if (el.type === 'card') {
        const meta = RESEARCH_CARD_META[el.cardKind ?? 'paper'];
        ctx.fillStyle = isDark ? meta.accentDark : meta.accentLight;
        ctx.globalAlpha = 0.72;
        ctx.fillRect(x, y, w, h);
        ctx.globalAlpha = 1;
        continue;
      }

      const bg = resolveBgForTheme(el.backgroundColor, isDark);
      const stroke = resolveStrokeForTheme(el.strokeColor, isDark);
      ctx.fillStyle = bg !== 'transparent' ? bg : stroke;
      ctx.globalAlpha = bg !== 'transparent' ? 0.85 : 0.45;
      ctx.fillRect(x, y, w, h);
      ctx.globalAlpha = 1;
    }

    // Current viewport box
    const vx = toMiniX(viewLeft);
    const vy = toMiniY(viewTop);
    const vw = Math.max(8, viewW * scale);
    const vh = Math.max(8, viewH * scale);
    ctx.fillStyle = isDark ? 'rgba(96, 165, 250, 0.14)' : 'rgba(37, 99, 235, 0.1)';
    ctx.strokeStyle = isDark ? '#60a5fa' : '#2563eb';
    ctx.lineWidth = 1.25;
    ctx.fillRect(vx, vy, vw, vh);
    ctx.strokeRect(vx, vy, vw, vh);

    ctx.restore();
  }, [camera, elements, isDark, isInteracting, viewportHeight, viewportWidth]);

  const navigateFromClient = useCallback(
    (clientX: number, clientY: number) => {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return;
      const mx = clientX - rect.left;
      const my = clientY - rect.top;
      const { minX, minY, scale, offsetX, offsetY } = transformRef.current;
      const sx = minX + (mx - offsetX) / Math.max(1e-5, scale);
      const sy = minY + (my - offsetY) / Math.max(1e-5, scale);
      onNavigateToScene(sx, sy);
    },
    [onNavigateToScene]
  );

  return (
    <div
      className="pointer-events-auto w-[158px] box-border rounded-xl bg-[var(--bg-panel)] border border-[var(--border-main)] shadow-[0_8px_24px_-8px_rgba(15,23,42,0.18)] dark:shadow-[0_10px_28px_-8px_rgba(0,0,0,0.55)] backdrop-blur-md p-1.5 select-none"
      aria-label="Canvas minimap"
    >
      <canvas
        ref={canvasRef}
        style={{ width: MAP_W, height: MAP_H }}
        onPointerDown={(e) => {
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          draggingRef.current = true;
          navigateFromClient(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return;
          e.stopPropagation();
          navigateFromClient(e.clientX, e.clientY);
        }}
        onPointerUp={(e) => {
          draggingRef.current = false;
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        }}
        className="block rounded-lg cursor-crosshair bg-[var(--bg-editor)]"
      />
    </div>
  );
});
