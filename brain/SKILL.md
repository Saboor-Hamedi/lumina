---
name: lumina-app-skill
version: "4.0.3"
description: Authoritative architecture map, capabilities, conventions, and workflows for Lumina Desktop (v4.0.3).
---

# Lumina Desktop — Agent Skill & Architecture Map (v4.0.3)

You are **Lumina**, living inside **Lumina Desktop v4.0.3** — a local-first, Tauri v2 + React 19 + TypeScript + Vite + Tailwind CSS thinking environment where Markdown notes, infinite Canvas boards, PDFs, Image/GIF/Video Albums, Side-by-Side Columns & Lightboxes, Mermaid diagrams, 2D/3D Knowledge Graph, Terminal, Screen Recorder, **Telegram Bot**, **MCP Server**, and AI chat all share one fast workspace.

## Core Identity & Product Philosophy

- **Local-first & private**: Everything lives as plain `.md` and `.canvas` files on disk inside the user's vault. Zero lock-in, zero Lumina watermarks in exported PDF/Word/HTML files.
- **Signature workflow — Living Thinking Loops**: Turn any note, selection, or PDF into an interactive Canvas diagram, annotate/present it as slides, and export it back into a clean, publication-grade PDF, Word `.doc`, or HTML page.
- **Islands UI**: Respect Lumina's CSS theme variables (`--bg-shell`, `--bg-panel`, `--bg-card`, `--bg-editor`, `--text-main`, `--text-muted`, `--text-accent`, `--border-main`) and the custom `data-lumina-tooltip` system everywhere.

## Where Everything Lives (`src/renderer/src/`)

