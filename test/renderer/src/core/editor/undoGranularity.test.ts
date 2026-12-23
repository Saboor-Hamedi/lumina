import { describe, it, expect, afterEach } from 'vitest'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { history, undo } from '@codemirror/commands'
import { wordBoundaryHistorySplitter } from '@renderer/features/Editor/atomic/AtomicCodeMirrorEditor'

describe('wordBoundaryHistorySplitter undo granularity', () => {
  let parent: HTMLDivElement | null = null
  let view: EditorView | null = null

  afterEach(() => {
    view?.destroy()
    view = null
    parent?.remove()
    parent = null
  })

  it('undoes character-by-character deletions word-by-word instead of restoring all words at once', () => {
    parent = document.createElement('div')
    document.body.appendChild(parent)

    const initial = 'hello world today'
    view = new EditorView({
      parent,
      state: EditorState.create({
        doc: initial,
        selection: { anchor: initial.length },
        extensions: [history({ minDepth: 200, newGroupDelay: 350 }), wordBoundaryHistorySplitter]
      })
    })

    // Simulate rapid character-by-character Backspace across "world today" (11 chars)
    for (let i = 0; i < 'world today'.length; i++) {
      const head = view.state.selection.main.head
      view.dispatch({
        changes: { from: head - 1, to: head, insert: '' },
        selection: { anchor: head - 1 },
        userEvent: 'delete.backward'
      })
    }

    expect(view.state.doc.toString()).toBe('hello ')

    // First Ctrl+Z should NOT restore both "world" and "today" at once — it restores just one word segment
    undo(view)
    const afterFirstUndo = view.state.doc.toString()
    expect(afterFirstUndo).not.toBe(initial)
    expect(afterFirstUndo).toContain('world')

    // Second Ctrl+Z restores the rest back to the original text
    undo(view)
    expect(view.state.doc.toString()).toBe(initial)
  })
})
