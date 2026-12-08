import { defineConfig, devices } from '@playwright/test'

/**
 * End-to-end tests run the real Lumina renderer in Chromium against the
 * Vite dev server (`npm run dev:renderer`). The Tauri shell itself is not
 * launched here: in a plain browser the renderer falls back to its browser
 * bridge, which is exactly the surface these user-journey tests assert on.
 *
 * Prerequisites: browsers must be installed once with
 *   npx playwright install chromium
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : [['list']],
  // Cold Vite boot (first transform of the whole renderer graph) can take
  // ~20s on a slow machine and over a minute on a heavily loaded one; keep
  // generous budgets so e2e stays deterministic instead of flaky.
  timeout: 240_000,
  globalSetup: './e2e/global-setup.ts',
  expect: {
    timeout: 30_000
  },
  use: {
    baseURL: 'http://localhost:5173',
    viewport: { width: 1400, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure'
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] }
    }
  ],
  webServer: {
    command: 'npm run dev:renderer',
    url: 'http://localhost:5173',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000
  }
})
