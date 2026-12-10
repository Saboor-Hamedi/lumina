import { describe, it, expect, vi } from 'vitest'
import type { EditorView } from '@codemirror/view'
import {
  isComposing,
  shouldTriggerWikilinkCompletion,
  guardKeyBindingFromIme,
  attachImeCompositionTracking
} from '../../../../../src/renderer/src/core/i18n/wikilinkImeGuard'

const viewWith = (partial: Record<string, unknown>): EditorView =>
  partial as unknown as EditorView

describe('isComposing', () => {
  it('reflects the native `composing` flag when present', () => {
    expect(isComposing(viewWith({ composing: true, dom: document.createElement('div') }))).toBe(true)
    expect(isComposing(viewWith({ composing: false, dom: document.createElement('div') }))).toBe(false)
  })

  it('falls back to the data-ime-composing attribute when `composing` is absent', () => {
    const dom = document.createElement('div')
    const view = viewWith({ dom })
    expect(isComposing(view)).toBe(false)
    dom.setAttribute('data-ime-composing', 'true')
    expect(isComposing(view)).toBe(true)
    dom.setAttribute('data-ime-composing', 'false')
    expect(isComposing(view)).toBe(false)
  })

  it('shouldTriggerWikilinkCompletion is the negation of isComposing', () => {
    expect(shouldTriggerWikilinkCompletion(viewWith({ composing: false }))).toBe(true)
    expect(shouldTriggerWikilinkCompletion(viewWith({ composing: true }))).toBe(false)
  })
})

describe('guardKeyBindingFromIme', () => {
  it('returns the binding unchanged when it has no run handler', () => {
    const binding = { key: 'Enter' } as never
    expect(guardKeyBindingFromIme(binding)).toBe(binding)
  })

  it('blocks the handler while composing and reports the key unconsumed', () => {
    const run = vi.fn(() => true)
    const guarded = guardKeyBindingFromIme({ key: 'Enter', run } as never)
    const result = guarded.run!(viewWith({ composing: true }) as never)
    expect(result).toBe(false)
    expect(run).not.toHaveBeenCalled()
  })

  it('delegates to the original handler when not composing', () => {
    const run = vi.fn(() => true)
    const guarded = guardKeyBindingFromIme({ key: 'Enter', run } as never)
    const view = viewWith({ composing: false })
    expect(guarded.run!(view as never)).toBe(true)
    expect(run).toHaveBeenCalledWith(view)
  })

  it('preserves the other binding properties', () => {
    const preventDefault = true
    const guarded = guardKeyBindingFromIme({ key: 'Escape', run: () => true, preventDefault } as never)
    expect(guarded.key).toBe('Escape')
    expect(guarded.preventDefault).toBe(preventDefault)
  })
})

describe('attachImeCompositionTracking', () => {
  it('mirrors compositionstart/end into the data attribute and cleans up', () => {
    const dom = document.createElement('div')
    const view = viewWith({ dom })
    const detach = attachImeCompositionTracking(view)

    dom.dispatchEvent(new Event('compositionstart'))
    expect(dom.getAttribute('data-ime-composing')).toBe('true')

    dom.dispatchEvent(new Event('compositionend'))
    expect(dom.getAttribute('data-ime-composing')).toBe('false')

    detach()
    dom.dispatchEvent(new Event('compositionstart'))
    expect(dom.getAttribute('data-ime-composing')).toBe('false')
  })
})
