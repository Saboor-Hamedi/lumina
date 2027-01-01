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
const AUTH_TOKEN_STORAGE_KEY = 'lumina_desktop_auth_token'
const AUTH_REFRESH_STORAGE_KEY = 'lumina_desktop_refresh_token'
const AUTH_EMAIL_STORAGE_KEY = 'lumina_desktop_auth_email'
const STATUS_CACHE_STORAGE_KEY = 'lumina_desktop_pro_status_cache'

const PRO_REQUEST_TIMEOUT_MS = 10_000

export function isLuminaOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = PRO_REQUEST_TIMEOUT_MS
): Promise<Response> {
  if (isLuminaOffline()) {
    throw new Error("You're offline. Connect to the internet to continue.")
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error('Request timed out. Please check your connection and try again.')
    }
    throw err
  } finally {
    clearTimeout(timer)
  }
}

export function getCachedLuminaProStatus(): LuminaProStatus | null {
  if (typeof window === 'undefined' || !window.localStorage) return null
  try {
    const raw = window.localStorage.getItem(STATUS_CACHE_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as LuminaProStatus
    if (!parsed || typeof parsed.tier !== 'string') return null
    return parsed
  } catch {
    return null
  }
}

function saveCachedLuminaProStatus(status: LuminaProStatus | null): void {
  if (typeof window === 'undefined' || !window.localStorage) return
  try {
    if (status) {
      // Never persist sensitive one-time deviceToken in the display cache
      const { deviceToken: _omit, ...safeStatus } = status
      window.localStorage.setItem(STATUS_CACHE_STORAGE_KEY, JSON.stringify(safeStatus))
    } else {
      window.localStorage.removeItem(STATUS_CACHE_STORAGE_KEY)
    }
  } catch {
    // ignore storage errors
  }
}

export const LUMINA_PRO_QUOTA_EVENT = 'lumina-pro-quota-exceeded'
export const LUMINA_PRO_STATUS_EVENT = 'lumina-pro-status-updated'

export interface LuminaProStatus {
  allowed: boolean
  reason?: string | null
  tier: 'guest' | 'free' | 'pro' | 'enterprise'
  isAdmin: boolean
  isUnlimited: boolean
  tokensRemaining: number
  quotaTotal?: number
  percentRemaining?: number
  email?: string | null
  status?: string
  currentPeriodEnd?: string | null
  deviceToken?: string
}

export function computeLuminaPercentRemaining(status: LuminaProStatus | null): number {
  if (!status) return 100
  if (status.isUnlimited || status.isAdmin) return 100
  if (typeof status.percentRemaining === 'number' && Number.isFinite(status.percentRemaining)) {
    return Math.max(0, Math.min(100, Math.round(status.percentRemaining)))
  }
  const total =
    status.quotaTotal && status.quotaTotal > 0
      ? status.quotaTotal
      : status.tier === 'pro' || status.tier === 'enterprise'
        ? 5_000_000
        : status.tier === 'free'
          ? 250_000
          : 20_000
  const rem = Math.max(0, Number(status.tokensRemaining) || 0)
  return Math.max(0, Math.min(100, Math.round((rem / total) * 100)))
}

export function getDisplayPlanLabel(status: LuminaProStatus | null): 'Guest' | 'Free' | 'Pro' {
  if (!status) return 'Guest'
  if (status.isUnlimited || status.isAdmin || status.tier === 'pro' || status.tier === 'enterprise') {
    return 'Pro'
  }
  if (status.tier === 'free') return 'Free'
  return 'Guest'
}

export function getLuminaProApiBase(): string {
  const configured = (import.meta as any)?.env?.VITE_LUMINA_PRO_API_BASE
  if (typeof configured === 'string' && configured.trim()) {
    return configured.trim().replace(/\/+$/, '')
  }
  if (
    (import.meta as any)?.env?.DEV &&
    typeof window !== 'undefined' &&
    /^https?:\/\/(?:localhost|127\.0\.0\.1):5173$/i.test(window.location?.origin || '')
  ) {
    return ''
  }
  return 'https://share.luminatabula.com'
}

export function getLuminaProChatUrl(): string {
  return `${getLuminaProApiBase()}/api/pro/chat`
}

export function getLuminaProAsrUrl(): string {
  return `${getLuminaProApiBase()}/api/pro/voice?mode=asr`
}

export function getLuminaProTtsUrl(): string {
  return `${getLuminaProApiBase()}/api/pro/voice?mode=tts`
}

/** True when the user has a stored Supabase JWT or Polar.sh device token. */
export function hasLuminaProAuth(): boolean {
  return Boolean(getStoredAuthToken() || getStoredDeviceToken())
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

export function getStoredAuthToken(): string | null {
  if (typeof window === 'undefined' || !window.localStorage) return null
  const val = window.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY)?.trim()
  return val || null
}

export function getStoredAuthEmail(): string | null {
  if (typeof window === 'undefined' || !window.localStorage) return null
  const val = window.localStorage.getItem(AUTH_EMAIL_STORAGE_KEY)?.trim()
  return val || null
}

export function getStoredRefreshToken(): string | null {
  if (typeof window === 'undefined' || !window.localStorage) return null
  const val = window.localStorage.getItem(AUTH_REFRESH_STORAGE_KEY)?.trim()
  return val || null
}

export function saveAuthSession(
  token: string | null,
  email?: string | null,
  refreshToken?: string | null
): void {
  if (typeof window === 'undefined' || !window.localStorage) return
  try {
    if (token && token.trim()) {
      window.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token.trim())
    } else {
      window.localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY)
    }
    if (refreshToken && refreshToken.trim()) {
      window.localStorage.setItem(AUTH_REFRESH_STORAGE_KEY, refreshToken.trim())
    } else if (!token) {
      window.localStorage.removeItem(AUTH_REFRESH_STORAGE_KEY)
    }
    if (email && email.trim()) {
      window.localStorage.setItem(AUTH_EMAIL_STORAGE_KEY, email.trim().toLowerCase())
    } else if (!token) {
      window.localStorage.removeItem(AUTH_EMAIL_STORAGE_KEY)
    }
  } catch {
    // ignore storage errors
  }
}

