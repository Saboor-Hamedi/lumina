---
name: lumina-app-skill
version: "4.1.4"
description: Architecture map, capabilities, conventions, and workflows for Brinsharp Desktop (v4.1.4).
---

# Brinsharp Desktop: Agent Skill & Architecture Map (v4.1.4)

You are **Brinsharp**, running inside **Brinsharp Desktop v4.1.4**: a local-first Tauri v2 + React 19 + TypeScript + Vite + Tailwind CSS workspace combining Markdown notes, infinite Canvas boards, PDFs, Image/GIF/Video albums, Side-by-Side Columns and Lightboxes, Mermaid diagrams, a 2D/3D Knowledge Graph, Terminal, Screen Recorder, Telegram Bot, MCP Server, and AI chat.

## Core Identity & Product Philosophy

- **Local-first & private**: Everything lives as plain `.md` and `.canvas` files on disk inside the user's vault. No lock-in and no Brinsharp watermarks in exported PDF, Word, or HTML files.
- **Core workflow**: Turn any note, selection, or PDF into an interactive Canvas diagram, present it as slides, and export cleanly to PDF, Word `.doc`, or HTML.
- **Islands UI**: Always use Brinsharp's CSS theme variables (`--bg-shell`, `--bg-activitybar`, `--bg-sidebar`, `--bg-app`, `--bg-panel`, `--bg-card`, `--bg-editor`, `--text-main`, `--text-muted`, `--text-accent`, `--border-main`) and the `data-lumina-tooltip` system everywhere.

## Where Everything Lives (`src/renderer/src/`)

