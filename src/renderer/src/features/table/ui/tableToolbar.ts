import '../css/table.css'
import { toggleCellInlineMark, getSelectionCharOffsets, setSelectionCharOffsets } from '../cell/tableCell'

const WRAP_CLASSES: Record<string, string> = {
  '**': 'cm-atomic-strong-wrap',
  '_':  'cm-atomic-em-wrap',
  '~~': 'cm-atomic-strike-wrap',
  '==': 'cm-atomic-highlight-wrap',
  '`':  'cm-atomic-inline-code-wrap'
}

// Return all active mark-wrap tags the current caret/selection sits inside or intersects.
function getActiveTags(source: HTMLElement): Set<string> {
  const active = new Set<string>()
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0) return active
  const range = sel.getRangeAt(0)
  const checkNode = (rawNode: Node | null) => {
    if (!rawNode) return
    const node = rawNode.nodeType === Node.TEXT_NODE ? rawNode.parentElement : rawNode
    if (!(node instanceof Element)) return
    for (const [tag, cls] of Object.entries(WRAP_CLASSES)) {
      const wrap = node.closest('.' + cls)
      if (wrap && source.contains(wrap)) active.add(tag)
    }
  }
  checkNode(range.commonAncestorContainer)
  checkNode(range.startContainer)
  checkNode(range.endContainer)
  return active
}

// Find the .cm-atomic-table-cell-source the caret/selection is in.
function getSourceFromSelection() {
  const sel = window.getSelection()
  if (!sel || sel.rangeCount === 0) return null
  const range = sel.getRangeAt(0)
  const anchor = range.startContainer
  const el = anchor.nodeType === Node.TEXT_NODE ? anchor.parentElement : anchor
  return el instanceof Element ? el.closest('.cm-atomic-table-cell-source') as HTMLElement | null : null
}

