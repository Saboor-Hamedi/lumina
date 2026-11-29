import { describe, it, expect } from 'vitest'
import { EditorState, EditorSelection } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import {
  DEFAULT_SHORTCUTS,
  buildShortcutGroups,
  normalizeShortcutString
} from '../../../../../src/renderer/src/core/shortcuts/defaultShortcuts'
import { smartWrapSelectionExtension } from '../../../../../src/renderer/src/core/editor/useList'

function dispatchInput(view: EditorView, text: string) {
  const { from, to } = view.state.selection.main
  const handlers = view.state.facet(EditorView.inputHandler)
  for (const handler of handlers) {
    if (handler(view, from, to, text, () => view.state.update({ changes: { from, to, insert: text } }))) {
      return true
    }
  }
  return false
}

describe('Customizable Shortcuts Registry', () => {
  it('includes Formatting, Find, Rename, and Reveal in Explorer with zero duplicate default keys', () => {
    const ids = DEFAULT_SHORTCUTS.map((s) => s.id)
    expect(new Set(ids).size).toBe(ids.length)

    const requiredIds = [
      'formatBold',
      'formatItalic',
      'formatStrikethrough',
      'formatHighlight',
      'formatInlineCode',
      'formatInlineMath',
      'formatComment',
      'formatClear',
      'findInNote',
      'findAndReplace',
      'rename',
      'revealInExplorer'
    ]
    for (const id of requiredIds) {
      expect(ids).toContain(id)
    }

    const keys = DEFAULT_SHORTCUTS.map((s) => normalizeShortcutString(s.defaultKey))
    expect(new Set(keys).size).toBe(keys.length)

    const groups = buildShortcutGroups()
    expect(groups.map((g) => g.title)).toContain('Formatting')
  })
})

describe('Obsidian-style smartWrapSelectionExtension', () => {
  it('cycles * -> ** -> *** -> plain on a selected word', () => {
    const parent = document.createElement('div')
    document.body.appendChild(parent)
    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc: 'hello',
        selection: EditorSelection.range(0, 5),
        extensions: [smartWrapSelectionExtension]
      })
    })

    expect(dispatchInput(view, '*')).toBe(true)
    expect(view.state.doc.toString()).toBe('*hello*')

    expect(dispatchInput(view, '*')).toBe(true)
    expect(view.state.doc.toString()).toBe('**hello**')

    expect(dispatchInput(view, '*')).toBe(true)
    expect(view.state.doc.toString()).toBe('***hello***')

    expect(dispatchInput(view, '*')).toBe(true)
    expect(view.state.doc.toString()).toBe('hello')

    view.destroy()
    parent.remove()
  })

  it('wraps == highlight with two = presses and unwraps on the third', () => {
    const parent = document.createElement('div')
    document.body.appendChild(parent)
    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc: 'note',
        selection: EditorSelection.range(0, 4),
        extensions: [smartWrapSelectionExtension]
      })
    })

    expect(dispatchInput(view, '=')).toBe(true)
    expect(view.state.doc.toString()).toBe('=note=')

    expect(dispatchInput(view, '=')).toBe(true)
    expect(view.state.doc.toString()).toBe('==note==')

    expect(dispatchInput(view, '=')).toBe(true)
    expect(view.state.doc.toString()).toBe('note')

    view.destroy()
    parent.remove()
  })

  it('wraps multi-line paragraphs per non-empty line on * without deleting them', () => {
    const parent = document.createElement('div')
    document.body.appendChild(parent)
    const doc = 'First paragraph\n\nSecond paragraph'
    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc,
        selection: EditorSelection.range(0, doc.length),
        extensions: [smartWrapSelectionExtension]
      })
    })

    expect(dispatchInput(view, '*')).toBe(true)
    expect(view.state.doc.toString()).toBe('*First paragraph*\n\n*Second paragraph*')

    expect(dispatchInput(view, '*')).toBe(true)
    expect(view.state.doc.toString()).toBe('**First paragraph**\n\n**Second paragraph**')

    view.destroy()
    parent.remove()
  })
})
