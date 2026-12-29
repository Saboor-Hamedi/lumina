/**
 * =========================================================================================
 * Inline Video Extension (`media/videos/videoExtension.ts`)
 * =========================================================================================
 *
 * Full parity with Lumina's Images & Links system, cleanly isolated in `media/videos/`:
 * - Standalone Videos: `![Caption|width|align|loop](.lumina/assets/clip.mp4)`
 * - Swipeable Video Carousels: opt-in grouped sequences (`groupedVideoCarouselGroups`)
 *   created by dragging one video onto another or clicking "Group as carousel".
 * - Side-by-Side Video Columns: fenced ` ```videos [2|3|4] ` grids with Enter auto-close.
 * - Atomic cross-state drag-and-drop (Sidebar ↔ Standalone ↔ Carousel ↔ Columns) with
 *   dashed `.is-drop-target` / `.is-grid-drop-target` outlines and live line drop bar.
 * =========================================================================================
 */

import { Prec, RangeSetBuilder, StateEffect, StateField, type EditorState } from '@codemirror/state'
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
  keymap
} from '@codemirror/view'
import { useSettingsStore } from '../../../core/store/SettingStore'
import { requestConfirm } from '../../modals/Confirm'
import { decodeAssetPath, encodeMarkdownImageUrl } from '../utils/assetUrl'
import { isDirectImageUrl, markAssetDeleted } from '../hooks/imageExtension'
import {
  IMAGE_TOOLBAR_ICONS,
  createImageToolbar,
  createImageToolbarButton,
  createImageToolbarDivider
} from '../hooks/imageToolbar'
import {
  clearEditorDropIndicator,
  resolveEditorLineDropPos,
  updateEditorDropIndicator
} from '../hooks/editorDropIndicator'
import {
  VIDEOS_FENCE_CLOSE_RE,
  buildVideoGroupKey,
  defaultVideoCaption,
  findEmptyVideoClosingFenceLine,
  findEmptyVideoOpeningFenceLine,
  parseVideoFenceHeader,
  parseVideoFenceLine,
  parseVideoLine,
  parseVideoSlideLine,
  serializeVideoMarkdown,
  type ParsedVideoMeta,
  type VideoSlide
} from './videoFenceUtils'
import { VIDEO_ICONS, createVideoPlayerFrame } from './videoPlayerCore'
import { VideoCarouselWidget } from './videoCarouselWidget'
import { VideoGridWidget } from './videoGridWidget'
import './videoExtension.css'

export { parseVideoLine, serializeVideoMarkdown, type ParsedVideoMeta } from './videoFenceUtils'

// ── State Effects & Persistence ──────────────────────────────────────────────

function loadGroupedVideoGroups(): Set<string> {
  try {
    const raw = useSettingsStore.getState().settings.groupedVideoCarouselGroups
    return Array.isArray(raw) ? new Set(raw.filter((k) => typeof k === 'string')) : new Set()
  } catch {
    return new Set()
  }
}

function saveGroupedVideoGroups(groups: Set<string>): void {
  try {
    void useSettingsStore.getState().updateSetting('groupedVideoCarouselGroups', Array.from(groups))
  } catch {
    // Ignore in headless tests
  }
}

const toggleVideoGroupEffect = StateEffect.define<string>()
const ensureVideoGroupEffect = StateEffect.define<string>()
const clearVideoGroupEffect = StateEffect.define<string>()
const syncVideoGroupsEffect = StateEffect.define<string[]>()
const openVideoSourceEffect = StateEffect.define<{ from: number; to: number }>()
const closeVideoSourceEffect = StateEffect.define<null>()

const videoSourceRangeField = StateField.define<{ from: number; to: number } | null>({
  create: () => null,
  update(value, tr) {
    let next = value
    if (next && tr.docChanged) {
      next = {
        from: tr.changes.mapPos(next.from),
        to: tr.changes.mapPos(next.to)
      }
    }
    for (const e of tr.effects) {
      if (e.is(openVideoSourceEffect)) next = e.value
      else if (e.is(closeVideoSourceEffect)) next = null
    }
    return next
  }
})

const groupedVideoGroupsField = StateField.define<Set<string>>({
  create: () => loadGroupedVideoGroups(),
  update(value, tr) {
    let next = value
    let changed = false
    for (const e of tr.effects) {
      if (e.is(toggleVideoGroupEffect)) {
        next = new Set(next)
        if (next.has(e.value)) next.delete(e.value)
        else next.add(e.value)
        changed = true
      } else if (e.is(ensureVideoGroupEffect)) {
        if (!next.has(e.value)) {
          next = new Set(next)
          next.add(e.value)
          changed = true
        }
      } else if (e.is(clearVideoGroupEffect)) {
        if (next.has(e.value)) {
          next = new Set(next)
          next.delete(e.value)
          changed = true
        }
      } else if (e.is(syncVideoGroupsEffect)) {
        next = new Set(e.value)
      }
    }
    if (changed) saveGroupedVideoGroups(next)
    return next
  }
})

// ── Helper: Source Bar ───────────────────────────────────────────────────────

