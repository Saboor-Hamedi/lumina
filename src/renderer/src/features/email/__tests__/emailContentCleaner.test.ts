import { describe, it, expect } from 'vitest'
import {
  cleanEmailMarkdown,
  cleanEmailText,
  sanitizeRichEmailHtml
} from '../services/emailContentCleaner'

describe('emailContentCleaner', () => {
  describe('sanitizeRichEmailHtml', () => {
    it('returns empty string for empty input', () => {
      expect(sanitizeRichEmailHtml('')).toBe('')
    })

    it('drops script, style, iframe, object, embed, form, svg, and math subtrees', () => {
      const dirty = [
        '<p>Hello</p>',
        '<script>alert(1)</script>',
        '<style>body{display:none}</style>',
        '<iframe src="https://evil.example"></iframe>',
        '<object data="evil.swf"></object>',
        '<embed src="evil.swf">',
        '<form action="https://evil.example"><input name="pw"><button>Go</button></form>',
        '<svg><script>alert(2)</script></svg>',
        '<math><mtext>xss</mtext></math>',
        '<p>World</p>'
      ].join('')

      const out = sanitizeRichEmailHtml(dirty)
      expect(out).toContain('<p>Hello</p>')
      expect(out).toContain('<p>World</p>')
      expect(out).not.toMatch(/<script|<style|<iframe|<object|<embed|<form|<input|<button|<svg|<math/i)
      expect(out).not.toContain('alert(')
    })

    it('strips event handlers, style, id, class, srcset, xlink:href, and formaction attributes', () => {
      const dirty =
        '<div id="wrap" class="card" style="background:url(javascript:alert(1))" onclick="alert(1)"><a href="https://example.com" onmouseenter="alert(2)" xlink:href="javascript:alert(3)" formaction="https://evil.test">Click</a></div>'
      const out = sanitizeRichEmailHtml(dirty)

      expect(out).toContain('href="https://example.com/"')
      expect(out).toContain('rel="noopener noreferrer"')
      expect(out).toContain('target="_blank"')
      expect(out).not.toMatch(/onclick|onmouseenter|xlink:href|formaction|style=|id=|class=/i)
    })

    it('blocks javascript:, vbscript:, and obfuscated data: URLs on links and images', () => {
      const dirty = [
        '<a href="javascript:alert(1)">Bad JS</a>',
        '<a href="  java\tscript:alert(2)">Obfuscated</a>',
        '<a href="data:text/html,<script>alert(3)</script>">Bad Data</a>',
        '<a href="mailto:user@example.com">Mail</a>',
        '<a href="#section-1">Jump</a>',
        '<img src="javascript:alert(4)" alt="bad">',
        '<img src="data:image/svg+xml;base64,PHN2Zz4=" alt="svg-xss">',
        '<img src="https://example.com/photo.png" alt="ok">',
        '<img src="cid:inline-logo" alt="cid">',
        '<img src="data:image/png;base64,iVBORw0KGgo=" alt="png">'
      ].join('')

      const out = sanitizeRichEmailHtml(dirty)
      expect(out).not.toMatch(/javascript:|vbscript:|data:text\/html|data:image\/svg\+xml/i)
      expect(out).toContain('href="mailto:user@example.com"')
      expect(out).toContain('href="#section-1"')
      expect(out).toContain('src="https://example.com/photo.png"')
      expect(out).toContain('src="cid:inline-logo"')
      expect(out).toContain('src="data:image/png;base64,iVBORw0KGgo="')
      expect(out).toContain('loading="lazy"')
      expect(out).toContain('decoding="async"')
    })

    it('removes hidden elements, preheaders, tracking pixels, and HTML comments', () => {
      const dirty = [
        '<!-- secret tracking comment -->',
        '<div hidden>Hidden</div>',
        '<div class="preheader">Preview text</div>',
        '<div style="display: none">Invisible</div>',
        '<img src="https://example.com/pixel.png" width="1" height="1" alt="px">',
        '<p>Visible content</p>'
      ].join('')

      const out = sanitizeRichEmailHtml(dirty)
      expect(out).toBe('<p>Visible content</p>')
    })

    it('unwraps unknown custom elements while preserving safe inner text', () => {
      const out = sanitizeRichEmailHtml('<x-custom data-foo="bar"><strong>Safe</strong> text</x-custom>')
      expect(out).toContain('<strong>Safe</strong> text')
      expect(out).not.toContain('x-custom')
      expect(out).not.toContain('data-foo')
    })

    it('strips tracking query parameters from https links', () => {
      const out = sanitizeRichEmailHtml(
        '<a href="https://example.com/article?id=42&utm_source=newsletter&utm_medium=email">Read</a>'
      )
      expect(out).toContain('href="https://example.com/article?id=42"')
      expect(out).not.toContain('utm_')
    })

    it('escapes raw HTML if DOMParser is unavailable', () => {
      const original = globalThis.DOMParser
      // @ts-expect-error simulating environment without DOMParser
      globalThis.DOMParser = undefined
      try {
        const out = sanitizeRichEmailHtml('<script>alert(1)</script>')
        expect(out).toBe('&lt;script&gt;alert(1)&lt;/script&gt;')
      } finally {
        globalThis.DOMParser = original
      }
    })
  })

  describe('cleanEmailText & cleanEmailMarkdown', () => {
    it('removes invisible zero-width characters and normalizes whitespace', () => {
      expect(cleanEmailText('Hello\u200B\uFEFF   world\n\n\n\nnext')).toBe('Hello world\n\nnext')
    })

    it('cleans tracking query parameters inside markdown links', () => {
      const out = cleanEmailMarkdown('[Docs](https://example.com/docs?page=2&utm_campaign=launch)')
      expect(out).toBe('[Docs](https://example.com/docs?page=2)')
    })
  })
})
