import './css/table.css'
import { toggleCellInlineMark } from './tableCell'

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

  const syncButtonStates = (source: HTMLElement) => {
    const activeTags = getActiveTags(source)
    Object.entries(buttons).forEach(([tag, btn]) => {
      btn.classList.toggle('active', activeTags.has(tag))
    })
  }

  const buttons: Record<string, HTMLButtonElement> = {}
  actions.forEach(({ icon, tag, label }) => {
    const btn = document.createElement('button')
    btn.innerHTML = icon
    btn.setAttribute('data-tooltip', label)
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
    toolbar.appendChild(btn)
    buttons[tag] = btn
  })

  document.body.appendChild(toolbar)

  document.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      toolbar.style.display = 'none'
    }
  })

  document.addEventListener('mousedown', (e: MouseEvent) => {
    const target = e.target as Node | null
    if (target instanceof Element && target.closest('.lumina-sel-toolbar, .lumina-tr-backdrop')) return
    if (target && !toolbar.contains(target)) {
      toolbar.style.display = 'none'
    }
  })

  document.addEventListener('selectionchange', () => {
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
    syncButtonStates(source)

    toolbar.style.display = 'flex'
    positionToolbar(rect)
  })
  window.addEventListener('scroll', () => { toolbar.style.display = 'none' }, true)
}
