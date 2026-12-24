/**
 * Unified Link Preview Wrapper (`LinkWrapper.ts`)
 *
 * Single source of truth for rendering BOTH standalone bare URLs
 * (`https://www.youtube.com/watch?v=...`) AND fenced ` ```links ` blocks
 * so they always produce the exact same preview layout, spacing, and controls.
 *
 * Supports:
 * - Compact frosted-glass pill with `1 | 2 | 3` column switcher & Edit Source
 * - Empty ` ```links ` interactive placeholder ("Paste a URL or click + Add link")
 * - Pointer-based drag-to-swap within the same grid AND drag-to-move between
 *   different ` ```links ` grids in one atomic CodeMirror transaction (Tauri WebView2 native)
 * - Live document range resolution via `posAtDOM` (never uses stale `blockFrom/blockTo` spans)
 */

import { EditorView, WidgetType } from '@codemirror/view'
import {
  isHttpUrl,
  normalizeClickableUrl,
  parseStandaloneLinkLine,
  type StandaloneLinkMatch
} from './urlParser'
import type { LinkCardColumns } from './linkCardConfig'
import { createIconButton, LINK_ICONS } from './linkIcons'
import { createLinkCardElement } from './LinkCardWidget'
import './linkWrapper.css'

export interface LinkWrapperItem extends StandaloneLinkMatch {
  youtubeId: string | null
}

export interface CreateLinkWrapperOptions {
  items: LinkWrapperItem[]
  columns: LinkCardColumns
  onEdit?: () => void
  onDeleteItem?: (index: number) => void
  onChangeColumns?: (cols: LinkCardColumns) => void
  onAddUrl?: (rawUrl: string) => void
  showColumnSwitcher?: boolean
}

const LINKS_FENCE_OPEN_RE = /^`{3,}\s*(?:links?|links?-grid)(?:\s+(\d+))?\s*$/i
const LINKS_FENCE_CLOSE_RE = /^`{3,}\s*$/

interface LinkWrapperHostElement extends HTMLElement {
  __linkItems?: LinkWrapperItem[]
  __linkCols?: LinkCardColumns
}

function formatLinkItemLine(item: LinkWrapperItem): string {
  if (item.label && item.label.trim() && item.label.trim() !== item.url) {
    return `[${item.label.trim()}](${item.url})`
  }
  return item.url
}

function formatLinkBlockReplacement(
  nextItems: LinkWrapperItem[],
  openLine?: string
): string {
  if (openLine) {
    return nextItems.length === 0
      ? ''
      : `${openLine}\n${nextItems.map(formatLinkItemLine).join('\n')}\n\`\`\``
  }
  return nextItems.map(formatLinkItemLine).join('\n')
}

function resolveLiveLinkBlockRange(
  view: EditorView,
  wrapEl: HTMLElement,
  fallbackFrom: number,
  fallbackTo: number
): { from: number; to: number; openLine?: string } | null {
  const doc = view.state.doc
  let domPos: number | null = null
  try {
    domPos = view.posAtDOM(wrapEl)
  } catch {
    domPos = null
  }

  if (domPos !== null && domPos >= 0 && domPos <= doc.length) {
    const anchorLine = doc.lineAt(domPos)

    // 1. Check if this wrapper belongs to a ```links ... ``` fence (either replaced or side:1 preview below source)
    for (let ln = anchorLine.number; ln >= Math.max(1, anchorLine.number - 40); ln--) {
      const trimmed = doc.line(ln).text.trim()
      if (LINKS_FENCE_OPEN_RE.test(trimmed)) {
        for (let k = ln + 1; k <= doc.lines; k++) {
          if (LINKS_FENCE_CLOSE_RE.test(doc.line(k).text.trim())) {
            const openObj = doc.line(ln)
            const closeObj = doc.line(k)
            if (anchorLine.number <= k + 1) {
              return { from: openObj.from, to: closeObj.to, openLine: openObj.text.trim() }
            }
            break
          }
        }
        break
      }
      if (ln < anchorLine.number && LINKS_FENCE_CLOSE_RE.test(trimmed)) {
        continue
      }
    }

    // 2. Check standalone bare URL line or consecutive bare URL lines
    if (parseStandaloneLinkLine(anchorLine.text)) {
      let firstNum = anchorLine.number
      while (firstNum > 1 && parseStandaloneLinkLine(doc.line(firstNum - 1).text)) {
        firstNum--
      }
      let lastNum = anchorLine.number
      while (lastNum < doc.lines && parseStandaloneLinkLine(doc.line(lastNum + 1).text)) {
        lastNum++
      }
      return { from: doc.line(firstNum).from, to: doc.line(lastNum).to }
    }
  }

  // 3. Fallback to clamped constructor offsets
  const safeFrom = Math.min(Math.max(0, fallbackFrom), doc.length)
  const safeTo = Math.min(Math.max(safeFrom, fallbackTo), doc.length)
  const firstLineText = doc.lineAt(safeFrom).text.trim()
  return {
    from: safeFrom,
    to: safeTo,
    openLine: LINKS_FENCE_OPEN_RE.test(firstLineText) ? firstLineText : undefined
  }
}

