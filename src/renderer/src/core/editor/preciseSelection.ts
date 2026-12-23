import { EditorSelection, type Extension, type SelectionRange } from '@codemirror/state'
import { Direction, EditorView, RectangleMarker, layer } from '@codemirror/view'

interface VisualRow {
  left: number
  top: number
  right: number
  bottom: number
}

function getSelectionBase(view: EditorView): { left: number; top: number } {
  const rect = view.scrollDOM.getBoundingClientRect()
  const scaleX = view.scaleX || 1
  const scaleY = view.scaleY || 1
  const left =
    view.textDirection === Direction.LTR
      ? rect.left
      : rect.right - view.scrollDOM.clientWidth * scaleX
  return {
    left: left - view.scrollDOM.scrollLeft * scaleX,
    top: rect.top - view.scrollDOM.scrollTop * scaleY
  }
}

function findLineElement(view: EditorView, pos: number): HTMLElement | null {
  try {
    const domPos = view.domAtPos(pos, 1)
    const node = domPos.node
    const el = node instanceof HTMLElement ? node : node.parentElement
    return (el?.closest('.cm-line') as HTMLElement | null) ?? null
  } catch {
    return null
  }
}

function mergeClientRectsIntoRows(rects: DOMRect[]): VisualRow[] {
  const rows: VisualRow[] = []
  for (const rect of rects) {
    if (rect.width <= 0.5 || rect.height <= 0.5) continue
    const midY = (rect.top + rect.bottom) / 2
    let matched: VisualRow | null = null
    for (const row of rows) {
      const rowMidY = (row.top + row.bottom) / 2
      const tolerance = Math.max(4, Math.min(rect.height, row.bottom - row.top) * 0.55)
      if (Math.abs(midY - rowMidY) <= tolerance) {
        matched = row
        break
      }
    }
    if (matched) {
      matched.left = Math.min(matched.left, rect.left)
      matched.top = Math.min(matched.top, rect.top)
      matched.right = Math.max(matched.right, rect.right)
      matched.bottom = Math.max(matched.bottom, rect.bottom)
    } else {
      rows.push({
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom
      })
    }
  }
  return rows.sort((a, b) => a.top - b.top)
}

function getDOMRangeRows(view: EditorView, from: number, to: number): VisualRow[] {
  if (typeof document === 'undefined' || from >= to) return []
  try {
    const startDom = view.domAtPos(from, 1)
    const endDom = view.domAtPos(to, -1)
    const domRange = document.createRange()
    domRange.setStart(startDom.node, startDom.offset)
    domRange.setEnd(endDom.node, endDom.offset)
    const rects = Array.from(domRange.getClientRects())
    domRange.detach?.()
    return mergeClientRectsIntoRows(rects)
  } catch {
    return []
  }
}

interface SelectionPiece {
  left: number
  top: number
  right: number
  bottom: number
}

