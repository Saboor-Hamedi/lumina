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
 * POST /api/pro/portal
 *
 * Creates a Polar.sh Customer Portal session for the caller so active or
 * canceling Lumina Pro subscribers can manage billing, update payment method,
 * view invoices, or cancel/reactivate directly inside Polar's hosted portal.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  setCors(res, 'POST, OPTIONS')
  res.setHeader('Cache-Control', 'no-store')
  if (req.method === 'OPTIONS') return res.status(204).end()
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  try {
    const polarToken = requireEnv('POLAR_ACCESS_TOKEN')
    const polarApiBase = (getEnv('POLAR_API_BASE') || 'https://api.polar.sh').replace(/\/+$/, '')

    const body = parseJsonBody<{ deviceId?: string; email?: string }>(req)
    const deviceId = sanitizeDeviceId(body.deviceId || req.headers['x-lumina-device-id'])
    const bearer = extractBearerToken(req)
    const supaUser = bearer ? await verifySupabaseUserJwt(bearer) : null
    const email = (supaUser?.email || (typeof body.email === 'string' ? body.email : ''))
      .trim()
      .toLowerCase()

    // Look up polar_customer_id from desktop_devices (by deviceId or email) or subscriptions
    let polarCustomerId: string | null = null

    if (deviceId) {
      const rows = await supabaseRest<Array<{ polar_customer_id?: string | null }>>(
        `desktop_devices?device_id=eq.${encodeURIComponent(deviceId)}&polar_customer_id=not.is.null&select=polar_customer_id&limit=1`
      ).catch(() => [])
      polarCustomerId = rows?.[0]?.polar_customer_id || null
    }

    if (!polarCustomerId && email) {
      const rows = await supabaseRest<Array<{ polar_customer_id?: string | null }>>(
        `desktop_devices?email=ilike.${encodeURIComponent(email)}&polar_customer_id=not.is.null&order=updated_at.desc&select=polar_customer_id&limit=1`
      ).catch(() => [])
      polarCustomerId = rows?.[0]?.polar_customer_id || null
    }

    if (!polarCustomerId && supaUser?.id) {
      const rows = await supabaseRest<Array<{ polar_customer_id?: string | null }>>(
        `subscriptions?user_id=eq.${encodeURIComponent(supaUser.id)}&polar_customer_id=not.is.null&order=created_at.desc&select=polar_customer_id&limit=1`
      ).catch(() => [])
      polarCustomerId = rows?.[0]?.polar_customer_id || null
    }

    if (!polarCustomerId) {
      return res.status(404).json({
        error: 'No billing profile found for this account yet.'
      })
    }

    const portalRes = await fetch(`${polarApiBase}/v1/customer-sessions/`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${polarToken}`
      },
      body: JSON.stringify({
        customer_id: polarCustomerId
      })
    })

    const portalText = await portalRes.text().catch(() => '')
    if (!portalRes.ok) {
      console.error('[lumina-pro] polar portal failed:', portalRes.status, portalText.slice(0, 240))
      return res.status(503).json({
        error: 'Billing portal is temporarily unavailable. Please try again in a moment.'
      })
    }

    const data = JSON.parse(portalText || '{}') as { customer_portal_url?: string }
    if (!data?.customer_portal_url) {
      return res.status(503).json({
        error: 'Billing portal is temporarily unavailable. Please try again in a moment.'
      })
    }

    return res.status(200).json({ portalUrl: data.customer_portal_url })
  } catch (err: any) {
    console.error('[lumina-pro] portal error:', err)
    return res.status(503).json({
      error: 'Billing portal is temporarily unavailable. Please try again in a moment.'
    })
  }
}
