/**
 * Project Structure Standard: features/media/hooks/imageExtension.ts
 * Entry orchestrator for Lumina's CodeMirror 6 Image Extension.
 *
 * Modular architecture:
 * - `../utils/imageAssetCache.ts`         — URL resolution, LRU/negative cache, height cache, scroll lock
 * - `../utils/imageStateFields.ts`        — StateFields, StateEffects, source chrome, safe deletion builders
 * - `../utils/imageWidgetInteractions.ts` — Standalone image drag, drop-to-group, and resize handle
 * - `./imageWidget.ts`                    — Standalone & inline `ImageWidget`
 * - `./imageSyncAndKeymap.ts`             — Asset sync ViewPlugin & ```images fence auto-close keymap
 * - `./imageCarouselWidget.ts`            — Swipeable image carousel album widget
 * - `./imageGridWidget.ts`                — Side-by-side ```images [2|3|4] column grid widget
 */

import { WidgetType, EditorView, Decoration, type DecorationSet } from '@codemirror/view'
import { StateField, type EditorState } from '@codemirror/state'
import '../css/imageExtension.css'
import { ImageCarouselWidget, type CarouselSlide } from './imageCarouselWidget'
import { ImageGridWidget } from './imageGridWidget'
import {
  IMAGES_FENCE_CLOSE_RE,
  buildGroupKey,
  buildSlideMarkdown,
  isVideoMediaUrl,
  lineHasImageSyntax,
  parseImageFenceHeader,
  parseImageFenceLine,
  parseImageOnlyLine
} from './imageFenceUtils'
import {
  getEditorScroller,
  lockScrollDuringMeasure
} from '../utils/imageAssetCache'
import {
  CAROUSEL_HELPERS,
  ImageSourceBarWidget,
  clearGroupedCarouselGroupEffect,
  closeImageSourceEffect,
  ensureGroupedCarouselGroupEffect,
  groupedCarouselGroupsField,
  imageSourceLineDeco,
  imageSourceRangeField,
  openImageSourceEffect,
  syncGroupedCarouselGroupsEffect,
  toggleCarouselGroupEffect
} from '../utils/imageStateFields'
import { ImageWidget } from './imageWidget'
import { assetDeletedSyncPlugin, imageFenceAutoCloseKeymap } from './imageSyncAndKeymap'

// Re-export public API so all existing callers and tests stay 100% compatible
export {
  getEditorScroller,
  isAssetKnownMissing,
  getCachedAssetUrl,
  invalidateAssetCache,
  markAssetDeleted,
  reconcileWorkspaceAssets,
  isDirectImageUrl,
  resolveLocalAssetUrl
} from '../utils/imageAssetCache'
export { getImageSourceRange, isPosInImageSource } from '../utils/imageStateFields'
export { ImageWidget } from './imageWidget'

