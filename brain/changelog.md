# Lumina v3.3.6 — Changelog

## New Features
- **Detached Side-Docked Native Embedded Browser**: Browse documentation, YouTube, and research right alongside your notes and Lumina AI inside a full-height, rounded-corner native child WebView (`WebView2` on Windows, `WKWebView` on macOS). Drag the browser dock between the Left and Right edges, switch virtual tabs instantly on a single warm low-RAM WebView, use smart search bangs (`@yt`, `@gh`, `@wiki`, `@g`, `@ddg`, `@bing`, `@p`), and zoom with `Ctrl/Cmd + +/-/0` or the native right-click menu.
- **SQLite + FTS5 Deduplicated Browser History**: Dedicated WAL-mode SQLite store (`lumina-browser-history.db`) with canonical URL and search-query deduplication — repeat searches update in place with an atomic visit-count badge (`2×`, `3×`, …) instead of creating duplicate entries. Powered by an FTS5 full-text index for instant prefix search, individual item deletion, and one-click clear all.
- **Cross-Rail Draggable Activity Bars & Native Right-Click Menu**: Drag and drop icons freely within or across the Left and Right Activity Bars (swap in place on hover or insert cleanly with a 2px drop indicator), and right-click either rail to show/hide icons, move them between sides, hide the rail, or reset to the default layout.
- **Lumina AI Dock Status Bar**: Added a `28px` native Status Bar at the bottom of the Lumina AI dock featuring **New Chat**, **Analytics**, **Clear**, and live message/thinking status — aligning the Lumina composer flush with the bottom of the Sidebar and Editor.
- **14 Bundled Offline Studio Wallpapers (Note Covers & App Backdrop)**: Added 3 new photorealistic offline scenes (*Midnight Rain*, *Ocean Waves*, *Deep Sea Whale*) alongside 11 curated studio wallpapers, all embedded directly inside the production binary with zero external network requests.

## Improvements
- **Unified Resizer Gap & Smooth Hover Animation**: Standardized the Lumina AI dock, Browser dock, Sidebar, and Editor split resizers to the exact same `6px` gap, `2px` inset indicator line, and smooth `180ms` hover/drag transition — removing the double outer gap between the main window and side docks.
- **Consistent `28px` Chrome Across Headers**: Matched the Left Sidebar header, Right Inspector header, Lumina AI dock header, and Browser tabbar to the exact `28px` height and `--bg-shell` background of the TitleBar.
- **Non-Blocking Command Palette Over Live Browser**: Added geometric overlap detection so the embedded browser stays live and unobstructed whenever the Command Palette or dialogs do not overlap the browser viewport.
- **Crisp Default Backdrop Rendering**: Disabled `scale(1.04)` resampling when Backdrop blur is `0px` so wallpapers remain subpixel-sharp until blur is turned up.
- **Crash-Resilient Screen Recorder**: Hardened Lumina Recorder draft recovery so interrupted recordings are preserved and recoverable.

## Fixed
- **Browser Freeze on Search + Drag & ActivityBar Overflow**: Eliminated Windows WebView2 UI-thread deadlocks during concurrent page loads and resizing via single-in-flight IPC backpressure and cached rounded-corner GDI regions (`SetWindowRgn` without forced redraws), and clamped WebView bounds strictly to the dock container so resizing never overlaps the Activity Bar.
- **Blank White Screen on Browser Link Clicks**: Removed `pointerdown`/`focus` navigation hooks from the embedded WebView bridge and replaced them with native `ICoreWebView2Controller::add_GotFocus` focus tracking so link clicks and redirects never abort.
- **Inline Lumina Positioning (`Ctrl + K` & Ask AI Button)**: Fixed Inline Lumina opening at the top of the editor; it now anchors directly under the editor cursor on `Ctrl + K` and directly below the clicked Ask AI button.
- **Theme Accent Color Resetting**: Guarded `useFontSettings` against partial `settings.json` update broadcasts so toggling unrelated settings (like sidebar or layout state) no longer wipes your custom accent color.
- **Broken Note Covers Across Production Builds**: Persisted stable `presetId` references and added automatic legacy Vite-hash fallback resolution in `MetaBackground` so saved note covers never break across builds or offline launches.
- **Windows MSVC Release Build Linker Error (`CVT1100` / `LNK1123`)**: Removed duplicate `resource.lib` linking from `src-tauri/build.rs` so Windows release installers link cleanly.
