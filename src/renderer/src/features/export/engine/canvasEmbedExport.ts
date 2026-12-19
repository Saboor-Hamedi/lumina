import { normalizeWikilinkTarget } from '../../../core/i18n'
import { useWorkspaceStore, type WorkspaceNote } from '../../../core/store/workspaceStore'
import { parseSceneJson } from '../../lumina-draw/engine/exportScene'
import { exportToSvgString } from '../../lumina-draw/engine/exportSvg'
import { escapeHtml } from './types'

/**
 * Resolves `![[diagram]]` / `![[diagram.canvas]]` embeds during PDF, Word/Docs, and HTML export.
 * Reuses Lumina Canvas's scene parser and SVG exporter so exported documents show crisp vector
 * diagrams (or PNGs in Word `.doc` mode) with zero external URLs or raw `![[...]]` syntax.
 */

function isCanvasNote(note: any): boolean {
  if (!note) return false
  if (note.type === 'canvas') return true
  const title = String(note.title || '').toLowerCase()
  const fn = String(note.fileName || '').toLowerCase()
  return title.endsWith('.canvas') || fn.endsWith('.canvas')
}

export function findCanvasNoteForExport(target: string): WorkspaceNote | null {
  try {
    const notes = (useWorkspaceStore.getState()?.notes || []) as any[]
    if (!notes.length) return null
    const rawNorm = target.trim().replace(/\\/g, '/')
    const targetKey = normalizeWikilinkTarget(rawNorm)
    const targetNoExt = normalizeWikilinkTarget(rawNorm.replace(/\.canvas$/i, ''))
    const targetBaseNoExt = targetNoExt.split('/').pop() || targetNoExt

    for (const n of notes) {
      if (!isCanvasNote(n)) continue
      const title = String(n.title || '')
      const titleKey = normalizeWikilinkTarget(title)
      const titleNoExt = normalizeWikilinkTarget(title.replace(/\.canvas$/i, ''))
      const folder = n.folderId ? String(n.folderId).replace(/\\/g, '/') : ''
      const fullKey = folder ? normalizeWikilinkTarget(`${folder}/${title}`) : titleKey
      const fullNoExt = folder
        ? normalizeWikilinkTarget(`${folder}/${title.replace(/\.canvas$/i, '')}`)
        : titleNoExt

      if (
        titleKey === targetKey ||
        titleNoExt === targetNoExt ||
        titleNoExt === targetBaseNoExt ||
        fullKey === targetKey ||
        fullNoExt === targetNoExt
      ) {
        return n as WorkspaceNote
      }
    }
  } catch {
    /* store unavailable in isolated test contexts */
  }
  return null
}

function getCanvasRawJson(note: WorkspaceNote): string {
  try {
    const state = useWorkspaceStore.getState() as any
    const draft = state?.drafts?.[note.id]
    if (typeof draft === 'string' && draft.trim()) return draft
  } catch {
    /* ignore */
  }
  return note.code || (note as any).content || ''
}

export async function renderCanvasEmbedsInHtml(
  html: string,
  mode: 'print' | 'docs' | 'dark' | 'light' | 'none',
  svgToPng?: (svgEl: SVGSVGElement) => Promise<string | null>
): Promise<string> {
  if (!html.includes('data-canvas-id=')) return html

  const isDark = mode === 'dark'
  const includeBg = mode !== 'print' && mode !== 'docs'

  const slotRe = /<span class="export-canvas-slot" data-canvas-id="([^"]*)" data-canvas-label="([^"]*)">[\s\S]*?<\/span>/g
  const matches = Array.from(html.matchAll(slotRe))
  if (matches.length === 0) return html

  const replacements = new Map<string, string>()

  for (const m of matches) {
    const fullMatch = m[0]
    if (replacements.has(fullMatch)) continue

    const noteId = m[1]
    const label = m[2]
    let note: WorkspaceNote | undefined
    try {
      note = (useWorkspaceStore.getState()?.notes || []).find((n) => n.id === noteId)
    } catch {
      note = undefined
    }

    if (!note) {
      replacements.set(fullMatch, `<span class="wikilink">${escapeHtml(label)}</span>`)
      continue
    }

    let raw = getCanvasRawJson(note)
    if (!raw && typeof window !== 'undefined' && (window as any).api?.readSnippet) {
      try {
        const res = await (window as any).api.readSnippet(note.id)
        raw = typeof res === 'string' ? res : res?.code || res?.content || ''
      } catch {
        raw = ''
      }
    }

    if (!raw.trim()) {
      replacements.set(fullMatch, `<span class="wikilink">${escapeHtml(label)}</span>`)
      continue
    }

    try {
      const scene = parseSceneJson(raw)
      const visible = scene.elements.filter((el) => !el.isHidden)
      if (visible.length === 0) {
        replacements.set(fullMatch, `<span class="wikilink">${escapeHtml(label)}</span>`)
        continue
      }

      const svg = exportToSvgString(visible, isDark, includeBg, includeBg ? scene.canvasBg : undefined)
      if (mode === 'docs' && svgToPng && typeof DOMParser !== 'undefined') {
        const parser = new DOMParser()
        const svgDoc = parser.parseFromString(svg, 'image/svg+xml')
        const svgEl = svgDoc.querySelector('svg') as SVGSVGElement | null
        if (svgEl) {
          const png = await svgToPng(svgEl)
          if (png) {
            replacements.set(
              fullMatch,
              `<span class="export-canvas-embed"><img src="${png}" alt="${escapeHtml(label)}" /></span>`
            )
            continue
          }
        }
      }

      replacements.set(fullMatch, `<span class="export-canvas-embed">${svg}</span>`)
    } catch {
      replacements.set(fullMatch, `<span class="wikilink">${escapeHtml(label)}</span>`)
    }
  }

  let out = html
  for (const [token, rendered] of replacements.entries()) {
    out = out.split(token).join(rendered)
  }
  return out
}
