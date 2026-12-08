import { test, expect } from '@playwright/test'
import { openApp, searchInput } from './helpers'

test.describe('app boot', () => {
  test('loads the workspace shell in Chromium', async ({ page }) => {
    await openApp(page)

    await expect(page).toHaveTitle(/Lumina/)
  })

  test('shows an empty explorer and the status bar on a fresh workspace', async ({ page }) => {
    await openApp(page)

    await expect(searchInput(page)).toBeVisible()
    // rendered uppercase via CSS; the DOM/accessibility name is "0 Notes"
    await expect(page.getByRole('button', { name: '0 Notes' })).toBeVisible()
    await expect(page.getByText('No notes or folders found')).toBeVisible()
    await expect(page.getByText('Ln 1, Col 1')).toBeVisible()
    await expect(page.getByText('UTF-8')).toBeVisible()
  })

  test('shows every welcome-pane starter action', async ({ page }) => {
    await openApp(page)

    // ".first()" because the AI dock also exposes a "New Note" quick action.
    await expect(page.getByText('New Note', { exact: false }).first()).toBeVisible()
    await expect(page.getByText('Interactive Guide')).toBeVisible()
    await expect(page.getByText('Documentation').first()).toBeVisible()
    await expect(page.getByText('Starter Workspace')).toBeVisible()
  })
})
