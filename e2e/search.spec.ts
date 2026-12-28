import { test, expect } from '@playwright/test'
import { openApp, searchInput, enterExplorerSearch, clearExplorerSearch } from './helpers'

test.describe('explorer search', () => {
  test('switches the sidebar into search-results mode while typing', async ({ page }) => {
    await openApp(page)

    // Entering a query switches the explorer into results mode (the results
    // header mounts its own search input, so we assert the mode, not the
    // first input's retained value).
    await enterExplorerSearch(page, 'lumina-e2e-probe')

    await expect(searchInput(page)).toHaveValue('lumina-e2e-probe')
  })

  test('clearing the search box empties the query without breaking the shell', async ({
    page
  }) => {
    await openApp(page)

    await enterExplorerSearch(page, 'something')

    await clearExplorerSearch(page)
    await expect(searchInput(page)).toHaveValue('')
  })
})