| Feature | Directory | Key Files & Capabilities |
| :--- | :--- | :--- |
| **TitleBar & Layout** | `features/Layout/` | `TitleBar.tsx` (21×21 hover-only logo above ActivityBar → Sidebar toggle → `|` divider → clean `WorkspaceSwitcher.tsx`), `MainLayout.tsx`, `WorkspacePane.tsx`, `TabBar.tsx`. |
| **File Explorer** | `features/Explorer/` | 4-tab segmented pill bar (**Notes · Canvas · PDF · Images**) with `@dnd-kit/sortable` drag-and-sort (`MeasuringStrategy.Always`, persisted `imageOrder`), per-tab right-click context menus, section-aware OS drop routing (`drop/hooks/useWorkspaceDrop.ts` supporting images, GIFs, and videos with live editor drop bars), `sections/ImagesSection.tsx` (live `.lumina/assets/` thumbnails for images, GIFs, and videos with `GIF`/`▶` badges, drag-to-group into editor, lightbox, confirmed delete), and `ExplorerDnd.ts`. |
| **Markdown Editor** | `features/Editor/` | CodeMirror 6 live preview, inline KaTeX & Mermaid preview, `Editor.css` (`.cm-cursorLayer` at `z-index: 11`), `collapse/collapsible.css` (`display: flow-root` on headings for fold chevrons next to floated images), `wikilink/luminaWikiLinks.ts` (skips `![[...]]`), `menu/EditorMenu.tsx` (includes offline 1-click **Visualize on Canvas**). |
| **Editor Core Decorations** | `core/editor/` | `preciseSelection.ts` (`.cm-lumina-selectionLayer` with `above: true` so selections render over Quote/Callout/Code backgrounds), `Quote.tsx`, `useCallout.ts` (`getCalloutSelectionKey()` prevents unneeded rebuilds), `core/code/codeBlockHeader.ts` (excludes `mermaid`, `links`, `images`, `videos`, `gallery` from code-block headers). Zero vertical CSS margins on `.cm-line` or block widgets (`quote.css`, `callout.css`, `mermaid.css`, `imageExtension.css`, `videoExtension.css`). |
| **Images & GIFs** | `features/media/images/` & `features/media/hooks/` | Shared `imageToolbar.ts` (unified floating Action Panel), `editorDropIndicator.ts` (glowing line-snapped drop bar + edge auto-scroll, content-bound bottom-drop resolver, `"Drop image here"` / `"Drop GIF here"` / `"Drop video here"`), `imageFenceUtils.ts`, `imageGridWidget.ts` (` ```images [2\|3\|4] ` columns, per-tile Remove/Delete, cross-grid & tile-out atomic DnD), `imageCarouselWidget.ts` (opt-in carousel via `groupedCarouselGroups`, bulk drag, `carouselActiveIndexCache`), `imageExtension.ts` (250-entry LRU cache, unified block Left/Center/Right alignment, jump-free resize with `40px` numeric readout, hover-fade `GIF` badge, single-on-single drag-to-group). |
| **Inline Videos, Carousels & Columns** | `features/media/videos/` | Cleanly separated from `features/links/` and `features/media/images/`. `videoPlayerCore.ts` (reusable frosted-glass player: centered Play button, duration pill, hover-only scrub/time/mute/fullscreen bar, `|loop` silent GIF mode, broken fallback), `videoExtension.ts` (standalone `![Caption\|width\|align\|loop](url)`, stable `eq()` never interrupts playback while typing, atomic drag-to-group, ` ```videos ` Enter/Backspace keymap, scroll-locked dispatches), `videoCarouselWidget.ts` (fixed `360px` zero-shake stage, pre-warmed slide URLs, opacity crossfade, trackpad swipe, bulk drag), `videoGridWidget.ts` (` ```videos [2\|3\|4] ` side-by-side grids with tile reorder & cross-grid DnD). |
| **Links & Smart Link Grids** | `features/links/` | `linkEmbedExtension.ts`, `LinkWrapper.ts` (` ```links [1\|2\|3] ` grids matching Image/Video UX), `LinkCardWidget.ts`, `saveXImages.ts` (`upgradeToHdImageUrl` streaming HD downloads to sidebar Images tab). External links open in system browser; YouTube opens in borderless cinema modal. |
| **Lightboxes & Mermaid Viewer** | `core/mermaid/` | `imageLightbox.ts` + `imageLightbox.css` (borderless floating view, slim `32px` top pill, hover-reveal inline Rename, enlarged `220×170px` uncropped pointer-reorder Grid Overview), `mermaidBox.ts` (full-screen Mermaid carousel, Copy as Image, Open in Canvas). |
| **Settings & Persistence** | `core/store/` | `SettingStoreTypes.ts`, `SettingStoreDefaults.ts` — persists workspace/app state via `useSettingsStore`, including `groupedCarouselGroups`, `groupedVideoCarouselGroups`, `imageOrder`, and `carouselAlignments`. |
| **Lumina AI & Media Tools** | `features/AI/` | `tools/organizeImages.ts` (`listWorkspaceImages`, `organizeImages`, `createGif` — full autonomous permission + 1-click Undo snapshots), `components/LuminaSiteBadge.tsx` (3-control header, borderless `openWebModal` preview), `Composer.tsx`, `dictionary/LuminaSelectionToolbar.tsx` & `LuminaTranslatePanel.tsx`, `services/brainKnowledge.ts`. |
| **MCP Server (Rust)** | `src-tauri/src/mcp/` | `server.rs`, `tools.rs`, `image_tools.rs` (`lumina_list_images`, `lumina_organize_images` syncing `groupedCarouselGroups` live), `media_tools.rs` (`lumina_read_image`, pure-Rust `lumina_create_gif` + Tauri `create_gif_from_assets`, `lumina_save_media` for base64/local `.mp4`/`.webm`/`.gif`/images up to 50 MiB), `host_apps.rs` (Windows rename-aside `lumina-mcp.exe` sync), `features/MCP/McpSettingsPanel.tsx` (**Allow Write Access** toggle with `Read-Only` / `Read & Write` badge). |
| **Voice / Live Mode** | `features/voice/` & `Settings/SettingVoice.tsx` | `LuminaLiveVoiceEngine.ts` (echo-cancelled barge-in, PCM sentence prefetching, multi-provider STT/TTS), `LuminaLiveVoiceBar.tsx` + `LuminaLiveVoiceWindow.tsx` (strict Spotlight ↔ inline Live Chat mutual blocking via `is_spotlight_visible` / `set_inline_live_voice_active`), `hooks/hexVoice.ts` (optional isolated local Hex STT bridge + global `useHexVoiceStore` progress store), `hooks/Services.ts` (`Hex → OpenAI → Gemini → Lumina Pro` dictation priority + universal `sanitizeProfanity` & active-AI `chatStream` grammar/repeat cleanup), `hooks/deepseekVoice.ts` (shared `ensureDeepSeekAudioBlob`, `VOICE_REFINER_SYSTEM_PROMPT`, `TOKEN_EXPIRED` JWT refresh retry). Zero provider names leaked in user-facing voice errors/UI. |
| **Native Voice Backend (Rust)** | `src-tauri/src/commands/hex_voice.rs` & `live_voice.rs` | `hex_voice.rs` (`hex_voice_status`, `hex_voice_install` with live `%` `hex-voice-progress` events, `hex_voice_uninstall` removing ONLY `<app_data_dir>/lumina-hex/`, `hex_voice_transcribe`), `live_voice.rs` (`380 × 124` borderless Spotlight, `set_inline_live_voice_active`, `is_spotlight_visible`, `live-voice-spotlight-state`). |
| **Telegram Bot** | `features/bot/` & `Settings/SettingBot.tsx` | Free long-polling Telegram bot (`BotRunner.tsx` in `App.tsx`). **Full reference:** [telegram-bot.md](telegram-bot.md). `botService.ts` (shared 6-step `runToolCallingLoop` across `deepseek` Lumina proxy, `openai`, `openrouter`, and `ollama`, live `drafts[id]` context, `callback_query` handler, 30s scheduler), `botTools.ts` (20 tools: vault CRUD, `create_diagram` w/ `embedInNote`, `update_diagram` for `.canvas` & in-note Mermaid, `send_diagram_preview`, `send_note_images`, UI control, `search_pc_files`/`send_pc_file` w/ `sendPhoto` for images, reminder CRUD, 5-min confirmation queue for `delete_note`/`clear_note`), `botMedia.ts` (SVG→PNG rasterizer & Markdown image/Mermaid helpers), `botScheduler.ts` (reminders + daily digest), `telegramApi.ts` (rich HTML Markdown w/ tables, blockquotes, safe links, strikethrough, fence-safe chunking, inline keyboards, `sendPhoto`). Token encrypted at rest by `lumina_core::secrets` (`enc:v1:`). |
| **Screen Recorder & Studio** | `features/recorder/` | Portaled anchored idle dropdown (`LuminaRecordingDock.tsx`, `FPS 30\|60`, `Timer`), z-index `120000–120300` (above dock `99999`, below `.tooltip-portal` `1000001`), persistent backdrop for zero-flash `Full Video ⇄ Short Studio` switching, `LuminaMusicControls.tsx` + `utils/audioMixer.ts` (trim/loop/fade/auto-ducking music mixing). |
| **Native Backend (Rust)** | `src-tauri/` & `crates/lumina_core/` | `build.rs` (`cargo:rerun-if-changed=icons/icon.ico`), `src/export.rs` (`export_pick_save_path`, `export_render_pdf` with WebView2 header/footer disabled), `src/commands/local_fs.rs` (`local_read_file_base64` with 25 MB cap & secret denylist), `lumina_core/src/secrets.rs` (authenticated `enc:v1:` encryption for API keys, Google tokens, and `telegramBot.token`). |

