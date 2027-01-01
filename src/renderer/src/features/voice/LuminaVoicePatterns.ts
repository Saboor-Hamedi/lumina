/**
 * LuminaVoicePatterns.ts - Shared Regexes & Text Helpers for Lumina Voice & Gemini
 *
 * Single source of truth for all text-cleaning, speech chunking, API key normalization,
 * and Gemini model/error matching patterns across:
 *   - `LuminaLiveVoiceEngine.ts`
 *   - `LuminaGeminiLiveEngine.ts`
 *   - `LuminaGeminiProvider.ts`
 *   - `lumina.ts`
 */

const LUMINA_BLOCK_TAGS =
  'lumina-file|lumina-site|lumina-memory|lumina-activity|lumina-audit|lumina-health|lumina-index|thinking|think'

export const LUMINA_PATTERNS = {
  // Lumina custom XML cards & model reasoning blocks
  structuredBlock: new RegExp(`<(${LUMINA_BLOCK_TAGS})\\b[^>]*>[\\s\\S]*?<\\/\\1>`, 'gi'),
  unclosedTagHeader: /<(?:lumina-[a-z-]*|thinking|think)\b[^>]*$/i,
  unclosedStructuredBlock: new RegExp(`<(${LUMINA_BLOCK_TAGS})\\b[^>]*>[\\s\\S]*$`, 'i'),
  anyXmlBlock: /<[^>]+>[\s\S]*?<\/[^>]+>/g,

  // Markdown & URL cleanup for natural speech
  fencedCodeBlock: /```[\s\S]*?```/g,
  markdownImage: /!\[[^\]]*\]\([^)]*\)/g,
  markdownLink: /\[([^\]]+)\]\([^)]*\)/g,
  bareUrl: /https?:\/\/\S+/gi,
  inlineCode: /`([^`]+)`/g,
  markdownHeading: /^#{1,6}\s+/gm,
  markdownQuote: /^>\s?/gm,
  markdownBullet: /^\s*[-*+]\s+/gm,
  markdownOrderedList: /^\s*\d+\.\s+/gm,
  markdownEmphasis: /[*_~]{1,3}/g,
  tablePipe: /\|/g,
  extraHorizontalSpaces: /[ \t]{2,}/g,
  extraNewlines: /\n{3,}/g,

  // Streaming sentence / clause boundaries for low-latency TTS
  sentenceBoundary: /^([\s\S]*?[.!?…]+)(?:\s+|$)/,
  clauseBoundary: /^([\s\S]*?[,;:—–])(?:\s+)/,
  tinyAbbreviation: /^(?:Dr|Mr|Mrs|Ms|St|vs|etc|e\.g|i\.e)\.$/i,

  // Audio & API normalization
  pcmSampleRate: /rate=(\d+)/i,
  surroundingQuotes: /^['"]+|['"]+$/g,
  modelPathPrefix: /^models\//i,

  // Gemini model discovery & error diagnostics
  excludedGeminiChatModels:
    /(?:embedding|aqa|imagen|veo|genie|tts|native-audio|robotics|computer-use|learnlm|gemma|gemini-1\.|gemini-2\.0|gemini-2\.5)/i,
  excludedGeminiNonChatModels:
    /(?:embedding|aqa|imagen|veo|genie|tts|native-audio|robotics|computer-use|learnlm|gemma|gemini-1\.|gemini-2\.0)/i,
  quotaZeroLimit: /limit:\s*0/i,
  retryDelayHint: /retry in\s+([0-9.]+[smh]+)/i,

  // Casual vs workspace/diagnostics-oriented Live Voice turns
  workspaceVoiceQuery:
    /\b(?:note|notes|file|files|folder|vault|workspace|pdf|document|excel|search|find|read|open|create|edit|update|delete|lumina|shortcut|memory|remember|health|doctor|audit|status|diagnostic|index|website|browser)\b/i
} as const

const MIN_FIRST_CLAUSE_CHARS = 12
const MAX_SPEECH_CHUNK_CHARS = 200
const CJK_CHARS_GLOBAL_RE = /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g
const ANY_XML_TAG_RE = /<\/?[a-zA-Z_][a-zA-Z0-9_:-]*[^>]*>/g
const TRAILING_OPEN_TAG_RE = /<\/?[a-zA-Z_][a-zA-Z0-9_:-]*[^>]*$/

const ONES = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen',
  'seventeen', 'eighteen', 'nineteen'
]
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']
const ORDINALS: Record<number, string> = {
  1: 'first', 2: 'second', 3: 'third', 4: 'fourth', 5: 'fifth',
  6: 'sixth', 7: 'seventh', 8: 'eighth', 9: 'ninth', 10: 'tenth',
  11: 'eleventh', 12: 'twelfth', 13: 'thirteenth', 14: 'fourteenth', 15: 'fifteenth',
  16: 'sixteenth', 17: 'seventeenth', 18: 'eighteenth', 19: 'nineteenth', 20: 'twentieth',
  30: 'thirtieth'
}

function intToEnglishWords(n: number): string {
  if (!Number.isFinite(n) || n < 0) return String(n)
  if (n < 20) return ONES[n]
  if (n < 100) {
    const t = Math.floor(n / 10)
    const r = n % 10
    return r ? `${TENS[t]} ${ONES[r]}` : TENS[t]
  }
  if (n < 1000) {
    const h = Math.floor(n / 100)
    const r = n % 100
    return r ? `${ONES[h]} hundred ${intToEnglishWords(r)}` : `${ONES[h]} hundred`
  }
  if (n < 1_000_000) {
    // Natural spoken years like 1998 or 2026
    if (n >= 1900 && n <= 2099 && n % 100 !== 0) {
      const hi = Math.floor(n / 100)
      const lo = n % 100
      return `${intToEnglishWords(hi)} ${lo < 10 ? `oh ${ONES[lo]}` : intToEnglishWords(lo)}`
    }
    const th = Math.floor(n / 1000)
    const r = n % 1000
    return r ? `${intToEnglishWords(th)} thousand ${intToEnglishWords(r)}` : `${intToEnglishWords(th)} thousand`
  }
  return String(n)
}

function ordinalToEnglishWords(n: number): string {
  if (ORDINALS[n]) return ORDINALS[n]
  if (n > 20 && n < 100) {
    const t = Math.floor(n / 10) * 10
    const r = n % 10
    if (r && ORDINALS[r]) return `${TENS[Math.floor(n / 10)]} ${ORDINALS[r]}`
  }
  return intToEnglishWords(n)
}

/**
 * Converts citations (`[p. 4]`, `§2`), file paths, acronyms, symbols, ordinals,
 * percentages, decimals, and numbers into pure ASCII spoken English words when
 * text is predominantly non-CJK so bilingual neural TTS voices (DeepSeek Stella/Tide)
 * never switch to Chinese when reading search results, references, or filenames.
 */
export function normalizeEnglishNumbersForSpeech(text: string): string {
  if (!text) return text
  const cjkMatches = text.match(CJK_CHARS_GLOBAL_RE)
  if (cjkMatches && cjkMatches.length >= 3) return text

  return text
    // Strip any stray 1-2 CJK characters that leaked into an English reply
    .replace(CJK_CHARS_GLOBAL_RE, ' ')
    // Normalize full-width CJK punctuation & typographic dashes/ellipsis to plain ASCII
    .replace(/[，、]/g, ', ')
    .replace(/[。]/g, '. ')
    .replace(/[：]/g, ': ')
    .replace(/[；]/g, '; ')
    .replace(/[—–]/g, ', ')
    .replace(/…/g, '. ')
    .replace(/[“”„«»「」『』《》]/g, '')
    .replace(/[‘’]/g, "'")
    .replace(/[（【\[\]()]/g, ' ')
    .replace(/[）】]/g, ' ')
    // Wikilinks: [[Folder/Title|Alias]] -> Alias, [[Title]] -> Title
    .replace(/\[\[(?:[^\]|]+\|)?([^\]]+)\]\]/g, '$1')
    // Humanize file paths & extensions (e.g. docs/paper.pdf -> paper, auth.canvas -> auth canvas)
    .replace(/\b(?:[a-zA-Z0-9_-]+\/)+([a-zA-Z0-9 _-]+)\.(?:md|txt|json|ts|tsx|js|jsx|py|rs|csv)\b/gi, '$1')
    .replace(/\b([a-zA-Z0-9 _-]+)\.canvas\b/gi, '$1 canvas')
    .replace(/\b([a-zA-Z0-9 _-]+)\.pdf\b/gi, '$1 P D F')
    .replace(/\b([a-zA-Z0-9 _-]+)\.(?:md|txt|json|ts|tsx|js|jsx|py|rs|csv)\b/gi, '$1')
    // Page citations: p. 4-6, p. 4, pages 2-5
    .replace(/\bp{1,2}\.?\s*(\d+)\s*-\s*(\d+)\b/gi, (_, a, b) =>
      `pages ${intToEnglishWords(Number(a))} to ${intToEnglishWords(Number(b))}`
    )
    .replace(/\bp\.\s*(\d+)\b/gi, (_, a) => `page ${intToEnglishWords(Number(a))}`)
    .replace(/§\s*(\d+(?:\.\d+)?)/g, (_, num) => `section ${num}`)
    // Common abbreviations & acronyms that can trigger Chinese fallback in bilingual TTS
    .replace(/\be\.g\.\b/gi, 'for example')
    .replace(/\bi\.e\.\b/gi, 'that is')
    .replace(/\bvs\.?\b/gi, 'versus')
    .replace(/\bPDFs?\b/g, (m) => (m.endsWith('s') ? 'P D Fs' : 'P D F'))
    .replace(/\bAPIs?\b/g, (m) => (m.endsWith('s') ? 'A P Is' : 'A P I'))
    .replace(/\bURLs?\b/g, (m) => (m.endsWith('s') ? 'U R Ls' : 'U R L'))
    .replace(/\bUI\b/g, 'U I')
    .replace(/\bAI\b/g, 'A I')
    // Ordinals: 1st, 2nd, 3rd, 4th
    .replace(/\b(\d{1,2})(?:st|nd|rd|th)\b/gi, (_, a) => ordinalToEnglishWords(Number(a)))
    // Percentages: 42% -> forty two percent
    .replace(/\b(\d{1,6})%/g, (_, a) => `${intToEnglishWords(Number(a))} percent`)
    // Multi-part dotted numbers (e.g. 3.1.0 or 2.4)
    .replace(/\b(\d{1,4})\.(\d{1,4})(?:\.(\d{1,4}))?\b/g, (_, a, b, c) => {
      const head = `${intToEnglishWords(Number(a))} point ${b.split('').map((d: string) => ONES[Number(d)]).join(' ')}`
      return c !== undefined
        ? `${head} point ${c.split('').map((d: string) => ONES[Number(d)]).join(' ')}`
        : head
    })
    // Remaining standalone integers (0..999999)
    .replace(/\b(\d{1,6})\b/g, (_, a) => intToEnglishWords(Number(a)))
    // Strip remaining non-speech symbols (slashes, underscores, bullets, arrows, hashes)
    .replace(/[_/\\•→←↔#{}<>]/g, ' ')
}

/**
 * Trims whitespace and accidental surrounding quotes from an API key.
 */
export function normalizeApiKey(raw: string | null | undefined): string {
  return String(raw || '')
    .trim()
    .replace(LUMINA_PATTERNS.surroundingQuotes, '')
    .trim()
}

/**
 * Strips Brinsharp custom XML cards and `<think>` blocks from text for compact context.
 */
export function stripLuminaTags(raw: string): string {
  if (!raw) return ''
  return raw
    .replace(LUMINA_PATTERNS.structuredBlock, ' ')
    .replace(LUMINA_PATTERNS.anyXmlBlock, ' ')
    .replace(LUMINA_PATTERNS.extraHorizontalSpaces, ' ')
    .trim()
}

/**
 * Parses `rate=<hz>` from an `audio/pcm;rate=24000` MIME string.
 */
export function parsePcmSampleRate(mimeType: string | undefined, fallback = 24000): number {
  if (!mimeType) return fallback
  const match = mimeType.match(LUMINA_PATTERNS.pcmSampleRate)
  return match ? Number(match[1]) || fallback : fallback
}

/**
 * Returns true if a spoken query likely asks about notes, files, or workspace tools.
 */
export function isWorkspaceVoiceQuery(text: string): boolean {
  return LUMINA_PATTERNS.workspaceVoiceQuery.test(text)
}

/**
 * Strips markdown, fenced code blocks, `<think>` blocks, and Brinsharp custom XML cards
 * so TTS reads clean, natural spoken prose instead of raw syntax.
 */
export function sanitizeTextForSpeech(raw: string, isFinal: boolean): string {
  if (!raw) return ''

  let text = raw.replace(LUMINA_PATTERNS.structuredBlock, ' ')

  if (!isFinal) {
    const unclosedTagIdx = text.search(LUMINA_PATTERNS.unclosedTagHeader)
    if (unclosedTagIdx !== -1) text = text.slice(0, unclosedTagIdx)

    const openTagMatch = text.match(LUMINA_PATTERNS.unclosedStructuredBlock)
    if (openTagMatch && openTagMatch.index !== undefined) {
      text = text.slice(0, openTagMatch.index)
    }
  }

  text = text.replace(LUMINA_PATTERNS.fencedCodeBlock, ' ')
  if (!isFinal) {
    const unclosedFence = text.indexOf('```')
    if (unclosedFence !== -1) text = text.slice(0, unclosedFence)
  }

  const cleaned = text
    .replace(ANY_XML_TAG_RE, ' ')
    .replace(TRAILING_OPEN_TAG_RE, '')
    .replace(LUMINA_PATTERNS.markdownImage, ' ')
    .replace(LUMINA_PATTERNS.markdownLink, '$1')
    .replace(LUMINA_PATTERNS.bareUrl, ' ')
    .replace(LUMINA_PATTERNS.inlineCode, '$1')
    .replace(LUMINA_PATTERNS.markdownHeading, '')
    .replace(LUMINA_PATTERNS.markdownQuote, '')
    .replace(LUMINA_PATTERNS.markdownBullet, '')
    .replace(LUMINA_PATTERNS.markdownOrderedList, '')
    .replace(LUMINA_PATTERNS.markdownEmphasis, '')
    .replace(LUMINA_PATTERNS.tablePipe, ' ')

  return normalizeEnglishNumbersForSpeech(cleaned)
    .replace(LUMINA_PATTERNS.extraHorizontalSpaces, ' ')
    .replace(LUMINA_PATTERNS.extraNewlines, '\n\n')
    .trim()
}

