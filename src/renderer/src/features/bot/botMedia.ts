/**
 * Media & diagram preview helpers for Lumina's Telegram Bot.
 * Extracts embedded images/Mermaid blocks from Markdown, resolves vault asset paths,
 * and rasterizes SVG diagrams (`.canvas` or Mermaid) into crisp PNG bytes for `sendPhoto`.
 */

import type { TelegramMessage } from './botTypes'

const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|bmp)$/i
export const TELEGRAM_MAX_DOWNLOAD_BYTES = 20 * 1024 * 1024

export interface IncomingTelegramAttachment {
  kind: 'photo' | 'document' | 'voice' | 'audio'
  fileId: string
  fileName: string
  mimeType?: string
  fileSize?: number
}

/** Picks a safe single-segment filename for incoming Telegram attachments. */
export function sanitizeAttachmentName(raw: string, fallbackExt: string): string {
  const cleaned = raw
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 96)
  if (!cleaned) return `telegram-${Date.now()}.${fallbackExt}`
  if (/\.[a-zA-Z0-9]{1,8}$/.test(cleaned)) return cleaned
  return `${cleaned}.${fallbackExt}`
}

/** Extracts the best downloadable attachment from an incoming Telegram message (largest photo size if photo). */
export function pickIncomingAttachment(msg: TelegramMessage): IncomingTelegramAttachment | null {
  if (Array.isArray(msg.photo) && msg.photo.length > 0) {
    const largest = [...msg.photo].sort(
      (a, b) => (b.file_size ?? b.width * b.height) - (a.file_size ?? a.width * a.height)
    )[0]
    if (largest?.file_id) {
      return {
        kind: 'photo',
        fileId: largest.file_id,
        fileName: `telegram-photo-${msg.message_id || Date.now()}.jpg`,
        mimeType: 'image/jpeg',
        fileSize: largest.file_size
      }
    }
  }
  if (msg.document?.file_id) {
    const fallbackExt = msg.document.mime_type === 'application/pdf' ? 'pdf' : 'bin'
    return {
      kind: 'document',
      fileId: msg.document.file_id,
      fileName: sanitizeAttachmentName(msg.document.file_name || `telegram-file-${msg.message_id}`, fallbackExt),
      mimeType: msg.document.mime_type,
      fileSize: msg.document.file_size
    }
  }
  if (msg.voice?.file_id) {
    return {
      kind: 'voice',
      fileId: msg.voice.file_id,
      fileName: `telegram-voice-${msg.message_id || Date.now()}.ogg`,
      mimeType: msg.voice.mime_type || 'audio/ogg',
      fileSize: msg.voice.file_size
    }
  }
  if (msg.audio?.file_id) {
    return {
      kind: 'audio',
      fileId: msg.audio.file_id,
      fileName: sanitizeAttachmentName(msg.audio.file_name || `telegram-audio-${msg.message_id}`, 'mp3'),
      mimeType: msg.audio.mime_type || 'audio/mpeg',
      fileSize: msg.audio.file_size
    }
  }
  return null
}

/** Formats a Markdown embed or link for a saved workspace attachment. */
export function buildAttachmentEmbedMarkdown(
  relPath: string,
  fileName: string,
  kind: IncomingTelegramAttachment['kind']
): string {
  const safePath = relPath.replace(/\\/g, '/').replace(/ /g, '%20')
  const isImage = kind === 'photo' || IMAGE_EXT_RE.test(fileName)
  return isImage ? `![${fileName}](${safePath})` : `[${fileName}](${safePath})`
}

/** Extracts local image paths from Markdown `![alt](path)` and wiki `![[path]]` embeds. */
export function extractImagePathsFromMarkdown(md: string): Array<{ alt: string; rawPath: string }> {
  const results: Array<{ alt: string; rawPath: string }> = []
  const seen = new Set<string>()

  // Standard Markdown images: ![alt|options](path)
  const mdRe = /!\[([^\]]*)\]\(([^)\n]+)\)/g
  for (const m of md.matchAll(mdRe)) {
    const alt = (m[1] || '').split('|')[0].trim()
    let rawPath = (m[2] || '').trim().replace(/^<|>$/g, '')
    if (!rawPath || /^https?:\/\//i.test(rawPath) || /^data:/i.test(rawPath)) continue
    try {
      rawPath = decodeURIComponent(rawPath)
    } catch {
      // Keep original path if not URI-encoded
    }
    if (!seen.has(rawPath)) {
      seen.add(rawPath)
      results.push({ alt, rawPath })
    }
  }

  // Obsidian/Brinsharp wiki embeds: ![[image.png|300]]
  const wikiRe = /!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g
  for (const m of md.matchAll(wikiRe)) {
    const rawPath = (m[1] || '').trim()
    if (!rawPath || !IMAGE_EXT_RE.test(rawPath)) continue
    if (!seen.has(rawPath)) {
      seen.add(rawPath)
      results.push({ alt: rawPath, rawPath })
    }
  }

  return results
}

