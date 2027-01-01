# Brinsharp: Feature Scope & Engineering Roadmap

This document tracks Brinsharp's longer-term feature scope on top of its local-first stack (**Tauri 2**, **Rust**, **React 19**, **CodeMirror 6**, **Zustand 5**, and **ONNX/FlexSearch**).

---

## 1. Surgical AI & Autonomous Workflows

### 1.1 Inline Diff Review & Hunk-Level Editing
- **Concept**: Move from full-file AI replacements to block-level diff patching directly inside CodeMirror 6.
- **Mechanics**: Suggested edits render inline with green additions and red deletions. Users step between hunks (`Alt + N` / `Alt + P`) and accept or reject individual blocks without disturbing the rest of the note.
- **Why**: Prevents accidental rewrites and protects existing tables, callouts, and diagrams.

### 1.2 Proactive Related Notes & Semantic Sidebar
- **Concept**: Surface related notes automatically as you write, without running a manual chat query.
- **Mechanics**: A background worker computes rolling embeddings of the active section and queries the local ONNX index (`VaultSearch`). The inspector lists unlinked mentions and related historical notes.
- **Why**: Keeps the UI thread responsive while putting existing local embeddings to work.

### 1.3 Scheduled Vault Agents (`/agents/*.md`)
- **Concept**: User-defined background workflows configured through plain Markdown files in `.lumina/agents/`.
- **Mechanics**: Each agent file defines instructions, a schedule (`cron` or `on-vault-close`), and target folders to summarize notes, update trackers, or apply tags automatically.

### 1.4 Cross-File Concept Refactoring
- **Concept**: Vault-wide renaming for notes, tags, and concepts.
- **Mechanics**: Renaming `[[Old Title]]` to `[[New Title]]` scans the vault and updates links, frontmatter aliases, and heading references with a single confirmation preview.

---

## 2. Spatial Canvas & Knowledge Graph

### 2.1 Infinite 2D Canvas (`.canvas`) — Shipped
- Implemented in `src/renderer/src/features/lumina-draw/` (and `canvas/`).
- Includes zoomable 2D board, vector shapes with Markdown text, magnetic ports, elbow/curved/straight connectors, alignment guides, marquee selection, minimap, sticky notes, freehand brushes, slide decks, live note embeds (`![[diagram.canvas]]`), and PNG/SVG/PDF/Excalidraw export.

### 2.2 Time-Travel Graph Evolution — Shipped
- Playback controls in the Knowledge Graph let you step through how notes and clusters emerged over time.

### 2.3 Local Neighborhood & Focus Mode — Shipped
- `Alt + Click` in the Knowledge Graph isolates 1-hop or 2-hop neighborhoods with a `<- Back` breadcrumb trail, and `Alt + G` opens the Local Graph for the active note.

### 2.4 Semantic Graph Clusters & Auto-Tagging
- **Status**: Cluster detection and Suggested Bridges are shipped; automated folder/tag suggestions remain planned.
- **Mechanics**: Cluster notes from local embeddings to suggest logical folder groupings and shared tags for unorganized vaults.

---

## 3. Live Document Intelligence

### 3.1 Dynamic Vault Queries (` ```query `)
- **Concept**: Turn Markdown notes into live project dashboards using query code blocks:
  ````markdown
  ```query
  FROM "/Projects"
  WHERE status = "Active" AND due <= "2026-08-01"
  SORT priority DESC
  ```
  ````
- **Mechanics**: CodeMirror renders the block as a live table pulled from note frontmatter and task lists.

### 3.2 Block-Level Transclusion (`![[Note#^block-id]]`)
- **Concept**: Reuse a paragraph, list item, callout, or table across notes without copy-pasting.
- **Mechanics**: Assigning a `^block-id` lets another note embed that block live so edits sync back to the source note.

### 3.3 Split-View Multi-Tab Workspace — Shipped
- Vertical (`Ctrl + \`) and horizontal (`Ctrl + Alt + \`) split panes let you keep notes, PDFs, canvases, and independent 2D/3D graphs side by side.

### 3.4 Live Charts from Markdown Tables
- **Concept**: Add a `chart: bar` or `chart: line` directive above a Markdown table so CodeMirror renders a live chart underneath that updates as cells change.

---

## 4. Desktop Integration & Assets

### 4.1 Global Quick-Capture Overlay
- **Status**: Spotlight search & Live Voice (`Ctrl + Space`) are shipped; quick-capture append to Daily Note / `/Inbox` is planned.
- **Mechanics**: Register a global shortcut via Tauri so users can drop a quick note, URL, or screenshot straight into their Daily Note from anywhere on the OS.

### 4.2 Local PDF & Visual Research Indexing
- **Status**: Local PDF text and semantic indexing are shipped; local image OCR remains planned.
- **Mechanics**: Extend background indexing with local OCR so text inside screenshots and scanned receipts becomes searchable alongside notes and PDFs.

### 4.3 Google Drive Backup & Local Git History
- **Status**: Google Drive push and folder mirroring are shipped.
- **Planned**: Optional local git commit helpers and a built-in visual diff timeline.

### 4.4 Custom Protocol Handler (`lumina://`)
- **Concept**: Register `lumina://open?path=Folder/Note.md&line=42` with the OS so external scripts, bookmarks, and task managers can jump straight to a note or line.

### 4.5 Smart Link Previews & Web Clipper
- **Status**: Native Rust OpenGraph/oEmbed link previews, Smart Link Strips, Link Grids, and the YouTube player are shipped.
- **Planned**: One-click Reader-Mode web article clipping into clean local Markdown notes with `source`, `clippedAt`, and `author` frontmatter.

---

## 5. Implementation Phases

| Phase | Focus Area | Key Deliverables |
| :--- | :--- | :--- |
| **Phase 1** | **Surgical AI & Diff Engine** | Line-range diff patching in `updateFile`; inline hunk review widgets in CodeMirror; strict path checks before deletions. |
| **Phase 2** | **Block & Live Intelligence** | Block IDs (`^block-id`) and transclusion; ` ```query ` live frontmatter tables; inline charts from tables. |
| **Phase 3** | **Desktop & Web Capture** | Reader-Mode web clipper; global quick-capture to Daily Note; local OCR for images; visual note revision history. |
| **Phase 4** | **Autonomous Workflows** | Scheduled `/agents/*.md` workflows; vault-wide concept refactoring; `lumina://` deep links. |
