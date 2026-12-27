/**
 * CodeMirror 6 Smart Link Strip, Multi-Column Grid & Inline Hover Extension (`linkEmbedExtension.ts`)
 *
 * Rock-solid Mermaid-style preview/source lifecycle:
 * - Standalone bare URLs & ```links [1-4] grids render as `block: true` replace widgets
 *   (so no stray text cursor ever appears on the right side of the wrapper).
 * - Clicking on/near a preview never flips it to source.
 * - Clicking Edit/Source opens Source mode with mapped document positions (`tr.changes.mapPos`)
 *   so typing/adding lines NEVER snaps back to preview.
 * - Stays in Source mode until the user explicitly clicks the "Preview" pill or presses Escape.
 */

import {
  Prec,
  RangeSetBuilder,
  StateEffect,
  StateField,
  type EditorState,
  type Extension
} from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, WidgetType, keymap, type DecorationSet } from '@codemirror/view'
import { isInsideCodeFence } from '../../core/editor/useList'
import { useSettingStore } from '../../core/store/SettingStore'
import { extractYouTubeId, parseGridLinkLine, parseStandaloneLinkLine } from './urlParser'
import {
  applyLinkCardDomAttributes,
  LINK_CARDS_CONFIG_EVENT,
  resolveLinkCardSettings,
  type LinkCardColumns
} from './linkCardConfig'
import { LinkWrapperWidget, type LinkWrapperItem } from './LinkWrapper'
import { inlineLinkHoverExtension } from './linkHoverCard'
import './linkEmbed.css'

const refreshLinkCardsEffect = StateEffect.define<null>()
const openLinkSourceEffect = StateEffect.define<{ from: number; to: number; isFenced: boolean }>()
const closeLinkSourceEffect = StateEffect.define<null>()

const sourceLineDeco = Decoration.line({ class: 'lumina-link-source-line' })

const LINKS_FENCE_OPEN_RE = /^`{3,}\s*(?:links?|links?-grid)(?:\s+(\d+))?\s*$/i
const FENCE_CLOSE_RE = /^`{3,}\s*$/

export function parseLinkGridHeader(lineText: string): {
  isGridOpen: boolean
  explicitCols?: LinkCardColumns
} {
  const match = lineText.trim().match(LINKS_FENCE_OPEN_RE)
  if (!match) return { isGridOpen: false }
  if (!match[1]) return { isGridOpen: true, explicitCols: undefined }
  const rawNum = parseInt(match[1], 10)
  const clamped = Math.min(3, Math.max(1, Number.isFinite(rawNum) ? rawNum : 1)) as LinkCardColumns
  return { isGridOpen: true, explicitCols: clamped }
}

class ExitSourcePillWidget extends WidgetType {
  eq(): boolean {
    return true
  }

  toDOM(view: EditorView): HTMLElement {
    const bar = document.createElement('div')
    bar.className = 'lumina-link-source-bar'
    bar.setAttribute('contenteditable', 'false')

    const label = document.createElement('span')
    label.className = 'lumina-link-source-hint'
    label.textContent = 'Source'
    bar.appendChild(label)

    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'lumina-link-source-done-btn'
    btn.textContent = 'Preview'
    btn.setAttribute('data-tooltip', 'Return to link preview (Esc)')
    btn.setAttribute('data-tooltip-pos', 'top')
    btn.setAttribute('aria-label', 'Return to link preview (Esc)')
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault()
      e.stopPropagation()
    })
    btn.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      view.dispatch({ effects: closeLinkSourceEffect.of(null) })
    })
    bar.addEventListener('mousedown', (e) => {
      if ((e.target as HTMLElement | null)?.closest('button')) return
      e.preventDefault()
      e.stopPropagation()
      const range = view.state.field(linkEmbedField, false)?.sourceRange
      if (range) {
        const pos = Math.min(Math.max(0, range.from), view.state.doc.length)
        view.dispatch({ selection: { anchor: pos }, scrollIntoView: false })
        view.focus()
      }
    })
    bar.appendChild(btn)
    return bar
  }

  ignoreEvent(): boolean {
    return true
  }
}

