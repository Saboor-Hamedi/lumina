import type { VercelRequest, VercelResponse } from '@vercel/node'
import { requireEnv, setCors } from './_lib'
import { authorizeVoiceCaller } from './_voiceAuth'

export const config = {
  api: {
    bodyParser: false
  }
}

const DEEPSEEK_ASR_URL = 'https://api.deepseek.com/v1/tools/asr'
const DEEPSEEK_TTS_URL = 'https://api.deepseek.com/v1/tools/tts'

async function readRawBody(req: VercelRequest): Promise<Buffer> {
  const chunks: Uint8Array[] = []
  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk)
    chunks.push(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength))
  }
  return Buffer.concat(chunks)
}

/**
 * POST /api/pro/voice?mode=asr|tts
 *
 * Unified DeepSeek ASR + streaming Neural TTS proxy backed by `DEEPSEEK_API_KEY_POLAR`.
 * Combined into one Serverless Function to stay within Vercel Hobby's 12-function limit.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  setCors(res, 'POST, OPTIONS')
  if (req.method === 'OPTIONS') return res.status(204).end()
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  try {
    const auth = await authorizeVoiceCaller(req)
    if (!auth.authorized) {
      return res.status(auth.status).json({ error: auth.error, code: auth.code })
    }

    const deepseekKey = requireEnv('DEEPSEEK_API_KEY_POLAR', 'DEEPSEEK_API_KEY')
    const mode = String(req.query.mode || '').toLowerCase()
    const rawBody = await readRawBody(req)

    if (mode === 'asr') {
      const contentType = String(req.headers['content-type'] || '')
      const upstream = await fetch(DEEPSEEK_ASR_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${deepseekKey}`,
          ...(contentType ? { 'Content-Type': contentType } : {})
        },
        body: new Uint8Array(rawBody)
      })
      const responseText = await upstream.text()
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json')
      return res.status(upstream.status).send(responseText)
    }

    if (mode === 'tts') {
      const upstream = await fetch(DEEPSEEK_TTS_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${deepseekKey}`,
          'Content-Type': 'application/json'
        },
        body: rawBody.toString('utf8')
      })
      if (!upstream.ok || !upstream.body) {
        const errText = await upstream.text().catch(() => 'TTS upstream failed')
        return res.status(upstream.status || 502).send(errText)
      }
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/octet-stream')
      res.setHeader('Cache-Control', 'no-cache, no-transform')
      res.status(200)
      const reader = upstream.body.getReader()
      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          if (value) res.write(Buffer.from(value))
        }
      } finally {
        reader.releaseLock()
      }
      return res.end()
    }

    return res.status(400).json({ error: 'Query param ?mode=asr or ?mode=tts is required.' })
  } catch (err) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Voice proxy error'
    })
  }
}
