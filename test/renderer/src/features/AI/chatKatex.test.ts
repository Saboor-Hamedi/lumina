import { describe, expect, it } from 'vitest'
import {
  BLOCK_MATH_LANG,
  decodeInlineMathToken,
  preprocessMathMarkdown
} from '@renderer/features/AI/utils/chatKatex'

describe('chatKatex preprocessor', () => {
  it('converts display $$...$$ matrix blocks while preserving double backslashes', () => {
    const input = 'Result:\n$$\\begin{matrix} & 9.999999\\dots \\\\ - & 0.999999\\dots \\\\ \\hline & 9.000000\\dots \\end{matrix}$$'
    const out = preprocessMathMarkdown(input)
    expect(out).toContain(`\`\`\`${BLOCK_MATH_LANG}`)
    expect(out).toContain('9.999999\\dots \\\\ -')
    expect(out).toContain('\\hline')
  })

  it('converts \\[...\\], \\(...\\), and inline $...$ while leaving currency and code untouched', () => {
    const input = [
      'Price is $100 and $200, code is `$x^2$` and formula is $E = mc^2$ or \\(a^2 + b^2\\).',
      '\\[\\int_0^1 x^2\\,dx = \\frac{1}{3}\\]'
    ].join('\n')
    const out = preprocessMathMarkdown(input)
    expect(out).toContain('Price is $100 and $200')
    expect(out).toContain('code is `$x^2$`')
    expect(out).toContain(`\`\`\`${BLOCK_MATH_LANG}\n\\int_0^1 x^2\\,dx = \\frac{1}{3}\n\`\`\``)

    const tokens = Array.from(out.matchAll(/`(@@LUMINA_MATH_INLINE:[^`]+@@)`/g)).map((m) =>
      decodeInlineMathToken(m[1])
    )
    expect(tokens).toEqual(['E = mc^2', 'a^2 + b^2'])
  })
})
