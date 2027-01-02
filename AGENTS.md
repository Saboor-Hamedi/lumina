---
description: Brinsharp workspace guardrails for clean lightweight UI, DRY components, testing per TESTING.md, and user-facing docs.
---

# Brinsharp Engineering Guardrails

## 1. Clean, Lightweight UI
- Keep popovers, panels, and menus slim, crisp, and theme-matched (prefer lightweight floating menus over blocking modals).
- Avoid visual clutter: no radial glows, muddy shadows, or redundant chrome on logos, welcome views, or menus.
- Never mutate `:root` CSS variables or trigger store/disk writes on every drag frame; update local preview via DOM refs during drag and commit once on pointer release (`onCommit`).
- Keep all user-facing copy plain and human—never expose internal implementation jargon (e.g., "GPU-composited", internal file paths, or raw backend errors).

## 2. DRY, Minimal Code
- Always unify shared UI into a single standalone component instead of duplicating palettes, pickers, or logos across features (for example: `ColorPicker` backed by `DrawColorPad` across Accent Color, Folder/Note Context Menu, and Settings; `BrandLogo3D` across Screen Loader, Welcome, Agent, and TitleBar).
- Keep edits surgical and minimal—never dump unsolicited boilerplate or migration code.
- Preserve wire/protocol compatibility (such as `X-Lumina-Device-Id`, `X-Lumina-Guest-Id`, and `.lumina/` vault paths) during user-facing branding updates.

## 3. Testing Always Follows `TESTING.md`
- After any code change, follow `TESTING.md`:
  1. Run `npm run typecheck` first.
  2. Run targeted Vitest tests (`npx vitest run --changed` or the specific affected test files). Do not run the full 250+ file suite unless explicitly requested.
  3. Run `npm run build:renderer` whenever changing Vite config, bundling, or dynamic imports.
- Fix root causes—never delete tests, add `.skip`, or weaken assertions just to get a green run. Only update test expectations when app behavior intentionally changed, and state why.
- Report a short verification summary: what ran, what passed/failed, what was fixed, and what was skipped.

## 4. `brain/` Documentation
- `brain/` syncs directly to the public documentation site and serves as the agent's second brain.
- Keep every file in `brain/` human-written, free of emojis, free of internal source paths or developer/file-system jargon, and free of hardcoded app version numbers.