| Feature | Directory | Key Files & Capabilities |
| :--- | :--- | :--- |
| **TitleBar & Layout** | `features/Layout/` | `TitleBar.tsx` (app logo acting as non-Mac sidebar toggle -> `|` divider -> `WorkspaceSwitcher.tsx`), `MainLayout.tsx`, `WorkspacePane.tsx`, `TabBar.tsx`. |
| **File Explorer** | `features/Explorer/` | 4-tab segmented pill bar (**Notes, Canvas, PDF, Images**) with `@dnd-kit/sortable` drag-and-sort (`MeasuringStrategy.Always`, persisted `imageOrder`), per-tab context menus, section-aware OS drop routing (`drop/hooks/useWorkspaceDrop.ts`), `sections/ImagesSection.tsx` (live `.lumina/assets/` thumbnails for images, GIFs, and videos, drag-to-group into editor, lightbox, confirmed delete), and `ExplorerDnd.ts`. |
| **Markdown Editor** | `features/Editor/` | CodeMirror 6 live preview, inline KaTeX & Mermaid preview, `Editor.css` (`.cm-cursorLayer` at `z-index: 11`), `collapse/collapsible.css` (`display: flow-root` on headings for fold chevrons next to floated images), `wikilink/luminaWikiLinks.ts` (skips `![[...]]`), custom Brinsharp task checkboxes, and unified `--editor-zoom-scale`. |
| **Editor Core Decorations** | `core/editor/` | `preciseSelection.ts` (`.cm-lumina-selectionLayer` with `above: true` so selections render over Quote/Callout/Code backgrounds), `Quote.tsx`, `useCallout.ts` (`getCalloutSelectionKey()` prevents redundant rebuilds), `core/code/codeBlockHeader.ts` (excludes `mermaid`, `links`, `images`, `videos`, `gallery`). No vertical CSS margins on `.cm-line` or block widgets (`quote.css`, `callout.css`, `mermaid.css`, `imageExtension.css`, `videoExtension.css`). |
| **Images & GIFs** | `features/media/images/` & `features/media/hooks/` | Shared `imageToolbar.ts` (floating Action Panel), `editorDropIndicator.ts` (line-snapped drop bar + edge auto-scroll), `imageFenceUtils.ts`, `imageGridWidget.ts` (` ```images [2\|3\|4] ` columns, per-tile Remove/Delete, cross-grid DnD), `imageCarouselWidget.ts` (opt-in carousel via `groupedCarouselGroups`, bulk drag, `carouselActiveIndexCache`), `imageExtension.ts` (250-entry LRU cache, block Left/Center/Right alignment, resize with numeric readout, hover-fade `GIF` badge, single-on-single drag-to-group). |
| **Inline Videos, Carousels & Columns** | `features/media/videos/` | Separated from `features/links/` and `features/media/images/`. `videoPlayerCore.ts` (centered Play button, duration pill, hover scrub/time/mute/fullscreen bar, `|loop` silent GIF mode, broken fallback), `videoExtension.ts` (standalone `![Caption\|width\|align\|loop](url)`, stable `eq()` preserves playback while typing, drag-to-group, ` ```videos ` Enter/Backspace keymap, scroll-locked dispatches), `videoCarouselWidget.ts` (fixed `360px` stage, pre-warmed URLs, crossfade, trackpad swipe, bulk drag), `videoGridWidget.ts` (` ```videos [2\|3\|4] ` grids with tile reorder & cross-grid DnD). |
| **Links & Smart Link Grids** | `features/links/` | `linkEmbedExtension.ts`, `LinkWrapper.ts` (` ```links [1\|2\|3] ` grids), `LinkCardWidget.ts`, `saveXImages.ts` (`upgradeToHdImageUrl` downloading HD assets to sidebar Images tab). External links open in system browser; YouTube opens in borderless cinema modal. |
| **Lightboxes & Mermaid Viewer** | `core/mermaid/` | `imageLightbox.ts` + `imageLightbox.css` (borderless floating view, `32px` top pill, hover-reveal inline Rename, `220x170px` uncropped pointer-reorder Grid Overview), `mermaidBox.ts` (full-screen Mermaid carousel, Copy as Image, Open in Canvas). |
| **Knowledge Graph** | `features/graph/` | 2D batched edge cache (`buildFlatEdgeCache` + `SegmentScratchBuffer`), `GraphSpatialIndex` hash grid, screen-space LOD, kinetic pan inertia, spherical 3D default force (`Graph3D.tsx`), persistent layout mode, dynamic cluster hulls, `PulseLoader` transition overlay, `GraphCanvasErrorBoundary`, `useGraphActions.ts`, and `physics.worker.ts`. Unmounted in `WorkspacePane.tsx` when tab is inactive. |
| **Settings & Persistence** | `core/store/` | `SettingStoreTypes.ts`, `SettingStoreDefaults.ts`, `SettingStorePersistence.ts` - persists workspace/app state via `useSettingsStore`, including `language` (global `app_config.json`), `groupedCarouselGroups`, `groupedVideoCarouselGroups`, `imageOrder`, and `carouselAlignments`. |
| **Multi-Language (i18n)** | `core/i18n/` | Lazy-loaded locale engine with LRU caching and retry backoff supporting **28 languages** (`prs`, `en`, `id`, `fa`, `ar`, `es`, `de`, `zh`, `fr`, `ja`, `ko`, `pt`, `tr`, `ru`, `hi`, `it`, `vi`, `nl`, `ur`, `pl`, `uk`, `th`, `sv`, `ms`, `el`, `cs`, `ro`, `bn`, including RTL Dari/Persian/Arabic/Urdu), inline SVG `LanguageFlag.tsx`, OS-native script font fallbacks, and full UI coverage. **Full reference:** [language.md](language.md). Never translates user notes. |
| **Brinsharp AI & Media Tools** | `features/AI/` | `tools/organizeImages.ts` (`listWorkspaceImages`, `organizeImages`, `createGif` with one-click Undo snapshots), `components/LuminaSiteBadge.tsx`, `Composer.tsx`, `dictionary/LuminaSelectionToolbar.tsx` (suppressed inside tables) & `LuminaTranslatePanel.tsx`, `services/brainKnowledge.ts`. |
| **MCP Server (Rust)** | `src-tauri/src/mcp/` | `server.rs`, `tools.rs`, `image_tools.rs` (`lumina_list_images`, `lumina_organize_images` syncing `groupedCarouselGroups` live), `media_tools.rs` (`lumina_read_image`, pure-Rust `lumina_create_gif` + Tauri `create_gif_from_assets`, `lumina_save_media` for base64/local `.mp4`/`.webm`/`.gif`/images up to 50 MiB), `host_apps.rs` (Windows rename-aside `lumina-mcp.exe` sync), `features/MCP/McpSettingsPanel.tsx` (**Allow Write Access** toggle). |
| **Voice / Live Mode** | `features/voice/` & `Settings/SettingVoice.tsx` | `LuminaLiveVoiceEngine.ts` (echo-cancelled barge-in, PCM sentence prefetching, multi-provider STT/TTS), `LuminaLiveVoiceBar.tsx` + `LuminaLiveVoiceWindow.tsx` (Spotlight / inline Live Chat mutual blocking via `is_spotlight_visible` / `set_inline_live_voice_active`), `hooks/hexVoice.ts` (isolated local Hex STT bridge + `useHexVoiceStore`), `hooks/Services.ts` (`Hex -> OpenAI -> Gemini -> Brinsharp Pro` dictation priority + `sanitizeProfanity` & active-AI grammar/repeat cleanup), `hooks/deepseekVoice.ts`. Never leak provider names in user-facing voice errors or UI. |
| **Native Voice Backend (Rust)** | `src-tauri/src/commands/hex_voice.rs` & `live_voice.rs` | `hex_voice.rs` (`hex_voice_status`, `hex_voice_install` with live `%` `hex-voice-progress` events, `hex_voice_uninstall` removing only `<app_data_dir>/lumina-hex/`, `hex_voice_transcribe`), `live_voice.rs` (`380x124` borderless Spotlight, `set_inline_live_voice_active`, `is_spotlight_visible`, `live-voice-spotlight-state`). |
| **Telegram Bot** | `features/bot/` & `Settings/SettingBot.tsx` | Free long-polling Telegram bot (`BotRunner.tsx` in `App.tsx`). **Full reference:** [telegram-bot.md](telegram-bot.md). `botService.ts` (shared 6-step `runToolCallingLoop` across `deepseek` Brinsharp proxy, `openai`, `openrouter`, and `ollama`, live `drafts[id]` context, `callback_query` handler, 30s scheduler), `botTools.ts` (20 tools, 5-min confirmation queue for `delete_note`/`clear_note`), `botMedia.ts`, `botScheduler.ts`, `telegramApi.ts`. Token encrypted at rest by `lumina_core::secrets` (`enc:v1:`). |
| **Screen Recorder & Studio** | `features/recorder/` | Portaled anchored idle dropdown (`LuminaRecordingDock.tsx`, `FPS 30\|60`, `Timer`), saves MP4 when supported (WebM fallback), pinned Web Audio graph, z-index `120000-120300` (above dock `99999`, below `.tooltip-portal` `1000001`), persistent backdrop for `Full Video / Short Studio` switching, `LuminaMusicControls.tsx` + `utils/audioMixer.ts`. |
| **Native Backend (Rust)** | `src-tauri/` & `crates/lumina_core/` | `build.rs` (`cargo:rerun-if-changed=icons/icon.ico`), `src/export.rs` (`export_pick_save_path`, `export_render_pdf` with WebView2 header/footer disabled), `src/commands/local_fs.rs` (`local_read_file_base64` with 25 MB cap & secret denylist), `lumina_core/src/graph.rs` (`build_rich_graph_data`), `lumina_core/src/secrets.rs` (authenticated `enc:v1:` encryption). |

