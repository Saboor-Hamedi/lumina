import { describe, it, expect } from 'vitest'
import { buildFontFamilyStack } from '../../../../../src/renderer/src/core/i18n/fontStack'

const parts = (stack: string): string[] => stack.split(', ')

describe('buildFontFamilyStack', () => {
  it('uses the system UI stack and sans-serif tail when no font is given', () => {
    const stack = parts(buildFontFamilyStack(undefined, false))
    expect(stack[0]).toBe('-apple-system')
    expect(stack[stack.length - 1]).toBe('sans-serif')
    expect(stack).toContain("'Segoe UI'")
    expect(stack).not.toContain("'Cascadia Code'")
  })

  it('treats empty, whitespace and "System Default" as no user font', () => {
    for (const input of ['', '   ', 'System Default'] as const) {
      const stack = parts(buildFontFamilyStack(input, false))
      expect(stack[0]).toBe('-apple-system')
      expect(stack).not.toContain('System Default')
    }
  })

  it('prepends the user font in the sans stack', () => {
    const stack = parts(buildFontFamilyStack('Inter', false))
    expect(stack[0]).toBe('Inter')
    expect(stack[1]).toBe('-apple-system')
  })

  it('quotes user fonts containing spaces', () => {
    const stack = parts(buildFontFamilyStack('JetBrains Mono', true))
    expect(stack[0]).toBe("'JetBrains Mono'")
  })

  it('leaves single-word user fonts unquoted', () => {
    expect(parts(buildFontFamilyStack('Inter', true))[0]).toBe('Inter')
  })

  it('uses the monospace fallbacks instead of the system UI stack for code', () => {
    const stack = parts(buildFontFamilyStack(undefined, true))
    expect(stack.slice(0, 3)).toEqual(["'Cascadia Code'", "'Fira Code'", 'Consolas'])
    expect(stack).not.toContain('-apple-system')
    expect(stack[stack.length - 1]).toBe('monospace')
  })

  it('always appends the multilingual fallback chain before the generic tail', () => {
    for (const isMono of [false, true]) {
      const stack = parts(buildFontFamilyStack('Inter', isMono))
      const vazir = stack.indexOf("'Vazirmatn'")
      expect(vazir).toBeGreaterThan(0)
      expect(stack).toContain("'Microsoft YaHei'")
      expect(stack).toContain("'Malgun Gothic'")
      expect(vazir).toBeLessThan(stack.length - 1)
    }
  })

  it('de-duplicates a user font that collides with a fallback entry', () => {
    const stack = parts(buildFontFamilyStack('Vazirmatn', false))
    expect(stack.filter((p) => p === "'Vazirmatn'")).toHaveLength(1)
    expect(stack[0]).toBe('Vazirmatn')
  })
})
