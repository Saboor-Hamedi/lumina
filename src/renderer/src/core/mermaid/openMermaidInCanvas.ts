/**
 * openMermaidInCanvas.ts
 *
 * One-click bridge from any Mermaid diagram (in a Markdown note, Lumina AI chat
 * message, or Mermaid lightbox) into a live, interactive `.canvas` file powered
 * by `lumina-draw`.
 *
 * Flow:
 * 1. Parse Mermaid syntax (`flowchart`, `graph`, `sequenceDiagram`, `stateDiagram`,
 *    `mindmap`, or arrow shorthand) into native `lumina-draw` v2 elements.
 * 2. Serialize to `lumina-draw` v2 JSON.
 * 3. Create a unique `.canvas` file in the vault (so it appears cleanly in the
 *    Explorer's Canvases section and auto-saves identically to notes).
 * 4. Immediately open the new `.canvas` tab in the workspace.
 */

import { parseDiagramTextToElements } from '../../features/lumina-draw/engine/mermaidImport'
import { serializeScene } from '../../features/lumina-draw/engine/exportScene'
import { useWorkspaceStore } from '../store/workspaceStore'

export interface OpenMermaidInCanvasOptions {
  /** Optional preferred title (without `.canvas` extension). */
  title?: string
  /** Optional workspace-relative folder path (defaults to vault root). */
  folderId?: string
}

export interface OpenMermaidInCanvasResult {
  success: boolean
  id?: string
  title?: string
  nodeCount?: number
  edgeCount?: number
  error?: string
}

function sanitizeCanvasTitle(raw: string): string {
  const cleaned = raw
    .replace(/\.canvas$/i, '')
    .replace(/[<>:"/\\|?*\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 64)
  return cleaned || 'Mermaid Diagram'
}

function inferTitleFromMermaid(mermaidCode: string, elements: Array<{ type: string; text?: string; cardTitle?: string }>): string {
  const titleLine = mermaidCode.match(/^\s*title\s+(.+)$/im)
  if (titleLine?.[1]) return sanitizeCanvasTitle(titleLine[1])

  const firstFrame = elements.find((el) => el.type === 'frame' && el.text?.trim())
  if (firstFrame?.text) return sanitizeCanvasTitle(firstFrame.text)

  const firstNode = elements.find((el) => (el.cardTitle || el.text)?.trim())
  const label = (firstNode?.cardTitle || firstNode?.text || '').split('\n')[0]
  if (label.trim()) return sanitizeCanvasTitle(`${label.trim()} Diagram`)

  return 'Mermaid Diagram'
}

function emitToast(message: string, type: 'success' | 'info' | 'warning' | 'error' = 'info'): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent('show-toast', { detail: { message, type } }))
}

export async function openMermaidInCanvas(
  mermaidCode: string,
  options: OpenMermaidInCanvasOptions = {}
): Promise<OpenMermaidInCanvasResult> {
  try {
    const trimmed = (mermaidCode || '').trim()
    if (!trimmed) {
      emitToast('Mermaid block is empty', 'warning')
      return { success: false, error: 'Mermaid block is empty.' }
    }

    const parsed = parseDiagramTextToElements(trimmed, 120, 120)
    if (parsed.elements.length === 0) {
      emitToast('Could not convert this Mermaid diagram to Canvas', 'warning')
      return { success: false, error: 'Unsupported or empty Mermaid diagram.' }
    }

    const serialized = serializeScene(parsed.elements, true, false, 'dots')
    const wsState = (useWorkspaceStore as any).getState()
    const existingNotes: any[] = Array.isArray(wsState?.notes) ? wsState.notes : []

    const cleanFolder = String(options.folderId || '')
      .replace(/\\/g, '/')
      .replace(/^\/+|\/+$/g, '')
    const baseTitle = options.title
      ? sanitizeCanvasTitle(options.title)
      : inferTitleFromMermaid(trimmed, parsed.elements)

    const normTitle = (t: string) => String(t || '').replace(/\.canvas$/i, '').trim().toLowerCase()
    const normFolder = (f: string) =>
      String(f || '')
        .replace(/\\/g, '/')
        .replace(/^\/+|\/+$/g, '')
        .toLowerCase()

    // Always pick a unique filename so 1-click never overwrites an existing canvas
    let finalTitle = baseTitle
    let suffix = 2
    while (
      existingNotes.some(
        (n: any) =>
          (n.type === 'canvas' || /\.canvas$/i.test(String(n.fileName || ''))) &&
          normTitle(n.title) === normTitle(finalTitle) &&
          normFolder(n.folderId) === normFolder(cleanFolder)
      )
    ) {
      finalTitle = `${baseTitle} (${suffix})`
      suffix += 1
    }

    const relativePath = cleanFolder ? `${cleanFolder}/${finalTitle}.canvas` : `${finalTitle}.canvas`
    const canvasSnippet = {
      id: relativePath,
      title: finalTitle,
      fileName: `${finalTitle}.canvas`,
      code: serialized,
      language: 'canvas',
      type: 'canvas',
      tags: '',
      folderId: cleanFolder,
      relativePath,
      timestamp: Date.now(),
      isPinned: false,
      isLearned: false
    }

    let savedSnippet: any = canvasSnippet
    if (typeof wsState?.saveNote === 'function') {
      const returned = await wsState.saveNote(canvasSnippet)
      if (returned && typeof returned === 'object' && returned.id) {
        savedSnippet = returned
      }
    } else if ((window as any).api?.saveNote) {
      const returned = await (window as any).api.saveNote(canvasSnippet)
      if (returned && typeof returned === 'object' && returned.id) {
        savedSnippet = returned
      }
    }

    // Resolve canonical note from store so the opened tab ID matches disk 1:1
    const freshState = (useWorkspaceStore as any).getState()
    const freshNotes: any[] = Array.isArray(freshState?.notes) ? freshState.notes : []
    const canonicalNote =
      freshNotes.find((n: any) => n.id === savedSnippet.id) ||
      freshNotes.find(
        (n: any) =>
          normTitle(n.title) === normTitle(finalTitle) &&
          normFolder(n.folderId) === normFolder(cleanFolder) &&
          (n.type === 'canvas' || /\.canvas$/i.test(String(n.fileName || '')))
      ) ||
      savedSnippet

    const readyCanvasNote = {
      ...canonicalNote,
      code: serialized,
      language: 'canvas',
      type: 'canvas',
      timestamp: Date.now()
    }

    if (freshNotes.some((n: any) => n.id === readyCanvasNote.id)) {
      useWorkspaceStore.setState((state: any) => {
        const list: any[] = Array.isArray(state.notes) ? state.notes : []
        const next = list.map((n: any) =>
          n.id === readyCanvasNote.id
            ? { ...n, code: serialized, timestamp: readyCanvasNote.timestamp }
            : n
        )
        return { notes: next, snippets: next }
      })
    }

    if (typeof freshState?.setSelectedNote === 'function') {
      freshState.setSelectedNote(readyCanvasNote)
    }

    emitToast(`Opened "${finalTitle}" in Brinsharp Canvas`, 'success')
    return {
      success: true,
      id: readyCanvasNote.id,
      title: finalTitle,
      nodeCount: parsed.nodeCount,
      edgeCount: parsed.edgeCount
    }
  } catch (err: any) {
    console.error('[openMermaidInCanvas] Failed to open Mermaid in Canvas:', err)
    emitToast('Failed to open Mermaid diagram in Canvas', 'error')
    return {
      success: false,
      error: err?.message || 'Failed to open Mermaid diagram in Canvas.'
    }
  }
}