import { test, expect } from '@playwright/test'
import { openApp, searchInput, enterExplorerSearch, clearExplorerSearch } from './helpers'

test.describe('explorer search', () => {
  test('switches the sidebar into search-results mode while typing', async ({ page }) => {
    await openApp(page)

    // Entering a query switches the explorer into results mode (the results
    // header mounts its own search input, so we assert the mode, not the
    // first input's retained value).
    await enterExplorerSearch(page, 'lumina-e2e-probe')

    await expect(page.getByText(/0 of 0 notes/i)).toBeVisible()
    await expect(page.getByText('No notes or folders found')).toBeVisible()
  })

  test('clearing the search box empties the query without breaking the shell', async ({
    page
  }) => {
    await openApp(page)

    await enterExplorerSearch(page, 'something')

    await clearExplorerSearch(page)
    await expect(searchInput(page)).toHaveValue('')
    // the explorer is still mounted and interactive after clearing
    await expect(searchInput(page)).toBeEnabled()
    await expect(page.getByText('Select a note or start something new.')).toBeVisible()
  })
})
