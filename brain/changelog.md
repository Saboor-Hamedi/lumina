# Lumina v4.0.3 — Changelog

## Editor and navigation updates

- **Editor Table Sheet Polish & Non-Blocking Popovers**:
  - Fixed table left-offset alignment (`margin-left: 34px` beside the sticky row-number gutter) and removed the 34px right-side gap and doubled right border.
  - Added double-click column divider auto-fit, minimum column width guard for wide 4+ column tables, clickable top-left **Select All** corner cell, live footer selection stats (`Count · Sum · Avg` on multi-cell selection), and a persisted **Freeze First Column** toggle in the table `⋯` menu.
  - Expanded table formulas with `COUNT`, `COUNTA`, `MEDIAN`, `ROUND`, and `IF` (`=`, `>`, `<`, `>=`, `<=`, `<>`, `!=`) plus updated formula bar autocomplete.
  - Replaced blocking native `<dialog>` modals for **Formulas** and **Column Settings** with sleek, non-blocking Lumina floating popovers (click-to-copy formula cheat sheet, segmented pill selectors for column types and highlight rules, inline color swatches, and `data-lumina-tooltip` tooltips).
- Table resizing keeps total grid width stable at the last divider, and column dividers show their active resize target. Keyboard shortcuts select an entire row with Shift+Space or column with Ctrl/Cmd+Space. The final cell border meets the table edge.

- Table column dividers have a dedicated resize target. Dragging columns previews the insertion edge and uses consistent center based drop positions. Scrollbars appear only when content overflows.

- Table row guides stay attached during horizontal scrolling. Drag grips no longer show tooltips or sit in editable cells, and compact footer actions add rows and columns.

- Double-clicking a calculated cell opens its formula in the formula bar. Table coordinates and settings dialogs have quieter styling. Sidebar visibility is restored before the first paint on refresh.

- Column headings stay on one line while editing, table geometry is preserved during text edits, and wide tables expose slim scrollbars. Click the cell address to jump to a cell.

- Editor tables use a softer sheet selection, compact formula suggestions, and a searchable column picker. Row filters preview matches and include calculated values.

- Table sheets now have separate column and row headers, a formula bar, and an anchored filter popover. Selecting a formula keeps its result visible. Use the formula bar, F2, or double-click to edit.
- Formula errors explain common causes, including missing brackets, invalid references, and circular calculations. Row and column header dragging supports range selection.
- Table formulas keep their plain text while editing. Visible column letters and row numbers support selecting formula references by clicking or dragging through cells.
- Table headers and footers use more compact styling.
- The command palette opens below the title bar. Settings use compact names and a single results list.
- Editor scroll positions are saved per note in workspace state and restored when reopening a note.
- Windows development builds request a normal application shutdown on console Ctrl+C.

## New Features

- **Voice Settings Tab & Isolated Local Hex Dictation (`Settings → Voice`)**:
  - Optional, free offline speech-to-text powered by standalone **Hex** (`anomalyco/hex`) binary downloaded strictly inside `<app_data_dir>/lumina-hex/` (`bin/`, `data/`, `cache/`, `config/` via `HEX_HOME` & `XDG_*_HOME`).
  - Live download percentage (`0%–100%`) and progress bar backed by a global Zustand store (`useHexVoiceStore`) so progress persists seamlessly across tab switches and closing Settings.
  - Auto-detects pre-existing system Hex installs without forcing a duplicate download; **Uninstall** removes **only** Lumina's `lumina-hex/` folder and temp `.wav` files while leaving any global Hex install untouched.
  - **Automatic Fallback & Universal Grammar/Profanity Cleanup**: Dictation priority is `Hex (optional) → OpenAI Whisper → Google AI Studio → Lumina Pro`, followed by instant deterministic profanity scrubbing and active-AI grammar/punctuation/duplicate-phrase cleanup (`provider.chatStream`) before inserting or sending.
