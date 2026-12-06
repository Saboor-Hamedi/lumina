# Lumina Browser Bookmarks (v1) — Design & Implementation Plan

## Product & UX Spec
- **Model:** Purely browser-only bookmarks (no read/unread queue, no note-linking) with **single-level folders** + `Unfiled`.
- **1-Click Save + Inline Edit Bar:**
  - Star icon in the URL bar + `Ctrl/Cmd+D` (working both in the toolbar and forwarded from inside the live WebView via `BROWSER_SHORTCUT_BRIDGE_SCRIPT`).
  - Clicking an empty star immediately saves the page and opens a **compact inline edit bar below the URL bar** (edit title, pick/create folder, pin/unpin to Home, or remove) — shifting the WebView cleanly without hiding or flickering the webpage.
  - Clicking a filled star re-opens the inline bar for that existing bookmark.
- **Bookmarks Panel:**
  - Lives alongside `History` and `Accounts`.
  - **Collapsible accordion folder sections** stacked vertically + instant **FTS5 search**.
  - Native Lumina `ContextMenu` for bookmarks (Open, Open in new tab, Pin/Unpin, Move to folder, Edit, Delete) and folders (Rename, Delete).
  - **Safe folder deletion:** Deleting a non-empty folder keeps all its bookmarks and moves them to `Unfiled`.
- **Home Screen & Omnibox:**
  - **Pinned** bookmarks appear on the Browser Home grid (replacing/extending the starter quick links).
  - Saved bookmarks rank in **Omnibox autocomplete** by title, URL, domain, and folder.

## Storage & Architecture
- **Dedicated SQLite + FTS5 DB (`lumina-browser-bookmarks.db`):**
  - Core module: `crates/lumina_core/src/browser_bookmarks.rs` (isolated from `lumina-browser-history.db` so clearing history never touches bookmarks; zero duplication in `app-config.json`).
  - Tables: `bookmark_folders`, `bookmarks` (`UNIQUE(canonical_url)`), and external-content `bookmarks_fts` with `INSERT`/`UPDATE`/`DELETE` triggers.
  - Canonical URL deduplication so tracking params never create duplicate bookmarks.
  - Unit tests in `crates/lumina_core/src/browser_bookmarks.rs`.
- **Rust IPC Commands:**
  - `src-tauri/src/commands/browser_bookmarks.rs` using `spawn_blocking` (registered in `src-tauri/src/commands/mod.rs` and `src-tauri/src/lib.rs`).
  - Bridged in `src/renderer/src/core/tauriBridge.ts`.
- **Frontend Browser Module:**
  - Isolated client in `src/renderer/src/features/browser/utils/browserBookmarksClient.ts`.
  - Store state & helpers in `src/renderer/src/features/browser/utils/browserStore.ts` & `browserUrl.ts`.
  - Inline edit bar, collapsible accordion Bookmarks panel, Home screen pinned grid, and native `ContextMenu` in `src/renderer/src/features/browser/LuminaBrowserTab.tsx` & `css/browser.css`.
- **Scope:** Lean v1 (no HTML/JSON import/export yet).
