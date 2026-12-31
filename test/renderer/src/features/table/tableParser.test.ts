import { describe, it, expect } from 'vitest'
import {
  parseCellInline,
  matchCellMarkAt,
  type TableInlineToken
} from '../../../../../src/renderer/src/features/table/data/tableParser'

const types = (tokens: TableInlineToken[]): string[] => tokens.map((t) => t.type)

describe('parseCellInline', () => {
  it('returns a single text token for plain text and [] for empty input', () => {
    expect(parseCellInline('hello world')).toEqual([{ type: 'text', text: 'hello world' }])
    expect(parseCellInline('')).toEqual([])
  })

  it('parses **bold** and __bold__ as strong tokens with delimiters', () => {
    expect(parseCellInline('a **bold** b')).toEqual([
      { type: 'text', text: 'a ' },
      { type: 'strong', delim: '**', children: [{ type: 'text', text: 'bold' }] },
      { type: 'text', text: ' b' }
    ])
    expect(parseCellInline('__bold__')).toEqual([
      { type: 'strong', delim: '__', children: [{ type: 'text', text: 'bold' }] }
    ])
  })

  it('parses *italic* and _italic_ as em tokens', () => {
    expect(types(parseCellInline('*em*'))).toEqual(['em'])
    expect(parseCellInline('_em_')).toEqual([
      { type: 'em', delim: '_', children: [{ type: 'text', text: 'em' }] }
    ])
  })

  it('does not treat intra-word underscores as emphasis (snake_case)', () => {
    expect(parseCellInline('snake_case_name')).toEqual([
      { type: 'text', text: 'snake_case_name' }
    ])
  })

  it('parses inline code, strikethrough and ==highlight==', () => {
    expect(parseCellInline('run `npm test` now')).toEqual([
      { type: 'text', text: 'run ' },
      { type: 'code', text: 'npm test' },
      { type: 'text', text: ' now' }
    ])
    expect(types(parseCellInline('~~gone~~'))).toEqual(['strike'])
    expect(parseCellInline('==hot==')).toEqual([
      { type: 'highlight', delim: '==', children: [{ type: 'text', text: 'hot' }] }
    ])
  })

  it('parses wikilinks, keeping the full target as url and parsing children', () => {
    expect(parseCellInline('see [[My Note|Alias]]')).toEqual([
      { type: 'text', text: 'see ' },
      {
        type: 'wikilink',
        textChildren: [{ type: 'text', text: 'My Note|Alias' }],
        url: 'My Note|Alias'
      }
    ])
    const nested = parseCellInline('[[**Bold** Note]]')
    expect(nested[0].type).toBe('wikilink')
    if (nested[0].type === 'wikilink') {
      expect(nested[0].textChildren.map((t) => t.type)).toEqual(['strong', 'text'])
    }
  })

  it('parses links and images (image wins over link at the same position)', () => {
    expect(parseCellInline('[docs](https://example.dev)')).toEqual([
      {
        type: 'link',
        textChildren: [{ type: 'text', text: 'docs' }],
        url: 'https://example.dev'
      }
    ])
    expect(parseCellInline('![alt text](img.png)')).toEqual([
      { type: 'image', alt: 'alt text', url: 'img.png', raw: '![alt text](img.png)' }
    ])
  })

  it('parses #tags and @mentions only at word boundaries', () => {
    expect(types(parseCellInline('work on #deep-work today'))).toEqual(['text', 'tag', 'text'])
    expect(parseCellInline('#topic')).toEqual([{ type: 'tag', text: 'topic' }])
    expect(types(parseCellInline('ping @sam please'))).toEqual(['text', 'mention', 'text'])
    // mid-word # and @ are literal text
    expect(parseCellInline('a#b c@d')).toEqual([{ type: 'text', text: 'a#b c@d' }])
  })

  it('honours backslash escapes so escaped marks stay literal', () => {
    expect(parseCellInline('\\*not em\\*')).toEqual([{ type: 'text', text: '*not em*' }])
    expect(parseCellInline('a \\# b')).toEqual([{ type: 'text', text: 'a # b' }])
  })

  it('consumes nested emphasis inside strong text', () => {
    const tokens = parseCellInline('**bold *em* end**')
    expect(tokens).toHaveLength(1)
    const strong = tokens[0]
    expect(strong.type).toBe('strong')
    if (strong.type === 'strong') {
      expect(strong.children.map((t) => t.type)).toEqual(['text', 'em', 'text'])
    }
  })

  it('leaves unclosed marks as literal text', () => {
    expect(parseCellInline('**bold')).toEqual([{ type: 'text', text: '**bold' }])
    expect(parseCellInline('`code')).toEqual([{ type: 'text', text: '`code' }])
    expect(parseCellInline('[[unclosed')).toEqual([{ type: 'text', text: '[[unclosed' }])
  })
})

describe('matchCellMarkAt', () => {
  it('returns token + end offset at a mark start', () => {
    const m = matchCellMarkAt('**b** rest', 0)
    expect(m?.token.type).toBe('strong')
    expect(m?.end).toBe(5)
  })

  it('returns null at plain text positions', () => {
    expect(matchCellMarkAt('plain', 0)).toBeNull()
    expect(matchCellMarkAt('plain', 2)).toBeNull()
  })

  it('returns null for a mid-word #tag position', () => {
    expect(matchCellMarkAt('a#b', 1)).toBeNull()
  })

  it('matches a tag at the start of input', () => {
    const m = matchCellMarkAt('#tag rest', 0)
    expect(m?.token).toEqual({ type: 'tag', text: 'tag' })
    expect(m?.end).toBe(4)
  })
})
