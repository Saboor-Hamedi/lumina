import { useCallback, useEffect, useMemo, useState } from 'react';
import { getOrderedSlideFrames } from '../engine/exportSlidesPdf';
import type { DrawElement } from '../types/draw';

/**
 * Multi-Frame Slide Deck presentation controller for Lumina Canvas.
 * Orders visible Section Frames in reading order (top-to-bottom, left-to-right)
 * and smoothly animates the camera to frame each slide during presentation mode.
 */

interface UseDrawSlidesParams {
  elements: DrawElement[];
  viewportSize: { width: number; height: number };
  zoomToFit: (elements: DrawElement[], viewW: number, viewH: number, maxFitZoom?: number) => void;
  setFocusMode: (v: boolean) => void;
  setSelectedIds: (ids: string[]) => void;
  onNotifyRef: React.MutableRefObject<
    ((title: string, description: string, variant?: 'info' | 'warning' | 'error') => void) | undefined
  >;
}

export function useDrawSlides({
  elements,
  viewportSize,
  zoomToFit,
  setFocusMode,
  setSelectedIds,
  onNotifyRef,
}: UseDrawSlidesParams) {
  const [slideMode, setSlideMode] = useState(false);
  const [slideIndex, setSlideIndex] = useState(0);

  const slideFrames = useMemo(() => getOrderedSlideFrames(elements), [elements]);

  const goToSlide = useCallback(
    (rawIdx: number) => {
      if (slideFrames.length === 0) return;
      const clamped = Math.max(0, Math.min(slideFrames.length - 1, rawIdx));
      setSlideIndex(clamped);
      const target = slideFrames[clamped];
      if (target) {
        zoomToFit([target], viewportSize.width, viewportSize.height, 1.25);
      }
    },
    [slideFrames, viewportSize.height, viewportSize.width, zoomToFit]
  );

  const startSlides = useCallback(() => {
    if (slideFrames.length === 0) {
      onNotifyRef.current?.(
        'No section frames yet',
        'Add Section Frames (F) around areas of your canvas to present them as slides.',
        'info'
      );
      return;
    }
    setSelectedIds([]);
    setFocusMode(true);
    setSlideMode(true);
    setSlideIndex(0);
    zoomToFit([slideFrames[0]], viewportSize.width, viewportSize.height, 1.25);
  }, [onNotifyRef, setFocusMode, setSelectedIds, slideFrames, viewportSize.height, viewportSize.width, zoomToFit]);

  const exitSlides = useCallback(() => {
    setSlideMode(false);
    setFocusMode(false);
  }, [setFocusMode]);

  useEffect(() => {
    if (slideMode && slideFrames.length === 0) {
      setSlideMode(false);
      setFocusMode(false);
    } else if (slideMode && slideIndex >= slideFrames.length) {
      setSlideIndex(Math.max(0, slideFrames.length - 1));
    }
  }, [setFocusMode, slideFrames.length, slideIndex, slideMode]);

  return {
    slideMode,
    slideIndex,
    slideFrames,
    startSlides,
    goToSlide,
    exitSlides,
  };
}
