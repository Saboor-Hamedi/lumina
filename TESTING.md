# Testing

If I point you to this file, run the relevant tests below, fix whatever breaks, and re-run only the failed tests until they pass.

## How to run tests without wasting time

We have 240+ Vitest files in jsdom, capped at `maxWorkers: 2` in `vitest.config.mjs` so memory doesn't blow up. Running the full suite takes 25+ minutes, so don't do that unless I ask for it.

Start small and work up:

1. Typecheck first (usually ~20s):
   ```bash
   npm run typecheck
   ```
2. Run only what changed:
   ```bash
   npx vitest run --changed
   ```
   Or pass specific files/folders:
   ```bash
   npx vitest run src/renderer/src/core/i18n
   ```
   If you want to stop on the first failure:
   ```bash
   npx vitest run --bail=1
   ```
3. Touched Rust (`crates/` or `src-tauri/`)?
   ```bash
   npm run test:rust
   ```
4. Touched UI flows, boot, or navigation? Run the matching Playwright spec instead of the whole E2E suite:
   ```bash
   npx playwright test e2e/boot.spec.ts
   ```
   (Full E2E: `npm run test:e2e`. Install browsers once if needed: `npm run test:e2e:install`.)
5. Touched Vite config, bundling, or dynamic imports?
   ```bash
   npm run build:renderer
   ```

Other useful commands:
- Lint: `npm run lint`
- i18n parity (all 28 locales): `npx vitest run src/renderer/src/core/i18n/__tests__/i18n.test.ts`
- Full unit suite (only when asked): `npm run test:run`
- Override workers if you have enough RAM (PowerShell): `$env:VITEST_MAX_WORKERS=4; npm run test:run`
- Full release gate (only when asked): `npm run test:all`

Note: on Windows PowerShell 5.1, don't use `&&` or `||`. Run separate commands or use `;`.

## Fixing failed tests

- Read the actual error first. Figure out if it's a real bug, a stale test expectation (renamed label, changed UI copy), a missing translation key, or a budget/size limit.
- Fix the real cause. Don't delete tests, add `.skip`, or loosen assertions just to get a green run.
- Only update a test expectation when the app behavior intentionally changed, and say why.
- After fixing, re-run just the failed test files and confirm `npm run typecheck` still passes.

## When you're done

Give a short summary: what you ran, what passed/failed, what you fixed (with file names), and anything you skipped (like Rust or E2E if it wasn't relevant).
