import { describe, it, expect, vi, afterEach } from 'vitest'
import type { EditorView } from '@codemirror/view'
import { startPointerDragSelection } from '../../../../../src/renderer/src/core/editor/pointerDragSelection'

interface FakeView {
  posAtCoords: ReturnType<typeof vi.fn>
  dispatch: ReturnType<typeof vi.fn>
  state: { selection: { main: { anchor: number; head: number } } }
  isDestroyed?: boolean
}

function fakeView(overrides: Partial<FakeView> = {}): FakeView {
  return {
    posAtCoords: vi.fn(() => 5),
    dispatch: vi.fn(),
    state: { selection: { main: { anchor: 1, head: 2 } } },
    ...overrides
  }
}

const asView = (v: unknown): EditorView => v as EditorView
const move = (buttons = 1, x = 10, y = 20) =>
  window.dispatchEvent(new MouseEvent('mousemove', { buttons, clientX: x, clientY: y }))

afterEach(() => {
  // end any drag still listening so listeners don't leak across tests
  window.dispatchEvent(new MouseEvent('mouseup'))
  vi.restoreAllMocks()
})

describe('startPointerDragSelection', () => {
  it('does nothing when the view has no posAtCoords', () => {
    const addSpy = vi.spyOn(window, 'addEventListener')
    startPointerDragSelection(asView({}), 0)
    expect(addSpy).not.toHaveBeenCalledWith('mousemove', expect.anything())
  })

  it('extends the selection to the pointer position on mousemove', () => {
    const view = fakeView()
    const dispatch = vi.fn()
    startPointerDragSelection(asView(view), 1, { dispatch })

    move()
    expect(view.posAtCoords).toHaveBeenCalledWith({ x: 10, y: 20 }, false)
    expect(dispatch).toHaveBeenCalledWith(view, {
      selection: { anchor: 1, head: 5 },
      scrollIntoView: true,
      userEvent: 'select.pointer'
    })
  })

  it('uses view.dispatch by default', () => {
    const view = fakeView()
    startPointerDragSelection(asView(view), 1)
    move()
    expect(view.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ selection: { anchor: 1, head: 5 } })
    )
  })

  it('skips dispatch when the head has not changed', () => {
    const view = fakeView({ posAtCoords: vi.fn(() => 2) })
    const dispatch = vi.fn()
    startPointerDragSelection(asView(view), 1, { dispatch })
    move()
    expect(dispatch).not.toHaveBeenCalled()
  })

  it('ignores moves that resolve to no position', () => {
    const view = fakeView({ posAtCoords: vi.fn(() => null) })
    const dispatch = vi.fn()
    startPointerDragSelection(asView(view), 1, { dispatch })
    move()
    expect(dispatch).not.toHaveBeenCalled()
  })

  it('cleans up on mouseup so later moves are ignored', () => {
    const view = fakeView()
    const dispatch = vi.fn()
    startPointerDragSelection(asView(view), 1, { dispatch })
    window.dispatchEvent(new MouseEvent('mouseup'))
    move()
    expect(dispatch).not.toHaveBeenCalled()
  })

  it('cleans up when the primary button is released mid-drag', () => {
    const view = fakeView()
    const dispatch = vi.fn()
    startPointerDragSelection(asView(view), 1, { dispatch })
    move(0)
    expect(dispatch).not.toHaveBeenCalled()
    move(1)
    expect(dispatch).not.toHaveBeenCalled()
  })

  it('cleans up when the view is destroyed', () => {
    const view = fakeView()
    const dispatch = vi.fn()
    startPointerDragSelection(asView(view), 1, { dispatch })
    view.isDestroyed = true
    move()
    expect(dispatch).not.toHaveBeenCalled()
  })

  it('cleans up when posAtCoords throws', () => {
    const view = fakeView({
      posAtCoords: vi.fn(() => {
        throw new Error('no coords')
      })
    })
    const dispatch = vi.fn()
    const removeSpy = vi.spyOn(window, 'removeEventListener')
    startPointerDragSelection(asView(view), 1, { dispatch })
    move()
    expect(dispatch).not.toHaveBeenCalled()
    expect(removeSpy).toHaveBeenCalledWith('mousemove', expect.any(Function))
  })
})
