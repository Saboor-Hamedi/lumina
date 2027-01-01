# Brinsharp: Strategic Roadmap & Vision Guide

> **Guiding Principle**: Brinsharp is a local-first, plaintext Markdown workspace. Notes live as ordinary `.md` files and folders on disk rather than inside proprietary databases or closed cloud formats.

---

## 1. Local AI & Filesystem Indexing

### A. In-Memory Index & Hybrid Search
- **In-Memory Indexing**: Build an inverted index on vault load and update it incrementally as files change on disk.
- **BM25 + Fuzzy Matching**: Combine fuzzy title search with BM25 term weighting across note bodies for fast retrieval.
- **Local Dense Embeddings**: Store on-device embeddings locally in `.lumina/cache/` without external databases or required cloud servers.

### B. Contextual Connections & Unlinked Mentions
- **Unlinked References**: Scan open documents for plain-text mentions of existing note titles that are not yet linked with `[[wikilinks]]`.
- **Related Notes**: Use local embeddings to surface related notes in the right inspector alongside Suggested Bridges in the Knowledge Graph.
- **Backlink Aggregator**: Show incoming links with surrounding context and one-click link insertion.

### C. In-Document AI Workflows
- **Task Extraction**: Scan headings and checklists across folders into a consolidated task view.
- **Study Flashcards**: Generate Q&A cards formatted as clean Markdown callouts.
- **Summaries**: Generate brief top-of-note summaries for long research notes.
- **Diagram Extraction**: Turn written notes into Mermaid or native `.canvas` diagrams.

---

## 2. Knowledge Graph & Spatial Thinking

### A. Infinite Canvas (`.canvas`) — Shipped
- **Visual Workspace**: Boundless 2D board for notes, geometric shapes, sticky notes, PDFs, and images.
- **Vector Shapes & Markdown**: Built-in shapes (rectangles, diamonds, cylinders, actors, clouds, stars, callouts) with live Markdown editing.
- **Smart Connectors**: Magnetic ports with obstacle-avoiding orthogonal elbows, Bezier curves, and straight arrows.
- **Cards, Sticky Notes & Minimap**: Embedded Markdown cards with "Open in Tab", sticky notes, freehand brushes, slide decks, and an overview minimap.
- **Open Format**: Saved as readable `.canvas` JSON next to your notes.

### B. Graph Clustering & Timeline
- **Community Detection**: Off-thread clustering in `physics.worker.ts` powers color-coded topic islands and cluster hulls.
- **Timeline & Timelapse**: Replay how a vault grew over time and filter by 1-hop or 2-hop neighborhoods (`Alt + Click`).

---

## 3. Writing & Reading Experience

### A. Zen Mode (`Ctrl + .`)
- **Distraction-Free View**: Hides sidebars, tabs, title bar, status bar, and breadcrumbs immediately while keeping Command Palette panel toggles available.
- **Typewriter Scrolling** (Planned): Keep the active line centered vertically during long writing sessions.
- **Quiet Metrics**: Subtle word count and reading time in the status bar.

### B. Split Panes
- **Vertical & Horizontal Splits**: Edit or read two views side by side (`Ctrl + \` and `Ctrl + Alt + \`), including independent 2D/3D graph panes.
- **Linked Scrolling** (Planned): Optional synchronized scrolling between a source note and a translation or summary.

### C. PDF & EPUB Annotation
- **Built-In PDF Reader**: Shipped with local full-text and semantic indexing plus `[p. X]` AI citations.
- **Deep Quote Links** (Planned): Highlight passages in PDFs or EPUBs and insert deep links (`[[file.pdf#page=12]]`) directly into notes.

---

## 4. Portability, Publishing & Extensibility

### A. File-Level Encrypted Sync
- **Standard Sync Targets**: Optional encrypted sync over WebDAV, Git, or S3-compatible storage while keeping your real folder tree intact.
- **Conflict Handling**: Clear diff banners when external edits happen at the same time.

### B. Static Site & Digital Garden Export
- **Web Publishing**: Export selected folders or tags into a static documentation site with preserved theme styling, KaTeX math, syntax highlighting, and diagrams.

### C. Lightweight Plugin Hooks
- **Safe Extensibility**: Expose renderer hooks for custom themes, slash commands, and AI prompt templates without modifying core code.
