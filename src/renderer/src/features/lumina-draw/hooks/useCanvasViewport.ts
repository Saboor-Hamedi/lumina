import { useCallback, useRef, useState } from 'react';
import { MAX_ZOOM, MIN_ZOOM } from '../constants/defaults';
import { clamp, getSelectionBounds } from '../geometry/math';
import type { Camera, DrawElement, Point } from '../types/draw';

export function useCanvasViewport() {
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, zoom: 1 });
  const cameraRef = useRef<Camera>(camera);
  cameraRef.current = camera;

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

  const panBy = useCallback((dx: number, dy: number) => {
    setCamera((prev) => ({
      ...prev,
      x: prev.x + dx,
      y: prev.y + dy,
    }));
  }, []);

  const zoomAtPoint = useCallback((screenX: number, screenY: number, nextZoomRaw: number) => {
    setCamera((prev) => {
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
  }, []);

  const zoomByFactor = useCallback(
    (factor: number, viewW: number, viewH: number) => {
      const curr = cameraRef.current;
      zoomAtPoint(viewW / 2, viewH / 2, curr.zoom * factor);
    },
    [zoomAtPoint]
  );

  const resetZoom = useCallback((viewW: number, viewH: number) => {
    setCamera((prev) => {
      const cx = (viewW / 2 - prev.x) / prev.zoom;
      const cy = (viewH / 2 - prev.y) / prev.zoom;
      return {
        x: viewW / 2 - cx,
        y: viewH / 2 - cy,
        zoom: 1,
      };
    });
  }, []);

  const zoomToFit = useCallback((elements: DrawElement[], viewW: number, viewH: number) => {
    if (viewW <= 0 || viewH <= 0) return;
    const bounds = getSelectionBounds(elements);
    if (!bounds) {
      setCamera({ x: 0, y: 0, zoom: 1 });
      return;
    }
    const pad = 72;
    const availW = Math.max(80, viewW - pad * 2);
    const availH = Math.max(80, viewH - pad * 2);
    const fitZoom = clamp(Math.min(availW / bounds.width, availH / bounds.height), MIN_ZOOM, 1.8);
    const centerX = bounds.x + bounds.width / 2;
    const centerY = bounds.y + bounds.height / 2;
    setCamera({
      x: viewW / 2 - centerX * fitZoom,
      y: viewH / 2 - centerY * fitZoom,
      zoom: fitZoom,
    });
  }, []);

  const centerOnPoint = useCallback((sceneX: number, sceneY: number, viewW: number, viewH: number) => {
    setCamera((prev) => ({
      ...prev,
      x: viewW / 2 - sceneX * prev.zoom,
      y: viewH / 2 - sceneY * prev.zoom,
    }));
  }, []);

  return {
    camera,
    cameraRef,
    setCamera,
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
