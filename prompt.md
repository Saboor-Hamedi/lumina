10 …e2e\search.spec.ts:18:3 › explorer search › clearing the search box empties the query without breaking the shell (42.6s)

1.   [chromium] › e2e\search.spec.ts:18:3 › explorer search › clearing the search box empties the query without breaking the shell

    Error: expect(locator).toBeVisible() failed

    Locator: getByText(/search results/i)
    Expected: visible
    Timeout: 30000ms
    Error: element(s) not found

    Call log:
      - Expect "toBeVisible" getByText(/search results/i) with timeout 30000ms
      - waiting for getByText(/search results/i)


      22 |
      23 |     await searchInput(page).fill('something')
    > 24 |     await expect(page.getByText(/search results/i)).toBeVisible()
         |                                                     ^
      25 |
      26 |     await searchInput(page).fill('')
      27 |     await expect(searchInput(page)).toHaveValue('')
        at B:\electron\lumina\e2e\search.spec.ts:24:53

    attachment #1: screenshot (image/png) ──────────────────────────────────────────────────────────
    test-results\search-explorer-search-cle-a019b--without-breaking-the-shell-chromium\test-failed-1.png
    ────────────────────────────────────────────────────────────────────────────────────────────────

    Error Context: test-results\search-explorer-search-cle-a019b--without-breaking-the-shell-chromium\error-context.md

    attachment #3: trace (application/zip) ─────────────────────────────────────────────────────────
    test-results\search-explorer-search-cle-a019b--without-breaking-the-shell-chromium\trace.zip
    Usage:

        npx playwright show-trace test-results\search-explorer-search-cle-a019b--without-breaking-the-shell-chromium\trace.zip

    ────────────────────────────────────────────────────────────────────────────────────────────────

1 failed
[chromium] › e2e\search.spec.ts:18:3 › explorer search › clearing the search box empties the query without breaking the shell
9 passed (2.9m)
