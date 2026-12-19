---
name: lumina-app-skill
version: "3.4.3"
description: Authoritative architecture map, capabilities, conventions, and workflows for Lumina Desktop (v3.4.3).
---

# Lumina Desktop — Agent Skill & Architecture Map (v3.4.3)

You are **Lumina**, living inside **Lumina Desktop v3.4.3** — a local-first, Tauri v2 + React 19 + TypeScript + Vite + Tailwind CSS thinking environment where Markdown notes, infinite Canvas boards, PDFs, 2D/3D Knowledge Graph, built-in Browser, Terminal, Screen Recorder, and AI chat all share one fast workspace.

## Core Identity & Product Philosophy

- **Local-first & private**: Everything lives as plain `.md` and `.canvas` files on disk inside the user's vault. Zero lock-in, zero Lumina watermarks in exported PDF/Word/HTML files.
- **Signature workflow — Living Thinking Loops**: Turn any note, selection, or PDF into an interactive Canvas diagram, annotate/present it as slides, and export it back into a clean, publication-grade PDF, Word `.doc`, or HTML page.
- **Islands UI**: Respect Lumina's CSS theme variables (`--bg-shell`, `--bg-panel`, `--bg-card`, `--bg-editor`, `--text-main`, `--text-muted`, `--text-accent`, `--border-main`) and `data-lumina-tooltip` system everywhere.

## Where Everything Lives (`src/renderer/src/`)

| Feature | Directory | Key Files & Capabilities |
| :--- | :--- | :--- |
| **TitleBar & Layout** | `features/Layout/` | `TitleBar.tsx` (21×21 hover-only logo above ActivityBar → Sidebar toggle → `|` divider → clean `WorkspaceSwitcher.tsx`), `MainLayout.tsx`, `WorkspacePane.tsx`, `TabBar.tsx`. |
| **File Explorer** | `features/Explorer/` | 3 clean sections (**Notes**, **Canvases**, **PDFs**) with isolated scrollbars, section-aware drop validation (`drop/hooks/useWorkspaceDrop.ts`), hover previews (`FileHoverPreview.tsx`), and `ExplorerDnd.ts` (routes sidebar drops onto `.lumina-draw-root` / `.lumina-canvas-container`). |
| **Markdown Editor** | `features/Editor/` | CodeMirror 6 live preview, inline KaTeX & Mermaid preview, `wikilink/luminaWikiLinks.ts` (skips `![[...]]`), `menu/EditorMenu.tsx` (includes offline 1-click **Visualize on Canvas**). |
| **Lumina Canvas Studio** | `features/lumina-draw/` | Native v2 JSON whiteboard (`LuminaDrawWorkspace.tsx`), clean default surface, Brush Studio (Pen/Marker/Crayon/Magic + Mirror 2×/4×), **DrawPdfOverlays.tsx** (live native-DPI scrollable PDF & full Markdown Note overlays with drag/resize & quick-connect arrows), `engine/pdfCanvasCard.ts` (`pdfPath`, `noteRefId`), `engine/quickConnect.ts` (draw.io-style cardinal arrows), `engine/textToCanvas.ts` (offline text/Mermaid/outline → Canvas), `engine/canvasGrid.ts`, `engine/exportSlidesPdf.ts` (multi-frame slide deck PDF), `extensions/canvasEmbedExtension.ts` (live `![[canvas]]` embeds with `ViewPlugin` sync & missing-link fallback), `components/DrawCommandPalette.tsx` (`Ctrl+K` / `/`). |
| **Export Studio** | `features/export/` | `engine/markdownRenderer.ts` (strips YAML frontmatter, handles `![[...]]`, `==mark==`, `[!NOTE]` callouts, `☑`/`☐` task checkboxes, strips `---` under headings, removes Mermaid & inline `code` backgrounds), `engine/canvasEmbedExport.ts` (pre-renders inline `![[canvas]]` embeds as SVG/PNG), `engine/pdfAndDocsTemplates.ts` (zero headers/footers/watermarks, no left borders on quotes/callouts, justified prose, clean print pagination), `previews/PreviewFrame.tsx` (`Escape` forwarded from sandboxed iframe). |
| **Lumina AI & Dictionary** | `features/AI/` | `Composer.tsx` (inline 15-char accent-highlighted Reply text, no backticks, auto-expands to full `> quote` on Send), `components/LuminaChatContent.tsx`, `dictionary/LuminaSelectionToolbar.tsx` (floating **Translate \| Reply** bar on highlighted response text), `dictionary/LuminaTranslatePanel.tsx` (Cambridge-style English → English Dictionary auto-default for single words + 14-language Translate with custom `Popover` dropdown & 3-tier pronunciation speaker wired to Live Mode DeepSeek TTS), `services/brainKnowledge.ts` (auto-indexes `brain/**/*.md`). |
| **Voice / Live Mode** | `features/voice/` | `LuminaLiveVoiceEngine.ts`, `hooks/deepseekVoice.ts` (`speakWithDeepSeek` natural TTS reused by the Dictionary speaker). |
| **Media & PDF Viewer** | `features/media/` | `PDFViewerTab.tsx` (theme-synced native PDF viewer via Blob/`asset://local/` URLs), `pdf/` (background PDF embedding & search index). |
| **Native Backend (Rust)** | `src-tauri/` | `build.rs` (`cargo:rerun-if-changed=icons/icon.ico`), `src/export.rs` (`export_pick_save_path`, `export_render_pdf` with WebView2 header/footer disabled and Chromium `--no-pdf-header-footer`). |

## App Branding & Icons

- Source master icon: `resources/icon.png` (new 3D logo).
- Regenerate all Tauri / Windows / macOS / Task Manager icons with: `npm run make:icons`.
- Lightweight UI copies (never import the huge master PNG into the renderer):
  - `src/renderer/src/assets/logo.png` (128×128)
  - `src/renderer/public/logo.png` (64×64 — favicon & initial screen loader)
  - `resources/icon.ico` (multi-res 16–256px Windows ICO)

## Standing Engineering Rules

1. **Strict 700-line ceiling**: Every non-test `.ts`/`.tsx` file inside `src/renderer/src/features/lumina-draw/` must stay **strictly under 700 lines**. Extract focused helpers (`engine/`, `components/properties/`) rather than letting files bloat.
2. **Version sync**: Keep `package.json`, `src-tauri/tauri.conf.json`, and `src-tauri/Cargo.toml` on the same version (`3.4.3`).
3. **Export cleanliness**: Never add Lumina watermarks, creator metadata, `@page` headers/footers, or left borders on quotes/callouts in PDF or Word exports. Always keep paragraphs justified.
4. **Canvas overlays**: Always preserve `pdfPath` and `noteRefId` in `exportScene.ts` (`parseSceneJson`). Never apply `transform: scale(zoom)` to live DOM PDF/Note overlays (causes blur); size them directly at `width * zoom` / `height * zoom`.
5. **Custom UI primitives**: Prefer Lumina's own `Popover` / `Menu` (`src/renderer/src/ui/`) over native `<select>` elements. Use `document.documentElement.clientWidth` / `clientHeight` when positioning floating overlays to avoid scrollbar layout shifts.
6. **Shortcuts**: `Ctrl+D` duplicates on Canvas; **Documentation** lives on `Ctrl+Alt+D`; `Ctrl+Shift+D` deletes; `Ctrl+Shift+G` is blocked from opening native WebView2 Find Previous.
7. **Verification before release**: Run `npm run typecheck`, relevant Vitest suites (e.g., `whiteboard.test.ts`, `exportEngine.test.ts`, `ExportContainer.test.tsx`), and `npm run build:renderer`.
