import { undo, redo } from '@codemirror/commands'
import type { EditorView } from '@codemirror/view'
import { getActiveShortcut, matchesShortcutEvent } from '../../../core/shortcuts/defaultShortcuts'
import { useSettingsStore } from '../../../core/store/SettingStore'
import { ImageWidget } from '../../media'
import { TableAutocomplete } from './tableAutocomplete'
import { openCellMenu, cellColIndex, cellRowIndex } from '../ui/tableMenu'
import { readModelFromDom } from '../data/tableModel'
import { isTableFormula } from '../data/tableFormula'
import { spliceTableOptions } from '../data/tableOptions'
import { parseCellInline, type TableInlineToken } from '../data/tableParser'
import { icons } from '../ui/tableIcons'
import { applyColumnSort } from '../data/tableSort'
import {
  findCurrentTableRange,
  placeCaretAtEnd,
  dispatchModel,
  dispatchModelFromDom,
  flushPendingTableDispatch,
  moveCellFocus,
  openTableLink
} from '../shared/tableShared'

interface TableCellElement extends HTMLTableCellElement {
  __view?: EditorView
  __disposeListeners?: () => void
  __setGridSelection?: (start: TableCellElement, end: TableCellElement) => void
  __getCoords?: (cell: TableCellElement) => { r: number; c: number } | null
  __getCellAt?: (row: number, column: number) => TableCellElement | null
}

interface TableCellHTMLElement extends HTMLElement {
  __view?: EditorView
}

function renderTextWithHighlight(text: string): Node {
  const pattern = window.__lumina_active_search_pattern
  if (!pattern || !text) return document.createTextNode(text)

  const regex = new RegExp(pattern.source, pattern.flags)
  regex.lastIndex = 0

  if (!regex.test(text)) return document.createTextNode(text)
  regex.lastIndex = 0

  const frag = document.createDocumentFragment()
  let lastIdx = 0
  let match
  while ((match = regex.exec(text)) !== null) {
    if (match[0].length === 0) {
      regex.lastIndex++
      continue
    }
    if (match.index > lastIdx) {
      frag.appendChild(document.createTextNode(text.slice(lastIdx, match.index)))
    }
    const mark = document.createElement('mark')
    mark.className = 'cm-searchMatch cm-table-search-match'
    mark.textContent = match[0]
    frag.appendChild(mark)
    lastIdx = match.index + match[0].length
  }
  if (lastIdx < text.length) {
    frag.appendChild(document.createTextNode(text.slice(lastIdx)))
  }
  return frag
}

export function buildCellSourceDom(
  raw: string,
  view?: EditorView,
  ownerCell?: HTMLElement | null
): DocumentFragment {
  const frag = document.createDocumentFragment()
  const tokens = parseCellInline(raw)
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]
    if (tok.type === 'image') {
      if (i === 0 || tokens[i - 1].type !== 'text') {
        frag.appendChild(document.createTextNode(''))
      }
      frag.appendChild(renderCellToken(tok, view, ownerCell))
      if (i === tokens.length - 1 || tokens[i + 1].type !== 'text') {
        frag.appendChild(document.createTextNode(''))
      }
    } else {
      frag.appendChild(renderCellToken(tok, view, ownerCell))
    }
  }
  return frag
}
export function renderCellToken(
  tok: TableInlineToken,
  view?: EditorView,
  ownerCell?: HTMLElement | null
): Node {
  if (tok.type === 'br') {
    return document.createElement('br')
  }
  if (tok.type === 'text') {
    return renderTextWithHighlight(tok.text)
  }
  if (tok.type === 'tag') {
    const span = document.createElement('span')
    span.className = 'cm-inline-tag'
    span.textContent = `#${tok.text}`
    return span
  }
  if (tok.type === 'mention') {
    const span = document.createElement('span')
    span.className = 'cm-inline-mention'
    span.textContent = `@${tok.text}`
    return span
  }
  if (tok.type === 'strong') {
    const wrap = document.createElement('span')
    wrap.className = 'cm-atomic-strong-wrap'
    wrap.appendChild(makeCellMark(tok.delim ?? ''))
    const inner = document.createElement('span')
    inner.className = 'cm-atomic-strong'
    inner.appendChild(renderTokensTo(tok.children, view))
    wrap.appendChild(inner)
    wrap.appendChild(makeCellMark(tok.delim ?? ''))
    return wrap
  }
  if (tok.type === 'code') {
    const wrap = document.createElement('span')
    wrap.className = 'cm-atomic-inline-code-wrap'
    wrap.appendChild(makeCellMark('`'))
    const inner = document.createElement('span')
    inner.className = 'cm-atomic-inline-code'
    inner.appendChild(renderTextWithHighlight(tok.text))
    wrap.appendChild(inner)
    wrap.appendChild(makeCellMark('`'))
    return wrap
  }
  if (tok.type === 'em') {
    const wrap = document.createElement('span')
    wrap.className = 'cm-atomic-em-wrap'
    wrap.appendChild(makeCellMark(tok.delim ?? ''))
    const inner = document.createElement('span')
    inner.className = 'cm-atomic-em'
    inner.appendChild(renderTokensTo(tok.children, view))
    wrap.appendChild(inner)
    wrap.appendChild(makeCellMark(tok.delim ?? ''))
    return wrap
  }
  if (tok.type === 'strike') {
    const wrap = document.createElement('span')
    wrap.className = 'cm-atomic-strike-wrap'
    wrap.appendChild(makeCellMark('~~'))
    const inner = document.createElement('span')
    inner.className = 'cm-atomic-strike'
    inner.appendChild(renderTokensTo(tok.children, view))
    wrap.appendChild(inner)
    wrap.appendChild(makeCellMark('~~'))
    return wrap
  }
  if (tok.type === 'highlight') {
    const wrap = document.createElement('span')
    wrap.className = 'cm-atomic-highlight-wrap'
    wrap.appendChild(makeCellMark('=='))
    const inner = document.createElement('span')
    inner.className = 'cm-highlight'
    inner.appendChild(renderTokensTo(tok.children, view))
    wrap.appendChild(inner)
    wrap.appendChild(makeCellMark('=='))
    return wrap
  }
  if (tok.type === 'wikilink') {
    const wrap = document.createElement('span')
    wrap.className = 'cm-atomic-link-wrap cm-atomic-wikilink-wrap'
    wrap.dataset.url = tok.url
    wrap.dataset.wikiLinkTarget = tok.url
    wrap.appendChild(makeCellMark('[['))
    const inner = document.createElement('span')
    inner.className = 'cm-atomic-link cm-atomic-wiki-link' // Use wiki-link to match CSS
    inner.dataset.url = tok.url
    inner.dataset.wikiLinkTarget = tok.url
    inner.appendChild(renderTokensTo(tok.textChildren, view))
    wrap.appendChild(inner)
    wrap.appendChild(makeCellMark(']]'))
    return wrap
  }
  if (tok.type === 'link') {
    // Link. Shape mirrors the outer-editor markup: `.cm-atomic-link` on
    // the visible text (picks up link color + external-link icon via
    // `::after`), faint marks for `[`, `]`, `(`, URL, `)`. `data-url`
    // lets the cell-source click handler open the right URL without
    // re-parsing.
    const wrap = document.createElement('span')
    wrap.className = 'cm-atomic-link-wrap'
    wrap.dataset.url = tok.url
    wrap.appendChild(makeCellMark('['))
    const inner = document.createElement('span')
    inner.className = 'cm-atomic-link'
    inner.appendChild(renderTokensTo(tok.textChildren, view))
    wrap.appendChild(inner)
    wrap.appendChild(makeCellMark(']'))
    wrap.appendChild(makeCellMark('('))
    const urlMark = makeCellMark(tok.url)
    urlMark.classList.add('cm-atomic-link-url')
    wrap.appendChild(urlMark)
    wrap.appendChild(makeCellMark(')'))
    // Real, clickable external-link icon. A CSS `::after` pseudo can't
    // receive a click (no event target), so the icon is its own
    // non-editable element; the source's delegated click handler opens
    // the URL. `contenteditable=false` keeps it out of caret navigation
    // and out of the cell's serialized text.
    const icon = document.createElement('span')
    icon.className = 'cm-atomic-link-icon'
    icon.setAttribute('aria-hidden', 'true')
    wrap.appendChild(icon)
    return wrap
  }

  if (tok.type === 'image') {
    const wrap = document.createElement('span')
    wrap.className = 'cm-atomic-image-wrap'
    wrap.setAttribute('contenteditable', 'false')
    const markSpan = makeCellMark(tok.raw)
    wrap.appendChild(markSpan)

    if (view) {
      let lastKnownRaw = tok.raw
      const onUpdate = (newText: string) => {
        markSpan.textContent = newText
        // `source.blur()` runs renderCellSourceDecorated() when opening the image lightbox,
        // which detaches the original `wrap` node. Always fall back to the persistent `ownerCell`
        // so lightbox renames still update the live table cell and Markdown document!
        const cell = (wrap.closest('th, td') as HTMLElement | null) || ownerCell || null
        if (cell) {
          const sourceEl = cell.querySelector<HTMLElement>('.cm-atomic-table-cell-source')
          if (!sourceEl) return

          let text = ''
          if (wrap.isConnected) {
            for (const child of sourceEl.childNodes) {
              if (child.nodeType === Node.TEXT_NODE) text += child.nodeValue ?? ''
              else if (child instanceof HTMLBRElement) text += '<br>'
              else if (child instanceof Element && child.classList.contains('cm-atomic-image-wrap')) {
                const mark = child.querySelector('.cm-atomic-mark')
                if (mark) text += mark.textContent
              } else text += child.textContent
            }
          } else {
            const currentRaw = (cell as TableCellElement).dataset.raw ?? ''
            if (lastKnownRaw && currentRaw.includes(lastKnownRaw)) {
              text = currentRaw.replace(lastKnownRaw, newText)
            } else {
              // Fallback: match by image URL if alt text changed earlier while detached
              const escapedUrl = tok.url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
              const urlRe = new RegExp(`!\\[[^\\]]*\\]\\(${escapedUrl}\\)`)
              text = urlRe.test(currentRaw) ? currentRaw.replace(urlRe, newText) : currentRaw
            }
          }

          lastKnownRaw = newText
          ;(cell as TableCellElement).dataset.raw = text

          // FORCE the DOM to rebuild immediately so the updated image/caption appears right away
          renderCellSourceDecorated(sourceEl)

          dispatchModelFromDom(view, cell, { immediate: true })
        }
      }
      const widget = new ImageWidget(tok.alt, tok.url, 0, tok.raw.length, onUpdate, false)
      const dom = widget.toDOM(view)
      wrap.appendChild(dom)
    }
    return wrap
  }

  return document.createTextNode('')
}
export function renderTokensTo(tokens: TableInlineToken[], view?: EditorView): DocumentFragment {
  const frag = document.createDocumentFragment()
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]
    if (tok.type === 'image') {
      // Ensure editable text slots exist before and after every image widget so users
      // can always place a caret and type above or below an image in an empty cell.
      if (i === 0 || tokens[i - 1].type !== 'text') {
        frag.appendChild(document.createTextNode(''))
      }
      frag.appendChild(renderCellToken(tok, view))
      if (i === tokens.length - 1 || tokens[i + 1].type !== 'text') {
        frag.appendChild(document.createTextNode(''))
      }
    } else {
      frag.appendChild(renderCellToken(tok, view))
    }
  }
  return frag
}
export function makeCellMark(text: string): HTMLSpanElement {
  const el = document.createElement('span')
  el.className = 'cm-atomic-mark'
  el.textContent = text
  return el
}
// Render a cell source element in its decorated form. Safe to call
// multiple times — overwrites whatever was there.
//
// Marks start collapsed: all `.cm-atomic-mark` descendants (delimiters
// like `**`, `_`, `~~`, `[`, `]`, `(`, `)`, and URL text) are hidden
// via CSS by default. When the caret enters a mark wrap, JS adds an
// `active` class that reveals that wrap's delimiters — mirroring the
// outer editor's cursor-inside-link unfold for every inline mark.
export function renderCellSourceDecorated(source: HTMLElement): void {
  const raw = source.parentElement?.dataset.raw ?? ''
  if (isTableFormula(raw)) {
    source.textContent = raw
    return
  }
  const view = (source.parentElement as TableCellHTMLElement | null)?.__view
  source.replaceChildren(buildCellSourceDom(raw, view, source.parentElement))
}
// Caret utilities — encode positions as character offsets within the
// element's textContent so we can survive the full-DOM re-render that
// follows every keystroke (new marks need to decorate immediately;
// the whole tree rebuilds from scratch).
export function getCaretCharOffset(container: HTMLElement): number | null {
  const selection = container.ownerDocument?.defaultView?.getSelection()
  if (!selection || selection.rangeCount === 0) return null
  const range = selection.getRangeAt(0)
  if (!container.contains(range.startContainer)) return null
  const pre = range.cloneRange()
  pre.selectNodeContents(container)
  pre.setEnd(range.startContainer, range.startOffset)
  return pre.toString().length
}
export function setCaretCharOffset(container: HTMLElement, offset: number): void {
  const doc = container.ownerDocument
  const win = doc?.defaultView
  if (!win) return
  const sel = win.getSelection()
  if (!sel) return
  const range = doc.createRange()
  let chars = 0
  let found = false
  function traverse(node: Node): void {
    if (found) return
    if (node.nodeType === 3) {
      const next = chars + (node as Text).length
      if (offset <= next) {
        range.setStart(node, offset - chars)
        range.setEnd(node, offset - chars)
        found = true
      }
      chars = next
    } else {
      for (let i = 0; i < node.childNodes.length; i++) traverse(node.childNodes[i])
    }
  }
  traverse(container)
  if (!found) {
    range.selectNodeContents(container)
    range.collapse(false)
  }
  sel.removeAllRanges()
  sel.addRange(range)
}

