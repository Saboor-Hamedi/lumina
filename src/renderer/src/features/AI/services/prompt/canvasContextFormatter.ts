/**
 * canvasContextFormatter.ts
 *
 * Converts a `.canvas` file's raw `lumina-draw` (or legacy canvas) JSON into a
 * compact, high-signal semantic briefing for Lumina AI's prompt orchestrator.
 *
 * Why:
 * - Raw `.canvas` JSON is full of pixel coordinates, RNG seeds, stroke widths,
 *   and point arrays that waste context tokens and obscure meaning.
 * - By projecting the active or @-mentioned canvas into Sections, Nodes/Cards/Notes,
 *   and Connections (plus a Mermaid topology), Lumina AI immediately understands
 *   everything on the user's canvas whenever they chat about it.
 */

import { normalizeCanvasContentToLuminaDraw } from '../../../lumina-draw/engine/legacyCanvasAdapter'
import { buildDiagramChatSummary, parseSceneJson } from '../../../lumina-draw/engine/exportScene'
import { getElementDisplayName } from '../../../lumina-draw/geometry/align'
import type { DrawElement } from '../../../lumina-draw/types/draw'

export function isCanvasSnippetOrPath(snip: any): boolean {
  if (!snip) return false
  const type = String(snip.type || '').toLowerCase()
  const lang = String(snip.language || '').toLowerCase()
  const ext = String(snip.ext || '').toLowerCase()
  const name = String(snip.fileName || snip.relativePath || snip.title || '').toLowerCase()
  return (
    type === 'canvas' ||
    lang === 'canvas' ||
    ext === '.canvas' ||
    name.endsWith('.canvas')
  )
}

function isNodeInsideFrame(node: DrawElement, frame: DrawElement): boolean {
  const cx = node.x + node.width / 2
  const cy = node.y + node.height / 2
  return (
    cx >= frame.x &&
    cx <= frame.x + frame.width &&
    cy >= frame.y &&
    cy <= frame.y + frame.height
  )
}

function formatElementKind(el: DrawElement): string {
  switch (el.type) {
    case 'rectangle':
      return 'Box'
    case 'diamond':
      return 'Decision'
    case 'ellipse':
      return 'Oval'
    case 'sticky':
      return 'Sticky Note'
    case 'card':
      return `Knowledge Card (${el.cardKind || 'paper'})`
    case 'text':
      return 'Text'
    case 'image':
      return 'Image'
    case 'freedraw':
      return 'Sketch'
    default:
      return el.type
  }
}

/**
 * Formats a `.canvas` snippet's JSON into a clean, human- and LLM-readable
 * semantic representation (sections, elements, connections, and Mermaid topology).
 */
export function formatCanvasForPrompt(title: string, rawCode: string): string {
  const boardName = (title || 'Untitled Canvas').replace(/\.canvas$/i, '').trim() || 'Untitled Canvas'
  const trimmed = (rawCode || '').trim()
  if (!trimmed) {
    return `Brinsharp Canvas "${boardName}" is currently empty (0 elements).`
  }

  let elements: DrawElement[] = []
  try {
    const normalized = normalizeCanvasContentToLuminaDraw(trimmed)
    const parsed = parseSceneJson(normalized)
    elements = parsed.elements.filter((el) => !el.isHidden)
  } catch {
    return `Brinsharp Canvas "${boardName}" (unparsed content, ${trimmed.length} bytes).`
  }

  if (elements.length === 0) {
    return `Brinsharp Canvas "${boardName}" is currently empty (0 visible elements).`
  }

  const frames = elements.filter((el) => el.type === 'frame')
  const connectors = elements.filter((el) => el.type === 'arrow' || el.type === 'line')
  const nodes = elements.filter(
    (el) => el.type !== 'frame' && el.type !== 'arrow' && el.type !== 'line'
  )

  const byId = new Map<string, DrawElement>(elements.map((el) => [el.id, el]))
  const lines: string[] = []

  lines.push(
    `Brinsharp Canvas "${boardName}" — ${elements.length} total elements (${nodes.length} nodes/items, ${frames.length} section frames, ${connectors.length} connections).`
  )

  // 1. Section Frames & contained members
  if (frames.length > 0) {
    lines.push('\nSections / Frames:')
    for (const frame of frames) {
      const frameTitle = frame.text?.trim() || frame.name?.trim() || 'Untitled Section'
      const inside = nodes
        .filter((n) => isNodeInsideFrame(n, frame))
        .map((n) => getElementDisplayName(n))
      lines.push(
        inside.length > 0
          ? `- ${frameTitle}: contains ${inside.join(', ')}`
          : `- ${frameTitle} (empty frame)`
      )
    }
  }

  // 2. Detailed Node / Card / Note inventory
  if (nodes.length > 0) {
    lines.push('\nElements on Canvas:')
    for (const n of nodes) {
      const kind = formatElementKind(n)
      if (n.type === 'card') {
        const header = [n.cardTitle || 'Knowledge Card', n.cardSource ? `[${n.cardSource}]` : '']
          .filter(Boolean)
          .join(' ')
        const body = n.text?.trim() ? ` — ${n.text.trim().replace(/\s+/g, ' ')}` : ''
        lines.push(`- [${kind}] ${header}${body}`)
      } else {
        const text = (n.text || n.name || '').trim().replace(/\s+/g, ' ')
        lines.push(text ? `- [${kind}] ${text}` : `- [${kind}] (unlabeled)`)
      }
    }
  }

  // 3. Connections (bound + labeled)
  if (connectors.length > 0) {
    const connLines: string[] = []
    for (const c of connectors) {
      const src = c.startBinding?.elementId ? byId.get(c.startBinding.elementId) : undefined
      const dst = c.endBinding?.elementId ? byId.get(c.endBinding.elementId) : undefined
      const srcName = src ? getElementDisplayName(src) : '(free start)'
      const dstName = dst ? getElementDisplayName(dst) : '(free end)'
      const arrowSym =
        c.type === 'line'
          ? '---'
          : c.startArrowhead && c.startArrowhead !== 'none'
            ? '<-->'
            : c.strokeStyle === 'dashed'
              ? '-.->'
              : '-->'
      const lbl = c.text?.trim() ? ` [${c.text.trim().replace(/\s+/g, ' ')}]` : ''
      connLines.push(`- ${srcName} ${arrowSym}${lbl} ${dstName}`)
    }
    if (connLines.length > 0) {
      lines.push('\nConnections:')
      lines.push(...connLines)
    }
  }

  // 4. Compact Mermaid topology for quick structural reasoning
  const mermaidSummary = buildDiagramChatSummary(elements, boardName)
  const mermaidBlockMatch = mermaidSummary.match(/```mermaid[\s\S]*?```/)
  if (mermaidBlockMatch) {
    lines.push('\nStructure:')
    lines.push(mermaidBlockMatch[0])
  }

  return lines.join('\n')
}
