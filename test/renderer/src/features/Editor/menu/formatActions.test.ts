import { describe, it, expect, vi } from 'vitest'
import { EditorState } from '@codemirror/state'
import { toggleMark, clearFormatting } from '../../../../../../src/renderer/src/features/Editor/menu/formatActions'

function createMockView(doc: string, from: number, to: number = from) {
  let state = EditorState.create({
    doc,
    selection: { anchor: from, head: to }
  })
  const view: any = {
    get state() {
      return state
    },
    dispatch(spec: any) {
      state = state.update(spec).state
    },
    focus: vi.fn()
  }
  return view
}

describe('Editor Format menu actions (formatActions.ts)', () => {
  it('toggles Bold, Italic, Strikethrough, Highlight, Inline Code, Inline Math, and Comment', () => {
    const cases: Array<[string, string]> = [
      ['**', '**hello**'],
      ['*', '*hello*'],
      ['~~', '~~hello~~'],
      ['==', '==hello=='],
      ['`', '`hello`'],
      ['$', '$hello$'],
      ['%%', '%%hello%%']
    ]

    for (const [marker, expected] of cases) {
      const view = createMockView('hello world', 0, 5)
      toggleMark(view, marker)
      expect(view.state.doc.toString()).toBe(`${expected} world`)
      // Toggling a second time cleanly unwraps back to plain text
      toggleMark(view, marker)
      expect(view.state.doc.toString()).toBe('hello world')
    }
  })

  it('combines Bold and Italic without colliding (**bold** + Italic -> ***bold***)', () => {
    const view = createMockView('**bold**', 2, 6)
    toggleMark(view, '*')
    expect(view.state.doc.toString()).toBe('***bold***')
    toggleMark(view, '*')
    expect(view.state.doc.toString()).toBe('**bold**')
  })

  it('wraps each non-empty line independently on multi-line inline formatting', () => {
    const view = createMockView('first line\nsecond line', 0, 22)
    toggleMark(view, '==')
    expect(view.state.doc.toString()).toBe('==first line==\n==second line==')
    toggleMark(view, '==')
    expect(view.state.doc.toString()).toBe('first line\nsecond line')
  })

  it('formats the word under the cursor when selection is empty', () => {
    const view = createMockView('important note', 3, 3)
    toggleMark(view, '==')
    expect(view.state.doc.toString()).toBe('==important== note')
  })

  it('clears inner and surrounding formatting including Highlight and Comment without breaking snake_case', () => {
    const view1 = createMockView('==highlighted==', 2, 13)
    clearFormatting(view1)
    expect(view1.state.doc.toString()).toBe('highlighted')

    const view2 = createMockView('**bold** ~~strike~~ ==hi== %%note%% my_var', 0, 42)
    clearFormatting(view2)
    expect(view2.state.doc.toString()).toBe('bold strike hi note my_var')
  })
})