export function restoreFocusAfterHistory(
  view: EditorView,
  cell: TableCellElement,
  source: HTMLElement | null,
  action: () => void
): void {
  // Flush any pending debounced table edit before undo/redo so history operates on the latest cell edit
  flushPendingTableDispatch()

  const wrap = cell?.closest
    ? (cell.closest('.cm-atomic-table') as TableCellElement | null)
    : null
  const allTablesBefore = view?.dom
    ? Array.from(view.dom.querySelectorAll<TableCellElement>('.cm-atomic-table'))
    : []
  const tableIdx = wrap ? Math.max(0, allTablesBefore.indexOf(wrap)) : 0

  const tr = cell?.closest ? cell.closest('tr') : null
  const isHeader = cell?.tagName === 'TH'
  const rows = wrap ? Array.from(wrap.querySelectorAll(isHeader ? 'thead tr' : 'tbody tr')) : []
  const rowIdx = isHeader ? 0 : Math.max(0, tr ? rows.indexOf(tr) : -1)
  const cells = tr ? Array.from(tr.querySelectorAll('th, td')) : []
  const colIdx = Math.max(0, cells.indexOf(cell))
  const offset = source ? getCaretCharOffset(source) || 0 : 0

  // Capture BOTH CodeMirror's scrollDOM and Lumina's outer .editor-scroller container
  const scroller = view?.scrollDOM
  const outerScroller = view?.dom?.closest?.('.editor-scroller') as HTMLElement | null
  const scrollTop = scroller ? scroller.scrollTop : 0
  const scrollLeft = scroller ? scroller.scrollLeft : 0
  const outerScrollTop = outerScroller ? outerScroller.scrollTop : 0
  const outerScrollLeft = outerScroller ? outerScroller.scrollLeft : 0

  const restoreScroll = () => {
    if (scroller) {
      scroller.scrollTop = scrollTop
      scroller.scrollLeft = scrollLeft
    }
    if (outerScroller) {
      outerScroller.scrollTop = outerScrollTop
      outerScroller.scrollLeft = outerScrollLeft
    }
  }

  action()
  restoreScroll()

  const restoreTargetCell = () => {
    restoreScroll()

    let targetWrap = wrap && document.body.contains(wrap) ? wrap : null
    if (!targetWrap && view?.dom) {
      const tables = Array.from(view.dom.querySelectorAll<TableCellElement>('.cm-atomic-table'))
      targetWrap = tables[Math.min(tableIdx, Math.max(0, tables.length - 1))] || null
    }

    if (targetWrap) {
      const trs = Array.from(
        targetWrap.querySelectorAll<HTMLTableRowElement>(isHeader ? 'thead tr' : 'tbody tr')
      )
      const targetTr = trs[Math.max(0, Math.min(rowIdx, trs.length - 1))]
      if (targetTr) {
        const targetCells = Array.from(targetTr.querySelectorAll<HTMLTableCellElement>('th, td'))
        const targetCell = targetCells[Math.max(0, Math.min(colIdx, targetCells.length - 1))]
        if (targetCell) {
          const newSource = targetCell.querySelector<HTMLElement>('.cm-atomic-table-cell-source')
          if (newSource) {
            newSource.focus({ preventScroll: true })
            const len = (newSource.textContent || '').length
            setCaretCharOffset(newSource, Math.min(offset, len))
            updateActiveMarkForSource(newSource)
          }
        }
      }
    }
    restoreScroll()
  }

  view.requestMeasure({
    read: () => null,
    write: () => {
      restoreTargetCell()
      requestAnimationFrame(restoreScroll)
    }
  })
}
export const MARK_WRAP_CLASSES = [
  'cm-atomic-strong-wrap',
  'cm-atomic-em-wrap',
  'cm-atomic-strike-wrap',
  'cm-atomic-highlight-wrap',
  'cm-atomic-inline-code-wrap',
  'cm-atomic-image-wrap'
]
function isMarkWrap(el: Element): boolean {
  for (const c of MARK_WRAP_CLASSES) if (el.classList.contains(c)) return true
  return false
}
// Reveal the delimiters of whatever mark wrap(s) contain the caret,
// and collapse every other wrap in this cell. Walks from the caret
// anchor up to the source element, flagging every ancestor mark wrap
// so nested marks (bold-containing-italic) all reveal together — the
// user sees the full structure around their caret.
export function updateActiveMarkForSource(source: HTMLElement): void {
  // Clear existing `active` classes within this cell only — other
  // cells track their own state via their own focus lifecycle.
  for (const el of source.querySelectorAll('.active')) {
    el.classList.remove('active')
  }
  const doc = source.ownerDocument
  if (!doc) return
  const selection = doc.defaultView?.getSelection()
  if (!selection || selection.rangeCount === 0) return

  const activateAncestors = (startNode: Node | null) => {
    let node: Node | null = startNode
    while (node && node !== source) {
      if (node instanceof Element && isMarkWrap(node)) {
        node.classList.add('active')
      }
      node = node.parentNode as Node | null
    }
  }

  const activateAdjacentBoundary = (node: Node | null, offset: number) => {
    if (!node || !source.contains(node)) return
    if (node === source) {
      const childAt = source.childNodes[offset]
      const childBefore = offset > 0 ? source.childNodes[offset - 1] : null
      if (childAt instanceof Element && isMarkWrap(childAt)) childAt.classList.add('active')
      if (childBefore instanceof Element && isMarkWrap(childBefore)) childBefore.classList.add('active')
      return
    }
    if (node.nodeType === Node.TEXT_NODE) {
      const len = (node.nodeValue || '').length
      if (offset === 0 && node.previousSibling instanceof Element && isMarkWrap(node.previousSibling)) {
        node.previousSibling.classList.add('active')
      }
      if (offset >= len && node.nextSibling instanceof Element && isMarkWrap(node.nextSibling)) {
        node.nextSibling.classList.add('active')
      }
    }
  }

  const anchor = selection.anchorNode
  const focus = selection.focusNode
  if ((!anchor || !source.contains(anchor)) && (!focus || !source.contains(focus))) return

  if (anchor && source.contains(anchor)) {
    activateAncestors(anchor)
    activateAdjacentBoundary(anchor, selection.anchorOffset)
  }
  if (focus && source.contains(focus)) {
    activateAncestors(focus)
    activateAdjacentBoundary(focus, selection.focusOffset)
  }

  // If the user has a non-collapsed selection, reveal any mark wrap intersecting it
  const range = selection.getRangeAt(0)
  if (!range.collapsed) {
    for (const cls of MARK_WRAP_CLASSES) {
      source.querySelectorAll('.' + cls).forEach((wrap) => {
        try {
          if (range.intersectsNode(wrap)) {
            wrap.classList.add('active')
          }
        } catch {
          // Ignore detached nodes
        }
      })
    }
  }
}

