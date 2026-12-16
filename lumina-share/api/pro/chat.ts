import type { VercelRequest, VercelResponse } from '@vercel/node'
import {
  DEVICE_TOKEN_PREFIX,
  extractBearerToken,
  getClientIp,
  hashIpForGuestLimit,
  isValidUuid,
  parseJsonBody,
  requireEnv,
  sanitizeDeviceId,
  setCors,
  sha256Hex,
  supabaseRest,
  supabaseRpc,
  verifySupabaseUserJwt
} from './_lib'

const DEEPSEEK_CHAT_URL = 'https://api.deepseek.com/chat/completions'
const ALLOWED_DEEPSEEK_MODELS = new Set(['deepseek-chat', 'deepseek-reasoner'])

type CallerIdentity =
  | { kind: 'user'; userId: string; isUnlimited: boolean; tier: string; tokensRemaining: number }
  | {
      kind: 'device'
      deviceId: string
      userId: string | null
      isUnlimited: boolean
      tier: string
      tokensRemaining: number
    }
  | { kind: 'guest'; guestId: string; ipHash: string; tokensRemaining: number }

interface EntitlementResponse {
  allowed: boolean
  reason?: string
  tier: string
  is_admin: boolean
  is_unlimited: boolean
  tokens_remaining: number
}

