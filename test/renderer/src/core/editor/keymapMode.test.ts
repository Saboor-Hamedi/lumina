import { describe, it, expect, vi } from 'vitest'
import { Compartment } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import {
  DEFAULT_KEYMAP_MODE,
  createKeymapModeCompartment,
  resolveKeymapModeExtension,
  reconfigureKeymapMode,
  type EditorKeymapMode
} from '../../../../../src/renderer/src/core/editor/keymapMode'

describe('keymapMode', () => {
  it('defaults to the "default" keymap mode', () => {
    expect(DEFAULT_KEYMAP_MODE).toBe('default')
  })

  it('creates a fresh Compartment per call', () => {
    const first = createKeymapModeCompartment()
    const second = createKeymapModeCompartment()
    expect(first).toBeInstanceOf(Compartment)
    expect(second).toBeInstanceOf(Compartment)
    expect(first).not.toBe(second)
  })

  it('resolves both modes (and the implicit default) to an empty extension for now', () => {
    expect(resolveKeymapModeExtension()).toEqual([])
    expect(resolveKeymapModeExtension('default')).toEqual([])
    expect(resolveKeymapModeExtension('vim')).toEqual([])
  })

  it('reconfigureKeymapMode is a no-op for missing or destroyed views', () => {
    const compartment = createKeymapModeCompartment()
    expect(() => reconfigureKeymapMode(null, compartment, 'default')).not.toThrow()
    expect(() => reconfigureKeymapMode(undefined, compartment, 'vim')).not.toThrow()

    const dispatch = vi.fn()
    const destroyed = { isDestroyed: true, dispatch } as unknown as EditorView
    reconfigureKeymapMode(destroyed, compartment, 'default')
    expect(dispatch).not.toHaveBeenCalled()
  })

  it('dispatches a compartment reconfiguration to a live view', () => {
    const compartment = createKeymapModeCompartment()
    const dispatch = vi.fn()
    const view = { dispatch } as unknown as EditorView

    const modes: EditorKeymapMode[] = ['default', 'vim']
    for (const mode of modes) {
      dispatch.mockClear()
      reconfigureKeymapMode(view, compartment, mode)
      expect(dispatch).toHaveBeenCalledTimes(1)
      const spec = dispatch.mock.calls[0][0] as {
        effects: { value: { compartment: Compartment; extension: unknown } }
      }
      // compartment.reconfigure returns a single StateEffect whose value
      // carries the target compartment and the resolved extension
      expect(spec.effects.value.compartment).toBe(compartment)
      expect(spec.effects.value.extension).toEqual([])
    }
  })
})