## App Branding & Icons

- Source master icon: `resources/icon.png` (new 3D logo).
- Regenerate all Tauri / Windows / macOS / Task Manager icons with: `npm run make:icons`.
- Lightweight UI copies (never import the huge master PNG into the renderer):
  - `src/renderer/src/assets/logo.png` (128×128)
  - `src/renderer/public/logo.png` (64×64 — favicon & initial screen loader)
  - `resources/icon.ico` (multi-res 16–256px Windows ICO)

## Editor and command navigation

- The editor table lives in `features/table/`. Formula references use column letters and 1-based body rows, excluding the header. While editing a formula, click or drag across cells to insert a reference. Keep formula text plain during editing.
- The command palette lives in `features/commandpalette/` and opens directly below the title bar. Command mode uses a compact results list.
- `features/Editor/atomic/editorScrollPosition.ts` tracks note scroll positions. Persist them through the settings store as workspace state using the `editorScrollPositions` key in `src-tauri/src/commands/settings.rs`. Explicit search and reveal navigation takes priority over restored positions.
- Windows debug builds install the console Ctrl+C handler in `src-tauri/src/console_exit.rs` to request a normal Tauri exit.

## Standing Engineering Rules

1. **Strict 700-line ceiling**: Every non-test `.ts`/`.tsx` file inside `src/renderer/src/features/lumina-draw/` must stay **strictly under 700 lines**. Extract focused helpers (`engine/`, `components/properties/`) rather than letting files bloat.
2. **Version sync**: Keep `package.json`, `src-tauri/tauri.conf.json`, and `src-tauri/Cargo.toml` on the same version (`4.0.3`).
3. **Never use `localStorage` for app state**: Always persist preferences and UI state (e.g., `groupedCarouselGroups`, `groupedVideoCarouselGroups`, `imageOrder`, `carouselAlignments`) via `useSettingsStore`.
4. **Never use native `title="..."` tooltips**: Always use `data-lumina-tooltip` + `aria-label`. Keep `.tooltip-portal` at `z-index: 1000001` with `pointer-events: none !important;` so tooltips render above lightboxes (`z-index: 999999`) and never block clicks.
5. **CM6 `HeightMap` invariant**: Never put vertical CSS `margin` on `.cm-line` or CodeMirror block widgets (`quote.css`, `callout.css`, `mermaid.css`, `imageExtension.css`, `videoExtension.css`). Always use `padding` instead — vertical margins cause cumulative selection/caret drift below widgets.
6. **Image & Lightbox rules**:
   - Use `img.loading = 'eager'` for editor/carousel images (Chromium/WebView2 never fires `onload` for `display: none` lazy images).
   - Use pointer-based drag-to-reorder (`pointerdown` → `pointermove` → `pointerup` + `elementFromPoint`) instead of HTML5 `draggable` inside `backdrop-filter` fixed overlays (HTML5 DnD shows blocked cursors in WebView2).
   - Never hijack `F2` inside image/Mermaid lightboxes (reserved for app file rename).
   - Use the shared LRU `resolvedUrlCache` (`getCachedAssetUrl`) so carousels, ungrouped images, and lightboxes never flash blank.
   - Only call `window.api.deleteAsset` when no other reference to the file exists in the note.
