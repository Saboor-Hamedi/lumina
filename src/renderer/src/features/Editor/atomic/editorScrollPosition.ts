import { EditorView } from '@codemirror/view'
import { useSettingsStore } from '../../../core/store/SettingStore'
import type { Settings } from '../../../core/store/SettingStore'

type Position = NonNullable<Settings['editorScrollPositions']>[string]
const pending = new Map<string, Position>()
let timer: number | undefined
let pendingWorkspace = ''
let pendingFocusId: string | null = null
const workspace = () => {
  const s = useSettingsStore.getState().settings
  return s.workspacePath || s.vaultPath || ''
}

function flush(): void {
  if (timer !== undefined) window.clearTimeout(timer)
  timer = undefined
  if (!pending.size) return
  const store = useSettingsStore.getState()
  if (workspace() !== pendingWorkspace) { pending.clear(); return }
  const positions = { ...store.settings.editorScrollPositions, ...Object.fromEntries(pending) }
  pending.clear()
  const trimmed = Object.fromEntries(Object.entries(positions).sort((a, b) => b[1].updatedAt - a[1].updatedAt).slice(0, 200))
  void store.updateSetting('editorScrollPositions', trimmed)
}

export function savedEditorPosition(id?: string): Position | undefined {
  if (!id) return
  if (pendingWorkspace === workspace() && pending.has(id)) return pending.get(id)
  return useSettingsStore.getState().settings.editorScrollPositions?.[id]
}

export function recordEditorSelection(view: EditorView, id?: string): void {
  if (!id) return
  const ws = workspace()
  if (pendingWorkspace !== ws) { flush(); pendingWorkspace = ws }
  const prev = savedEditorPosition(id)
  const sel = view.state.selection.main
  const scroller = view.dom.closest<HTMLElement>('.editor-scroller') ?? view.scrollDOM
  pending.set(id, {
    top: prev?.top ?? scroller.scrollTop,
    left: prev?.left ?? scroller.scrollLeft,
    anchor: prev?.anchor ?? 0,
    offset: prev?.offset ?? 0,
    selAnchor: sel.anchor,
    selHead: sel.head,
    updatedAt: Date.now()
  })
  if (timer !== undefined) window.clearTimeout(timer)
  timer = window.setTimeout(flush, 300)
}

export function migrateEditorPosition(oldId?: string, newId?: string, refocus = true): void {
  if (!oldId || !newId || oldId === newId) return
  const ws = workspace()
  if (pendingWorkspace !== ws) { flush(); pendingWorkspace = ws }
  const prev = savedEditorPosition(oldId)
  if (prev) {
    pending.set(newId, { ...prev, updatedAt: Date.now() })
    pending.delete(oldId)
    flush()
  }
  if (refocus) pendingFocusId = newId
}

export function trackEditorPosition(view: EditorView, id?: string, restorePosition = true): () => void {
  if (!id) return () => {}
  const scroller = view.dom.closest<HTMLElement>('.editor-scroller') ?? view.scrollDOM
  const saved = restorePosition ? savedEditorPosition(id) : undefined
  const shouldRefocus = pendingFocusId === id
  if (shouldRefocus) pendingFocusId = null
  const ws = workspace()
  let restoring = Boolean(saved), frame = 0, secondFrame = 0
  const cancelRestore = () => { restoring = false; cancelAnimationFrame(frame); cancelAnimationFrame(secondFrame) }
  const record = () => {
    if (restoring || workspace() !== ws) return
    const top = scroller.scrollTop
    const y = scroller.getBoundingClientRect().top - view.documentTop
    const block = view.lineBlockAtHeight(Math.max(0, y))
    const sel = view.state.selection.main
    if (pendingWorkspace !== ws) { flush(); pendingWorkspace = ws }
    pending.set(id, {
      top,
      left: scroller.scrollLeft,
      anchor: block.from,
      offset: y - block.top,
      selAnchor: sel.anchor,
      selHead: sel.head,
      updatedAt: Date.now()
    })
    if (timer !== undefined) window.clearTimeout(timer)
    timer = window.setTimeout(flush, 300)
  }
  if (saved && Number.isFinite(saved.top)) {
    const anchor = Math.max(0, Math.min(view.state.doc.length, saved.anchor || 0))
    scroller.scrollTop = saved.top
    scroller.scrollLeft = saved.left || 0
    view.dispatch({ effects: EditorView.scrollIntoView(anchor, { y: 'start', yMargin: 0 }) })
    const restore = () => {
      if (!restoring || !scroller.isConnected) return
      const block = view.lineBlockAt(anchor)
      const top = saved.top < 24 ? saved.top :
        scroller.scrollTop + view.documentTop + block.top - scroller.getBoundingClientRect().top + saved.offset
      scroller.scrollTop = Math.max(0, top)
      scroller.scrollLeft = saved.left || 0
    }
    frame = requestAnimationFrame(() => {
      restore()
      if (shouldRefocus && view.dom.isConnected) view.focus()
      secondFrame = requestAnimationFrame(() => {
        restore()
        if (shouldRefocus && view.dom.isConnected) view.focus()
        restoring = false
      })
    })
  } else {
    restoring = false
    if (shouldRefocus) {
      frame = requestAnimationFrame(() => {
        if (view.dom.isConnected) view.focus()
      })
    }
  }
  scroller.addEventListener('scroll', record, { passive: true })
  scroller.addEventListener('wheel', cancelRestore, { passive: true })
  scroller.addEventListener('pointerdown', cancelRestore)
  scroller.addEventListener('keydown', cancelRestore)
  window.addEventListener('pagehide', flush)
  return () => {
    record()
    cancelRestore()
    scroller.removeEventListener('scroll', record)
    scroller.removeEventListener('wheel', cancelRestore)
    scroller.removeEventListener('pointerdown', cancelRestore)
    scroller.removeEventListener('keydown', cancelRestore)
    window.removeEventListener('pagehide', flush)
    flush()
  }
}