const exitSourcePillDeco = Decoration.widget({
  widget: new ExitSourcePillWidget(),
  block: true,
  side: -1
})

interface SourceEditRange {
  from: number
  to: number
  isFenced: boolean
  /** True when auto-entered while actively typing a URL/grid so the Source chrome bar stays hidden. */
  silent?: boolean
}

/**
 * Checks whether the current cursor lies on a standalone URL line or inside a ` ```links ` fenced block.
 * Used during typing/editing transactions so typing `https://www.g` -> `https://www.go` never collapses
 * the active line into a non-editable block widget mid-keystroke.
 */
function findEditableLinkRangeAtCursor(state: EditorState): SourceEditRange | null {
  const sel = state.selection.main
  const doc = state.doc
  const curLine = doc.lineAt(sel.head)

  // 1. Check if cursor is inside a ```links ... ``` fenced block
  let openLineNum = -1
  for (let n = curLine.number; n >= 1; n--) {
    const txt = doc.line(n).text
    if (parseLinkGridHeader(txt).isGridOpen) {
      openLineNum = n
      break
    }
    if (n < curLine.number && FENCE_CLOSE_RE.test(txt.trim())) {
      break
    }
  }
  if (openLineNum !== -1) {
    for (let k = openLineNum + 1; k <= doc.lines; k++) {
      if (FENCE_CLOSE_RE.test(doc.line(k).text.trim())) {
        if (curLine.number <= k) {
          return {
            from: doc.line(openLineNum).from,
            to: doc.line(k).to,
            isFenced: true,
            silent: true
          }
        }
        break
      }
    }
  }

  // 2. Check if cursor is currently on a standalone bare URL line
  if (
    (curLine.text.includes('http://') || curLine.text.includes('https://')) &&
    !isInsideCodeFence(state, curLine.from) &&
    parseStandaloneLinkLine(curLine.text)
  ) {
    return {
      from: curLine.from,
      to: curLine.to,
      isFenced: false,
      silent: true
    }
  }

  return null
}

interface LinkEmbedState {
  sourceRange: SourceEditRange | null
  decorations: DecorationSet
}

function resolveLiveLinkRangeAtPos(
  state: EditorState,
  livePos: number,
  fallbackFrom: number,
  fallbackTo: number,
  isFencedHint: boolean
): { from: number; to: number; isFenced: boolean } {
  const doc = state.doc
  const safePos = Math.min(Math.max(0, livePos), doc.length)
  const startLine = doc.lineAt(safePos)

  // 1. Check if `livePos` is on or inside a ```links ... ``` fenced block
  if (parseLinkGridHeader(startLine.text).isGridOpen) {
    for (let k = startLine.number + 1; k <= doc.lines; k++) {
      if (FENCE_CLOSE_RE.test(doc.line(k).text.trim())) {
        return { from: startLine.from, to: doc.line(k).to, isFenced: true }
      }
    }
  }

  // 2. Check if `livePos` is on a standalone bare URL line (or consecutive bare URL group)
  if (parseStandaloneLinkLine(startLine.text)) {
    let firstNum = startLine.number
    while (firstNum > 1 && parseStandaloneLinkLine(doc.line(firstNum - 1).text)) {
      firstNum--
    }
    let lastNum = startLine.number
    while (lastNum < doc.lines && parseStandaloneLinkLine(doc.line(lastNum + 1).text)) {
      lastNum++
    }
    const isGrouped = lastNum > firstNum
    return {
      from: doc.line(firstNum).from,
      to: doc.line(lastNum).to,
      isFenced: isGrouped
    }
  }

  const safeFrom = Math.min(Math.max(0, fallbackFrom), doc.length)
  const safeTo = Math.min(Math.max(safeFrom, fallbackTo), doc.length)
  return { from: safeFrom, to: safeTo, isFenced: isFencedHint }
}