/**
 * Extracts speakable chunks from `remaining` text starting at index 0.
 * Never deadlocks on short opening sentences (e.g. "Sure!", "Hi!", "Yes.") so
 * speech begins immediately while tokens are still streaming.
 */
export function extractSpeakableChunks(
  remaining: string,
  isFinal: boolean,
  isFirstChunk: boolean
): { chunks: string[]; consumed: number } {
  const chunks: string[] = []
  let offset = 0
  let first = isFirstChunk

  while (offset < remaining.length) {
    const slice = remaining.slice(offset)

    // 1. Any completed sentence ending in . ! ? …
    const sentenceMatch = slice.match(LUMINA_PATTERNS.sentenceBoundary)
    if (sentenceMatch) {
      const candidate = sentenceMatch[1].trim()
      const fullLen = sentenceMatch[0].length
      const atEndOfSlice = fullLen === slice.length

      if (!atEndOfSlice || isFinal) {
        const isTinyAbbrev = LUMINA_PATTERNS.tinyAbbreviation.test(candidate)
        if (candidate.length >= 2 && (!isTinyAbbrev || isFinal)) {
          chunks.push(candidate)
          offset += fullLen
          first = false
          continue
        }
      }
    }

    // 2. Ultra-low-latency first-clause flush (comma / colon / semicolon / dash)
    if (first && !isFinal) {
      const clauseMatch = slice.match(LUMINA_PATTERNS.clauseBoundary)
      if (clauseMatch) {
        const candidate = clauseMatch[1].trim()
        if (candidate.length >= MIN_FIRST_CLAUSE_CHARS) {
          chunks.push(candidate)
          offset += clauseMatch[0].length
          first = false
          continue
        }
      }
    }

    // 3. Newline / paragraph break
    const lineIdx = slice.indexOf('\n')
    if (lineIdx !== -1 && (lineIdx >= 8 || isFinal)) {
      const candidate = slice.slice(0, lineIdx).trim()
      if (candidate) {
        chunks.push(candidate)
        first = false
      }
      offset += lineIdx + 1
      continue
    }

    // 4. Long run-on clause safeguard
    if (slice.length >= MAX_SPEECH_CHUNK_CHARS) {
      const windowSlice = slice.slice(0, MAX_SPEECH_CHUNK_CHARS)
      const splitIdx = Math.max(
        windowSlice.lastIndexOf(', '),
        windowSlice.lastIndexOf('; '),
        windowSlice.lastIndexOf(': '),
        windowSlice.lastIndexOf(' ')
      )
      const cut = splitIdx > 32 ? splitIdx + 1 : MAX_SPEECH_CHUNK_CHARS
      const candidate = slice.slice(0, cut).trim()
      if (candidate) chunks.push(candidate)
      offset += cut
      first = false
      continue
    }

    // 5. Final tail flush after streaming ends
    if (isFinal) {
      const tail = slice.trim()
      if (tail) chunks.push(tail)
      offset = remaining.length
      break
    }

    break
  }

  return { chunks, consumed: offset }
}