# Brinsharp Product Roadmap & Feature Suggestions

This document tracks high-value polish items and upcoming features for Brinsharp, ordered by user impact.

---

## Current Core Capabilities

Brinsharp already ships with a broad local-first foundation:
- **Knowledge Graph**: Interactive 2D and 3D views with batched rendering, spatial indexing, physics worker, cluster hulls, shortest paths, landmarks, and minimap.
- **Live Markdown Editor**: Native `[[wikilinks]]`, foldable headings, smart lists and task checkboxes, callouts, syntax-highlighted code blocks, KaTeX math, inline images, carousels, and videos.
- **Interactive Tables**: Cell-level editing, pair-wise column resizing, first-column freeze, `Shift + Enter` line breaks, inline images, and compact link menus.
- **Embedded Diagrams & Canvas**: Real-time Mermaid rendering with full-screen carousel, plus the built-in `.canvas` whiteboard studio.
- **AI, Voice & Telegram Bot**: Side-dock AI assistant, inline editing (`Ctrl + K`), offline Hex voice dictation, Real-Time Live Voice, Gmail drafting, MCP server, and a built-in Telegram bot.
- **Local Vault & PDFs**: Plain Markdown storage, local PDF indexing, semantic vector search, and Google Drive backup.
- **Export & Customization**: Multi-format export (`.pdf`, `.html`, `.doc`, `.md`, `.txt`, `.zip`), 18 themes, 28 interface languages, and customizable shortcuts.

---

## Phase 1: High-Impact Polish

### 1. Backlinks & Unlinked Mentions Panel
- **What it is**: A dedicated inspector panel inside the active note view.
- **Capabilities**:
  - **Direct Backlinks**: Lists every note containing `[[Current Note Title]]` with surrounding paragraph context.
  - **Unlinked Mentions**: Finds plain-text mentions of the note title across the vault and offers a one-click **Link** button to convert them into `[[wikilinks]]`.
- **Why**: Makes connecting existing notes much faster without manual searching.

### 2. Note Revision History (Local Snapshots)
- **What it is**: Periodic local version snapshots of active notes.
- **Capabilities**:
  - Side-by-side diff view showing what changed over the last hour, day, or week.
  - One-click **Restore Version** to recover from accidental overwrites or deletions.
- **Why**: Adds a safety net without forcing users to manage git manually.

### 3. Inline AI Diff Hunks
- **What it is**: Show AI edits inline in CodeMirror as accept/reject hunks rather than replacing whole sections blindly.
- **Why**: Keeps users in control of formatting, tables, and surrounding prose.

---

## Phase 2: Next-Generation Features

### 1. One-Click Static Site / Digital Garden Export
- **What it is**: Export a note, folder, or vault as a standalone static website.
- **Capabilities**:
  - Self-contained HTML preserving your chosen theme, interactive graph view, and table of contents.
  - Ready to host on GitHub Pages, Firebase Hosting, Netlify, or share offline.
- **Why**: Lets users publish research, portfolios, and documentation straight from their vault.

### 2. Local Image OCR Indexing
- **What it is**: Extend local PDF indexing to extract text from screenshots, diagrams, and scanned receipts in `.lumina/assets/`.
- **Why**: Makes visual reference files searchable right alongside Markdown notes and PDFs.

### 3. Multi-Vault Federation
- **What it is**: Search and link across separate local vaults (such as personal, work, and archive folders) from one window.
- **Why**: Lets power users separate workspaces without losing cross-vault search.

---

## Summary Comparison

| Feature | Category | Effort | Impact | Status / Priority |
| :--- | :--- | :--- | :--- | :--- |
| **Infinite Canvas Mode (`.canvas`)** | Core | High | High | Shipped |
| **Slash Command Menu (`/`)** | Core | Medium | High | Shipped |
| **Image Lightbox & Albums** | Core | Medium | High | Shipped |
| **Voice Dictation & Live Voice** | AI & Voice | Medium | High | Shipped |
| **Local PDF Indexing** | Research | Medium | High | Shipped |
| **Backlinks & Unlinked Mentions Panel** | Polish | Medium | High | High (Next) |
| **Note Revision History** | Data Safety | Low-Med | High | High (Next) |
| **Inline AI Diff Hunks** | AI | Medium | High | Medium |
| **Static Site Export** | Publishing | Medium | Medium | Planned |
| **Local Image OCR** | Research | Medium | Medium | Planned |
