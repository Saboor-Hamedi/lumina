/**
 * Project Structure Standard: features/media/hooks/imageSyncAndKeymap.ts
 * CodeMirror ViewPlugin for asset-deletion / workspace reconciliation / sidebar insertion /
 * SettingStore carousel sync, plus the ```images fence auto-close & paired Backspace keymap.
 */

import { EditorView, ViewPlugin, keymap } from '@codemirror/view'
import { Prec } from '@codemirror/state'
import { useSettingsStore } from '../../../core/store/SettingStore'
import { encodeMarkdownImageUrl } from '../utils/assetUrl'
import {
  ANY_FENCE_OPEN_RE,
  IMAGES_FENCE_CLOSE_RE,
  IMAGES_FENCE_OPEN_RE,
  buildGroupKey,
  findEmptyClosingFenceLine,
  findEmptyOpeningFenceLine
} from './imageFenceUtils'
import {
  ASSETS_RECONCILE_EVENT,
  ASSET_DELETED_EVENT,
  getEditorScroller,
  isManagedWorkspaceAsset,
  lockScrollDuringMeasure,
  normalizeAssetKey
} from '../utils/imageAssetCache'
import {
  buildPreserveSeparatedEffectsForRanges,
  buildSafeImageDeletionSpec,
  closeImageSourceEffect,
  ensureGroupedCarouselGroupEffect,
  findDeletedAssetRanges,
  groupedCarouselGroupsField,
  imageSourceRangeField,
  openImageSourceEffect,
  syncGroupedCarouselGroupsEffect
} from '../utils/imageStateFields'

