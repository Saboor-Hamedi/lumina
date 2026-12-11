/**
 * luminaProClient.ts
 *
 * Client-side bridge between Lumina Desktop and the managed Lumina AI / Polar.sh
 * backend (`https://share.luminatabula.com/api/pro/*`).
 *
 * Manages:
 * - Stable local `deviceId` (for Polar Checkout metadata & 3-device limit)
 * - Stable local `guestId` (UUIDv4 for no-login 20k guest starter trial)
 * - Auto-minted `deviceToken` (`lum_dev_...`) received automatically after checkout
 * - Status polling & Polar Checkout creation (for 1-click browser + QR scan)
 */

const DEVICE_ID_STORAGE_KEY = 'lumina_desktop_device_id'
const GUEST_ID_STORAGE_KEY = 'lumina_desktop_guest_id'
const DEVICE_TOKEN_STORAGE_KEY = 'lumina_desktop_pro_token'

export const LUMINA_PRO_QUOTA_EVENT = 'lumina-pro-quota-exceeded'

export interface LuminaProStatus {
  allowed: boolean
  reason?: string | null
  tier: 'guest' | 'free' | 'pro' | 'enterprise'
  isAdmin: boolean
  isUnlimited: boolean
  tokensRemaining: number
  email?: string | null
  status?: string
  currentPeriodEnd?: string | null
  deviceToken?: string
}

export function getLuminaProApiBase(): string {
  const configured = (import.meta as any)?.env?.VITE_LUMINA_PRO_API_BASE
  if (typeof configured === 'string' && configured.trim()) {
    return configured.trim().replace(/\/+$/, '')
  }
  return 'https://share.luminatabula.com'
}

export function getLuminaProChatUrl(): string {
  return `${getLuminaProApiBase()}/api/pro/chat`
}

function generateUuidV4(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

export function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined' || !window.localStorage) {
    return `lum-dev-${generateUuidV4()}`
  }
  const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY)?.trim()
  if (existing && existing.length >= 8) return existing
  const created = `lum-dev-${generateUuidV4()}`
  try {
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, created)
  } catch {
    // ignore storage errors
  }
  return created
}

export function getOrCreateGuestId(): string {
  if (typeof window === 'undefined' || !window.localStorage) {
    return generateUuidV4()
  }
  const existing = window.localStorage.getItem(GUEST_ID_STORAGE_KEY)?.trim()
  if (
    existing &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(existing)
  ) {
    return existing
  }
  const created = generateUuidV4()
  try {
    window.localStorage.setItem(GUEST_ID_STORAGE_KEY, created)
  } catch {
    // ignore storage errors
  }
  return created
}

export function getStoredDeviceToken(): string | null {
  if (typeof window === 'undefined' || !window.localStorage) return null
  const val = window.localStorage.getItem(DEVICE_TOKEN_STORAGE_KEY)?.trim()
  return val || null
}

export function saveDeviceToken(token: string | null): void {
  if (typeof window === 'undefined' || !window.localStorage) return
  try {
    if (token && token.trim()) {
      window.localStorage.setItem(DEVICE_TOKEN_STORAGE_KEY, token.trim())
    } else {
      window.localStorage.removeItem(DEVICE_TOKEN_STORAGE_KEY)
    }
  } catch {
    // ignore storage errors
  }
}

export function buildLuminaProAuthHeaders(supabaseJwt?: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Lumina-Device-Id': getOrCreateDeviceId(),
    'X-Lumina-Guest-Id': getOrCreateGuestId()
  }
  const bearer = supabaseJwt?.trim() || getStoredDeviceToken()
  if (bearer) {
    headers.Authorization = `Bearer ${bearer}`
  }
  return headers
}

/**
 * Never surface raw server diagnostics, environment variable names, stack traces,
 * or HTTP/JSON dumps to end users in production.
 */
export function toUserFriendlyProError(raw: unknown, fallback: string): string {
  const msg = typeof raw === 'string' ? raw.trim() : raw instanceof Error ? raw.message.trim() : ''
  if (!msg) return fallback
  const looksInternal =
    /environment variable|supabase|polar|deepseek|postgres|rpc|sql|econn|enotfound|stack|^\s*\{|\(\d{3}\)/i.test(
      msg
    )
  return looksInternal ? fallback : msg
}

export async function fetchLuminaProStatus(
  supabaseJwt?: string | null
): Promise<LuminaProStatus> {
  const deviceId = getOrCreateDeviceId()
  const guestId = getOrCreateGuestId()
  const url = `${getLuminaProApiBase()}/api/pro/status?deviceId=${encodeURIComponent(deviceId)}&guestId=${encodeURIComponent(guestId)}`

  const res = await fetch(url, {
    method: 'GET',
    headers: buildLuminaProAuthHeaders(supabaseJwt)
  })

  if (!res.ok) {
    throw new Error('Lumina AI is temporarily unavailable. Please try again in a moment.')
  }

  const data = (await res.json()) as LuminaProStatus
  if (data.deviceToken) {
    saveDeviceToken(data.deviceToken)
  }
  return data
}

export async function createLuminaProCheckout(email?: string): Promise<{
  checkoutId: string | null
  checkoutUrl: string
  deviceId: string
}> {
  const deviceId = getOrCreateDeviceId()
  const platform =
    typeof navigator !== 'undefined' ? (navigator.platform || 'desktop').slice(0, 32) : 'desktop'

  const res = await fetch(`${getLuminaProApiBase()}/api/pro/checkout`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      deviceId,
      email: email?.trim() || undefined,
      platform
    })
  })

  const data = (await res.json().catch(() => ({}))) as {
    checkoutId?: string | null
    checkoutUrl?: string
    deviceId?: string
    error?: string
  }

  if (!res.ok || !data?.checkoutUrl) {
    throw new Error(
      toUserFriendlyProError(
        data?.error,
        'Checkout is temporarily unavailable. Please try again in a moment.'
      )
    )
  }

  return {
    checkoutId: data.checkoutId ?? null,
    checkoutUrl: data.checkoutUrl,
    deviceId: data.deviceId || deviceId
  }
}
