import type { VercelRequest } from '@vercel/node'
import {
  DEVICE_TOKEN_PREFIX,
  extractBearerToken,
  getClientIp,
  hashIpForGuestLimit,
  isValidUuid,
  sanitizeDeviceId,
  sha256Hex,
  supabaseRest,
  supabaseRpc,
  verifySupabaseUserJwt
} from './_lib'

interface EntitlementResponse {
  allowed: boolean
  reason?: string
  tier: string
  is_admin: boolean
  is_unlimited: boolean
  tokens_remaining: number
}

export interface VoiceAuthResult {
  authorized: boolean
  status: number
  error?: string
  code?: string
}

/**
 * Verifies that a `/api/pro/asr` or `/api/pro/tts` caller is an authorized
 * Lumina Pro / signed-in user / Polar device / active guest with remaining quota.
 */
export async function authorizeVoiceCaller(req: VercelRequest): Promise<VoiceAuthResult> {
  const bearer = extractBearerToken(req)
  const deviceId = sanitizeDeviceId(req.headers['x-lumina-device-id'])
  const rawGuestId = String(req.headers['x-lumina-guest-id'] || '').trim()
  const guestId = isValidUuid(rawGuestId) ? rawGuestId : null

  // 1. Signed-in Supabase user (exact match with `chat.ts`)
  if (bearer && !bearer.startsWith(DEVICE_TOKEN_PREFIX)) {
    const supaUser = await verifySupabaseUserJwt(bearer)
    if (!supaUser) {
      return {
        authorized: false,
        status: 401,
        error: 'Session expired. Refreshing authentication…',
        code: 'TOKEN_EXPIRED'
      }
    }
    const ent = await supabaseRpc<EntitlementResponse>('get_desktop_ai_entitlement', {
      p_device_id: deviceId,
      p_user_id: supaUser.id
    })
    if (ent.reason === 'suspended') {
      return { authorized: false, status: 403, error: 'Account suspended.', code: 'SUSPENDED' }
    }
    let isUnlimited = Boolean(ent.is_admin || ent.is_unlimited)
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
    if (!isUnlimited && Number(ent.tokens_remaining || 0) <= 0) {
      return {
        authorized: false,
        status: 402,
        error: 'No Lumina AI tokens remaining. Upgrade to Lumina Pro to continue.',
        code: 'QUOTA_EXCEEDED'
      }
    }
    return { authorized: true, status: 200 }
  }

  // 2. Polar Pro Desktop Device (`lum_dev_...` + `X-Lumina-Device-Id`)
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
      if (ent.reason === 'suspended') {
        return { authorized: false, status: 403, error: 'Device suspended.', code: 'SUSPENDED' }
      }
      if (!ent.is_unlimited && Number(ent.tokens_remaining || 0) <= 0) {
        return {
          authorized: false,
          status: 402,
          error: 'No Lumina AI tokens remaining. Upgrade to Lumina Pro to continue.',
          code: 'QUOTA_EXCEEDED'
        }
      }
      return { authorized: true, status: 200 }
    }
  }

  // 3. Guest trial check
  if (guestId) {
    const ipHash = hashIpForGuestLimit(getClientIp(req))
    const check = await supabaseRpc<{ effective_remaining?: number }>('deduct_guest_tokens', {
      p_guest_id: guestId,
      p_ip_hash: ipHash,
      p_tokens: 0
    })
    if (Number(check?.effective_remaining ?? 0) > 0) {
      return { authorized: true, status: 200 }
    }
    return {
      authorized: false,
      status: 402,
      error: 'Free guest trial limit reached. Sign in or upgrade to Lumina Pro.',
      code: 'QUOTA_EXCEEDED'
    }
  }

  return {
    authorized: false,
    status: 401,
    error: 'Authentication or guest session ID is required.',
    code: 'UNAUTHORIZED'
  }
}
