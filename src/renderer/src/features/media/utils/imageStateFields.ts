/**
 * Project Structure Standard: features/media/utils/imageStateFields.ts
 * CodeMirror state fields, effects, source-mode chrome, carousel group persistence,
 * and safe image deletion builders shared across the image extension modules.
 */

import { Decoration, EditorView, WidgetType } from '@codemirror/view'
import { StateEffect, StateField, type EditorState } from '@codemirror/state'
import { useSettingsStore } from '../../../core/store/SettingStore'
import type { CarouselSlide } from '../hooks/imageCarouselWidget'
import {
  IMAGES_FENCE_CLOSE_RE,
  buildGroupKey,
  buildSlideMarkdown,
  lineHasImageSyntax,
  parseImageFenceHeader,
  parseImageFenceLine,
  parseImageOnlyLine
} from '../hooks/imageFenceUtils'
import {
  getCachedAssetUrl,
  getEditorScroller,
  isDirectImageUrl,
  lockScrollDuringMeasure,
  normalizeAssetKey,
  resolveLocalAssetUrl
} from './imageAssetCache'

function loadGroupedCarouselGroups(): Set<string> {
  try {
    const raw = useSettingsStore.getState().settings.groupedCarouselGroups
    return Array.isArray(raw) ? new Set(raw.filter((k) => typeof k === 'string')) : new Set()
  } catch {
    return new Set()
  }
}

function saveGroupedCarouselGroups(groups: Set<string>): void {
  try {
    const list = Array.from(groups)
    void useSettingsStore.getState().updateSetting('groupedCarouselGroups', list)
  } catch {
    // Ignore persistence errors in headless tests
  }
}

export const toggleCarouselGroupEffect = StateEffect.define<string>()
export const ensureGroupedCarouselGroupEffect = StateEffect.define<string>()
export const clearGroupedCarouselGroupEffect = StateEffect.define<string>()
export const syncGroupedCarouselGroupsEffect = StateEffect.define<string[]>()
export const openImageSourceEffect = StateEffect.define<{ from: number; to: number }>()
export const closeImageSourceEffect = StateEffect.define<null>()

export const imageSourceLineDeco = Decoration.line({ class: 'cm-image-source-line' })

export class ImageSourceBarWidget extends WidgetType {
  readonly labelText: string

  constructor(labelText = 'Images Source') {
    super()
    this.labelText = labelText
  }

  eq(other: ImageSourceBarWidget): boolean {
    return other.labelText === this.labelText
  }

