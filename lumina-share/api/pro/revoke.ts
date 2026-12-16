import type { VercelRequest, VercelResponse } from '@vercel/node'
import {
  extractBearerToken,
  getEnv,
  parseJsonBody,
  requireEnv,
  sanitizeDeviceId,
  setCors,
  supabaseRest,
  verifySupabaseUserJwt
} from './_lib'

/**
 * POST /api/pro/revoke
 *
 * Admin-only endpoint called by the Tabula Admin Dashboard when an administrator
 * revokes a user's Lumina Pro subscription.
 *
 * 1. Verifies the caller's Supabase JWT belongs to an active `role = 'admin'` profile.
 * 2. Finds all `polar_subscription_id` values associated with the target email/device
 *    in `desktop_devices` and `subscriptions`.
 * 3. Immediately revokes each subscription in Polar.sh (`DELETE /v1/subscriptions/{id}`)
 *    so Polar & Supabase stay 100% in sync and the user can immediately subscribe again
 *    without hitting Polar's "You already have an active subscription" block.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  setCors(res, 'POST, OPTIONS')
  res.setHeader('Cache-Control', 'no-store')
  if (req.method === 'OPTIONS') return res.status(204).end()
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  try {
    const bearer = extractBearerToken(req)
    const caller = bearer ? await verifySupabaseUserJwt(bearer) : null
    if (!caller?.id) {
      return res.status(401).json({ error: 'Admin authentication required.' })
    }

    // Verify caller is an active admin in public.profiles
    const adminRows = await supabaseRest<Array<{ role?: string | null; is_suspended?: boolean }>>(
      `profiles?id=eq.${encodeURIComponent(caller.id)}&select=role,is_suspended&limit=1`
    )
    const adminProfile = adminRows?.[0]
    if (!adminProfile || adminProfile.role !== 'admin' || adminProfile.is_suspended) {
      return res.status(403).json({ error: 'Administrator privileges required.' })
    }

    const body = parseJsonBody<{ email?: string; deviceId?: string; userId?: string }>(req)
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    const deviceId = sanitizeDeviceId(body.deviceId)
    const userId = typeof body.userId === 'string' ? body.userId.trim() : ''

    if (!email && !deviceId && !userId) {
      return res.status(400).json({ error: 'email, deviceId, or userId is required.' })
    }

    const polarToken = requireEnv('POLAR_ACCESS_TOKEN')
    const polarApiBase = (getEnv('POLAR_API_BASE') || 'https://api.polar.sh').replace(/\/+$/, '')

    const subIds = new Set<string>()

    if (deviceId) {
      const rows = await supabaseRest<Array<{ polar_subscription_id?: string | null }>>(
        `desktop_devices?device_id=eq.${encodeURIComponent(deviceId)}&polar_subscription_id=not.is.null&select=polar_subscription_id`
      ).catch(() => [])
      for (const r of rows || []) {
        if (r.polar_subscription_id) subIds.add(r.polar_subscription_id)
      }
    }

    if (email) {
      const rows = await supabaseRest<Array<{ polar_subscription_id?: string | null }>>(
        `desktop_devices?email=ilike.${encodeURIComponent(email)}&polar_subscription_id=not.is.null&select=polar_subscription_id`
      ).catch(() => [])
      for (const r of rows || []) {
        if (r.polar_subscription_id) subIds.add(r.polar_subscription_id)
      }
    }

    if (userId) {
      const rows = await supabaseRest<Array<{ polar_subscription_id?: string | null }>>(
        `subscriptions?user_id=eq.${encodeURIComponent(userId)}&polar_subscription_id=not.is.null&select=polar_subscription_id`
      ).catch(() => [])
      for (const r of rows || []) {
        if (r.polar_subscription_id) subIds.add(r.polar_subscription_id)
      }
    }

    // Also query Polar directly by customer email as a safety net so even subscriptions
    // not yet recorded in Supabase get revoked cleanly.
    if (email) {
      try {
        const listRes = await fetch(
          `${polarApiBase}/v1/subscriptions/?active=true&limit=25`,
          {
            method: 'GET',
            headers: { Authorization: `Bearer ${polarToken}` }
          }
        )
        if (listRes.ok) {
          const listData = (await listRes.json()) as {
            items?: Array<{ id?: string; customer?: { email?: string } }>
          }
          for (const item of listData?.items || []) {
            if (item?.id && item?.customer?.email?.trim().toLowerCase() === email) {
              subIds.add(item.id)
            }
          }
        }
      } catch (err) {
        console.error('[lumina-pro] polar subscription lookup error:', err)
      }
    }

    const revoked: string[] = []
    const failed: Array<{ id: string; status: number }> = []

    for (const subId of subIds) {
      // Polar immediate revocation: DELETE /v1/subscriptions/{id}
      const delRes = await fetch(
        `${polarApiBase}/v1/subscriptions/${encodeURIComponent(subId)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${polarToken}` }
        }
      )
      if (delRes.ok || delRes.status === 404 || delRes.status === 410) {
        revoked.push(subId)
      } else {
        const errText = await delRes.text().catch(() => '')
        console.error('[lumina-pro] polar revoke failed:', subId, delRes.status, errText.slice(0, 200))
        failed.push({ id: subId, status: delRes.status })
      }
    }

    return res.status(200).json({
      ok: failed.length === 0,
      revokedCount: revoked.length,
      failedCount: failed.length
    })
  } catch (err: any) {
    console.error('[lumina-pro] admin revoke error:', err)
    return res.status(503).json({
      error: 'Could not sync revocation with billing provider right now.'
    })
  }
}
