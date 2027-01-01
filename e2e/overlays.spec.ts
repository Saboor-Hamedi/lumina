import { test, expect } from '@playwright/test'
import { openApp } from './helpers'

test.describe('quick-open command palette (Ctrl+P)', () => {
  test('opens on Ctrl+P and closes on Escape', async ({ page }) => {
    await openApp(page)

    await page.keyboard.press('Control+p')
    await expect(page.getByText('No preview available')).toBeVisible()
    await expect(page.getByText('Select a note, command, or setting to preview')).toBeVisible()

    await page.keyboard.press('Escape')
    await expect(page.getByText('No preview available')).toBeHidden()
  })
})

test.describe('support / donate modal', () => {
  test('opens from the status bar and reflects the selected amount', async ({ page }) => {
    await openApp(page)

    await page.getByText('Donate', { exact: true }).first().click()
    await expect(page.getByText('Support Brinsharp', { exact: true })).toBeVisible()
    await expect(page.getByText('Donate $10 via PayPal')).toBeVisible()

    await page.getByText('$25', { exact: true }).first().click()
    await expect(page.getByText('PayPal ($25)')).toBeVisible()
    await expect(page.getByText('Donate $25 via PayPal')).toBeVisible()
    await expect(page.getByText('paypal.me/saboor10/25USD')).toBeVisible()

    await page.keyboard.press('Escape')
    await expect(page.getByText('Support Brinsharp', { exact: true })).toBeHidden()
  })
})

test.describe('theme picker', () => {
  test('opens from Settings and applies the selected theme', async ({ page }) => {
    await openApp(page)

    await page.getByRole('button', { name: 'Settings' }).first().click()
    // panel heading is CSS-uppercased "Themes 18"; its search box is a stable anchor
    await expect(page.getByPlaceholder('Search themes...')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Catppuccin Mocha' })).toBeVisible()

    await page.getByRole('button', { name: 'Catppuccin Mocha' }).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'catppuccin')
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('theme-id')))
      .toBe('catppuccin')
  })
})