class VideoSourceBarWidget extends WidgetType {
  constructor(readonly lineFrom: number) {
    super()
  }
  eq(other: VideoSourceBarWidget): boolean {
    return other.lineFrom === this.lineFrom
  }
  ignoreEvent(): boolean {
    return true
  }
  toDOM(view: EditorView): HTMLElement {
    const bar = document.createElement('div')
    bar.className = 'cm-video-source-bar'
    bar.setAttribute('contenteditable', 'false')

    const label = document.createElement('span')
    label.className = 'cm-video-source-label'
    label.textContent = 'Video Markdown'

    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'cm-video-source-done-btn'
    btn.textContent = 'Preview'
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault()
      e.stopPropagation()
      view.dispatch({ effects: closeVideoSourceEffect.of(null) })
    })

    bar.appendChild(label)
    bar.appendChild(btn)
    return bar
  }
}

// ── Standalone Video Widget ──────────────────────────────────────────────────

class VideoWidget extends WidgetType {
  constructor(
    readonly meta: ParsedVideoMeta,
    readonly initialLineFrom: number,
    readonly adjacentGroupKey: string | null,
    readonly adjacentSlides: VideoSlide[] | null
  ) {
    super()
  }

  /**
   * Intentionally excludes `initialLineFrom`: typing text above a video shifts its
   * document offset, and comparing offsets would destroy & recreate `<video>` on
   * every keystroke, interrupting playback. `resolveLiveLine()` uses `posAtDOM`.
   */
  eq(other: VideoWidget): boolean {
    return (
      other.meta.altRaw === this.meta.altRaw &&
      other.meta.url === this.meta.url &&
      other.meta.width === this.meta.width &&
      other.meta.align === this.meta.align &&
      other.meta.loop === this.meta.loop &&
      other.adjacentGroupKey === this.adjacentGroupKey
    )
  }

  ignoreEvent(): boolean {
    return true
  }