let tableSelectionSyncInstalled = false
function ensureTableSelectionSync(): void {
  if (tableSelectionSyncInstalled || typeof document === 'undefined') return
  tableSelectionSyncInstalled = true
  let saved: { source: HTMLElement; start: number; end: number } | null = null
  let windowActive = true
  document.addEventListener('selectionchange', () => {
    if (!windowActive) return
    const active = document.activeElement
    if (active instanceof HTMLElement && active.classList.contains('cm-atomic-table-cell-source')) {
      const offsets = getSelectionCharOffsets(active)
      if (offsets) saved = { source: active, ...offsets }
      updateActiveMarkForSource(active)
    }
  })
  document.addEventListener('focusin', (event) => {
    if (windowActive && event.target instanceof Element &&
      !event.target.classList.contains('cm-atomic-table-cell-source')) saved = null
  })
  window.addEventListener('blur', () => {
    windowActive = false
    const active = document.activeElement
    if (!(active instanceof HTMLElement) || !active.classList.contains('cm-atomic-table-cell-source')) {
      if (active !== document.body) saved = null
      return
    }
    const offsets = getSelectionCharOffsets(active)
    if (offsets) saved = { source: active, ...offsets }
  })
  window.addEventListener('focus', () => {
    const previous = saved
    if (!previous) { windowActive = true; return }
    requestAnimationFrame(() => {
      const active = document.activeElement
      windowActive = true
      if (!previous.source.isConnected || (active !== previous.source && active !== document.body)) return
      previous.source.focus({ preventScroll: true })
      setSelectionCharOffsets(previous.source, previous.start, previous.end)
      updateActiveMarkForSource(previous.source)
    })
  })
}

export function extractCellSourceText(el: HTMLElement): string {
  let text = ''
  for (const child of el.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) {
      text += child.nodeValue ?? ''
    } else if (child instanceof HTMLBRElement) {
      text += '<br>'
    } else if (child instanceof Element && child.classList.contains('cm-atomic-image-wrap')) {
      const mark = child.querySelector('.cm-atomic-mark')
      if (mark) text += mark.textContent ?? ''
    } else {
      text += child.textContent ?? ''
    }
  }
  return text
}

export function getSelectionCharOffsets(root: HTMLElement): { start: number; end: number } | null {
  const doc = root.ownerDocument
  const win = doc?.defaultView
  const sel = win?.getSelection()
  if (!sel || sel.rangeCount === 0) return null
  const range = sel.getRangeAt(0)
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null
  const preStart = doc.createRange()
  preStart.selectNodeContents(root)
  preStart.setEnd(range.startContainer, range.startOffset)
  const start = preStart.toString().length

  const preEnd = doc.createRange()
  preEnd.selectNodeContents(root)
  preEnd.setEnd(range.endContainer, range.endOffset)
  const end = preEnd.toString().length
  return start <= end ? { start, end } : { start: end, end: start }
}

export function setSelectionCharOffsets(
  root: HTMLElement,
  startOffset: number,
  endOffset: number
): void {
  const doc = root.ownerDocument
  const win = doc?.defaultView
  const sel = win?.getSelection()
  if (!sel) return
  const clampStart = Math.max(0, startOffset)
  const clampEnd = Math.max(clampStart, endOffset)
  const isCollapsed = clampStart === clampEnd
  let remainingStart = clampStart
  let remainingEnd = clampEnd
  let startNode: Node | null = null
  let startPos = 0
  let endNode: Node | null = null
  let endPos = 0

  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let node: Node | null
  while ((node = walker.nextNode())) {
    const len = (node.nodeValue || '').length
    if (!startNode) {
      // For non-collapsed selections, prefer offset 0 of the next text node over
      // offset === len of a preceding `.cm-atomic-mark` text node so the range lands
      // cleanly inside the inner styled span (e.g. `.cm-highlight`).
      if (isCollapsed ? remainingStart <= len : remainingStart < len) {
        startNode = node
        startPos = remainingStart
      } else {
        remainingStart -= len
      }
    }
    if (!endNode) {
      if (remainingEnd <= len) {
        endNode = node
        endPos = remainingEnd
        break
      } else {
        remainingEnd -= len
      }
    }
  }

  if (startNode && endNode) {
    const range = doc.createRange()
    range.setStart(startNode, startPos)
    range.setEnd(endNode, endPos)
    sel.removeAllRanges()
    sel.addRange(range)
  } else {
    setCaretCharOffset(root, clampEnd)
  }
}

/**
 * Unified inline mark toggle for table cells (used by keyboard shortcuts,
 * auto-wrap surround keys, and the floating table formatting toolbar).
 * Always re-decorates the cell immediately, restores exact selection/caret,
 * reveals active delimiters, and syncs to the CodeMirror document.
 */
