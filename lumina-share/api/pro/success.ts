import type { VercelRequest, VercelResponse } from '@vercel/node'
import { getEnv, sanitizeDeviceId, supabaseRpc } from './_lib'

/**
 * GET /api/pro/success?checkout_id={CHECKOUT_ID}
 *
 * Branded Polar Checkout success page + instant checkout-verification fallback.
 * If Polar's webhook is delayed by a few seconds, verifying `checkout_id` directly
 * against Polar's API activates the device immediately so Lumina Desktop unlocks
 * without waiting.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  const rawCheckoutId = Array.isArray(req.query?.checkout_id)
    ? req.query.checkout_id[0]
    : req.query?.checkout_id

  if (typeof rawCheckoutId === 'string' && /^[a-zA-Z0-9_-]{8,128}$/.test(rawCheckoutId.trim())) {
    const polarToken = getEnv('POLAR_ACCESS_TOKEN')
    const polarApiBase = (getEnv('POLAR_API_BASE') || 'https://api.polar.sh').replace(/\/+$/, '')
    if (polarToken) {
      try {
        const checkoutRes = await fetch(
          `${polarApiBase}/v1/checkouts/${encodeURIComponent(rawCheckoutId.trim())}`,
          {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${polarToken}`
            }
          }
        )
        if (checkoutRes.ok) {
          const checkout = (await checkoutRes.json()) as {
            status?: string
            customer_id?: string | null
            customer_email?: string | null
            product_id?: string | null
            subscription_id?: string | null
            metadata?: Record<string, unknown>
          }
          const status = String(checkout?.status || '').toLowerCase()
          const deviceId = sanitizeDeviceId(checkout?.metadata?.device_id)
          const email = (checkout?.customer_email || '').trim().toLowerCase() || null
          if ((status === 'succeeded' || status === 'confirmed') && (deviceId || email)) {
            await supabaseRpc('sync_polar_subscription', {
              p_polar_subscription_id: checkout.subscription_id || rawCheckoutId.trim(),
              p_polar_customer_id: checkout.customer_id || null,
              p_polar_product_id: checkout.product_id || null,
              p_email: email,
              p_status: 'active',
              p_current_period_start: new Date().toISOString(),
              p_current_period_end: new Date(Date.now() + 30 * 86_400_000).toISOString(),
              p_cancel_at_period_end: false,
              p_device_id: deviceId,
              p_monthly_tokens: 5000000,
              p_max_devices: 3
            }).catch((err) => {
              console.error('[lumina-pro] success fallback sync error:', err)
            })
          }
        }
      } catch (err) {
        console.error('[lumina-pro] success checkout verify error:', err)
      }
    }
  }

  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Content-Type', 'text/html; charset=utf-8')

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Lumina Pro Activated</title>
  <style>
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      background: #111318;
      color: #eef1f6;
      padding: 16px;
    }
    .card {
      max-width: 420px;
      padding: 32px;
      border-radius: 16px;
      background: #181b22;
      border: 1px solid rgba(255, 255, 255, 0.08);
      text-align: center;
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.4);
    }
    .badge {
      width: 46px;
      height: 46px;
      margin: 0 auto 16px;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      background: rgba(34, 197, 94, 0.14);
      color: #22c55e;
      font-size: 22px;
    }
    h1 { margin: 0 0 10px; font-size: 20px; font-weight: 650; }
    p { margin: 0 0 22px; font-size: 14px; color: #9aa3b2; line-height: 1.55; }
    button {
      padding: 10px 20px;
      border-radius: 9px;
      border: none;
      background: #8b5cf6;
      color: #fff;
      font-size: 13.5px;
      font-weight: 600;
      cursor: pointer;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">&#10003;</div>
    <h1>Welcome to Lumina Pro</h1>
    <p>Your subscription is active. Lumina Desktop is unlocking automatically right now — you can close this tab and return to the app.</p>
    <button type="button" onclick="window.close()">Close Tab</button>
  </div>
  <script>
    setTimeout(function () {
      try { window.close(); } catch (e) {}
    }, 3000);
  </script>
</body>
</html>`

  return res.status(200).send(html)
}
