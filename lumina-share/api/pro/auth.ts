import type { VercelRequest, VercelResponse } from '@vercel/node'
import {
  generateDeviceToken,
  getSupabaseServiceKey,
  getSupabaseUrl,
  parseJsonBody,
  sanitizeDeviceId,
  setCors,
  supabaseRest
} from './_lib'

function buildSupabaseAuthHeaders(serviceKey: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    apikey: serviceKey
  }
  if (!serviceKey.startsWith('sb_')) {
    headers.Authorization = `Bearer ${serviceKey}`
  }
  return headers
}

function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim().toLowerCase()
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(trimmed) || trimmed.length > 254) return null
  return trimmed
}

/**
 * POST /api/pro/auth
 *
 * Passwordless Email OTP authentication + Pro subscription restore for Lumina Desktop.
 * Only stores/uses the user's email and subscription state in Supabase.
 *
 * Actions:
 * - `{ action: "send-otp", email }` — sends a 6-digit login code via Supabase Auth
 * - `{ action: "verify-otp", email, code, deviceId }` — verifies the 6-digit code,
 *   returns a Supabase access token, and automatically restores any active Lumina Pro
 *   subscription linked to that email onto this device.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  setCors(res, 'POST, OPTIONS')
  res.setHeader('Cache-Control', 'no-store')
  if (req.method === 'OPTIONS') return res.status(204).end()
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  try {
    const body = parseJsonBody<{
      action?: string
      email?: string
      code?: string
      deviceId?: string
      refreshToken?: string
    }>(req)

    const action = typeof body.action === 'string' ? body.action.trim() : ''
    const baseUrl = getSupabaseUrl()
    const serviceKey = getSupabaseServiceKey()
    const headers = buildSupabaseAuthHeaders(serviceKey)

    if (action === 'refresh') {
      const refreshToken = typeof body.refreshToken === 'string' ? body.refreshToken.trim() : ''
      if (!refreshToken) {
        return res.status(400).json({ error: 'Missing refresh token.' })
      }
      const refreshRes = await fetch(`${baseUrl}/auth/v1/token?grant_type=refresh_token`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ refresh_token: refreshToken })
      })
      const refreshText = await refreshRes.text().catch(() => '')
      if (!refreshRes.ok) {
        console.error('[lumina-pro] auth refresh failed:', refreshRes.status, refreshText.slice(0, 200))
        return res.status(401).json({ error: 'Session expired. Please sign in again.' })
      }
      const refreshed = JSON.parse(refreshText || '{}') as {
        access_token?: string
        refresh_token?: string
        user?: { id?: string; email?: string }
      }
      if (!refreshed?.access_token) {
        return res.status(401).json({ error: 'Session expired. Please sign in again.' })
      }
      return res.status(200).json({
        accessToken: refreshed.access_token,
        refreshToken: refreshed.refresh_token || refreshToken,
        email: refreshed.user?.email?.trim().toLowerCase() || null
      })
    }

    const email = normalizeEmail(body.email)
    if (!email) {
      return res.status(400).json({ error: 'Please enter a valid email address.' })
    }

    if (action === 'send-otp') {
      const otpRes = await fetch(`${baseUrl}/auth/v1/otp`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          email,
          create_user: true
        })
      })

      if (!otpRes.ok) {
        const errText = await otpRes.text().catch(() => '')
        console.error('[lumina-pro] auth send-otp failed:', otpRes.status, errText.slice(0, 240))
        if (otpRes.status === 429) {
          return res
            .status(429)
            .json({ error: 'Please wait a moment before requesting another code.' })
        }
        return res
          .status(503)
          .json({ error: 'Could not send sign-in code right now. Please try again shortly.' })
      }

      return res.status(200).json({ sent: true, email })
    }

    if (action === 'verify-otp') {
      const code = typeof body.code === 'string' ? body.code.replace(/\D+/g, '').trim() : ''
      if (!code || code.length < 6 || code.length > 10) {
        return res.status(400).json({ error: 'Please enter the 6-digit code from your email.' })
      }

      // Try `email` first (standard OTP), then fall back to `magiclink` / `signup`
      // so both existing accounts and brand-new signups verify reliably across GoTrue versions.
      const verifyTypes = ['email', 'magiclink', 'signup'] as const
      let verifyText = ''
      let verifiedOk = false
      let lastStatus = 401

      for (const otpType of verifyTypes) {
        const verifyRes = await fetch(`${baseUrl}/auth/v1/verify`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            email,
            token: code,
            type: otpType
          })
        })
        lastStatus = verifyRes.status
        verifyText = await verifyRes.text().catch(() => '')
        if (verifyRes.ok) {
          verifiedOk = true
          break
        }
      }

      if (!verifiedOk) {
        console.error('[lumina-pro] auth verify-otp failed:', lastStatus, verifyText.slice(0, 240))
        return res.status(401).json({
          error: 'Invalid or expired code. Please check your email and try again.'
        })
      }

      const verifyData = JSON.parse(verifyText || '{}') as {
        access_token?: string
        refresh_token?: string
        user?: { id?: string; email?: string }
      }

      const accessToken = verifyData?.access_token?.trim()
      const refreshToken = verifyData?.refresh_token?.trim() || null
      const userId = verifyData?.user?.id?.trim()
      const verifiedEmail = (verifyData?.user?.email || email).trim().toLowerCase()

      if (!accessToken || !userId) {
        console.error('[lumina-pro] auth verify-otp missing session fields')
        return res
          .status(503)
          .json({ error: 'Sign-in could not be completed. Please try again.' })
      }

      const deviceId = sanitizeDeviceId(body.deviceId)
      let restoredPro = false
      let deviceToken: string | undefined

      // Check whether this verified user is an active Admin so their desktop device
      // is linked cleanly and never asked to pay.
      const profileRows = await supabaseRest<
        Array<{ role?: string | null; is_suspended?: boolean | null }>
      >(`profiles?id=eq.${encodeURIComponent(userId)}&select=role,is_suspended&limit=1`).catch(
        () => []
      )
      const isAdminUser = Boolean(
        profileRows?.[0]?.role === 'admin' && !profileRows?.[0]?.is_suspended
      )

      if (deviceId) {
        if (isAdminUser) {
          restoredPro = true
          await supabaseRest('desktop_devices?on_conflict=device_id', {
            method: 'POST',
            prefer: 'resolution=merge-duplicates,return=minimal',
            body: {
              device_id: deviceId,
              user_id: userId,
              email: verifiedEmail,
              status: 'active',
              tier: 'enterprise',
              last_seen_at: new Date().toISOString()
            }
          }).catch(() => {})
        } else {
          // Check if this email already has an active Polar Pro record on any device
          // so logging out and logging back in (or switching machines) restores Pro automatically.
          const existingActive = await supabaseRest<
            Array<{
              polar_subscription_id?: string | null
              polar_customer_id?: string | null
              tokens_remaining?: number | null
              current_period_end?: string | null
            }>
          >(
            `desktop_devices?email=ilike.${encodeURIComponent(verifiedEmail)}&status=eq.active&order=updated_at.desc&limit=1`
          ).catch(() => [])

          const activeSub = existingActive?.[0]
          if (activeSub) {
            restoredPro = true
            const minted = generateDeviceToken()
            deviceToken = minted.raw
            await supabaseRest('desktop_devices?on_conflict=device_id', {
              method: 'POST',
              prefer: 'resolution=merge-duplicates,return=minimal',
              body: {
                device_id: deviceId,
                user_id: userId,
                email: verifiedEmail,
                status: 'active',
                polar_subscription_id: activeSub.polar_subscription_id || null,
                polar_customer_id: activeSub.polar_customer_id || null,
                tokens_remaining:
                  typeof activeSub.tokens_remaining === 'number'
                    ? activeSub.tokens_remaining
                    : 5000000,
                current_period_end: activeSub.current_period_end || null,
                device_token_hash: minted.hash,
                last_seen_at: new Date().toISOString()
              }
            }).catch((err) => {
              console.error('[lumina-pro] auth restore device link error:', err)
            })
          } else {
            // Link this device to the signed-in user so Free (250K) / Web Pro applies
            await supabaseRest('desktop_devices?on_conflict=device_id', {
              method: 'POST',
              prefer: 'resolution=merge-duplicates,return=minimal',
              body: {
                device_id: deviceId,
                user_id: userId,
                email: verifiedEmail,
                last_seen_at: new Date().toISOString()
              }
            }).catch(() => {})
          }
        }
      }

      return res.status(200).json({
        accessToken,
        ...(refreshToken ? { refreshToken } : {}),
        email: verifiedEmail,
        userId,
        isAdmin: isAdminUser,
        restoredPro,
        ...(deviceToken ? { deviceToken } : {})
      })
    }

    return res.status(400).json({ error: 'Unsupported auth action.' })
  } catch (err: any) {
    console.error('[lumina-pro] auth error:', err)
    return res
      .status(503)
      .json({ error: 'Sign-in is temporarily unavailable. Please try again in a moment.' })
  }
}
