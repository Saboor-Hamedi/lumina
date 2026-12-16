import type { VercelRequest, VercelResponse } from '@vercel/node'
import {
  readRawBody,
  requireEnv,
  sanitizeDeviceId,
  supabaseRpc,
  verifyPolarWebhookSignature
} from './_lib'

// Disable Vercel's default body parser so we can verify Polar's HMAC signature over the exact raw bytes.
export const config = {
  api: {
    bodyParser: false
  }
}

interface PolarWebhookEvent {
  type?: string
  data?: {
    id?: string
    status?: string
    customer_id?: string
    product_id?: string
    subscription_id?: string
    current_period_start?: string | null
    current_period_end?: string | null
    cancel_at_period_end?: boolean
    customer?: {
      id?: string
      email?: string
    }
    customer_email?: string
    email?: string
    metadata?: Record<string, unknown>
    subscription?: {
      id?: string
      status?: string
      product_id?: string
      current_period_start?: string | null
      current_period_end?: string | null
      cancel_at_period_end?: boolean
    }
  }
}

/**
 * POST /api/pro/webhook
 *
 * Polar.sh Webhook receiver. Register `https://share.luminatabula.com/api/pro/webhook`
 * in Polar Dashboard -> Settings -> Webhooks for:
 *   - subscription.created, subscription.active, subscription.updated
 *   - subscription.canceled, subscription.revoked
 *   - order.paid
 *
 * Calls `public.sync_polar_subscription(...)` in Supabase to update `profiles`,
 * `subscriptions`, `user_balances` (5M tokens/mo), and `desktop_devices` (auto-activating
 * the originating `device_id` with zero copy-paste).
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  try {
    const webhookSecret = requireEnv('POLAR_WEBHOOK_SECRET')
    const rawBody = await readRawBody(req)

    if (!verifyPolarWebhookSignature(rawBody, req.headers, webhookSecret)) {
      return res.status(401).json({ error: 'Invalid Polar webhook signature' })
    }

    const event = JSON.parse(rawBody) as PolarWebhookEvent
    const eventType = String(event?.type || '')
    const data = event?.data || {}

    const handledEvents = new Set([
      'subscription.created',
      'subscription.active',
      'subscription.updated',
      'subscription.canceled',
      'subscription.revoked',
      'order.paid'
    ])

    if (!handledEvents.has(eventType)) {
      return res.status(200).json({ ok: true, ignored: eventType })
    }

    const subObj = data.subscription
    const polarSubId =
      (eventType.startsWith('subscription.') ? data.id : data.subscription_id || subObj?.id) ||
      data.id ||
      ''

    const polarCustomerId = data.customer_id || data.customer?.id || null
    const polarProductId = data.product_id || subObj?.product_id || null
    const email = (data.customer?.email || data.customer_email || data.email || '')
      .trim()
      .toLowerCase()
    const deviceId = sanitizeDeviceId(data.metadata?.device_id)

    let normalizedStatus = String(data.status || subObj?.status || '').toLowerCase()
    if (
      eventType === 'subscription.active' ||
      eventType === 'order.paid' ||
      normalizedStatus === 'trialing'
    ) {
      normalizedStatus = 'active'
    } else if (eventType === 'subscription.revoked') {
      normalizedStatus = 'revoked'
    } else if (eventType === 'subscription.canceled') {
      normalizedStatus = 'canceled'
    } else if (eventType === 'subscription.created' && !normalizedStatus) {
      normalizedStatus = 'active'
    }

    const periodStart = data.current_period_start || subObj?.current_period_start || null
    const periodEnd = data.current_period_end || subObj?.current_period_end || null
    const cancelAtPeriodEnd = Boolean(
      data.cancel_at_period_end ?? subObj?.cancel_at_period_end ?? false
    )

    const result = await supabaseRpc('sync_polar_subscription', {
      p_polar_subscription_id: polarSubId || null,
      p_polar_customer_id: polarCustomerId,
      p_polar_product_id: polarProductId,
      p_email: email || null,
      p_status: normalizedStatus || 'active',
      p_current_period_start: periodStart,
      p_current_period_end: periodEnd,
      p_cancel_at_period_end: cancelAtPeriodEnd,
      p_device_id: deviceId,
      p_monthly_tokens: 5000000,
      p_max_devices: 3
    })

    return res.status(200).json({ ok: true, event: eventType, result })
  } catch (err: any) {
    console.error('[lumina-pro] webhook error:', err)
    return res.status(500).json({ error: 'Webhook processing failed' })
  }
}