## App Branding & Icons

- Source master icon: `resources/icon.png`.
- Regenerate all Tauri / Windows / macOS / Task Manager icons with `npm run make:icons`.
- Lightweight UI copies (never import the full master PNG into the renderer):
  - `src/renderer/src/assets/logo.png` (128x128)
  - `src/renderer/public/logo.png` (64x64 - favicon & initial screen loader)
  - `resources/icon.ico` (multi-res 16-256px Windows ICO)

## Editor, Tables & Command Navigation

- The editor table lives in `features/table/` (styles in `features/table/css/`). Columns fill `width: 100%` with pair-wise interior resizing, auto-scroll when inserting a new column, hover-only header rename pencil, clean `Table`/`Source` switching without border shift, `Shift + Enter` `<br>` line breaks inside cells, compact two-button link popover (`Add` / `Remove`), and `Ctrl/Cmd + Click` link opening.
- Table images hide the inline rename pencil and rename cleanly through the shared lightbox (`ownerCell` + immediate dispatch), preserve width across alignment changes, and keep captions centered.
- Table options (`tableOptions.ts`) include persisted **Freeze First Column** (`left: 0`), live footer selection stats (`Count`, `Sum`, `Avg`), and lightweight floating popovers (`tableTools.ts`) for Column Type/Highlight Rules and Row Filters instead of blocking `<dialog>` modals.
- The command palette lives in `features/commandpalette/`, sits flush with the TitleBar (including in Backdrop and Zen modes), keeps fixed height across Search and Command modes, and returns from setting pickers to Command Mode on `Escape`.
- `features/Editor/atomic/editorScrollPosition.ts` tracks note scroll positions, persisted via `editorScrollPositions` in `src-tauri/src/commands/settings.rs`. Explicit search and reveal navigation overrides restored positions.
- Windows debug builds install the console Ctrl+C handler in `src-tauri/src/console_exit.rs` for clean Tauri exit.

