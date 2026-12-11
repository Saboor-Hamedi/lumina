import type { VercelRequest, VercelResponse } from '@vercel/node'
import crypto from 'crypto'

/**
 * Shared server-side helpers for Lumina Desktop Pro billing (Polar.sh),
 * Supabase entitlement/metering RPCs, and the managed DeepSeek AI proxy.
 *
 * Files prefixed with `_` inside `lumina-share/api/` are NOT exposed as public
 * HTTP endpoints by Vercel.
 *
 * Required Vercel Environment Variables (NEVER expose in desktop client):
 *   - POLAR_ACCESS_TOKEN         Polar Organization Access Token
 *   - POLAR_WEBHOOK_SECRET       Polar Webhook signing secret
 *   - POLAR_PRO_PRODUCT_ID       Polar Product UUID for Lumina Pro
 *   - DEEPSEEK_API_KEY_POLAR     DeepSeek API key for managed Lumina AI
 *   - SUPABASE_URL               Existing luminatabula.com Supabase project URL
 *   - SUPABASE_SERVICE_ROLE_KEY  Supabase service_role key (bypasses RLS safely)
 */

export const UNLIMITED_TOKENS_SENTINEL = 2147483647
export const DEVICE_TOKEN_PREFIX = 'lum_dev_'

export function setCors(res: VercelResponse, methods = 'GET, POST, OPTIONS'): void {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', methods)
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, X-Lumina-Device-Id, X-Lumina-Guest-Id'
  )
}

export function getEnv(name: string): string {
  return (process.env[name] || '').trim()
}

export function getFirstEnv(...names: string[]): string {
  for (const name of names) {
    const val = getEnv(name)
    if (val) return val
  }
  return ''
}

export function requireEnv(name: string, ...aliases: string[]): string {
  const val = getFirstEnv(name, ...aliases)
  if (!val) {
    throw new Error(`Missing required environment variable: ${name}`)
  }
  return val
}

export function getSupabaseUrl(): string {
  return requireEnv('SUPABASE_URL', 'VITE_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL').replace(
    /\/+$/,
    ''
  )
}

export function getSupabaseServiceKey(): string {
  return requireEnv('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_KEY')
}

function buildSupabaseServiceHeaders(serviceKey: string): Record<string, string> {
  const headers: Record<string, string> = {
    apikey: serviceKey
  }
  // Supabase's new `sb_secret_...` keys are NOT JWTs and must only be sent in `apikey`,
  // whereas legacy `service_role` JWTs (`eyJ...`) should be sent in both headers.
  if (!serviceKey.startsWith('sb_')) {
    headers.Authorization = `Bearer ${serviceKey}`
  }
  return headers
}

export function getClientIp(req: VercelRequest): string {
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

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex')
}

export function hashIpForGuestLimit(ip: string): string {
  const salt =
    getFirstEnv('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_KEY').slice(
      0,
      16
    ) || 'lumina-guest-salt'
  return sha256Hex(`lumina-guest-ip:${salt}:${ip}`)
}

export function generateDeviceToken(): { raw: string; hash: string } {
  const raw = `${DEVICE_TOKEN_PREFIX}${crypto.randomBytes(24).toString('base64url')}`
  return { raw, hash: sha256Hex(raw) }
}

export function isValidUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value.trim()
  )
}

export function sanitizeDeviceId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (trimmed.length < 8 || trimmed.length > 128) return null
  if (!/^[a-zA-Z0-9._:-]+$/.test(trimmed)) return null
  return trimmed
}

export function parseJsonBody<T = Record<string, unknown>>(req: VercelRequest): T {
  if (typeof req.body === 'string') {
    return JSON.parse(req.body || '{}') as T
  }
  return ((req.body || {}) as unknown) as T
}

export async function readRawBody(req: VercelRequest): Promise<string> {
  if (typeof req.body === 'string') return req.body
  if (Buffer.isBuffer(req.body)) return req.body.toString('utf8')
  const chunks: Uint8Array[] = []
  for await (const chunk of req) {
    chunks.push(
      typeof chunk === 'string'
        ? new Uint8Array(Buffer.from(chunk, 'utf8'))
        : new Uint8Array(chunk as Uint8Array)
    )
  }
  return Buffer.concat(chunks).toString('utf8')
}

/**
 * Calls a Supabase PostgreSQL RPC function using `SUPABASE_SERVICE_ROLE_KEY`.
 */
