import type { VercelRequest, VercelResponse } from '@vercel/node'
import {
  getEnv,
  parseJsonBody,
  requireEnv,
  sanitizeDeviceId,
  setCors,
  supabaseRest
} from './_lib'

/**
 * POST /api/pro/checkout
 *
 * Creates a Polar.sh Checkout session tagged with `metadata: { device_id }`.
 * Lumina Desktop displays both an "Upgrade in Browser" button and a QR code for
 * the returned `checkoutUrl` so the user can pay on desktop or phone (Apple Pay /
 * Google Pay) and have Lumina Pro auto-activate with zero license-key copy-paste.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  setCors(res, 'POST, OPTIONS')
  if (req.method === 'OPTIONS') return res.status(204).end()
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  try {
    const polarToken = requireEnv('POLAR_ACCESS_TOKEN')
    const productId = requireEnv('POLAR_PRO_PRODUCT_ID')
    const polarApiBase = (getEnv('POLAR_API_BASE') || 'https://api.polar.sh').replace(/\/+$/, '')

    const body = parseJsonBody<{
      deviceId?: string
      email?: string
      deviceName?: string
      platform?: string
    }>(req)

    const deviceId = sanitizeDeviceId(body.deviceId)
    if (!deviceId) {
      return res.status(400).json({ error: 'Valid deviceId (8–128 chars) is required' })
    }

    const email =
      typeof body.email === 'string' && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(body.email.trim())
        ? body.email.trim().toLowerCase()
        : undefined
    const deviceName =
      typeof body.deviceName === 'string' ? body.deviceName.trim().slice(0, 80) : undefined
    const platform =
      typeof body.platform === 'string' ? body.platform.trim().slice(0, 32) : undefined

    // Register the device row as `pending` if it doesn't exist yet (ignore duplicates so an
    // already-active device is never downgraded).
    await supabaseRest('desktop_devices?on_conflict=device_id', {
      method: 'POST',
      prefer: 'resolution=ignore-duplicates,return=minimal',
      body: {
        device_id: deviceId,
        email: email || null,
        device_name: deviceName || null,
        platform: platform || null,
        status: 'pending'
      }
    })

    const host =
      getEnv('PUBLIC_SHARE_HOST') ||
      (req.headers['x-forwarded-host'] as string) ||
      req.headers.host ||
      'share.luminatabula.com'
    const proto = host.startsWith('localhost') ? 'http' : 'https'
    const successUrl = `${proto}://${host}/api/pro/success?checkout_id={CHECKOUT_ID}`

    const checkoutPayload: Record<string, unknown> = {
      products: [productId],
      success_url: successUrl,
      metadata: {
        device_id: deviceId,
        source: 'lumina-desktop'
      }
    }
    if (email) {
      checkoutPayload.customer_email = email
    }

    const polarRes = await fetch(`${polarApiBase}/v1/checkouts/`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${polarToken}`
      },
      body: JSON.stringify(checkoutPayload),
      signal: AbortSignal.timeout(12000)
    })

    const polarText = await polarRes.text()
    if (!polarRes.ok) {
      console.error('[lumina-pro] polar checkout failed:', polarRes.status, polarText.slice(0, 300))
      return res.status(503).json({
        error: 'Checkout is temporarily unavailable. Please try again in a moment.'
      })
    }

    const polarData = JSON.parse(polarText) as { id?: string; url?: string }
    if (!polarData?.url) {
      console.error('[lumina-pro] polar checkout missing url')
      return res
        .status(503)
        .json({ error: 'Checkout is temporarily unavailable. Please try again in a moment.' })
    }

    return res.status(200).json({
      checkoutId: polarData.id || null,
      checkoutUrl: polarData.url,
      deviceId
    })
  } catch (err: any) {
    console.error('[lumina-pro] checkout error:', err)
    return res
      .status(503)
      .json({ error: 'Checkout is temporarily unavailable. Please try again in a moment.' })
  }
}
