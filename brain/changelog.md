# Lumina v3.4.3 — Changelog

## New Features

- **Live Native PDF & Full Note Overlays on Canvas**: Drag `.pdf` files or `.md` notes from the sidebar (or drop PDFs from your computer) straight onto a Canvas to read and scroll full native PDFs and formatted Markdown notes right on the board — razor-sharp at native DPI across every zoom level, with smooth drag/resize handles, undo-safe commits, open-in-tab actions, and `pdfPath`/`noteRefId` persistence in `.canvas` JSON.
- **Draw.io-Style Quick-Connect Arrows**: Hovering shapes, live Notes, or PDFs reveals directional cardinal arrows (`▲ ► ▼ ◄`) — click to spawn & link a connected node (without popping open a label editor) or drag onto any other element to snap and bind a magnetic connector.
- **One-Click "Visualize on Canvas" (Offline)**: Added **Visualize on Canvas** to the Editor `⋮` menu. Deterministically converts selected text (or the full note) — including fenced ` ```mermaid ` blocks, `A -> B -> C` arrow flows, headings, bullets, and prose — into an editable `.canvas` diagram embedded inline as `![[...]]`.
- **AI Response Translate, Cambridge Dictionary & Inline Reply**: Selecting any text inside a Lumina AI response floats a borderless **Translate | Reply** toolbar:
  - **Dictionary** (auto-opened for single English words): Cambridge-style headword, italic part of speech, phonetic `/.../`, speaker pronunciation (wired to Lumina Live Mode DeepSeek TTS with studio audio and neural voice fallbacks), numbered definitions, bulleted examples, and clickable synonyms.
  - **Translate**: Key-less translation across 14 languages using Lumina's custom `Popover` dropdown, selectable result text, frosted borderless surface, and viewport-aware top/bottom placement.
  - **Reply**: Inserts a clean, truncated 15-character accent-highlighted inline reference directly inside the Composer (no backticks or top pill) that automatically expands to the full quoted block when sent.
- **New 3D App Icon & TitleBar Polish**: Updated the app logo across all UI surfaces (optimized 128×128 and 64×64 PNGs for zero decode overhead), regenerated every Tauri/Windows/Task Manager `.ico` and app icon via `make:icons`, added `cargo:rerun-if-changed` guards in `build.rs`, placed a 21×21 hover-animated emblem above the ActivityBar with a clean `|` divider before the Workspace switcher, and removed the duplicate logo from the Workspace dropdown.
- **Clean, Watermark-Free PDF, Word & HTML Exports**: Exported documents now strip YAML frontmatter, `![[...]]` syntax, `---` rules directly under headings, raw `[!NOTE]`/`[!IMPORTANT]` callout markers, and checkbox inputs (`☑`/`☐` symbols instead); justify prose paragraphs; remove left borders/boxes from quotes & callouts; strip Mermaid and inline `code` backgrounds; clear all `@page` headers/footers; and pre-render inline `![[canvas]]` embeds directly as SVG (PDF/HTML) or PNG (Word).

## Improvements & Fixes

- **Canvas Drag & Drop Polish**: Suppressed the full-screen drop placeholder over `.lumina-draw-root`, fixed sidebar drag detection so Notes/PDFs drop onto Canvas instead of opening new tabs, and eliminated duplicate canvas rendering ghosts behind live overlays.
- **Export Modal & Preview Fixes**: Fixed `Escape` inside the sandboxed export preview iframe so pressing `Escape` closes both single and batch export modals immediately; added HTML export parity and cleaner print pagination (`break-inside: avoid-page` on code blocks, repeating `thead`/`tfoot`).
- **Command Palette, Live Embeds & Slide Deck**: Added **Present slides** and **Export slides (PDF)** to the Canvas Command Palette, live `![[canvas]]` embed refresh via `ViewPlugin` with missing-canvas fallback cards, touch swipe controls on `DrawSlideDeck`, CSS color sanitization and empty-slide SVG fallbacks in PDF slide export, and modular extractions (`canvasGrid.ts`, `drawPropertiesMeta.ts`) keeping all `lumina-draw` source files strictly under 700 lines.

---

# Lumina v3.4.2 — Changelog

## New Features

- **Lumina Canvas Studio Overhaul**: Rebuilt `.canvas` with instant note-style auto-save, a clean default whiteboard (Dots / Lines / Ruled Notebook Paper / Clean persisted in `settings.json`), smooth drag-to-place for Shapes, Sticky Notes, Knowledge Cards, Stickers, and Coloring Art, magnetic Quick-Connect ports, and context-aware Lumina AI + MCP diagram generation.
- **Creative Brush Studio & Kid-Friendly Mode**: Added 4 expressive brushes (**Pen**, **Marker**, **Crayon**, **Magic** rainbow) with single-click dot support and custom tool cursors, **Mirror 2× / 4×** symmetry drawing, **Paint Bucket** (`B`), 5 curated color palettes (**Std · Crayons · Pastel · Neon · Ocean**), grouped coloring templates, centered stickers, **Stylus Palm Rejection**, and a 1-click **Undo** banner after clearing a board.
- **Per-Canvas Paper Tint**: Choose from 6 per-board backgrounds (**Auto**, **Warm Cream**, **Soft Sky**, **Mint Paper**, **Chalkboard**, **Midnight**) saved inside each `.canvas` file and preserved across PNG, SVG, and PDF exports.
- **Multi-Frame Slide Deck & Native PDF Export**: Turn Section Frames (`F`) into a keyboard-driven presentation (`←` / `→` / `Space` / `Esc`) and export slides to crisp landscape vector PDFs via the native OS save picker.
- **Live `![[diagram.canvas]]` Embeds & 1-Click Mermaid → Canvas**: Embed `.canvas` boards directly inside Markdown notes with live theme-aware previews, or click **Open in Canvas** on any Mermaid diagram in notes or AI chat to edit it visually.
- **Canvas Command Palette & 28 Customizable Shortcuts**: Press `Ctrl + K` (or `/`) inside Canvas for instant fuzzy search across actions, templates, and elements, and customize all 28 Canvas shortcuts under **Settings → Keyboard Shortcuts → Canvas**.
- **3-Section File Explorer & Workspace Hover Menu**: Split the sidebar into clean, drag-resizable **Notes**, **Canvases**, and **PDFs** sections (saved in `settings.json`) with hover `+` creation buttons, isolated per-section hover scrollbars, theme-aware Canvas SVG hover previews, and a hover Workspace menu.

## Improvements & Fixes

- **Native Save Pickers for All Canvas Exports**: PNG (2×), Selection-Only PNG/SVG, Vector SVG, `.lumina.json`, `.excalidraw`, and Slide PDF exports all open the native OS save dialog.
- **Shortcut & Window Drag Polish**: Excluded Canvas surfaces from `Alt + Click` window dragging so `Alt + Drag` duplicates shapes smoothly; moved **Documentation** to `Ctrl + Alt + D` so `Ctrl + D` duplicates on Canvas without conflicting with Documentation or `Ctrl + Shift + D` (Delete).
- **Section-Specific Drag & Drop + PDF Pass-Through**: Dragging external files onto the sidebar now shows allowed/blocked feedback per section (Notes / Canvases / PDFs) and passes smoothly over open PDF tabs without freezing tooltips.
- **Global Touchscreen Ergonomics & Theme Consistency**: Improved touch/pinch gestures (10% atomic Canvas zoom steps), unified Canvas tooltips with Lumina's native tooltip system, matched Layer/Modal rename inputs to the active theme, auto-closed the Browser dock when closing its last tab, and improved Windows minimize/restore repaint behavior.

---

# Lumina v3.3.7 — Changelog

## New Features

- **Live Mermaid Preview While Editing**: Editing inside any ` ```mermaid ` fence now renders a blazing-fast, zero-shake live preview directly below the block (matching KaTeX UX), keeping the last valid diagram visible with a subtle status indicator while typing incomplete syntax.
- **Publication-Grade Transparent HD Mermaid Export**: Upgraded **Copy as Image** on Mermaid diagrams to export pure-transparent 3×–4× vector-native HD PNGs (no background card or border) with crisp inlined typography — ready to paste directly into theses, papers, and slides.
- **Automatic External Agent Markdown Normalization (MCP)**: Notes created or updated by external MCP agents (Claude, Cursor, OpenCode, etc.) via `lumina_create_note` / `lumina_update_note` are automatically normalized to Lumina's native format — preserving existing YAML frontmatter (`id`, `title`, `createdAt`, `tags`), stripping conflicting `%%{init: ...}%%` Mermaid theme overrides, and normalizing line endings and spacing.
- **Lumina Recording Dock, Webcam PiP & Cinematic Studio**: Added a complete local screen recording suite (`LuminaRecordingDock`, `LuminaWebcamBubble`, `LuminaKeystrokeOverlay`, `LuminaRecordingReviewModal`, and `LuminaShortsStudioModal`) featuring live Picture-in-Picture & titlebar-safe expanded webcam modes (Circle, Rounded, 16:9, Mirror, 1-click Low-Light boost, and GPU-direct drag), synchronized webcam track capture, crash-safe disk draft streaming via Tauri's `assetProtocol`, and 9:16 / 16:9 / 1:1 Studio export with 3D perspective tilt, click ripples, and audio enhancement.

