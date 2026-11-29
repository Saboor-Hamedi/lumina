import type { VercelRequest, VercelResponse } from '@vercel/node'
import { list, del } from '@vercel/blob'

const ID_RE = /^[a-z0-9_-]{4,32}$/
const TTL_MS = 24 * 60 * 60 * 1000

const EXPIRED_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Link Expired — Lumina Share</title>
  <style>
    body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0f1014;color:#e5e7eb;font-family:Inter,system-ui,sans-serif;padding:24px}
    .card{max-width:420px;text-align:center;padding:28px 24px;border-radius:12px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.03)}
    h1{margin:0 0 8px;font-size:18px;font-weight:600}
    p{margin:0;font-size:13.5px;line-height:1.55;color:#9ca3af}
  </style>
</head>
<body>
  <div class="card">
    <h1>This Lumina Share link has expired</h1>
    <p>Shared Web Canvas previews automatically expire after 24 hours. Ask the creator to re-share from Lumina.</p>
  </div>
</body>
</html>`

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const id = String(req.query.id || '').trim().toLowerCase()
  if (!ID_RE.test(id)) {
    return res.status(400).send('Invalid site ID')
  }

  // Ensure trailing slash on /s/<id> so relative assets (styles.css, app.js) resolve cleanly
  if (req.query.trailing === '0') {
    res.setHeader('Location', `/s/${id}/`)
    return res.status(308).end()
  }

  const rawPath = Array.isArray(req.query.path)
    ? req.query.path.join('/')
    : String(req.query.path || 'index.html')
  const relPath = rawPath.replace(/^\/+/, '').trim() || 'index.html'
  if (relPath.includes('..') || relPath.startsWith('_')) {
    return res.status(400).send('Invalid file path')
  }

  try {
    const manifestPrefix = `sites/${id}/_manifest.json`
    const { blobs } = await list({ prefix: manifestPrefix, limit: 1 })
    const manifestBlob = blobs.find((b) => b.pathname === manifestPrefix)
    if (!manifestBlob) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      return res.status(404).send(EXPIRED_HTML)
    }

    const manifestRes = await fetch(manifestBlob.url)
    if (!manifestRes.ok) {
      return res.status(404).send('Shared Lumina site manifest unavailable')
    }

    const manifest = (await manifestRes.json()) as {
      createdAt?: string
      expiresAt?: number
      files?: Record<string, { url: string; contentType: string }>
    }

    const createdMs = manifest.createdAt ? new Date(manifest.createdAt).getTime() : 0
    const expiresAt = typeof manifest.expiresAt === 'number' ? manifest.expiresAt : createdMs + TTL_MS

    if (expiresAt > 0 && Date.now() > expiresAt) {
      // Purge expired site blobs immediately
      try {
        const allSiteBlobs = await list({ prefix: `sites/${id}/`, limit: 50 })
        if (allSiteBlobs.blobs.length > 0) {
          await del(allSiteBlobs.blobs.map((b) => b.url))
        }
      } catch {
        // Ignore cleanup failure
      }
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      res.setHeader('Cache-Control', 'no-store')
      return res.status(410).send(EXPIRED_HTML)
    }

    const entry = manifest.files?.[relPath]
    if (!entry?.url) {
      return res.status(404).send('File not found in shared site')
    }

    const fileRes = await fetch(entry.url)
    if (!fileRes.ok) {
      return res.status(404).send('File content unavailable')
    }

    const remainingSec = Math.max(0, Math.floor((expiresAt - Date.now()) / 1000))
    const cacheMaxAge = Math.min(3600, remainingSec)

    const buf = Buffer.from(await fileRes.arrayBuffer())
    res.setHeader('Content-Type', entry.contentType || 'application/octet-stream')
    res.setHeader('Cache-Control', `public, max-age=${cacheMaxAge}, s-maxage=${cacheMaxAge}`)
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    if (relPath.toLowerCase().endsWith('.html') || relPath.toLowerCase().endsWith('.htm')) {
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob:; img-src 'self' data: blob: https:; font-src 'self' data: https:; frame-ancestors 'none'; base-uri 'self';"
      )
    }
    return res.status(200).send(buf)
  } catch (err: any) {
    console.error('[lumina-share] serve error:', err)
    return res.status(500).send('Failed to load shared site')
  }
}