function buildDecorations(state: EditorState): DecorationSet {
  const widgets: any[] = []
  const selection = state.selection.main
  const totalLines = state.doc.lines
  const grouped = state.field(groupedCarouselGroupsField, false)
  const activeSourceRange = state.field(imageSourceRangeField, false)

  const isGroupInSourceMode = (from: number, to: number): boolean =>
    Boolean(activeSourceRange && from <= activeSourceRange.to && to >= activeSourceRange.from)

  const addUnifiedSourceChrome = (
    startLineNo: number,
    endLineNo: number,
    labelText: string,
    livePreviewWidget: WidgetType
  ) => {
    const startLine = state.doc.line(startLineNo)
    const endLine = state.doc.line(endLineNo)
    widgets.push(
      Decoration.widget({
        widget: new ImageSourceBarWidget(labelText),
        block: true,
        side: -1
      }).range(startLine.from)
    )
    for (let ln = startLineNo; ln <= endLineNo; ln++) {
      widgets.push(imageSourceLineDeco.range(state.doc.line(ln).from))
    }
    widgets.push(
      Decoration.widget({
        widget: livePreviewWidget,
        block: true,
        side: 1
      }).range(endLine.to)
    )
  }

  let i = 1
  while (i <= totalLines) {
    const line = state.doc.line(i)
    const text = line.text

    // 0. Fenced ```images [2|3|4] or ```gallery [2|3|4] block (matching ```links)
    const fenceHeader = parseImageFenceHeader(text)
    if (fenceHeader.isOpen) {
      let endLineNum = -1
      const fenceSlides: CarouselSlide[] = []
      for (let k = i + 1; k <= totalLines; k++) {
        const inner = state.doc.line(k)
        if (IMAGES_FENCE_CLOSE_RE.test(inner.text.trim())) {
          endLineNum = k
          break
        }
        const parsed = parseImageFenceLine(inner.from, inner.text)
        if (parsed) {
          fenceSlides.push(...parsed)
        }
      }
      if (endLineNum !== -1) {
        const endLine = state.doc.line(endLineNum)
        const blockFrom = line.from
        const blockTo = endLine.to
        const cursorInside = selection.from < blockTo && selection.to > blockFrom
        const inExplicitSource = isGroupInSourceMode(blockFrom, blockTo)
        const inSource = fenceSlides.length === 0 ? inExplicitSource || cursorInside : inExplicitSource
        const groupKey = `fence:${blockFrom}:${buildGroupKey(fenceSlides)}`
        const fenceInfo = {
          openLine: text.trim(),
          from: blockFrom,
          to: blockTo,
          explicitCols: fenceHeader.explicitCols
        }
        const gridWidget = new ImageGridWidget(
          fenceSlides,
          {
            ...CAROUSEL_HELPERS,
            onSwitchToCarousel: (view, slides) => {
              const doc = view.state.doc
              const scroller = getEditorScroller(view)
              const savedScrollTop = scroller.scrollTop
              const multiLine = slides.map((s) => buildSlideMarkdown(s)).join('\n')
              view.dispatch({
                changes: {
                  from: Math.min(blockFrom, doc.length),
                  to: Math.min(blockTo, doc.length),
                  insert: multiLine
                },
                effects: [
                  ensureGroupedCarouselGroupEffect.of(buildGroupKey(slides)),
                  closeImageSourceEffect.of(null)
                ],
                scrollIntoView: false
              })
              lockScrollDuringMeasure(view, scroller, savedScrollTop)
            },
            onSwitchToStack: (view, slides) => {
              const doc = view.state.doc
              const scroller = getEditorScroller(view)
              const savedScrollTop = scroller.scrollTop
              const multiLine = slides.map((s) => buildSlideMarkdown(s)).join('\n')
              view.dispatch({
                changes: {
                  from: Math.min(blockFrom, doc.length),
                  to: Math.min(blockTo, doc.length),
                  insert: multiLine
                },
                effects: [
                  clearGroupedCarouselGroupEffect.of(buildGroupKey(slides)),
                  closeImageSourceEffect.of(null)
                ],
                scrollIntoView: false
              })
              lockScrollDuringMeasure(view, scroller, savedScrollTop)
            }
          },
          groupKey,
          fenceInfo
        )
        // Obsidian / ```links standard:
        // - Empty ```images blocks keep Source chrome + fence lines visible, with dropzone below while active.
        // - Once 1+ images exist, collapse into the rendered grid when cursor leaves, or show Source + live Preview when editing.
        if (fenceSlides.length === 0) {
          widgets.push(
            Decoration.widget({
              widget: new ImageSourceBarWidget('Images Grid Source'),
              block: true,
              side: -1
            }).range(line.from)
          )
          for (let ln = i; ln <= endLineNum; ln++) {
            widgets.push(imageSourceLineDeco.range(state.doc.line(ln).from))
          }
          if (inSource) {
            widgets.push(
              Decoration.widget({
                widget: gridWidget,
                block: true,
                side: 1
              }).range(endLine.to)
            )
          }
        } else if (inSource) {
          addUnifiedSourceChrome(i, endLineNum, 'Images Grid Source', gridWidget)
        } else {
          widgets.push(
            Decoration.replace({
              widget: gridWidget,
              block: true,
              inclusive: false
            }).range(blockFrom, blockTo)
          )
        }
        i = endLineNum + 1
        continue
      }
    }

    if (!lineHasImageSyntax(text)) {
      i++
      continue
    }

    // Group 2+ images on the same line OR across consecutive image-only lines into one album.
    const firstLineSlides = parseImageOnlyLine(line.from, text)
    if (firstLineSlides) {
      const group: CarouselSlide[] = [...firstLineSlides]
      let cursorLine = i + 1
      let lastSlideLine = i

      // Pass 1: tightly adjacent image-only lines (no blank lines between them)
      while (cursorLine <= totalLines) {
        if (group.length >= 2 && grouped?.has(buildGroupKey(group))) {
          break
        }
        const nextLine = state.doc.line(cursorLine)
        const nextSlides = parseImageOnlyLine(nextLine.from, nextLine.text)
        if (nextSlides) {
          group.push(...nextSlides)
          lastSlideLine = cursorLine
          cursorLine++
        } else {
          break
        }
      }

      // Pass 2: if not already an opted-in tight carousel, look past blank lines
      // UNLESS the images after the blank line form their own opted-in tight carousel
      if (!(group.length >= 2 && grouped?.has(buildGroupKey(group)))) {
        while (cursorLine <= totalLines) {
          if (group.length >= 2 && grouped?.has(buildGroupKey(group))) {
            break
          }
          const nextLine = state.doc.line(cursorLine)
          if (nextLine.text.trim() === '') {
            cursorLine++
            continue
          }
          const nextSlides = parseImageOnlyLine(nextLine.from, nextLine.text)
          if (!nextSlides) break
          const peekGroup: CarouselSlide[] = [...nextSlides]
          let peekLine = cursorLine + 1
          while (peekLine <= totalLines) {
            const pLine = state.doc.line(peekLine)
            const pSlides = parseImageOnlyLine(pLine.from, pLine.text)
            if (!pSlides) break
            peekGroup.push(...pSlides)
            peekLine++
            if (grouped?.has(buildGroupKey(peekGroup))) break
          }
          if (peekGroup.length >= 2 && grouped?.has(buildGroupKey(peekGroup))) {
            break
          }
          group.push(...nextSlides)
          lastSlideLine = cursorLine
          cursorLine++
        }
      }

      if (group.length >= 2) {
        const groupKey = buildGroupKey(group)
        const isOptedInCarousel = grouped?.has(groupKey) === true
        const startLine = state.doc.line(i)
        const endLine = state.doc.line(lastSlideLine)
        const groupFrom = startLine.from
        const groupTo = endLine.to
        const inExplicitSource = isGroupInSourceMode(groupFrom, groupTo)

        const makeCarouselWidget = () =>
          new ImageCarouselWidget(
            group,
            {
              ...CAROUSEL_HELPERS,
              onToggleSeparate: (view, key) => {
                view.dispatch({ effects: clearGroupedCarouselGroupEffect.of(key) })
              }
            },
            groupKey
          )

        if (inExplicitSource && isOptedInCarousel) {
          addUnifiedSourceChrome(i, lastSlideLine, 'Image Album Source', makeCarouselWidget())
          i = lastSlideLine + 1
          continue
        }

        if (isOptedInCarousel) {
          widgets.push(
            Decoration.replace({
              widget: makeCarouselWidget(),
              block: true,
              inclusive: false
            }).range(groupFrom, groupTo)
          )
          i = lastSlideLine + 1
          continue
        }

        for (const slide of group) {
          const intersects = selection.from < slide.to && selection.to > slide.from
          if (intersects) continue
          const slideLine = state.doc.lineAt(slide.from)
          const isStandaloneLine =
            slideLine.text.trim() === state.doc.sliceString(slide.from, slide.to)
          const widget = new ImageWidget(
            slide.altText,
            slide.url,
            slide.from,
            slide.to - slide.from,
            null,
            isStandaloneLine,
            groupKey
          )
          if (isStandaloneLine) {
            widgets.push(
              Decoration.replace({
                widget,
                block: true,
                inclusive: false
              }).range(slide.from, slide.to)
            )
          } else {
            widgets.push(
              Decoration.replace({ widget, inclusive: false }).range(slide.from, slide.to)
            )
          }
        }
        i = lastSlideLine + 1
        continue
      }
    }

    const regex = /!\[([^\]]*)\]\(([^)]+)\)/g
    let match: RegExpExecArray | null = null
    while ((match = regex.exec(text)) !== null) {
      if (isVideoMediaUrl(match[2])) continue
      const matchFrom = line.from + match.index
      const matchTo = matchFrom + match[0].length

      const intersects = selection.from < matchTo && selection.to > matchFrom
      if (intersects) continue

      const isStandaloneLine = text.trim() === match[0]
      const widget = new ImageWidget(
        match[1],
        match[2],
        matchFrom,
        match[0].length,
        null,
        isStandaloneLine
      )

      if (isStandaloneLine) {
        widgets.push(
          Decoration.replace({
            widget,
            block: true,
            inclusive: false
          }).range(matchFrom, matchTo)
        )
      } else {
        widgets.push(
          Decoration.replace({
            widget,
            inclusive: false
          }).range(matchFrom, matchTo)
        )
      }
    }
    i++
  }

  return Decoration.set(widgets, true)
}

