# Brinsharp: Feature Scope & Product Roadmap

This document outlines Brinsharp's upcoming features and long-term direction as a local-first workspace for notes, diagrams, and research.

---

## 1. Smarter AI & Guided Workflows

### 1.1 Inline Diff Review
- **Idea**: Preview AI-suggested note edits right inside the editor with clear additions and removals.
- **How it helps**: Step through individual changes and accept or reject each section while keeping your tables, callouts, and surrounding formatting untouched.

### 1.2 Automatic Related Notes
- **Idea**: Surface related notes and unlinked mentions in the right sidebar automatically as you write.
- **How it helps**: Helps you spot connections to older notes without stopping to search.

### 1.3 Scheduled Workspace Automations
- **Idea**: User-defined routines that run on a schedule to summarize recent notes, update trackers, or organize tags.

### 1.4 Workspace-Wide Concept Renaming
- **Idea**: Rename a note, tag, or concept once and preview updates to every link and reference across your workspace.

---

## 2. Spatial Canvas & Knowledge Graph

### 2.1 Infinite 2D Canvas (`.canvas`) — Shipped
- Zoomable 2D board with vector shapes, Markdown cards, magnetic connectors, alignment guides, minimap, sticky notes, freehand brushes, slide decks, live note embeds (`![[diagram.canvas]]`), and PNG/SVG/PDF/Excalidraw export.

### 2.2 Time-Travel Graph Evolution — Shipped
- Replay controls in the Knowledge Graph let you watch how your notes and topic clusters grew over time.

### 2.3 Local Neighborhood & Focus Mode — Shipped
- `Alt + Click` in the Knowledge Graph isolates 1-hop or 2-hop neighborhoods with a `<- Back` trail, and `Alt + G` opens the Local Graph for your current note.

### 2.4 Smart Folder & Tag Suggestions
- **Status**: Cluster detection and Suggested Bridges are shipped; automatic folder and tag suggestions are planned next.

---

## 3. Live Document Intelligence

### 3.1 Dynamic Workspace Queries (` ```query `)
- **Idea**: Turn Markdown notes into live project dashboards using query blocks:
  ````markdown
  ```query
  FROM "/Projects"
  WHERE status = "Active" AND due <= "2026-08-01"
  SORT priority DESC
  ```
  ````
- **How it helps**: Automatically pulls matching notes and tasks into a live table that stays up to date.

### 3.2 Reusable Content Blocks (`![[Note#^block-id]]`)
- **Idea**: Embed a single paragraph, checklist, callout, or table from one note into another so edits stay in sync without copy-pasting.

### 3.3 Split-View Multi-Tab Workspace — Shipped
- Vertical (`Ctrl + \`) and horizontal (`Ctrl + Alt + \`) split panes let you keep notes, PDFs, canvases, and independent 2D/3D graphs side by side.

### 3.4 Live Charts from Tables
- **Idea**: Turn any Markdown table into a live bar or line chart right below the table that updates as you edit cells.

---

## 4. Desktop Capture & Publishing

### 4.1 Global Quick-Capture
- **Status**: Spotlight search and Live Voice (`Ctrl + Space`) are shipped; instant quick-capture to your Daily Note or Inbox from anywhere on your computer is planned.

### 4.2 PDF & Image Research Search
- **Status**: Local PDF text and semantic search are shipped; searchable text extraction (OCR) for screenshots and scanned images is planned.

### 4.3 Google Drive Backup & Note History
- **Status**: Google Drive backup with preserved folder structure is shipped.
- **Planned**: Built-in visual revision history and one-click restore.

### 4.4 Web Article Clipper
- **Status**: Smart Link Strips, Link Grids, and the YouTube Cinema Player are shipped.
- **Planned**: One-click Reader-Mode web clipping into clean local Markdown notes with source metadata.

---

## 5. Upcoming Phases

| Phase | Focus Area | Key Highlights |
| :--- | :--- | :--- |
| **Phase 1** | **Guided AI Edits** | Inline diff previews with accept/reject per section; safer confirmation flows. |
| **Phase 2** | **Live Document Tools** | Reusable content blocks; live ` ```query ` dashboards; charts from tables. |
| **Phase 3** | **Capture & History** | Reader-Mode web clipper; global quick-capture to Daily Note; image OCR search; visual note history. |
| **Phase 4** | **Automations & Linking** | Scheduled workspace routines; workspace-wide concept renaming; direct note deep links. |
