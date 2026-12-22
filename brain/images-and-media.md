# Image Albums, Lightbox & Mermaid Carousel

Lumina treats images and diagrams as first-class visual media with a lightweight, Instagram-style workflow built directly on plain Markdown.

## 1. Image Albums (Editor Carousel)

- **Automatic Grouping**: Place 2 or more consecutive image-only lines (on the same line or separate lines, blank lines allowed, **any alignment**) and Lumina automatically collapses them into one clean stacked image card.
- **Album Controls (Inside the Frame)**:
  - Layers icon + `1 / N` counter badge.
  - `<` / `>` arrows, touch swipe, and **2-finger horizontal trackpad swipe**.
  - Pagination dots and **inline click-to-rename caption** sitting in a subtle gradient scrim along the bottom edge.
- **Album Toolbar (Flush Top Bar, `0px` Gap)**:
  - **Align Left / Center / Right** — updates every slide in the album atomically in Markdown.
  - **Live Edge Resize** — drag the handle to resize the whole album with a live `px` badge synced across every slide.
  - **`+ Add images`** — append new images straight into the album via file picker or by **dropping image files / separated image cards** directly onto the album.
  - **Separate images / Group as carousel** — toggle between one stacked album and individual images. Your preference is saved per group in `app_config.json` (`separatedCarouselGroups` and `carouselAlignments`).
  - **Edit Source (`<>`)** — blurs automatically to commit changes (no `Ctrl+Enter` required) and preserves all images when pasting multiple links.
  - **Copy & Remove Slide** — safely deletes an asset from disk only when no other reference to it remains in the note.
- **Writing Around Separated Images**: Click the subtle hit zone directly beneath any separated image to place your cursor and write immediately below it without vertical layout drift.
- **Broken Image Recovery**: Missing or failed slides render a clean error card with a **Retry** button.

## 2. Borderless Image Lightbox & Reorder Grid

Click any image or album to open the borderless floating lightbox:

- **Single Unified Top Pill**: `1 / N` counter, **click-to-rename** caption (does **not** hijack `F2`), zoom (`−` / `%` / `+`), reset (`0`), rotate 90° (`R`), copy, download, grid overview toggle, and close `×`.
- **Navigation**: `<` / `>` arrows, `ArrowLeft` / `ArrowRight`, **2-finger trackpad swipe** (at 100% zoom), **2-finger touch pinch-to-zoom**, and pagination dots inside the bottom edge of the image frame.
- **All-Images Grid & Drag-to-Reorder**:
  - Open the grid toggle to see numbered thumbnails (`1..N`) with caption overlays.
  - Drag any thumbnail smoothly using pointer gestures (floating ghost preview, File-Explorer-style vertical drop bars, and edge auto-scroll).
  - **Works even for separated images across paragraphs** — reordering swaps only the exact Markdown image snippets in place while keeping every paragraph between them untouched.
  - The grid stays open while you reorder; click **Done** or press `Esc` when finished.

## 3. Full-Screen Mermaid Carousel

Click any rendered Mermaid diagram to open a borderless full-screen carousel that **automatically collects all Mermaid diagrams in the current note** (without grouping them in the editor):

- Navigate across diagrams with `<` / `>` arrows, `ArrowLeft` / `ArrowRight`, 2-finger trackpad swipe, or bottom dots.
- Auto-fits each diagram to the viewport with zoom/reset controls, **Copy as Image** (transparent HD PNG), and **Open in Lumina Canvas**.

## 4. Performance & Export Parity

- **Fast with Large Albums**: Backed by a shared 250-entry LRU URL cache (`resolvedUrlCache`) with synchronous lookup (zero blank flash on refresh/ungroup), on-demand async `resolveSrc` for uncached slides, eager loading so hidden ungrouped images never get stuck pulsing, and an O(1) selection fast path when typing in large notes.
- **Clean Export Galleries**: Exporting to PDF, Word `.doc`, or HTML automatically wraps 2+ consecutive images into clean `.export-image-gallery` grids with zero watermarks or headers/footers.