export function toggleCellInlineMark(
  source: HTMLElement,
  open: string,
  close: string = open
): boolean {
  const offsets = getSelectionCharOffsets(source)
  if (!offsets) return false
  const text = extractCellSourceText(source)
  const { start, end } = offsets
  const cell = source.closest('th, td') as TableCellElement | null
  const view = cell?.__view

  const applyNext = (next: string, nextStart: number, nextEnd: number): boolean => {
    if (cell) {
      cell.dataset.raw = next
    }
    renderCellSourceDecorated(source)
    if (nextStart === nextEnd) {
      setCaretCharOffset(source, nextStart)
    } else {
      setSelectionCharOffsets(source, nextStart, nextEnd)
    }
    updateActiveMarkForSource(source)
    if (view && cell) {
      dispatchModelFromDom(view, cell)
    }
    return true
  }

  // 1. Collapsed caret: insert empty pair and place caret inside
  if (start === end) {
    const next = text.slice(0, start) + open + close + text.slice(end)
    return applyNext(next, start + open.length, start + open.length)
  }

  const selected = text.slice(start, end)
  const isSingleStar = open === '*' && close === '*'

  // 2. Selected text itself includes the delimiters (e.g. `==word==` or `== word ==`)
  const trimmed = selected.trim()
  if (
    trimmed.startsWith(open) &&
    trimmed.endsWith(close) &&
    trimmed.length > open.length + close.length &&
    !(isSingleStar && trimmed.startsWith('**') && trimmed.endsWith('**'))
  ) {
    const leadIdx = selected.indexOf(trimmed)
    const leading = selected.slice(0, leadIdx)
    const trailing = selected.slice(leadIdx + trimmed.length)
    const inner = trimmed.slice(open.length, trimmed.length - close.length)
    const replacement = leading + inner + trailing
    const next = text.slice(0, start) + replacement + text.slice(end)
    return applyNext(next, start + leading.length, start + leading.length + inner.length)
  }

  // 3. Delimiters sit immediately outside the selection (e.g. `==|word|==`)
  const before = text.slice(Math.max(0, start - open.length), start)
  const after = text.slice(end, Math.min(text.length, end + close.length))
  // For single `*` (Italic shortcut), don't unwrap `**word**` (even number of `*` on both sides)
  let canUnwrapOutside = before === open && after === close
  if (canUnwrapOutside && isSingleStar) {
    let lead = 0
    while (start - lead - 1 >= 0 && text[start - lead - 1] === '*') lead++
    let trail = 0
    while (end + trail < text.length && text[end + trail] === '*') trail++
    if (lead % 2 === 0 || trail % 2 === 0) canUnwrapOutside = false
  }

  if (canUnwrapOutside) {
    const next = text.slice(0, start - open.length) + selected + text.slice(end + close.length)
    return applyNext(next, start - open.length, end - open.length)
  }

  // 4. Delimiters sit outside with inner padding spaces (e.g. `== |word| ==`)
  let expStart = start
  while (expStart > 0 && (text[expStart - 1] === ' ' || text[expStart - 1] === '\t')) {
    expStart--
  }
  let expEnd = end
  while (expEnd < text.length && (text[expEnd] === ' ' || text[expEnd] === '\t')) {
    expEnd++
  }
  if (
    (expStart < start || expEnd > end) &&
    expStart >= open.length &&
    expEnd + close.length <= text.length
  ) {
    const padBefore = text.slice(expStart - open.length, expStart)
    const padAfter = text.slice(expEnd, expEnd + close.length)
    const canUnwrapPadded =
      padBefore === open &&
      padAfter === close &&
      !(isSingleStar && text.slice(Math.max(0, expStart - 2), expStart) !== '**')
    if (canUnwrapPadded) {
      const next =
        text.slice(0, expStart - open.length) +
        text.slice(expStart, expEnd) +
        text.slice(expEnd + close.length)
      return applyNext(next, start - open.length, end - open.length)
    }
  }

  // 5. Wrap selection and keep inner text selected
  const next = text.slice(0, start) + open + selected + close + text.slice(end)
  return applyNext(next, start + open.length, end + open.length)
}
export function clearActiveMarksInSource(source: HTMLElement): void {
  for (const el of source.querySelectorAll('.active')) {
    el.classList.remove('active')
  }
}

export function disposeCellListeners(root: Element): void {
  const cells = [
    ...(root.matches('td, th') ? [root] : []),
    ...Array.from(root.querySelectorAll('td, th'))
  ]
  for (const cell of cells) {
    ;(cell as TableCellElement).__disposeListeners?.()
  }
}