/**
 * POST /api/pro/chat
 *
 * Managed Lumina AI streaming proxy backed by `DEEPSEEK_API_KEY_POLAR` (never exposed
 * to the desktop app). OpenAI-compatible request/response format so Lumina Desktop's
 * AI provider can stream chat + tool calls seamlessly.
 *
 * Authentication & Quota Priority:
 *   1. Signed-in Supabase User (`Authorization: Bearer <supabase_jwt>`)
 *      -> Admin (`role = 'admin'`): UNLIMITED (never deducted)
 *      -> Free (250k) / Pro (5M/mo): metered via `public.deduct_user_tokens`
 *   2. Polar Pro Desktop Device (`Authorization: Bearer lum_dev_...` + `X-Lumina-Device-Id`)
 *      -> Verified against `desktop_devices.device_token_hash`
 *      -> Metered via `public.deduct_desktop_device_tokens`
 *   3. No-login Guest (`X-Lumina-Guest-Id: <uuid>`)
 *      -> Starter trial: 20k per guest / 25k per 24h IP cap via `public.deduct_guest_tokens`
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  setCors(res, 'POST, OPTIONS')
  if (req.method === 'OPTIONS') return res.status(204).end()
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  try {
    const deepseekKey = requireEnv('DEEPSEEK_API_KEY_POLAR', 'DEEPSEEK_API_KEY')
    const bearer = extractBearerToken(req)
    const deviceId = sanitizeDeviceId(req.headers['x-lumina-device-id'])
    const rawGuestId = String(req.headers['x-lumina-guest-id'] || '').trim()
    const guestId = isValidUuid(rawGuestId) ? rawGuestId : null

    const caller = await resolveCaller(req, bearer, deviceId, guestId)
    if (!caller) {
      return res.status(401).json({
        error: 'Authentication or guest session ID is required.',
        code: 'UNAUTHORIZED'
      })
    }

    if (caller.kind !== 'guest' && !caller.isUnlimited && caller.tokensRemaining <= 0) {
      return res.status(402).json({
        error: 'You have used all available Lumina AI tokens. Upgrade to Lumina Pro to continue.',
        code: 'QUOTA_EXCEEDED',
        tier: caller.tier,
        tokensRemaining: 0
      })
    }

    if (caller.kind === 'guest' && caller.tokensRemaining <= 0) {
      return res.status(402).json({
        error:
          'Free guest trial limit reached. Sign in for 250,000 free tokens or upgrade to Lumina Pro.',
        code: 'QUOTA_EXCEEDED',
        tier: 'guest',
        tokensRemaining: 0
      })
    }

    const body = parseJsonBody<Record<string, unknown>>(req)
    const requestedModel = typeof body.model === 'string' ? body.model.trim() : 'deepseek-chat'
    const model = ALLOWED_DEEPSEEK_MODELS.has(requestedModel) ? requestedModel : 'deepseek-chat'
    const stream = body.stream !== false

    const upstreamPayload: Record<string, unknown> = {
      ...body,
      model,
      stream
    }
    if (stream) {
      upstreamPayload.stream_options = { include_usage: true }
    }

    const upstream = await fetch(DEEPSEEK_CHAT_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${deepseekKey}`
      },
      body: JSON.stringify(upstreamPayload)
    })

    if (!upstream.ok) {
      const errText = await upstream.text().catch(() => '')
      console.error('[lumina-pro] upstream error:', upstream.status, errText.slice(0, 300))
      return res.status(503).json({
        error: 'Lumina AI is temporarily busy. Please try again in a moment.'
      })
    }

    // Non-streaming JSON mode
    if (!stream) {
      const data = (await upstream.json()) as {
        usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number }
      }
      const promptTokens = Number(data?.usage?.prompt_tokens || 0)
      const completionTokens = Number(data?.usage?.completion_tokens || 0)
      const totalTokens = Number(data?.usage?.total_tokens || promptTokens + completionTokens)
      await recordUsage(caller, model, promptTokens, completionTokens, Math.max(1, totalTokens))
      return res.status(200).json(data)
    }

    // Streaming SSE mode: pipe chunks directly to Lumina Desktop and capture final `usage`.
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
    res.setHeader('Cache-Control', 'no-cache, no-transform')
    res.setHeader('Connection', 'keep-alive')
    res.status(200)

    const reader = upstream.body?.getReader()
    if (!reader) {
      res.end()
      return
    }

    const decoder = new TextDecoder()
    let lineBuffer = ''
    let promptTokens = 0
    let completionTokens = 0
    let totalTokens = 0
    let streamedChars = 0

    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        const chunkText = decoder.decode(value, { stream: true })
        res.write(chunkText)
        streamedChars += chunkText.length

        lineBuffer += chunkText
        const lines = lineBuffer.split('\n')
        lineBuffer = lines.pop() || ''

        for (const rawLine of lines) {
          const line = rawLine.trim()
          if (!line.startsWith('data:')) continue
          const jsonStr = line.slice(5).trim()
          if (!jsonStr || jsonStr === '[DONE]') continue
          if (!jsonStr.includes('"usage"')) continue
          try {
            const parsed = JSON.parse(jsonStr) as {
              usage?: {
                prompt_tokens?: number
                completion_tokens?: number
                total_tokens?: number
              }
            }
            if (parsed.usage) {
              promptTokens = Number(parsed.usage.prompt_tokens || promptTokens)
              completionTokens = Number(parsed.usage.completion_tokens || completionTokens)
              totalTokens = Number(
                parsed.usage.total_tokens || promptTokens + completionTokens || totalTokens
              )
            }
          } catch {
            // ignore partial SSE JSON
          }
        }
      }
    } finally {
      res.end()
      // Never deduct tokens if the stream failed/aborted before producing any output.
      if (totalTokens > 0 || streamedChars > 0) {
        const fallbackEstimate = Math.max(1, Math.ceil(streamedChars / 4))
        const billedTokens = totalTokens > 0 ? totalTokens : fallbackEstimate
        await recordUsage(caller, model, promptTokens, completionTokens, billedTokens).catch((e) =>
          console.error('[lumina-pro] usage deduction failed:', e)
        )
      }
    }
  } catch (err: any) {
    console.error('[lumina-pro] chat proxy error:', err)
    if (!res.headersSent) {
      return res
        .status(503)
        .json({ error: 'Lumina AI is temporarily unavailable. Please try again in a moment.' })
    }
    res.end()
  }
}

async function resolveCaller(
  req: VercelRequest,
  bearer: string,
  deviceId: string | null,
  guestId: string | null
): Promise<CallerIdentity | null> {
  // 1. Signed-in Supabase user JWT (Admin = Unlimited, Free = 250k, Pro = 5M)
  if (bearer && !bearer.startsWith(DEVICE_TOKEN_PREFIX)) {
    const supaUser = await verifySupabaseUserJwt(bearer)
    if (supaUser) {
      const ent = await supabaseRpc<EntitlementResponse>('get_desktop_ai_entitlement', {
        p_device_id: deviceId,
        p_user_id: supaUser.id
      })
      if (ent.reason === 'suspended') return null

      // Safety net: ensure active Admin profiles are always recognized as unlimited
      let isUnlimited = Boolean(ent.is_unlimited || ent.is_admin)
      if (!isUnlimited) {
        const adminRows = await supabaseRest<
          Array<{ role?: string | null; is_suspended?: boolean | null }>
        >(`profiles?id=eq.${encodeURIComponent(supaUser.id)}&select=role,is_suspended&limit=1`).catch(
          () => []
        )
        if (adminRows?.[0]?.role === 'admin' && !adminRows?.[0]?.is_suspended) {
          isUnlimited = true
        }
      }

      return {
        kind: 'user',
        userId: supaUser.id,
        isUnlimited,
        tier: isUnlimited ? 'enterprise' : ent.tier || 'free',
        tokensRemaining: isUnlimited ? 2147483647 : Number(ent.tokens_remaining || 0)
      }
    }
  }

  // 2. Polar Pro activated Desktop Device (`lum_dev_...` + `X-Lumina-Device-Id`)
  if (bearer && bearer.startsWith(DEVICE_TOKEN_PREFIX) && deviceId) {
    const tokenHash = sha256Hex(bearer)
    const rows = await supabaseRest<
      Array<{ device_id: string; user_id: string | null; status: string }>
    >(
      `desktop_devices?device_id=eq.${encodeURIComponent(deviceId)}&device_token_hash=eq.${encodeURIComponent(tokenHash)}&select=device_id,user_id,status&limit=1`
    )
    const row = rows?.[0]
    if (row && row.status === 'active') {
      const ent = await supabaseRpc<EntitlementResponse>('get_desktop_ai_entitlement', {
        p_device_id: deviceId,
        p_user_id: row.user_id
      })
      if (ent.reason === 'suspended') return null
      return {
        kind: 'device',
        deviceId,
        userId: row.user_id,
        isUnlimited: Boolean(ent.is_unlimited),
        tier: ent.tier || 'pro',
        tokensRemaining: Number(ent.tokens_remaining || 0)
      }
    }
  }

  // 3. No-login Guest starter trial (20k per guest / 25k per 24h IP cap)
  if (guestId) {
    const ipHash = hashIpForGuestLimit(getClientIp(req))
    const check = await supabaseRpc<{ effective_remaining?: number }>('deduct_guest_tokens', {
      p_guest_id: guestId,
      p_ip_hash: ipHash,
      p_tokens: 0
    })
    return {
      kind: 'guest',
      guestId,
      ipHash,
      tokensRemaining: Number(check?.effective_remaining ?? 0)
    }
  }

  return null
}

async function recordUsage(
  caller: CallerIdentity,
  model: string,
  inputTokens: number,
  outputTokens: number,
  totalTokens: number
): Promise<void> {
  if (caller.kind === 'guest') {
    await supabaseRpc('deduct_guest_tokens', {
      p_guest_id: caller.guestId,
      p_ip_hash: caller.ipHash,
      p_tokens: totalTokens
    })
    return
  }

  if (caller.kind === 'user') {
    // `deduct_user_tokens` automatically skips deduction for `role = 'admin'`.
    await supabaseRpc('deduct_user_tokens', {
      p_user_id: caller.userId,
      p_tokens: totalTokens
    })
    await supabaseRest('usage_ledger', {
      method: 'POST',
      prefer: 'return=minimal',
      body: {
        user_id: caller.userId,
        query_count: 1,
        input_tokens: inputTokens,
        output_tokens: outputTokens,
        model
      }
    }).catch(() => {})
    return
  }

  // Polar Pro device (deducts from linked user or standalone device; unlimited for admin).
  await supabaseRpc('deduct_desktop_device_tokens', {
    p_device_id: caller.deviceId,
    p_tokens: totalTokens
  })
  if (caller.userId) {
    await supabaseRest('usage_ledger', {
      method: 'POST',
      prefer: 'return=minimal',
      body: {
        user_id: caller.userId,
        query_count: 1,
        input_tokens: inputTokens,
        output_tokens: outputTokens,
        model
      }
    }).catch(() => {})
  }
}