  toDOM(view: EditorView): HTMLElement {
    const bar = document.createElement('div')
    bar.className = 'cm-image-source-bar'
    bar.setAttribute('contenteditable', 'false')

    const label = document.createElement('span')
    label.className = 'cm-image-source-hint'
    label.textContent = this.labelText
    bar.appendChild(label)

    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'cm-image-source-done-btn'
    btn.textContent = 'Preview'
    btn.setAttribute('data-lumina-tooltip', 'Return to image preview (Esc)')
    btn.setAttribute('aria-label', 'Return to image preview (Esc)')
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault()
      e.stopPropagation()
    })
    btn.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      view.dispatch({ effects: closeImageSourceEffect.of(null) })
    })
    bar.addEventListener('mousedown', (e) => {
      if ((e.target as HTMLElement | null)?.closest('button')) return
      e.preventDefault()
      e.stopPropagation()
      const range = view.state.field(imageSourceRangeField, false)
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

export const imageSourceRangeField = StateField.define<{ from: number; to: number } | null>({
  create: () => null,
  update(prev, tr) {
    let next = prev

    if (next && tr.docChanged) {
      const docLen = tr.state.doc.length
      const mappedFrom = Math.max(0, Math.min(docLen, tr.changes.mapPos(next.from, -1)))
      const mappedTo = Math.max(mappedFrom, Math.min(docLen, tr.changes.mapPos(next.to, 1)))
      next = { from: mappedFrom, to: mappedTo }
    }

    for (const effect of tr.effects) {
      if (effect.is(openImageSourceEffect)) {
        next = effect.value
      } else if (effect.is(closeImageSourceEffect)) {
        next = null
      }
    }

    // Stays in explicit Source mode until the user clicks "Preview" (or presses Escape),
    // or until the entire source range is deleted from the document.
    if (next && tr.docChanged && next.from >= tr.state.doc.length && next.to >= tr.state.doc.length) {
      next = null
    }

    return next
  }
})

export function getImageSourceRange(state: EditorState): { from: number; to: number } | null {
  return state.field(imageSourceRangeField, false) ?? null
}

export function isPosInImageSource(state: EditorState, pos: number): boolean {
  const range = state.field(imageSourceRangeField, false)
  return Boolean(range && pos >= range.from && pos <= range.to)
}

export function openImageGroupSource(view: EditorView, from: number, to: number): void {
  const doc = view.state.doc
  const safeFrom = Math.min(Math.max(0, from), doc.length)
  const safeTo = Math.min(Math.max(safeFrom, to), doc.length)
  const startLine = doc.lineAt(safeFrom)
  const endLine = doc.lineAt(safeTo)

  // Toggle back to Preview if this exact range is already open in Source mode
  const current = view.state.field(imageSourceRangeField, false)
  if (current && startLine.from <= current.to && endLine.to >= current.from) {
    view.dispatch({ effects: closeImageSourceEffect.of(null), scrollIntoView: false })
    return
  }

  // If the group is currently a cramped same-line row (`![a](u1) ![b](u2) ...`),
  // cleanly format it into a multi-line ```images N block (just like ```links,
  // one image per line with no bullet points) so Source mode is always readable.
  if (startLine.number === endLine.number) {
    const slides = parseImageOnlyLine(startLine.from, startLine.text)
    if (slides && slides.length >= 2) {
      const cols = Math.min(4, Math.max(2, slides.length))
      const formatted = `\`\`\`images ${cols}\n${slides.map((s) => buildSlideMarkdown(s)).join('\n')}\n\`\`\``
      const newTo = startLine.from + formatted.length
      view.dispatch({
        changes: { from: startLine.from, to: startLine.to, insert: formatted },
        effects: openImageSourceEffect.of({ from: startLine.from, to: newTo }),
        selection: { anchor: startLine.from },
        scrollIntoView: false
      })
      view.focus()
      return
    }
  }

  view.dispatch({
    effects: openImageSourceEffect.of({ from: startLine.from, to: endLine.to }),
    selection: { anchor: startLine.from },
    scrollIntoView: false
  })
  view.focus()
}

export const groupedCarouselGroupsField = StateField.define<Set<string>>({
  create: () => loadGroupedCarouselGroups(),
  update(prev, tr) {
    let next = prev
    let changed = false
    for (const effect of tr.effects) {
      if (effect.is(toggleCarouselGroupEffect)) {
        next = new Set(next)
        if (next.has(effect.value)) {
          next.delete(effect.value)
        } else {
          next.add(effect.value)
        }
        changed = true
      } else if (effect.is(ensureGroupedCarouselGroupEffect)) {
        if (!next.has(effect.value)) {
          next = new Set(next)
          next.add(effect.value)
          changed = true
        }
      } else if (effect.is(clearGroupedCarouselGroupEffect)) {
        if (next.has(effect.value)) {
          next = new Set(next)
          next.delete(effect.value)
          changed = true
        }
      } else if (effect.is(syncGroupedCarouselGroupsEffect)) {
        const incoming = new Set(effect.value.filter((k) => typeof k === 'string'))
        if (
          incoming.size !== next.size ||
          Array.from(incoming).some((k) => !next.has(k))
        ) {
          return incoming
        }
      }
    }
    if (changed) saveGroupedCarouselGroups(next)
    return next
  }
})

export function loadCarouselAlignment(groupKey: string): 'left' | 'center' | 'right' | undefined {
  try {
    const map = useSettingsStore.getState().settings.carouselAlignments
    const val = map?.[groupKey]
    return val === 'left' || val === 'right' || val === 'center' ? val : undefined
  } catch {
    return undefined
  }
}

export function carryOverCarouselAlignment(oldKey: string, newKey: string): void {
  if (!oldKey || !newKey || oldKey === newKey) return
  try {
    const prev = useSettingsStore.getState().settings.carouselAlignments || {}
    const existing = prev[oldKey]
    if (existing === 'left' || existing === 'right' || existing === 'center') {
      if (prev[newKey] !== existing) {
        void useSettingsStore.getState().updateSetting('carouselAlignments', {
          ...prev,
          [newKey]: existing
        })
      }
    }
  } catch {
    // Ignore persistence errors in headless tests
  }
}

export function saveCarouselAlignment(groupKey: string, align: 'left' | 'center' | 'right'): void {
  try {
    const prev = useSettingsStore.getState().settings.carouselAlignments || {}
    void useSettingsStore.getState().updateSetting('carouselAlignments', {
      ...prev,
      [groupKey]: align
    })
  } catch {
    // Ignore persistence errors in headless tests
  }
}

export function switchGroupToColumns(view: EditorView, slides: CarouselSlide[]): void {
  if (slides.length < 2) return
  const doc = view.state.doc
  const firstLine = doc.lineAt(Math.min(Math.max(0, slides[0].from), doc.length))
  const lastLine = doc.lineAt(Math.min(Math.max(0, slides[slides.length - 1].to), doc.length))
  const scroller = getEditorScroller(view)
  const savedScrollTop = scroller.scrollTop
  const cols = Math.min(4, Math.max(2, slides.length))
  // Store column layout as a clean ```images N block so every image stays on its own
  // sequential line when inspecting Source mode (instead of one cramped plain-text line).
  const fencedBlock = `\`\`\`images ${cols}\n${slides.map((s) => buildSlideMarkdown(s)).join('\n')}\n\`\`\``
  view.dispatch({
    changes: { from: firstLine.from, to: lastLine.to, insert: fencedBlock },
    scrollIntoView: false
  })
  lockScrollDuringMeasure(view, scroller, savedScrollTop)
}

export const CAROUSEL_HELPERS = {
  isDirectImageUrl,
  resolveLocalAssetUrl,
  getCachedAssetUrl,
  getAlignment: loadCarouselAlignment,
  setAlignment: saveCarouselAlignment,
  onSwitchToColumns: switchGroupToColumns,
  onEditSource: openImageGroupSource,
  onMutateCarouselGroup: (
    view: EditorView,
    change:
      | { from: number; to: number; insert: string }
      | Array<{ from: number; to: number; insert: string }>,
    oldKey: string | string[],
    nextKey: string | null,
    selectionAnchor?: number
  ) => {
    const scroller = getEditorScroller(view)
    const savedScrollTop = scroller.scrollTop
    const oldKeys = Array.isArray(oldKey) ? oldKey : [oldKey]
    const effects: StateEffect<unknown>[] = oldKeys
      .filter(Boolean)
      .map((k) => clearGroupedCarouselGroupEffect.of(k))
    if (nextKey) {
      effects.push(ensureGroupedCarouselGroupEffect.of(nextKey))
    }
    view.dispatch({
      changes: change,
      ...(selectionAnchor !== undefined ? { selection: { anchor: selectionAnchor } } : {}),
      effects,
      scrollIntoView: false
    })
    lockScrollDuringMeasure(view, scroller, savedScrollTop)
  }
}

export interface ImageDeletionRange {
  from: number
  to: number
  isStandalone: boolean
}

/**
 * Builds a CodeMirror transaction spec that deletes the given image ranges
 * WITHOUT ever landing the selection cursor onto an adjacent non-empty line
 * (such as a Mermaid block, URL link card, or another image), so untouched
 * blocks never explode into raw markdown source.
 */
export function buildSafeImageDeletionSpec(
  state: EditorState,
  rawRanges: ImageDeletionRange[],
  effects: StateEffect<unknown>[] = []
): {
  changes: Array<{ from: number; to: number; insert: string }>
  effects: StateEffect<unknown>[]
  selection?: { anchor: number }
  scrollIntoView: false
} {
  const doc = state.doc
  const sel = state.selection.main
  const sorted = rawRanges.slice().sort((a, b) => a.from - b.from)

  const expanded: Array<{ from: number; to: number }> = []
  let safeAnchor: number | undefined

  for (const r of sorted) {
    const from = r.from
    const to = r.to

    if (r.isStandalone) {
      const fullTo = to < doc.length ? to + 1 : to
      const selTouches = sel.from <= fullTo && sel.to >= from

      if (selTouches) {
        const nextLineIsNonEmpty =
          fullTo < doc.length && doc.lineAt(fullTo).text.trim().length > 0
        if (nextLineIsNonEmpty) {
          // Leave an empty line at `from` so the next line (Mermaid, URL, image)
          // isn't pulled onto the cursor and flipped into raw source mode.
          expanded.push({ from, to })
          safeAnchor = from
          continue
        }
      }

      expanded.push({ from, to: fullTo })
    } else {
      expanded.push({ from, to })
    }
  }

  // Merge overlapping/adjacent ranges
  const merged: Array<{ from: number; to: number }> = []
  for (const r of expanded) {
    const prev = merged[merged.length - 1]
    if (prev && r.from <= prev.to) {
      prev.to = Math.max(prev.to, r.to)
    } else {
      merged.push({ ...r })
    }
  }

  // Remap safeAnchor if earlier deletions shifted it
  if (safeAnchor !== undefined) {
    let shift = 0
    for (const r of merged) {
      if (r.to <= safeAnchor) {
        shift += r.to - r.from
      }
    }
    safeAnchor = Math.max(0, safeAnchor - shift)
  }

  return {
    changes: merged.map((r) => ({ from: r.from, to: r.to, insert: '' })),
    effects,
    ...(safeAnchor !== undefined ? { selection: { anchor: safeAnchor } } : {}),
    scrollIntoView: false
  }
}

export function findDeletedAssetRanges(
  doc: EditorState['doc'],
  matcher: (normUrl: string) => boolean
): ImageDeletionRange[] {
  const rawRanges: ImageDeletionRange[] = []
  const regex = /!\[([^\]]*)\]\(([^)]+)\)/g
  let lineNum = 1
  while (lineNum <= doc.lines) {
    const line = doc.line(lineNum)

    // Handle ```images / ```gallery fences cleanly (including bare asset paths and empty-fence cleanup)
    if (parseImageFenceHeader(line.text).isOpen) {
      let endLineNum = -1
      for (let k = lineNum + 1; k <= doc.lines; k++) {
        if (IMAGES_FENCE_CLOSE_RE.test(doc.line(k).text.trim())) {
          endLineNum = k
          break
        }
      }
      if (endLineNum !== -1) {
        const innerRanges: ImageDeletionRange[] = []
        let remainingSlides = 0
        for (let k = lineNum + 1; k < endLineNum; k++) {
          const inner = doc.line(k)
          const parsed = parseImageFenceLine(inner.from, inner.text)
          if (!parsed || parsed.length === 0) continue
          const matchedSlides = parsed.filter((s) => matcher(normalizeAssetKey(s.url)))
          remainingSlides += parsed.length - matchedSlides.length
          if (matchedSlides.length === 0) continue
          if (matchedSlides.length === parsed.length) {
            innerRanges.push({ from: inner.from, to: inner.to, isStandalone: true })
          } else {
            for (const s of matchedSlides) {
              innerRanges.push({ from: s.from, to: s.to, isStandalone: false })
            }
          }
        }
        if (innerRanges.length > 0) {
          if (remainingSlides === 0) {
            // Every image in this ```images block was deleted — remove the whole fence cleanly
            rawRanges.push({
              from: line.from,
              to: doc.line(endLineNum).to,
              isStandalone: true
            })
          } else {
            rawRanges.push(...innerRanges)
          }
        }
        lineNum = endLineNum + 1
        continue
      }
    }

    if (!lineHasImageSyntax(line.text)) {
      lineNum++
      continue
    }
    regex.lastIndex = 0
    let m: RegExpExecArray | null = null
    while ((m = regex.exec(line.text)) !== null) {
      if (!matcher(normalizeAssetKey(m[2]))) continue
      const matchFrom = line.from + m.index
      const matchTo = matchFrom + m[0].length
      if (line.text.trim() === m[0]) {
        rawRanges.push({ from: line.from, to: line.to, isStandalone: true })
      } else {
        rawRanges.push({ from: matchFrom, to: matchTo, isStandalone: false })
      }
    }
    lineNum++
  }
  return rawRanges
}