function buildMarkersForRange(view: EditorView, range: SelectionRange): RectangleMarker[] {
  if (range.empty) return []
  const from = Math.max(range.from, view.viewport.from)
  const to = Math.min(range.to, view.viewport.to)
  if (from >= to) return []

  const base = getSelectionBase(view)
  const contentRect = view.contentDOM.getBoundingClientRect()
  const pieces: SelectionPiece[] = []
  const fallbackMarkers: RectangleMarker[] = []

  let pos = from
  while (pos <= to) {
    const docLine = view.state.doc.lineAt(pos)
    const segFrom = Math.max(from, docLine.from)
    const segTo = Math.min(to, docLine.to)
    const lineEl = findLineElement(view, docLine.from)
    const lineRect = lineEl ? lineEl.getBoundingClientRect() : null
    const hasLineRect = Boolean(lineRect && lineRect.height > 0.5 && lineRect.width > 0.5)
    const lineStyle = lineEl && typeof window !== 'undefined' ? window.getComputedStyle(lineEl) : null
    const padLeft = lineStyle ? parseFloat(lineStyle.paddingLeft) || 0 : 0
    const padRight = lineStyle ? parseFloat(lineStyle.paddingRight) || 0 : 0
    const padTop = lineStyle ? parseFloat(lineStyle.paddingTop) || 0 : 0
    const padBottom = lineStyle ? parseFloat(lineStyle.paddingBottom) || 0 : 0
    const textIndent = lineStyle ? parseFloat(lineStyle.textIndent) || 0 : 0
    const contentLeft =
      (hasLineRect && lineRect ? lineRect.left : contentRect.left) + padLeft + Math.min(0, textIndent)
    const contentRight = (hasLineRect && lineRect ? lineRect.right : contentRect.right) - padRight
    const lineContentTop = hasLineRect && lineRect ? lineRect.top + padTop : null
    const lineContentBottom = hasLineRect && lineRect ? lineRect.bottom - padBottom : null

    if (segFrom < segTo) {
      const rows = getDOMRangeRows(view, segFrom, segTo)
      if (rows.length > 0) {
        const lineContinuesPastEnd = to > docLine.to
        const startsAtLineStart = segFrom === docLine.from

        // Compute a shared flush left edge for wrapped lines that start at the line margin
        let alignedLeft: number | null = null
        for (let i = 0; i < rows.length; i++) {
          if (i > 0 || startsAtLineStart) {
            const candidate = Math.max(contentRect.left, rows[i].left - 1)
            alignedLeft = alignedLeft === null ? candidate : Math.min(alignedLeft, candidate)
          }
        }
        if (alignedLeft !== null && Math.abs(alignedLeft - contentLeft) <= 8) {
          alignedLeft = Math.min(alignedLeft, Math.max(contentRect.left, contentLeft))
        }

        // Expand top/bottom of wrapped rows within the line so consecutive visual rows meet seamlessly
        const linePieces: SelectionPiece[] = rows.map((row, i) => {
          const isLastRow = i === rows.length - 1
          const rowLeft =
            (i > 0 || startsAtLineStart) && alignedLeft !== null
              ? alignedLeft
              : Math.max(contentRect.left, row.left - 1)
          const rowRight =
            (!isLastRow || lineContinuesPastEnd) && contentRight > row.right
              ? Math.max(row.right + 1, contentRight)
              : row.right + 1

          return {
            left: rowLeft,
            top: row.top,
            right: Math.max(rowLeft + 2, rowRight),
            bottom: row.bottom
          }
        })

        // Fill full line-height box on the first/last selected visual rows WITHOUT stretching
        // across unselected soft-wrapped rows of the same `.cm-line`.
        const computedLineHeight = lineStyle ? parseFloat(lineStyle.lineHeight) : NaN
        const firstPiece = linePieces[0]
        const firstRowH = Math.max(1, firstPiece.bottom - firstPiece.top)
        const firstLineH = Number.isFinite(computedLineHeight) ? computedLineHeight : firstRowH * 1.35
        const firstHalfLeading = Math.max(0, (firstLineH - firstRowH) / 2)
        const maxFirstSnap = Math.min(firstRowH * 0.5, Math.max(4, firstHalfLeading * 1.5))
        if (lineContentTop !== null && firstPiece.top > lineContentTop) {
          if (firstPiece.top - lineContentTop <= maxFirstSnap) {
            firstPiece.top = lineContentTop
          } else {
            firstPiece.top = Math.max(lineContentTop, firstPiece.top - firstHalfLeading)
          }
        }

        const lastPiece = linePieces[linePieces.length - 1]
        const lastRowH = Math.max(1, lastPiece.bottom - lastPiece.top)
        const lastLineH = Number.isFinite(computedLineHeight) ? computedLineHeight : lastRowH * 1.35
        const lastHalfLeading = Math.max(0, (lastLineH - lastRowH) / 2)
        const maxLastSnap = Math.min(lastRowH * 0.5, Math.max(4, lastHalfLeading * 1.5))
        if (lineContentBottom !== null && lastPiece.bottom < lineContentBottom) {
          if (lineContentBottom - lastPiece.bottom <= maxLastSnap) {
            lastPiece.bottom = lineContentBottom
          } else {
            lastPiece.bottom = Math.min(lineContentBottom, lastPiece.bottom + lastHalfLeading)
          }
        }

        // Close line-height leading gaps (and prevent overlaps) between wrapped rows in the same line
        for (let i = 0; i < linePieces.length - 1; i++) {
          const cur = linePieces[i]
          const next = linePieces[i + 1]
          const boundary = (cur.bottom + next.top) / 2
          if (boundary > cur.top && boundary < next.bottom) {
            cur.bottom = boundary
            next.top = boundary
          }
        }

        pieces.push(...linePieces)
      } else {
        // Fallback (e.g. jsdom unit tests where Range.getClientRects() returns empty)
        for (const piece of RectangleMarker.forRange(
          view,
          'cm-selectionBackground',
          EditorSelection.range(segFrom, segTo)
        )) {
          fallbackMarkers.push(piece)
        }
      }
    } else if (docLine.length === 0 && to > docLine.to && hasLineRect && lineRect) {
      const left = Math.max(contentRect.left, contentLeft)
      pieces.push({
        left,
        top: lineRect.top,
        right: Math.max(left + 8, contentRight),
        bottom: lineRect.bottom
      })
    }

    if (docLine.to >= to || docLine.to + 1 > view.state.doc.length) break
    pos = docLine.to + 1
  }

  // Stitch consecutive lines (headings, paragraphs, empty lines) flush with zero vertical gap or overlap
  for (let i = 0; i < pieces.length - 1; i++) {
    const cur = pieces[i]
    const next = pieces[i + 1]
    if (next.top > cur.bottom) {
      // Extend previous full-width row down to meet the next row cleanly
      cur.bottom = next.top
    } else if (next.top < cur.bottom) {
      const boundary = (cur.bottom + next.top) / 2
      if (boundary > cur.top && boundary < next.bottom) {
        cur.bottom = boundary
        next.top = boundary
      }
    }
  }

  const markers: RectangleMarker[] = [...fallbackMarkers]
  for (const piece of pieces) {
    const top = Math.round(piece.top - base.top)
    const bottom = Math.round(piece.bottom - base.top)
    const left = piece.left - base.left
    const width = Math.max(2, piece.right - piece.left)
    const height = Math.max(1, bottom - top)
    markers.push(new RectangleMarker('cm-selectionBackground', left, top, width, height))
  }

  return markers
}

/**
 * Per-visual-line CodeMirror 6 selection layer.
 * Uses DOM Range client rects on each line individually rather than CM6's global
 * `.cm-line:first-child` padding heuristic, so multi-line wrapped paragraphs,
 * headings, lists, and quotes are covered completely edge-to-edge on every line.
 */
export const preciseSelectionExtension: Extension = layer({
  above: true,
  class: 'cm-lumina-selectionLayer',
  mount(dom) {
    dom.classList.add('cm-selectionLayer')
  },
  markers(view) {
    const markers: RectangleMarker[] = []
    for (const r of view.state.selection.ranges) {
      if (!r.empty) {
        markers.push(...buildMarkersForRange(view, r))
      }
    }
    return markers
  },
  update(update) {
    const hasSelectionNow = update.state.selection.ranges.some((r) => !r.empty)
    const hadSelectionBefore = update.startState.selection.ranges.some((r) => !r.empty)
    if (!hasSelectionNow && !hadSelectionBefore) {
      return false
    }
    return (
      update.docChanged ||
      update.selectionSet ||
      update.viewportChanged ||
      update.geometryChanged
    )
  }
})
