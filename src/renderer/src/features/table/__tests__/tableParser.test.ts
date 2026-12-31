import { describe, it, expect } from 'vitest'
import { parseCellInline } from '../data/tableParser'

describe('tableParser', () => {
  it('parses bold, italic, code, strikethrough, and highlight tokens', () => {
    const tokens = parseCellInline('**bold** *em* `code` ~~del~~ ==mark==')
    expect(tokens.map((t) => t.type)).toEqual([
      'strong',
      'text',
      'em',
      'text',
      'code',
      'text',
      'strike',
      'text',
      'highlight'
    ])
  })

  it('does not treat underscores inside snake_case words as italic', () => {
    const tokens = parseCellInline('my_var_name')
    expect(tokens).toEqual([{ type: 'text', text: 'my_var_name' }])
  })

  it('parses wikilinks, links, images, tags, and mentions', () => {
    const tokens = parseCellInline('[[Note]] [Docs](https://example.com) ![img](a.png) #tag @alice')
    expect(tokens.map((t) => t.type)).toEqual([
      'wikilink',
      'text',
      'link',
      'text',
      'image',
      'text',
      'tag',
      'text',
      'mention'
    ])
  })

  it('respects backslash escapes as literal text', () => {
    const tokens = parseCellInline('\\*not italic\\*')
    expect(tokens).toEqual([{ type: 'text', text: '*not italic*' }])
  })
})
