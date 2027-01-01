# Brinsharp: Purpose, Architecture & Roadmap

This document covers Brinsharp's purpose, mental model, system architecture, key engineering decisions, invariants, known limitations, and roadmap.

**Version**: `v4.1.4` | **Status**: Active Production | **Audience**: Core Developers & Brinsharp AI Agents

---

## Reading Guide

1. **New Contributors & AI Sessions**: Start with [Section 1 (Overview)](#1-overview--vision) -> [Section 2 (Mental Model)](#2-mental-model--design-principles) -> [Section 5 (Developer Invariants)](#5-developer-invariants).
2. **Layout & UI Work**: Read [Section 3 (System Architecture)](#3-system-architecture--layout) -> [Section 4 (Decision Log)](#4-architectural-decision-log).
3. **AI & Prompt Work**: Read [Section 3 (Context Engine)](#context-engine--prompt-assembly) -> [Section 7 (Glossary)](#7-glossary).
4. **Planning**: Read [Section 6 (Known Limitations)](#6-known-limitations--trade-offs) -> [Section 8 (Roadmap)](#8-roadmap).

---

## Table of Contents

1. [Overview & Vision](#1-overview--vision)
2. [Mental Model & Design Principles](#2-mental-model--design-principles)
3. [System Architecture & Layout](#3-system-architecture--layout)
4. [Architectural Decision Log](#4-architectural-decision-log)
5. [Developer Invariants](#5-developer-invariants)
6. [Known Limitations & Trade-offs](#6-known-limitations--trade-offs)
7. [Glossary](#7-glossary)
8. [Roadmap](#8-roadmap)

---

## 1. Overview & Vision

Brinsharp is a local-first knowledge workspace and AI-assisted thinking tool built for researchers, engineers, and writers.

It is grounded in three commitments:

1. **Data Ownership**: Every note, sketch, and diagram lives on your computer as plain Markdown (`.md`) or portable JSON (`.canvas`). No proprietary database lock-in, no subscription walls around your own files.
2. **Offline Privacy**: Brinsharp runs offline with no telemetry, analytics, or background tracking. When you enable AI, requests go only to the provider you choose, or stay entirely on your own hardware through Ollama.
3. **Low-Friction Focus**: Typing, searching, graphing, reading PDFs, and sketching on a canvas happen in one unified app with fast startup and responsive controls.

---

## 2. Mental Model & Design Principles

### The Filesystem Is the Database
Notes are never packed into opaque binary blobs. If you open your Brinsharp workspace in another editor, a terminal, or git, you see ordinary Markdown files in normal folders. External edits from git or other tools are detected and reflected automatically.

### Connected Notes & Knowledge Graph
Knowledge is rarely a flat list of files.
- **Bidirectional Wikilinks**: Linking concepts with `[[Note]]` builds a live web of backlinks.
- **2D & 3D Knowledge Graph**: Force-directed, cluster, radial, and timeline layouts expose hubs, semantic communities, and orphan notes.
- **Graph-Aware AI Context**: The AI assistant reads the 1-to-2 hop neighborhood around your active note so answers reflect related material.

### Spatial Thinking on an Infinite Canvas
Some ideas work better on a board than in a linear document.
- **Infinite 2D Plane**: Hardware-accelerated canvas mixing cards, notes, sticky notes, freehand drawing, and vector shapes.
- **Magnetic Ports & Smart Routing**: Connectors snap to shape edges and route cleanly around obstacles as you move cards.
- **Portable `.canvas` Files**: Stored right beside your notes in an open JSON format.

### Pluggable AI Providers
AI in Brinsharp acts as a workspace partner rather than an autopilot:
- **Cloud Providers**: DeepSeek (Brinsharp AI), OpenAI, Anthropic Claude, OpenRouter, and Groq.
- **Local Models**: Offline Ollama models running directly on your machine.
- **Operational Modes**:
  - *Plan Mode*: Outlines, architecture plans, and step-by-step breakdowns without modifying disk files.
  - *Code Mode*: Technical assistance and scaffolding for engineering work.
  - *Deep Mode*: Extended reasoning for multi-step analysis.
  - *Creative Mode*: Brainstorming and conceptual exploration.

### Themed Document & Graph Export
- **Theme-Synchronized PDFs**: Export single notes or merged multi-note bundles to PDF while preserving your active theme's typography, code highlighting, tables, callouts, and KaTeX math.
- **Live Sandboxed Preview**: Inspect `PDFPreview`, `DOCSPreview`, `HTMLPreview`, `MarkdownPreview`, and `TEXTPreview` before writing to disk.
- **Batch Vault Export**: Export multi-selected notes or whole folders into a single volume (with a generated Table of Contents) or individual files.
- **Graph Export**: Export 2D knowledge graphs as high-resolution PNG or scalable SVG.
- **Self-Contained Assets**: Local images and Mermaid diagrams are inlined as SVG or data URIs so exported files work offline anywhere.

---

## 3. System Architecture & Layout

### Workspace Layout Rhythm
The interface splits into balanced horizontal columns:
- **Left Sidebar**: 4-tab File Explorer (`Notes`, `Canvas`, `PDF`, `Images`), folder tree, and search.
- **Center Editor / Tabs**: Markdown editor, PDF reader, Knowledge Graph, and Canvas tabs.
- **Right Inspector**: Note outline, metadata, and local graph.
- **AI Side Dock (Right or Left)**: Full-height draggable AI panel (collapsible to a slim rail, accessible even in Zen Mode) supporting inline Live Voice, workspace tools, and Gmail email drafting with human review before sending.

### Curtain Sidebars & Shared Panel Geometry
Sidebars clip content cleanly instead of crushing internal layouts during resize. Sidebar, Editor, and Agent panels share matching rounded card corners and subtle borders, and opening the Sidebar and Agent together preserves comfortable editor and table widths.

### 32-Pixel Header Rhythm
The top headers across the file explorer, central tab bar, and right inspector share an exact 32-pixel height so the top edge forms one continuous line across the window.

### Context Engine & Prompt Assembly
When you send a prompt, Brinsharp assembles context in priority order:
1. **Explicit Mentions**: Notes, folders, or PDFs tagged with `@`.
2. **Active Editor**: The open note, unsaved draft buffer, and cursor position.
3. **Open Tabs**: Snippets from other open tabs as immediate working memory.
4. **Graph Neighborhood**: Incoming backlinks and outgoing links from the active note.
5. **Persistent Memory**: User identity, preferences, and learned facts across sessions.

### Surgical Note Edits
Rather than rewriting whole files, Brinsharp targets specific sections or paragraphs when editing an existing note so frontmatter, formatting, and untouched sections stay intact.

### Unified Thinking Stream
Model reasoning (problem breakdown, tool selection, and post-tool reflection) streams in one collapsible block with a live duration timer.

### Three-Tier Memory
1. **User Identity**: Name, role, and domain background.
2. **User Preferences**: Tone, technical depth, formatting habits, and language conventions.
3. **Learned Facts**: Contacts and project details saved across sessions.

### Tauri 2.0 & Rust Core
- **Native Core (`src-tauri` + `crates/lumina_core`)**: File scanning, Rayon fuzzy search, ConPTY/PTY terminals, Google OAuth, `enc:v1:` secret encryption, Rust-accelerated graph building (`build_rich_graph_data`), and native PDF/file exports run in Rust without bundling Chromium or Node.js.
- **Document Export Engine (`src/renderer/src/features/export/exportEngine.ts`)**: Theme-aware export pipelines for HTML, Markdown, Plain Text, Word (`.doc`), ZIP, and PDF with KaTeX and Mermaid rendering.
- **UI Primitives**: Dual left/right Activity Bars, compact Status Bar, uniform 160px tabs, and shared UI primitives in `src/renderer/src/ui/`.

### Knowledge Graph Engine
The graph subsystem (`src/renderer/src/features/graph/`) is split into focused modules:
- `graph/2d/`: Batched HTML5 Canvas renderer (`Graph2D.tsx`), spatial hash hit-testing (`utils/spatialIndex.ts`), radar minimap (`GraphMiniMap.tsx`), and inline graph (`InlineGraph.tsx`).
- `graph/3d/`: WebGL force-directed 3D renderer (`Graph3D.tsx`) with spherical default force and `PulseLoader` transition overlay.
- `graph/utils/`: Export (`graphExport.ts`), layout persistence, edge caching, cluster hulls, landmarks, and builders.
- `physics.worker.ts`: Off-thread `d3-force` simulation keeping UI interactions smooth on large vaults.

---

## 4. Architectural Decision Log

### Decision 1: Immediate `localStorage` Reads for Sidebar Layout
- **Context**: Sidebar open/closed state and widths must persist across restarts without a layout jump on startup.
- **Decision**: Read initial layout state synchronously from `localStorage` and defer global store syncs.
- **Rationale**: Synchronous global store writes during mount triggered cascading re-renders. Reading `localStorage` before first paint avoids layout flicker.

### Decision 2: Direct Flex Siblings for Resizers
- **Context**: Users drag 5px dividers to resize the left and right panels.
- **Decision**: Keep resizer dividers as direct flex children of the main shell rather than nesting them inside sidebars.
- **Rationale**: Sidebars use CSS `contain: inline-size layout` for rendering speed, which traps absolutely positioned children inside the panel box.

### Decision 3: Plaintext Files Over an Embedded Database
- **Context**: Storing notes in SQLite would make single-query indexing easy.
- **Decision**: Keep every note as an individual Markdown file on disk.
- **Rationale**: Users must always be able to inspect, back up, edit, and version-control their notes with git or any external tool, even if Brinsharp is uninstalled.

### Decision 4: Off-Thread Workers for Embeddings & Graph Physics
- **Context**: Computing 384-dimensional vector embeddings and running force-directed physics are CPU-heavy.
- **Decision**: Run embeddings (`indexer-worker.js`) and graph physics (`physics.worker.ts`) in background workers instead of on the main UI thread.
- **Rationale**: Heavy work on the UI thread causes typing stutter and dropped frames. Workers keep editor input responsive.

### Decision 5: Live Sandboxed Previews for Exports
- **Context**: Checking export layout by writing files and opening external viewers is slow and creates throwaway files.
- **Decision**: Render styled HTML with active theme tokens into sandboxed preview frames before saving to disk.
- **Rationale**: Gives immediate feedback on pagination, typography, code highlighting, and tables of contents with no disk clutter.

### Decision 6: Persistent Dragged Nodes with Elastic Center
- **Context**: Users who arrange graph nodes manually lose their layout on reload, while permanently pinning the active node hurts local navigation.
- **Decision**: Persist dragged peripheral node positions while letting the active central node relax elastically back toward equilibrium.
- **Rationale**: Balances manual control over clusters with automatic centering when exploring notes.

---

## 5. Developer Invariants

1. **Direct Flex Sibling Rule**: Layout resizers must stay direct flex children of the outer app container, never nested inside layout-contained sidebars.
2. **Non-Blocking UI Thread**: File scanning, embeddings, graph physics, image processing, and exports stay off the UI thread or asynchronous.
3. **Never Clobber User Text**: Unsaved in-memory drafts always take precedence over disk state, and automated tools never delete or overwrite notes without explicit user intent.
4. **Full Bidirectional & Script Parity**: RTL scripts (Dari, Persian, Arabic, Urdu, Hebrew), CJK, and Latin scripts are treated equally with `unicode-bidi: plaintext`, proper IME composition guards, and OS-native font fallbacks.
5. **Human-Readable Filenames**: Files and folders use normal names on disk rather than synthetic hashes or hidden database IDs.
6. **Isolated Background Systems**: Internal indexing and sync maintenance stay decoupled from user-facing workspace status (`Indexing.jsx` tracks only user note indexing).

---

## 6. Known Limitations & Trade-offs

### 1. Large File Size Cap
- **Limitation**: Files larger than `MAX_WORKSPACE_TEXT_BYTES` (~2 MB) skip deep vector chunking.
- **Trade-off**: Keeps memory and index size bounded if someone drops giant logs or raw CSVs into their vault.
- **Workaround**: Split large documents into chapter notes or keep raw datasets outside the vault.

### 2. Single Active Workspace per Window
- **Limitation**: Each Brinsharp window operates on one workspace root at a time.
- **Trade-off**: Keeps wikilink resolution, file watching, and graph indexing simple and fast.
- **Workaround**: Organize areas as top-level folders inside one vault until multi-vault federation lands.

### 3. Canvas Coordinate Range
- **Limitation**: The infinite canvas is calibrated for roughly +/-20,000 pixels on each axis; extreme coordinates (like 500,000px) can introduce browser sub-pixel drift.
- **Workaround**: Group boards into reasonable clusters and use the minimap to jump between areas.

### 4. Local Model Hardware Requirements
- **Limitation**: Running Ollama locally depends on available RAM/VRAM, and initial model loads can take a few seconds on modest hardware.
- **Trade-off**: Gives complete offline privacy with zero API cost.
- **Workaround**: Requests are abortable with dynamic timeouts so the UI never hangs on a slow local model.

---

## 7. Glossary

- **Unified Thinking Stream**: The single collapsible reasoning block at the top of an AI reply tracking initial breakdown, tool use, and reflection with a live timer.
- **Surgical Update**: Editing only a targeted section or paragraph of a note instead of rewriting the whole file.
- **Context Engine**: The subsystem that gathers `@mentions`, active drafts, open tabs, graph links, and persistent memory into the AI prompt.
- **Curtain Sidebar**: A sidebar pattern that clips stationary content cleanly during resize instead of squishing internal controls.
- **Plaintext Axiom**: The rule that every note stays a standard Markdown file on disk.
- **Theme-Synchronized PDF Pipeline**: Export rendering that injects active theme CSS tokens into an offscreen print window so PDFs match your chosen theme.
- **Batch Vault Synthesis**: Exporting multiple selected notes or whole folders into either a single combined document with a Table of Contents or separate files.
- **Elastic Central Physics**: Graph behavior where dragged peripheral nodes keep their positions while the focused central node eases back toward equilibrium.

---

## 8. Roadmap

### A. In-Document AI Workflows
- **One-Click Summaries & Flashcards**: Generate structured summaries, key points, and study cards from long research notes.
- **Diagram Extraction**: Extract sequence diagrams, entity charts, and roadmaps directly into Mermaid or Canvas.
- **Cross-Folder Task Rollup**: Gather scattered `- [ ]` tasks across project folders into one actionable view.

### B. Next-Generation Spatial Canvas
- **Two-Way Wikilink Cards**: Deeper bidirectional linking between canvas cards and workspace notes.
- **Nested Frames & Swimlanes**: Hierarchical containers for complex system diagrams and sprint boards.
- **Expanded Auto-Layout**: One-click orthogonal and radial layout options for large boards.

### C. Cross-Vault Federation
- **Multi-Vault Linking**: Search and link across separate local vaults (personal, work, client archives) from one window.
- **Associative Bridge Discovery**: Surface conceptual gaps and links between disconnected areas of your vault.

### D. On-Device Intelligence
- **Lightweight Local Workflows**: Tighter integration with small local models for air-gapped and low-RAM machines.
- **Fast Local Semantic Recall**: Low-memory on-device embeddings with high recall.

### E. Note History & Local Snapshots
- **Visual Diffing**: Side-by-side timeline comparisons showing how a note evolved over time.
- **Automatic Local Snapshots**: Lightweight recovery points without requiring manual git commits.