export async function supabaseRpc<T = unknown>(
  fnName: string,
  params: Record<string, unknown>
): Promise<T> {
  const baseUrl = getSupabaseUrl()
  const serviceKey = getSupabaseServiceKey()
  const res = await fetch(`${baseUrl}/rest/v1/rpc/${fnName}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...buildSupabaseServiceHeaders(serviceKey)
    },
    body: JSON.stringify(params)
  })
  const text = await res.text()
  if (!res.ok) {
    throw new Error(`Supabase RPC ${fnName} failed (${res.status}): ${text.slice(0, 240)}`)
  }
  return (text ? JSON.parse(text) : null) as T
}

/**
 * Performs a Supabase PostgREST table request using `SUPABASE_SERVICE_ROLE_KEY`.
 */
export async function supabaseRest<T = unknown>(
  pathWithQuery: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
    body?: unknown
    prefer?: string
  } = {}
): Promise<T> {
  const baseUrl = getSupabaseUrl()
  const serviceKey = getSupabaseServiceKey()
  const headers: Record<string, string> = buildSupabaseServiceHeaders(serviceKey)
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  if (options.prefer) {
    headers.Prefer = options.prefer
  }
  const res = await fetch(`${baseUrl}/rest/v1/${pathWithQuery.replace(/^\/+/, '')}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined
  })
  const text = await res.text()
  if (!res.ok) {
    throw new Error(`Supabase REST ${pathWithQuery} failed (${res.status}): ${text.slice(0, 240)}`)
  }
  return (text ? JSON.parse(text) : null) as T
}

/**
 * Validates a Supabase user JWT (`Authorization: Bearer <jwt>`) against Supabase Auth
 * and returns `{ id, email }` if valid, or `null` if invalid/not a Supabase JWT.
 */
export async function verifySupabaseUserJwt(
  bearerToken: string
): Promise<{ id: string; email: string } | null> {
  const token = bearerToken.trim()
  if (!token || token.startsWith(DEVICE_TOKEN_PREFIX)) return null
  const baseUrl = getFirstEnv('SUPABASE_URL', 'VITE_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL').replace(/\/+$/, '')
  const serviceKey = getFirstEnv('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_KEY')
  if (!baseUrl || !serviceKey) return null

  try {
    const res = await fetch(`${baseUrl}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${token}`
      }
    })
    if (!res.ok) return null
    const data = (await res.json()) as { id?: string; email?: string }
    if (!data?.id) return null
    return { id: data.id, email: (data.email || '').trim().toLowerCase() }
  } catch {
    return null
  }
}

export function extractBearerToken(req: VercelRequest): string {
  const raw = req.headers.authorization || ''
  const match = raw.match(/^Bearer\s+(.+)$/i)
  return match ? match[1].trim() : ''
}

/**
 * Verifies Polar.sh Standard Webhooks HMAC-SHA256 signature (`webhook-id`,
 * `webhook-timestamp`, `webhook-signature`) with 5-minute replay protection.
 */
export function verifyPolarWebhookSignature(
  rawBody: string,
  headers: VercelRequest['headers'],
  secret: string
): boolean {
  const msgId = String(headers['webhook-id'] || '').trim()
  const msgTimestamp = String(headers['webhook-timestamp'] || '').trim()
  const msgSignature = String(headers['webhook-signature'] || '').trim()
  if (!msgId || !msgTimestamp || !msgSignature || !secret) {
    return false
  }

  const tsSec = Number.parseInt(msgTimestamp, 10)
  if (!Number.isFinite(tsSec)) return false
  const nowSec = Math.floor(Date.now() / 1000)
  if (Math.abs(nowSec - tsSec) > 300) {
    return false
  }

  // Standard Webhooks secrets may be prefixed with `polar_whs_` or `whsec_`.
  // Try both raw UTF-8 secret and base64-decoded suffix for maximum compatibility.
  const signedPayload = `${msgId}.${msgTimestamp}.${rawBody}`
  const candidateKeys: Uint8Array[] = [new Uint8Array(Buffer.from(secret, 'utf8'))]
  const stripped = secret.replace(/^(?:polar_whs_|whsec_)/, '')
  if (stripped && stripped !== secret) {
    candidateKeys.push(new Uint8Array(Buffer.from(stripped, 'utf8')))
    try {
      const b64 = Buffer.from(stripped, 'base64')
      if (b64.length > 0) candidateKeys.push(new Uint8Array(b64))
    } catch {
      // ignore
    }
  }

  const providedSigs = msgSignature
    .split(/\s+/)
    .map((part) => part.trim())
    .filter((part) => part.startsWith('v1,'))
    .map((part) => part.slice(3))

  if (providedSigs.length === 0) return false

  for (const key of candidateKeys) {
    const expected = crypto.createHmac('sha256', key).update(signedPayload, 'utf8').digest('base64')
    const expectedBuf = new Uint8Array(Buffer.from(expected, 'utf8'))
    for (const sig of providedSigs) {
      const providedBuf = new Uint8Array(Buffer.from(sig, 'utf8'))
      if (
        providedBuf.length === expectedBuf.length &&
        crypto.timingSafeEqual(providedBuf, expectedBuf)
      ) {
        return true
      }
    }
  }

  return false
}
