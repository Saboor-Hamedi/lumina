/**
 * Project Structure Standard: features/AI/utils/chatKatex.ts
 * Feature-scoped LaTeX / KaTeX preprocessing and lazy-loaded renderer for Lumina AI chat.
 */

import type katexType from 'katex'

export const INLINE_MATH_PREFIX = '@@LUMINA_MATH_INLINE:'
export const INLINE_MATH_SUFFIX = '@@'
export const BLOCK_MATH_LANG = 'lumina-math'

let katexInstance: typeof katexType | null = null
let katexLoadPromise: Promise<typeof katexType> | null = null

export function getLoadedKatex(): typeof katexType | null {
  return katexInstance
}

export function loadChatKatex(): Promise<typeof katexType> {
  if (katexInstance) return Promise.resolve(katexInstance)
  if (!katexLoadPromise) {
    katexLoadPromise = Promise.all([
      import('katex'),
      import('katex/dist/katex.min.css')
    ]).then(([mod]) => {
      katexInstance = (mod.default ?? mod) as typeof katexType
      return katexInstance
    })
  }
  return katexLoadPromise
}

export function renderKatexToString(latex: string, displayMode: boolean): string | null {
  if (!katexInstance) return null
  try {
    return katexInstance.renderToString(latex.trim(), {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: true
    })
  } catch {
    return null
  }
}

export function decodeInlineMathToken(text: string): string | null {
  if (!text.startsWith(INLINE_MATH_PREFIX) || !text.endsWith(INLINE_MATH_SUFFIX)) return null
  const encoded = text.slice(INLINE_MATH_PREFIX.length, -INLINE_MATH_SUFFIX.length)
  try {
    return decodeURIComponent(encoded)
  } catch {
    return null
  }
}

function isLikelyCurrencySpan(inner: string, afterChar: string): boolean {
  if (!inner) return true
  // Reject leading/trailing whitespace inside `$ ... $`
  if (/^\s|\s$/.test(inner)) return true
  // Reject currency ranges like `$100 and $200` or `$5 to $10`
  if (/^\d[\d,.]*(?:\s+\w+)+/.test(inner)) return true
  // Reject `$100` followed immediately by another digit
  if (/^\d/.test(afterChar)) return true
  return false
}

function encodeInlineMath(latex: string): string {
  return `\`${INLINE_MATH_PREFIX}${encodeURIComponent(latex.trim())}${INLINE_MATH_SUFFIX}\``
}

function encodeBlockMath(latex: string): string {
  const clean = latex.replace(/^\n+|\n+$/g, '')
  return `\n\n\`\`\`${BLOCK_MATH_LANG}\n${clean}\n\`\`\`\n\n`
}

/**
 * Extracts `$$...$$`, `\[...\]`, `\(...\)`, and `$...$` math expressions outside code
 * blocks/spans before react-markdown parses the text, preserving `\\` line breaks inside
 * matrices and environments like `\begin{matrix}...\end{matrix}`.
 */
export function preprocessMathMarkdown(markdown: string): string {
  if (!markdown) return markdown
  if (!markdown.includes('$') && !markdown.includes('\\[') && !markdown.includes('\\(')) {
    return markdown
  }

  let out = ''
  let i = 0
  const len = markdown.length

  while (i < len) {
    // 1. Preserve fenced code blocks verbatim (``` or ~~~ at start of line)
    if (
      (i === 0 || markdown[i - 1] === '\n') &&
      (markdown.startsWith('```', i) || markdown.startsWith('~~~', i))
    ) {
      const marker = markdown[i]
      let fenceLen = 0
      while (i + fenceLen < len && markdown[i + fenceLen] === marker) fenceLen++
      const fence = marker.repeat(fenceLen)
      const firstNl = markdown.indexOf('\n', i + fenceLen)
      if (firstNl === -1) {
        out += markdown.slice(i)
        break
      }
      const closeRe = new RegExp(`\\n[ \\t]*${marker}{${fenceLen},}[ \\t]*(?:\\n|$)`)
      const rest = markdown.slice(firstNl)
      const closeMatch = closeRe.exec(rest)
      if (!closeMatch) {
        out += markdown.slice(i)
        break
      }
      const endIdx = firstNl + closeMatch.index + closeMatch[0].length
      out += markdown.slice(i, endIdx)
      i = endIdx
      continue
    }

    // 2. Preserve inline backtick code spans verbatim
    if (markdown[i] === '`') {
      let tickLen = 0
      while (i + tickLen < len && markdown[i + tickLen] === '`') tickLen++
      const closer = '`'.repeat(tickLen)
      const closeIdx = markdown.indexOf(closer, i + tickLen)
      if (closeIdx !== -1) {
        out += markdown.slice(i, closeIdx + tickLen)
        i = closeIdx + tickLen
        continue
      }
      out += closer
      i += tickLen
      continue
    }

    // 3. Escaped dollar `\$`
    if (markdown[i] === '\\' && markdown[i + 1] === '$') {
      out += '\\$'
      i += 2
      continue
    }

    // 4. Display math `$$ ... $$`
    if (markdown[i] === '$' && markdown[i + 1] === '$') {
      const closeIdx = markdown.indexOf('$$', i + 2)
      if (closeIdx !== -1) {
        const inner = markdown.slice(i + 2, closeIdx)
        if (inner.trim()) {
          out += encodeBlockMath(inner)
          i = closeIdx + 2
          continue
        }
      }
      out += '$$'
      i += 2
      continue
    }

    // 5. Display math `\[ ... \]`
    if (markdown[i] === '\\' && markdown[i + 1] === '[') {
      const closeIdx = markdown.indexOf('\\]', i + 2)
      if (closeIdx !== -1) {
        const inner = markdown.slice(i + 2, closeIdx)
        if (inner.trim()) {
          out += encodeBlockMath(inner)
          i = closeIdx + 2
          continue
        }
      }
      out += '\\['
      i += 2
      continue
    }

    // 6. Inline math `\( ... \)`
    if (markdown[i] === '\\' && markdown[i + 1] === '(') {
      const closeIdx = markdown.indexOf('\\)', i + 2)
      if (closeIdx !== -1) {
        const inner = markdown.slice(i + 2, closeIdx)
        if (inner.trim() && !inner.includes('\n\n')) {
          out += encodeInlineMath(inner)
          i = closeIdx + 2
          continue
        }
      }
      out += '\\('
      i += 2
      continue
    }

    // 7. Inline math `$ ... $` (single-line, non-currency)
    if (markdown[i] === '$' && markdown[i + 1] !== '$') {
      let j = i + 1
      let found = -1
      while (j < len) {
        if (markdown[j] === '\n') break
        if (markdown[j] === '\\' && j + 1 < len) {
          j += 2
          continue
        }
        if (markdown[j] === '$' && markdown[j + 1] !== '$') {
          found = j
          break
        }
        j++
      }
      if (found !== -1) {
        const inner = markdown.slice(i + 1, found)
        const afterChar = markdown[found + 1] ?? ''
        if (!isLikelyCurrencySpan(inner, afterChar)) {
          out += encodeInlineMath(inner)
          i = found + 1
          continue
        }
      }
    }

    out += markdown[i]
    i++
  }

  return out
}
