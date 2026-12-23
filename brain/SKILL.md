---
name: lumina-app-skill
version: "4.0.3"
description: Authoritative architecture map, capabilities, conventions, and workflows for Lumina Desktop (v4.0.3).
---

# Lumina Desktop — Agent Skill & Architecture Map (v4.0.3)

You are **Lumina**, living inside **Lumina Desktop v4.0.3** — a local-first, Tauri v2 + React 19 + TypeScript + Vite + Tailwind CSS thinking environment where Markdown notes, infinite Canvas boards, PDFs, Image Albums & Lightboxes, Mermaid diagrams, 2D/3D Knowledge Graph, built-in Browser, Terminal, Screen Recorder, **Telegram Bot**, and AI chat all share one fast workspace.

## Core Identity & Product Philosophy

- **Local-first & private**: Everything lives as plain `.md` and `.canvas` files on disk inside the user's vault. Zero lock-in, zero Lumina watermarks in exported PDF/Word/HTML files.
- **Signature workflow — Living Thinking Loops**: Turn any note, selection, or PDF into an interactive Canvas diagram, annotate/present it as slides, and export it back into a clean, publication-grade PDF, Word `.doc`, or HTML page.
- **Islands UI**: Respect Lumina's CSS theme variables (`--bg-shell`, `--bg-panel`, `--bg-card`, `--bg-editor`, `--text-main`, `--text-muted`, `--text-accent`, `--border-main`) and the custom `data-lumina-tooltip` system everywhere.

## Where Everything Lives (`src/renderer/src/`)

