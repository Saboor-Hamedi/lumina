import { describe, it, expect, vi, afterEach } from 'vitest'
import { EditorState } from '@codemirror/state'
import { EditorView, drawSelection } from '@codemirror/view'
import { preciseSelectionExtension } from '../../../../../src/renderer/src/core/editor/preciseSelection'

describe('preciseSelectionExtension', () => {
  let view: EditorView | null = null

  afterEach(() => {
    view?.destroy()
    view = null
    vi.restoreAllMocks()
  })

  it('mounts cm-lumina-selectionLayer and covers all 5 wrapped visual lines flush with zero gaps', async () => {
    const parent = document.createElement('div')
    document.body.appendChild(parent)

    const paragraph =
      'First visual line wraps cleanly onto second visual line then third fourth and fifth lines in the editor.'

    // Simulate realistic line-height leading gaps (8px between glyph rects) and subpixel left jitter
    const mockRects = [
      { left: 100, top: 20, right: 500, bottom: 38, width: 400, height: 18 },
      { left: 101.2, top: 46, right: 500, bottom: 64, width: 398.8, height: 18 },
      { left: 100.5, top: 72, right: 500, bottom: 90, width: 399.5, height: 18 },
      { left: 101.8, top: 98, right: 500, bottom: 116, width: 398.2, height: 18 },
      { left: 100.3, top: 124, right: 340, bottom: 142, width: 239.7, height: 18 }
    ] as unknown as DOMRectList

    const origCreateRange = document.createRange.bind(document)
    vi.spyOn(document, 'createRange').mockImplementation(() => {
      const range = origCreateRange()
      range.getClientRects = () => mockRects
      return range
    })

    view = new EditorView({
      parent,
      state: EditorState.create({
        doc: paragraph,
        selection: { anchor: 0, head: paragraph.length },
        extensions: [drawSelection(), preciseSelectionExtension]
      })
    })

    vi.spyOn(view.scrollDOM, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      top: 20,
      right: 520,
      bottom: 300,
      width: 420,
      height: 280,
      x: 100,
      y: 20,
      toJSON: () => ({})
    } as DOMRect)
    vi.spyOn(view.contentDOM, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      top: 20,
      right: 500,
      bottom: 142,
      width: 400,
      height: 122,
      x: 100,
      y: 20,
      toJSON: () => ({})
    } as DOMRect)

    // Trigger re-measure after bounding rects are stubbed and flush CM6's RAF measure queue
    view.dispatch({ selection: { anchor: 0, head: paragraph.length } })
    view.requestMeasure()
    await new Promise((resolve) => setTimeout(resolve, 60))

    const layer = view.dom.querySelector('.cm-lumina-selectionLayer') as HTMLElement | null
    expect(layer).toBeInTheDocument()

    const boxes = Array.from(layer?.querySelectorAll('.cm-selectionBackground') || []) as HTMLElement[]
    expect(boxes.length).toBe(5)
    // Every visual line (including lines 3, 4, 5) starts flush at 0px left and meets the next line with zero gap
    for (let i = 0; i < boxes.length; i++) {
      expect(parseFloat(boxes[i].style.left)).toBe(0)
      if (i > 0) {
        const prevBottom = parseFloat(boxes[i - 1].style.top) + parseFloat(boxes[i - 1].style.height)
        const curTop = parseFloat(boxes[i].style.top)
        expect(prevBottom).toBe(curTop)
      }
    }

    parent.remove()
  })

  it('stitches heading and paragraph selection flush with zero vertical gap', async () => {
    const parent = document.createElement('div')
    document.body.appendChild(parent)

    const doc = '# Heading Title\nParagraph line directly beneath the heading.'

    let callIdx = 0
    const rectsPerCall = [
      [{ left: 100, top: 20, right: 280, bottom: 52, width: 180, height: 32 }],
      [{ left: 100, top: 68, right: 420, bottom: 86, width: 320, height: 18 }]
    ]

    const origCreateRange = document.createRange.bind(document)
    vi.spyOn(document, 'createRange').mockImplementation(() => {
      const range = origCreateRange()
      range.getClientRects = () => {
        const result = rectsPerCall[callIdx % rectsPerCall.length]
        callIdx += 1
        return result as unknown as DOMRectList
      }
      return range
    })

    view = new EditorView({
      parent,
      state: EditorState.create({
        doc,
        selection: { anchor: 0, head: doc.length },
        extensions: [drawSelection(), preciseSelectionExtension]
      })
    })

    vi.spyOn(view.scrollDOM, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      top: 20,
      right: 520,
      bottom: 300,
      width: 420,
      height: 280,
      x: 100,
      y: 20,
      toJSON: () => ({})
    } as DOMRect)
    vi.spyOn(view.contentDOM, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      top: 20,
      right: 500,
      bottom: 120,
      width: 400,
      height: 100,
      x: 100,
      y: 20,
      toJSON: () => ({})
    } as DOMRect)

    callIdx = 0
    view.dispatch({ selection: { anchor: 0, head: doc.length } })
    view.requestMeasure()
    await new Promise((resolve) => setTimeout(resolve, 60))

    const layer = view.dom.querySelector('.cm-lumina-selectionLayer') as HTMLElement | null
    const boxes = Array.from(layer?.querySelectorAll('.cm-selectionBackground') || []) as HTMLElement[]
    expect(boxes.length).toBe(2)

    const headingBottom = parseFloat(boxes[0].style.top) + parseFloat(boxes[0].style.height)
    const paraTop = parseFloat(boxes[1].style.top)
    expect(headingBottom).toBe(paraTop)
    expect(parseFloat(boxes[0].style.left)).toBe(0)
    expect(parseFloat(boxes[1].style.left)).toBe(0)

    parent.remove()
  })

  it('highlights only the selected visual row when selecting part of a soft-wrapped single line', async () => {
    const parent = document.createElement('div')
    document.body.appendChild(parent)

    const paragraph =
      'First visual line of a wrapped paragraph that continues onto a second visual line.'

    let activeRects = [
      { left: 100, top: 23, right: 320, bottom: 41, width: 220, height: 18 }
    ] as unknown as DOMRectList

    const origCreateRange = document.createRange.bind(document)
    vi.spyOn(document, 'createRange').mockImplementation(() => {
      const range = origCreateRange()
      range.getClientRects = () => activeRects
      return range
    })

    view = new EditorView({
      parent,
      state: EditorState.create({
        doc: paragraph,
        selection: { anchor: 0, head: 20 },
        extensions: [drawSelection(), preciseSelectionExtension]
      })
    })

    vi.spyOn(view.scrollDOM, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      top: 20,
      right: 520,
      bottom: 300,
      width: 420,
      height: 280,
      x: 100,
      y: 20,
      toJSON: () => ({})
    } as DOMRect)
    vi.spyOn(view.contentDOM, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      top: 20,
      right: 500,
      bottom: 68,
      width: 400,
      height: 48,
      x: 100,
      y: 20,
      toJSON: () => ({})
    } as DOMRect)

    // Stub the .cm-line element rect as a 2-row wrapped line (48px tall: row 1 = 20..44, row 2 = 44..68)
    const lineEl = view.contentDOM.querySelector('.cm-line') as HTMLElement
    vi.spyOn(lineEl, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      top: 20,
      right: 500,
      bottom: 68,
      width: 400,
      height: 48,
      x: 100,
      y: 20,
      toJSON: () => ({})
    } as DOMRect)

    // 1. Selecting only wrapped row 1 must NOT stretch down into row 2
    view.dispatch({ selection: { anchor: 0, head: 20 } })
    view.requestMeasure()
    await new Promise((resolve) => setTimeout(resolve, 60))

    const layer = view.dom.querySelector('.cm-lumina-selectionLayer') as HTMLElement | null
    let boxes = Array.from(layer?.querySelectorAll('.cm-selectionBackground') || []) as HTMLElement[]
    expect(boxes.length).toBe(1)
    expect(parseFloat(boxes[0].style.top)).toBe(0)
    expect(parseFloat(boxes[0].style.height)).toBeLessThanOrEqual(26)

    // 2. Selecting only wrapped row 2 must NOT stretch up into row 1
    activeRects = [
      { left: 100, top: 47, right: 280, bottom: 65, width: 180, height: 18 }
    ] as unknown as DOMRectList
    view.dispatch({ selection: { anchor: 45, head: 70 } })
    view.requestMeasure()
    await new Promise((resolve) => setTimeout(resolve, 60))

    boxes = Array.from(layer?.querySelectorAll('.cm-selectionBackground') || []) as HTMLElement[]
    expect(boxes.length).toBe(1)
    expect(parseFloat(boxes[0].style.top)).toBeGreaterThanOrEqual(22)
    expect(parseFloat(boxes[0].style.height)).toBeLessThanOrEqual(26)

    parent.remove()
  })
})