function getScroller(view: EditorView): HTMLElement {
  return (view.dom?.closest?.('.editor-scroller') as HTMLElement | null) || view.scrollDOM
}

function lockScroll(view: EditorView, scroller: HTMLElement, savedScrollTop: number): void {
  scroller.scrollTop = savedScrollTop
  view.requestMeasure?.({
    read: () => null,
    write: () => {
      scroller.scrollTop = savedScrollTop
    }
  })
}

function replaceLinkGridItems(
  view: EditorView,
  wrapEl: LinkWrapperHostElement,
  nextItems: LinkWrapperItem[],
  fallbackFrom: number,
  fallbackTo: number,
  forceCols?: LinkCardColumns
): void {
  const live = resolveLiveLinkBlockRange(view, wrapEl, fallbackFrom, fallbackTo)
  if (!live) return
  const openLine = forceCols
    ? `\`\`\`links ${forceCols}`
    : live.openLine
  const replacement = formatLinkBlockReplacement(nextItems, openLine)
  const scroller = getScroller(view)
  const savedScrollTop = scroller.scrollTop
  const sel = view.state.selection.main
  const selWasInside = sel.from < live.to && sel.to > live.from
  view.dispatch({
    changes: { from: live.from, to: live.to, insert: replacement },
    ...(selWasInside ? { selection: { anchor: live.from } } : {}),
    scrollIntoView: false
  })
  lockScroll(view, scroller, savedScrollTop)
}

function moveLinkBetweenWrappers(
  view: EditorView,
  srcWrap: LinkWrapperHostElement,
  srcIdx: number,
  dstWrap: LinkWrapperHostElement,
  dstIdx: number | null
): void {
  if (view.state.readOnly || srcWrap === dstWrap) return
  const srcItems = srcWrap.__linkItems || []
  const dstItems = dstWrap.__linkItems || []
  const moved = srcItems[srcIdx]
  if (!moved) return

  const srcRange = resolveLiveLinkBlockRange(
    view,
    srcWrap,
    Number(srcWrap.dataset.linkBlockFrom) || 0,
    Number(srcWrap.dataset.linkBlockTo) || 0
  )
  const dstRange = resolveLiveLinkBlockRange(
    view,
    dstWrap,
    Number(dstWrap.dataset.linkBlockFrom) || 0,
    Number(dstWrap.dataset.linkBlockTo) || 0
  )
  if (!srcRange || !dstRange) return
  if (srcRange.from < dstRange.to && dstRange.from < srcRange.to) return

  const nextSrc = srcItems.filter((_, i) => i !== srcIdx)
  const nextDst = dstItems.slice()
  const insertAt =
    dstIdx !== null && dstIdx >= 0 && dstIdx <= nextDst.length ? dstIdx : nextDst.length
  nextDst.splice(insertAt, 0, moved)

  const srcInsert = formatLinkBlockReplacement(nextSrc, srcRange.openLine)
  const dstInsert = formatLinkBlockReplacement(nextDst, dstRange.openLine)

  const changes =
    srcRange.from < dstRange.from
      ? [
          { from: srcRange.from, to: srcRange.to, insert: srcInsert },
          { from: dstRange.from, to: dstRange.to, insert: dstInsert }
        ]
      : [
          { from: dstRange.from, to: dstRange.to, insert: dstInsert },
          { from: srcRange.from, to: srcRange.to, insert: srcInsert }
        ]

  const scroller = getScroller(view)
  const savedScrollTop = scroller.scrollTop
  view.dispatch({ changes, scrollIntoView: false })
  lockScroll(view, scroller, savedScrollTop)
}