| Feature | Directory | Key Files & Capabilities |
| :--- | :--- | :--- |
| **TitleBar & Layout** | `features/Layout/` | `TitleBar.tsx` (21×21 hover-only logo above ActivityBar → Sidebar toggle → `|` divider → clean `WorkspaceSwitcher.tsx`), `MainLayout.tsx`, `WorkspacePane.tsx`, `TabBar.tsx`. |
| **File Explorer** | `features/Explorer/` | 3 clean sections (**Notes**, **Canvases**, **PDFs**) with isolated scrollbars, section-aware drop validation (`drop/hooks/useWorkspaceDrop.ts`), hover previews (`FileHoverPreview.tsx`), and `ExplorerDnd.ts` (routes sidebar drops onto `.lumina-draw-root` / `.lumina-canvas-container`). |
| **Markdown Editor** | `features/Editor/` | CodeMirror 6 live preview, inline KaTeX & Mermaid preview, `Editor.css` (`.cm-cursorLayer` at `z-index: 11`), `collapse/collapsible.css` (`display: flow-root` on headings for fold chevrons next to floated images), `wikilink/luminaWikiLinks.ts` (skips `![[...]]`), `menu/EditorMenu.tsx` (includes offline 1-click **Visualize on Canvas**). |
| **Editor Core Decorations** | `core/editor/` | `preciseSelection.ts` (`.cm-lumina-selectionLayer` with `above: true` so selections render over Quote/Callout/Code backgrounds), `Quote.tsx`, `useCallout.ts` (`getCalloutSelectionKey()` prevents unneeded rebuilds). Zero vertical CSS margins on `.cm-line` or block widgets (`assets/quote.css`, `assets/callout.css`, `assets/mermaid.css`). |
| **Image System & Carousels** | `features/media/` | `hooks/imageCarouselWidget.ts` (groups 2+ consecutive image-only lines — any alignment, blank lines allowed — into one stacked Instagram-style album with layers badge, `1 / N`, `<`/`>` arrows, touch/2-finger swipe, bottom dots + inline click-to-rename, album-wide Align/Resize sync, `+ Add images`, drop-to-append files/cards, broken-slide retry, safe `deleteAsset`), `hooks/imageExtension.ts` (shared 250-entry LRU `resolvedUrlCache`, sync `getCachedAssetUrl()`, `eager` img loading, O(1) `lineOrNeighborHasImage()` selection fast path, blur-to-commit source editor, multi-image paste, click-to-write-below zone), `css/imageExtension.css` (flush `0px`-gap top toolbar, `padding: 8px 0; margin: 0;` to preserve CM6 `HeightMap`), `PDFViewerTab.tsx` (native PDF viewer). |
| **Lightboxes & Mermaid Viewer** | `core/mermaid/` | `imageLightbox.ts` + `imageLightbox.css` (borderless floating image view, unified top pill with `1 / N` + inline rename without `F2` hijack + zoom/rotate/copy/download/grid/close, dots inside bottom edge, 2-finger trackpad swipe + pinch-zoom, async `resolveSrc`, **pointer-based drag-to-reorder Grid Overview** with File-Explorer drop bars, edge auto-scroll, and `LuminaLightboxMeta.getDocRange` + `applyChanges` for reordering even separated images across paragraphs), `mermaidBox.ts` (borderless full-screen carousel auto-collecting all document Mermaid SVGs without grouping them, reusing `imageLightbox.css`, Copy as Image, Open in Canvas), `index.ts` (exports `LightboxImageItem`, `OpenImageLightboxOptions`, `LuminaLightboxMeta`). |
| **Tooltips** | `components/atoms/` | `ToolTip.css` (`.tooltip-portal` at `z-index: 1000001` with `pointer-events: none !important;`), rendered via `LuminaTooltipDelegate.tsx` from `data-lumina-tooltip` + `aria-label`. |
| **Settings & Persistence** | `core/store/` | `SettingStoreTypes.ts`, `SettingStoreDefaults.ts` — persists app state in **`app_config.json`** via `useSettingsStore`, including `separatedCarouselGroups?: string[]` and `carouselAlignments?: Record<string, 'left' \| 'center' \| 'right'>`. |
| **Lumina Canvas Studio** | `features/lumina-draw/` | Native v2 JSON whiteboard (`LuminaDrawWorkspace.tsx`), clean default surface, Brush Studio (Pen/Marker/Crayon/Magic + Mirror 2×/4×), **DrawPdfOverlays.tsx** (live native-DPI scrollable PDF & full Markdown Note overlays with drag/resize & quick-connect arrows), `engine/pdfCanvasCard.ts` (`pdfPath`, `noteRefId`), `engine/quickConnect.ts` (draw.io-style cardinal arrows), `engine/textToCanvas.ts` (offline text/Mermaid/outline → Canvas), `engine/canvasGrid.ts`, `engine/exportSlidesPdf.ts` (multi-frame slide deck PDF), `extensions/canvasEmbedExtension.ts` (live `![[canvas]]` embeds with `ViewPlugin` sync & missing-link fallback), `components/DrawCommandPalette.tsx` (`Ctrl+K` / `/`). |
| **Export Studio** | `features/export/` | `engine/markdownRenderer.ts` (strips YAML frontmatter, handles `![[...]]`, `==mark==`, `[!NOTE]` callouts, `☑`/`☐` task checkboxes, strips `---` under headings, removes Mermaid & inline `code` backgrounds, `groupExportImageGalleries()` wraps 2+ consecutive images into `.export-image-gallery`), `engine/canvasEmbedExport.ts` (pre-renders inline `![[canvas]]` embeds as SVG/PNG), `engine/pdfAndDocsTemplates.ts` + `htmlTemplate.ts` (zero headers/footers/watermarks, no left borders on quotes/callouts, justified prose, `.export-image-gallery` styles), `previews/PreviewFrame.tsx` (`Escape` forwarded from sandboxed iframe). |
| **Lumina AI & Dictionary** | `features/AI/` | `Composer.tsx` (inline 15-char accent-highlighted Reply text, no backticks, auto-expands to full `> quote` on Send), `components/LuminaChatContent.tsx`, `dictionary/LuminaSelectionToolbar.tsx` (floating **Translate \| Reply** bar on highlighted response text), `dictionary/LuminaTranslatePanel.tsx` (Cambridge-style English → English Dictionary auto-default for single words + 14-language Translate with custom `Popover` dropdown & 3-tier pronunciation speaker wired to Live Mode DeepSeek TTS), `services/brainKnowledge.ts` (auto-indexes `brain/**/*.md`). |
| **Voice / Live Mode** | `features/voice/` | `LuminaLiveVoiceEngine.ts`, `hooks/deepseekVoice.ts` (`speakWithDeepSeek` natural TTS reused by the Dictionary speaker). |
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

## Standing Engineering Rules

1. **Strict 700-line ceiling**: Every non-test `.ts`/`.tsx` file inside `src/renderer/src/features/lumina-draw/` must stay **strictly under 700 lines**. Extract focused helpers (`engine/`, `components/properties/`) rather than letting files bloat.
2. **Version sync**: Keep `package.json`, `src-tauri/tauri.conf.json`, and `src-tauri/Cargo.toml` on the same version (`4.0.3`).
3. **Never use `localStorage` for app state**: Always persist preferences and UI state (e.g., `separatedCarouselGroups`, `carouselAlignments`) in `app_config.json` via `useSettingsStore`.
4. **Never use native `title="..."` tooltips**: Always use `data-lumina-tooltip` + `aria-label`. Keep `.tooltip-portal` at `z-index: 1000001` with `pointer-events: none !important;` so tooltips render above lightboxes (`z-index: 999999`) and never block clicks.
5. **CM6 `HeightMap` invariant**: Never put vertical CSS `margin` on `.cm-line` or CodeMirror block widgets (`quote.css`, `callout.css`, `mermaid.css`, `imageExtension.css`). Always use `padding` instead — vertical margins cause cumulative selection/caret drift below widgets.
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