  toDOM(view: EditorView): HTMLElement {
    const wrapper = document.createElement('div')
    wrapper.className = `cm-video-widget-wrapper align-${this.meta.align}`
    wrapper.setAttribute('contenteditable', 'false')

    const card = document.createElement('div')
    card.className = 'cm-video-card'
    card.dataset.videoUrl = this.meta.url
    if (this.meta.width && this.meta.width !== 'auto') {
      card.style.width = this.meta.width
      card.classList.add('has-custom-width')
    }

    const resolveLiveLine = (): { from: number; to: number } | null => {
      const doc = view.state.doc
      try {
        const pos = view.posAtDOM(wrapper)
        const line = doc.lineAt(Math.min(Math.max(0, pos), doc.length))
        if (parseVideoLine(line.text)) return { from: line.from, to: line.to }
      } catch {
        // Fallback scan by URL
      }
      if (this.initialLineFrom <= doc.length) {
        const line = doc.lineAt(this.initialLineFrom)
        if (parseVideoLine(line.text)) return { from: line.from, to: line.to }
      }
      for (let i = 1; i <= doc.lines; i++) {
        const l = doc.line(i)
        const parsed = parseVideoLine(l.text)
        if (parsed && parsed.url === this.meta.url) return { from: l.from, to: l.to }
      }
      return null
    }

    const updateMeta = (patch: Partial<ParsedVideoMeta>) => {
      const range = resolveLiveLine()
      if (!range) return
      const next: ParsedVideoMeta = { ...this.meta, ...patch }
      view.dispatch({
        changes: { from: range.from, to: range.to, insert: serializeVideoMarkdown(next) },
        scrollIntoView: false
      })
    }

    const removeLine = () => {
      const range = resolveLiveLine()
      if (!range) return
      const doc = view.state.doc
      const deleteTo = range.to < doc.length ? range.to + 1 : range.to
      view.dispatch({
        changes: { from: range.from, to: deleteTo, insert: '' },
        scrollIntoView: false
      })
    }

    const player = createVideoPlayerFrame({
      url: this.meta.url,
      loop: this.meta.loop,
      onRemove: removeLine
    })

    // Drag-to-move OR drag-onto-another-video-to-group!
    const dragHandle = document.createElement('button')
    dragHandle.type = 'button'
    dragHandle.className = 'cm-video-drag-handle'
    dragHandle.innerHTML = VIDEO_ICONS.drag
    dragHandle.setAttribute('data-lumina-tooltip', 'Drag to move or drop onto another video to group')
    dragHandle.setAttribute('aria-label', 'Drag video')
    dragHandle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return
      e.preventDefault()
      e.stopPropagation()
      const startX = e.clientX
      const startY = e.clientY
      let dragging = false
      let ghost: HTMLDivElement | null = null
      let hoveredTarget: HTMLElement | null = null
      const editorEl = view.dom.closest('.cm-editor') as HTMLElement | null

      const clearTargets = () => {
        if (hoveredTarget) {
          hoveredTarget.classList.remove('is-drop-target', 'is-grid-drop-target')
          hoveredTarget = null
        }
        clearEditorDropIndicator()
      }

      const onMove = (ev: PointerEvent) => {
        if (!dragging && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return
        if (!dragging) {
          dragging = true
          card.classList.add('is-dragging')
          ghost = document.createElement('div')
          ghost.className = 'cm-video-drag-ghost'
          ghost.textContent = this.meta.caption || 'Video'
          document.body.appendChild(ghost)
        }
        if (ghost) {
          ghost.style.left = `${ev.clientX + 12}px`
          ghost.style.top = `${ev.clientY + 12}px`
        }
        clearTargets()
        const hit = document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null
        if (hit && wrapper.contains(hit)) return
        const targetGrid = hit?.closest('.cm-video-grid') as HTMLElement | null
        if (targetGrid) {
          hoveredTarget = targetGrid
          targetGrid.classList.add('is-grid-drop-target')
          return
        }
        const targetWrap = hit?.closest(
          '.cm-video-widget-wrapper, .cm-video-carousel-wrapper'
        ) as HTMLElement | null
        const targetVideo = targetWrap?.classList.contains('cm-video-widget-wrapper')
          ? (targetWrap.querySelector('.cm-video-card') as HTMLElement | null)
          : targetWrap
        if (targetVideo && targetVideo !== card && !wrapper.contains(targetVideo)) {
          hoveredTarget = targetVideo
          targetVideo.classList.add('is-drop-target')
          return
        }
        if (editorEl) {
          updateEditorDropIndicator(editorEl, ev.clientY, 'Drop video here')
        }
      }

      const onUp = (ev: PointerEvent) => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        card.classList.remove('is-dragging')
        if (ghost) ghost.remove()
        clearTargets()
        if (!dragging) return

        const srcRange = resolveLiveLine()
        if (!srcRange) return
        const doc = view.state.doc
        const deleteFrom = srcRange.from
        const deleteTo = srcRange.to < doc.length ? srcRange.to + 1 : srcRange.to
        const srcSlide: VideoSlide = { ...this.meta, from: srcRange.from, to: srcRange.to }

        const hit = document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null
        const targetGrid = hit?.closest('.cm-video-grid') as HTMLElement | null
        if (targetGrid) {
          window.dispatchEvent(
            new CustomEvent('lumina-editor-bulk-video-drop', {
              detail: {
                targetKind: 'grid',
                targetEl: targetGrid,
                slides: [srcSlide],
                sourceFrom: deleteFrom,
                sourceTo: deleteTo
              }
            })
          )
          return
        }

        const targetWrap = hit?.closest(
          '.cm-video-widget-wrapper, .cm-video-carousel-wrapper'
        ) as HTMLElement | null
        const targetVideo = targetWrap?.classList.contains('cm-video-widget-wrapper')
          ? (targetWrap.querySelector('.cm-video-card') as HTMLElement | null)
          : targetWrap
        if (targetVideo && targetVideo !== card && !wrapper.contains(targetVideo)) {
          window.dispatchEvent(
            new CustomEvent('lumina-editor-bulk-video-drop', {
              detail: {
                targetKind: 'video',
                targetEl: targetVideo,
                slides: [srcSlide],
                sourceFrom: deleteFrom,
                sourceTo: deleteTo
              }
            })
          )
          return
        }

        const dropTarget = resolveEditorLineDropPos(view, ev.clientX, ev.clientY)
        if (!dropTarget) return
        const targetPos = dropTarget.pos
        if (targetPos >= srcRange.from && targetPos <= srcRange.to + 1) return

        const srcMarkdown = serializeVideoMarkdown(this.meta)
        const insertText = dropTarget.beforeLine ? `${srcMarkdown}\n` : `\n${srcMarkdown}`
        const changes =
          targetPos < deleteFrom
            ? [
                { from: targetPos, to: targetPos, insert: insertText },
                { from: deleteFrom, to: deleteTo, insert: '' }
              ]
            : [
                { from: deleteFrom, to: deleteTo, insert: '' },
                { from: targetPos, to: targetPos, insert: insertText }
              ]
        const scroller = view.scrollDOM
        const savedScrollTop = scroller.scrollTop
        view.dispatch({ changes, scrollIntoView: false })
        requestAnimationFrame(() => {
          scroller.scrollTop = savedScrollTop
        })
      }

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
    })

    // Unified Floating Action Panel (`imageToolbar.ts`)
    const toolbar = createImageToolbar()
    const alignDefs: Array<{ key: 'left' | 'center' | 'right'; icon: string; tip: string }> = [
      { key: 'left', icon: IMAGE_TOOLBAR_ICONS.alignLeft, tip: 'Align left' },
      { key: 'center', icon: IMAGE_TOOLBAR_ICONS.alignCenter, tip: 'Align center' },
      { key: 'right', icon: IMAGE_TOOLBAR_ICONS.alignRight, tip: 'Align right' }
    ]
    for (const a of alignDefs) {
      toolbar.appendChild(
        createImageToolbarButton({
          icon: a.icon,
          label: a.tip,
          active: this.meta.align === a.key,
          onClick: () => updateMeta({ align: a.key })
        })
      )
    }

    toolbar.appendChild(createImageToolbarDivider())

    if (this.adjacentGroupKey && this.adjacentSlides && this.adjacentSlides.length >= 2) {
      const groupKey = this.adjacentGroupKey
      const adjSlides = this.adjacentSlides
      toolbar.appendChild(
        createImageToolbarButton({
          icon: IMAGE_TOOLBAR_ICONS.layers,
          label: 'Group as carousel',
          onClick: () => {
            view.dispatch({
              effects: ensureVideoGroupEffect.of(groupKey),
              scrollIntoView: false
            })
          }
        })
      )
      toolbar.appendChild(
        createImageToolbarButton({
          icon: IMAGE_TOOLBAR_ICONS.columns,
          label: 'Side-by-side columns',
          onClick: () => {
            const first = adjSlides[0]
            const last = adjSlides[adjSlides.length - 1]
            const cols = Math.min(4, Math.max(2, adjSlides.length))
            const inner = adjSlides.map((s) => serializeVideoMarkdown(s)).join('\n')
            view.dispatch({
              changes: {
                from: first.from,
                to: last.to,
                insert: `\`\`\`videos ${cols}\n${inner}\n\`\`\``
              },
              effects: clearVideoGroupEffect.of(groupKey),
              scrollIntoView: false
            })
          }
        })
      )
    }

    toolbar.appendChild(
      createImageToolbarButton({
        icon: VIDEO_ICONS.loop,
        label: this.meta.loop ? 'Switch to player controls' : 'Loop silently like a GIF',
        active: this.meta.loop,
        onClick: () => updateMeta({ loop: !this.meta.loop })
      })
    )

    toolbar.appendChild(
      createImageToolbarButton({
        icon: IMAGE_TOOLBAR_ICONS.edit,
        label: 'Edit Markdown source',
        onClick: () => {
          const range = resolveLiveLine()
          if (!range) return
          view.dispatch({
            effects: openVideoSourceEffect.of(range),
            selection: { anchor: range.from },
            scrollIntoView: false
          })
          view.focus()
        }
      })
    )

    toolbar.appendChild(createImageToolbarDivider())

    toolbar.appendChild(
      createImageToolbarButton({
        icon: IMAGE_TOOLBAR_ICONS.remove,
        label: 'Remove from note',
        onClick: removeLine
      })
    )

    toolbar.appendChild(
      createImageToolbarButton({
        icon: IMAGE_TOOLBAR_ICONS.trash,
        label: 'Delete video permanently',
        danger: true,
        onClick: () => {
          void (async () => {
            const ok = await requestConfirm({
              title: 'Delete video permanently?',
              message: `This will permanently delete "${this.meta.caption || this.meta.url.split('/').pop()}" from your workspace assets.`,
              confirmText: 'Delete',
              cancelText: 'Cancel',
              danger: true
            })
            if (!ok) return
            removeLine()
            if (!isDirectImageUrl(this.meta.url)) {
              const clean = decodeAssetPath(this.meta.url)
              markAssetDeleted(clean)
              const api = (window as any).api
              if (typeof api?.deleteAsset === 'function') {
                await api.deleteAsset(clean).catch(() => {})
              }
            }
          })()
        }
      })
    )

    // Right-edge resize handle + centered transparent 40px numeric readout
    const sizeBadge = document.createElement('div')
    sizeBadge.className = 'image-widget-size-badge'

    const resizeHandle = document.createElement('div')
    resizeHandle.className = 'cm-video-resize-handle'
    resizeHandle.setAttribute('data-lumina-tooltip', 'Drag to resize (double-click to reset)')
    resizeHandle.addEventListener('dblclick', (e) => {
      e.preventDefault()
      e.stopPropagation()
      updateMeta({ width: 'auto' })
    })
    resizeHandle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return
      e.preventDefault()
      e.stopPropagation()
      const startX = e.clientX
      const startWidth = card.getBoundingClientRect().width
      const maxWidth = Math.max(240, wrapper.getBoundingClientRect().width || 800)
      let currentW = Math.round(startWidth)
      let moved = false
      card.style.width = `${currentW}px`
      card.classList.add('has-custom-width', 'is-resizing')

      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startX
        if (!moved && Math.abs(dx) < 2) return
        moved = true
        const factor = this.meta.align === 'center' ? 2 : this.meta.align === 'right' ? -1 : 1
        currentW = Math.round(Math.min(maxWidth, Math.max(220, startWidth + dx * factor)))
        card.style.width = `${currentW}px`
        sizeBadge.textContent = String(currentW)
        sizeBadge.classList.add('visible')
      }
      const onUp = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        card.classList.remove('is-resizing')
        sizeBadge.classList.remove('visible')
        if (moved) updateMeta({ width: `${currentW}px` })
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
    })

    // Click-to-rename inline caption (stop mousedown/pointerdown so CodeMirror never steals focus)
    const capWrap = document.createElement('div')
    capWrap.className = `cm-video-caption${this.meta.caption ? '' : ' is-empty'}`
    capWrap.textContent = this.meta.caption || 'Add caption...'
    capWrap.setAttribute('data-lumina-tooltip', 'Click to rename')
    capWrap.addEventListener('mousedown', (e) => e.stopPropagation())
    capWrap.addEventListener('pointerdown', (e) => e.stopPropagation())
    capWrap.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      if (view.state.readOnly || capWrap.querySelector('input')) return
      const input = document.createElement('input')
      input.type = 'text'
      input.className = 'cm-video-caption-input'
      input.value = this.meta.caption
      input.placeholder = 'Video caption...'
      capWrap.textContent = ''
      capWrap.appendChild(input)
      input.focus()
      input.select()

      let committed = false
      const commit = (save: boolean) => {
        if (committed) return
        committed = true
        const nextVal = input.value.trim()
        if (save && nextVal !== this.meta.caption) {
          updateMeta({ caption: nextVal })
        } else {
          capWrap.textContent = this.meta.caption || 'Add caption...'
          capWrap.classList.toggle('is-empty', !this.meta.caption)
        }
      }
      input.addEventListener('mousedown', (me) => me.stopPropagation())
      input.addEventListener('pointerdown', (pe) => pe.stopPropagation())
      input.addEventListener('click', (ce) => ce.stopPropagation())
      input.addEventListener('keydown', (ke) => {
        ke.stopPropagation()
        if (ke.key === 'Enter') {
          ke.preventDefault()
          commit(true)
        } else if (ke.key === 'Escape') {
          ke.preventDefault()
          commit(false)
        }
      })
      input.addEventListener('blur', () => commit(true))
    })

    player.frame.appendChild(dragHandle)
    player.frame.appendChild(toolbar)
    player.frame.appendChild(sizeBadge)
    player.frame.appendChild(resizeHandle)

    card.appendChild(player.frame)
    card.appendChild(capWrap)

    const belowZone = document.createElement('div')
    belowZone.className = 'cm-video-below-hit'
    belowZone.addEventListener('mousedown', (e) => {
      e.preventDefault()
      e.stopPropagation()
      const range = resolveLiveLine()
      if (!range) return
      const doc = view.state.doc
      if (range.to >= doc.length) {
        view.dispatch({
          changes: { from: range.to, to: range.to, insert: '\n' },
          selection: { anchor: range.to + 1 },
          scrollIntoView: true
        })
      } else {
        const nextLine = doc.lineAt(range.to + 1)
        view.dispatch({ selection: { anchor: nextLine.from }, scrollIntoView: true })
      }
      view.focus()
    })

    wrapper.appendChild(card)
    wrapper.appendChild(belowZone)
    return wrapper
  }
}