- **Live Voice & Spotlight Upgrades**:
  - Added hands-free **echo-cancelled barge-in** (automatically interrupts Lumina when you speak over it for ~220 ms) and **PCM sentence prefetching** (`startCloudTtsPrefetch` / `schedulePrefetchedPcm`) for gapless cloud neural TTS playback.
  - **Strict Spotlight ↔ Live Chat Mutual Blocking**: When Spotlight is open, the inline Live Chat button is disabled and never closes Spotlight (Spotlight closes only by double-clicking directly on it). When inline Live Chat is active on the Composer, Spotlight cannot open (`set_inline_live_voice_active` / `is_spotlight_visible`).
  - Compact borderless `380 × 124` top-center Spotlight sound wave; zero provider names leaked in voice error or fallback messages.
  - Added unified Vercel voice proxy (`lumina-share/api/pro/voice.ts?mode=asr|tts`) with `_voiceAuth.ts` (Admin/Pro entitlement + `401 TOKEN_EXPIRED` JWT refresh retry).
- **Lumina Canvas Studio Polish & 13 Modular Templates**:
  - Extracted 11 modular template files into `features/lumina-draw/templates/templateWrite/` (including the full 5-layer Lumina Architecture), compact right-side flyout sub-menus for Templates & Coloring Pages, SVG/emoji thumbnails, and camera-preserving insertion (`placeElementsAtScenePoint`).
  - Added independent **Text** `DrawColorPicker`, **Canvas Focus Lock** (`window.__luminaCanvasFocusLocked`), true transparent `"No fill"` paint bucket anywhere inside frames, sleek pill connector labels, cascade-delete for attached arrows, and camera restore after exiting Presentation Mode.