function enterSourceForPositions(from: number, to: number, isFenced: boolean) {
  return (view: EditorView, livePos: number) => {
    const resolved = resolveLiveLinkRangeAtPos(view.state, livePos, from, to, isFenced)
    view.dispatch({
      effects: openLinkSourceEffect.of(resolved),
      selection: { anchor: resolved.from },
      scrollIntoView: false
    })
    view.focus()
  }
}

function deleteLinkBlockOrItem(
  view: EditorView,
  itemIndex: number,
  from: number,
  to: number,
  totalItems: number
): void {
  const doc = view.state.doc
  const safeFrom = Math.min(Math.max(0, from), doc.length)
  const safeTo = Math.min(Math.max(safeFrom, to), doc.length)

  const scroller =
    (view.dom?.closest?.('.editor-scroller') as HTMLElement | null) || view.scrollDOM
  const savedScrollTop = scroller.scrollTop
  const restoreScroll = () => {
    scroller.scrollTop = savedScrollTop
    view.requestMeasure?.({
      read: () => null,
      write: () => {
        scroller.scrollTop = savedScrollTop
      }
    })
  }

  // If this wrapper has only 1 link (standalone URL or single-link ```links block), delete the whole block cleanly
  if (totalItems <= 1) {
    let deleteFrom = safeFrom
    let deleteTo = safeTo
    if (deleteTo < doc.length && doc.sliceString(deleteTo, deleteTo + 1) === '\n') {
      deleteTo += 1
    } else if (deleteFrom > 0 && doc.sliceString(deleteFrom - 1, deleteFrom) === '\n') {
      deleteFrom -= 1
    }
    view.dispatch({
      changes: { from: deleteFrom, to: deleteTo, insert: '' },
      selection: { anchor: deleteFrom },
      scrollIntoView: false
    })
    restoreScroll()
    return
  }

  // Multi-link wrapper (```links or grouped bare URLs): remove just the clicked link's line
  const startLineNum = doc.lineAt(safeFrom).number
  const endLineNum = doc.lineAt(safeTo).number
  let seen = 0
  for (let n = startLineNum; n <= endLineNum; n++) {
    const ln = doc.line(n)
    if (parseLinkGridHeader(ln.text).isGridOpen || FENCE_CLOSE_RE.test(ln.text.trim())) {
      continue
    }
    if (parseGridLinkLine(ln.text)) {
      if (seen === itemIndex) {
        let delFrom = ln.from
        let delTo = ln.to
        if (delTo < doc.length && doc.sliceString(delTo, delTo + 1) === '\n') {
          delTo += 1
        } else if (delFrom > 0 && doc.sliceString(delFrom - 1, delFrom) === '\n') {
          delFrom -= 1
        }
        view.dispatch({
          changes: { from: delFrom, to: delTo, insert: '' },
          selection: { anchor: delFrom },
          scrollIntoView: false
        })
        restoreScroll()
        return
      }
      seen++
    }
  }
}

function isRangeInSource(
  sourceRange: SourceEditRange | null,
  from: number,
  to: number
): boolean {
  if (!sourceRange) return false
  return from <= sourceRange.to && to >= sourceRange.from
}