export const assetDeletedSyncPlugin = ViewPlugin.fromClass(
  class {
    private readonly view: EditorView
    private readonly onAssetDeleted: (e: Event) => void
    private readonly onAssetsReconcile: (e: Event) => void
    private readonly onKeyDown: (e: KeyboardEvent) => void
    private readonly onInsertImage: (e: Event) => void
    private readonly onInsertImageGroup: (e: Event) => void
    private readonly onInsertMarkdown: (e: Event) => void
    private readonly unsubscribeGroups: () => void

    constructor(view: EditorView) {
      this.view = view
      const applyRemoval = (matcher: (normUrl: string) => boolean, singleNormPath?: string) => {
        const scroller = getEditorScroller(view)
        const savedScrollTop = scroller.scrollTop

        if (!view.state.readOnly) {
          const ranges = findDeletedAssetRanges(view.state.doc, matcher)
          if (ranges.length > 0) {
            const effects = buildPreserveSeparatedEffectsForRanges(view.state, ranges)
            const spec = buildSafeImageDeletionSpec(view.state, ranges, effects)
            view.dispatch(spec)
            lockScrollDuringMeasure(view, scroller, savedScrollTop)
            return
          }
        }

        if (!singleNormPath) return
        let touched = false
        const widgets = view.dom.querySelectorAll('.cm-image-widget-wrapper')
        widgets.forEach((el) => {
          const host = el as HTMLElement & { __markImageMissing?: () => void }
          if (
            host.dataset.assetKey === singleNormPath &&
            typeof host.__markImageMissing === 'function'
          ) {
            host.__markImageMissing()
            touched = true
          }
        })

        const carousels = view.dom.querySelectorAll('.cm-image-carousel-wrapper')
        carousels.forEach((el) => {
          const host = el as HTMLElement & { __onAssetDeleted?: (path: string) => void }
          if (typeof host.__onAssetDeleted === 'function') {
            host.__onAssetDeleted(singleNormPath)
            touched = true
          }
        })

        if (touched) {
          scroller.scrollTop = savedScrollTop
          requestAnimationFrame(() => {
            scroller.scrollTop = savedScrollTop
          })
        }
      }

      this.onAssetDeleted = (e: Event) => {
        const deletedPath = (e as CustomEvent<{ path?: string }>)?.detail?.path
        if (!deletedPath) return
        const normDeleted = normalizeAssetKey(deletedPath)
        applyRemoval((normUrl) => normUrl === normDeleted, normDeleted)
      }

      this.onAssetsReconcile = (e: Event) => {
        const list = (e as CustomEvent<{ existingAssets?: string[] }>)?.detail?.existingAssets
        if (!Array.isArray(list)) return
        const existingSet = new Set(list.map((p) => normalizeAssetKey(p)))
        applyRemoval((normUrl) => isManagedWorkspaceAsset(normUrl) && !existingSet.has(normUrl))
      }

      this.onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape' && view.state.field(imageSourceRangeField, false)) {
          e.preventDefault()
          view.dispatch({ effects: closeImageSourceEffect.of(null) })
        }
      }

      this.onInsertImage = (e: Event) => {
        if (view.state.readOnly) return
        if (!view.dom.isConnected || view.dom.offsetParent === null) return
        const detail = (
          e as CustomEvent<{
            relPath?: string
            alt?: string
            clientX?: number
            clientY?: number
          }>
        )?.detail
        if (!detail?.relPath) return
        const md = `![${detail.alt || 'Image'}](${encodeMarkdownImageUrl(detail.relPath)})`
        const doc = view.state.doc
        let insertPos = view.state.selection.main.head
        if (typeof detail.clientX === 'number' && typeof detail.clientY === 'number') {
          const rect = view.dom.getBoundingClientRect()
          if (
            detail.clientX < rect.left ||
            detail.clientX > rect.right ||
            detail.clientY < rect.top ||
            detail.clientY > rect.bottom
          ) {
            return
          }
          const coordsPos = view.posAtCoords({ x: detail.clientX, y: detail.clientY })
          if (coordsPos !== null) {
            insertPos = coordsPos
          } else {
            const contentRect = view.contentDOM.getBoundingClientRect()
            insertPos = detail.clientY >= contentRect.bottom ? doc.length : 0
          }
        }
        insertPos = Math.max(0, Math.min(insertPos, doc.length))
        let line = doc.lineAt(insertPos)
        // If cursor sits inside a ```images fence, step cleanly below its closing fence
        // so clicking a sidebar image inserts underneath without disturbing the grouped block.
        for (let ln = line.number; ln >= Math.max(1, line.number - 40); ln--) {
          const t = doc.line(ln).text.trim()
          if (IMAGES_FENCE_OPEN_RE.test(t)) {
            for (let k = ln + 1; k <= doc.lines; k++) {
              if (IMAGES_FENCE_CLOSE_RE.test(doc.line(k).text.trim())) {
                if (line.number <= k) {
                  line = doc.line(k)
                  insertPos = line.to
                }
                break
              }
            }
            break
          }
          if (ln < line.number && IMAGES_FENCE_CLOSE_RE.test(t)) break
        }
        const scroller = getEditorScroller(view)
        const savedScrollTop = scroller.scrollTop
        const needsLeadingNewline = line.text.trim().length > 0 && insertPos > line.from
        const needsTrailingNewline =
          insertPos < line.to && doc.sliceString(insertPos, line.to).trim().length > 0
        const snippet = `${needsLeadingNewline ? '\n' : ''}${md}\n${needsTrailingNewline ? '\n' : ''}`
        view.dispatch({
          changes: { from: insertPos, to: insertPos, insert: snippet },
          selection: { anchor: insertPos + snippet.length },
          scrollIntoView: false
        })
        view.focus()
        lockScrollDuringMeasure(view, scroller, savedScrollTop)
      }

      this.onInsertImageGroup = (e: Event) => {
        if (view.state.readOnly) return
        if (!view.dom.isConnected || view.dom.offsetParent === null) return
        const detail = (
          e as CustomEvent<{
            items?: Array<{ relPath: string; alt?: string }>
            clientX?: number
            clientY?: number
          }>
        )?.detail
        const list = (detail?.items || []).filter((it) => Boolean(it?.relPath))
        if (list.length === 0) return

        const doc = view.state.doc
        let insertPos = view.state.selection.main.head
        if (typeof detail?.clientX === 'number' && typeof detail?.clientY === 'number') {
          const rect = view.dom.getBoundingClientRect()
          if (
            detail.clientX < rect.left ||
            detail.clientX > rect.right ||
            detail.clientY < rect.top ||
            detail.clientY > rect.bottom
          ) {
            return
          }
          const coordsPos = view.posAtCoords({ x: detail.clientX, y: detail.clientY })
          if (coordsPos !== null) {
            insertPos = coordsPos
          } else {
            const contentRect = view.contentDOM.getBoundingClientRect()
            insertPos = detail.clientY >= contentRect.bottom ? doc.length : 0
          }
        }
        insertPos = Math.max(0, Math.min(insertPos, doc.length))
        let line = doc.lineAt(insertPos)
        // Step below any active ```images fence
        for (let ln = line.number; ln >= Math.max(1, line.number - 40); ln--) {
          const t = doc.line(ln).text.trim()
          if (IMAGES_FENCE_OPEN_RE.test(t)) {
            for (let k = ln + 1; k <= doc.lines; k++) {
              if (IMAGES_FENCE_CLOSE_RE.test(doc.line(k).text.trim())) {
                if (line.number <= k) {
                  line = doc.line(k)
                  insertPos = line.to
                }
                break
              }
            }
            break
          }
          if (ln < line.number && IMAGES_FENCE_CLOSE_RE.test(t)) break
        }

        const encodedSlides = list.map((it) => {
          const alt = (it.alt || 'Image').trim() || 'Image'
          const url = encodeMarkdownImageUrl(it.relPath)
          return { alt, url, md: `![${alt}](${url})` }
        })
        const groupKey =
          encodedSlides.length >= 2
            ? buildGroupKey(
                encodedSlides.map((s) => ({
                  altText: s.alt,
                  actualAlt: s.alt,
                  url: s.url,
                  from: 0,
                  to: 0,
                  align: 'center',
                  width: 'auto'
                }))
              )
            : null

        const scroller = getEditorScroller(view)
        const savedScrollTop = scroller.scrollTop
        const hasBefore = line.text.trim().length > 0 && insertPos > line.from
        const lead = hasBefore ? '\n\n' : insertPos > 0 ? '\n' : ''
        const body = encodedSlides.map((s) => s.md).join('\n')
        const snippet = `${lead}${body}\n\n`

        view.dispatch({
          changes: { from: insertPos, to: insertPos, insert: snippet },
          selection: { anchor: insertPos + snippet.length },
          ...(groupKey ? { effects: [ensureGroupedCarouselGroupEffect.of(groupKey)] } : {}),
          scrollIntoView: false
        })
        view.focus()
        lockScrollDuringMeasure(view, scroller, savedScrollTop)
      }

      this.onInsertMarkdown = (e: Event) => {
        if (view.state.readOnly) return
        if (!view.dom.isConnected || view.dom.offsetParent === null) return
        const markdown = (e as CustomEvent<{ markdown?: string }>)?.detail?.markdown
        if (!markdown || !markdown.trim()) return

        const doc = view.state.doc
        const { from, to } = view.state.selection.main
        const line = doc.lineAt(from)
        const scroller = getEditorScroller(view)
        const savedScrollTop = scroller.scrollTop
        const hasBefore = line.text.trim().length > 0 && from > line.from
        const lead = hasBefore ? '\n\n' : from > 0 ? '\n' : ''
        const snippet = `${lead}${markdown.trim()}\n\n`

        view.dispatch({
          changes: { from, to, insert: snippet },
          selection: { anchor: from + snippet.length },
          scrollIntoView: true
        })
        view.focus()
        lockScrollDuringMeasure(view, scroller, savedScrollTop)
      }

      if (typeof window !== 'undefined') {
        window.addEventListener(ASSET_DELETED_EVENT, this.onAssetDeleted)
        window.addEventListener(ASSETS_RECONCILE_EVENT, this.onAssetsReconcile)
        window.addEventListener('lumina-insert-image', this.onInsertImage)
        window.addEventListener('lumina-insert-image-group', this.onInsertImageGroup)
        window.addEventListener('lumina-insert-markdown', this.onInsertMarkdown)
      }
      view.contentDOM.addEventListener('keydown', this.onKeyDown)

      // Hydrate grouped carousel keys if SettingStore finishes loading after EditorState.create(),
      // and keep split editor panes in sync when groups change.
      let lastGroupsRef = useSettingsStore.getState().settings.groupedCarouselGroups
      this.unsubscribeGroups = useSettingsStore.subscribe((state) => {
        const nextGroups = state.settings.groupedCarouselGroups
        if (nextGroups === lastGroupsRef) return
        lastGroupsRef = nextGroups
        const arr = Array.isArray(nextGroups) ? nextGroups : []
        const current = view.state.field(groupedCarouselGroupsField, false)
        if (!current || current.size !== arr.length || arr.some((k) => !current.has(k))) {
          view.dispatch({
            effects: syncGroupedCarouselGroupsEffect.of(arr),
            scrollIntoView: false
          })
        }
      })
    }

    destroy() {
      this.unsubscribeGroups?.()
      if (typeof window !== 'undefined') {
        window.removeEventListener(ASSET_DELETED_EVENT, this.onAssetDeleted)
        window.removeEventListener(ASSETS_RECONCILE_EVENT, this.onAssetsReconcile)
        window.removeEventListener('lumina-insert-image', this.onInsertImage)
        window.removeEventListener('lumina-insert-image-group', this.onInsertImageGroup)
        window.removeEventListener('lumina-insert-markdown', this.onInsertMarkdown)
      }
      this.view.contentDOM.removeEventListener('keydown', this.onKeyDown)
    }
  }
)

