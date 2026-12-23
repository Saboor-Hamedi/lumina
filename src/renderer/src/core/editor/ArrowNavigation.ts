/**
 * ArrowNavigation.ts
 *
 * Custom ArrowUp & ArrowDown navigation for CodeMirror 6:
 * - Respects visual soft-wrapped lines cleanly (1 visual line per press).
 * - Never teleports to top (pos 0) or bottom (doc.length) when encountering
 *   `block: true` widgets (Link cards / navlinks, Callouts, Quotes, Tables,
 *   Mermaid/Math diagrams, Images).
 * - Guards against `moveVertically` overshooting across normal unfolded sections.
 */

import { EditorView } from '@codemirror/view'
import {
  cursorLineUp as defaultCursorLineUp,
  cursorLineDown as defaultCursorLineDown
} from '@codemirror/commands'
import { foldedRanges, syntaxTree } from '@codemirror/language'
import { completionStatus } from '@codemirror/autocomplete'

export interface ReplacedBlock {
  from: number
  to: number
}

/**
 * Checks if a given position falls inside a replaced multi-line or block widget
 * (Mermaid/Math fences, Tables, ```links / navlink blocks, or any CM6 non-text block widget).
 */
export function getReplacedBlock(view: EditorView | null | undefined, pos: number): ReplacedBlock | null {
  if (!view?.state?.doc || typeof pos !== 'number') return null
  try {
    const docLength = view.state.doc.length
    if (pos < 0 || pos > docLength) return null

    // 1. Check CM6's own live block layout first — catches ALL `block: true` replace widgets
    //    (LinkWrapperWidget / navlinks, Callouts, Quotes, Images, Carousels, Tables, Mermaid, etc.)
    if (typeof view.lineBlockAt === 'function') {
      const block = view.lineBlockAt(pos)
      if (block) {
        // Composite lineBlockAt results store child blocks in `block.type` (an array)
        // where `block.widget` on the outer composite is null even when a child is a
        // `Decoration.replace({ widget, block: true })` (e.g. ImageCarouselWidget).
        if (Array.isArray(block.type)) {
          for (const child of block.type) {
            if (child.widget && child.from < child.to && pos >= child.from && pos <= child.to) {
              return { from: child.from, to: child.to }
            }
          }
        }
        // Only treat non-empty replaced ranges (`block.from < block.to`) as replaced blocks;
        // zero-length point widgets (e.g. Mermaid live preview or code headers) are not replacements.
        if (block.widget && block.from < block.to && pos >= block.from && pos <= block.to) {
          return { from: block.from, to: block.to }
        }
        // When CM6 has a live measured text line (no widget), the line is real editable text
        // (e.g. inside an open ```mermaid / ```math / table block being edited) — never fall
        // through to the syntax-tree heuristic and eject the cursor from the block.
        if (!block.widget && block.height > 0) {
          return null
        }
      }
    }

    // 2. Fallback syntax-tree check (e.g. jsdom unit tests where lineBlockAt has no widget)
    const tree = syntaxTree(view.state)
    const activeSel = view.state.selection?.main
    let found: ReplacedBlock | null = null

    tree.iterate({
      from: Math.max(0, pos - 10),
      to: Math.min(docLength, pos + 10),
      enter(node) {
        if (node.name === 'FencedCode') {
          const text = view.state.sliceDoc(node.from, node.to)
          if (
            text.startsWith('```mermaid') ||
            text.startsWith('~~~mermaid') ||
            text.startsWith('```math') ||
            text.startsWith('```katex') ||
            /^`{3,}\s*(?:links?|links?-grid)\b/i.test(text)
          ) {
            // If the cursor is already inside this fence, the user is editing its source lines
            if (activeSel && activeSel.from <= node.to && activeSel.to >= node.from) {
              return false
            }
            if (pos >= node.from && pos <= node.to) {
              found = { from: node.from, to: node.to }
              return false
            }
          }
        } else if (node.name === 'Table') {
          if (activeSel && activeSel.from <= node.to && activeSel.to >= node.from) {
            return false
          }
          if (pos >= node.from && pos <= node.to) {
            found = { from: node.from, to: node.to }
            return false
          }
        }
      }
    })
    return found
  } catch {
    return null
  }
}

function hasFoldedRangeBetween(view: EditorView, fromPos: number, toPos: number): boolean {
  try {
    let found = false
    foldedRanges(view.state).between(fromPos, toPos, () => {
      found = true
      return false
    })
    return found
  } catch {
    return false
  }
}

function stepLogicalLineUp(view: EditorView, fromLineNum: number, col: number): boolean {
  const doc = view.state.doc
  let targetLineNum = fromLineNum - 1
  while (targetLineNum >= 1) {
    const targetLine = doc.line(targetLineNum)
    const block = getReplacedBlock(view, targetLine.from)
    if (block) {
      if (block.from <= 0) {
        targetLineNum = 0
        break
      }
      targetLineNum = doc.lineAt(block.from - 1).number
      continue
    }
    const targetPos = targetLine.from + Math.min(col, targetLine.length)
    view.dispatch({
      selection: { anchor: targetPos },
      effects: EditorView.scrollIntoView(targetPos, { y: 'nearest', yMargin: 40 }),
      userEvent: 'select'
    })
    return true
  }
  // All lines above were replaced widgets starting at 0; land at 0 cleanly
  view.dispatch({
    selection: { anchor: 0 },
    effects: EditorView.scrollIntoView(0, { y: 'nearest', yMargin: 40 }),
    userEvent: 'select'
  })
  return true
}

function stepLogicalLineDown(view: EditorView, fromLineNum: number, col: number): boolean {
  const doc = view.state.doc
  let targetLineNum = fromLineNum + 1
  while (targetLineNum <= doc.lines) {
    const targetLine = doc.line(targetLineNum)
    const block = getReplacedBlock(view, targetLine.from)
    if (block) {
      if (block.to >= doc.length) {
        targetLineNum = doc.lines + 1
        break
      }
      targetLineNum = doc.lineAt(block.to + 1).number
      continue
    }
    const targetPos = targetLine.from + Math.min(col, targetLine.length)
    view.dispatch({
      selection: { anchor: targetPos },
      effects: EditorView.scrollIntoView(targetPos, { y: 'nearest', yMargin: 40 }),
      userEvent: 'select'
    })
    return true
  }
  // All lines below were replaced widgets ending at doc.length; land at doc.length cleanly
  view.dispatch({
    selection: { anchor: doc.length },
    effects: EditorView.scrollIntoView(doc.length, { y: 'nearest', yMargin: 40 }),
    userEvent: 'select'
  })
  return true
}

/**
 * Handles ArrowUp navigation by visual line, with multi-line block widget bypass
 * and overshoot protection so it never jumps section-by-section or teleports to top.
 */
export function handleArrowUp(view: EditorView | null | undefined): boolean {
  if (!view?.state?.selection?.main) return false

  try {
    if (completionStatus(view.state) !== null) {
      return false
    }
  } catch {
    // ignore
  }

  const sel = view.state.selection.main
  if (!sel.empty) return defaultCursorLineUp(view)

  const doc = view.state.doc
  const beforeLine = doc.lineAt(sel.head)
  const beforeCol = sel.head - beforeLine.from

  // Move up by one visual line
  const moved = defaultCursorLineUp(view)
  if (!moved) {
    // Only collapse to 0 if we are actually on line 1; otherwise step cleanly up 1 line
    // instead of teleporting from the bottom of the document to the very top!
    if (beforeLine.number > 1) {
      return stepLogicalLineUp(view, beforeLine.number, beforeCol)
    }
    if (sel.head !== 0) {
      view.dispatch({
        selection: { anchor: 0 },
        scrollIntoView: true
      })
      return true
    }
    return false
  }

  const newPos = view.state.selection.main.head
  const afterLine = doc.lineAt(newPos)

  // If new position landed inside a replaced block widget, step cleanly above it
  const block = getReplacedBlock(view, newPos)
  if (block) {
    if (block.from <= 0) {
      view.dispatch({
        selection: { anchor: 0 },
        effects: EditorView.scrollIntoView(0, { y: 'nearest', yMargin: 40 }),
        userEvent: 'select'
      })
      return true
    }
    const aboveLine = doc.lineAt(block.from - 1)
    return stepLogicalLineUp(view, aboveLine.number + 1, beforeCol)
  }

  // Overshoot guard: if `defaultCursorLineUp` jumped across multiple logical lines
  // without a folded section between them, delegate to `stepLogicalLineUp` which steps
  // strictly one line up (or cleanly over contiguous replaced block widgets without overshooting).
  if (beforeLine.number - afterLine.number > 1) {
    const isFolded = hasFoldedRangeBetween(view, afterLine.from, beforeLine.from)
    if (!isFolded) {
      return stepLogicalLineUp(view, beforeLine.number, beforeCol)
    }
  }

  return true
}

/**
 * Handles ArrowDown navigation by visual line, with multi-line block widget bypass
 * and overshoot protection so it never jumps section-by-section or teleports to bottom.
 */
export function handleArrowDown(view: EditorView | null | undefined): boolean {
  if (!view?.state?.selection?.main) return false

  try {
    if (completionStatus(view.state) !== null) {
      return false
    }
  } catch {
    // ignore
  }

  const sel = view.state.selection.main
  if (!sel.empty) return defaultCursorLineDown(view)

  const doc = view.state.doc
  const beforeLine = doc.lineAt(sel.head)
  const beforeCol = sel.head - beforeLine.from

  // Move down by one visual line
  const moved = defaultCursorLineDown(view)
  if (!moved) {
    // Only collapse to doc.length if we are actually on the last line; otherwise step cleanly down 1 line
    if (beforeLine.number < doc.lines) {
      return stepLogicalLineDown(view, beforeLine.number, beforeCol)
    }
    const docLength = doc.length
    if (sel.head !== docLength) {
      view.dispatch({
        selection: { anchor: docLength },
        scrollIntoView: true
      })
      return true
    }
    return false
  }

  const newPos = view.state.selection.main.head
  const afterLine = doc.lineAt(newPos)

  // If new position landed inside a replaced block widget, step cleanly below it
  const block = getReplacedBlock(view, newPos)
  if (block) {
    if (block.to >= doc.length) {
      view.dispatch({
        selection: { anchor: doc.length },
        effects: EditorView.scrollIntoView(doc.length, { y: 'nearest', yMargin: 40 }),
        userEvent: 'select'
      })
      return true
    }
    const belowLine = doc.lineAt(block.to + 1)
    return stepLogicalLineDown(view, belowLine.number - 1, beforeCol)
  }

  // Overshoot guard: never jump section-by-section or overshoot past block widgets
  if (afterLine.number - beforeLine.number > 1) {
    const isFolded = hasFoldedRangeBetween(view, beforeLine.to, afterLine.to)
    if (!isFolded) {
      return stepLogicalLineDown(view, beforeLine.number, beforeCol)
    }
  }

  return true
}