function buildLinkEmbedDecorations(
  state: EditorState,
  sourceRange: SourceEditRange | null
): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>()
  const cfg = resolveLinkCardSettings(useSettingStore.getState().settings)
  if (!cfg.linkCardsEnabled) {
    return builder.finish()
  }

  const doc = state.doc
  let l = 1

  while (l <= doc.lines) {
    const line = doc.line(l)
    const header = parseLinkGridHeader(line.text)

    // 1. Explicit ```links [1|2|3|4] fenced grid block
    if (header.isGridOpen) {
      let endLineNum = -1
      const items: LinkWrapperItem[] = []
      for (let k = l + 1; k <= doc.lines; k++) {
        const inner = doc.line(k)
        if (FENCE_CLOSE_RE.test(inner.text.trim())) {
          endLineNum = k
          break
        }
        const parsed = parseGridLinkLine(inner.text)
        if (parsed) {
          items.push({ ...parsed, youtubeId: extractYouTubeId(parsed.url) })
        }
      }

      if (endLineNum !== -1) {
        const endLine = doc.line(endLineNum)
        const cols: LinkCardColumns =
          header.explicitCols ??
          (Math.min(3, Math.max(1, items.length)) as LinkCardColumns)
        const sel = state.selection.main
        const cursorInside = sel.from < endLine.to && sel.to > line.from
        const inSource = isRangeInSource(sourceRange, line.from, endLine.to)

        // Matching ```images: empty ```links blocks keep Source header + ```links ... ``` visible,
        // and show the interactive "+ Add link / drag here" placeholder below while cursor is inside.
        if (items.length === 0) {
          builder.add(line.from, line.from, exitSourcePillDeco)
          for (let k = l; k <= endLineNum; k++) {
            const srcLine = doc.line(k)
            builder.add(srcLine.from, srcLine.from, sourceLineDeco)
          }
          if (inSource || cursorInside) {
            builder.add(
              endLine.to,
              endLine.to,
              Decoration.widget({
                widget: new LinkWrapperWidget(
                  [],
                  cols,
                  line.from,
                  endLine.to,
                  (view) => view.dispatch({ effects: closeLinkSourceEffect.of(null) })
                ),
                block: true,
                side: 1
              })
            )
          }
        } else if (inSource) {
          // Always keep the Source header, wrapper background (`sourceLineDeco`), and live preview
          // intact for fenced ```links blocks (even when `sourceRange.silent` was set by typing ```links).
          builder.add(line.from, line.from, exitSourcePillDeco)
          for (let k = l; k <= endLineNum; k++) {
            const srcLine = doc.line(k)
            builder.add(srcLine.from, srcLine.from, sourceLineDeco)
          }
          // Keep the live LinkWrapper preview visible right below the source box
          builder.add(
            endLine.to,
            endLine.to,
            Decoration.widget({
              widget: new LinkWrapperWidget(
                items,
                cols,
                line.from,
                endLine.to,
                (view) => view.dispatch({ effects: closeLinkSourceEffect.of(null) }),
                (view, idx, f, t) => deleteLinkBlockOrItem(view, idx, f, t, items.length)
              ),
              block: true,
              side: 1
            })
          )
        } else {
          builder.add(
            line.from,
            endLine.to,
            Decoration.replace({
              widget: new LinkWrapperWidget(
                items,
                cols,
                line.from,
                endLine.to,
                enterSourceForPositions(line.from, endLine.to, true),
                (view, idx, f, t) => deleteLinkBlockOrItem(view, idx, f, t, items.length)
              ),
              block: true,
              inclusive: false
            })
          )
        }
        l = endLineNum + 1
        continue
      }
    }

    // 2. Standalone bare URL line(s)
    if (!line.text.includes('http://') && !line.text.includes('https://')) {
      l++
      continue
    }
    if (isInsideCodeFence(state, line.from)) {
      l++
      continue
    }

    const parsed = parseStandaloneLinkLine(line.text)
    if (!parsed) {
      l++
      continue
    }

    // Auto-group consecutive pasted bare links into a clean 2–3 column card grid (matching Lumina AI's ```links grids)
    if (!isRangeInSource(sourceRange, line.from, line.to)) {
      const groupItems: LinkWrapperItem[] = [
        { ...parsed, youtubeId: extractYouTubeId(parsed.url) }
      ]
      let endL = l
      while (endL + 1 <= doc.lines) {
        const nextNum = endL + 1
        const nextLine = doc.line(nextNum)
        if (isRangeInSource(sourceRange, nextLine.from, nextLine.to)) break
        if (isInsideCodeFence(state, nextLine.from)) break
        const nextParsed = parseStandaloneLinkLine(nextLine.text)
        if (!nextParsed) break
        groupItems.push({ ...nextParsed, youtubeId: extractYouTubeId(nextParsed.url) })
        endL = nextNum
      }

      if (groupItems.length >= 2) {
        const maxCols = cfg.linkCardColumns > 1 ? cfg.linkCardColumns : 3
        const cols = Math.min(maxCols, groupItems.length) as LinkCardColumns
        const endLine = doc.line(endL)
        builder.add(
          line.from,
          endLine.to,
          Decoration.replace({
            widget: new LinkWrapperWidget(
              groupItems,
              cols,
              line.from,
              endLine.to,
              enterSourceForPositions(line.from, endLine.to, true),
              (view, idx, f, t) => deleteLinkBlockOrItem(view, idx, f, t, groupItems.length)
            ),
            block: true,
            inclusive: false
          })
        )
        l = endL + 1
        continue
      }
    }

    // Explicit Source mode or silent active-typing mode (never auto-closes while editing!)
    if (isRangeInSource(sourceRange, line.from, line.to)) {
      if (!sourceRange?.silent) {
        const ytId = extractYouTubeId(parsed.url)
        builder.add(line.from, line.from, exitSourcePillDeco)
        builder.add(line.from, line.from, sourceLineDeco)
        // Keep the live LinkWrapper preview visible right below the source box
        builder.add(
          line.to,
          line.to,
          Decoration.widget({
            widget: new LinkWrapperWidget(
              [{ ...parsed, youtubeId: ytId }],
              1,
              line.from,
              line.to,
              (view) => view.dispatch({ effects: closeLinkSourceEffect.of(null) }),
              (view, idx, f, t) => deleteLinkBlockOrItem(view, idx, f, t, 1)
            ),
            block: true,
            side: 1
          })
        )
      }
      l++
      continue
    }

    // Render standalone bare URL through the exact same `LinkWrapperWidget` as ```links blocks
    const ytId = extractYouTubeId(parsed.url)
    builder.add(
      line.from,
      line.to,
      Decoration.replace({
        widget: new LinkWrapperWidget(
          [{ ...parsed, youtubeId: ytId }],
          1,
          line.from,
          line.to,
          enterSourceForPositions(line.from, line.to, false),
          (view, idx, f, t) => deleteLinkBlockOrItem(view, idx, f, t, 1)
        ),
        block: true,
        inclusive: false
      })
    )
    l++
  }

  return builder.finish()
}

