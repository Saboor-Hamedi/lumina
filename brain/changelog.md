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