export const imageFenceAutoCloseKeymap = Prec.high(
  keymap.of([
    {
      key: 'Enter',
      run(view) {
        const sel = view.state.selection.main
        if (!sel.empty) return false
        const doc = view.state.doc
        const line = doc.lineAt(sel.head)
        if (sel.head !== line.to) return false
        if (!IMAGES_FENCE_OPEN_RE.test(line.text.trim())) return false
        // Only auto-close if there isn't already a closing fence right below
        for (let k = line.number + 1; k <= Math.min(doc.lines, line.number + 20); k++) {
          const t = doc.line(k).text.trim()
          if (IMAGES_FENCE_CLOSE_RE.test(t)) return false
          if (IMAGES_FENCE_OPEN_RE.test(t)) break
        }
        const insert = '\n\n```'
        const blockTo = line.to + insert.length
        view.dispatch({
          changes: { from: line.to, to: line.to, insert },
          selection: { anchor: line.to + 1 },
          effects: openImageSourceEffect.of({ from: line.from, to: blockTo })
        })
        return true
      }
    },
    {
      key: 'Backspace',
      run(view) {
        const sel = view.state.selection.main
        const doc = view.state.doc

        // Case 3: Selection covers the opening fence line (or its ``` prefix) of an empty fence
        if (!sel.empty) {
          const startLine = doc.lineAt(sel.from)
          const endLine = doc.lineAt(sel.to)
          if (
            startLine.number === endLine.number &&
            ANY_FENCE_OPEN_RE.test(startLine.text.trim()) &&
            sel.from <= startLine.from + 3
          ) {
            const closeLineNo = findEmptyClosingFenceLine(doc, startLine.number)
            if (closeLineNo !== -1) {
              const closeLine = doc.line(closeLineNo)
              view.dispatch({
                changes: { from: startLine.from, to: closeLine.to, insert: '' },
                selection: { anchor: startLine.from },
                effects: closeImageSourceEffect.of(null)
              })
              return true
            }
          }
          return false
        }

        const curLine = doc.lineAt(sel.head)

        // Case 1: Cursor is breaking the opening ``` (e.g. ```| after backspacing the language name) of an empty fence
        if (
          ANY_FENCE_OPEN_RE.test(curLine.text.trim()) &&
          sel.head > curLine.from &&
          sel.head <= curLine.from + 3
        ) {
          const closeLineNo = findEmptyClosingFenceLine(doc, curLine.number)
          if (closeLineNo !== -1) {
            const closeLine = doc.line(closeLineNo)
            view.dispatch({
              changes: { from: curLine.from, to: closeLine.to, insert: '' },
              selection: { anchor: curLine.from },
              effects: closeImageSourceEffect.of(null)
            })
            return true
          }
        }

        // Case 2: Cursor is breaking the closing ``` of an empty fence
        if (
          IMAGES_FENCE_CLOSE_RE.test(curLine.text.trim()) &&
          sel.head > curLine.from &&
          sel.head <= curLine.from + 3
        ) {
          const openLineNo = findEmptyOpeningFenceLine(doc, curLine.number)
          if (openLineNo !== -1) {
            const openLine = doc.line(openLineNo)
            view.dispatch({
              changes: { from: openLine.from, to: curLine.to, insert: '' },
              selection: { anchor: openLine.from },
              effects: closeImageSourceEffect.of(null)
            })
            return true
          }
        }

        return false
      }
    }
  ])
)
