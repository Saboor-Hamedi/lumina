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
 * Strips Lumina custom XML cards and `<think>` blocks from text for compact context.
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
 * Strips markdown, fenced code blocks, `<think>` blocks, and Lumina custom XML cards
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

  return text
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
