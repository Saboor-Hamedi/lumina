import type { VercelRequest, VercelResponse } from '@vercel/node'
import {
  extractBearerToken,
  generateDeviceToken,
  getClientIp,
  hashIpForGuestLimit,
  isValidUuid,
  sanitizeDeviceId,
  setCors,
  supabaseRest,
  supabaseRpc,
  verifySupabaseUserJwt
} from './_lib'

interface DesktopEntitlement {
  allowed: boolean
  reason?: string
  tier: 'guest' | 'free' | 'pro' | 'enterprise'
  is_admin: boolean
  is_unlimited: boolean
  tokens_remaining: number
  email?: string | null
  status?: string
  current_period_end?: string | null
}

/**
 * GET /api/pro/status?deviceId=<id>&guestId=<uuid>
 *
 * Returns the caller's live Lumina AI entitlement (`guest` 20k, signed-in `free` 250k,
 * Polar `pro` 5M/mo, or `admin` UNLIMITED).
 *
 * Auto-Activation (Zero Copy-Paste):
 * When Lumina Desktop polls this endpoint after opening the Polar checkout / QR code
 * and `desktop_devices.status` has flipped to `'active'` without a `device_token_hash`
 * yet, this endpoint atomically mints a `lum_dev_...` bearer token, stores its SHA-256
 * hash in `desktop_devices`, and returns `deviceToken` once so the desktop app unlocks
 * Lumina Pro automatically.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  setCors(res, 'GET, OPTIONS')
  res.setHeader('Cache-Control', 'no-store')
  if (req.method === 'OPTIONS') return res.status(204).end()
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' })

  try {
    const rawDeviceId = Array.isArray(req.query?.deviceId)
      ? req.query.deviceId[0]
      : req.query?.deviceId || req.headers['x-lumina-device-id']
    const rawGuestId = Array.isArray(req.query?.guestId)
      ? req.query.guestId[0]
      : req.query?.guestId || req.headers['x-lumina-guest-id']

    const deviceId = sanitizeDeviceId(rawDeviceId)
    const guestId =
      typeof rawGuestId === 'string' && isValidUuid(rawGuestId) ? rawGuestId.trim() : null

    const bearer = extractBearerToken(req)
    const supaUser = bearer ? await verifySupabaseUserJwt(bearer) : null

    // If a signed-in user also sent a `deviceId`, link the device to their profile so
    // admin / Pro / 250k balance applies seamlessly on this machine.
    if (supaUser && deviceId) {
      await supabaseRest('desktop_devices?on_conflict=device_id', {
        method: 'POST',
        prefer: 'resolution=merge-duplicates,return=minimal',
        body: {
          device_id: deviceId,
          user_id: supaUser.id,
          email: supaUser.email || null,
          last_seen_at: new Date().toISOString()
        }
      }).catch(() => {})
    }

    const entitlement = await supabaseRpc<DesktopEntitlement>('get_desktop_ai_entitlement', {
      p_device_id: deviceId,
      p_user_id: supaUser?.id || null
    })

    // If unauthenticated guest, report their real guest/IP trial balance (20k / 25k IP daily).
    if (entitlement.tier === 'guest' && guestId) {
      const ipHash = hashIpForGuestLimit(getClientIp(req))
      const guestCheck = await supabaseRpc<{ effective_remaining?: number }>(
        'deduct_guest_tokens',
        {
          p_guest_id: guestId,
          p_ip_hash: ipHash,
          p_tokens: 0
        }
      )
      const rem = guestCheck?.effective_remaining ?? 20000
      return res.status(200).json({
        allowed: rem > 0,
        tier: 'guest',
        isAdmin: false,
        isUnlimited: false,
        tokensRemaining: rem,
        status: 'guest'
      })
    }

    // One-time automatic device token minting right after Polar webhook activates `device_id`.
    let mintedDeviceToken: string | undefined
    if (deviceId && entitlement.status === 'active' && entitlement.tier === 'pro') {
      const rows = await supabaseRest<Array<{ device_token_hash?: string | null }>>(
        `desktop_devices?device_id=eq.${encodeURIComponent(deviceId)}&select=device_token_hash&limit=1`
      )
      if (rows?.[0] && !rows[0].device_token_hash) {
        const token = generateDeviceToken()
        const claimed = await supabaseRest<Array<{ device_id: string }>>(
          `desktop_devices?device_id=eq.${encodeURIComponent(deviceId)}&device_token_hash=is.null`,
          {
            method: 'PATCH',
            prefer: 'return=representation',
            body: {
              device_token_hash: token.hash,
              last_seen_at: new Date().toISOString()
            }
          }
        )
        if (claimed && claimed.length > 0) {
          mintedDeviceToken = token.raw
        }
      }
    }

    return res.status(200).json({
      allowed: Boolean(entitlement.allowed),
      reason: entitlement.reason || null,
      tier: entitlement.tier,
      isAdmin: Boolean(entitlement.is_admin),
      isUnlimited: Boolean(entitlement.is_unlimited),
      tokensRemaining: entitlement.tokens_remaining,
      email: entitlement.email || null,
      status: entitlement.status || 'active',
      currentPeriodEnd: entitlement.current_period_end || null,
      ...(mintedDeviceToken ? { deviceToken: mintedDeviceToken } : {})
    })
  } catch (err: any) {
    console.error('[lumina-pro] status error:', err)
    return res
      .status(503)
      .json({ error: 'Lumina AI is temporarily unavailable. Please try again shortly.' })
  }
}
