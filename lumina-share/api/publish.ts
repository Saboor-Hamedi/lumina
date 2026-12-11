import type { VercelRequest, VercelResponse } from '@vercel/node'
import { put, list, del } from '@vercel/blob'
import crypto from 'crypto'

interface PublishFileInput {
  path: string
  content: string
}

const MAX_FILES = 25
const MAX_TOTAL_BYTES = 3 * 1024 * 1024 // 3 MB
const TTL_MS = 24 * 60 * 60 * 1000 // 24 hours (1 single day)
const MAX_PUBLISHES_PER_IP_PER_DAY = 20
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

function getClientIp(req: VercelRequest): string {
  const fwd = req.headers['x-forwarded-for']
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim()
  }
  const real = req.headers['x-real-ip']
  if (typeof real === 'string' && real.trim()) {
    return real.trim()
  }
  return req.socket?.remoteAddress || 'unknown'
}

function hashIp(ip: string): string {
  return crypto.createHash('sha256').update(`lumina-rl:${ip}`).digest('hex').slice(0, 16)
}

async function checkAndIncrementDailyRateLimit(ip: string): Promise<{
  allowed: boolean
  remaining: number
  limit: number
}> {
  const day = new Date().toISOString().slice(0, 10) // YYYY-MM-DD (UTC)
  const key = `_ratelimit/${day}/${hashIp(ip)}.json`
  let count = 0

  try {
    const { blobs } = await list({ prefix: key, limit: 1 })
    const existing = blobs.find((b) => b.pathname === key)
    if (existing) {
      const r = await fetch(existing.url)
      if (r.ok) {
        const parsed = (await r.json()) as { count?: number }
        count = typeof parsed.count === 'number' ? parsed.count : 0
      }
    }
  } catch {
    // Fail open on transient storage read error
  }

  if (count >= MAX_PUBLISHES_PER_IP_PER_DAY) {
    return { allowed: false, remaining: 0, limit: MAX_PUBLISHES_PER_IP_PER_DAY }
  }

  const nextCount = count + 1
  try {
    await put(key, JSON.stringify({ count: nextCount, updatedAt: Date.now() }), {
      access: 'public',
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: 'application/json; charset=utf-8'
    } as Parameters<typeof put>[2])
  } catch {
    // Non-fatal
  }

  return {
    allowed: true,
    remaining: Math.max(0, MAX_PUBLISHES_PER_IP_PER_DAY - nextCount),
    limit: MAX_PUBLISHES_PER_IP_PER_DAY
  }
}

/**
 * Opportunistically purges expired sites and stale rate-limit records older than 24h
 * so Vercel Blob storage stays lean without requiring any database or cron job.
 */
async function cleanupExpiredBlobs(): Promise<void> {
  const now = Date.now()
  const today = new Date(now).toISOString().slice(0, 10)

  try {
    // 1. Delete stale rate-limit buckets from previous days (bounded batch)
    const rl = await list({ prefix: '_ratelimit/', limit: 40 })
    const staleRlUrls = rl.blobs
      .filter((b) => !b.pathname.startsWith(`_ratelimit/${today}/`))
      .map((b) => b.url)
    if (staleRlUrls.length > 0) {
      await del(staleRlUrls)
    }

    // 2. Delete up to 10 expired sites whose uploadedAt is older than 24h
    const sites = await list({ prefix: 'sites/', limit: 80 })
    const expiredUrls: string[] = []
    for (const b of sites.blobs) {
      const uploadedMs = b.uploadedAt ? new Date(b.uploadedAt).getTime() : 0
      if (uploadedMs > 0 && now - uploadedMs > TTL_MS) {
        expiredUrls.push(b.url)
      }
    }
    if (expiredUrls.length > 0) {
      await del(expiredUrls)
    }
  } catch {
    // Best-effort cleanup; never block publish
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  setCors(res)

  if (req.method === 'OPTIONS') {
    return res.status(204).end()
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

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

  // Enforce per-IP daily rate limit (24h window)
  const ip = getClientIp(req)
  const rl = await checkAndIncrementDailyRateLimit(ip)
  res.setHeader('X-RateLimit-Limit', String(rl.limit))
  res.setHeader('X-RateLimit-Remaining', String(rl.remaining))
  if (!rl.allowed) {
    return res.status(429).json({
      error: `Daily publish limit reached (${rl.limit} sites/day per IP). Try again tomorrow.`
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
    const createdAt = Date.now()
    const expiresAt = createdAt + TTL_MS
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
      createdAt: new Date(createdAt).toISOString(),
      expiresAt,
      files: fileMap
    }

    await put(`sites/${id}/_manifest.json`, JSON.stringify(manifest), {
      access: 'public',
      addRandomSuffix: false,
      contentType: 'application/json; charset=utf-8'
    })

    // Fire-and-forget cleanup of blobs older than 24 hours
    await cleanupExpiredBlobs()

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
      fileCount: cleanFiles.length,
      expiresAt,
      ttlHours: 24,
      remainingToday: rl.remaining
    })
  } catch (err: any) {
    console.error('[lumina-share] publish error:', err)
    return res.status(500).json({ error: err?.message || 'Failed to publish site' })
  }
}