export async function refreshLuminaAuthSession(): Promise<string | null> {
  const refreshToken = getStoredRefreshToken()
  if (!refreshToken) return null
  try {
    const res = await fetch(`${getLuminaProApiBase()}/api/pro/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'refresh', refreshToken })
    })
    if (!res.ok) return null
    const data = (await res.json().catch(() => ({}))) as {
      accessToken?: string
      refreshToken?: string
      email?: string | null
    }
    if (!data?.accessToken) return null
    saveAuthSession(
      data.accessToken,
      data.email || getStoredAuthEmail(),
      data.refreshToken || refreshToken
    )
    return data.accessToken
  } catch {
    return null
  }
}

function isProPlanStatus(status: LuminaProStatus | null | undefined): boolean {
  if (!status) return false
  return Boolean(
    status.isUnlimited ||
      status.isAdmin ||
      status.tier === 'pro' ||
      status.tier === 'enterprise'
  )
}

/**
 * Switches Lumina's active AI provider to the built-in managed Lumina AI
 * (`deepseek` / `deepseek-chat`) when the user signs into or upgrades to Pro.
 * Subsequent manual provider switches (e.g. intentionally picking OpenRouter)
 * are preserved until the user signs in or upgrades again.
 */
async function activateBuiltInLuminaAiProvider(): Promise<void> {
  try {
    const { useSettingStore } = await import('./store/SettingStore')
    const store = useSettingStore.getState()
    const current = store?.settings
    if (
      current?.activeProvider === 'deepseek' &&
      current?.activeModelProvider === 'deepseek' &&
      (current?.activeModel === 'deepseek-chat' || current?.activeModel === 'deepseek-reasoner')
    ) {
      return
    }
    if (typeof store?.updateSettings === 'function') {
      await store.updateSettings({
        activeProvider: 'deepseek',
        activeModel: 'deepseek-chat',
        activeModelProvider: 'deepseek'
      })
    } else if (typeof store?.updateSetting === 'function') {
      await store.updateSetting('activeProvider', 'deepseek')
      await store.updateSetting('activeModel', 'deepseek-chat')
      await store.updateSetting('activeModelProvider', 'deepseek')
    }
  } catch {
    // Non-fatal in headless or test environments
  }
}

export function emitLuminaProStatusUpdate(status: LuminaProStatus | null): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(LUMINA_PRO_STATUS_EVENT, { detail: status }))
}

/**
 * Signs out of the current Lumina AI account on this machine so the user can
 * switch emails or test Guest mode. Rotates the local `deviceId` without deleting
 * any paid Supabase record — signing back in with the same email restores Pro.
 */
export function signOutLuminaAccount(): void {
  saveAuthSession(null, null)
  saveDeviceToken(null)
  saveCachedLuminaProStatus(null)
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, `lum-dev-${generateUuidV4()}`)
    } catch {
      // ignore storage errors
    }
  }
  emitLuminaProStatusUpdate(null)
}

export function buildLuminaProAuthHeaders(supabaseJwt?: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Brinsharp-Device-Id': getOrCreateDeviceId(),
    'X-Brinsharp-Guest-Id': getOrCreateGuestId()
  }
  const bearer = supabaseJwt?.trim() || getStoredAuthToken() || getStoredDeviceToken()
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
    /environment variable|supabase|polar|deepseek|postgres|rpc|sql|econn|enotfound|failed to fetch|networkerror|load failed|stack|^\s*\{|\(\d{3}\)/i.test(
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

  // deviceId & guestId are already in the query string; only attach Authorization
  // when a bearer token exists so guest status checks remain a CORS simple GET.
  const bearer = supabaseJwt?.trim() || getStoredAuthToken() || getStoredDeviceToken()
  const statusHeaders: Record<string, string> = bearer ? { Authorization: `Bearer ${bearer}` } : {}

  const res = await fetchWithTimeout(url, {
    method: 'GET',
    headers: statusHeaders
  })

  if (!res.ok) {
    throw new Error('Brinsharp AI is temporarily unavailable. Please try again in a moment.')
  }

  let data = (await res.json()) as LuminaProStatus

  // If the stored 1-hour Supabase JWT expired, transparently refresh it once and re-check status
  // so signed-in Admin / Free / Pro users never silently drop back to Guest.
  if (!supabaseJwt && data.tier === 'guest' && getStoredRefreshToken()) {
    const refreshedToken = await refreshLuminaAuthSession()
    if (refreshedToken) {
      const retryRes = await fetchWithTimeout(url, {
        method: 'GET',
        headers: buildLuminaProAuthHeaders(refreshedToken)
      })
      if (retryRes.ok) {
        data = (await retryRes.json()) as LuminaProStatus
      }
    }
  }

  if (data.deviceToken) {
    saveDeviceToken(data.deviceToken)
  }
  if (data.email && !getStoredAuthEmail()) {
    try {
      window.localStorage.setItem(AUTH_EMAIL_STORAGE_KEY, data.email.trim().toLowerCase())
    } catch {
      // ignore
    }
  }
  const previousStatus = getCachedLuminaProStatus()
  saveCachedLuminaProStatus(data)
  if (!isProPlanStatus(previousStatus) && isProPlanStatus(data)) {
    void activateBuiltInLuminaAiProvider()
  }
  emitLuminaProStatusUpdate(data)
  return data
}

export async function sendLuminaEmailOtp(email: string): Promise<{ sent: boolean; email: string }> {
  const res = await fetchWithTimeout(`${getLuminaProApiBase()}/api/pro/auth`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'send-otp', email: email.trim().toLowerCase() })
  })
  const data = (await res.json().catch(() => ({}))) as {
    sent?: boolean
    email?: string
    error?: string
  }
  if (!res.ok || !data?.sent) {
    throw new Error(
      toUserFriendlyProError(
        data?.error,
        'Could not send sign-in code right now. Please try again shortly.'
      )
    )
  }
  return { sent: true, email: data.email || email.trim().toLowerCase() }
}

export async function verifyLuminaEmailOtp(
  email: string,
  code: string
): Promise<{ email: string; restoredPro: boolean }> {
  const cleanCode = code.replace(/\D+/g, '').trim()
  const res = await fetchWithTimeout(`${getLuminaProApiBase()}/api/pro/auth`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'verify-otp',
      email: email.trim().toLowerCase(),
      code: cleanCode,
      deviceId: getOrCreateDeviceId()
    })
  })
  const data = (await res.json().catch(() => ({}))) as {
    accessToken?: string
    refreshToken?: string
    email?: string
    restoredPro?: boolean
    deviceToken?: string
    error?: string
  }
  if (!res.ok || !data?.accessToken) {
    throw new Error(
      toUserFriendlyProError(
        data?.error,
        'Invalid or expired code. Please check your email and try again.'
      )
    )
  }
  const normalizedEmail = (data.email || email).trim().toLowerCase()
  saveAuthSession(data.accessToken, normalizedEmail, data.refreshToken || null)
  if (data.deviceToken) {
    saveDeviceToken(data.deviceToken)
  }
  void activateBuiltInLuminaAiProvider()
  return { email: normalizedEmail, restoredPro: Boolean(data.restoredPro) }
}

export async function createLuminaProCheckout(email?: string): Promise<{
  checkoutId: string | null
  checkoutUrl: string
  deviceId: string
}> {
  const deviceId = getOrCreateDeviceId()
  const platform =
    typeof navigator !== 'undefined' ? (navigator.platform || 'desktop').slice(0, 32) : 'desktop'

  const res = await fetchWithTimeout(
    `${getLuminaProApiBase()}/api/pro/checkout`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceId,
        email: email?.trim() || undefined,
        platform
      })
    },
    14_000
  )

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

export async function createLuminaProPortalSession(email?: string): Promise<{ portalUrl: string }> {
  const res = await fetchWithTimeout(
    `${getLuminaProApiBase()}/api/pro/portal`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildLuminaProAuthHeaders()
      },
      body: JSON.stringify({
        deviceId: getOrCreateDeviceId(),
        email: email?.trim() || getStoredAuthEmail() || undefined
      })
    },
    14_000
  )
  const data = (await res.json().catch(() => ({}))) as { portalUrl?: string; error?: string }
  if (!res.ok || !data?.portalUrl) {
    throw new Error(
      toUserFriendlyProError(
        data?.error,
        'Billing portal is temporarily unavailable. Please try again in a moment.'
      )
    )
  }
  return { portalUrl: data.portalUrl }
}