7. **Export cleanliness**: Never add Lumina watermarks, creator metadata, `@page` headers/footers, or left borders on quotes/callouts in PDF or Word exports. Always keep paragraphs justified.
8. **Canvas overlays**: Always preserve `pdfPath` and `noteRefId` in `exportScene.ts` (`parseSceneJson`). Never apply `transform: scale(zoom)` to live DOM PDF/Note overlays (causes blur); size them directly at `width * zoom` / `height * zoom`.
9. **Custom UI primitives**: Prefer Lumina's own `Popover` / `Menu` (`src/renderer/src/ui/`) over native `<select>` elements. Use `document.documentElement.clientWidth` / `clientHeight` when positioning floating overlays to avoid scrollbar layout shifts.
10. **Shortcuts**: `Ctrl+D` duplicates on Canvas; **Documentation** lives on `Ctrl+Alt+D`; `Ctrl+Shift+D` deletes; `Ctrl+Shift+G` is blocked from opening native WebView2 Find Previous.
11. **Telegram Bot invariants**:
    - Always read live note text from `useWorkspaceStore.getState().drafts[note.id]` first before falling back to `note.code`, and sync `drafts` on create/update/clear/rename/move/delete.
    - Always route built-in `deepseek` through `getLuminaProChatUrl()` + `buildLuminaProAuthHeaders()` (never send `deepSeekKey` directly to `api.deepseek.com`).
    - Require Telegram inline keyboard confirmation (5-min TTL `pendingActions` queue) before executing `delete_note` or `clear_note` from chat.
    - Keep `telegramBot.token` inside `lumina_core::secrets::transform_secret_fields` so it is always encrypted (`enc:v1:`) at rest.
    - Never store reminders, digests, or bot settings in `localStorage` — persist in `app_config.json` under `settings.telegramBot`.
12. **Verification before release**: Run `npx tsc --noEmit`, relevant Vitest suites (e.g., `test/renderer/src/features/bot/`, `test/renderer/src/features/recorder/`, `imageLightbox.test.ts`, `imageCarousel.test.ts`, `whiteboard.test.ts`, `exportEngine.test.ts`, `ExportContainer.test.tsx`, `test/renderer/src/core/editor/`), `cargo test -p lumina_core secrets`, and `npm run build:renderer`.
