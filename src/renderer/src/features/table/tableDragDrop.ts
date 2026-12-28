import { dispatchModel } from './tableShared'
import { readModelFromDom } from './tableModel'
import { icons } from './tableIcons'
import type { EditorView } from '@codemirror/view'

type Axis = 'row' | 'column'
type Bounds = { start: number; size: number }
type Drag = {
  axis: Axis; from: number; to: number; pointerId: number; handle: HTMLButtonElement
  start: number; grabOffset: number; bounds: Bounds[]; moved: boolean
}

export function setupTableReordering(wrap: HTMLElement, view: EditorView): () => void {
  const controller = new AbortController()
  const options = { signal: controller.signal }
  const scroll = wrap.querySelector<HTMLElement>('.cm-table-scroll-container')!
  let drag: Drag | null = null
  let preview: HTMLElement | null = null
  let frame = 0
  let pointer = 0
  let paintedTarget = -1

  const headers = () => Array.from(wrap.querySelectorAll<HTMLTableCellElement>('thead th'))
  const rows = () => Array.from(wrap.querySelectorAll<HTMLTableRowElement>('tbody tr:not(.cm-table-empty-row)'))
  const syncHandles = () => {
    const add = (cell: HTMLTableCellElement, axis: Axis, index: number, count: number) => {
      let handle = cell.querySelector<HTMLButtonElement>(`:scope > .cm-table-${axis}-grip`)
      if (count < 2) { handle?.remove(); return }
      if (!handle) {
        handle = document.createElement('button')
        handle.type = 'button'
        handle.className = `cm-table-reorder-grip cm-table-${axis}-grip`
        handle.contentEditable = 'false'
        handle.innerHTML = icons.grip
        cell.appendChild(handle)
      }
      handle.dataset.axis = axis
      handle.dataset.index = String(index)
      handle.setAttribute('aria-label', `Move ${axis} ${index + 1}. Use ${axis === 'row' ? 'up or down' : 'left or right'} arrow keys.`)
      handle.title = `Drag to move ${axis}`
    }
    const hs = headers()
    hs.forEach((cell, index) => add(cell, 'column', index, hs.length))
    const rs = rows()
    rs.forEach((row, index) => { if (row.cells[0]) add(row.cells[0], 'row', index, rs.length) })
  }

  const move = (axis: Axis, from: number, to: number) => {
    if (view.state.readOnly || from === to) return
    const model = readModelFromDom(wrap)
    const count = axis === 'column' ? model.header.length : model.rows.length
    if (from < 0 || to < 0 || from >= count || to >= count) return
    const shift = <T>(items: T[] | undefined) => {
      if (!items || items.length !== count) return
      const [item] = items.splice(from, 1)
      items.splice(to, 0, item)
    }
    if (axis === 'row') {
      shift(model.rows)
      shift(model.rowHeights)
    } else {
      shift(model.header)
      shift(model.alignments)
      shift(model.columnWidths)
      model.rows.forEach(shift)
    }
    dispatchModel(view, wrap, model)
  }

  const clearPaint = (keepPreview = false) => {
    wrap.querySelectorAll<HTMLElement>('.cm-table-drag-shift, .cm-table-drag-origin').forEach((el) => {
      el.classList.remove('cm-table-drag-shift', 'cm-table-drag-origin')
      el.style.removeProperty('--cm-table-drag-offset')
    })
    wrap.classList.remove('is-reordering-columns', 'is-reordering-rows')
    if (!keepPreview) {
      preview?.remove()
      preview = null
    }
    paintedTarget = -1
  }
  const finish = () => {
    const previous = drag
    drag = null
    if (frame) cancelAnimationFrame(frame)
    frame = 0
    clearPaint()
    if (previous?.handle.hasPointerCapture(previous.pointerId)) previous.handle.releasePointerCapture(previous.pointerId)
    return previous
  }

  const paint = () => {
    if (!drag?.moved) return
    const { axis, from, bounds } = drag
    const scrollOffset = axis === 'column' ? scroll.scrollLeft : scroll.scrollTop
    const scrollRect = scroll.getBoundingClientRect()
    const scrollStart = axis === 'column' ? scrollRect.left : scrollRect.top
    const center = pointer + scrollOffset - drag.grabOffset + bounds[from].size / 2
    // Compare against the original layout, which remains stable during animation.
    let to = from
    for (let i = 0; i < bounds.length; i++) {
      const midpoint = bounds[i].start + bounds[i].size / 2
      if (i < from && center < midpoint) { to = i; break }
      if (i > from && center > midpoint) to = i
    }
    drag.to = to
    if (to !== paintedTarget) {
      clearPaint(true)
      wrap.classList.add(`is-reordering-${axis}s`)
      const originSize = bounds[from].size
      const originOffset = to > from
        ? bounds[to].start + bounds[to].size - bounds[from].start - originSize
        : bounds[to].start - bounds[from].start
      const apply = (el: HTMLElement, index: number) => {
        const offset = index === from ? originOffset
          : from < to && index > from && index <= to ? -originSize
          : from > to && index >= to && index < from ? originSize : 0
        el.classList.add('cm-table-drag-shift')
        if (index === from) el.classList.add('cm-table-drag-origin')
        el.style.setProperty('--cm-table-drag-offset', `${offset}px`)
      }
      if (axis === 'column') {
        wrap.querySelectorAll<HTMLTableRowElement>('table tr:not(.cm-table-empty-row)').forEach((row) => {
          Array.from(row.cells).forEach(apply)
        })
      } else rows().forEach(apply)
      paintedTarget = to
      if (!preview) createPreview(axis, from, bounds[from].size)
    }
    if (preview) {
      const pos = Math.max(scrollStart, Math.min(scrollStart + (axis === 'column' ? scrollRect.width : scrollRect.height) - 24, pointer - drag.grabOffset))
      if (axis === 'column') preview.style.left = `${pos}px`
      else preview.style.top = `${pos}px`
    }
  }

  function createPreview(axis: Axis, index: number, size: number) {
    preview = document.createElement('div')
    preview.className = `cm-table-drag-preview is-${axis}`
    const rect = scroll.getBoundingClientRect()
    const cells = axis === 'column'
      ? Array.from(wrap.querySelectorAll<HTMLTableRowElement>('table tr:not(.cm-table-empty-row)')).map((row) => row.cells[index]).filter(Boolean)
      : Array.from(rows()[index]?.cells ?? [])
    for (const cell of cells.slice(0, 6)) {
      const item = document.createElement('div')
      item.textContent = cell.querySelector('.cm-atomic-table-cell-source')?.textContent?.trim() || '—'
      preview.appendChild(item)
    }
    if (axis === 'column') {
      preview.style.width = `${Math.max(48, Math.min(240, size))}px`
      preview.style.top = `${Math.max(8, rect.top)}px`
    } else {
      preview.style.left = `${Math.max(8, rect.left)}px`
      preview.style.maxWidth = `${Math.min(480, rect.width)}px`
    }
    document.body.appendChild(preview)
  }

  const autoScroll = () => {
    frame = 0
    if (!drag?.moved) return
    const rect = scroll.getBoundingClientRect()
    const column = drag.axis === 'column'
    const start = column ? rect.left : rect.top
    const end = column ? rect.right : rect.bottom
    const speed = pointer < start + 24 ? -Math.min(12, (start + 24 - pointer) / 2)
      : pointer > end - 24 ? Math.min(12, (pointer - end + 24) / 2) : 0
    const before = column ? scroll.scrollLeft : scroll.scrollTop
    if (column) scroll.scrollLeft += speed
    else scroll.scrollTop += speed
    if ((column ? scroll.scrollLeft : scroll.scrollTop) !== before) {
      paint()
      frame = requestAnimationFrame(autoScroll)
    }
  }

  wrap.addEventListener('pointerdown', (event) => {
    if (!(event.target instanceof Element) || event.button !== 0 || view.state.readOnly) return
    const handle = event.target.closest<HTMLButtonElement>('.cm-table-reorder-grip')
    if (!handle) return
    const axis = handle.dataset.axis as Axis
    const from = Number(handle.dataset.index)
    const elements = axis === 'column' ? headers() : rows()
    if (!elements[from]) return
    const scrollOffset = axis === 'column' ? scroll.scrollLeft : scroll.scrollTop
    const bounds = elements.map((el) => {
      const rect = el.getBoundingClientRect()
      return { start: (axis === 'column' ? rect.left : rect.top) + scrollOffset, size: axis === 'column' ? rect.width : rect.height }
    })
    pointer = axis === 'column' ? event.clientX : event.clientY
    drag = { axis, from, to: from, pointerId: event.pointerId, handle, start: pointer,
      grabOffset: pointer + scrollOffset - bounds[from].start, bounds, moved: false }
    event.preventDefault()
    event.stopPropagation()
    handle.setPointerCapture(event.pointerId)
  }, options)
  wrap.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return
    pointer = drag.axis === 'column' ? event.clientX : event.clientY
    if (!drag.moved && Math.abs(pointer - drag.start) < 4) return
    drag.moved = true
    paint()
    if (!frame) frame = requestAnimationFrame(autoScroll)
  }, options)
  wrap.addEventListener('pointerup', (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return
    const completed = finish()
    if (completed?.moved) move(completed.axis, completed.from, completed.to)
  }, options)
  wrap.addEventListener('pointercancel', finish, options)
  wrap.addEventListener('lostpointercapture', () => { if (drag) finish() }, options)
  wrap.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && drag) { event.preventDefault(); finish(); return }
    if (!(event.target instanceof Element)) return
    const handle = event.target.closest<HTMLElement>('.cm-table-reorder-grip')
    if (!handle) return
    const axis = handle.dataset.axis as Axis
    const delta = axis === 'column' ? (event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0)
      : (event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0)
    if (!delta) return
    event.preventDefault()
    event.stopPropagation()
    const from = Number(handle.dataset.index)
    move(axis, from, from + delta)
  }, options)
  wrap.addEventListener('table-model-updated', syncHandles, options)
  syncHandles()
  return () => { finish(); controller.abort(); wrap.querySelectorAll('.cm-table-reorder-grip').forEach((el) => el.remove()) }
}