/** Extracts fenced ` ```mermaid ... ``` ` diagram blocks from Markdown text. */
export function extractMermaidBlocksFromMarkdown(md: string): string[] {
  const blocks: string[] = []
  const re = /```mermaid\s*\n([\s\S]*?)```/gi
  for (const m of md.matchAll(re)) {
    const body = (m[1] || '').trim()
    if (body) blocks.push(body)
  }
  return blocks
}

/** Replaces the first fenced Mermaid block in a Markdown note, or appends one if none exists. */
export function upsertMermaidBlockInMarkdown(md: string, newDiagram: string): {
  updated: string
  replaced: boolean
} {
  const cleanBody = newDiagram
    .trim()
    .replace(/^```mermaid\s*\n?/i, '')
    .replace(/\n?```$/i, '')
    .trim()
  const fenced = `\`\`\`mermaid\n${cleanBody}\n\`\`\``
  const re = /```mermaid\s*\n[\s\S]*?```/i
  if (re.test(md)) {
    return { updated: md.replace(re, fenced), replaced: true }
  }
  const sep = md.trim().length > 0 ? '\n\n' : ''
  return { updated: `${md.trimEnd()}${sep}${fenced}\n`, replaced: false }
}

/** Resolves a relative vault image reference (e.g. `.lumina/assets/foo.png`) to an absolute disk path. */
export function resolveVaultAssetPath(rawRef: string, workspacePath: string): string {
  const ref = rawRef.trim().replace(/^file:\/\/\/?/i, '')
  if (!ref) return ''
  // Already absolute (Windows drive letter, UNC, or POSIX root)
  if (/^[a-zA-Z]:[\\/]/.test(ref) || ref.startsWith('\\\\') || ref.startsWith('/')) {
    return ref
  }
  const ws = workspacePath.trim().replace(/[\\/]+$/, '')
  if (!ws) return ref
  const normalizedRef = ref.replace(/^\.[\\/]/, '').replace(/\//g, '\\')
  if (normalizedRef.includes('\\')) {
    return `${ws}\\${normalizedRef}`
  }
  // Bare filename from wiki embed `![[foo.png]]` lives in `.lumina\assets\`
  return `${ws}\\.lumina\\assets\\${normalizedRef}`
}

/** Decodes base64 string into a Uint8Array safely in browser/renderer environments. */
export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

export interface AudioTranscribeConfig {
  openaiKey?: string
  geminiKey?: string
  deepSeekKey?: string
  geminiModel?: string
  onError?: (reason: string) => void
}

/**
 * Transcribes a saved vault audio file (Telegram voice note / audio) using OpenAI Whisper,
 * Google AI Studio (Gemini inline audio), or DeepSeek ASR when a key is configured.
 * Strips MIME parameters (e.g. `;codecs=opus`) and tries multiple Gemini models cleanly.
 */
export async function transcribeVaultAudio(
  absPath: string,
  fileName: string,
  mimeType: string | undefined,
  cfg: AudioTranscribeConfig,
  signal?: AbortSignal
): Promise<string | null> {
  const hasOpenAI = Boolean(cfg.openaiKey?.trim())
  const hasGemini = Boolean(cfg.geminiKey?.trim())
  const hasDeepSeek = Boolean(cfg.deepSeekKey?.trim())
  if (!hasOpenAI && !hasGemini && !hasDeepSeek) {
    cfg.onError?.('No speech-to-text key configured (add Google AI Studio, OpenAI, or DeepSeek key in Settings → AI Assistant).')
    return null
  }

  const { invoke } = await import('@tauri-apps/api/core')
  const fileRes = await invoke<{
    path: string
    fileName: string
    size: number
    base64: string
  }>('local_read_file_base64', { path: absPath })

  const rawMime = mimeType || (fileName.toLowerCase().endsWith('.ogg') ? 'audio/ogg' : 'audio/mpeg')
  const mime = rawMime.split(';')[0].trim() || 'audio/ogg'
  const errors: string[] = []

  // 1) Prefer OpenAI Whisper when configured
  if (hasOpenAI) {
    try {
      const bytes = base64ToBytes(fileRes.base64)
      const copy = new Uint8Array(bytes.byteLength)
      copy.set(bytes)
      const form = new FormData()
      form.append('file', new Blob([copy.buffer], { type: mime }), fileName || 'voice.ogg')
      form.append('model', 'whisper-1')
      const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${cfg.openaiKey!.trim()}` },
        body: form,
        signal
      })
      if (res.ok) {
        const data = (await res.json()) as { text?: string }
        const text = data.text?.trim()
        if (text) return text
      } else {
        errors.push(`OpenAI Whisper HTTP ${res.status}`)
      }
    } catch (err) {
      errors.push(`OpenAI Whisper: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  // 2) Google AI Studio (Gemini inline audio) with model fallback
  if (hasGemini) {
    const modelCandidates = Array.from(
      new Set(
        [
          cfg.geminiModel ? String(cfg.geminiModel) : '',
          'gemini-2.5-flash',
          'gemini-2.0-flash',
          'gemini-1.5-flash'
        ].filter(Boolean)
      )
    )
    for (const model of modelCandidates) {
      try {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cfg.geminiKey!.trim())}`
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: 'Transcribe this audio verbatim. Return only the spoken words, no commentary.' },
                  { inline_data: { mime_type: mime, data: fileRes.base64 } }
                ]
              }
            ]
          }),
          signal
        })
        if (res.ok) {
          const data = (await res.json()) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
          }
          const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim()
          if (text) return text
        } else {
          const body = await res.text().catch(() => '')
          errors.push(`Gemini (${model}) HTTP ${res.status}${body ? `: ${body.slice(0, 90)}` : ''}`)
          if (res.status === 401 || res.status === 403) break
        }
      } catch (err) {
        errors.push(`Gemini (${model}): ${err instanceof Error ? err.message : String(err)}`)
      }
    }
  }

  // 3) DeepSeek ASR fallback when configured
  if (hasDeepSeek) {
    try {
      const { transcribeWithDeepSeek } = await import('../voice/hooks/deepseekVoice')
      const bytes = base64ToBytes(fileRes.base64)
      const copy = new Uint8Array(bytes.byteLength)
      copy.set(bytes)
      const blob = new Blob([copy.buffer], { type: mime })
      const text = (await transcribeWithDeepSeek(blob, cfg.deepSeekKey!.trim(), signal)).trim()
      if (text) return text
    } catch (err) {
      errors.push(`DeepSeek ASR: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  if (errors.length > 0) {
    cfg.onError?.(errors[0])
  }
  return null
}

/**
 * Rasterizes an SVG string into crisp PNG bytes using an offscreen `<canvas>`
 * with a clean background so Telegram photo previews are readable on dark and light clients.
 */
export async function rasterizeSvgToPngBytes(
  svgString: string,
  options: { scale?: number; maxDim?: number; background?: string } = {}
): Promise<Uint8Array> {
  const scale = options.scale ?? 2
  const maxDim = options.maxDim ?? 2000
  const background = options.background ?? '#ffffff'

  const parser = new DOMParser()
  const doc = parser.parseFromString(svgString, 'image/svg+xml')
  const svgEl = doc.documentElement
  const vb = svgEl.getAttribute('viewBox')?.split(/[\s,]+/).map(Number)
  let rawW = Number(svgEl.getAttribute('width')?.replace(/px$/i, '')) || (vb && vb.length === 4 ? vb[2] : 800)
  let rawH = Number(svgEl.getAttribute('height')?.replace(/px$/i, '')) || (vb && vb.length === 4 ? vb[3] : 600)
  if (!Number.isFinite(rawW) || rawW <= 0) rawW = 800
  if (!Number.isFinite(rawH) || rawH <= 0) rawH = 600

  let targetW = Math.round(rawW * scale)
  let targetH = Math.round(rawH * scale)
  if (Math.max(targetW, targetH) > maxDim) {
    const ratio = maxDim / Math.max(targetW, targetH)
    targetW = Math.max(1, Math.round(targetW * ratio))
    targetH = Math.max(1, Math.round(targetH * ratio))
  }

  const encoded = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(encoded)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('Failed to render diagram SVG to image.'))
      el.src = url
    })

    const canvas = document.createElement('canvas')
    canvas.width = targetW
    canvas.height = targetH
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D context unavailable.')

    ctx.fillStyle = background
    ctx.fillRect(0, 0, targetW, targetH)
    ctx.drawImage(img, 0, 0, targetW, targetH)

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('Failed to encode diagram PNG.'))),
        'image/png'
      )
    })
    return new Uint8Array(await pngBlob.arrayBuffer())
  } finally {
    URL.revokeObjectURL(url)
  }
}