export function setupTableFormattingToolbar() {
  if (document.getElementById('table-formatting-toolbar')) return

  const toolbar = document.createElement('div')
  toolbar.id = 'table-formatting-toolbar'
  toolbar.className = 'table-formatting-toolbar'
  toolbar.style.display = 'none'
  let savedSelection: { source: HTMLElement; start: number; end: number } | null = null
  const restoreSelection = () => {
    if (!savedSelection?.source.isConnected) return null
    const { source, start, end } = savedSelection
    source.focus({ preventScroll: true })
    setSelectionCharOffsets(source, start, end)
    return source
  }

  const positionToolbar = (rect: DOMRect) => {
    const height = toolbar.offsetHeight
    const width = toolbar.offsetWidth
    const viewportWidth = document.documentElement.clientWidth || window.innerWidth
    const viewportHeight = document.documentElement.clientHeight || window.innerHeight
    const top = rect.top >= height + 16 ? rect.top - height - 8 : rect.bottom + 8
    toolbar.style.top = `${Math.max(8, Math.min(viewportHeight - height - 8, top))}px`
    toolbar.style.left = `${Math.max(8, Math.min(viewportWidth - width - 8, rect.left + rect.width / 2 - width / 2))}px`
  }

  const actions = [
    { icon: '<b>B</b>',             tag: '**', label: 'Bold' },
    { icon: '<i>I</i>',             tag: '_',  label: 'Italic' },
    { icon: '<s>S</s>',             tag: '~~', label: 'Strikethrough' },
    {
      icon: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/></svg>',
      tag: '==',
      label: 'Highlight'
    },
    { icon: '<code>&lt;&gt;</code>', tag: '`',  label: 'Code' }
  ]

  const findLinkAtSelection = (source: HTMLElement, offsets: { start: number; end: number } | null) => {
    const td = source.closest<HTMLTableCellElement>('td, th')
    const rawCell = td?.dataset.raw ?? source.textContent ?? ''
    if (!offsets) return null
    const re = /\[([^\]]+)\]\(([^)]+)\)/g
    let m: RegExpExecArray | null
    while ((m = re.exec(rawCell)) !== null) {
      const start = m.index
      const end = start + m[0].length
      const overlaps =
        offsets.start === offsets.end
          ? offsets.start >= start && offsets.start <= end
          : offsets.start < end && offsets.end > start
      if (overlaps) return { full: m[0], label: m[1], url: m[2], start, end, rawCell, td }
    }
    return null
  }

  const syncButtonStates = (source: HTMLElement) => {
    const activeTags = getActiveTags(source)
    Object.entries(buttons).forEach(([tag, btn]) => {
      btn.classList.toggle('active', activeTags.has(tag))
    })
    const offsets = getSelectionCharOffsets(source)
    const hasLink = Boolean(findLinkAtSelection(source, offsets))
    link.classList.toggle('active', hasLink)
    link.setAttribute('aria-label', hasLink ? 'Remove link' : 'Add link')
    link.setAttribute('data-tooltip', hasLink ? 'Remove link' : 'Add link')
  }

  const buttons: Record<string, HTMLButtonElement> = {}
  actions.forEach(({ icon, tag, label }) => {
    const btn = document.createElement('button')
    btn.innerHTML = icon
    btn.setAttribute('data-tooltip', label)
    btn.setAttribute('aria-label', label)
    btn.setAttribute('data-tag', tag)
    btn.type = 'button'
    btn.addEventListener('mousedown', (e: MouseEvent) => {
      e.preventDefault() // keep caret/selection alive
      const source = getSourceFromSelection()
      if (!source) return
      toggleCellInlineMark(source, tag, tag)
      syncButtonStates(source)
      const sel = window.getSelection()
      if (sel && !sel.isCollapsed && sel.rangeCount > 0) {
        const rect = sel.getRangeAt(0).getBoundingClientRect()
        if (rect.width > 0 || rect.height > 0) {
          positionToolbar(rect)
        }
      }
    })
    btn.addEventListener('click', (event) => {
      if (event.detail !== 0) return
      const source = restoreSelection()
      if (source) toggleCellInlineMark(source, tag, tag)
    })
    toolbar.appendChild(btn)
    buttons[tag] = btn
  })

  const link = document.createElement('button')
  link.type = 'button'
  link.setAttribute('aria-label', 'Add link')
  link.setAttribute('data-tooltip', 'Add link')
  link.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M10 13a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-2 2M14 11a4 4 0 0 0-6 0l-4 4a4 4 0 0 0 6 6l2-2"/></svg>'
  link.addEventListener('mousedown', (event) => event.preventDefault())
  link.addEventListener('click', () => {
    if (!getSourceFromSelection()) restoreSelection()
    const source = getSourceFromSelection()
    const offsets = source && getSelectionCharOffsets(source)
    if (!source || !offsets) return

    const existing = findLinkAtSelection(source, offsets)
    if (!existing && offsets.start === offsets.end) return

    const td = existing?.td ?? source.closest<HTMLTableCellElement>('td, th')
    const rawCell = existing?.rawCell ?? (td?.dataset.raw ?? source.textContent ?? '')

    // Dismiss any competing link popovers so menus never overlap
    document.querySelectorAll('.cm-table-link-popover').forEach((el) => el.remove())

    const popover = document.createElement('form')
    popover.className = 'cm-table-link-popover'
    popover.setAttribute('role', 'menu')
    popover.setAttribute('aria-label', existing ? 'Remove link' : 'Add link')

    const input = document.createElement('input')
    input.type = 'text'
    input.placeholder = 'https://…'
    input.value = existing ? existing.url : ''
    input.required = !existing
    if (existing) input.readOnly = true

    const cancel = document.createElement('button')
    cancel.type = 'button'
    cancel.textContent = '×'
    cancel.setAttribute('aria-label', 'Close')

    let actionBtn: HTMLButtonElement
    if (existing) {
      actionBtn = document.createElement('button')
      actionBtn.type = 'button'
      actionBtn.className = 'is-danger'
      actionBtn.textContent = 'Remove'
    } else {
      actionBtn = document.createElement('button')
      actionBtn.type = 'submit'
      actionBtn.className = 'is-primary'
      actionBtn.textContent = 'Add'
    }

    popover.append(input, actionBtn, cancel)

    let closed = false
    const close = (restore = true) => {
      if (closed) return
      closed = true
      document.removeEventListener('mousedown', onOutside, true)
      document.removeEventListener('keydown', onKey, true)
      popover.remove()
      if (restore && source.isConnected) {
        source.focus({ preventScroll: true })
        setSelectionCharOffsets(source, offsets.start, offsets.end)
        syncButtonStates(source)
      }
    }

    const applyRawCellUpdate = (nextRaw: string) => {
      if (td) td.dataset.raw = nextRaw
      source.textContent = nextRaw
      source.dispatchEvent(new Event('input', { bubbles: true }))
    }

    const onOutside = (ev: MouseEvent) => {
      if (!popover.contains(ev.target as Node) && !link.contains(ev.target as Node)) {
        close(false)
      }
    }
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault()
        ev.stopPropagation()
        close(true)
      }
    }

    cancel.onclick = () => close(true)
    if (existing) {
      actionBtn.onclick = () => {
        const nextRaw = rawCell.slice(0, existing.start) + existing.label + rawCell.slice(existing.end)
        close(false)
        if (source.isConnected) {
          applyRawCellUpdate(nextRaw)
          source.focus({ preventScroll: true })
          syncButtonStates(source)
        }
      }
    } else {
      input.addEventListener('input', () => input.setCustomValidity(''))
      popover.addEventListener('submit', (ev) => {
        ev.preventDefault()
        const raw = input.value.trim()
        try {
          const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(raw) ? raw : `https://${raw}`)
          if (!['https:', 'http:', 'mailto:'].includes(url.protocol)) throw new Error('Unsupported address')
          const address = url.href.replace(/\(/g, '%28').replace(/\)/g, '%29')
          close(true)
          if (source.isConnected) {
            toggleCellInlineMark(source, '[', `](${address})`)
            syncButtonStates(source)
          }
        } catch {
          input.setCustomValidity('Enter a valid web or email link.')
          input.reportValidity()
        }
      })
    }

    // Anchor cleanly beside the formatting toolbar (clamped to viewport)
    const rect = toolbar.getBoundingClientRect()
    document.body.appendChild(popover)
    const popRect = popover.getBoundingClientRect()
    const left = Math.max(8, Math.min(window.innerWidth - popRect.width - 8, rect.left))
    const below = rect.bottom + 6
    const top = below + popRect.height <= window.innerHeight - 8 ? below : Math.max(8, rect.top - popRect.height - 6)
    popover.style.left = `${Math.round(left)}px`
    popover.style.top = `${Math.round(top)}px`

    document.addEventListener('mousedown', onOutside, true)
    document.addEventListener('keydown', onKey, true)
    if (existing) actionBtn.focus()
    else input.focus()
  })
  toolbar.appendChild(link)

  document.body.appendChild(toolbar)

  document.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      toolbar.style.display = 'none'
    }
  })

  document.addEventListener('mousedown', (e: MouseEvent) => {
    const target = e.target as Node | null
    if (target instanceof Element && target.closest('.cm-table-link-popover')) return
    if (target && !toolbar.contains(target)) {
      toolbar.style.display = 'none'
    }
  })

  document.addEventListener('selectionchange', () => {
    if (toolbar.contains(document.activeElement)) return
    const sel = window.getSelection()
    if (!sel || sel.isCollapsed) {
      toolbar.style.display = 'none'
      return
    }

    const range = sel.getRangeAt(0)
    const source = getSourceFromSelection()

    if (!source || !document.activeElement || !source.contains(document.activeElement)) {
      toolbar.style.display = 'none'
      return
    }

    const rect = range.getBoundingClientRect()
    const offsets = getSelectionCharOffsets(source)
    if (offsets) savedSelection = { source, ...offsets }
    syncButtonStates(source)

    toolbar.style.display = 'flex'
    positionToolbar(rect)
  })
  window.addEventListener('scroll', () => { toolbar.style.display = 'none' }, true)
}
