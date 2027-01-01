# Brinsharp v4.1.4 Release Notes

## What's New

- **28 Interface Languages**: Added a lazy-loaded locale engine with LRU caching, safe retry backoff, OS-native script font fallbacks, and full translation coverage across the UI, Note Actions, Editor placeholder, and Agent Composer.
- **New Icon System**: Replaced generic icons with borderless soft-solid file glyphs, two-tone rounded folders (including dedicated Calendar/Daily, Code, and Media marks), and matching colorful Left and Right Activity Bars.
- **Custom Brinsharp Task Checkboxes**: Rounded, theme-adaptive, zoom-aware checkboxes with an animated SVG checkmark and clean completed-task styling.
- **Command Palette Overhaul**: Fixed height across Search and Command modes so the dialog never jumps, removed the background box from the `>` icon button, aligned the palette flush with the TitleBar (including in Backdrop and Zen modes), improved filtering speed, and made `Escape` return cleanly from setting pickers to Command Mode.
- **Agent Empty State**: Centered the Composer over a subtle 3D Brinsharp watermark with minimal quick-action chips, inline Usage and Analytics view, and cleaner typography settings.
- **Screen Recorder Upgrades**: Saves MP4 when supported (falling back to WebM), pins the Web Audio graph so audio stays intact on long recordings, stabilizes voice dynamics, and cuts draft-write overhead.
- **Unified Pulse Boot Loader**: Replaced text-heavy loading screens with a centered `PulseLoader` across app startup, Canvas, and 2D/3D Graph transitions, and added WebView2 anti-throttling flags so backgrounded windows finish loading without stalling.
- **Simplified Note Header**: Removed the duplicate top-right three-dot menu and moved **Export...** into the **Add property -> Note Actions** menu.

## UI & Theme Improvements

- **Consistent Surface Depth Across Themes**: Brought the 5-layer surface separation from Parchment (`--bg-activitybar`, `--bg-sidebar`, `--bg-app`, `--bg-editor`, `--bg-panel`/`--bg-card`) to Cozy Slate, Catppuccin Mocha, Tokyo Night, Nord, Dracula, Gruvbox, Obsidian, Minimal Light, and Porcelain.
- **Unified Panel Geometry**: Matched rounded corners and softer hairline borders across the Sidebar, Editor, and Agent, and kept opening the Sidebar and Agent together from crushing the Editor and tables.
- **Cleaner Tables**: Removed loud accent leaks, the table search button, and the `fx` formula bar; made columns fill the full table width (removing the 34px right-side gap); fixed pair-wise column resizing and first-column freeze alignment; added `Shift + Enter` line breaks inside cells; replaced the link modal with a compact two-button floating menu (`Add` / `Remove`); fixed table image resizing, centered captions, and lightbox renaming; and stopped the `Table`/`Source` toggle from shifting layout.
- **Unified Editor Zoom**: Added `--editor-zoom-scale` so images, checkboxes, headings (`h1` to `h6`), and body text scale together.
- **TitleBar & Meta Profile**: Merged the non-Mac sidebar toggle into the app logo, removed the border and glow around the MetaProfile icon, and kept the Workspace Switcher dropdown opaque when the window loses focus.

## Knowledge Graph Upgrades

- **Large-Vault 2D Performance**: Added a batched edge renderer (`buildFlatEdgeCache` with a reusable typed-array scratch buffer), a spatial hash index (`GraphSpatialIndex`) for fast pointer hit-testing, O(1) viewport bounds culling, screen-space LOD painting (skipping heavy glows and gradients on tiny nodes), and kinetic pan inertia.
- **Smoother 3D Graph**: Switched to a spherical default force layout, lower-cost WebGL geometries with matte `MeshLambertMaterial`, single-draw-call starfield, dark-mode `FogExp2` depth fade, and a `PulseLoader` transition when switching between 2D and 3D. Unmounting inactive graph tabs keeps other open notes fast.
- **Persistent Layouts & Snappy Controls**: Remembered your last chosen layout mode across restarts, made cluster hulls morph dynamically when switching layouts, throttled sliders on RAF leading edges, wrapped heavy filter toggles in React transitions, and tightened the hover card and zoomed-in node labels.
- **Workflows & Rust Parity**: Added `GraphCanvasErrorBoundary` so a canvas error never hides the sidebar, `Alt + Click` focus breadcrumbs (`<- Back`), one-click Ghost-to-Note creation with backlinks, Suggested Bridges with one-click `[[wikilink]]` insertion, per-workspace Pinned Views (`graphLandmarks`), and Rust-accelerated graph building (`build_rich_graph_data`) for vaults with 150 or more notes.

## Fixes

- **Workspace Switcher Transparency**: Stopped the open dropdown from fading when the cursor leaves the title bar or the app loses focus.
- **Table Editing**: Fixed `Delete` and `Backspace` being intercepted while editing a single cell, removed row-enter animations on undo, fixed multi-column delete highlighting, and suppressed the editor selection toolbar inside table cells.
- **Recording Draft Warnings**: Fixed base64 slicing after `;base64,` for MIME types containing commas and deduplicated warnings per session.
- **Stability & Tests**: Resolved circular-import TDZ issues in `SettingStorePersistence`, aligned tests with the updated UI, and verified `npm run typecheck` and the feature test suites.
