import { test, expect } from '@playwright/test'
import { openApp } from './helpers'

test.describe('documentation viewer', () => {
  test('opens the introduction, switches articles and closes', async ({ page }) => {
    await openApp(page)

    await page.getByText('Documentation').first().click()
    await expect(
      page.getByText('Lumina is a local-first workspace for notes, PDFs, diagrams, and research.')
    ).toBeVisible()

    // switch to a different article from the docs sidebar
    await page.getByText('Keyboard Shortcuts', { exact: true }).first().click()
    await expect(
      page.getByText('Most actions in Lumina have a keyboard shortcut')
    ).toBeVisible()

    await page.getByRole('button', { name: 'Close Documentation (Esc)' }).click()
    await expect(
      page.getByText('Most actions in Lumina have a keyboard shortcut')
    ).toBeHidden()
  })
})