export function buildPreserveSeparatedEffects(
  state: EditorState,
  delFrom: number,
  delTo: number,
  oldKey: string | null | undefined
): StateEffect<string>[] {
  if (!oldKey) return []
  const grouped = state.field(groupedCarouselGroupsField, false)
  if (!grouped?.has(oldKey)) return []

  const doc = state.doc
  const totalLines = doc.lines
  const anchorLine = doc.lineAt(Math.min(Math.max(0, delFrom), doc.length))

  // Expand up/down across consecutive image-only / blank lines
  let start = anchorLine.number
  while (start > 1) {
    const txt = doc.line(start - 1).text
    if (txt.trim() === '' || parseImageOnlyLine(doc.line(start - 1).from, txt)) {
      start -= 1
    } else {
      break
    }
  }
  let end = anchorLine.number
  while (end < totalLines) {
    const txt = doc.line(end + 1).text
    if (txt.trim() === '' || parseImageOnlyLine(doc.line(end + 1).from, txt)) {
      end += 1
    } else {
      break
    }
  }

  const remaining: CarouselSlide[] = []
  for (let n = start; n <= end; n++) {
    const line = doc.line(n)
    const slides = parseImageOnlyLine(line.from, line.text)
    if (!slides) continue
    for (const s of slides) {
      // Skip any slide overlapping the deleted range
      if (s.from < delTo && s.to > delFrom) continue
      remaining.push(s)
    }
  }

  if (remaining.length < 2) return []
  const newKey = buildGroupKey(remaining)
  carryOverCarouselAlignment(oldKey, newKey)
  if (newKey === oldKey || grouped.has(newKey)) return []
  return [ensureGroupedCarouselGroupEffect.of(newKey)]
}