// ── Decoration Builder ───────────────────────────────────────────────────────

function buildVideoDecorations(state: EditorState): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>()
  const doc = state.doc
  const grouped = state.field(groupedVideoGroupsField, false) || new Set<string>()
  const openSource = state.field(videoSourceRangeField, false)

  const carouselHelpers = {
    onToggleSeparate: (view: EditorView, groupKey: string) => {
      view.dispatch({ effects: clearVideoGroupEffect.of(groupKey), scrollIntoView: false })
    },
    onSwitchToColumns: (view: EditorView, slides: VideoSlide[]) => {
      if (slides.length === 0) return
      const first = slides[0]
      const last = slides[slides.length - 1]
      const cols = Math.min(4, Math.max(2, slides.length))
      const inner = slides.map((s) => serializeVideoMarkdown(s)).join('\n')
      view.dispatch({
        changes: {
          from: first.from,
          to: last.to,
          insert: `\`\`\`videos ${cols}\n${inner}\n\`\`\``
        },
        effects: clearVideoGroupEffect.of(buildVideoGroupKey(slides)),
        scrollIntoView: false
      })
    },
    onEditSource: (view: EditorView, from: number, to: number) => {
      view.dispatch({
        effects: openVideoSourceEffect.of({ from, to }),
        selection: { anchor: from },
        scrollIntoView: false
      })
      view.focus()
    },
    onMutateCarouselGroup: (
      view: EditorView,
      change:
        | { from: number; to: number; insert: string }
        | Array<{ from: number; to: number; insert: string }>,
      oldKey: string | string[],
      nextKey: string | null
    ) => {
      const effects: StateEffect<any>[] = []
      const olds = Array.isArray(oldKey) ? oldKey : [oldKey]
      for (const k of olds) if (k) effects.push(clearVideoGroupEffect.of(k))
      if (nextKey) effects.push(ensureVideoGroupEffect.of(nextKey))
      view.dispatch({ changes: change, effects, scrollIntoView: false })
    }
  }

  const gridHelpers = {
    onEditSource: (view: EditorView, from: number, to: number) => {
      view.dispatch({
        effects: openVideoSourceEffect.of({ from, to }),
        selection: { anchor: from },
        scrollIntoView: false
      })
      view.focus()
    },
    onSwitchToCarousel: (view: EditorView, from: number, to: number, slides: VideoSlide[]) => {
      const md = slides.map((s) => serializeVideoMarkdown(s)).join('\n')
      const key = buildVideoGroupKey(slides)
      view.dispatch({
        changes: { from, to, insert: md },
        effects: ensureVideoGroupEffect.of(key),
        scrollIntoView: false
      })
    }
  }

  let i = 1
  while (i <= doc.lines) {
    const line = doc.line(i)

    // 1. Fenced ` ```videos [2|3|4] ` column grid
    const fence = parseVideoFenceHeader(line.text)
    if (fence.isOpen) {
      let closeLineNo = -1
      const slides: VideoSlide[] = []
      for (let j = i + 1; j <= doc.lines; j++) {
        const inner = doc.line(j)
        if (VIDEOS_FENCE_CLOSE_RE.test(inner.text.trim())) {
          closeLineNo = j
          break
        }
        const parsed = parseVideoFenceLine(inner.from, inner.text)
        if (parsed) slides.push(parsed)
      }
      if (closeLineNo > i) {
        const closeLine = doc.line(closeLineNo)
        const isEditing =
          openSource != null && openSource.from <= closeLine.to && openSource.to >= line.from
        if (isEditing) {
          builder.add(
            line.from,
            line.from,
            Decoration.widget({
              widget: new VideoSourceBarWidget(line.from),
              block: true,
              side: -1
            })
          )
        } else {
          const cols = fence.explicitCols ?? Math.min(3, Math.max(2, slides.length || 2))
          builder.add(
            line.from,
            closeLine.to,
            Decoration.replace({
              widget: new VideoGridWidget(slides, cols, line.from, closeLine.to, gridHelpers),
              block: true
            })
          )
        }
        i = closeLineNo + 1
        continue
      }
    }

    // 2. Standalone video line or consecutive video sequence (carousel if opted in)
    const firstSlide = parseVideoSlideLine(line.from, line.text)
    if (!firstSlide) {
      i++
      continue
    }

    const group: VideoSlide[] = [firstSlide]
    let lastLineNo = i
    let j = i + 1
    while (j <= doc.lines) {
      const nextLine = doc.line(j)
      if (nextLine.text.trim() === '') {
        let k = j + 1
        while (k <= doc.lines && doc.line(k).text.trim() === '') k++
        if (k <= doc.lines) {
          const peek = parseVideoSlideLine(doc.line(k).from, doc.line(k).text)
          if (peek) {
            group.push(peek)
            lastLineNo = k
            j = k + 1
            continue
          }
        }
        break
      }
      const nextSlide = parseVideoSlideLine(nextLine.from, nextLine.text)
      if (nextSlide) {
        group.push(nextSlide)
        lastLineNo = j
        j++
      } else {
        break
      }
    }

    const rangeFrom = firstSlide.from
    const rangeTo = group[group.length - 1].to
    const groupKey = group.length >= 2 ? buildVideoGroupKey(group) : null
    const isEditing = openSource != null && openSource.from <= rangeTo && openSource.to >= rangeFrom

    if (isEditing) {
      builder.add(
        rangeFrom,
        rangeFrom,
        Decoration.widget({
          widget: new VideoSourceBarWidget(rangeFrom),
          block: true,
          side: -1
        })
      )
      i = lastLineNo + 1
      continue
    }

    if (group.length >= 2 && groupKey && grouped.has(groupKey)) {
      builder.add(
        rangeFrom,
        rangeTo,
        Decoration.replace({
          widget: new VideoCarouselWidget(group, rangeFrom, rangeTo, carouselHelpers),
          block: true
        })
      )
      i = lastLineNo + 1
      continue
    }

    for (const slide of group) {
      builder.add(
        slide.from,
        slide.to,
        Decoration.replace({
          widget: new VideoWidget(
            slide,
            slide.from,
            group.length >= 2 ? groupKey : null,
            group.length >= 2 ? group : null
          ),
          block: true
        })
      )
    }
    i = lastLineNo + 1
  }

  return builder.finish()
}