## Improvements

- **High-Performance Multi-Mermaid & Code Block Rendering**: Added lazy offscreen Mermaid rendering (`IntersectionObserver` with `beforeprint` flush), replaced per-widget React roots with lightweight native DOM buttons in both Mermaid and Code Block headers, shared a single batched `ResizeObserver` across diagrams, added frame-yielding between queued renders, and capped the SVG cache with a 120-entry LRU.
- **Seamless Hover-Only Code & Mermaid Headers**: Removed the header divider border and matched header/body surfaces on both Mermaid and fenced code block wrappers — language labels and action buttons stay hidden at rest and fade in smoothly on hover.
- **Studio Mermaid Typography & Gantt Support**: Upgraded Mermaid to `theme: 'base'` with full-contrast titles, subgraphs, edge-line label pills, clean ER/Class table hairlines, and dedicated Gantt chart theming.
- **Flush Side Docks & Flexible Narrow Browser Resize**: Removed outer left/right window gaps on docked Lumina AI and Browser panels while keeping crisp `6px` Island UI gaps between Editor, Lumina, and Browser, and lowered the Browser dock minimum width to `220px` so small-screen layouts never snap back wider on release.
- **Islands UI Parity for Recording Dock, Review & Studio**: Standardized `LuminaRecordingDock` to Lumina's `36px` header strip and scroll-free Islands UI card layout, added matching Minimize/Maximize controls and under-video `-5s` / Play-Pause / `+5s` seek bars across `LuminaRecordingReviewModal` and `LuminaShortsStudioModal`, organized Studio's right sidebar into two Islands cards with dedicated Framing & Zoom controls, and framed the expanded webcam cleanly above the dock.
- **Supersampled 3D Tilt Clarity in Cinematic Studio**: Raised Studio preview resolution (`1280×720` / `720×1280`), supersampled the offscreen 3D card buffer up to `2×`, and replaced stretched strips with integer-snapped high-quality rendering to eliminate blur during 3D perspective tilt.
- **Modular Support Feature & $2 Minimum Donation**: Reorganized the donation modal into `features/support/` (`LuminaSupportModal`, `LuminaSupportButton`, `utils/`, `css/`) and lowered the minimum donation from $5 to $2 with a 6-preset selector (`$2`–`$100`).
- **Faster Startup & Lazy Recorder Boot**: Lazy-loaded `LuminaRecordingReviewModal`, `LuminaShortsStudioModal`, and `LuminaWebcamBubble` via `React.lazy`, deferred startup draft/webcam IPC by `350ms` to avoid boot contention, and persisted webcam preferences in `app_config.json`.

