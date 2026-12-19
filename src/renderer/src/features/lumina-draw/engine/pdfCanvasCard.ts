import { randomSeed, uid } from '../geometry/math';
import type { DrawElement } from '../types/draw';

/**
 * Helpers for live, readable native PDF cards on Lumina Canvas.
 * Stores workspace-relative `pdfPath` inside `.canvas` JSON so PDFs reopen cleanly across sessions.
 */

const externalPdfBlobUrls = new Map<string, string>();
const workspacePdfBlobUrls = new Map<string, string>();

export function registerExternalPdfBlob(elementId: string, file: Blob): string {
  const existing = externalPdfBlobUrls.get(elementId);
  if (existing) URL.revokeObjectURL(existing);
  const url = URL.createObjectURL(file);
  externalPdfBlobUrls.set(elementId, url);
  return url;
}

export function getCachedPdfUrl(elementId: string, pdfPath?: string): string | null {
  const ext = externalPdfBlobUrls.get(elementId);
  if (ext) return ext;
  if (pdfPath) {
    const ws = workspacePdfBlobUrls.get(pdfPath);
    if (ws) return ws;
  }
  return null;
}

export async function resolvePdfBlobUrl(elementId: string, pdfPath?: string): Promise<string | null> {
  const cached = getCachedPdfUrl(elementId, pdfPath);
  if (cached) return cached;
  if (!pdfPath) return null;

  const clean = String(pdfPath).replace(/^[/\\]+/, '').replace(/\\/g, '/');
  const encoded = clean.split('/').map(encodeURIComponent).join('/');
  const assetUrl = `asset://local/${encoded}`;

  try {
    if (typeof window !== 'undefined' && (window as any).api?.readAsset) {
      const bytes = await (window as any).api.readAsset(clean);
      if (bytes) {
        const blob = new Blob([bytes], { type: 'application/pdf' });
        const url = URL.createObjectURL(blob);
        workspacePdfBlobUrls.set(pdfPath, url);
        return url;
      }
    }
  } catch {
    /* fall through to direct asset URL */
  }
  return assetUrl;
}

export function formatPdfFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return 'PDF document';
  if (bytes < 1024) return `${bytes} B PDF`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB PDF`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB PDF`;
}

export function createPdfReferenceCard(
  fileName: string,
  sizeBytes: number,
  sceneX: number,
  sceneY: number,
  isDark: boolean,
  pdfPath?: string
): DrawElement {
  const cleanTitle = fileName.replace(/\.pdf$/i, '').trim() || 'PDF Document';
  const width = 420;
  const height = 540;

  return {
    id: uid(),
    type: 'card',
    cardKind: 'paper',
    cardTitle: cleanTitle.slice(0, 64),
    cardSource: 'PDF',
    name: cleanTitle.slice(0, 48),
    pdfPath: pdfPath || fileName,
    text: formatPdfFileSize(sizeBytes),
    x: Math.round(sceneX - width / 2),
    y: Math.round(sceneY - height / 2),
    width,
    height,
    angle: 0,
    strokeColor: isDark ? '#93c5fd' : '#2563eb',
    backgroundColor: isDark ? 'rgba(30, 58, 138, 0.22)' : '#eff6ff',
    fillStyle: 'solid',
    strokeWidth: 1.5,
    strokeStyle: 'solid',
    roughness: 0,
    roundness: 'round',
    opacity: 100,
    fontFamily: 'sans',
    fontSize: 13,
    textAlign: 'left',
    seed: randomSeed(),
    isLocked: false,
    isHidden: false,
    groupIds: [],
    updatedAt: Date.now(),
  };
}

export function createDroppedSnippetCards(
  snippets: Array<{
    id?: string;
    title?: string;
    fileName?: string;
    relativePath?: string;
    folderId?: string;
    type?: string;
    code?: string;
  }>,
  sceneX: number,
  sceneY: number,
  isDark: boolean
): DrawElement[] {
  return snippets.map((s, idx) => {
    const rawName = String(s.title || s.fileName || 'Untitled');
    const isPdf = s.type === 'pdf' || /\.pdf$/i.test(String(s.fileName || rawName));
    const x = sceneX + idx * 32;
    const y = sceneY + idx * 28;
    if (isPdf) {
      const fn = s.fileName || (rawName.toLowerCase().endsWith('.pdf') ? rawName : `${rawName}.pdf`);
      const relPath = s.relativePath || (s.folderId ? `${s.folderId}/${fn}` : fn);
      return createPdfReferenceCard(rawName, 0, x, y, isDark, relPath);
    }
    const cleanTitle = rawName.replace(/\.md$/i, '').trim() || 'Note';
    const preview = String(s.code || '')
      .replace(/^---[\s\S]*?---\s*/m, '')
      .replace(/[#*_`>~]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 140);
    const width = 360;
    const height = 440;
    return {
      id: uid(),
      type: 'card',
      cardKind: 'paper',
      cardTitle: cleanTitle.slice(0, 64),
      cardSource: 'NOTE',
      noteRefId: s.id || undefined,
      name: cleanTitle.slice(0, 48),
      text: preview || 'Linked note — open to edit.',
      x: Math.round(x - width / 2),
      y: Math.round(y - height / 2),
      width,
      height,
      angle: 0,
      strokeColor: isDark ? '#c4b5fd' : '#6d28d9',
      backgroundColor: isDark ? 'rgba(91, 33, 182, 0.2)' : '#f5f3ff',
      fillStyle: 'solid',
      strokeWidth: 1.5,
      strokeStyle: 'solid',
      roughness: 0,
      roundness: 'round',
      opacity: 100,
      fontFamily: 'sans',
      fontSize: 13,
      textAlign: 'left',
      seed: randomSeed(),
      isLocked: false,
      isHidden: false,
      groupIds: [],
      updatedAt: Date.now(),
    };
  });
}
