import { DEFAULT_STYLE } from '../constants/defaults';
import { randomSeed, uid } from '../geometry/math';
import type { DrawElement } from '../types/draw';

const decodedImageCache = new Map<string, HTMLImageElement>();

export function getCachedImage(
  dataUrl: string,
  onReady?: () => void
): HTMLImageElement | null {
  if (!dataUrl) return null;
  const existing = decodedImageCache.get(dataUrl);
  if (existing) {
    return existing.complete && existing.naturalWidth > 0 ? existing : null;
  }
  if (typeof Image === 'undefined') return null;

  const img = new Image();
  decodedImageCache.set(dataUrl, img);
  img.onload = () => onReady?.();
  img.src = dataUrl;
  return img.complete && img.naturalWidth > 0 ? img : null;
}

export async function createImageElementFromBlob(
  blob: Blob,
  centerX: number,
  centerY: number,
  maxDisplaySide = 360
): Promise<DrawElement> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(blob);
  });

  const dims = await new Promise<{ w: number; h: number }>((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.naturalWidth || 320, h: img.naturalHeight || 240 });
    img.onerror = () => resolve({ w: 320, h: 240 });
    img.src = dataUrl;
  });

  const scale = Math.min(1, maxDisplaySide / Math.max(dims.w, dims.h));
  const width = Math.max(40, Math.round(dims.w * scale));
  const height = Math.max(40, Math.round(dims.h * scale));

  return {
    id: uid(),
    type: 'image',
    x: centerX - width / 2,
    y: centerY - height / 2,
    width,
    height,
    angle: 0,
    seed: randomSeed(),
    strokeColor: DEFAULT_STYLE.strokeColor,
    backgroundColor: 'transparent',
    fillStyle: 'solid',
    strokeWidth: 2,
    strokeStyle: 'solid',
    roughness: 0,
    roundness: 'round',
    opacity: 100,
    imageDataUrl: dataUrl,
    naturalWidth: dims.w,
    naturalHeight: dims.h,
    fontFamily: DEFAULT_STYLE.fontFamily,
    fontSize: 16,
    textAlign: 'center',
    updatedAt: Date.now(),
  };
}
