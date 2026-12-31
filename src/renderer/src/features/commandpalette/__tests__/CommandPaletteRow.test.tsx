import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import {
  CommandPaletteRow,
  HighlightText,
  renderCommandIcon
} from '../CommandPaletteRow'

describe('CommandPaletteRow module', () => {
  it('renders HighlightText with explicit fuzzy ranges', () => {
    const { container } = render(
      <HighlightText text="Knowledge Graph" ranges={[{ start: 0, end: 4 }]} />
    )
    const mark = container.querySelector('mark.palette-match')
    expect(mark?.textContent).toBe('Know')
  })

  it('returns plain text for empty highlight or Semantic Match', () => {
    const { container, rerender } = render(<HighlightText text="Hello World" highlight="" />)
    expect(container.querySelector('mark')).toBeNull()

    rerender(<HighlightText text="Semantic Match" highlight="sem" />)
    expect(container.querySelector('mark')).toBeNull()
  })

  it('resolves known and fallback command icons', () => {
    const { container: known } = render(<div>{renderCommandIcon('Terminal')}</div>)
    expect(known.querySelector('svg.action-icon')).not.toBeNull()

    const { container: fallback } = render(<div>{renderCommandIcon('NonExistentIcon')}</div>)
    expect(fallback.querySelector('svg.action-icon')).not.toBeNull()
  })

  it('renders a note row, dirty dot, and triggers select/hover callbacks', () => {
    const onSelectRow = vi.fn()
    const onHoverRow = vi.fn()
    const registerRowRef = vi.fn()
    const item = { id: 'note-1', title: 'Roadmap', folderId: 'work', language: 'markdown' }

    render(
      <CommandPaletteRow
        index={2}
        item={item}
        isSelected={true}
        query="Road"
        isDirty={true}
        settings={{} as any}
        onSelectRow={onSelectRow}
        onHoverRow={onHoverRow}
        registerRowRef={registerRowRef}
      />
    )

    const option = screen.getByRole('option')
    expect(option.getAttribute('aria-selected')).toBe('true')
    expect(option.className).toContain('active')
    expect(option.textContent).toContain('work/')
    expect(option.querySelector('.dirty-indicator')).not.toBeNull()

    fireEvent.click(option)
    expect(onSelectRow).toHaveBeenCalledWith(2, item)
    expect(registerRowRef).toHaveBeenCalledWith(2, option)
  })

  it('renders setting value badge and strips category prefix from setting title', () => {
    const item = {
      id: 'setting-wrap',
      title: 'Editor: Word Wrap',
      matchType: 'setting',
      settingDef: {
        id: 'wrap',
        key: 'wordWrap',
        title: 'Editor: Word Wrap',
        category: 'Editor',
        description: 'Wrap long lines',
        type: 'boolean',
        getValue: () => true,
        setValue: async () => {},
        formatValue: (v: boolean) => (v ? 'On' : 'Off')
      }
    }

    render(
      <CommandPaletteRow
        index={0}
        item={item as any}
        isSelected={false}
        query=""
        settings={{} as any}
        onSelectRow={vi.fn()}
        onHoverRow={vi.fn()}
        registerRowRef={vi.fn()}
      />
    )

    expect(screen.getByText('Word Wrap')).toBeTruthy()
    expect(screen.getByText('On')).toBeTruthy()
    expect(screen.getByText('Editor')).toBeTruthy()
  })
})