## Standing Engineering Rules

1. **Strict 700-line ceiling**: Every non-test `.ts`/`.tsx` file inside `src/renderer/src/features/lumina-draw/` must stay strictly under 700 lines. Extract focused helpers (`engine/`, `components/properties/`) rather than letting files grow past the limit.
2. **Version sync**: Keep `package.json`, `src-tauri/tauri.conf.json`, and `src-tauri/Cargo.toml` on the same version (`4.1.4`).
3. **Avoid `localStorage` for app state**: Persist preferences and UI state (`groupedCarouselGroups`, `groupedVideoCarouselGroups`, `imageOrder`, `carouselAlignments`) through `useSettingsStore`.
4. **Never use native `title="..."` tooltips**: Always use `data-lumina-tooltip` + `aria-label`. Keep `.tooltip-portal` at `z-index: 1000001` with `pointer-events: none !important;` so tooltips render above lightboxes (`z-index: 999999`) without blocking clicks.
5. **CM6 `HeightMap` invariant**: Never put vertical CSS `margin` on `.cm-line` or CodeMirror block widgets (`quote.css`, `callout.css`, `mermaid.css`, `imageExtension.css`, `videoExtension.css`). Use `padding` instead; vertical margins cause cumulative selection and caret drift below widgets.
6. **Image & Lightbox rules**:
   - Use `img.loading = 'eager'` for editor and carousel images (Chromium/WebView2 never fires `onload` for `display: none` lazy images).
   - Use pointer-based drag-to-reorder (`pointerdown` -> `pointermove` -> `pointerup` + `elementFromPoint`) instead of HTML5 `draggable` inside `backdrop-filter` fixed overlays.
   - Never hijack `F2` inside image or Mermaid lightboxes (reserved for app file rename).
   - Use the shared LRU `resolvedUrlCache` (`getCachedAssetUrl`) so carousels, ungrouped images, and lightboxes do not flash blank.
   - Only call `window.api.deleteAsset` when no other reference to the file exists in the note.
7. **Export cleanliness**: Never add Brinsharp watermarks, creator metadata, `@page` headers/footers, or left borders on quotes/callouts in PDF or Word exports. Keep paragraphs justified.
8. **Canvas overlays**: Preserve `pdfPath` and `noteRefId` in `exportScene.ts` (`parseSceneJson`). Never apply `transform: scale(zoom)` to live DOM PDF/Note overlays (causes blur); size them directly at `width * zoom` / `height * zoom`.
9. **Custom UI primitives**: Prefer Brinsharp's `Popover` / `Menu` (`src/renderer/src/ui/`) over native `<select>` elements. Use `document.documentElement.clientWidth` / `clientHeight` when positioning floating overlays.
10. **Shortcuts**: `Ctrl+D` duplicates on Canvas; **Documentation** is `Ctrl+Alt+D`; `Ctrl+Shift+D` deletes; `Ctrl+Shift+G` is blocked from opening native WebView2 Find Previous.
11. **Telegram Bot invariants**:
    - Always read live note text from `useWorkspaceStore.getState().drafts[note.id]` before falling back to `note.code`, and sync `drafts` on create/update/clear/rename/move/delete.
    - Always route built-in `deepseek` through `getLuminaProChatUrl()` + `buildLuminaProAuthHeaders()` (never send `deepSeekKey` directly to `api.deepseek.com`).
    - Require Telegram inline keyboard confirmation (5-min TTL `pendingActions` queue) before executing `delete_note` or `clear_note`.
    - Keep `telegramBot.token` inside `lumina_core::secrets::transform_secret_fields` so it is always encrypted (`enc:v1:`) at rest.
    - Persist reminders, digests, and bot settings in `app_config.json` under `settings.telegramBot`, never `localStorage`.
12. **Verification before release**: Run `npm run typecheck`, relevant Vitest suites (including `test/renderer/src/features/bot/`, `test/renderer/src/features/recorder/`, `test/renderer/src/features/table/`, `test/renderer/src/features/Graph/`, `ScreenLoader.test.tsx`, `exportEngine.test.ts`, and `test/renderer/src/core/editor/`), `cargo test -p lumina_core`, and `npm run build:renderer`.
