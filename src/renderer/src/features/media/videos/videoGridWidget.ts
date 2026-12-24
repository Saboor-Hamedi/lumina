/**
 * Side-by-Side Video Columns Widget (`media/videos/videoGridWidget.ts`)
 *
 * Renders fenced ` ```videos [2|3|4] ` blocks as a responsive side-by-side video grid
 * matching Lumina's ` ```images ` & ` ```links ` grids 1-to-1:
 * - Instant `2 | 3 | 4` column switcher (never flips to raw source).
 * - Switch to Carousel, Stack (Ungroup), Edit Source (`Pencil`), per-tile Remove (`×`) / Delete.
 * - Drag tiles to reorder inside a grid OR drag a single tile out onto a paragraph or
 *   onto another video/carousel to group atomically.
 * - Auto-unwraps to a standalone video when only 1 tile remains.
 */

import { WidgetType, type EditorView } from '@codemirror/view'
import { requestConfirm } from '../../modals/Confirm'
import { decodeAssetPath } from '../utils/assetUrl'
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
  parseVideoFenceHeader,
  serializeVideoMarkdown,
  type VideoSlide
} from './videoFenceUtils'
import { VIDEO_ICONS, createVideoPlayerFrame } from './videoPlayerCore'

export interface VideoGridHelpers {
  onEditSource: (view: EditorView, from: number, to: number) => void
  onSwitchToCarousel: (view: EditorView, from: number, to: number, slides: VideoSlide[]) => void
}

function buildVideoFenceBlock(cols: number, slides: VideoSlide[]): string {
  if (slides.length === 1) {
    return serializeVideoMarkdown(slides[0])
  }
  const inner = slides.map((s) => serializeVideoMarkdown(s)).join('\n')
  return `\`\`\`videos ${cols}\n${inner}\n\`\`\``
}

export class VideoGridWidget extends WidgetType {
  readonly signature: string

  constructor(
    readonly slides: VideoSlide[],
    readonly cols: number,
    readonly rangeFrom: number,
    readonly rangeTo: number,
    readonly helpers: VideoGridHelpers
  ) {
    super()
    this.signature =
      `${cols}::` +
      slides.map((s) => `${s.url}|${s.caption}|${s.loop ? '1' : '0'}`).join('||')
  }

  eq(other: VideoGridWidget): boolean {
    return other.signature === this.signature
  }

  ignoreEvent(): boolean {
    return true
  }

