import type { VercelRequest, VercelResponse } from '@vercel/node'
import { list } from '@vercel/blob'

const ID_RE = /^[a-z0-9_-]{4,32}$/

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
      return res.status(404).send('Shared Lumina site not found')
    }

    const manifestRes = await fetch(manifestBlob.url)
    if (!manifestRes.ok) {
      return res.status(404).send('Shared Lumina site manifest unavailable')
    }

    const manifest = (await manifestRes.json()) as {
      files?: Record<string, { url: string; contentType: string }>
    }
    const entry = manifest.files?.[relPath]
    if (!entry?.url) {
      return res.status(404).send('File not found in shared site')
    }

    const fileRes = await fetch(entry.url)
    if (!fileRes.ok) {
      return res.status(404).send('File content unavailable')
    }

    const buf = Buffer.from(await fileRes.arrayBuffer())
    res.setHeader('Content-Type', entry.contentType || 'application/octet-stream')
    res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    return res.status(200).send(buf)
  } catch (err: any) {
    console.error('[lumina-share] serve error:', err)
    return res.status(500).send('Failed to load shared site')
  }
}
