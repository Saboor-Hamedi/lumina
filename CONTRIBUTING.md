# Contributing to Brinsharp

Thank you for your interest in contributing to **Brinsharp**! Every bug fix, UI refinement, performance improvement, and test helps make Brinsharp a faster, calmer, local-first workspace.

---

## Contributor Roles

Pick the area that matches your strengths — you can contribute to one or across several:

| Role | What You Work On | Key Directories |
| --- | --- | --- |
| **UI & Design Systems** | Islands & Classic layouts, micro-interactions, theme tokens, accessibility, cross-platform visual parity | `src/renderer/src/assets/`, `src/renderer/src/ui/`, `src/renderer/src/features/theme/` |
| **Editor, Canvas & Graph** | CodeMirror 6 extensions, Markdown covers/metadata, Spatial Canvas (`.canvas`), 2D/3D Knowledge Graph | `src/renderer/src/features/Editor/`, `src/renderer/src/features/canvas/`, `src/renderer/src/features/graph/` |
| **AI Copilot & Voice** | Provider integrations (Ollama, DeepSeek, OpenAI, Claude), diff approval cards, multi-file undo, voice input | `src/renderer/src/features/AI/` |
| **Rust Core & Tauri** | Parallel vault scanning, fuzzy search, async IPC commands, ConPTY/PTY terminal, native builds | `crates/lumina_core/`, `src-tauri/` |
| **QA & Testing** | Unit tests, integration tests, Rust core tests, and end-to-end (E2E) regression checks | `test/`, `crates/lumina_core/` |
| **Docs & Community** | Architecture specs, shortcuts docs, issue triage, release notes | `brain/`, `README.md`, `docs/` |

---

## UI Alignment Standards (Required for All UI PRs)

Brinsharp's interface follows a disciplined **"Precision Paper & Ink"** aesthetic across both **Islands (Modern)** and **Classic** layout modes. All UI contributions **must** follow these rules:

1. **Use Design Tokens, Never Hardcoded Colors**
   - Always use CSS variables from `src/renderer/src/assets/tokens.css` (`--bg-app`, `--bg-editor`, `--bg-sidebar`, `--bg-activitybar`, `--text-main`, `--text-muted`, `--text-accent`, `--border-subtle`, etc.).
   - Verify your changes in both **Dark** and **Light** themes (at minimum: `Midnight Slate`, `Light`, `Parchment`, and `Nord Frost`).
2. **Reuse Existing UI Primitives**
   - Build menus, dialogs, buttons, inputs, tooltips, and loaders with the shared primitives in `src/renderer/src/ui/` instead of introducing one-off styles.
3. **Preserve Islands & Classic Parity**
   - Test both **Modern (Islands)** and **Classic** UI modes. Ensure aligned `33px` headers, crisp `1px` borders, zero layout shift on toggle, and clean hover/focus-visible states.
4. **Cross-Platform Parity**
   - Keep layouts, scrollbars, and keyboard shortcuts consistent across **Windows**, **macOS**, and **Linux**.
5. **Attach Screenshots / Clips**
   - For any visible UI change, include before/after screenshots (Dark + Light) in your pull request.

---

## Testing Requirements (Unit + E2E)

Every pull request must pass **both** automated unit tests and end-to-end (E2E) verification before it can be merged.

### 1. Automated Unit & Typecheck Suite (Required)

Run the full check locally and ensure everything passes with zero errors:

```bash
npm run test:all
```

This executes:
- `npm run typecheck` — Strict TypeScript verification (`tsc --noEmit`)
- `npm run test:rust` — Native Rust core tests (`cargo test -p lumina_core`)
- `npm run test:run` — Vitest unit and component test suite

You can also run targeted tests during development:

```bash
npx vitest run path/to/your.test.tsx
npm run lint
```

- **New features** must include unit tests covering core logic and edge cases.
- **Bug fixes** should include a regression test that fails without the fix and passes with it.

### 2. End-to-End (E2E) Verification (Required)

Because Brinsharp combines a React 19 renderer with a native Tauri 2.0 + Rust backend, unit tests alone are not enough. Before opening a PR, run the full app end-to-end:

```bash
npm run dev
```

Verify the full user flow in the running desktop app:
- Exercise the exact user workflow your PR touches (clicks, keyboard shortcuts, persistence across reload/restart).
- Confirm no console errors, broken IPC calls, or Rust panics occur.
- For UI changes, verify both **Islands** and **Classic** modes, plus **Dark** and **Light** themes.
- Summarize the E2E steps you ran in your PR description.

---

## Development Workflow

1. **Fork & Branch**
   ```bash
   git checkout -b feat/short-description
   # or: fix/short-description
   ```
2. **Keep PRs Focused**
   - One logical change per PR makes review faster and safer.
   - Open an [issue](https://github.com/Saboor-Hamedi/brinsharp/issues) first before starting large architectural changes.
3. **Commit Messages**
   - Use clear, imperative commit messages (e.g., `fix(editor): preserve scroll position on split`, `feat(themes): upgrade Islands preview cards`).
4. **Open a Pull Request**
   - Fill out `.github/PULL_REQUEST_TEMPLATE.md` completely, including unit test output and E2E verification notes.

---

## Getting Help

- Found a bug? [Open a bug report](https://github.com/Saboor-Hamedi/brinsharp/issues/new/choose).
- Have a feature idea? [Open a feature request](https://github.com/Saboor-Hamedi/brinsharp/issues/new/choose).
- Want to understand the architecture? Start with [`brain/purpose.md`](./brain/purpose.md) and [`brain/lumina.md`](./brain/lumina.md).
