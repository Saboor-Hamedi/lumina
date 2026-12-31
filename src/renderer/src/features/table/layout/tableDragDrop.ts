import { dispatchModel } from '../shared/tableShared'
import { readModelFromDom } from '../data/tableModel'
import { icons } from '../ui/tableIcons'
import type { EditorView } from '@codemirror/view'
import { moveTableColumnOptions } from '../data/tableOptions'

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
  let marker: HTMLElement | null = null
  let frame = 0
  let paintFrame = 0
  let pointer = 0
  let paintedTarget = -1

  const headers = () => Array.from(wrap.querySelectorAll<HTMLTableCellElement>('thead th'))
  const rows = () => Array.from(wrap.querySelectorAll<HTMLTableRowElement>('tbody tr:not(.cm-table-empty-row)'))
  const syncHandles = () => {
    const locked = Boolean(wrap.dataset.filterQuery ||
      (wrap.dataset.tableOptions && readModelFromDom(wrap).options?.merges?.length))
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
      handle.disabled = view.state.readOnly || locked
      handle.setAttribute('aria-label', `Move ${axis} ${index + 1}. Use ${axis === 'row' ? 'up or down' : 'left or right'} arrow keys.`)
      handle.removeAttribute('title')
      handle.removeAttribute('data-tooltip')
      handle.removeAttribute('data-lumina-tooltip')
    }
    const hs = headers()
    hs.forEach((cell, index) => add(cell, 'column', index, hs.length))
    // Row grips live in the sheet gutter, outside the editable cells.
  }

  const move = (axis: Axis, from: number, to: number) => {
    if (view.state.readOnly || from === to) return
    const model = readModelFromDom(wrap)
    if (model.options?.merges?.length || wrap.dataset.filterQuery) return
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
      moveTableColumnOptions(model.options, from, to)
      shift(model.header)
      shift(model.alignments)
      shift(model.columnWidths)
      model.rows.forEach(shift)
    }
    dispatchModel(view, wrap, model)
  }

  const clearPaint = (keepPreview = false) => {
    marker?.remove(); marker = null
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
    if (paintFrame) cancelAnimationFrame(paintFrame)
    frame = 0
    paintFrame = 0
    clearPaint()
    if (previous?.handle.hasPointerCapture(previous.pointerId)) previous.handle.releasePointerCapture(previous.pointerId)
    return previous
  }

  const paint = () => {
    if (!drag?.moved) return
    const { axis, from, bounds } = drag
    const scrollOffset = axis === 'column' ? scroll.scrollLeft : scroll.scrollTop
    // Track the dragged item's center, independent of which edge its grip is on.
    // Frozen bounds keep animated cells from shifting the hit targets.
    const coordinate = pointer + scrollOffset - drag.grabOffset + bounds[from].size / 2
    let to = bounds.reduce((count, bound, index) =>
      count + Number(index !== from && coordinate >= bound.start + bound.size / 2), 0)
    const viewport = scroll.getBoundingClientRect()
    const atStart = axis === 'column' ? scroll.scrollLeft <= 0 : scroll.scrollTop <= 0
    const atEnd = axis === 'column' ? scroll.scrollLeft + scroll.clientWidth >= scroll.scrollWidth - 1
      : scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 1
    if (atStart && pointer <= (axis === 'column' ? viewport.left + 34 : viewport.top + 22)) to = 0
    else if (atEnd && pointer >= (axis === 'column' ? viewport.right - 4 : viewport.bottom - 4)) to = bounds.length - 1
    drag.to = to
    if (to !== from) {
      if (!marker) {
        marker = document.createElement('div'); marker.className = `cm-table-drop-marker is-${axis}`
        marker.setAttribute('aria-hidden', 'true'); document.body.appendChild(marker)
      }
      const edge = to > from ? bounds[to].start + bounds[to].size : bounds[to].start
      const position = edge - scrollOffset
      if (axis === 'column') {
        marker.style.left = `${Math.max(viewport.left + 34, Math.min(viewport.right - 2, position))}px`
        marker.style.top = `${viewport.top}px`; marker.style.height = `${viewport.height}px`
      } else {
        marker.style.top = `${Math.max(viewport.top, Math.min(viewport.bottom - 2, position))}px`
        marker.style.left = `${viewport.left}px`; marker.style.width = `${viewport.width}px`
      }
    } else { marker?.remove(); marker = null }
    if (!preview) createPreview(axis, from)
    if (to !== paintedTarget) {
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
      const first = Math.min(from, to, paintedTarget < 0 ? from : paintedTarget)
      const last = Math.max(from, to, paintedTarget)
      if (axis === 'column') {
        wrap.querySelectorAll<HTMLTableRowElement>('table tr:not(.cm-table-empty-row)').forEach((row) => {
          for (let index = first; index <= last; index++) if (row.cells[index]) apply(row.cells[index], index)
        })
      } else {
        const body = rows()
        for (let index = first; index <= last; index++) if (body[index]) apply(body[index], index)
      }
      paintedTarget = to
    }
    if (preview) {
      const pos = pointer - drag.grabOffset
      if (axis === 'column') preview.style.left = `${pos}px`
      else preview.style.top = `${pos}px`
    }
  }

  function createPreview(axis: Axis, index: number) {
    preview = document.createElement('div')
    preview.className = `cm-table-drag-preview is-${axis}`
    const rect = scroll.getBoundingClientRect()
    const body = rows()
    const visible = <T extends HTMLElement>(items: T[], vertical: boolean): T[] => {
      const start = vertical ? rect.top : rect.left, end = vertical ? rect.bottom : rect.right
      let low = 0, high = items.length
      while (low < high) {
        const mid = (low + high) >>> 1, bounds = items[mid].getBoundingClientRect()
        if ((vertical ? bounds.bottom : bounds.right) <= start) low = mid + 1
        else high = mid
      }
      const result: T[] = []
      for (let i = low; i < items.length; i++) {
        const bounds = items[i].getBoundingClientRect()
        if ((vertical ? bounds.top : bounds.left) >= end) break
        result.push(items[i])
      }
      return result
    }
    const cells = axis === 'column'
      ? [...visible(body, true).map((row) => row.cells[index]), headers()[index]].filter(Boolean)
      : visible(Array.from(body[index]?.cells ?? []), false)
    if (axis === 'column') {
      preview.style.top = `${rect.top}px`
      preview.style.height = `${rect.height}px`
      preview.style.width = `${drag?.bounds[index].size ?? 0}px`
    } else {
      preview.style.left = `${rect.left}px`
      preview.style.width = `${rect.width}px`
      preview.style.height = `${drag?.bounds[index].size ?? 0}px`
    }
    for (const cell of cells) {
      const cellRect = cell.getBoundingClientRect()
      const computed = getComputedStyle(cell)
      const item = document.createElement('div')
      item.className = 'cm-table-drag-preview-cell'
      item.style.width = `${cellRect.width}px`
      item.style.height = `${cellRect.height}px`
      if (axis === 'column') item.style.top = `${cellRect.top - rect.top}px`
      else item.style.left = `${cellRect.left - rect.left}px`
      item.style.background = computed.backgroundColor
      item.style.color = computed.color
      const source = cell.querySelector('.cm-atomic-table-cell-source')
      const content = source?.cloneNode(true) as HTMLElement | undefined
      if (content) {
        content.removeAttribute('contenteditable')
        content.removeAttribute('id')
        content.querySelectorAll('[id], [contenteditable], button, input').forEach((el) => el.remove())
        item.appendChild(content)
      }
      preview.appendChild(item)
    }
    preview.inert = true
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
      preview?.remove()
      preview = null
      paint()
      frame = requestAnimationFrame(autoScroll)
    }
  }

  wrap.addEventListener('pointerdown', (event) => {
    if (!(event.target instanceof Element) || event.button !== 0 || view.state.readOnly) return
    const handle = event.target.closest<HTMLButtonElement>('.cm-table-reorder-grip')
    if (!handle) return
    if (wrap.dataset.tableOptions && readModelFromDom(wrap).options?.merges?.length || wrap.dataset.filterQuery) return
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
    if (!paintFrame) paintFrame = requestAnimationFrame(() => { paintFrame = 0; paint() })
    if (!frame) frame = requestAnimationFrame(autoScroll)
  }, options)
  wrap.addEventListener('pointerup', (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return
    pointer = drag.axis === 'column' ? event.clientX : event.clientY
    if (drag.moved) paint()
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
  wrap.addEventListener('table-filter-updated', syncHandles, options)
  syncHandles()
  return () => { finish(); controller.abort(); wrap.querySelectorAll('.cm-table-reorder-grip').forEach((el) => el.remove()) }
}
