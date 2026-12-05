import { describe, it, expect, vi } from 'vitest'
import { EditorState as CmEditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import {
  handleCodeFenceEnter,
  handleListEnter,
  isListLine,
  toggleTaskMark,
  handleTaskEnter,
  getQuoteDepth,
  quotePrefix,
  toggleQuoteMark,
  handleQuoteEnter,
  insertCallout,
  CALLOUT_TYPES,
  handleArrowUp,
  handleArrowDown,
  getReplacedBlock,
  EditorState,
  EditorEvent,
  EditorExtensions
} from '../../../../../src/renderer/src/core/editor'

describe('core/editor hooks and helpers', () => {
  describe('ArrowNavigation', () => {
    it('handles null / undefined view safely in handleArrowUp and handleArrowDown', () => {
      expect(handleArrowUp(null)).toBe(false)
      expect(handleArrowUp(undefined)).toBe(false)
      expect(handleArrowDown(null)).toBe(false)
      expect(handleArrowDown(undefined)).toBe(false)
    })

    it('safely evaluates getReplacedBlock with invalid inputs', () => {
      expect(getReplacedBlock(null, 0)).toBeNull()
      expect(getReplacedBlock(undefined, 10)).toBeNull()
      expect(getReplacedBlock({} as any, -1)).toBeNull()
    })

    it('steps up line-by-line instead of jumping to top (pos 0) when moving up from the end', () => {
      const parent = document.createElement('div')
      document.body.appendChild(parent)
      const doc = [
        '# Top Heading',
        'Intro paragraph',
        'Section two',
        'Middle line',
        'Last line at bottom'
      ].join('\n')

      const view = new EditorView({
        parent,
        state: CmEditorState.create({
          doc,
          selection: { anchor: doc.length }
        })
      })

      // Even if CM6 moveVertically fails in jsdom / near block widgets, ArrowUp must step
      // to line 4 ("Middle line"), NEVER jump to pos 0 ("# Top Heading").
      const moved = handleArrowUp(view)
      expect(moved).toBe(true)
      const landedLine = view.state.doc.lineAt(view.state.selection.main.head)
      expect(landedLine.number).toBe(4)
      expect(landedLine.text).toBe('Middle line')

      // Pressing ArrowUp again steps to line 3 ("Section two"), line by line
      handleArrowUp(view)
      expect(view.state.doc.lineAt(view.state.selection.main.head).number).toBe(3)

      view.destroy()
      parent.remove()
    })

    it('steps cleanly above a replaced block widget (navlink card) without jumping to top', () => {
      const parent = document.createElement('div')
      document.body.appendChild(parent)
      const doc = [
        '# Top Heading',
        'Above navlinks',
        'https://example.com/one',
        'https://example.com/two',
        'Bottom text'
      ].join('\n')

      const view = new EditorView({
        parent,
        state: CmEditorState.create({
          doc,
          selection: { anchor: doc.length }
        })
      })

      const line3 = view.state.doc.line(3)
      const line4 = view.state.doc.line(4)
      // Simulate lines 3 and 4 being replaced by block link widgets
      vi.spyOn(view, 'lineBlockAt').mockImplementation((pos: number) => {
        if (pos >= line3.from && pos <= line3.to) {
          return { from: line3.from, to: line3.to, widget: {} } as any
        }
        if (pos >= line4.from && pos <= line4.to) {
          return { from: line4.from, to: line4.to, widget: {} } as any
        }
        const ln = view.state.doc.lineAt(pos)
        return { from: ln.from, to: ln.to, widget: null } as any
      })

      handleArrowUp(view)
      const landedLine = view.state.doc.lineAt(view.state.selection.main.head)
      // Must land cleanly on line 2 ("Above navlinks"), NOT line 1 ("# Top Heading" / pos 0)
      expect(landedLine.number).toBe(2)
      expect(landedLine.text).toBe('Above navlinks')

      view.destroy()
      parent.remove()
    })
  })

  describe('Direct Export Checks', () => {
    it('exports EditorState function', () => {
      expect(typeof EditorState).toBe('function')
    })

    it('exports EditorEvent function', () => {
      expect(typeof EditorEvent).toBe('function')
    })

    it('exports EditorExtensions function', () => {
      expect(typeof EditorExtensions).toBe('function')
    })
  })

  describe('useList', () => {
    it('identifies list lines properly', () => {
      expect(isListLine('- [ ] Task')).toBe(true)
      expect(isListLine('* Bullet')).toBe(true)
      expect(isListLine('1. Numbered')).toBe(true)
      expect(isListLine('a) Lettered')).toBe(true)
      expect(isListLine('Normal paragraph')).toBe(false)
    })

    it('safely handles null/undefined in handleListEnter', () => {
      expect(handleListEnter(null as any)).toBe(false)
      expect(handleListEnter({} as any)).toBe(false)
    })
  })

  describe('useQuote', () => {
    it('calculates quote depth properly', () => {
      expect(getQuoteDepth('> quote')).toBe(1)
      expect(getQuoteDepth('>> nested')).toBe(2)
      expect(getQuoteDepth('> > nested spaced')).toBe(2)
      expect(getQuoteDepth('no quote')).toBe(0)
    })

    it('formats quotePrefix correctly', () => {
      expect(quotePrefix(0)).toBe('')
      expect(quotePrefix(1)).toBe('> ')
      expect(quotePrefix(2)).toBe('>> ')
    })

    it('safely handles invalid views', () => {
      expect(toggleQuoteMark(null as any)).toBe(false)
      expect(handleQuoteEnter(null as any)).toBe(false)
    })
  })

  describe('useCodeFence', () => {
    it('safely handles invalid views in handleCodeFenceEnter', () => {
      expect(handleCodeFenceEnter(null as any)).toBe(false)
      expect(handleCodeFenceEnter({} as any)).toBe(false)
    })
  })

  describe('useMark', () => {
    it('safely handles invalid views in toggleTaskMark and handleTaskEnter', () => {
      expect(toggleTaskMark(null as any)).toBe(false)
      expect(handleTaskEnter(null as any)).toBe(false)
    })
  })

  describe('useCallout', () => {
    it('has standard callout types with valid labels and colors', () => {
      expect(CALLOUT_TYPES.note).toBeDefined()
      expect(CALLOUT_TYPES.warning).toBeDefined()
      expect(CALLOUT_TYPES.tip).toBeDefined()
      expect(CALLOUT_TYPES.danger).toBeDefined()
      expect(CALLOUT_TYPES.note.label).toBe('Note')
    })

    it('safely handles null view in insertCallout', () => {
      expect(insertCallout(null)).toBe(false)
      expect(insertCallout(undefined)).toBe(false)
    })
  })
})