const videoDecorationsField = StateField.define<DecorationSet>({
  create: (state) => buildVideoDecorations(state),
  update(deco, tr) {
    if (
      tr.docChanged ||
      tr.effects.some(
        (e) =>
          e.is(openVideoSourceEffect) ||
          e.is(closeVideoSourceEffect) ||
          e.is(toggleVideoGroupEffect) ||
          e.is(ensureVideoGroupEffect) ||
          e.is(clearVideoGroupEffect) ||
          e.is(syncVideoGroupsEffect)
      )
    ) {
      return buildVideoDecorations(tr.state)
    }
    return deco
  },
  provide: (f) => EditorView.decorations.from(f)
})

// ── Atomic Cross-Widget & Sidebar Drop Coordinator ───────────────────────────

function findTargetVideoSlides(
  view: EditorView,
  targetEl: HTMLElement
): { from: number; to: number; slides: VideoSlide[]; oldKey: string | null } | null {
  const doc = view.state.doc
  try {
    const pos = view.posAtDOM(targetEl)
    const startLine = doc.lineAt(Math.min(Math.max(0, pos), doc.length))
    if (targetEl.classList.contains('cm-video-carousel-wrapper')) {
      const fromAttr = Number(targetEl.dataset.videoRangeFrom)
      const toAttr = Number(targetEl.dataset.videoRangeTo)
      const from = Number.isFinite(fromAttr) ? Math.min(fromAttr, doc.length) : startLine.from
      const to = Number.isFinite(toAttr) ? Math.min(toAttr, doc.length) : startLine.to
      const slides: VideoSlide[] = []
      const sLine = doc.lineAt(from).number
      const eLine = doc.lineAt(to).number
      for (let ln = sLine; ln <= eLine; ln++) {
        const l = doc.line(ln)
        const parsed = parseVideoSlideLine(l.from, l.text)
        if (parsed) slides.push(parsed)
      }
      if (slides.length > 0) {
        return { from: slides[0].from, to: slides[slides.length - 1].to, slides, oldKey: buildVideoGroupKey(slides) }
      }
    }
    const single = parseVideoSlideLine(startLine.from, startLine.text)
    if (single) return { from: single.from, to: single.to, slides: [single], oldKey: null }
  } catch {
    // Fallback
  }
  return null
}