/**
 * Pure DOM factory for the unified link preview wrapper.
 * Used identically for single standalone URLs (1-column) and multi-link grids (1–3 columns).
 */
export function createLinkWrapperElement(opts: CreateLinkWrapperOptions): HTMLElement {
  const { items, columns, onEdit, onDeleteItem, onChangeColumns, onAddUrl, showColumnSwitcher } =
    opts

  const wrap = document.createElement('div')
  wrap.className =
    items.length === 0
      ? 'lumina-link-wrapper lumina-link-grid cols-1'
      : `lumina-link-wrapper lumina-link-grid cols-${columns}`
  wrap.setAttribute('contenteditable', 'false')

  // Compact frosted-glass floating pill (matches ```images toolbar)
  if (onEdit || (showColumnSwitcher && onChangeColumns)) {
    const toolbar = document.createElement('div')
    toolbar.className = 'lumina-link-wrapper-toolbar'

    if (showColumnSwitcher && onChangeColumns && items.length >= 2) {
      const colSwitch = document.createElement('div')
      colSwitch.className = 'lumina-link-col-switch'
      colSwitch.setAttribute('role', 'group')
      colSwitch.setAttribute('aria-label', 'Link columns')
      for (const n of [1, 2, 3] as LinkCardColumns[]) {
        const cBtn = document.createElement('button')
        cBtn.type = 'button'
        cBtn.className = `lumina-link-col-btn${columns === n ? ' active' : ''}`
        cBtn.textContent = String(n)
        cBtn.setAttribute('data-lumina-tooltip', `${n} column${n === 1 ? '' : 's'}`)
        cBtn.setAttribute('aria-label', `${n} column${n === 1 ? '' : 's'}`)
        cBtn.onmousedown = (e) => {
          e.preventDefault()
          e.stopPropagation()
        }
        cBtn.onclick = (e) => {
          e.preventDefault()
          e.stopPropagation()
          if (columns !== n) onChangeColumns(n)
        }
        colSwitch.appendChild(cBtn)
      }
      toolbar.appendChild(colSwitch)
      if (onEdit) {
        const div = document.createElement('span')
        div.className = 'lumina-link-toolbar-divider'
        toolbar.appendChild(div)
      }
    }

    if (onEdit) {
      const editBtn = createIconButton(
        'lumina-link-wrapper-edit lumina-link-grid-edit',
        LINK_ICONS.edit,
        'Edit source links',
        onEdit
      )
      toolbar.appendChild(editBtn)
    }
    wrap.appendChild(toolbar)
  }

  // Empty ```links interactive dropzone / quick-add prompt
  if (items.length === 0) {
    const emptyBox = document.createElement('div')
    emptyBox.className = 'lumina-link-grid-empty'

    const emptyInner = document.createElement('div')
    emptyInner.className = 'lumina-link-empty-inner'

    const label = document.createElement('span')
    label.className = 'lumina-link-empty-text'
    label.textContent = 'Paste a URL or drag a link card here'

    const addRow = document.createElement('div')
    addRow.className = 'lumina-link-empty-row'

    const input = document.createElement('input')
    input.type = 'url'
    input.className = 'lumina-link-empty-input'
    input.placeholder = 'https://example.com'
    input.setAttribute('aria-label', 'Add link URL')
    input.addEventListener('mousedown', (e) => e.stopPropagation())
    input.addEventListener('click', (e) => e.stopPropagation())

    const errorEl = document.createElement('span')
    errorEl.className = 'lumina-link-empty-error'
    errorEl.setAttribute('role', 'alert')
    errorEl.style.display = 'none'

    const clearError = () => {
      input.classList.remove('is-invalid')
      errorEl.style.display = 'none'
      errorEl.textContent = ''
    }

    const showError = (msg: string) => {
      input.classList.add('is-invalid')
      errorEl.textContent = msg
      errorEl.style.display = 'block'
    }

    input.addEventListener('input', clearError)

    const submitUrl = () => {
      const raw = input.value.trim()
      if (!raw) {
        input.focus()
        return
      }
      const normalized = normalizeClickableUrl(raw)
      if (!normalized || !isHttpUrl(normalized)) {
        showError('Enter a valid URL (e.g. https://example.com)')
        input.focus()
        return
      }
      clearError()
      input.value = ''
      onAddUrl?.(normalized)
    }

    input.addEventListener('keydown', (e) => {
      e.stopPropagation()
      if (e.key === 'Enter') {
        e.preventDefault()
        submitUrl()
      }
    })

    const addBtn = document.createElement('button')
    addBtn.type = 'button'
    addBtn.className = 'lumina-link-empty-btn'
    addBtn.textContent = '+ Add link'
    addBtn.onmousedown = (e) => {
      e.preventDefault()
      e.stopPropagation()
    }
    addBtn.onclick = (e) => {
      e.preventDefault()
      e.stopPropagation()
      if (input.value.trim()) {
        submitUrl()
      } else {
        input.focus()
      }
    }

    addRow.appendChild(input)
    addRow.appendChild(addBtn)
    emptyInner.appendChild(label)
    emptyInner.appendChild(addRow)
    emptyInner.appendChild(errorEl)
    emptyBox.appendChild(emptyInner)
    wrap.appendChild(emptyBox)
    return wrap
  }

  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    const card = createLinkCardElement({
      url: item.url,
      label: item.label,
      youtubeId: item.youtubeId,
      onDelete: onDeleteItem ? () => onDeleteItem(i) : undefined,
      inGrid: true
    })
    card.dataset.linkCardIdx = String(i)
    // If a 2-column grid has an odd number of links (e.g. 3 links), span the last card cleanly across both columns
    if (columns === 2 && items.length % 2 === 1 && i === items.length - 1) {
      card.classList.add('is-grid-span-full')
    }
    wrap.appendChild(card)
  }

  return wrap
}