const linkEmbedField = StateField.define<LinkEmbedState>({
  create(state) {
    applyLinkCardDomAttributes(useSettingStore.getState().settings)
    return {
      sourceRange: null,
      decorations: buildLinkEmbedDecorations(state, null)
    }
  },
  update(prev, tr) {
    let sourceRange = prev.sourceRange
    let rangeChanged = false
    let openedInThisTr = false

    // Map sourceRange across edits without swallowing newly pasted lines above/below
    if (sourceRange && tr.docChanged) {
      const docLen = tr.state.doc.length
      if (!sourceRange.isFenced) {
        const mappedFrom = Math.max(0, Math.min(docLen, tr.changes.mapPos(sourceRange.from, -1)))
        const ln = tr.state.doc.lineAt(mappedFrom)
        sourceRange = { from: ln.from, to: ln.to, isFenced: false, silent: sourceRange.silent }
      } else {
        const mappedFrom = Math.max(0, Math.min(docLen, tr.changes.mapPos(sourceRange.from, -1)))
        const mappedTo = Math.max(mappedFrom, Math.min(docLen, tr.changes.mapPos(sourceRange.to, 1)))
        sourceRange = {
          from: mappedFrom,
          to: mappedTo,
          isFenced: true,
          silent: sourceRange.silent
        }
      }
    }

    // Never collapse a URL line or ```links block into a block widget while the user is actively typing/editing it
    // Only trigger on actual keyboard typing/deletion — never on programmatic widget updates (e.g. 1|2|3 column switcher or drag-reorder)
    if (
      !sourceRange &&
      tr.docChanged &&
      (tr.isUserEvent('input.type') ||
        tr.isUserEvent('delete.backward') ||
        tr.isUserEvent('delete.forward'))
    ) {
      const typingRange = findEditableLinkRangeAtCursor(tr.state)
      if (typingRange) {
        sourceRange = typingRange
        rangeChanged = true
        openedInThisTr = true
      }
    }

    for (const effect of tr.effects) {
      if (effect.is(openLinkSourceEffect)) {
        sourceRange = effect.value
        rangeChanged = true
        openedInThisTr = true
      } else if (effect.is(closeLinkSourceEffect)) {
        if (sourceRange !== null) {
          sourceRange = null
          rangeChanged = true
        }
      }
    }

    // Auto-exit Source mode cleanly when the cursor moves outside the edited link/block
    if (sourceRange && !openedInThisTr && (tr.selection || tr.docChanged)) {
      const sel = tr.state.selection.main
      if (sel.to < sourceRange.from || sel.from > sourceRange.to) {
        sourceRange = null
        rangeChanged = true
      }
    }

    const configChanged = tr.effects.some((e) => e.is(refreshLinkCardsEffect))
    let touchedEmptyLinksFence = false
    if (tr.selection && !tr.docChanged && !rangeChanged && !configChanged) {
      const checkAround = (doc: EditorState['doc'], pos: number) => {
        const ln = doc.lineAt(Math.min(Math.max(0, pos), doc.length)).number
        for (let k = Math.max(1, ln - 2); k <= Math.min(doc.lines, ln + 2); k++) {
          if (parseLinkGridHeader(doc.line(k).text).isGridOpen) return true
        }
        return false
      }
      touchedEmptyLinksFence =
        checkAround(tr.startState.doc, tr.startState.selection.main.head) ||
        checkAround(tr.state.doc, tr.state.selection.main.head)
    }
    if (tr.docChanged || rangeChanged || configChanged || touchedEmptyLinksFence) {
      return {
        sourceRange,
        decorations: buildLinkEmbedDecorations(tr.state, sourceRange)
      }
    }

    return {
      sourceRange,
      decorations: prev.decorations.map(tr.changes)
    }
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.decorations)
})

