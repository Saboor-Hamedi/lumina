/**
 * Shared Image Fence & Slide Markdown Helpers (`imageFenceUtils.ts`)
 *
 * Single source of truth for parsing `![alt|size|align](url)` tokens,
 * ` ```images [1-4] ` / ` ```gallery ` fences, empty fence detection,
 * and serializing `CarouselSlide` objects back to Markdown.
 */

import type { EditorState } from '@codemirror/state'
import type { CarouselSlide } from './imageCarouselWidget'

export const IMAGES_FENCE_OPEN_RE = /^`{3,}\s*(?:images?|gallery)(?:\s+(\d+))?\s*$/i
export const IMAGES_FENCE_CLOSE_RE = /^`{3,}\s*$/
export const ANY_FENCE_OPEN_RE = /^`{3,}\s*[\w-]*(?:\s+\d+)?\s*$/

const BARE_IMAGE_LINE_RE =
  /^(?:(?:https?:\/\/\S+)|(?:\.?\/?(?:\.lumina\/)?assets\/\S+))$/i
const BARE_IMAGE_EXT_RE = /\.(?:png|jpe?g|webp|gif|svg|avif|bmp)(?:[?#].*)?$/i
export const VIDEO_URL_EXT_RE = /\.(?:mp4|webm|mov|m4v|ogv)(?:[?#].*)?$/i
const AUDIO_URL_EXT_RE = /\.(?:ogg|mp3|wav|m4a|aac|opus|flac)(?:[?#].*)?$/i

export function isVideoMediaUrl(url: string): boolean {
  return VIDEO_URL_EXT_RE.test((url || '').trim())
}

export function lineHasImageSyntax(text: string): boolean {
  return (
    (text.includes('![') && text.includes('](')) ||
    IMAGES_FENCE_OPEN_RE.test(text.trim()) ||
    IMAGES_FENCE_CLOSE_RE.test(text.trim())
  )
}

export function parseImageFenceHeader(lineText: string): {
  isOpen: boolean
  explicitCols?: number
} {
  const m = lineText.trim().match(IMAGES_FENCE_OPEN_RE)
  if (!m) return { isOpen: false }
  if (!m[1]) return { isOpen: true }
  const raw = parseInt(m[1], 10)
  return {
    isOpen: true,
    explicitCols: Math.min(4, Math.max(1, Number.isFinite(raw) ? raw : 2))
  }
}

export function parseSingleImageMatch(
  altRaw: string,
  url: string,
  from: number,
  to: number
): CarouselSlide {
  const parts = (altRaw || '').replace(/\\\|/g, '|').split('|')
  const actualAlt = parts[0] ? parts[0].trim() : ''
  let width = 'auto'
  let align = 'center'
  for (let i = 1; i < parts.length; i++) {
    const p = parts[i].toLowerCase().trim()
    if (['left', 'center', 'right'].includes(p)) {
      align = p
    } else if (/^\d+x\d+$/.test(p)) {
      width = `${p.split('x')[0]}px`
    } else if (/^\d+%$/.test(p) || /^\d+px$/.test(p)) {
      width = p
    } else if (/^\d+$/.test(p)) {
      width = `${p}px`
    }
  }
  return { altText: altRaw, actualAlt, url, from, to, align, width }
}

/**
 * Parses a line that contains ONLY markdown image token(s) (and optional whitespace).
 */
export function parseImageOnlyLine(lineFrom: number, text: string): CarouselSlide[] | null {
  if (!text.includes('![') || !text.includes('](')) return null
  const slides: CarouselSlide[] = []
  const regex = /!\[([^\]]*)\]\(([^)]+)\)/g
  let lastEnd = 0
  let m: RegExpExecArray | null = null
  while ((m = regex.exec(text)) !== null) {
    if (text.slice(lastEnd, m.index).trim() !== '') return null
    const url = m[2]
    if (VIDEO_URL_EXT_RE.test(url.trim()) || AUDIO_URL_EXT_RE.test(url.trim())) return null
    const from = lineFrom + m.index
    const to = from + m[0].length
    slides.push(parseSingleImageMatch(m[1], url, from, to))
    lastEnd = m.index + m[0].length
  }
  if (slides.length === 0 || text.slice(lastEnd).trim() !== '') return null
  return slides
}

/**
 * Parses a line inside a ` ```images ` / ` ```gallery ` fence.
 * Accepts standard Markdown images `![alt](url)` AND bare asset paths / image URLs.
 */
export function parseImageFenceLine(lineFrom: number, text: string): CarouselSlide[] | null {
  const mdSlides = parseImageOnlyLine(lineFrom, text)
  if (mdSlides) return mdSlides
  const trimmed = text.trim()
  if (!trimmed) return null
  if (
    BARE_IMAGE_LINE_RE.test(trimmed) &&
    (trimmed.includes('assets/') || BARE_IMAGE_EXT_RE.test(trimmed))
  ) {
    const startOffset = text.indexOf(trimmed)
    const from = lineFrom + Math.max(0, startOffset)
    const to = from + trimmed.length
    const fileName = trimmed.split('/').pop()?.split('?')[0] || ''
    const alt = decodeURIComponent(fileName.replace(/\.[^.]+$/, ''))
      .replace(/[-_]+/g, ' ')
      .trim()
    return [
      {
        altText: alt,
        actualAlt: alt,
        url: trimmed,
        from,
        to,
        align: 'center',
        width: 'auto'
      }
    ]
  }
  return null
}

export function buildSlideMarkdown(slide: CarouselSlide, newAlt?: string): string {
  const parts = [(newAlt !== undefined ? newAlt : slide.actualAlt).trim()]
  if (slide.width && slide.width !== 'auto') parts.push(slide.width)
  if (slide.align && slide.align !== 'center') parts.push(slide.align)
  return `![${parts.join('|')}](${slide.url})`
}

export function buildGroupKey(slides: CarouselSlide[]): string {
  return slides
    .map((s) => s.url)
    .slice()
    .sort()
    .join('|')
}

export function findEmptyClosingFenceLine(
  doc: EditorState['doc'],
  openLineNo: number
): number {
  for (let k = openLineNo + 1; k <= Math.min(doc.lines, openLineNo + 3); k++) {
    const txt = doc.line(k).text.trim()
    if (txt === '') continue
    if (IMAGES_FENCE_CLOSE_RE.test(txt)) return k
    return -1
  }
  return -1
}

export function findEmptyOpeningFenceLine(
  doc: EditorState['doc'],
  closeLineNo: number
): number {
  for (let k = closeLineNo - 1; k >= Math.max(1, closeLineNo - 3); k--) {
    const txt = doc.line(k).text.trim()
    if (txt === '') continue
    if (ANY_FENCE_OPEN_RE.test(txt)) return k
    return -1
  }
  return -1
}