/**
 * CodeMirror 6 block widget wrapping one or more link preview cards in the unified `LinkWrapper`.
 */
export class LinkWrapperWidget extends WidgetType {
  readonly items: LinkWrapperItem[]
  readonly columns: LinkCardColumns
  readonly blockFrom: number
  readonly blockTo: number
  readonly onEnterSource: (view: EditorView, pos: number) => void
  readonly onDeleteItem?: (view: EditorView, itemIndex: number, from: number, to: number) => void

  constructor(
    items: LinkWrapperItem[],
    columns: LinkCardColumns,
    blockFrom: number,
    blockTo: number,
    onEnterSource: (view: EditorView, pos: number) => void,
    onDeleteItem?: (view: EditorView, itemIndex: number, from: number, to: number) => void
  ) {
    super()
    this.items = items
    this.columns = columns
    this.blockFrom = blockFrom
    this.blockTo = blockTo
    this.onEnterSource = onEnterSource
    this.onDeleteItem = onDeleteItem
  }

  get estimatedHeight(): number {
    if (this.items.length === 0) return 96
    const rows = Math.ceil(this.items.length / this.columns)
    return rows * 86
  }

  eq(other: LinkWrapperWidget): boolean {
    if (other.columns !== this.columns || other.items.length !== this.items.length) return false
    return this.items.every(
      (it, idx) =>
        it.url === other.items[idx].url &&
        it.label === other.items[idx].label &&
        it.youtubeId === other.items[idx].youtubeId
    )
  }

