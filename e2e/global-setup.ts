import { chromium, type FullConfig } from '@playwright/test'

/**
 * Warms the Vite dev server before the suite runs.
 *
 * The first page load pays Vite's cold transform of the entire renderer
 * module graph (tens of seconds, worse under machine load). Loading the
 * app once here absorbs that cost up front so individual tests only pay
 * the warm-boot cost and don't race the transform cache.
 */
export default async function globalSetup(config: FullConfig): Promise<void> {
  const baseURL = config.projects[0]?.use.baseURL ?? 'http://localhost:5173'
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    // domcontentloaded, not load: on a cold Vite the load event trails the
    // transform of the whole module graph; readiness is asserted below.
    await page.goto(baseURL, { waitUntil: 'domcontentloaded', timeout: 120_000 })
    await page.getByPlaceholder(/Search notes/).waitFor({ state: 'visible', timeout: 150_000 })
    await page.close()
  } finally {
    await browser.close()
  }
}