  toDOM(view: EditorView): HTMLElement {
    const wrapper = document.createElement('div')
    wrapper.className = 'cm-video-grid-wrapper'
    wrapper.setAttribute('contenteditable', 'false')

    const grid = document.createElement('div')
    grid.className = `cm-video-grid cols-${this.cols}`
    grid.style.gridTemplateColumns = `repeat(${this.cols}, minmax(0, 1fr))`
    grid.dataset.videoGridCols = String(this.cols)

    const resolveLiveRange = (): { from: number; to: number } | null => {
      const doc = view.state.doc
      try {
        const pos = view.posAtDOM(wrapper)
        const startLine = doc.lineAt(Math.min(Math.max(0, pos), doc.length))
        if (parseVideoFenceHeader(startLine.text).isOpen) {
          for (let ln = startLine.number + 1; ln <= doc.lines; ln++) {
            const l = doc.line(ln)
            if (/^`{3,}\s*$/.test(l.text.trim())) {
              return { from: startLine.from, to: l.to }
            }
          }
        }
      } catch {
        // Fallback
      }
      if (this.rangeFrom <= doc.length && this.rangeTo <= doc.length) {
        return { from: this.rangeFrom, to: this.rangeTo }
      }
      return null
    }

    const replaceBlock = (nextSlides: VideoSlide[], nextCols = this.cols) => {
      const range = resolveLiveRange()
      if (!range) return
      const doc = view.state.doc
      const safeTo = Math.min(range.to, doc.length)
      if (nextSlides.length === 0) {
        const deleteTo = safeTo < doc.length ? safeTo + 1 : safeTo
        view.dispatch({
          changes: { from: range.from, to: deleteTo, insert: '' },
          scrollIntoView: false
        })
        return
      }
      view.dispatch({
        changes: {
          from: range.from,
          to: safeTo,
          insert: buildVideoFenceBlock(nextCols, nextSlides)
        },
        scrollIntoView: false
      })
    }

    // Unified Floating Action Panel
    const toolbar = createImageToolbar('cm-video-grid-toolbar')
    for (const c of [2, 3, 4]) {
      const colBtn = document.createElement('button')
      colBtn.type = 'button'
      colBtn.className = `image-widget-btn cm-grid-col-btn${this.cols === c ? ' active' : ''}`
      colBtn.textContent = String(c)
      colBtn.setAttribute('data-lumina-tooltip', `${c} columns`)
      colBtn.setAttribute('aria-label', `${c} columns`)
      colBtn.onmousedown = (e) => {
        e.preventDefault()
        e.stopPropagation()
      }
      colBtn.onclick = (e) => {
        e.preventDefault()
        e.stopPropagation()
        if (this.cols === c) return
        replaceBlock(this.slides, c)
      }
      toolbar.appendChild(colBtn)
    }

    toolbar.appendChild(createImageToolbarDivider())

    if (this.slides.length >= 2) {
      toolbar.appendChild(
        createImageToolbarButton({
          icon: IMAGE_TOOLBAR_ICONS.layers,
          label: 'Switch to carousel',
          onClick: () => {
            const range = resolveLiveRange()
            if (!range) return
            this.helpers.onSwitchToCarousel(view, range.from, range.to, this.slides)
          }
        })
      )
    }

    toolbar.appendChild(
      createImageToolbarButton({
        icon: IMAGE_TOOLBAR_ICONS.stack,
        label: 'Stack videos individually',
        onClick: () => {
          const range = resolveLiveRange()
          if (!range) return
          const stacked = this.slides.map((s) => serializeVideoMarkdown(s)).join('\n\n')
          view.dispatch({
            changes: { from: range.from, to: range.to, insert: stacked },
            scrollIntoView: false
          })
        }
      })
    )

    toolbar.appendChild(
      createImageToolbarButton({
        icon: IMAGE_TOOLBAR_ICONS.edit,
        label: 'Edit Markdown source',
        onClick: () => {
          const range = resolveLiveRange()
          if (!range) return
          this.helpers.onEditSource(view, range.from, range.to)
        }
      })
    )

    toolbar.appendChild(createImageToolbarDivider())

    toolbar.appendChild(
      createImageToolbarButton({
        icon: IMAGE_TOOLBAR_ICONS.remove,
        label: 'Remove grid from note',
        onClick: () => replaceBlock([])
      })
    )

    if (this.slides.length === 0) {
      const empty = document.createElement('div')
      empty.className = 'cm-video-grid-empty'
      empty.textContent = 'Drag videos here to build a side-by-side video grid'
      grid.appendChild(empty)
    } else {
      this.slides.forEach((slide, idx) => {
        const tile = document.createElement('div')
        tile.className = 'cm-video-grid-tile'
        tile.dataset.tileIdx = String(idx)

        const player = createVideoPlayerFrame({
          url: slide.url,
          loop: slide.loop,
          compact: true
        })

        // Per-tile drag handle (reorder inside grid OR drag out to paragraph / video / carousel)
        const dragBtn = document.createElement('button')
        dragBtn.type = 'button'
        dragBtn.className = 'cm-video-drag-handle'
        dragBtn.innerHTML = VIDEO_ICONS.drag
        dragBtn.setAttribute('data-lumina-tooltip', 'Drag to reorder or move out')
        dragBtn.addEventListener('pointerdown', (e) => {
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
              tile.classList.add('is-dragging')
              ghost = document.createElement('div')
              ghost.className = 'cm-video-drag-ghost'
              ghost.textContent = slide.caption || 'Video'
              document.body.appendChild(ghost)
            }
            if (ghost) {
              ghost.style.left = `${ev.clientX + 12}px`
              ghost.style.top = `${ev.clientY + 12}px`
            }
            clearTargets()
            const hit = document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null
            const otherTile = hit?.closest('.cm-video-grid-tile') as HTMLElement | null
            if (otherTile && grid.contains(otherTile) && otherTile !== tile) {
              hoveredTarget = otherTile
              otherTile.classList.add('is-drop-target')
              return
            }
            // Still inside the same grid (e.g. over tile gap or own tile): never flash line indicator
            if (hit && (wrapper.contains(hit) || grid.contains(hit))) {
              return
            }
            const otherGrid = hit?.closest('.cm-video-grid') as HTMLElement | null
            if (otherGrid && otherGrid !== grid) {
              hoveredTarget = otherGrid
              otherGrid.classList.add('is-grid-drop-target')
              return
            }
            const targetVideoWrap = hit?.closest(
              '.cm-video-widget-wrapper, .cm-video-carousel-wrapper'
            ) as HTMLElement | null
            const targetVideo = targetVideoWrap?.classList.contains('cm-video-widget-wrapper')
              ? (targetVideoWrap.querySelector('.cm-video-card') as HTMLElement | null)
              : targetVideoWrap
            if (targetVideo && !wrapper.contains(targetVideo)) {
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
            tile.classList.remove('is-dragging')
            if (ghost) ghost.remove()
            clearTargets()
            if (!dragging) return

            const hit = document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null
            const otherTile = hit?.closest('.cm-video-grid-tile') as HTMLElement | null
            if (otherTile && grid.contains(otherTile) && otherTile !== tile) {
              const targetIdx = Number(otherTile.dataset.tileIdx)
              if (Number.isFinite(targetIdx) && targetIdx !== idx) {
                const next = this.slides.slice()
                const [moved] = next.splice(idx, 1)
                next.splice(targetIdx, 0, moved)
                replaceBlock(next)
              }
              return
            }

            const range = resolveLiveRange()
            if (!range) return
            const remaining = this.slides.filter((_, i) => i !== idx)
            const sourceInsert =
              remaining.length === 0 ? '' : buildVideoFenceBlock(this.cols, remaining)

            const otherGrid = hit?.closest('.cm-video-grid') as HTMLElement | null
            if (otherGrid && otherGrid !== grid) {
              window.dispatchEvent(
                new CustomEvent('lumina-editor-bulk-video-drop', {
                  detail: {
                    targetKind: 'grid',
                    targetEl: otherGrid,
                    slides: [slide],
                    sourceFrom: range.from,
                    sourceTo: range.to,
                    sourceInsert
                  }
                })
              )
              return
            }

            const targetVideoWrap = hit?.closest(
              '.cm-video-widget-wrapper, .cm-video-carousel-wrapper'
            ) as HTMLElement | null
            const targetVideo = targetVideoWrap?.classList.contains('cm-video-widget-wrapper')
              ? (targetVideoWrap.querySelector('.cm-video-card') as HTMLElement | null)
              : targetVideoWrap
            if (targetVideo && !wrapper.contains(targetVideo)) {
              window.dispatchEvent(
                new CustomEvent('lumina-editor-bulk-video-drop', {
                  detail: {
                    targetKind: 'video',
                    targetEl: targetVideo,
                    slides: [slide],
                    sourceFrom: range.from,
                    sourceTo: range.to,
                    sourceInsert
                  }
                })
              )
              return
            }

            const dropTarget = resolveEditorLineDropPos(view, ev.clientX, ev.clientY)
            if (!dropTarget) return
            const targetPos = dropTarget.pos
            if (targetPos >= range.from && targetPos <= range.to) return

            const insertText = dropTarget.beforeLine
              ? `${serializeVideoMarkdown(slide)}\n`
              : `\n${serializeVideoMarkdown(slide)}`
            const changes =
              targetPos < range.from
                ? [
                    { from: targetPos, to: targetPos, insert: insertText },
                    { from: range.from, to: range.to, insert: sourceInsert }
                  ]
                : [
                    { from: range.from, to: range.to, insert: sourceInsert },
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

        // Dual per-tile Remove (`×`) & Confirmed Delete (Trash)
        const tileActions = document.createElement('div')
        tileActions.className = 'cm-video-tile-actions'
        const rmBtn = document.createElement('button')
        rmBtn.type = 'button'
        rmBtn.className = 'cm-video-tile-btn'
        rmBtn.innerHTML = IMAGE_TOOLBAR_ICONS.remove
        rmBtn.setAttribute('data-lumina-tooltip', 'Remove from grid')
        rmBtn.onclick = (e) => {
          e.preventDefault()
          e.stopPropagation()
          replaceBlock(this.slides.filter((_, i) => i !== idx))
        }
        const delBtn = document.createElement('button')
        delBtn.type = 'button'
        delBtn.className = 'cm-video-tile-btn danger'
        delBtn.innerHTML = IMAGE_TOOLBAR_ICONS.trash
        delBtn.setAttribute('data-lumina-tooltip', 'Delete permanently')
        delBtn.onclick = (e) => {
          e.preventDefault()
          e.stopPropagation()
          void (async () => {
            const ok = await requestConfirm({
              title: 'Delete video permanently?',
              message: `This will permanently delete "${slide.caption || slide.url.split('/').pop()}" from your workspace assets.`,
              confirmText: 'Delete',
              cancelText: 'Cancel',
              danger: true
            })
            if (!ok) return
            replaceBlock(this.slides.filter((_, i) => i !== idx))
            if (!isDirectImageUrl(slide.url)) {
              const clean = decodeAssetPath(slide.url)
              markAssetDeleted(clean)
              const api = (window as any).api
              if (typeof api?.deleteAsset === 'function') {
                void api.deleteAsset(clean).catch(() => {})
              }
            }
          })()
        }
        tileActions.appendChild(rmBtn)
        tileActions.appendChild(delBtn)

        player.frame.appendChild(dragBtn)
        player.frame.appendChild(tileActions)
        tile.appendChild(player.frame)
        grid.appendChild(tile)
      })
    }

    const belowZone = document.createElement('div')
    belowZone.className = 'cm-video-below-hit'
    belowZone.addEventListener('mousedown', (e) => {
      e.preventDefault()
      e.stopPropagation()
      const range = resolveLiveRange()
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

    wrapper.appendChild(toolbar)
    wrapper.appendChild(grid)
    wrapper.appendChild(belowZone)
    return wrapper
  }
}