- **Unified Image & Link Grid System (` ```images ` & ` ```links `), AI/MCP Image Tools & Sidebar Sync**:
  - Redesigned the File Explorer into a 4-tab segmented pill bar (`Notes · Canvas · PDF · Images`) with full-height `@dnd-kit/sortable` drag-and-sort (`imageOrder` persisted in `app_config.json`), per-tab right-click menus, and HD image downloads straight into the **Images** tab.
  - Extracted the shared centered floating **Image Action Panel** (`imageToolbar.ts`) across standalone images, carousels, and column grids, with separate instant **Remove from note (`×`)** vs confirmed **Delete permanently (Trash + `ConfirmHost`)**, unified Left/Center/Right block alignment, jump-free edge resizing with centered transparent `40px` numeric readout, and full atomic drag-and-drop across **every** image state (Sidebar, Standalone, Carousel bulk, and ` ```images ` tiles) with live drop placeholder and smooth edge auto-scroll (`editorDropIndicator.ts`).
  - Added native **AI Agent & MCP Image, GIF & Video Tools**: `listWorkspaceImages` / `organizeImages` / `createGif` (in-app AI agent, full autonomous permission + 1-click Undo) and `lumina_list_images` / `lumina_read_image` / `lumina_organize_images` / `lumina_create_gif` / `lumina_save_media` (Rust MCP server with pure-Rust GIF encoder, Windows rename-aside `lumina-mcp.exe` sync, and clear **Allow Write Access** toggle in **Settings → Apps**).
  - Added full **Inline Video, Video Carousel & Side-by-Side ` ```videos [2|3|4] ` Columns** in a dedicated `features/media/videos/` module (`videoExtension.ts`, `videoCarouselWidget.ts`, `videoGridWidget.ts`, `videoPlayerCore.ts`) with custom hover-only frosted playback controls, `|loop` silent GIF mode, zero-shake `360px` carousel stage, scroll-locked drag-to-group, accurate `"Drop GIF here"` / `"Drop video here"` drop indicators, and 100 MB OS drag-and-drop/import support.
  - Removed the legacy embedded browser / WebView2 subsystem completely; external links open cleanly in the system browser and AI-generated site previews open in Lumina's borderless modal.
- **Inline Audio Player & Image Carousel Polish**:
  - Added subtle inline voice player pill (`audioExtension.ts`) with `Voice / Source` toggle and clean labels.
  - Fixed individual photo resizing (`.has-custom-width`), instant first-click **Group as carousel**, and smooth settle animations.
- **Strict Settings Split (`settings.json` vs `app_config.json`)**:
  - Kept workspace `settings.json` strictly for editor/app preferences; moved all encrypted API keys, `googleUser`, `telegramBot`, `theme`, `shortcuts`, `noteAppearance`, `recorderWebcam`, `useHexVoice`, and per-workspace UI state (`workspaces.<path>`) into `app_config.json` with automatic migration.
- **Built-In Telegram Bot (`Settings → Bot`)**: Connect your own `@BotFather` bot with free long-polling (no server or webhook required) to control Lumina from your phone:
  - **17 Real Workspace & PC Tools**: Full note CRUD (`list_notes`, `read_note`, `create_note`, `update_note`, `clear_note`, `rename_note`, `move_note`, `delete_note`, `open_note`), native `.canvas` diagram creation (`create_diagram`), UI controls (`toggle_sidebar`, `toggle_zen_mode`), local PC file search & upload up to 25 MB (`search_pc_files`, `send_pc_file` backed by Rust `local_read_file_base64` with secret-path denylist), and reminder tools (`schedule_reminder`, `list_reminders`, `cancel_reminder`).
  - **Tool Calling Across All AI Providers**: Shared 6-step `runToolCallingLoop()` works with Lumina AI (`deepseek` proxy with 401/402 session refresh), **OpenAI**, **OpenRouter**, and **Ollama**, with automatic plain-chat fallback if a model rejects `tools`.
  - **Destructive Action Confirmations**: `delete_note` and `clear_note` pause and send Telegram inline keyboard buttons (`✅ Yes, delete` / `✅ Yes, clear` and `❌ Cancel`) with a 5-minute TTL and plain-text `yes`/`no` fallback.
  - **Proactive Reminders & Daily Workspace Digest**: Built-in 30-second scheduler (`botScheduler.ts`) supporting `/remind` (`10m`, `2h`, `09:00`, `daily 09:00`), `/reminders`, `/digest`, and a configurable **Daily Workspace Digest** toggle + time picker persisted in `app_config.json`.
  - **Rich Telegram Markdown & Safe Splitting**: Renders bold, italic, strikethrough, headings, bullets, inline/fenced code, **aligned monospace tables**, **blockquotes**, and **safe links** (`http`/`https`/`mailto`) while closing/reopening unclosed code fences across 4,000-character message splits.
  - **Encrypted Bot Token at Rest**: `telegramBot.token` is now automatically encrypted/decrypted by `lumina_core::secrets` (`enc:v1:` authenticated encryption).
  - **Privacy Lock & Activity Log**: Numeric Allowed User ID filter (`/id` helper) and live 40-entry runtime log in **Settings → Bot**.
- **Screen Recorder Dropdown, Music Mixing & Seamless Studio Switcher**: Converted the idle recorder into a compact portaled dropdown menu (`FPS 30|60`, `Timer Off|3s|5s`), raised recorder/review/studio z-indices above the isolated dock (`120000–120300`, below tooltips `1000001`), added drag-and-drop **Music Mixing** (`LuminaMusicControls` + `audioMixer.ts` with trim, fit-to-video, loop, fade, offset, and auto-ducking), and unified `Full Video ⇄ Short Studio` switching on a single persistent backdrop with shared playback timing.

## Improvements & Fixes

- **Bot Live Draft Awareness**: Reads `useWorkspaceStore.getState().drafts[id]` before `note.code` and syncs drafts + dispatches `ai-saved-note`/`ai-saved-snippet` events on every mutation so freshly created or edited notes are immediately visible to both the bot and Editor.
- **Lumina AI Proxy Auth Parity**: Removed direct `deepSeekKey` hijacking in the Telegram bot so built-in `deepseek` always uses `getLuminaProChatUrl()` + `buildLuminaProAuthHeaders()`.
- **Full Test Coverage**: Added `telegramApi.test.ts`, `botTools.test.ts`, `botScheduler.test.ts`, `audioMixer.test.ts`, and `telegramBot.token` roundtrip coverage in `lumina_core::secrets`.

---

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
- **Clean, Watermark-Free PDF, Word & HTML Exports**: Exported documents now strip YAML frontmatter, `![[...]]` syntax, `---` rules directly under headings, raw `[!NOTE]`/`[!IMPORTANT]` callout markers, and checkbox inputs (`☑`/`☐` symbols instead); justify prose paragraphs; remove left borders/boxes from quotes & callouts; strip Mermaid and inline `code` backgrounds; clear all `@page` headers/footers; pre-render inline `![[canvas]]` embeds directly as SVG (PDF/HTML) or PNG (Word); and wrap consecutive images into clean `.export-image-gallery` grids.
- **Instagram-Style Image Albums & Carousel System**: Consecutive image-only lines (same line or multi-line, blank lines allowed, any alignment) automatically group into a single stacked album card with a layers icon + `1 / N` counter, `<` / `>` arrows, touch & 2-finger trackpad swipe, bottom gradient dots, and inline click-to-rename captions right inside the image frame. Includes synchronized **Align left / Center / Right** and live edge resize across all slides, **`+ Add images`**, drop-to-append (files or other image cards), **Separate / Group as carousel** toggles (persisted in `app_config.json`, zero `localStorage`), broken-slide retry cards, and safe asset deletion that only removes files unreferenced elsewhere in the note.
- **Borderless Image Lightbox & Pointer Drag-to-Reorder Grid**: Replaced the heavy dialog box with a borderless floating image view featuring a single unified top pill (`1 / N`, click-to-rename without hijacking `F2`, zoom `−`/`%`/`+`, reset `0`, rotate `R`, copy, download, grid toggle, close `×`), pagination dots inside the bottom edge, 2-finger trackpad swipe & touch pinch-to-zoom, on-demand async `resolveSrc` for large 50+ image albums, and a full **Grid Overview** with bulletproof pointer-based drag-to-reorder (floating ghost, File-Explorer-style drop bars, numbered badges, edge auto-scroll, and `Done` bar — works for both grouped albums and separated images across paragraphs).
- **Full-Screen Mermaid Carousel Lightbox**: Clicking any Mermaid diagram opens a borderless full-screen carousel that auto-collects every Mermaid SVG in the document (without grouping them in the editor), complete with `<`/`>` arrows, keyboard navigation, 2-finger trackpad swipe, bottom dots, auto-fit per slide, **Copy as Image**, and **Open in Lumina Canvas**.

## Improvements & Fixes

- **Image Performance & Reliability**: Added a shared 250-entry LRU `resolvedUrlCache` with synchronous URL lookup (zero blank flash on refresh/ungroup), switched `<img>` loading from `'lazy'` to `'eager'` (fixing stuck `@pulse` spinners on ungrouped hidden images), added an O(1) `lineOrNeighborHasImage()` selection fast path in `imageDecorationsField`, fixed source editor blur-to-commit and multi-image paste preservation, added a flush `0px`-gap top toolbar, and added a click-to-write-below hit zone under separated images.
- **Editor Selection, Quotes, Callouts & Heading Fold Polish**: Rendered `.cm-lumina-selectionLayer` above opaque Quote/Callout/Code backgrounds with `.cm-cursorLayer` above selection; zeroed vertical CSS margins on `.lumina-quote-*`, `.lumina-callout-*`, `.cm-mermaid-widget.is-live-preview`, and `.cm-image-widget-wrapper` (eliminating cumulative CM6 `HeightMap` vertical drift when selecting or pressing Enter); scoped `calloutDecorationsField` rebuilds via `getCalloutSelectionKey()`; and added `display: flow-root` on headings so fold chevrons stay right next to `# Heading` text instead of jumping beside floated images.
- **Tooltip Layering & Consistency**: Raised `.tooltip-portal` to `z-index: 1000001` with `pointer-events: none !important;` so tooltips appear cleanly above both lightboxes and never block clicks, and replaced native browser `title` attributes with `data-lumina-tooltip` + `aria-label` across the image lightbox, Mermaid viewer, and carousels.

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
