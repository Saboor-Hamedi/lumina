import { useCallback, useEffect, useRef, useState } from 'react';
import { MAX_ZOOM, MIN_ZOOM } from '../constants/defaults';
import { clamp, getSelectionBounds } from '../geometry/math';
import type { Bounds, Camera, DrawElement, Point } from '../types/draw';

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function useCanvasViewport() {
  const [camera, setCameraState] = useState<Camera>({ x: 0, y: 0, zoom: 1 });
  const cameraRef = useRef<Camera>(camera);
  cameraRef.current = camera;

  const animRafRef = useRef<number | null>(null);

  const cancelCameraAnimation = useCallback(() => {
    if (animRafRef.current !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(animRafRef.current);
      animRafRef.current = null;
    }
  }, []);

  useEffect(() => () => cancelCameraAnimation(), [cancelCameraAnimation]);

  const setCamera: React.Dispatch<React.SetStateAction<Camera>> = useCallback(
    (action) => {
      cancelCameraAnimation();
      setCameraState(action);
    },
    [cancelCameraAnimation]
  );

  /**
   * Smooth cubic ease-out camera transition (`1 - (1 - t)^3`).
   * Respects `prefers-reduced-motion: reduce` and cancels immediately on manual pan/zoom.
   */
  const animateCameraTo = useCallback(
    (targetCam: Camera, durationMs = 200) => {
      cancelCameraAnimation();
      const clampedTarget: Camera = {
        x: targetCam.x,
        y: targetCam.y,
        zoom: clamp(targetCam.zoom, MIN_ZOOM, MAX_ZOOM),
      };
      if (durationMs <= 0 || prefersReducedMotion() || typeof window === 'undefined') {
        setCameraState(clampedTarget);
        return;
      }

      const startCam = { ...cameraRef.current };
      const startTime = performance.now();

      const step = (now: number) => {
        const t = Math.min(1, (now - startTime) / durationMs);
        const ease = 1 - Math.pow(1 - t, 3);
        const next: Camera = {
          x: startCam.x + (clampedTarget.x - startCam.x) * ease,
          y: startCam.y + (clampedTarget.y - startCam.y) * ease,
          zoom: startCam.zoom + (clampedTarget.zoom - startCam.zoom) * ease,
        };
        setCameraState(next);
        if (t < 1) {
          animRafRef.current = window.requestAnimationFrame(step);
        } else {
          animRafRef.current = null;
        }
      };

      animRafRef.current = window.requestAnimationFrame(step);
    },
    [cancelCameraAnimation]
  );

  const screenToScene = useCallback((sx: number, sy: number, cam = cameraRef.current): Point => {
    return {
      x: (sx - cam.x) / cam.zoom,
      y: (sy - cam.y) / cam.zoom,
    };
  }, []);

  const sceneToScreen = useCallback((px: number, py: number, cam = cameraRef.current): Point => {
    return {
      x: px * cam.zoom + cam.x,
      y: py * cam.zoom + cam.y,
    };
  }, []);

  const panBy = useCallback(
    (dx: number, dy: number) => {
      cancelCameraAnimation();
      setCameraState((prev) => ({
        ...prev,
        x: prev.x + dx,
        y: prev.y + dy,
      }));
    },
    [cancelCameraAnimation]
  );

  const zoomAtPoint = useCallback(
    (screenX: number, screenY: number, nextZoomRaw: number) => {
      cancelCameraAnimation();
      setCameraState((prev) => {
        const nextZoom = clamp(nextZoomRaw, MIN_ZOOM, MAX_ZOOM);
        if (Math.abs(nextZoom - prev.zoom) < 1e-4) return prev;
        const sceneX = (screenX - prev.x) / prev.zoom;
        const sceneY = (screenY - prev.y) / prev.zoom;
        return {
          x: screenX - sceneX * nextZoom,
          y: screenY - sceneY * nextZoom,
          zoom: nextZoom,
        };
      });
    },
    [cancelCameraAnimation]
  );

  const zoomByFactor = useCallback(
    (factor: number, viewW: number, viewH: number) => {
      const curr = cameraRef.current;
      const nextZoom = clamp(curr.zoom * factor, MIN_ZOOM, MAX_ZOOM);
      if (Math.abs(nextZoom - curr.zoom) < 1e-4) return;
      const screenX = viewW / 2;
      const screenY = viewH / 2;
      const sceneX = (screenX - curr.x) / curr.zoom;
      const sceneY = (screenY - curr.y) / curr.zoom;
      animateCameraTo(
        {
          x: screenX - sceneX * nextZoom,
          y: screenY - sceneY * nextZoom,
          zoom: nextZoom,
        },
        150
      );
    },
    [animateCameraTo]
  );

  const resetZoom = useCallback(
    (viewW: number, viewH: number) => {
      const curr = cameraRef.current;
      const cx = (viewW / 2 - curr.x) / curr.zoom;
      const cy = (viewH / 2 - curr.y) / curr.zoom;
      animateCameraTo(
        {
          x: viewW / 2 - cx,
          y: viewH / 2 - cy,
          zoom: 1,
        },
        180
      );
    },
    [animateCameraTo]
  );

  const animateToBounds = useCallback(
    (bounds: Bounds, viewW: number, viewH: number, durationMs = 400, maxFitZoom = 1.15) => {
      if (viewW <= 0 || viewH <= 0) return;
      const pad = 72;
      const availW = Math.max(80, viewW - pad * 2);
      const availH = Math.max(80, viewH - pad * 2);
      const fitZoom = clamp(
        Math.min(availW / Math.max(1, bounds.width), availH / Math.max(1, bounds.height)),
        MIN_ZOOM,
        maxFitZoom
      );
      const centerX = bounds.x + bounds.width / 2;
      const centerY = bounds.y + bounds.height / 2;
      animateCameraTo(
        {
          x: viewW / 2 - centerX * fitZoom,
          y: viewH / 2 - centerY * fitZoom,
          zoom: fitZoom,
        },
        durationMs
      );
    },
    [animateCameraTo]
  );

  const zoomToFit = useCallback(
    (elements: DrawElement[], viewW: number, viewH: number, maxFitZoom = 1.0) => {
      if (viewW <= 0 || viewH <= 0) return;
      const bounds = getSelectionBounds(elements);
      if (!bounds) {
        animateCameraTo({ x: 0, y: 0, zoom: 1 }, 210);
        return;
      }
      animateToBounds(bounds, viewW, viewH, 210, maxFitZoom);
    },
    [animateCameraTo, animateToBounds]
  );

  const centerOnPoint = useCallback(
    (sceneX: number, sceneY: number, viewW: number, viewH: number) => {
      const curr = cameraRef.current;
      animateCameraTo(
        {
          x: viewW / 2 - sceneX * curr.zoom,
          y: viewH / 2 - sceneY * curr.zoom,
          zoom: curr.zoom,
        },
        190
      );
    },
    [animateCameraTo]
  );

  return {
    camera,
    cameraRef,
    setCamera,
    animateCameraTo,
    animateToBounds,
    screenToScene,
    sceneToScreen,
    panBy,
    centerOnPoint,
    zoomAtPoint,
    zoomByFactor,
    resetZoom,
    zoomToFit,
  };
}
