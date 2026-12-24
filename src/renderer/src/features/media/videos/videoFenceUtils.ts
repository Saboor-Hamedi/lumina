/**
 * Shared Video Fence & Metadata Helpers (`media/videos/videoFenceUtils.ts`)
 *
 * Single source of truth for parsing `![Caption|width|align|loop](url)` lines,
 * ` ```videos [2|3|4] ` fences, canonical carousel group keys, and serializing
 * video metadata back to clean portable Markdown.
 */

import type { EditorState } from '@codemirror/state'
import { isVideoMediaUrl } from '../hooks/imageFenceUtils'

export const VIDEOS_FENCE_OPEN_RE = /^`{3,}\s*videos?(?:\s+(\d+))?\s*$/i
export const VIDEOS_FENCE_CLOSE_RE = /^`{3,}\s*$/
export const VOICE_WEBM_RE = /(?:^|\/)(?:voice|audio|telegram)[^/]*\.webm(?:[?#].*)?$/i

const VIDEO_LINE_RE = /^\s*!\[([^\]]*)\]\(([^)\n]+)\)\s*$/
const BARE_VIDEO_LINE_RE =
  /^(?:(?:https?:\/\/\S+)|(?:\.?\/?(?:\.lumina\/)?assets\/\S+))$/i

export interface ParsedVideoMeta {
  altRaw: string
  caption: string
  url: string
  width: string
  align: 'left' | 'center' | 'right'
  loop: boolean
}

export interface VideoSlide extends ParsedVideoMeta {
  from: number
  to: number
}

export function isPlayableVideoUrl(url: string): boolean {
  const trimmed = (url || '').trim()
  return isVideoMediaUrl(trimmed) && !VOICE_WEBM_RE.test(trimmed)
}

export function defaultVideoCaption(url: string): string {
  const fileName = (url || '').split('/').pop()?.split('?')[0] || ''
  try {
    return decodeURIComponent(fileName.replace(/\.[^.]+$/, '')).replace(/[-_]+/g, ' ').trim()
  } catch {
    return fileName.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim()
  }
}

export function parseVideoFenceHeader(lineText: string): {
  isOpen: boolean
  explicitCols?: number
} {
  const m = lineText.trim().match(VIDEOS_FENCE_OPEN_RE)
  if (!m) return { isOpen: false }
  if (!m[1]) return { isOpen: true }
  const raw = parseInt(m[1], 10)
  return {
    isOpen: true,
    explicitCols: Math.min(4, Math.max(1, Number.isFinite(raw) ? raw : 2))
  }
}

export function parseVideoLine(text: string): ParsedVideoMeta | null {
  const m = VIDEO_LINE_RE.exec(text)
  if (!m) return null
  const altRaw = m[1] || ''
  const url = (m[2] || '').trim()
  if (!isPlayableVideoUrl(url)) return null

  const parts = altRaw.replace(/\\\|/g, '|').split('|')
  const caption = (parts[0] || '').trim()
  let width = 'auto'
  let align: 'left' | 'center' | 'right' = 'center'
  let loop = false

  for (let i = 1; i < parts.length; i++) {
    const p = parts[i].trim().toLowerCase()
    if (p === 'left' || p === 'center' || p === 'right') {
      align = p
    } else if (p === 'loop' || p === 'gif' || p === 'autoplay') {
      loop = true
    } else if (/^\d+(?:px|%)$/.test(p)) {
      width = p
    } else if (/^\d+$/.test(p)) {
      width = `${p}px`
    }
  }

  return { altRaw, caption, url, width, align, loop }
}

export function parseVideoSlideLine(lineFrom: number, text: string): VideoSlide | null {
  const meta = parseVideoLine(text)
  if (!meta) return null
  return { ...meta, from: lineFrom, to: lineFrom + text.length }
}

export function parseVideoFenceLine(lineFrom: number, text: string): VideoSlide | null {
  const md = parseVideoSlideLine(lineFrom, text)
  if (md) return md
  const trimmed = text.trim()
  if (!trimmed || !BARE_VIDEO_LINE_RE.test(trimmed) || !isPlayableVideoUrl(trimmed)) return null
  const cap = defaultVideoCaption(trimmed)
  return {
    altRaw: cap,
    caption: cap,
    url: trimmed,
    width: 'auto',
    align: 'center',
    loop: false,
    from: lineFrom,
    to: lineFrom + text.length
  }
}

export function serializeVideoMarkdown(meta: ParsedVideoMeta): string {
  const parts = [meta.caption.replace(/\|/g, ' ').trim()]
  if (meta.width && meta.width !== 'auto') parts.push(meta.width)
  if (meta.align && meta.align !== 'center') parts.push(meta.align)
  if (meta.loop) parts.push('loop')
  return `![${parts.join('|')}](${meta.url})`
}

export function buildVideoGroupKey(slides: Array<{ url: string }>): string {
  return slides
    .map((s) => s.url)
    .slice()
    .sort()
    .join('|')
}

export function findEmptyVideoClosingFenceLine(
  doc: EditorState['doc'],
  openLineNo: number
): number {
  for (let k = openLineNo + 1; k <= Math.min(doc.lines, openLineNo + 3); k++) {
    const txt = doc.line(k).text.trim()
    if (txt === '') continue
    if (VIDEOS_FENCE_CLOSE_RE.test(txt)) return k
    return -1
  }
  return -1
}

export function findEmptyVideoOpeningFenceLine(
  doc: EditorState['doc'],
  closeLineNo: number
): number {
  for (let k = closeLineNo - 1; k >= Math.max(1, closeLineNo - 3); k--) {
    const txt = doc.line(k).text.trim()
    if (txt === '') continue
    if (VIDEOS_FENCE_OPEN_RE.test(txt)) return k
    return -1
  }
  return -1
}
