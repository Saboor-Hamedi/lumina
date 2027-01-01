/**
 * AI Agent Image Inspection & Layout Organization Tools (`organizeImages.ts`)
 *
 * Gives Lumina's in-app AI agent full, autonomous, zero-error control over workspace images:
 * - `listWorkspaceImagesTool` — Lists `.lumina/assets/` images (respecting sidebar `imageOrder`)
 *   and inspects existing image blocks (carousel, ` ```images ` columns, individual) in any note.
 * - `organizeImagesTool` — Organizes images in a note into a swipeable **Carousel** (updating
 *   `groupedCarouselGroups` live in `useSettingsStore`), **Side-by-Side Columns** (` ```images 2|3|4 `),
 *   **Individual** standalone images (`![alt|width|align](url)`), or **Ungroup**, with automatic
 *   path resolution, deduplication, live editor sync, and 1-click Undo snapshot support.
 */

import * as aiSdk from 'ai'
import { invoke } from '@tauri-apps/api/core'
import type { AIToolExecutionResult } from '../types/ai.types'
import { recordAIFileSnapshot } from '../safety'
import { useSettingsStore } from '../../../core/store/SettingStore'
import {
  IMAGES_FENCE_CLOSE_RE,
  buildGroupKey,
  buildSlideMarkdown,
  isVideoMediaUrl,
  parseImageFenceHeader,
  parseImageFenceLine,
  parseImageOnlyLine
} from '../../media/hooks/imageFenceUtils'
import type { CarouselSlide } from '../../media/hooks/imageCarouselWidget'
import { encodeMarkdownImageUrl } from '../../media/utils/assetUrl'

const IMAGE_EXT_RE = /\.(?:png|jpe?g|webp|gif|svg|avif|bmp|mp4|webm|mov|m4v|ogv)$/i

interface ParsedImageBlock {
  kind: 'columns' | 'carousel' | 'individual'
  columns?: number
  startLine: number // 0-indexed
  endLine: number // 0-indexed inclusive
  slides: CarouselSlide[]
}

interface ImageItemInput {
  url: string
  alt?: string
  width?: string
  align?: 'left' | 'center' | 'right'
}

interface ListWorkspaceImagesInput {
  title?: string
  limit?: number
}

interface OrganizeImagesInput {
  title?: string
  folder?: string
  layout: 'carousel' | 'columns' | 'individual' | 'ungroup'
  images?: Array<string | ImageItemInput>
  columns?: number
  align?: 'left' | 'center' | 'right'
  width?: string
  mode?: 'replace_images' | 'append' | 'section'
  sectionHeader?: string
}

function defaultAltFromUrl(url: string): string {
  const fileName = url.split('/').pop()?.split('?')[0] || ''
  const nice = decodeURIComponent(fileName.replace(/\.[^.]+$/, ''))
    .replace(/[-_]+/g, ' ')
    .trim()
  return nice || 'Image'
}

function normalizeWidth(raw?: string): string {
  const s = (raw || '').trim().toLowerCase()
  if (!s || s === 'auto') return 'auto'
  if (/^\d+(?:px|%)$/.test(s)) return s
  if (/^\d+$/.test(s)) return `${s}px`
  return 'auto'
}

function normalizeAlign(raw?: string): 'left' | 'center' | 'right' {
  const s = (raw || '').trim().toLowerCase()
  if (s === 'left' || s === 'right') return s
  return 'center'
}

