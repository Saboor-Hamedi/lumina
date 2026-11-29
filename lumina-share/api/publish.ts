import type { VercelRequest, VercelResponse } from '@vercel/node'
import { put } from '@vercel/blob'
import crypto from 'crypto'

interface PublishFileInput {
  path: string
  content: string
}

const MAX_FILES = 25
const MAX_TOTAL_BYTES = 3 * 1024 * 1024 // 3 MB
const ALLOWED_EXTS = new Set(['.html', '.htm', '.css', '.js', '.mjs', '.json', '.svg', '.txt', '.md'])

function setCors(res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Lumina-Token')
}

function sanitizeRelPath(raw: string): string | null {
  const normalized = raw.replace(/\\/g, '/').replace(/^\/+/, '').trim()
  if (!normalized || normalized.includes('..') || normalized.startsWith('_')) return null
  const lower = normalized.toLowerCase()
  const dotIdx = lower.lastIndexOf('.')
  if (dotIdx === -1) return null
  const ext = lower.slice(dotIdx)
  if (!ALLOWED_EXTS.has(ext)) return null
  return normalized
}

function contentTypeFor(path: string): string {
  const lower = path.toLowerCase()
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'text/html; charset=utf-8'
  if (lower.endsWith('.css')) return 'text/css; charset=utf-8'
  if (lower.endsWith('.js') || lower.endsWith('.mjs')) return 'application/javascript; charset=utf-8'
  if (lower.endsWith('.json')) return 'application/json; charset=utf-8'
  if (lower.endsWith('.svg')) return 'image/svg+xml'
  if (lower.endsWith('.md')) return 'text/markdown; charset=utf-8'
  return 'text/plain; charset=utf-8'
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  setCors(res)

  if (req.method === 'OPTIONS') {
    return res.status(204).end()
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  // Optional shared token if you want to restrict publishing in production
  const requiredToken = process.env.LUMINA_PUBLISH_TOKEN?.trim()
  if (requiredToken) {
    const provided = String(req.headers['x-lumina-token'] || '').trim()
    if (provided !== requiredToken) {
      return res.status(401).json({ error: 'Unauthorized publish request' })
    }
  }

  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return res.status(500).json({
      error: 'Vercel Blob is not connected yet. Connect a Blob Store in Vercel Project → Storage.'
    })
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body
    const rawFiles: PublishFileInput[] = Array.isArray(body?.files) ? body.files : []
    const title = typeof body?.title === 'string' ? body.title.trim().slice(0, 120) : 'Lumina Web Canvas'

    if (rawFiles.length === 0) {
      return res.status(400).json({ error: 'No files provided' })
    }
    if (rawFiles.length > MAX_FILES) {
      return res.status(400).json({ error: `Too many files (max ${MAX_FILES})` })
    }

    const cleanFiles: Array<{ path: string; content: string; contentType: string }> = []
    let totalBytes = 0

    for (const f of rawFiles) {
      if (!f || typeof f.path !== 'string' || typeof f.content !== 'string') continue
      const safePath = sanitizeRelPath(f.path)
      if (!safePath) continue
      const bytes = Buffer.byteLength(f.content, 'utf8')
      totalBytes += bytes
      if (totalBytes > MAX_TOTAL_BYTES) {
        return res.status(413).json({ error: 'Website exceeds 3 MB publish limit' })
      }
      cleanFiles.push({
        path: safePath,
        content: f.content,
        contentType: contentTypeFor(safePath)
      })
    }

    if (!cleanFiles.some((f) => f.path === 'index.html')) {
      return res.status(400).json({ error: 'Missing index.html' })
    }

    const id = crypto.randomBytes(5).toString('base64url').toLowerCase()
    const fileMap: Record<string, { url: string; contentType: string }> = {}

    await Promise.all(
      cleanFiles.map(async (f) => {
        const blob = await put(`sites/${id}/${f.path}`, f.content, {
          access: 'public',
          addRandomSuffix: false,
          contentType: f.contentType
        })
        fileMap[f.path] = { url: blob.url, contentType: f.contentType }
      })
    )

    const manifest = {
      id,
      title,
      createdAt: new Date().toISOString(),
      files: fileMap
    }

    await put(`sites/${id}/_manifest.json`, JSON.stringify(manifest), {
      access: 'public',
      addRandomSuffix: false,
      contentType: 'application/json; charset=utf-8'
    })

    const host =
      process.env.PUBLIC_SHARE_HOST?.trim() ||
      (req.headers['x-forwarded-host'] as string) ||
      req.headers.host ||
      'share.luminatabula.com'
    const proto = host.startsWith('localhost') ? 'http' : 'https'
    const url = `${proto}://${host}/s/${id}/`

    return res.status(200).json({
      id,
      url,
      title,
      fileCount: cleanFiles.length
    })
  } catch (err: any) {
    console.error('[lumina-share] publish error:', err)
    return res.status(500).json({ error: err?.message || 'Failed to publish site' })
  }
}
