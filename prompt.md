# Lumina Refactoring & Code Quality Roadmap

## Project Standards (Read Before Coding)
- **File size limit:** Keep files **under 700 lines** (and **never go beyond 800 lines**). If a file approaches the limit, split cohesive logic into sibling modules prefixed with the main module name, keeping the original file as a thin main entry point.
- **Zero breaking changes:** Preserve all public exports, default exports, TypeScript interfaces, and IPC contracts.
- **Documentation:** Add a human-toned header comment noting the 700/800-line standard and clear, concise function-level JSDoc comments explaining what each function does.
- **Verification:** Run `npm run typecheck`, relevant Vitest suites, and `cargo check` (for Rust changes) after every refactor.

---

## Completed
- [x] **Copy/Paste Data-Loss & Folder/Media Support** — Added Rust `copy_file` & `copy_folder` (`src-tauri/src/commands/workspace.rs`, `src-tauri/src/lib.rs`, `src/renderer/src/core/tauriBridge.ts`), fixed note copy stripping `relativePath`/`fileName`, fixed folder & binary media paste (`src/renderer/src/features/Navigation/hooks/useContextMenu.tsx`).
- [x] **Unified Rename Pipeline & Collision Guards** — Consolidated note/media/folder rename into `src/renderer/src/core/hooks/renameNote.ts`, removed duplicated inline rename in `SidebarItem.tsx`, added Rust `dst.exists()` & Windows case-only rename guards.
- [x] **Editor Save Races & Untitled Lifecycle** — Added monotonic edit-version guard + follow-up save queue in `src/renderer/src/core/editor/EditorState.ts`, fixed external conflict re-dirtying, added optimistic rollback on `Untitled` note/canvas creation failure (`useWorkspaceActions.ts`).
- [x] **`workspaceStore.ts` Split** (1,840 → 95 lines) — Split into `workspaceStoreTypes.ts`, `workspaceStoreTabs.ts`, `workspaceStorePanes.ts`, `workspaceStoreNotes.ts`, `workspaceStorePersistence.ts` (all under 700 lines).
- [x] **`LuminaBrowserTab.tsx` Split** (1,492 → 364 lines) — Split into `LuminaBrowserNativeBridge.ts`, `LuminaBrowserChrome.tsx`, `LuminaBrowserPanels.tsx`, `LuminaBrowserHome.tsx` (all under 700 lines).
- [x] **`SettingStore.ts` Split** (1,046 → 57 lines) — Split into `SettingStoreTypes.ts`, `SettingStoreDefaults.ts`, `SettingStorePersistence.ts`, `SettingStoreLayout.ts` (all under 700 lines).
- [x] **`tauriBridge.ts` Split** (1,364 → 134 lines) — Split into `tauriBridgeWorkspace.ts`, `tauriBridgeBrowser.ts`, `tauriBridgeMedia.ts`, `tauriBridgeSystem.ts` (all under 700 lines).

---

## Next Up (Go One by One)

### 1. Core Infrastructure *(Highest Leverage)*
- [ ] **`src/renderer/src/core/shortcuts/useKeyboardShortcuts.ts`** (1,097 lines)
  Break global keyboard shortcut handlers into domain modules (navigation, editor/formatting, tabs/panes, modals/app) to prevent keybinding conflicts.
- [ ] **`src/renderer/src/core/hooks/useFontSettings.ts`** (1,027 lines)
  Split font catalog/defaults, DOM CSS variable sync, and custom font loading into focused modules.

### 2. Heavy Feature & UI Files
- [ ] **`src/renderer/src/features/graph/Graph.tsx`** (1,390 lines)
  Split 2D/3D canvas rendering, graph controls/sidebar, force layout logic, and node interaction handlers.
- [ ] **`src/renderer/src/features/commandpalette/CommandPalette.tsx`** (1,271 lines)
  Split search/ranking state, preview pane, keyboard navigation, and result list rendering.
- [ ] **`src/renderer/src/features/AI/tools/lumina.ts`** (1,579 lines)
  Split AI tool schemas and executors by domain (files/notes, folders, search/graph, browser/system).
- [ ] **`src/renderer/src/features/table/tableCell.ts`** (1,752 lines) & **`src/renderer/src/features/table/tableExtension.ts`** (1,426 lines)
  Split CodeMirror table editing engine into cell editing, keyboard navigation, decoration widgets, and formatting utilities.

### 3. Rust Backend (`src-tauri/src/`)
- [ ] **`src-tauri/src/mcp/server.rs`** (1,958 lines)
  Split MCP JSON-RPC transport, tool registry/schemas, and vault/note tool handlers into `src-tauri/src/mcp/` submodules.
- [ ] **`src-tauri/src/commands/recorder.rs`** (1,177 lines)
  Split device discovery, audio capture pipeline, and file encoding/export helpers.
- [ ] **`src-tauri/src/export.rs`** (1,108 lines)
  Split HTML/PDF/Markdown bundle generators and filesystem utilities into `src-tauri/src/export/` submodules.

### 4. Verification Checkpoint
- [ ] Run `npm run test:all` (`tsc --noEmit` + `cargo test -p lumina_core` + full Vitest suite) to verify the entire repository is green.