## Fixed

- **Sidebar Notes Turning Into PDFs on Scroll (Duplicate Key Bug)**: Deduplicated note paths and disambiguated colliding note IDs in `workspaceStore`, scoped `react-virtuoso` item keys by item type + path (`ExplorerVirtuosoList`), and included `snippet.type` in `SortableListItem` memoization — completely eliminating React duplicate-key recycling bugs when scrolling the Explorer.
- **Workspace Re-Add Not Indexing**: Moved the initial indexing guard inside the `setTimeout` callback in `MainLayout` so React StrictMode double-mount cleanup no longer cancels workspace indexing after removing and re-adding a workspace.
- **Blank Gantt Mermaid Diagrams**: Passed a sized offscreen scratch container for width-dependent Mermaid diagrams (`gantt`, `journey`, `timeline`) and switched `.mermaid-content` to full-width flex so Gantt charts never collapse to `0px` wide.
- **Mermaid Syntax Leaking Into Note Metadata**: Added `is_likely_yaml_block` and `is_likely_toml_block` validation in `lumina_core::scanner` so Markdown horizontal rules (`---`) in the note body are never mistaken for YAML frontmatter.
- **Editor Selection & Arrow Navigation Around Mermaid/Code Blocks**: Fixed multi-line selection jumping inside ` ```mermaid ` blocks, fixed `ArrowUp`/`ArrowDown` ejecting the cursor out of actively edited ` ```mermaid ` fences, fixed heading drag-selection freeze in `inlinePreview` and mid-drag widget rebuilds in `Quote`/`Callout`, and eliminated CSS margin collapse on Mermaid/Table block widgets.
- **Backdrop Sliders Dragging the ActivityBar Icon**: Stopped pointer/mouse event propagation inside `BackdropControls` so sliding Padding, Radius, Blur, and Dim never triggers ActivityBar icon dragging.
- **Webcam Lifecycle, Layering & Drag Snap-Back**: Automatically stops the webcam stream when `LuminaRecordingDock` or Review closes, hides the live bubble while Review/Studio is open, fixed dock z-index layering above expanded webcam mode, and eliminated drag-release snap-back by locking final coordinates before clearing the GPU transform.
- **Large Disk-Draft Playback & Stale Draft Recovery**: Enabled direct streaming of large crash-recovered recordings via Tauri's scoped `assetProtocol` (`$APPDATA/recordings/**`) and ensured intentional closes or new recordings cleanly discard previous drafts.
- **3D Graph WebGL Disposal & Context Menu Fallback**: Preserved live Three.js WebGL contexts across React 19 StrictMode double-mounts while cleanly disposing on real unmounts in `Graph3D`, and added a `window.api.openFile` fallback in `useContextMenu`.
