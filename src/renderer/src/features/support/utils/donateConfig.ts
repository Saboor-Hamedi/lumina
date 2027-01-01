export const DONATE_MIN_AMOUNT = 2
export const DONATE_MAX_AMOUNT = 100
export const DONATE_DEFAULT_AMOUNT = 10

export const DONATE_PRESETS: readonly number[] = [2, 5, 10, 25, 50, 100] as const

export const PAYPAL_HANDLE = 'saboor10'
export const PAYPAL_BASE_URL = `https://paypal.me/${PAYPAL_HANDLE}`
export const BUY_ME_A_COFFEE_URL = 'https://buymeacoffee.com/saboorhamedi'
export const SAWERIA_HANDLE = 'saboorhamedi'
export const SAWERIA_URL = `https://saweria.co/${SAWERIA_HANDLE}`

export interface SupportPillar {
  id: string
  title: string
  description: string
}

export const SUPPORT_PILLARS: readonly SupportPillar[] = [
  {
    id: 'updates',
    title: 'Continuous updates & new features',
    description: 'Fuel faster releases across Markdown, Canvas, Knowledge Graph, and AI Copilot.'
  },
  {
    id: 'native',
    title: 'Native Rust & local-first speed',
    description: 'Keep Brinsharp lightweight, offline-capable, and blazingly fast on every OS.'
  },
  {
    id: 'opensource',
    title: 'Free & open source forever',
    description: 'Zero subscriptions, zero cloud lock-in — your notes always stay on your disk.'
  }
] as const

/**
 * Clamp a donation amount to a whole USD integer within [$2, $100].
 */
export function clampDonateAmount(raw: number): number {
  if (!Number.isFinite(raw)) return DONATE_DEFAULT_AMOUNT
  const rounded = Math.round(raw)
  return Math.min(DONATE_MAX_AMOUNT, Math.max(DONATE_MIN_AMOUNT, rounded))
}

/**
 * Parse user input string into a numeric amount, or null if empty/invalid.
 */
export function parseDonateInput(raw: string): number | null {
  const cleaned = raw.replace(/[^0-9.]/g, '')
  if (!cleaned) return null
  const num = Number(cleaned)
  if (!Number.isFinite(num)) return null
  return num
}

/**
 * Build a PayPal.me URL with the chosen USD amount pre-filled.
 */
export function buildPayPalUrl(amount: number): string {
  const safeAmount = clampDonateAmount(amount)
  return `${PAYPAL_BASE_URL}/${safeAmount}USD`
}

/**
 * Build the Buy Me a Coffee URL.
 */
export function buildBuyMeACoffeeUrl(): string {
  return BUY_ME_A_COFFEE_URL
}

/**
 * Build the Saweria URL (Indonesia QRIS, BCA, Mandiri, BRI, BNI & e-wallets).
 */
export function buildSaweriaUrl(): string {
  return SAWERIA_URL
}

/**
 * Open a donation link using the Tauri OS browser bridge when available,
 * falling back to window.open in web/dev preview contexts.
 */
export async function openDonateUrl(url: string): Promise<void> {
  const api = (window as any)?.api
  if (api && typeof api.openExternal === 'function') {
    await api.openExternal(url)
    return
  }
  window.open(url, '_blank', 'noopener,noreferrer')
}
