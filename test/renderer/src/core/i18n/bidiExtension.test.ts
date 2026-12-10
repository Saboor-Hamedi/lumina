import { describe, it, expect, afterEach } from 'vitest'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { bidiExtension } from '../../../../../src/renderer/src/core/i18n/bidiExtension'

const hosts: HTMLElement[] = []
const views: EditorView[] = []

function createView(doc: string): EditorView {
  const host = document.createElement('div')
  document.body.append(host)
  hosts.push(host)
  const view = new EditorView({
    state: EditorState.create({ doc, extensions: [bidiExtension] }),
    parent: host
  })
  views.push(view)
  return view
}

afterEach(() => {
  for (const view of views.splice(0)) view.destroy()
  for (const host of hosts.splice(0)) host.remove()
})

describe('bidiExtension', () => {
  it('is a usable CodeMirror extension', () => {
    expect(bidiExtension).toBeTruthy()
    const view = createView('hello')
    expect(view.dom).toBeTruthy()
  })

  it('assigns dir=ltr to Latin lines and dir=rtl to Arabic-script lines', () => {
    const view = createView('hello world\n\u0645\u0631\u062D\u0628\u0627')
    const ltr = view.dom.querySelector('.cm-ltr-line')
    const rtl = view.dom.querySelector('.cm-rtl-line')
    expect(ltr?.getAttribute('dir')).toBe('ltr')
    expect(rtl?.getAttribute('dir')).toBe('rtl')
  })

  it('leaves weak lines (digits/punctuation/blank) undecorated', () => {
    const view = createView('hello\n12345\n\n\u0645\u0631\u062D\u0628\u0627')
    const decorated = view.dom.querySelectorAll('[dir]')
    // only the two strong lines get a dir decoration
    expect(decorated).toHaveLength(2)
  })

  it('does not crash on an empty document', () => {
    const view = createView('')
    expect(view.dom.querySelectorAll('[dir]')).toHaveLength(0)
  })
})