function findTargetVideoGrid(
  view: EditorView,
  gridEl: HTMLElement
): { from: number; to: number; cols: number; slides: VideoSlide[] } | null {
  const doc = view.state.doc
  try {
    const pos = view.posAtDOM(gridEl)
    const startLine = doc.lineAt(Math.min(Math.max(0, pos), doc.length))
    const header = parseVideoFenceHeader(startLine.text)
    if (!header.isOpen) return null
    const slides: VideoSlide[] = []
    for (let ln = startLine.number + 1; ln <= doc.lines; ln++) {
      const l = doc.line(ln)
      if (VIDEOS_FENCE_CLOSE_RE.test(l.text.trim())) {
        return {
          from: startLine.from,
          to: l.to,
          cols: header.explicitCols ?? Math.min(3, Math.max(2, slides.length || 2)),
          slides
        }
      }
      const parsed = parseVideoFenceLine(l.from, l.text)
      if (parsed) slides.push(parsed)
    }
  } catch {
    // Fallback
  }
  return null
}

const videoSyncPlugin = ViewPlugin.fromClass(
  class {
    constructor(readonly view: EditorView) {
      this.onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape' && view.state.field(videoSourceRangeField, false) != null) {
          e.preventDefault()
          view.dispatch({ effects: closeVideoSourceEffect.of(null) })
        }
      }

      this.onBulkVideoDrop = (e: Event) => {
        const detail = (e as CustomEvent<{
          targetKind: 'video' | 'grid'
          targetEl: HTMLElement
          slides: VideoSlide[]
          sourceFrom?: number
          sourceTo?: number
          sourceInsert?: string
          sourceGroupKey?: string
        }>).detail
        if (!detail || !detail.targetEl || !view.dom.contains(detail.targetEl)) return
        const incoming = detail.slides || []
        if (incoming.length === 0) return

        const effects: StateEffect<any>[] = []
        if (detail.sourceGroupKey) effects.push(clearVideoGroupEffect.of(detail.sourceGroupKey))

        const scroller = view.scrollDOM
        const savedScrollTop = scroller.scrollTop

        if (detail.targetKind === 'grid') {
          const grid = findTargetVideoGrid(view, detail.targetEl)
          if (!grid) return
          const existingUrls = new Set(grid.slides.map((s) => s.url))
          const merged = [...grid.slides, ...incoming.filter((s) => !existingUrls.has(s.url))]
          const insert = `\`\`\`videos ${grid.cols}\n${merged.map((s) => serializeVideoMarkdown(s)).join('\n')}\n\`\`\``
          const changes: Array<{ from: number; to: number; insert: string }> = [
            { from: grid.from, to: grid.to, insert }
          ]
          if (detail.sourceFrom != null && detail.sourceTo != null) {
            changes.push({
              from: detail.sourceFrom,
              to: detail.sourceTo,
              insert: detail.sourceInsert ?? ''
            })
          }
          changes.sort((a, b) => a.from - b.from)
          view.dispatch({ changes, effects, scrollIntoView: false })
          requestAnimationFrame(() => {
            scroller.scrollTop = savedScrollTop
          })
          return
        }

        const target = findTargetVideoSlides(view, detail.targetEl)
        if (!target) return
        if (target.oldKey) effects.push(clearVideoGroupEffect.of(target.oldKey))
        const existingUrls = new Set(target.slides.map((s) => s.url))
        const baseAlign = target.slides[0]?.align || 'center'
        const baseWidth = target.slides[0]?.width || 'auto'
        const added = incoming
          .filter((s) => !existingUrls.has(s.url))
          .map((s) => ({ ...s, align: baseAlign, width: baseWidth }))
        const merged = [...target.slides, ...added]
        const nextKey = buildVideoGroupKey(merged)
        if (merged.length >= 2) effects.push(ensureVideoGroupEffect.of(nextKey))

        const targetInsert = merged.map((s) => serializeVideoMarkdown(s)).join('\n')
        const changes: Array<{ from: number; to: number; insert: string }> = [
          { from: target.from, to: target.to, insert: targetInsert }
        ]
        if (detail.sourceFrom != null && detail.sourceTo != null) {
          changes.push({
            from: detail.sourceFrom,
            to: detail.sourceTo,
            insert: detail.sourceInsert ?? ''
          })
        }
        changes.sort((a, b) => a.from - b.from)
        view.dispatch({ changes, effects, scrollIntoView: false })
        requestAnimationFrame(() => {
          scroller.scrollTop = savedScrollTop
        })
      }

      this.onSidebarVideoGroupDrop = (e: Event) => {
        const detail = (e as CustomEvent<{
          targetEl: HTMLElement
          targetKind: 'video' | 'grid'
          relPath: string
          alt?: string
        }>).detail
        if (!detail || !detail.targetEl || !view.dom.contains(detail.targetEl)) return
        const url = encodeMarkdownImageUrl(detail.relPath)
        const slide: VideoSlide = {
          altRaw: detail.alt || defaultVideoCaption(url),
          caption: detail.alt || defaultVideoCaption(url),
          url,
          width: 'auto',
          align: 'center',
          loop: false,
          from: 0,
          to: 0
        }
        window.dispatchEvent(
          new CustomEvent('lumina-editor-bulk-video-drop', {
            detail: { targetKind: detail.targetKind, targetEl: detail.targetEl, slides: [slide] }
          })
        )
      }

      view.contentDOM.addEventListener('keydown', this.onKeyDown)
      if (typeof window !== 'undefined') {
        window.addEventListener('lumina-editor-bulk-video-drop', this.onBulkVideoDrop)
        window.addEventListener('lumina-sidebar-video-group-drop', this.onSidebarVideoGroupDrop)
      }

      let lastGroupsRef = useSettingsStore.getState().settings.groupedVideoCarouselGroups
      this.unsubscribeGroups = useSettingsStore.subscribe((state) => {
        const nextGroups = state.settings.groupedVideoCarouselGroups
        if (nextGroups === lastGroupsRef) return
        lastGroupsRef = nextGroups
        const arr = Array.isArray(nextGroups) ? nextGroups : []
        const current = view.state.field(groupedVideoGroupsField, false)
        if (!current || current.size !== arr.length || arr.some((k) => !current.has(k))) {
          view.dispatch({ effects: syncVideoGroupsEffect.of(arr), scrollIntoView: false })
        }
      })
    }

    private readonly onKeyDown: (e: KeyboardEvent) => void
    private readonly onBulkVideoDrop: (e: Event) => void
    private readonly onSidebarVideoGroupDrop: (e: Event) => void
    private readonly unsubscribeGroups: () => void

    update(_u: ViewUpdate) {}

    destroy() {
      this.unsubscribeGroups?.()
      this.view.contentDOM.removeEventListener('keydown', this.onKeyDown)
      if (typeof window !== 'undefined') {
        window.removeEventListener('lumina-editor-bulk-video-drop', this.onBulkVideoDrop)
        window.removeEventListener('lumina-sidebar-video-group-drop', this.onSidebarVideoGroupDrop)
      }
    }
  }
)

