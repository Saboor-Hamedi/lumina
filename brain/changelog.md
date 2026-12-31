# Lumina v4.1.4 — Release Notes

## What's New

- **Multilingual Support (28 Languages)**: Lazy-loaded locale engine with LRU caching, safe retry backoff, OS-native script font fallbacks, and 100% translation parity across the UI, Metadata & Note Actions, Editor placeholder, and Agent Composer.
- **Lumina Icon System**: Borderless soft-solid file glyphs, 2-tone rounded folders (with dedicated Calendar/Daily, Code, and Media marks), and unified colorful Left & Right Activity Bars (including Settings).
- **Custom Lumina Task Checkboxes**: Rounded, theme-adaptive, zoom-aware checkboxes with an animated SVG checkmark and crisp completed-task styling.
- **Command Palette Overhaul**: Fixed height across Search and Command modes (zero shrinking), dynamic `>` icon button without background, aligned flush with the TitleBar (including Backdrop and Zen modes), faster rendering, and Escape returning cleanly to Command Mode from setting pickers.
- **Agent Empty State & Customization**: Centered Composer over a subtle 3D Lumina watermark with minimal quick-action chips, inline Usage & Analytics view, cleaner typography customization (font family, size, line height), and table **Insert** / **Copy** toolbar buttons.
- **Screen Recorder Upgrades**: Saves MP4 when supported (with WebM fallback), pinned Web Audio graph so audio stays intact on long recordings, steadier voice dynamics, reduced draft-write overhead, and snappier recording performance.
- **3D Watermark Welcome & Boot Loader**: Replaced text-heavy welcome and boot loader visuals with a pure-CSS 3D Lumina watermark.
- **Simplified Note Header**: Removed the redundant top-right three-dot menus and moved **Export…** directly into the **Add property → Note Actions** popover.

## UI & Theme Improvements

- **Parchment-Level Depth Across Core Themes**: Added true 5-layer surface separation (`--bg-activitybar`, `--bg-sidebar`, `--bg-app`, `--bg-editor`, `--bg-panel`/`--bg-card`) to Cozy Slate, Catppuccin Mocha, Tokyo Night, Nord, Dracula, Gruvbox, Obsidian, Minimal Light, and Porcelain.
- **Unified Islands UI & Edges**: Matched rounded card geometry and softer hairline borders across Sidebar, Editor, and Agent, and prevented opening Sidebar + Agent together from crushing the Editor and tables.
- **Code Blocks & Tables**: Applied theme-derived tinted code-block headers for all themes, removed loud accent color leaks from tables, removed the table search button and `ƒx` formula bar, added proportional full-width columns (fixing the 34px right-side gap), made the header pencil icon hover-only, and fixed Table/Source toggle shaking.
- **Unified Editor Zoom**: Added `--editor-zoom-scale` so images, checkboxes, headings (`h1`–`h6`), and editor text scale together cleanly.
- **Cleaner TitleBar & Meta Profile**: Unified the non-Mac left sidebar toggle into the app logo (no hover background), removed the border/background/glow from the MetaProfile emoji button, and kept the Workspace Switcher dropdown fully opaque when unfocused.

## Fixes

- **Workspace Switcher Transparency**: Prevented the open dropdown from fading to `opacity: 0.72` when the cursor leaves the title bar or focus leaves Lumina.
- **Table Right Gap & Undo Shake**: Removed the leftover `calc(100% - 34px)` gutter offset and fixed-width locks, removed row-enter animations on undo, and eliminated the `Table`/`Source` active-border geometry shift.
- **Draft Write Warning Spam**: Fixed base64 slicing after `;base64,` for MIME types containing commas and deduplicated warnings per recording session.
- **i18n & Test Stability**: Fixed circular-import TDZ issues in `SettingStorePersistence`, aligned tests with the updated UI, and kept all 184 feature test files (1,307 tests) and `npm run typecheck` passing.

## Knowledge Graph Upgrades

- **2D & 3D Visual Overhaul**: Switched to a muted Swiss editorial cluster palette, curved hairline edges in 2D, solid opaque-backed shaded 2D balls (edges no longer bleed inside nodes), smooth `24×24` semantic 3D WebGL geometries (spheres, octahedron tag diamonds, icosahedron mentions) with matte `MeshLambertMaterial` + emissive fill, single-draw-call deterministic starfield, dark-mode `FogExp2` depth fade, and truncated long non-priority 2D labels.
- **Instant Settled Open & Ambient Pulses**: Replaced random rectangular spawning with a deterministic golden-angle spiral (2D) / Fibonacci sphere (3D) plus off-thread `physics.worker.ts` pre-warming, O(1) `nodeById` drag lookups, and visible Energy Pulses along shortest paths, hovered/selected links, and hub highways in both 2D and 3D.
- **Actionable Workflows & Error Isolation**: Added `GraphCanvasErrorBoundary` (keeps `GraphSidebar` alive if a canvas crashes), `Alt+Click` focus breadcrumbs (`← Back`), one-click Ghost-to-Note creation with backlinks, **Suggested Bridges** with one-click `[[wikilink]]` insertion, **Pinned Views (Camera Landmarks)** stored per workspace under `graphLandmarks` in `<app_data_dir>/app_config.json`, contextual hover-card badges/hints, and a compact `216px` 2-column Graph Sidebar.
- **Model Safety & Rust Parity**: Deduplicated edges and skipped self-links / empty `[[ ]]` targets in `graphBuilder.ts`, unified `#tag`/`@mention` casing, disambiguated duplicate note titles, extracted `useGraphActions.ts` and `utils/graphGuides.ts` to keep files under 700 lines, added `build_rich_graph_data_impl` + Tauri IPC command `build_rich_graph_data` in `lumina_core` (52 Rust tests passing), and wired `GraphDataHook.ts` to offload vaults with ≥ 150 notes to Rust with safe JS fallback.
- **Structured 2D/3D Layouts & Large-Vault Performance**: Upgraded Cluster Island (size-aware non-overlapping packing + hub-centered orbits + labels cleanly above hulls with node counts), Radial (proportional cluster angular sectors), and Timeline (cluster-grouped horizontal swimlanes). Added 2D screen-space LOD (`drawNode` skips redundant backing disks `< 3.5px` and radial gradients `< 5.5px`), guarded `makeUndirectedEdgeKey` allocations behind `hasShortestPath` in both 2D and 3D, snapshotted settings outside 3D `linkColor`, throttled hull recomputation (`650ms` above 800 nodes), tuned ambient hub pulses & particle resolution on `> 1,000` link graphs, pre-warmed `SET_LAYOUT` switches in `physics.worker.ts`, and added a `notes / total` breakdown pill with hover counts in `GraphSidebar.tsx`.
- **Workspace Stats, Switcher & TitleBar Polish**: Unified `WorkspaceStat` and `WorkspaceSwitcher` to `--font-editor` (with `tabular-nums` in stats), switched the stats KPI strip to a balanced 3-column grid, maximized the window by default with draggable `#screen-loader` (`data-tauri-drag-region`), and enlarged/aligned only the Minimize, Maximize, and Close buttons flush to the top-right edge.