async function fetchWorkspaceImagePaths(): Promise<string[]> {
  const isTauri =
    typeof window !== 'undefined' &&
    Boolean((window as any).__TAURI_INTERNALS__ || (window as any).__TAURI__)
  if (!isTauri) return []
  try {
    const files = await invoke<string[]>('list_workspace_files')
    const raw = (files || [])
      .map((p) => p.replace(/\\/g, '/').replace(/^\.\//, ''))
      .filter((p) => IMAGE_EXT_RE.test(p) && (p.startsWith('.lumina/assets/') || p.startsWith('assets/')))
    const savedOrder = useSettingsStore.getState().settings?.imageOrder
    const defaultSorted = raw.slice().sort((a, b) => b.localeCompare(a))
    if (!Array.isArray(savedOrder) || savedOrder.length === 0) return defaultSorted
    const orderMap = new Map<string, number>()
    savedOrder.forEach((p, i) => orderMap.set(p, i))
    const inOrder: string[] = []
    const fresh: string[] = []
    for (const p of defaultSorted) {
      if (orderMap.has(p)) inOrder.push(p)
      else fresh.push(p)
    }
    inOrder.sort((a, b) => (orderMap.get(a) ?? 0) - (orderMap.get(b) ?? 0))
    return [...fresh, ...inOrder]
  } catch {
    return []
  }
}

function parseNoteImageBlocks(content: string, groupedKeys: Set<string>): ParsedImageBlock[] {
  const lines = content.split(/\r?\n/)
  const blocks: ParsedImageBlock[] = []
  let i = 0

  while (i < lines.length) {
    const header = parseImageFenceHeader(lines[i])
    if (header.isOpen) {
      const start = i
      const slides: CarouselSlide[] = []
      let j = i + 1
      let closed = false
      while (j < lines.length) {
        if (IMAGES_FENCE_CLOSE_RE.test(lines[j].trim())) {
          closed = true
          break
        }
        const parsed = parseImageFenceLine(0, lines[j])
        if (parsed) slides.push(...parsed)
        j++
      }
      if (closed) {
        blocks.push({
          kind: 'columns',
          columns: header.explicitCols ?? 2,
          startLine: start,
          endLine: j,
          slides
        })
        i = j + 1
        continue
      }
    }

    const first = parseImageOnlyLine(0, lines[i])
    if (first) {
      const start = i
      let end = i
      const slides = [...first]
      let j = i + 1
      while (j < lines.length) {
        if (lines[j].trim() === '') {
          let k = j + 1
          while (k < lines.length && lines[k].trim() === '') k++
          if (k < lines.length) {
            const next = parseImageOnlyLine(0, lines[k])
            if (next) {
              slides.push(...next)
              end = k
              j = k + 1
              continue
            }
          }
          break
        }
        const next = parseImageOnlyLine(0, lines[j])
        if (next) {
          slides.push(...next)
          end = j
          j++
        } else {
          break
        }
      }
      const key = buildGroupKey(slides)
      const isCarousel = slides.length >= 2 && groupedKeys.has(key)
      blocks.push({
        kind: isCarousel ? 'carousel' : 'individual',
        startLine: start,
        endLine: end,
        slides
      })
      i = end + 1
      continue
    }

    i++
  }

  return blocks
}

async function resolveTargetNote(title?: string, folder?: string): Promise<any | null> {
  const { useWorkspaceStore } = await import('../../../core/store/workspaceStore')
  const { normalizeTitle } = await import('../services/prompt/mentionResolver')
  const vs = (useWorkspaceStore as any).getState()
  const snippets = (Array.isArray(vs.notes) && vs.notes.length > 0 ? vs.notes : vs.snippets) || []
  const active = vs.selectedNote || vs.selectedSnippet

  const raw = (title || 'current').trim().replace(/^@/, '').replace(/\\/g, '/').replace(/\.md$/i, '')
  if (!raw || raw.toLowerCase() === 'current') {
    return active || null
  }

  const cleanFolder = (folder || '').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').toLowerCase()
  const parts = raw.split('/').filter(Boolean)
  const leaf = (parts.pop() || raw).toLowerCase()
  const impliedFolder = parts.join('/').toLowerCase()
  const targetFolder = cleanFolder || impliedFolder

  const matchesFolder = (n: any) => {
    if (!targetFolder) return true
    const nf = String(n?.folderId || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').toLowerCase()
    return nf === targetFolder
  }

  if (active && matchesFolder(active)) {
    const at = (active.title || '').toLowerCase().replace(/\.md$/, '')
    if (at === leaf || normalizeTitle(at) === normalizeTitle(leaf)) return active
  }

  return (
    snippets.find((n: any) => {
      if (!matchesFolder(n)) return false
      const nt = (n.title || '').toLowerCase().replace(/\.md$/, '')
      return nt === leaf || normalizeTitle(nt) === normalizeTitle(leaf)
    }) ||
    snippets.find((n: any) => {
      if (!matchesFolder(n)) return false
      const nt = (n.title || '').toLowerCase().replace(/\.md$/, '')
      return nt.includes(leaf) || leaf.includes(nt)
    }) ||
    null
  )
}

function resolveImageUrl(raw: string, vaultImages: string[]): string | null {
  const trimmed = (raw || '').trim().replace(/\\/g, '/')
  if (!trimmed || trimmed.includes('..')) return null
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  const clean = trimmed.replace(/^\.\//, '')
  if (vaultImages.includes(clean)) return clean
  const needle = clean.toLowerCase()
  const found = vaultImages.find((rel) => {
    const rl = rel.toLowerCase()
    return rl === needle || rl.endsWith(`/${needle}`)
  })
  if (found) return found
  if (clean.startsWith('.lumina/assets/') || clean.startsWith('assets/')) return clean
  return null
}

function collapseExcessBlankLines(input: string): string {
  const out: string[] = []
  let blanks = 0
  for (const line of input.split(/\r?\n/)) {
    if (line.trim() === '') {
      blanks++
      if (blanks <= 2) out.push('')
    } else {
      blanks = 0
      out.push(line)
    }
  }
  return out.join('\n').trimEnd() + '\n'
}

/** Shared DRY helper: streams updated note Markdown into the live editor, records 1-click Undo, and persists. */
async function commitMediaNoteUpdate(
  target: any,
  vs: any,
  currentCode: string,
  newCode: string
): Promise<void> {
  const isCurrentlySelected = vs.selectedNote?.id === target.id
  try {
    const { streamCodeToEditor } = await import('../services/editorStreamer')
    await streamCodeToEditor({
      targetId: target.id,
      oldCode: currentCode,
      newCode,
      scrollToBottom: false,
      isCurrentlySelected
    })
  } catch {
    window.dispatchEvent(
      new CustomEvent('ai-saved-snippet', {
        detail: { id: target.id, code: newCode, title: target.title, scrollToBottom: false }
      })
    )
  }

  recordAIFileSnapshot({
    action: 'update',
    targetPath: [target.folderId, target.title].filter(Boolean).join('/'),
    noteId: target.id,
    previousNote: target
  })

  const saveAction = vs.saveNote || vs.saveSnippet
  const updated = saveAction ? await saveAction({ ...target, code: newCode }) : null
  if (isCurrentlySelected && vs.setSelectedNote) {
    vs.setSelectedNote(updated || { ...target, code: newCode })
  }
}

export const listWorkspaceImagesTool = aiSdk.tool({
  description:
    'List saved images in the workspace (.lumina/assets/) and inspect existing image blocks (carousel, ```images columns, or individual) inside the active or specified note. Call this before organizing images so you always use real, verified asset paths.',
  inputSchema: aiSdk.jsonSchema<ListWorkspaceImagesInput>({
    type: 'object',
    properties: {
      title: {
        type: 'string',
        description: 'Optional note title (or "current" for the active open note) to inspect its current image blocks.'
      },
      limit: {
        type: 'number',
        description: 'Max workspace images to list (default 100).'
      }
    }
  }),
  execute: async ({ title, limit }: ListWorkspaceImagesInput): Promise<AIToolExecutionResult> => {
    const max = Math.min(500, Math.max(1, Number(limit) || 100))
    const vaultImages = await fetchWorkspaceImagePaths()
    const target = await resolveTargetNote(title || 'current')

    const groupedRaw = useSettingsStore.getState().settings?.groupedCarouselGroups
    const groupedSet = new Set<string>(Array.isArray(groupedRaw) ? groupedRaw : [])

    let noteSummary = ''
    let noteBlocks: Array<{ kind: string; columns?: number; lines: string; urls: string[] }> = []

    if (target) {
      const { useWorkspaceStore } = await import('../../../core/store/workspaceStore')
      const vs = (useWorkspaceStore as any).getState()
      const currentCode =
        (vs.drafts && typeof vs.drafts[target.id] === 'string' ? vs.drafts[target.id] : target.code) || ''
      const blocks = parseNoteImageBlocks(currentCode, groupedSet)
      noteBlocks = blocks.map((b) => ({
        kind: b.kind,
        columns: b.columns,
        lines: `${b.startLine + 1}-${b.endLine + 1}`,
        urls: b.slides.map((s) => s.url)
      }))
      noteSummary =
        blocks.length === 0
          ? `Note "${target.title}" currently has no embedded images.`
          : `Note "${target.title}" has ${blocks.length} image block(s): ` +
            blocks
              .map(
                (b, i) =>
                  `#${i + 1} ${b.kind}${b.columns ? `(${b.columns} cols)` : ''} [lines ${b.startLine + 1}-${b.endLine + 1}, ${b.slides.length} image(s)]`
              )
              .join('; ')
    }

    return {
      success: true,
      totalWorkspaceImages: vaultImages.length,
      images: vaultImages.slice(0, max),
      noteTitle: target?.title || null,
      noteBlocks,
      summary: `🖼️ Found ${vaultImages.length} workspace image(s)${noteSummary ? ` • ${noteSummary}` : ''}`
    }
  }
})

export const organizeImagesTool = aiSdk.tool({
  description:
    'Organize images in a Brinsharp note into a native swipeable Carousel (grouped album), Side-by-Side Columns (```images 2|3|4), Individual standalone images (with optional width & left/center/right alignment), or Ungroup existing groups back to stacked images. Full autonomous permission: automatically resolves .lumina/assets/ paths, deduplicates, updates groupedCarouselGroups live in the editor, and preserves surrounding prose.',
  inputSchema: aiSdk.jsonSchema<OrganizeImagesInput>({
    type: 'object',
    properties: {
      title: {
        type: 'string',
        description: 'Target note title (default: "current" for the active open note).'
      },
      folder: {
        type: 'string',
        description: 'Optional folder to disambiguate notes with the same title.'
      },
      layout: {
        type: 'string',
        enum: ['carousel', 'columns', 'individual', 'ungroup'],
        description:
          'Target layout: "carousel" (grouped swipeable album), "columns" (```images 2|3|4 side-by-side grid), "individual" (standalone images with optional width/align), or "ungroup" (flatten carousels/grids into individual images).'
      },
      images: {
        type: 'array',
        description:
          'Optional ordered list of images (string paths/URLs or { url, alt?, width?, align? }). Omit to automatically reorganize all existing images in the note.',
        items: {
          oneOf: [
            { type: 'string' },
            {
              type: 'object',
              properties: {
                url: { type: 'string' },
                alt: { type: 'string' },
                width: { type: 'string' },
                align: { type: 'string', enum: ['left', 'center', 'right'] }
              },
              required: ['url']
            }
          ]
        }
      },
      columns: {
        type: 'number',
        description: 'Column count (1-4, default 2) when layout is "columns".'
      },
      align: {
        type: 'string',
        enum: ['left', 'center', 'right'],
        description: 'Shared alignment for "carousel" or "individual" layout (default: "center").'
      },
      width: {
        type: 'string',
        description: 'Shared width for "carousel" or "individual" layout (e.g. "480px", "60%", "auto").'
      },
      mode: {
        type: 'string',
        enum: ['replace_images', 'append', 'section'],
        description:
          '"replace_images" replaces existing image blocks in place keeping all prose; "append" appends at the end; "section" places under sectionHeader.'
      },
      sectionHeader: {
        type: 'string',
        description: 'Optional heading (e.g. "## Gallery") when mode is "section".'
      }
    },
    required: ['layout']
  }),
  execute: async ({
    title,
    folder,
    layout,
    images,
    columns,
    align,
    width,
    mode,
    sectionHeader
  }): Promise<AIToolExecutionResult> => {
    const target = await resolveTargetNote(title || 'current', folder)
    if (!target) {
      return {
        success: false,
        error: `Could not find note "${title || 'current'}". Open a note or specify an exact note title.`
      }
    }

    const { useWorkspaceStore } = await import('../../../core/store/workspaceStore')
    const vs = (useWorkspaceStore as any).getState()
    const currentCode: string =
      (vs.drafts && typeof vs.drafts[target.id] === 'string' ? vs.drafts[target.id] : target.code) || ''

    const groupedRaw = useSettingsStore.getState().settings?.groupedCarouselGroups
    const groupedSet = new Set<string>(Array.isArray(groupedRaw) ? groupedRaw : [])
    const existingBlocks = parseNoteImageBlocks(currentCode, groupedSet)
    const vaultImages = await fetchWorkspaceImagePaths()

    const sharedAlign = align ? normalizeAlign(align) : undefined
    const sharedWidth = width ? normalizeWidth(width) : undefined
    const cols = Math.min(4, Math.max(1, Math.round(Number(columns) || 2)))

    const targetSlides: CarouselSlide[] = []
    const explicitImages = Array.isArray(images) && images.length > 0

    if (explicitImages) {
      const seen = new Set<string>()
      for (const item of images!) {
        const rawUrl = typeof item === 'string' ? item : item?.url || ''
        const resolved = resolveImageUrl(rawUrl, vaultImages)
        if (!resolved) {
          return {
            success: false,
            error: `Image "${rawUrl}" was not found in .lumina/assets/. Call listWorkspaceImages first to verify exact paths.`
          }
        }
        if (seen.has(resolved)) continue
        seen.add(resolved)
        const itemAlt = typeof item === 'object' && item?.alt ? item.alt.trim() : defaultAltFromUrl(resolved)
        const itemWidth =
          typeof item === 'object' && item?.width
            ? normalizeWidth(item.width)
            : sharedWidth ?? 'auto'
        const itemAlign =
          typeof item === 'object' && item?.align
            ? normalizeAlign(item.align)
            : sharedAlign ?? 'center'
        targetSlides.push({
          altText: itemAlt,
          actualAlt: itemAlt,
          url: encodeMarkdownImageUrl(resolved),
          from: 0,
          to: 0,
          width: itemWidth,
          align: itemAlign
        })
      }
    } else {
      const seen = new Set<string>()
      for (const b of existingBlocks) {
        for (const s of b.slides) {
          if (seen.has(s.url)) continue
          seen.add(s.url)
          targetSlides.push({
            ...s,
            width: sharedWidth ?? s.width,
            align: sharedAlign ?? s.align
          })
        }
      }
    }

    if (targetSlides.length === 0) {
      return {
        success: false,
        error: `No images found in "${target.title}" and no images array was provided. Call listWorkspaceImages to pick images from the workspace.`
      }
    }

    if (layout === 'carousel' && targetSlides.length < 2) {
      return {
        success: false,
        error: 'A carousel requires at least 2 images. Use layout "individual" for a single image.'
      }
    }

    if (
      (layout === 'carousel' || layout === 'columns') &&
      targetSlides.some((s) => isVideoMediaUrl(s.url))
    ) {
      return {
        success: false,
        error: 'Videos (.mp4/.webm/.mov) render as standalone inline players — use layout "individual" for videos.'
      }
    }

    const formattedBlock =
      layout === 'columns'
        ? `\`\`\`images ${cols}\n${targetSlides
            .map((s) => `![${s.actualAlt || defaultAltFromUrl(s.url)}](${encodeMarkdownImageUrl(s.url)})`)
            .join('\n')}\n\`\`\``
        : layout === 'carousel'
          ? targetSlides.map((s) => buildSlideMarkdown(s)).join('\n')
          : targetSlides.map((s) => buildSlideMarkdown(s)).join('\n\n')

    const resolvedMode =
      mode ||
      (sectionHeader
        ? 'section'
        : existingBlocks.length > 0
          ? 'replace_images'
          : 'append')

    let newCode = currentCode
    if (resolvedMode === 'replace_images' && existingBlocks.length > 0) {
      const lines = currentCode.split(/\r?\n/)
      const firstStart = existingBlocks[0].startLine
      const removed = new Set<number>()
      for (const b of existingBlocks) {
        for (let l = b.startLine; l <= b.endLine; l++) removed.add(l)
      }
      const outLines: string[] = []
      let inserted = false
      for (let i = 0; i < lines.length; i++) {
        if (i === firstStart && !inserted) {
          if (outLines.length > 0 && outLines[outLines.length - 1].trim() !== '') outLines.push('')
          outLines.push(formattedBlock)
          outLines.push('')
          inserted = true
        }
        if (!removed.has(i)) outLines.push(lines[i])
      }
      if (!inserted) {
        if (outLines.length > 0 && outLines[outLines.length - 1].trim() !== '') outLines.push('')
        outLines.push(formattedBlock)
      }
      newCode = collapseExcessBlankLines(outLines.join('\n'))
    } else if (resolvedMode === 'section') {
      const rawHeader = (sectionHeader || '## Gallery').trim()
      const normHeader = rawHeader.startsWith('#') ? rawHeader : `## ${rawHeader}`
      const needle = normHeader.replace(/^#+\s*/, '').trim().toLowerCase()
      const lines = currentCode.split(/\r?\n/)
      const hIdx = lines.findIndex(
        (l) => l.trim().startsWith('#') && l.trim().replace(/^#+\s*/, '').trim().toLowerCase() === needle
      )
      if (hIdx >= 0) {
        const outLines: string[] = []
        for (let i = 0; i < lines.length; i++) {
          outLines.push(lines[i])
          if (i === hIdx) {
            outLines.push('')
            outLines.push(formattedBlock)
            outLines.push('')
          }
        }
        newCode = collapseExcessBlankLines(outLines.join('\n'))
      } else {
        const sep = currentCode.trim() === '' ? '' : '\n\n'
        newCode = `${currentCode.trimEnd()}${sep}${normHeader}\n\n${formattedBlock}\n`
      }
    } else {
      const sep = currentCode.trim() === '' ? '' : '\n\n'
      newCode = `${currentCode.trimEnd()}${sep}${formattedBlock}\n`
    }

    // 1. Update groupedCarouselGroups live in SettingStore BEFORE streaming so the editor renders immediately with zero flash
    const nextGroups = new Set<string>(groupedSet)
    for (const b of existingBlocks) {
      if (b.slides.length >= 2) {
        nextGroups.delete(buildGroupKey(b.slides))
      }
    }
    const newGroupKey = buildGroupKey(targetSlides)
    if (layout === 'carousel') {
      nextGroups.add(newGroupKey)
    } else {
      nextGroups.delete(newGroupKey)
    }
    await useSettingsStore.getState().updateSetting('groupedCarouselGroups', Array.from(nextGroups))

    // 2. Stream into live editor & persist note with undo snapshot
    await commitMediaNoteUpdate(target, vs, currentCode, newCode)

    const layoutLabel =
      layout === 'carousel'
        ? `a swipeable Carousel (${targetSlides.length} slides)`
        : layout === 'columns'
          ? `a ${cols}-column grid (${targetSlides.length} images)`
          : layout === 'ungroup'
            ? `individual stacked images (${targetSlides.length} ungrouped)`
            : `individual images (${targetSlides.length} images)`

    return {
      success: true,
      id: target.id,
      title: target.title,
      layout,
      imageCount: targetSlides.length,
      summary: `🖼️ Organized ${targetSlides.length} image(s) in [[${target.title}]] into ${layoutLabel}`,
      instruction_to_ai:
        'Image layout updated and synced live in the editor. Summarize the layout briefly for the user.'
    }
  }
})

interface CreateGifInput {
  outputName: string
  images?: string[]
  title?: string
  embedInNote?: boolean
  delayMs?: number
  maxWidth?: number
  loopCount?: number
  width?: string
  align?: 'left' | 'center' | 'right'
}

export const createGifTool = aiSdk.tool({
  description:
    'Create an animated looping GIF natively from workspace images (.lumina/assets/) or from images already inside a note, save it to .lumina/assets/<name>.gif, and optionally embed it into the note.',
  inputSchema: aiSdk.jsonSchema<CreateGifInput>({
    type: 'object',
    properties: {
      outputName: {
        type: 'string',
        description: 'Output filename (e.g. "product-demo" or "product-demo.gif").'
      },
      images: {
        type: 'array',
        items: { type: 'string' },
        description:
          'Ordered list of workspace image paths. If omitted, automatically uses all images inside the target note.'
      },
      title: {
        type: 'string',
        description: 'Optional note title (default: "current") to source images from and/or embed the GIF into.'
      },
      embedInNote: {
        type: 'boolean',
        description: 'Whether to embed the created GIF into the note (default: true).'
      },
      delayMs: {
        type: 'number',
        description: 'Milliseconds per frame (default: 900, range: 50-5000).'
      },
      maxWidth: {
        type: 'number',
        description: 'Max GIF width in pixels (default: 720, range: 160-1280).'
      },
      loopCount: {
        type: 'number',
        description: 'Loop count (0 = infinite loop, default: 0).'
      },
      width: {
        type: 'string',
        description: 'Optional display width in Markdown (e.g. "560px").'
      },
      align: {
        type: 'string',
        enum: ['left', 'center', 'right'],
        description: 'Optional alignment in Markdown (default: "center").'
      }
    },
    required: ['outputName']
  }),
  execute: async ({
    outputName,
    images,
    title,
    embedInNote = true,
    delayMs = 900,
    maxWidth = 720,
    loopCount = 0,
    width,
    align
  }: CreateGifInput): Promise<AIToolExecutionResult> => {
    const target = await resolveTargetNote(title || 'current')
    const vaultImages = await fetchWorkspaceImagePaths()
    let sourceImages: string[] = Array.isArray(images)
      ? images.map((raw) => resolveImageUrl(raw, vaultImages) || raw).filter(Boolean)
      : []

    const { useWorkspaceStore } = await import('../../../core/store/workspaceStore')
    const vs = (useWorkspaceStore as any).getState()
    const currentCode: string = target
      ? (vs.drafts && typeof vs.drafts[target.id] === 'string' ? vs.drafts[target.id] : target.code) || ''
      : ''

    if (sourceImages.length === 0 && target) {
      const blocks = parseNoteImageBlocks(currentCode, new Set())
      const seen = new Set<string>()
      for (const b of blocks) {
        for (const s of b.slides) {
          if (!seen.has(s.url)) {
            seen.add(s.url)
            sourceImages.push(s.url)
          }
        }
      }
    }

    if (sourceImages.length < 2) {
      return {
        success: false,
        error: 'Creating a GIF requires at least 2 images. Call listWorkspaceImages first.'
      }
    }

    try {
      const created = await invoke<{
        relPath: string
        frameCount: number
        width: number
        height: number
        bytes: number
      }>('create_gif_from_assets', {
        images: sourceImages,
        outputName,
        delayMs,
        maxWidth,
        loopCount
      })

      window.dispatchEvent(new CustomEvent('lumina-assets-updated'))

      const alt = outputName.replace(/\.gif$/i, '').replace(/[-_]+/g, ' ').trim() || 'Animation'
      const metaParts = [alt]
      const normW = normalizeWidth(width)
      if (normW !== 'auto') metaParts.push(normW)
      const normA = normalizeAlign(align)
      if (normA !== 'center') metaParts.push(normA)
      const embedMd = `![${metaParts.join('|')}](${encodeMarkdownImageUrl(created.relPath)})`

      if (embedInNote && target) {
        const sep = currentCode.trim() === '' ? '' : '\n\n'
        const newCode = `${currentCode.trimEnd()}${sep}${embedMd}\n`
        await commitMediaNoteUpdate(target, vs, currentCode, newCode)
      }

      const kb = (created.bytes / 1024).toFixed(1)
      return {
        success: true,
        relPath: created.relPath,
        frameCount: created.frameCount,
        width: created.width,
        height: created.height,
        markdown: embedMd,
        summary: `🎞️ Created animated GIF \`${created.relPath}\` (${created.frameCount} frames, ${created.width}×${created.height}px, ${kb} KB)`
      }
    } catch (err: any) {
      return {
        success: false,
        error: `Failed to create GIF: ${err?.message || String(err)}`
      }
    }
  }
})
