/**
 * formatActions.ts
 * Handles inline markdown formatting: Bold, Italic, Strikethrough, Highlight,
 * Inline Code, Inline Math, Comments, and Clear Formatting.
 */
import type { EditorView } from '@codemirror/view'

const isWordChar = (ch: string): boolean => /[\p{L}\p{N}_-]/u.test(ch)

/**
 * Counts consecutive occurrences of a single character immediately before `pos` or at `pos`.
 */
const countAdjacentChar = (docText: string, pos: number, ch: string, dir: -1 | 1): number => {
  let count = 0
  let i = dir === -1 ? pos - 1 : pos
  while (i >= 0 && i < docText.length && docText[i] === ch) {
    count++
    i += dir
  }
  return count
}

const isSingleLineWrapped = (line: string, prefix: string, suffix: string): boolean => {
  const trimmed = line.trim()
  if (!trimmed) return false
  if (trimmed.length < prefix.length + suffix.length) return false
  if (!trimmed.startsWith(prefix) || !trimmed.endsWith(suffix)) return false
  // Avoid treating **bold** as wrapped in single *
  if (prefix === '*' && suffix === '*') {
    const lead = countAdjacentChar(trimmed, 0, '*', 1)
    const trail = countAdjacentChar(trimmed, trimmed.length, '*', -1)
    return lead % 2 === 1 && trail % 2 === 1
  }
  return true
}

export const toggleMark = (
  view: EditorView | null | undefined,
  prefix: string,
  suffix: string = prefix
): void => {
  if (!view) return
  const { state } = view
  const selection = state.selection.main
  const isInlineMark = !prefix.includes('\n') && !suffix.includes('\n')

  let { from, to } = selection

  // Empty selection: unwrap empty wrapper pair if cursor sits between them,
  // expand to word under cursor for inline marks, or insert empty markers.
  if (from === to) {
    const before = state.sliceDoc(Math.max(0, from - prefix.length), from)
    const after = state.sliceDoc(to, Math.min(state.doc.length, to + suffix.length))
    if (before === prefix && after === suffix) {
      view.dispatch({
        changes: { from: from - prefix.length, to: to + suffix.length, insert: '' },
        selection: { anchor: from - prefix.length }
      })
      view.focus()
      return
    }

    if (isInlineMark) {
      const line = state.doc.lineAt(from)
      const local = from - line.from
      const lineText = line.text
      const charBefore = local > 0 ? lineText[local - 1] : ''
      const charAfter = local < lineText.length ? lineText[local] : ''
      if (isWordChar(charBefore) || isWordChar(charAfter)) {
        let start = local
        let end = local
        while (start > 0 && isWordChar(lineText[start - 1])) start--
        while (end < lineText.length && isWordChar(lineText[end])) end++
        from = line.from + start
        to = line.from + end
      }
    }

    if (from === to) {
      view.dispatch({
        changes: { from, to, insert: `${prefix}${suffix}` },
        selection: { anchor: from + prefix.length }
      })
      view.focus()
      return
    }
  }

  let text = state.sliceDoc(from, to)

  // Trim trailing whitespace (like newlines) from the selection bounds so wrappers hug text
  const trailingMatch = text.match(/\s+$/)
  if (trailingMatch) to -= trailingMatch[0].length

  // Trim leading whitespace
  const leadingMatch = text.match(/^\s+/)
  if (leadingMatch) from += leadingMatch[0].length

  if (from >= to) {
    view.dispatch({
      changes: { from: selection.from, to: selection.to, insert: `${prefix}${suffix}` },
      selection: { anchor: selection.from + prefix.length }
    })
    view.focus()
    return
  }

  text = state.sliceDoc(from, to)

  // Multi-line inline formatting: toggle each non-empty line independently so
  // Markdown inline marks (==highlight==, **bold**, ~~strike~~, %%comment%%, etc.) render cleanly.
  if (isInlineMark && text.includes('\n')) {
    const lines = text.split('\n')
    const nonEmptyLines = lines.filter((l) => l.trim().length > 0)
    const allWrapped =
      nonEmptyLines.length > 0 &&
      nonEmptyLines.every((l) => isSingleLineWrapped(l, prefix, suffix))

    const transformed = lines
      .map((line) => {
        if (!line.trim()) return line
        const leadWs = line.match(/^\s*/)?.[0] || ''
        const trailWs = line.match(/\s*$/)?.[0] || ''
        const core = line.slice(leadWs.length, line.length - trailWs.length)
        if (allWrapped) {
          return `${leadWs}${core.slice(prefix.length, core.length - suffix.length)}${trailWs}`
        }
        return `${leadWs}${prefix}${core}${suffix}${trailWs}`
      })
      .join('\n')

    view.dispatch({
      changes: { from, to, insert: transformed },
      selection: { anchor: from, head: from + transformed.length }
    })
    view.focus()
    return
  }

  // 1. Check if the selection itself includes the wrappers (e.g., user selected "==highlight==")
  let isWrappedInside =
    text.length >= prefix.length + suffix.length &&
    text.startsWith(prefix) &&
    text.endsWith(suffix)

  if (isWrappedInside && prefix === '*' && suffix === '*') {
    const lead = countAdjacentChar(text, 0, '*', 1)
    const trail = countAdjacentChar(text, text.length, '*', -1)
    if (lead % 2 === 0 || trail % 2 === 0) {
      isWrappedInside = false
    }
  }

  // 2. Check if the wrappers are just outside the selection (e.g., user selected "bold" inside "**bold**")
  const textBefore = state.sliceDoc(Math.max(0, from - prefix.length), from)
  const textAfter = state.sliceDoc(to, Math.min(state.doc.length, to + suffix.length))
  let isWrappedOutside = textBefore === prefix && textAfter === suffix

  // Prevent Italic (*) from accidentally unwrapping Bold (**bold**) instead of creating ***bold***
  if (isWrappedOutside && prefix === '*' && suffix === '*') {
    const lineStart = state.doc.lineAt(from).from
    const lineEnd = state.doc.lineAt(to).to
    const beforeSlice = state.sliceDoc(lineStart, from)
    const afterSlice = state.sliceDoc(to, lineEnd)
    const starsBefore = countAdjacentChar(beforeSlice, beforeSlice.length, '*', -1)
    const starsAfter = countAdjacentChar(afterSlice, 0, '*', 1)
    if (starsBefore % 2 === 0 || starsAfter % 2 === 0) {
      isWrappedOutside = false
    }
  }

  // Prevent Inline Math ($) from unwrapping Display Math ($$)
  if (isWrappedOutside && prefix === '$' && suffix === '$') {
    const beforeTwo = state.sliceDoc(Math.max(0, from - 2), from)
    const afterTwo = state.sliceDoc(to, Math.min(state.doc.length, to + 2))
    if (beforeTwo === '$$' && afterTwo === '$$') {
      isWrappedOutside = false
    }
  }

  if (isWrappedInside) {
    // Unwrap from inside
    const inner = text.slice(prefix.length, text.length - suffix.length)
    view.dispatch({
      changes: { from, to, insert: inner },
      selection: { anchor: from, head: from + inner.length }
    })
  } else if (isWrappedOutside) {
    // Unwrap from outside
    view.dispatch({
      changes: [
        { from: from - prefix.length, to: from, insert: '' },
        { from: to, to: to + suffix.length, insert: '' }
      ],
      selection: { anchor: from - prefix.length, head: to - prefix.length }
    })
  } else {
    // Wrap
    view.dispatch({
      changes: [
        { from, insert: prefix },
        { from: to, insert: suffix }
      ],
      selection: { anchor: from + prefix.length, head: to + prefix.length }
    })
  }
  view.focus()
}