function lineOrNeighborHasImage(doc: EditorState['doc'], lineNum: number): boolean {
  const from = Math.max(1, lineNum - 1)
  const to = Math.min(doc.lines, lineNum + 1)
  for (let ln = from; ln <= to; ln++) {
    if (lineHasImageSyntax(doc.line(ln).text)) return true
  }
  return false
}

const imageDecorationsField = StateField.define<DecorationSet>({
  create(state: EditorState) {
    return buildDecorations(state)
  },
  update(value, tr) {
    const prevSource = tr.startState.field(imageSourceRangeField, false)
    const nextSource = tr.state.field(imageSourceRangeField, false)
    if (
      tr.docChanged ||
      prevSource !== nextSource ||
      tr.effects.some(
        (e) =>
          e.is(toggleCarouselGroupEffect) ||
          e.is(ensureGroupedCarouselGroupEffect) ||
          e.is(clearGroupedCarouselGroupEffect) ||
          e.is(syncGroupedCarouselGroupsEffect) ||
          e.is(openImageSourceEffect) ||
          e.is(closeImageSourceEffect)
      )
    ) {
      return buildDecorations(tr.state)
    }
    if (tr.selection) {
      const prevLineNum = tr.startState.doc.lineAt(tr.startState.selection.main.head).number
      const nextLineNum = tr.state.doc.lineAt(tr.state.selection.main.head).number
      if (
        lineOrNeighborHasImage(tr.startState.doc, prevLineNum) ||
        lineOrNeighborHasImage(tr.state.doc, nextLineNum)
      ) {
        return buildDecorations(tr.state)
      }
    }
    return value
  },
  provide: (f) => EditorView.decorations.from(f)
})

export const imageWidgetExtension = [
  groupedCarouselGroupsField,
  imageSourceRangeField,
  imageDecorationsField,
  imageFenceAutoCloseKeymap,
  assetDeletedSyncPlugin
]

export default imageWidgetExtension