// ── Auto-Close ` ```videos ` Fence Keymap ────────────────────────────────────

const videoFenceKeymap = Prec.high(
  keymap.of([
    {
      key: 'Enter',
      run: (view) => {
        const sel = view.state.selection.main
        if (!sel.empty) return false
        const line = view.state.doc.lineAt(sel.head)
        if (sel.head !== line.to) return false
        if (!parseVideoFenceHeader(line.text).isOpen) return false
        if (findEmptyVideoClosingFenceLine(view.state.doc, line.number) > 0) return false
        view.dispatch({
          changes: { from: sel.head, to: sel.head, insert: '\n\n```' },
          selection: { anchor: sel.head + 1 },
          scrollIntoView: true
        })
        return true
      }
    },
    {
      key: 'Backspace',
      run: (view) => {
        const sel = view.state.selection.main
        if (!sel.empty) return false
        const doc = view.state.doc
        const line = doc.lineAt(sel.head)
        if (
          parseVideoFenceHeader(line.text).isOpen &&
          sel.head > line.from &&
          sel.head <= line.from + 3
        ) {
          const closeNo = findEmptyVideoClosingFenceLine(doc, line.number)
          if (closeNo > 0) {
            const closeLine = doc.line(closeNo)
            view.dispatch({
              changes: { from: line.from, to: closeLine.to, insert: '' },
              selection: { anchor: line.from }
            })
            return true
          }
        }
        if (
          VIDEOS_FENCE_CLOSE_RE.test(line.text.trim()) &&
          sel.head > line.from &&
          sel.head <= line.from + 3
        ) {
          const openNo = findEmptyVideoOpeningFenceLine(doc, line.number)
          if (openNo > 0) {
            const openLine = doc.line(openNo)
            view.dispatch({
              changes: { from: openLine.from, to: line.to, insert: '' },
              selection: { anchor: openLine.from }
            })
            return true
          }
        }
        return false
      }
    }
  ])
)

export const videoWidgetExtension = [
  groupedVideoGroupsField,
  videoSourceRangeField,
  videoDecorationsField,
  videoSyncPlugin,
  videoFenceKeymap
]
export default videoWidgetExtension