const INLINE_WRAPPERS = ['***', '___', '**', '__', '~~', '==', '%%', '*', '_', '`', '$']

/**
 * Strips paired inline markdown formatting wrappers cleanly without corrupting
 * snake_case identifiers or currency symbols.
 */
const stripInlineMarkdown = (input: string): string => {
  let result = input
  let prev = ''
  let guard = 0
  while (result !== prev && guard < 8) {
    prev = result
    guard++
    result = result
      .replace(/%%((?:(?!%%)[\s\S])+?)%%/g, '$1')
      .replace(/==((?:(?!==)[\s\S])+?)==/g, '$1')
      .replace(/~~((?:(?!~~)[\s\S])+?)~~/g, '$1')
      .replace(/\*\*\*((?:(?!\*\*\*)[\s\S])+?)\*\*\*/g, '$1')
      .replace(/\*\*((?:(?!\*\*)[\s\S])+?)\*\*/g, '$1')
      .replace(/__((?:(?!__)[\s\S])+?)__/g, '$1')
      .replace(/`([^`\n]+?)`/g, '$1')
      .replace(/(?<!\$)\$(?!\$)([^\n$]+?)(?<!\$)\$(?!\$)/g, '$1')
      .replace(/(?<!\*)\*(?!\*)([^*\n]+?)(?<!\*)\*(?!\*)/g, '$1')
      .replace(/(?<!\w)_([^_\n]+?)_(?!\w)/g, '$1')
  }
  return result
}

export const clearFormatting = (view: EditorView | null | undefined): void => {
  if (!view) return
  const { state } = view
  const s = state.selection.main
  let from = s.from
  let to = s.to

  // If no selection, operate on the current line so Clear Formatting always works
  if (from === to) {
    const line = state.doc.lineAt(from)
    from = line.from
    to = line.to
  }

  // Expand outward to capture immediately surrounding paired wrappers (e.g. selecting "word" inside "==word==")
  let expanded = true
  while (expanded) {
    expanded = false
    for (const marker of INLINE_WRAPPERS) {
      const len = marker.length
      if (from >= len && to + len <= state.doc.length) {
        const before = state.sliceDoc(from - len, from)
        const after = state.sliceDoc(to, to + len)
        if (before === marker && after === marker) {
          from -= len
          to += len
          expanded = true
          break
        }
      }
    }
  }

  const text = state.sliceDoc(from, to)
  const clean = stripInlineMarkdown(text)

  if (clean !== text) {
    view.dispatch({
      changes: { from, to, insert: clean },
      selection: { anchor: from, head: from + clean.length }
    })
  }
  view.focus()
}
