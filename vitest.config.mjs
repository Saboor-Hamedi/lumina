import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { resolve } from 'path'

export default defineConfig({
  envPrefix: ['VITE_', 'MAX_TOKEN'],
  plugins: [react()],
  test: {
    globals: true,
    environment: 'jsdom',
    testTimeout: 20000,
    // Cap concurrent forks: each worker loads the full renderer graph into
    // jsdom, so the uncapped default (one per CPU core) exhausts memory on
    // constrained machines and workers miss Vitest's 60s startup deadline
    // ("Timeout waiting for worker to respond"). Override with
    // VITEST_MAX_WORKERS on larger CI runners.
    maxWorkers: process.env.VITEST_MAX_WORKERS
      ? Math.max(1, Number(process.env.VITEST_MAX_WORKERS) || 4)
      : 4,
    setupFiles: ['./src/test/setup.ts'],
    include: [
      '**/*.{test,spec}.{js,jsx,ts,tsx}',
      'src/**/*.test.{js,jsx,ts,tsx}',
      'src/renderer/**/*.test.{js,jsx,ts,tsx}'
    ],
    exclude: [
      '**/node_modules/**',
      'out',
      'build',
      'dist',
      'src-tauri',
      'target',
      'crates',
      '**/e2e/**',
      'playwright.config.ts',
      'test-results'
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      exclude: [
        'node_modules/',
        'src/test/',
        '**/*.config.{js,mjs,ts}',
        '**/index.{js,jsx}',
        '**/*.spec.{js,jsx,ts,tsx}',
        '**/*.d.ts'
      ]
    }
  },
  resolve: {
    alias: {
      '@renderer': resolve('src/renderer/src')
    }
  }
})