// ---- position resolution --------------------------------------------
// posAtDOM on a block-replace widget returns the start of the replaced
// range. Walk the tree from there to find the enclosing Table node so
// our dispatch targets the current range (positions shift as the user
// types — we can't rely on the from/to captured at widget creation).
export function makeCell(tag: 'th' | 'td', text: string, view: EditorView): TableCellElement {
  ensureTableSelectionSync()
  const cell = document.createElement(tag) as TableCellElement
  const cellListenerController = new AbortController()
  const cellListenerOptions: AddEventListenerOptions = { signal: cellListenerController.signal }
  cell.__disposeListeners = () => cellListenerController.abort()
  cell.dataset.raw = text
  cell.__view = view
  // The cell itself is not contenteditable — only the inner source
  // element is. This keeps the image preview strictly visual (no
  // phantom caret positions around images) while the source text
  // stays in a dedicated editable box above it.
  const source = document.createElement('div')
  source.className = 'cm-atomic-table-cell-source'
  source.dataset.placeholder = 'Empty cell'
  source.contentEditable = view.state.readOnly ? 'false' : 'true'
  source.spellcheck = true
  // Decorated DOM on mount. Delimiters (`.cm-atomic-mark`) are
  // `display: none` by default — the caret can't navigate into them,
  // the reader sees a clean rendered view. When the caret enters a
  // mark wrap, JS adds `.active` to reveal that wrap's delimiters —
  // matching the outer-editor cursor-inside-link unfold, applied
  // uniformly to every inline mark inside cells.
  cell.appendChild(source)
  renderCellSourceDecorated(source)

  if (tag === 'th') {
    const sortBtn = document.createElement('button')
    sortBtn.type = 'button'
    sortBtn.className = 'cm-table-header-sort-btn'
    sortBtn.setAttribute('data-tooltip', 'Sort Column (A-Z / 0-9)')
    sortBtn.setAttribute('data-tooltip-pos', 'top')
    sortBtn.innerHTML = icons.sortAsc
    sortBtn.contentEditable = 'false'

    const handleSort = (e: MouseEvent) => {
      e.preventDefault()
      e.stopPropagation()
      const currentView = cell.__view || view
      const wrap = cell.closest('.cm-atomic-table') as TableCellElement | null
      if (!wrap || !currentView || currentView.state.readOnly) return

      const colIdx = cellColIndex(cell)
      if (colIdx < 0) return

      const currentDir = cell.dataset.sortDir || 'none'
      const nextDir = currentDir === 'asc' ? 'desc' : 'asc'

      // Reset sort indicator on all other th cells in this table
      const allThs = wrap.querySelectorAll('th')
      allThs.forEach((otherTh) => {
        if (otherTh !== cell) {
          otherTh.dataset.sortDir = ''
          const btn = otherTh.querySelector('.cm-table-header-sort-btn')
          if (btn) {
            btn.innerHTML = icons.sortAsc
            btn.classList.remove('active')
          }
        }
      })

      cell.dataset.sortDir = nextDir
      sortBtn.classList.add('active')
      sortBtn.innerHTML = nextDir === 'asc' ? icons.sortAsc : icons.sortDesc
      sortBtn.setAttribute(
        'data-tooltip',
        nextDir === 'asc'
          ? 'Sorted Ascending (Click for Descending)'
          : 'Sorted Descending (Click for Ascending)'
      )

      applyColumnSort(currentView, wrap, colIdx, nextDir)
    }

    sortBtn.addEventListener('mousedown', handleSort, cellListenerOptions)
    sortBtn.addEventListener('click', handleSort, cellListenerOptions)

    cell.appendChild(sortBtn)
  }

  const extractSourceText = (el: HTMLElement): string => {
    let text = ''
    for (const child of el.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        text += child.nodeValue
      } else if (child instanceof HTMLBRElement) {
        text += '<br>'
      } else if (child instanceof Element && child.classList.contains('cm-atomic-image-wrap')) {
        const mark = child.querySelector('.cm-atomic-mark')
        if (mark) text += mark.textContent
      } else {
        text += child.textContent
      }
    }
    return text || ''
  }

  // Commit the cell's current DOM text to `dataset.raw` and push the change
  // into the document. To keep typing light and instant without DOM thrashing
  // or caret jumps, we avoid tearing down the contenteditable DOM on every keypress.
  // Full decorated rebuild runs on blur, paste, compositionend, or image widgets.
  let currentCellText = cell.dataset.raw
  const commit = (forceDecorate = false) => {
    const newText = extractSourceText(source)
    if (currentCellText !== newText) {
      currentCellText = newText
      cell.dataset.raw = newText
    }
    const hasImageWidget = source.querySelector('.cm-atomic-image-wrap')
    if (forceDecorate || hasImageWidget) {
      const offset = getCaretCharOffset(source) ?? 0
      renderCellSourceDecorated(source)
      if (offset != null) setCaretCharOffset(source, offset)
      updateActiveMarkForSource(source)
    }
    dispatchModelFromDom(view, cell)
  }

  const autocomplete = new TableAutocomplete(
    source,
    cell,
    commit,
    getCaretCharOffset,
    setCaretCharOffset
  )
  cell.__disposeListeners = () => {
    cellListenerController.abort()
    autocomplete.close()
  }

  // IME / dead-key composition. `commit` rebuilds the contenteditable
  // DOM, and doing that mid-composition cancels the composition session
  // — dropping CJK input, accented characters, and dictation. Suppress
  // every update while composing and run one commit when it ends.
  let composing = false
  source.addEventListener(
    'compositionstart',
    () => {
      composing = true
    },
    cellListenerOptions
  )
  source.addEventListener(
    'compositionend',
    () => {
      composing = false
      commit(true)
    },
    cellListenerOptions
  )

  source.addEventListener(
    'input',
    (event) => {
      if (composing || event.isComposing) return
      const inputEvent = event as InputEvent
      const data = inputEvent.data ?? ''
      const isDeleting = inputEvent.inputType?.startsWith('delete') ?? false
      const hasExistingMarks = Boolean(source.querySelector('.cm-atomic-mark'))
      // Immediately decorate when typing a closing Markdown delimiter (`==`, `**`, `*`, `_`, `~~`, `` ` ``, `]]`, `)`)
      // or when editing/deleting inside an existing inline mark so highlights & bold render live without needing to blur.
      const shouldDecorateNow = !isTableFormula(source.textContent ?? '') &&
        (/[=*_~`\])]/.test(data) || (isDeleting && hasExistingMarks))
      commit(shouldDecorateNow)
      if (!shouldDecorateNow) {
        updateActiveMarkForSource(source)
      }
      autocomplete.handleInput()
    },
    cellListenerOptions
  )
  // Paste: drop clipboard content in as a single line of plain text.
  // Without this, pasted rich HTML, newlines, or pipes land in the cell
  // verbatim; newlines and `|` corrupt the row. We flatten whitespace
  // and strip markup here, and `escapeCell` neutralizes any literal `|`
  // on serialize.
  source.addEventListener(
    'paste',
    async (event) => {
      const files = Array.from(event.clipboardData?.files || [])
      const imageFiles = files.filter((f) => f.type.startsWith('image/'))

      if (imageFiles.length > 0) {
        event.preventDefault()
        event.stopPropagation()

        const file = imageFiles[0]
        try {
          const arrayBuffer = await file.arrayBuffer()
          const uint8Array = new Uint8Array(arrayBuffer)

          const ext = file.type.split('/')[1] || 'png'
          const filename =
            file.name === 'image.png' || file.name === 'image.jpeg'
              ? `Pasted image ${Date.now()}.${ext}`
              : file.name

          const relativePath = await window.api.saveImage(uint8Array, filename)
          if (relativePath) {
            const markdownToInsert = `![${filename}](${relativePath})`
            document.execCommand('insertText', false, markdownToInsert)
          }
        } catch (error) {
          console.error('Failed to save pasted image in table:', error)
        }
        return
      }

      event.preventDefault()
      const text = (event.clipboardData?.getData('text/plain') ?? '').replace(/\s+/g, ' ').trim()
      document.execCommand('insertText', false, text)
    },
    cellListenerOptions
  )
  // Caret-position listeners. `focus` / `mouseup` / `keyup` cover the
  // three ways the caret can land in a new mark without firing an
  // input event (click-to-place, arrow-key nav, tab-into-cell). The
  // update is idempotent — redundant calls cost nothing.
  source.addEventListener(
    'focus',
    () => {
      view.dom.classList.add('cm-table-focused')
      updateActiveMarkForSource(source)
    },
    cellListenerOptions
  )
  source.addEventListener('mouseup', () => {
    updateActiveMarkForSource(source)
    requestAnimationFrame(() => updateActiveMarkForSource(source))
  }, cellListenerOptions)
  source.addEventListener('click', () => updateActiveMarkForSource(source), cellListenerOptions)
  source.addEventListener('keyup', () => updateActiveMarkForSource(source), cellListenerOptions)

  source.addEventListener(
    'blur',
    () => {
      flushPendingTableDispatch()
      requestAnimationFrame(() => {
        const activeElement = document.activeElement
        if (
          !activeElement ||
          !view.dom.contains(activeElement) ||
          !activeElement.closest('.cm-atomic-table')
        ) {
          view.dom.classList.remove('cm-table-focused')
        }
      })
      const textVal = extractSourceText(source)
      cell.dataset.raw = textVal
      renderCellSourceDecorated(source)
      clearActiveMarksInSource(source)
      autocomplete.close()
    },
    cellListenerOptions
  )
  const SURROUND_PAIRS: Record<string, [string, string]> = {
    '`': ['`', '`'],
    '"': ['"', '"'],
    "'": ["'", "'"],
    '(': ['(', ')'],
    '[': ['[', ']'],
    '{': ['{', '}'],
    '*': ['*', '*'],
    '_': ['_', '_'],
    '~': ['~~', '~~'],
    '=': ['==', '==']
  }

  const toggleCellWrapAroundSelection = (open: string, close: string = open): boolean => {
    const ok = toggleCellInlineMark(source, open, close)
    if (ok) {
      currentCellText = cell.dataset.raw ?? ''
    }
    return ok
  }

  const handleSurroundOrPairKey = (event: KeyboardEvent): boolean => {
    if (event.ctrlKey || event.metaKey || event.altKey) return false
    if (isTableFormula(source.textContent ?? '') || event.key === '=') return false
    const pair = SURROUND_PAIRS[event.key]
    if (!pair) return false

    const doc = source.ownerDocument
    const win = doc?.defaultView
    const sel = win?.getSelection()
    if (!sel || sel.rangeCount === 0) return false
    const range = sel.getRangeAt(0)
    const [open, close] = pair

    // Non-collapsed selection: ALWAYS surround instead of deleting the selected word!
    if (!range.collapsed) {
      // Pressing `*` on a selection cycles *word* -> **word** -> ***word*** -> word (matching Obsidian & Editor)
      if (event.key === '*') {
        const offsets = getSelectionCharOffsets(source)
        if (offsets && offsets.start < offsets.end) {
          const raw = extractCellSourceText(source)
          let sym = 0
          while (
            offsets.start - sym - 1 >= 0 &&
            offsets.end + sym < raw.length &&
            raw[offsets.start - sym - 1] === '*' &&
            raw[offsets.end + sym] === '*'
          ) {
            sym++
          }
          const next =
            sym >= 3
              ? raw.slice(0, offsets.start - sym) +
                raw.slice(offsets.start, offsets.end) +
                raw.slice(offsets.end + sym)
              : raw.slice(0, offsets.start) +
                '*' +
                raw.slice(offsets.start, offsets.end) +
                '*' +
                raw.slice(offsets.end)
          const delta = sym >= 3 ? -sym : 1
          cell.dataset.raw = next
          currentCellText = next
          renderCellSourceDecorated(source)
          setSelectionCharOffsets(source, offsets.start + delta, offsets.end + delta)
          updateActiveMarkForSource(source)
          dispatchModelFromDom(view, cell)
          event.preventDefault()
          event.stopPropagation()
          return true
        }
      }
      if (toggleCellWrapAroundSelection(open, close)) {
        event.preventDefault()
        event.stopPropagation()
        return true
      }
      return false
    }

    // Collapsed caret: keep smooth auto-pairing / skip-over for backtick, quotes, and brackets
    if (event.key === '`') {
      const text = source.textContent || ''
      const offset = getCaretCharOffset(source) ?? 0
      if (offset < text.length && text[offset] === '`') {
        setCaretCharOffset(source, offset + 1)
        updateActiveMarkForSource(source)
        event.preventDefault()
        event.stopPropagation()
        return true
      }
      const newText = text.slice(0, offset) + '``' + text.slice(offset)
      source.textContent = newText
      commit(true)
      setCaretCharOffset(source, offset + 1)
      updateActiveMarkForSource(source)
      event.preventDefault()
      event.stopPropagation()
      return true
    }

    if (event.key === '"' || event.key === "'" || event.key === '(' || event.key === '[' || event.key === '{') {
      const text = source.textContent || ''
      const offset = getCaretCharOffset(source) ?? 0
      const nextChar = offset < text.length ? text[offset] : ''
      const prevChar = offset > 0 ? text[offset - 1] : ''
      // Skip over closing quote if caret is right before it
      if ((event.key === '"' || event.key === "'") && nextChar === event.key) {
        setCaretCharOffset(source, offset + 1)
        event.preventDefault()
        event.stopPropagation()
        return true
      }
      // Don't auto-pair apostrophe inside words like don't / it's
      if (event.key === "'" && /\w/.test(prevChar)) return false
      // Only auto-pair when next char is end-of-cell, whitespace, or closing punctuation
      if (!nextChar || /[\s)\]}.,;:!?]/.test(nextChar)) {
        const newText = text.slice(0, offset) + open + close + text.slice(offset)
        source.textContent = newText
        commit(true)
        setCaretCharOffset(source, offset + 1)
        updateActiveMarkForSource(source)
        event.preventDefault()
        event.stopPropagation()
        return true
      }
    }

    return false
  }
  const handleTabKey = (event: KeyboardEvent) => {
    if (event.key === 'Tab') {
      event.preventDefault()
      event.stopPropagation()
      moveCellFocus(view, cell, event.shiftKey ? -1 : 1)
      return
    }
  }
  const handleEnterKey = (event: KeyboardEvent) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      event.stopPropagation()

      // Ctrl+Enter / Cmd+Enter: create a clean 2-gap spacing directly below the table and place cursor on it
      if (event.ctrlKey || event.metaKey) {
        const wrap = cell.closest('.cm-atomic-table') as TableCellElement | null
        const range = wrap ? findCurrentTableRange(view, wrap) : null
        if (range) {
          source.blur()
          const doc = view.state.doc
          const endPos = range.to
          let insertText = '\n\n'
          let targetPos = endPos + 2

          // If there is already a newline directly after the table
          if (endPos < doc.length && doc.sliceString(endPos, endPos + 1) === '\n') {
            if (endPos + 1 < doc.length && doc.sliceString(endPos + 1, endPos + 2) === '\n') {
              targetPos = endPos + 2
              view.dispatch({
                selection: { anchor: targetPos, head: targetPos },
                scrollIntoView: true
              })
              view.focus()
              return
            } else {
              insertText = '\n'
              targetPos = endPos + 2
            }
          }

          view.dispatch({
            changes: { from: endPos, to: endPos, insert: insertText },
            selection: { anchor: targetPos, head: targetPos },
            scrollIntoView: true
          })
          view.focus()
        }
        return
      }

      // Shift+Enter: insert a real line break (<br>) inside the cell (works for sentences & under images)
      if (event.shiftKey) {
        const sel = source.ownerDocument?.defaultView?.getSelection()
        if (sel && sel.rangeCount > 0 && source.contains(sel.anchorNode)) {
          const range = sel.getRangeAt(0)
          range.deleteContents()
          const br = document.createElement('br')
          range.insertNode(br)
          // Place a zero-width-free editable text node right after `<br>` so the caret
          // visibly moves onto the new line immediately.
          const afterText = document.createTextNode('')
          if (br.nextSibling) br.parentNode?.insertBefore(afterText, br.nextSibling)
          else br.parentNode?.appendChild(afterText)
          const nextRange = document.createRange()
          nextRange.setStart(afterText, 0)
          nextRange.collapse(true)
          sel.removeAllRanges()
          sel.addRange(nextRange)
          commit(false)
        }
        return
      }

      const thead = cell.closest('table')?.querySelector('thead tr')
      const colCount = thead ? thead.querySelectorAll('th').length : 1
      moveCellFocus(view, cell, colCount)
      return
    }
  }
  const handleEscapeKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      const wrap = cell.closest('.cm-atomic-table') as TableCellElement | null
      if (wrap && wrap.__setGridSelection) {
        wrap.__setGridSelection(cell, cell)
      }
      return
    }
  }
  const handleArrowUpKey = (event: KeyboardEvent) => {
    if (event.key === 'ArrowUp') {
      if (event.shiftKey) {
        event.preventDefault()
        event.stopPropagation()
        const wrap = cell.closest('.cm-atomic-table') as TableCellElement | null
        if (wrap && wrap.__setGridSelection && wrap.__getCoords && wrap.__getCellAt) {
          const coords = wrap.__getCoords(cell)
          if (coords && coords.c !== -1) {
            const targetR = Math.max(-1, coords.r - 1)
            const targetCell = wrap.__getCellAt(targetR, coords.c) || cell
            wrap.__setGridSelection(cell, targetCell)
          }
        }
        return
      }

      const thead = cell.closest('table')?.querySelector('thead tr')
      const colCount = thead ? thead.querySelectorAll('th').length : 1
      const wrap = cell.closest('.cm-atomic-table') as TableCellElement | null
      const cells = wrap ? Array.from(wrap.querySelectorAll('th, td')) : []
      const idx = cells.indexOf(cell)
      // Only intercept if we're NOT in the first row — otherwise let the
      // event fall through so arrowUpIntoTable (CodeMirror keymap) exits.
      if (idx >= colCount) {
        moveCellFocus(view, cell, -colCount, { appendOnOverflow: false })
        event.preventDefault()
        event.stopPropagation()
      }
      return
    }
  }
  const handleArrowDownKey = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown') {
      if (event.shiftKey) {
        event.preventDefault()
        event.stopPropagation()
        const wrap = cell.closest('.cm-atomic-table') as TableCellElement | null
        if (wrap && wrap.__setGridSelection && wrap.__getCoords && wrap.__getCellAt) {
          const coords = wrap.__getCoords(cell)
          if (coords && coords.c !== -1) {
            const tbody = wrap.querySelector('tbody')
            const rowCount = tbody
              ? tbody.querySelectorAll('tr:not(.cm-table-empty-row)').length
              : 0
            const targetR = Math.min(rowCount - 1, coords.r + 1)
            const targetCell = wrap.__getCellAt(targetR, coords.c) || cell
            wrap.__setGridSelection(cell, targetCell)
          }
        }
        return
      }

      const thead = cell.closest('table')?.querySelector('thead tr')
      const colCount = thead ? thead.querySelectorAll('th').length : 1
      const wrap = cell.closest('.cm-atomic-table') as TableCellElement | null
      const cells = wrap ? Array.from(wrap.querySelectorAll('th, td')) : []
      const idx = cells.indexOf(cell)
      // Only intercept if we're NOT in the last row — otherwise exit the table.
      if (idx < cells.length - colCount) {
        moveCellFocus(view, cell, colCount, { appendOnOverflow: false })
        event.preventDefault()
        event.stopPropagation()
      } else {
        // Last row: exit below the table
        const range = wrap ? findCurrentTableRange(view, wrap) : null
        if (range) {
          event.preventDefault()
          event.stopPropagation()
          let targetPos = range.to
          if (
            targetPos < view.state.doc.length &&
            view.state.sliceDoc(targetPos, targetPos + 1) === '\n'
          ) {
            targetPos += 1
          } else if (targetPos === view.state.doc.length) {
            view.dispatch({ changes: { from: targetPos, insert: '\n' } })
            targetPos += 1
          }
          view.dispatch({ selection: { anchor: targetPos } })
          view.focus()
        }
      }
      return
    }
  }
  const handleArrowLeftKey = (event: KeyboardEvent) => {
    if (event.key === 'ArrowLeft') {
      if (event.shiftKey) {
        const offset = getCaretCharOffset(source) ?? (0 || 0)
        const textLen = source.textContent?.length || 0
        const sel = window.getSelection()
        const isCollapsed = !sel || sel.isCollapsed
        if (textLen === 0 || (isCollapsed && offset <= 0)) {
          event.preventDefault()
          event.stopPropagation()
          const wrap = cell.closest('.cm-atomic-table') as TableCellElement | null
          if (wrap && wrap.__setGridSelection && wrap.__getCoords && wrap.__getCellAt) {
            const coords = wrap.__getCoords(cell)
            if (coords && coords.c !== -1) {
              const targetC = Math.max(0, coords.c - 1)
              const targetCell = wrap.__getCellAt(coords.r, targetC) || cell
              wrap.__setGridSelection(cell, targetCell)
            }
          }
          return
        }
      }

      const offset = getCaretCharOffset(source) ?? (0 || 0)
      if (offset === 0 || event.ctrlKey || event.metaKey) {
        moveCellFocus(view, cell, -1, { appendOnOverflow: false })
        event.preventDefault()
        event.stopPropagation()
        return
      }
    }
  }
  const handleArrowRightKey = (event: KeyboardEvent) => {
    if (event.key === 'ArrowRight') {
      if (event.shiftKey) {
        const offset = getCaretCharOffset(source) ?? (0 || 0)
        const textLen = source.textContent?.length || 0
        const sel = window.getSelection()
        const isCollapsed = !sel || sel.isCollapsed
        if (textLen === 0 || (isCollapsed && offset >= textLen)) {
          event.preventDefault()
          event.stopPropagation()
          const wrap = cell.closest('.cm-atomic-table') as TableCellElement | null
          if (wrap && wrap.__setGridSelection && wrap.__getCoords && wrap.__getCellAt) {
            const coords = wrap.__getCoords(cell)
            if (coords && coords.c !== -1) {
              const colCount = wrap.querySelectorAll('thead th').length
              const targetC = Math.min(colCount - 1, coords.c + 1)
              const targetCell = wrap.__getCellAt(coords.r, targetC) || cell
              wrap.__setGridSelection(cell, targetCell)
            }
          }
          return
        }
      }

      const offset = getCaretCharOffset(source) ?? (0 || 0)
      const textLen = source.textContent?.length || 0
      if (offset >= textLen || event.ctrlKey || event.metaKey) {
        moveCellFocus(view, cell, 1, { appendOnOverflow: false })
        event.preventDefault()
        event.stopPropagation()
        return
      }
    }
  }
  const handleBackspaceKey = (event: KeyboardEvent) => {
    if (event.key === 'Backspace') {
      const selection = source.ownerDocument?.defaultView?.getSelection()
      if (selection && !selection.isCollapsed && source.contains(selection.anchorNode)) {
        return
      }

      const offset = getCaretCharOffset(source) ?? 0
      const text = source.textContent || ''
      if (offset > 0 && offset < text.length && text[offset - 1] === '`' && text[offset] === '`') {
        // Delete both backticks
        const newText = text.slice(0, offset - 1) + text.slice(offset + 1)
        source.textContent = newText
        commit()
        setCaretCharOffset(source, offset - 1)
        updateActiveMarkForSource(source)
        event.preventDefault()
        event.stopPropagation()
        return
      }

      if (offset === 0) {
        if (text.length > 0) {
          event.preventDefault()
          event.stopPropagation()
          return
        }

        event.preventDefault()
        event.stopPropagation()

        const wrap = cell.closest('.cm-atomic-table') as TableCellElement | null
        if (wrap) {
          const col = cellColIndex(cell)
          const rowIdx = cellRowIndex(cell)
          const isHeader = cell.tagName === 'TH'

          if (col > 0) {
            // There is a cell on the left in the same row -> move to it
            moveCellFocus(view, cell, -1)
            return
          }

          // We are at col === 0 (the very beginning of the row, no cell on the left)
          if (isHeader) {
            // Header row, col 0: stay here, never jump out of the table!
            return
          }

          // We are in a body row at col 0. Check if the current row is completely empty.
          const m = readModelFromDom(wrap)
          let rowEmpty = m.rows.length > 0
          if (rowEmpty && m.rows[rowIdx]) {
            for (const c of m.rows[rowIdx]) {
              if (c && c.trim() !== '') {
                rowEmpty = false
                break
              }
            }
          }

          const { from } = findCurrentTableRange(view, wrap) || { from: 0 }

          if (rowEmpty) {
            // Delete this empty row cleanly with options/heights in sync
            spliceTableOptions(m.options, 'row', rowIdx, 1, 0)
            m.rows.splice(rowIdx, 1)
            if (m.rowHeights?.length) m.rowHeights.splice(rowIdx, 1)

            // If the row above is also empty, land on its first cell so repeated Backspace
            // deletes consecutive empty rows smoothly (one keystroke per row).
            const aboveRow = rowIdx > 0 ? m.rows[rowIdx - 1] : null
            const aboveEmpty = aboveRow ? aboveRow.every((c) => !c || c.trim() === '') : false
            const focusInfo = rowIdx > 0
              ? { isHeader: false, rowIdx: rowIdx - 1, colIdx: aboveEmpty ? 0 : Math.max(0, m.header.length - 1) }
              : { isHeader: true, rowIdx: 0, colIdx: Math.max(0, m.header.length - 1) }

            dispatchModel(view, wrap, m, focusInfo)
            return
          } else {
            // Row is not empty: move caret to the last cell of the row above
            const allRows = wrap.querySelectorAll('tr')
            const targetTr = allRows[Math.max(0, rowIdx)]
            if (targetTr) {
              const newCells = targetTr.querySelectorAll<HTMLElement>(
                '.cm-atomic-table-cell-source'
              )
              const lastCell = newCells[newCells.length - 1]
              if (lastCell) {
                lastCell.focus({ preventScroll: true })
                placeCaretAtEnd(lastCell)
              }
            }
            return
          }
        }
      }
    }
  }
  const handlePipeKey = (event: KeyboardEvent) => {
    if (event.key === '|') {
      const doc = source.ownerDocument
      const win = doc?.defaultView
      const sel = win?.getSelection()
      if (sel && sel.rangeCount > 0) {
        const anchor = sel.anchorNode
        if (
          anchor &&
          anchor.parentElement &&
          (anchor.parentElement.closest('.cm-atomic-inline-code-wrap') ||
            anchor.parentElement.closest('.cm-atomic-image-wrap'))
        ) {
          // Inside inline code or image source, allow typing literal pipe without splitting cell
          return
        }
      }

      event.preventDefault()
      event.stopPropagation()
      const text = source.textContent || ''
      const offset = getCaretCharOffset(source) ?? (0 || 0)

      const leftText = text.substring(0, offset).trim()
      const rightText = text.substring(offset).trim()

      const wrap = cell.closest('.cm-atomic-table') as TableCellElement | null
      const col = cellColIndex(cell)
      if (wrap && col >= 0) {
        const m = readModelFromDom(wrap)
        if (cell.tagName === 'TH') {
          m.header[col] = leftText
          m.header.splice(col + 1, 0, rightText)
          for (const r of m.rows) r.splice(col + 1, 0, '')
        } else {
          const row = cellRowIndex(cell)
          m.rows[row][col] = leftText
          m.header.splice(col + 1, 0, '')
          for (let r = 0; r < m.rows.length; r++) {
            if (r === row) {
              m.rows[r].splice(col + 1, 0, rightText)
            } else {
              m.rows[r].splice(col + 1, 0, '')
            }
          }
        }
        // Save position BEFORE we modify the DOM
        const { from } = findCurrentTableRange(view, wrap) || { from: 0 }
        dispatchModel(view, wrap, m)

        const isHeader = cell.tagName === 'TH'
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            const tables = Array.from(view.dom.querySelectorAll('.cm-atomic-table'))
            const target = tables.find((t) => {
              try {
                return view.posAtDOM(t) === from
              } catch {
                return false
              }
            })
            if (target) {
              const rows = target.querySelectorAll('tr')
              const targetRow = rows[isHeader ? 0 : cellRowIndex(cell) + 1]
              if (targetRow) {
                const newCells = targetRow.querySelectorAll<HTMLElement>(
                  '.cm-atomic-table-cell-source'
                )
                if (newCells[col + 1]) newCells[col + 1].focus()
              }
            }
          })
        })
        return
      }
    }
  }
  const handleCellKeyDown = (event: KeyboardEvent) => {
    if (autocomplete.handleKeyDown(event)) {
      event.preventDefault()
      event.stopPropagation()
      return
    }

    if (handleSurroundOrPairKey(event)) {
      return
    }

    // Live customizable inline formatting shortcuts inside table cells (matching Settings -> Shortcuts)
    if (!(window as any).__isRecordingShortcut) {
      const customShortcuts = useSettingsStore.getState().settings?.shortcuts
      const formatBindings: Array<[string, string, string]> = [
        ['formatBold', '**', '**'],
        ['formatItalic', '*', '*'],
        ['formatStrikethrough', '~~', '~~'],
        ['formatHighlight', '==', '=='],
        ['formatInlineCode', '`', '`'],
        ['formatInlineMath', '$', '$'],
        ['formatComment', '%%', '%%']
      ]
      for (const [id, open, close] of formatBindings) {
        if (matchesShortcutEvent(event, getActiveShortcut(id, customShortcuts))) {
          event.preventDefault()
          event.stopPropagation()
          toggleCellWrapAroundSelection(open, close)
          return
        }
      }
      if (matchesShortcutEvent(event, getActiveShortcut('formatClear', customShortcuts))) {
        event.preventDefault()
        event.stopPropagation()
        const raw = extractCellSourceText(source)
        const cleaned = raw
          .replace(/\*\*(.+?)\*\*/g, '$1')
          .replace(/__(.+?)__/g, '$1')
          .replace(/~~(.+?)~~/g, '$1')
          .replace(/==(.+?)==/g, '$1')
          .replace(/%%(.+?)%%/g, '$1')
          .replace(/`([^`]+)`/g, '$1')
          .replace(/\*([^*]+)\*/g, '$1')
          .replace(/(^|\W)_([^_]+)_(?=\W|$)/g, '$1$2')
        if (cleaned !== raw) {
          cell.dataset.raw = cleaned
          currentCellText = cleaned
          renderCellSourceDecorated(source)
          placeCaretAtEnd(source)
          updateActiveMarkForSource(source)
          dispatchModelFromDom(view, cell)
        }
        return
      }
    }

    // Enter mirrors Tab — advance to the next cell (appending a row past
    // the last one) instead of inserting a line break a single-line cell
    // can't represent. Shift reverses direction for both.
    if (event.key === 'Tab') {
      handleTabKey(event)
      return
    }
    if (event.key === 'Enter') {
      handleEnterKey(event)
      return
    }

    if (event.key === 'Escape') {
      handleEscapeKey(event)
      return
    }

    if (event.key === 'ArrowUp') {
      handleArrowUpKey(event)
      return
    }
    if (event.key === 'ArrowDown') {
      handleArrowDownKey(event)
      return
    }
    if (event.key === 'ArrowLeft') {
      handleArrowLeftKey(event)
      return
    }
    if (event.key === 'ArrowRight') {
      handleArrowRightKey(event)
      return
    }

    if (event.key === 'Backspace') {
      handleBackspaceKey(event)
      return
    }

    if (event.key === 'Delete') {
      // Keep native forward-delete inside the active cell editor instead of letting
      // table grid selection or outer CodeMirror handlers swallow or block it.
      event.stopPropagation()
      return
    }

    if (event.key === '|') {
      handlePipeKey(event)
      return
    }

    // Forward Undo/Redo commands to CodeMirror view safely
    const isMac = /Mac/.test(navigator.platform)
    if ((isMac ? event.metaKey : event.ctrlKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault()
      event.stopPropagation()

      // Collapse any active text selection and hide floating table toolbar cleanly
      const winSel = source.ownerDocument?.defaultView?.getSelection()
      if (winSel && !winSel.isCollapsed) {
        winSel.collapseToEnd()
      }
      const floatingToolbar = document.getElementById('table-formatting-toolbar')
      if (floatingToolbar) floatingToolbar.style.display = 'none'

      restoreFocusAfterHistory(view, cell, source, () => {
        if (event.shiftKey) {
          redo(view)
        } else {
          undo(view)
        }
      })
      return
    }
    if (!isMac && event.ctrlKey && event.key.toLowerCase() === 'y') {
      event.preventDefault()
      event.stopPropagation()

      // Collapse any active text selection and hide floating table toolbar cleanly
      const winSel = source.ownerDocument?.defaultView?.getSelection()
      if (winSel && !winSel.isCollapsed) {
        winSel.collapseToEnd()
      }
      const floatingToolbar = document.getElementById('table-formatting-toolbar')
      if (floatingToolbar) floatingToolbar.style.display = 'none'

      restoreFocusAfterHistory(view, cell, source, () => {
        redo(view)
      })
      return
    }
  }
  source.addEventListener('keydown', handleCellKeyDown, cellListenerOptions)
  cell.addEventListener(
    'contextmenu',
    (event: MouseEvent) => {
      if (view.state.readOnly) return
      event.preventDefault()
      event.stopPropagation()
      openCellMenu(view, cell, event.clientX, event.clientY)
    },
    cellListenerOptions
  )
  // Link-icon open. The external-link icon is rendered as a real
  // `.cm-atomic-link-icon` element (see `renderCellToken`), not a CSS
  // `::after` pseudo — a pseudo-element has no event target, so clicking
  // its painted region dispatched no pointer event and the link never
  // opened. We open on `click` (a proper popup-activation gesture, so
  // `window.open` isn't blocked) and block the caret on `pointerdown`.
  const linkIconFromEvent = (event: Event): Element | null => {
    const target = event.target
    if (!(target instanceof Element)) return null
    return target.closest('.cm-atomic-link-icon')
  }
  source.addEventListener(
    'keydown',
    (event: KeyboardEvent) => {
      if (view.state.readOnly) return
      if (event.key === 'Tab') {
        return
      }
    },
    cellListenerOptions
  )
  source.addEventListener(
    'pointerdown',
    (event: PointerEvent) => {
      if (event.button !== 0) return
      // Block focus / caret placement when pressing the icon; the open
      // happens on the following `click`.
      if (linkIconFromEvent(event)) event.preventDefault()
    },
    cellListenerOptions
  )
  source.addEventListener(
    'click',
    (event: MouseEvent) => {
      const icon = linkIconFromEvent(event)
      if (!icon) return
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const url = (icon.closest('.cm-atomic-link-wrap') as HTMLElement | null)?.dataset.url
      if (!url) return
      event.preventDefault()
      event.stopPropagation()
      openTableLink(view, url)
    },
    cellListenerOptions
  )
  // When the cell has an image and the source is visually hidden,
  // clicks land on the cell/image/empty space but not on the source
  // itself. Route every pointerdown inside the cell to a focus on
  // the source so the user can edit regardless of where they tapped.
  // The image's own pointerdown handler already does this, but
  // covers only image hits — this covers empty padding and the
  // space between/around images.
  cell.addEventListener(
    'pointerdown',
    (event: PointerEvent) => {
      // A click on the editable source — including its inner mark spans
      // and text — must keep the browser's native caret placement. Forcing
      // focus-at-end here would yank the caret to the end of the cell
      // whenever the user clicks a styled run (bold/italic/link). Only
      // intercept clicks that land OUTSIDE the source (cell padding, the
      // image preview, the cell box itself) to route focus into it.
      const target = event.target
      if (target instanceof Element && target.closest('button, input, textarea, select')) return
      if (target instanceof Element) {
        const imgWrap = target.closest('.cm-atomic-image-wrap')
        if (imgWrap && source.contains(imgWrap) && !target.closest('img, .image-widget-caption, .cm-image-toolbar, .image-resize-handle, .image-widget-resize-handle')) {
          event.preventDefault()
          const r = imgWrap.getBoundingClientRect()
          const sel = window.getSelection()
          const range = document.createRange()
          if (event.clientY < r.top + r.height / 2) {
            range.setStartBefore(imgWrap)
          } else {
            range.setStartAfter(imgWrap)
          }
          range.collapse(true)
          source.focus({ preventScroll: true })
          sel?.removeAllRanges()
          sel?.addRange(range)
          return
        }
      }
      if (target instanceof Node && source.contains(target)) return
      event.preventDefault()
      source.focus({ preventScroll: true })
      placeCaretAtEnd(source)
      updateActiveMarkForSource(source)
    },
    cellListenerOptions
  )
  return cell
}

// =========================================================================
// Table Search Highlighting (Highlights search matches inside table cells)
// =========================================================================

export function applyTableSearchHighlight(root: ParentNode | null, pattern: RegExp | null): void {
  window.__lumina_active_search_pattern = pattern
  const container = root || document
  const sources = container.querySelectorAll
    ? container.querySelectorAll<HTMLElement>('.cm-atomic-table-cell-source')
    : []
  sources.forEach((source) => {
    renderCellSourceDecorated(source)
  })
}

export function clearTableSearchHighlight(root: ParentNode | null): void {
  window.__lumina_active_search_pattern = null
  const container = root || document
  const sources = container.querySelectorAll
    ? container.querySelectorAll<HTMLElement>('.cm-atomic-table-cell-source')
    : []
  sources.forEach((source) => {
    renderCellSourceDecorated(source)
  })
}