  private resolveLiveRange(view: EditorView, wrapEl: HTMLElement): { from: number; to: number } {
    const live = resolveLiveLinkBlockRange(view, wrapEl, this.blockFrom, this.blockTo)
    if (live) return { from: live.from, to: live.to }
    const docLen = view.state.doc.length
    const from = Math.min(Math.max(0, this.blockFrom), docLen)
    const to = Math.min(docLen, Math.max(from, this.blockTo))
    return { from, to }
  }

  private selectBlockInEditor(view: EditorView, wrapEl: HTMLElement): void {
    const { from, to } = this.resolveLiveRange(view, wrapEl)
    const sel = view.state.selection.main
    if (!sel.empty && sel.from <= from && sel.to >= to) {
      return
    }
    view.dispatch({
      selection: { anchor: from, head: to }
    })
    view.focus()
  }

  toDOM(view: EditorView): HTMLElement {
    let wrapEl: LinkWrapperHostElement
    wrapEl = createLinkWrapperElement({
      items: this.items,
      columns: this.columns,
      showColumnSwitcher: true,
      onEdit: () => {
        const { from } = this.resolveLiveRange(view, wrapEl)
        this.onEnterSource(view, from)
      },
      onDeleteItem: this.onDeleteItem
        ? (itemIndex: number) => {
            const { from, to } = this.resolveLiveRange(view, wrapEl)
            this.onDeleteItem?.(view, itemIndex, from, to)
          }
        : undefined,
      onChangeColumns: (targetCols: LinkCardColumns) => {
        if (view.state.readOnly) return
        const liveItems = wrapEl.__linkItems || this.items
        replaceLinkGridItems(view, wrapEl, liveItems, this.blockFrom, this.blockTo, targetCols)
      },
      onAddUrl: (rawUrl: string) => {
        if (view.state.readOnly) return
        const liveItems = wrapEl.__linkItems || this.items
        const nextItem: LinkWrapperItem = {
          url: rawUrl,
          label: undefined,
          youtubeId: null
        }
        replaceLinkGridItems(
          view,
          wrapEl,
          [...liveItems, nextItem],
          this.blockFrom,
          this.blockTo
        )
      }
    }) as LinkWrapperHostElement

    wrapEl.__linkItems = this.items
    wrapEl.__linkCols = this.columns
    wrapEl.dataset.linkBlockFrom = String(this.blockFrom)
    wrapEl.dataset.linkBlockTo = String(this.blockTo)

    // Right-click (Windows/Linux) or Ctrl+Click (macOS): select the link block in CodeMirror
    wrapEl.addEventListener('contextmenu', () => {
      this.selectBlockInEditor(view, wrapEl)
    })

    // Pointer-based drag-to-swap within the same grid AND drag-to-move between different ```links grids
    // (works natively inside Tauri WebView2; normal click still opens the URL / YouTube modal cleanly)
    let pointerDragged = false
    const cards = wrapEl.querySelectorAll<HTMLElement>('.lumina-link-card')
    cards.forEach((card, idx) => {
      card.addEventListener('pointerdown', (e: PointerEvent) => {
        const target = e.target as HTMLElement | null
        if (target?.closest('button, input')) return
        if (e.button === 2 || (e.button === 0 && e.ctrlKey)) {
          this.selectBlockInEditor(view, wrapEl)
          return
        }
        if (e.button !== 0 || view.state.readOnly) return

        const startX = e.clientX
        const startY = e.clientY
        let started = false
        let ghost: HTMLElement | null = null
        let hoveredTargetWrap: LinkWrapperHostElement | null = null
        let hoveredTargetIdx: number | null = null

        const clearHighlights = () => {
          view.dom
            .querySelectorAll('.lumina-link-card.is-swap-target')
            .forEach((el) => el.classList.remove('is-swap-target'))
          view.dom
            .querySelectorAll('.lumina-link-wrapper.is-grid-drop-target')
            .forEach((el) => el.classList.remove('is-grid-drop-target'))
        }

        const onMove = (ev: PointerEvent) => {
          if (!started && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return
          if (!started) {
            started = true
            pointerDragged = true
            card.classList.add('is-dragging')
            document.body.style.cursor = 'grabbing'
            const rect = card.getBoundingClientRect()
            ghost = card.cloneNode(true) as HTMLElement
            ghost.style.cssText = `position:fixed;left:${rect.left}px;top:${rect.top}px;width:${Math.min(rect.width, 280)}px;height:${Math.min(rect.height, 92)}px;pointer-events:none;z-index:999999;opacity:0.88;transform:scale(1.02);box-shadow:0 12px 32px rgba(0,0,0,0.4);border-radius:10px;transition:none;`
            document.body.appendChild(ghost)
          }
          if (ghost) {
            ghost.style.left = `${ev.clientX - ghost.offsetWidth / 2}px`
            ghost.style.top = `${ev.clientY - ghost.offsetHeight / 2}px`
          }
          clearHighlights()
          const hit = document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null
          const targetWrap = hit?.closest('.lumina-link-wrapper') as LinkWrapperHostElement | null
          const targetCard = hit?.closest('.lumina-link-card') as HTMLElement | null

          if (targetWrap && view.dom.contains(targetWrap)) {
            if (targetWrap === wrapEl) {
              if (targetCard && wrapEl.contains(targetCard)) {
                const tIdx = Number(targetCard.dataset.linkCardIdx)
                if (Number.isFinite(tIdx) && tIdx !== idx) {
                  hoveredTargetWrap = wrapEl
                  hoveredTargetIdx = tIdx
                  targetCard.classList.add('is-swap-target')
                } else {
                  hoveredTargetWrap = null
                  hoveredTargetIdx = null
                }
              } else {
                hoveredTargetWrap = null
                hoveredTargetIdx = null
              }
            } else {
              hoveredTargetWrap = targetWrap
              targetWrap.classList.add('is-grid-drop-target')
              if (targetCard && targetWrap.contains(targetCard)) {
                const tIdx = Number(targetCard.dataset.linkCardIdx)
                hoveredTargetIdx = Number.isFinite(tIdx) ? tIdx : null
                targetCard.classList.add('is-swap-target')
              } else {
                hoveredTargetIdx = null
              }
            }
          } else {
            hoveredTargetWrap = null
            hoveredTargetIdx = null
          }
        }

        const onUp = () => {
          window.removeEventListener('pointermove', onMove)
          window.removeEventListener('pointerup', onUp)
          window.removeEventListener('pointercancel', onUp)
          clearHighlights()
          card.classList.remove('is-dragging')
          document.body.style.cursor = ''
          if (ghost) {
            ghost.remove()
            ghost = null
          }
          if (!started) return
          window.setTimeout(() => {
            pointerDragged = false
          }, 60)

          if (hoveredTargetWrap === wrapEl && hoveredTargetIdx !== null && hoveredTargetIdx !== idx) {
            const cur = wrapEl.__linkItems || this.items
            const swapped = cur.slice()
            const tmp = swapped[idx]
            swapped[idx] = swapped[hoveredTargetIdx]
            swapped[hoveredTargetIdx] = tmp
            replaceLinkGridItems(view, wrapEl, swapped, this.blockFrom, this.blockTo)
          } else if (hoveredTargetWrap && hoveredTargetWrap !== wrapEl) {
            moveLinkBetweenWrappers(view, wrapEl, idx, hoveredTargetWrap, hoveredTargetIdx)
          }
        }

        window.addEventListener('pointermove', onMove)
        window.addEventListener('pointerup', onUp)
        window.addEventListener('pointercancel', onUp)
      })
    })

    // Suppress click opening the URL if the user just finished a pointer drag
    wrapEl.addEventListener(
      'click',
      (e) => {
        if (pointerDragged) {
          e.preventDefault()
          e.stopImmediatePropagation()
        }
      },
      true
    )

    return wrapEl
  }

  ignoreEvent(event: Event): boolean {
    const target = event.target as HTMLElement | null
    if (target?.closest('button, input')) return true
    if (event.type === 'contextmenu') return false
    return true
  }
}