const linkEmbedConfigListener = ViewPlugin.fromClass(
  class {
    private readonly view: EditorView
    private hasUserCursor = false
    private readonly onConfigChange: () => void
    private readonly onInsertAboveLink: (e: Event) => void
    private readonly onKeyDown: (e: KeyboardEvent) => void

    constructor(view: EditorView) {
      this.view = view
      this.onConfigChange = () => {
        view.dispatch({ effects: refreshLinkCardsEffect.of(null) })
      }
      this.onInsertAboveLink = (e: Event) => {
        const detail = (e as CustomEvent<{ url?: string; markdown?: string }>).detail
        if (!detail?.url || !detail?.markdown) return
        const doc = view.state.doc
        const docText = doc.toString()
        const idx = docText.indexOf(detail.url)
        if (idx === -1) return

        const scroller =
          (view.dom?.closest?.('.editor-scroller') as HTMLElement | null) || view.scrollDOM
        const savedScrollTop = scroller.scrollTop

        // If the user has focused/selected a spot in the editor, insert the downloaded
        // image(s) right under their cursor spot instead of jumping back to the link.
        if (view.hasFocus || this.hasUserCursor) {
          const sel = view.state.selection.main
          let cursorLine = doc.lineAt(Math.min(Math.max(0, sel.to), doc.length))
          // If cursor happens to sit inside a ```links fence, step just below its closing fence
          if (isInsideCodeFence(view.state, cursorLine.from)) {
            for (let n = cursorLine.number; n <= doc.lines; n++) {
              if (FENCE_CLOSE_RE.test(doc.line(n).text.trim())) {
                cursorLine = doc.line(n)
                break
              }
            }
          }
          const isBlankLine = cursorLine.text.trim() === ''
          const insertPos = isBlankLine ? cursorLine.from : cursorLine.to
          const insertText = isBlankLine
            ? `${detail.markdown}\n`
            : `\n${detail.markdown}\n`
          view.dispatch({
            changes: { from: insertPos, to: insertPos, insert: insertText },
            scrollIntoView: false
          })
          view.requestMeasure({
            read: () => null,
            write: () => {
              scroller.scrollTop = savedScrollTop
            }
          })
          return
        }

        let targetLine = doc.lineAt(idx)
        // If inside a ```links fence, insert right above the opening fence so the grid stays valid
        for (let n = targetLine.number - 1; n >= 1; n--) {
          const lineTxt = doc.line(n).text
          if (FENCE_CLOSE_RE.test(lineTxt.trim())) break
          if (parseLinkGridHeader(lineTxt).isGridOpen) {
            targetLine = doc.line(n)
            break
          }
        }
        view.dispatch({
          changes: { from: targetLine.from, to: targetLine.from, insert: `${detail.markdown}\n\n` },
          scrollIntoView: false
        })
        view.requestMeasure({
          read: () => null,
          write: () => {
            scroller.scrollTop = savedScrollTop
          }
        })
      }
      this.onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape' && view.state.field(linkEmbedField).sourceRange) {
          e.preventDefault()
          view.dispatch({ effects: closeLinkSourceEffect.of(null) })
        }
      }
      if (typeof window !== 'undefined') {
        window.addEventListener(LINK_CARDS_CONFIG_EVENT, this.onConfigChange)
        window.addEventListener('lumina-insert-above-link', this.onInsertAboveLink)
      }
      view.contentDOM.addEventListener('keydown', this.onKeyDown)
    }

    private syncSelectedWrappers(): void {
      const sel = this.view.state.selection.main
      const wrappers = this.view.contentDOM.querySelectorAll<HTMLElement>('.lumina-link-wrapper')
      wrappers.forEach((el) => {
        if (sel.empty) {
          el.classList.remove('is-selected')
          return
        }
        const rawFrom = Number(el.dataset.linkBlockFrom)
        const rawTo = Number(el.dataset.linkBlockTo)
        const span = Number.isFinite(rawFrom) && Number.isFinite(rawTo) ? Math.max(0, rawTo - rawFrom) : 0
        let from = Number.isFinite(rawFrom) ? rawFrom : 0
        try {
          const domPos = this.view.posAtDOM(el)
          if (typeof domPos === 'number' && domPos >= 0) from = domPos
        } catch {
          // keep dataset fallback
        }
        const to = from + span
        const overlaps =
          span === 0
            ? sel.from <= from && sel.to >= from
            : sel.from < to && sel.to > from
        el.classList.toggle('is-selected', overlaps)
      })
    }

    update(update: { selectionSet: boolean; docChanged: boolean }) {
      if (update.selectionSet) {
        this.hasUserCursor = true
      }
      if (update.selectionSet || update.docChanged) {
        this.syncSelectedWrappers()
      }
    }

    destroy() {
      if (typeof window !== 'undefined') {
        window.removeEventListener(LINK_CARDS_CONFIG_EVENT, this.onConfigChange)
        window.removeEventListener('lumina-insert-above-link', this.onInsertAboveLink)
      }
      this.view.contentDOM.removeEventListener('keydown', this.onKeyDown)
    }
  }
)

const linksFenceAutoCloseKeymap = Prec.high(
  keymap.of([
    {
      key: 'Enter',
      run(view) {
        const sel = view.state.selection.main
        if (!sel.empty) return false
        const doc = view.state.doc
        const line = doc.lineAt(sel.head)
        if (sel.head !== line.to) return false
        if (!parseLinkGridHeader(line.text).isGridOpen) return false
        for (let k = line.number + 1; k <= Math.min(doc.lines, line.number + 20); k++) {
          const t = doc.line(k).text.trim()
          if (FENCE_CLOSE_RE.test(t)) return false
          if (parseLinkGridHeader(t).isGridOpen) break
        }
        const insert = '\n\n```'
        const blockTo = line.to + insert.length
        view.dispatch({
          changes: { from: line.to, to: line.to, insert },
          selection: { anchor: line.to + 1 },
          effects: openLinkSourceEffect.of({ from: line.from, to: blockTo, isFenced: true })
        })
        return true
      }
    }
  ])
)

export const linkEmbedExtension: Extension = [
  linkEmbedField,
  linksFenceAutoCloseKeymap,
  linkEmbedConfigListener,
  inlineLinkHoverExtension
]

export default linkEmbedExtension