export function buildPreserveSeparatedEffectsForRanges(
  state: EditorState,
  deletedRanges: Array<{ from: number; to: number }>
): StateEffect<string>[] {
  const grouped = state.field(groupedCarouselGroupsField, false)
  if (!grouped || grouped.size === 0 || deletedRanges.length === 0) return []

  const doc = state.doc
  const totalLines = doc.lines
  const effects: StateEffect<string>[] = []
  const seenKeys = new Set<string>()

  let i = 1
  while (i <= totalLines) {
    const line = doc.line(i)
    const firstSlides = parseImageOnlyLine(line.from, line.text)
    if (!firstSlides) {
      i++
      continue
    }
    const group: CarouselSlide[] = [...firstSlides]
    let cursorLine = i + 1
    let lastSlideLine = i
    while (cursorLine <= totalLines) {
      const nextLine = doc.line(cursorLine)
      if (nextLine.text.trim() === '') {
        cursorLine++
        continue
      }
      const nextSlides = parseImageOnlyLine(nextLine.from, nextLine.text)
      if (nextSlides) {
        group.push(...nextSlides)
        lastSlideLine = cursorLine
        cursorLine++
      } else {
        break
      }
    }

    if (group.length >= 2) {
      const oldKey = buildGroupKey(group)
      const remaining = group.filter(
        (s) => !deletedRanges.some((r) => s.from < r.to && s.to > r.from)
      )
      if (remaining.length >= 2 && remaining.length < group.length) {
        const newKey = buildGroupKey(remaining)
        carryOverCarouselAlignment(oldKey, newKey)
        if (
          grouped.has(oldKey) &&
          newKey !== oldKey &&
          !grouped.has(newKey) &&
          !seenKeys.has(newKey)
        ) {
          seenKeys.add(newKey)
          effects.push(ensureGroupedCarouselGroupEffect.of(newKey))
        }
      }
    }
    i = lastSlideLine + 1
  }

  return effects
}
