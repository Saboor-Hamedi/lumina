import { expect, type Page } from '@playwright/test'

/**
 * Navigates to the app and waits until the workspace shell is usable:
 * the boot screen-loader has been replaced by the explorer sidebar and the
 * welcome pane. Throws a readable Playwright assertion error on timeout.
 */
export async function openApp(page: Page): Promise<void> {
  await page.goto('/')
  // Generous: cold Vite transforms + a loaded machine can hold the boot
  // screen-loader at ~96% for over a minute before the shell mounts.
  await expect(page.getByPlaceholder(/Search notes/)).toBeVisible({ timeout: 150_000 })
  await expect(page.getByText('Select a note or start something new.')).toBeVisible()
  await expect(page.locator('#screen-loader')).toBeHidden()
}

/** The explorer search input in the left sidebar. */
export function searchInput(page: Page) {
  return page.getByPlaceholder(/Search notes/)
}

/**
 * Types a query into the explorer search box using real keystrokes.
 *
 * `fill()` is deliberately avoided here: while the workspace syncs after
 * boot, the explorer can remount its search input, and a programmatic
 * fill landing just before that remount is silently lost (the query never
 * registers and results mode never engages). Click + type goes through
 * the same keydown/input path a user hits; the bounded retry absorbs an
 * occasional remount mid-typing instead of flaking the suite.
 *
 * Resolves once the sidebar has switched to search-results mode.
 */
export async function enterExplorerSearch(page: Page, text: string): Promise<void> {
  const resultsMode = page.getByText(/search results/i)
  for (let attempt = 0; attempt < 3; attempt++) {
    await searchInput(page).click()
    await page.keyboard.press('Control+a')
    await page.keyboard.type(text)
    try {
      await expect(resultsMode).toBeVisible({ timeout: 10_000 })
      return
    } catch {
      // input may have remounted mid-typing on a slow boot; re-type
    }
  }
  await expect(resultsMode).toBeVisible()
}

/** Clears the explorer search box via select-all + Backspace. */
export async function clearExplorerSearch(page: Page): Promise<void> {
  await searchInput(page).click()
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Backspace')
}
