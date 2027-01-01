# About Brinsharp: Purpose, Design & Roadmap

This guide explains what Brinsharp is built for, how its workspace is designed, what trade-offs to keep in mind, and where the app is headed next.

---

## 1. Overview & Vision

Brinsharp is a local-first knowledge workspace and AI-assisted thinking app designed for researchers, engineers, students, and writers.

It is built around three core commitments:

1. **You Own Your Data**: Every note, sketch, and diagram lives right on your computer as standard Markdown (`.md`) or portable Canvas (`.canvas`) files. There is no proprietary lock-in and no paywall around your own files.
2. **Offline Privacy**: Brinsharp works completely offline with no telemetry, analytics, or background tracking. When you choose to use AI, requests go only to the provider you select, or stay entirely on your own computer with local models.
3. **Calm, Fast Focus**: Writing, searching, exploring your knowledge graph, reading PDFs, and sketching on an infinite canvas all happen in one unified workspace.

---

## 2. Core Principles

### Plain Files You Can Trust
Your notes are never locked inside a hidden database. If you open your workspace folder in another editor, back it up to a drive, or track it with Git, you see ordinary Markdown files in normal folders. Changes made outside Brinsharp are picked up automatically.

### Connected Notes & Knowledge Graph
Ideas rarely live in isolation.
- **Two-Way Links**: Connecting notes with `[[Note Name]]` automatically builds backlinks so you can see every note that references an idea.
- **2D & 3D Knowledge Graph**: Explore your workspace visually using force-directed, cluster, radial, or timeline layouts to spot hubs, topic clusters, and unlinked notes.
- **Context-Aware AI**: When you ask a question, the assistant can consider the notes linked to your current page so its answers reflect your broader thinking.

### Spatial Thinking on an Infinite Canvas
Some ideas are easier to map visually than in a linear document.
- **Infinite 2D Board**: Combine text cards, notes, sticky notes, freehand sketches, and shapes on one smooth board.
- **Smart Connectors**: Arrows snap cleanly to edges and route around cards as you rearrange them.
- **Portable Boards**: Canvas boards live right beside your notes in your workspace folder.

### Flexible AI Support
AI in Brinsharp is designed as a thoughtful collaborator rather than an autopilot:
- **Cloud Providers**: Brinsharp AI, OpenAI, Anthropic Claude, OpenRouter, and Groq.
- **Local Models**: Run models privately on your own computer with Ollama.
- **Focused Modes**:
  - *Plan Mode*: Outlines, plans, and step-by-step breakdowns without changing your notes.
  - *Code Mode*: Technical help and scaffolding for programming tasks.
  - *Deep Mode*: Extended reasoning for complex, multi-step questions.
  - *Creative Mode*: Brainstorming and exploring new angles.

### Clean, Theme-Matched Exports
- **Theme-Matched PDFs**: Export a single note or a merged collection to PDF while keeping your chosen theme's fonts, colors, code highlighting, tables, callouts, and math equations.
- **Live Preview Before Saving**: Check how your PDF, Word document, HTML page, Markdown, or plain text export will look before saving it.
- **Batch Workspace Export**: Export multiple selected notes or an entire folder into a single document (with an automatic Table of Contents) or separate files.
- **Graph Export**: Save 2D knowledge graphs as crisp PNG or scalable SVG images.
- **Self-Contained Exports**: Images and Mermaid diagrams are embedded so your exported files open cleanly anywhere, even offline.

---

## 3. Workspace Layout

### Balanced Multi-Panel Workspace
The workspace is organized into clean, resizable panels:
- **Left Sidebar**: A 4-tab explorer (**Notes**, **Canvas**, **PDF**, **Images**) with folders and instant search.
- **Center Area**: Tabs for your Markdown editor, PDF reader, Knowledge Graph, and Canvas boards.
- **Right Inspector**: Note outline, metadata, and local connections.
- **AI Side Dock**: Dock the assistant on the left or right, collapse it to a slim rail, or open it even in Zen Mode. Includes Live Voice, workspace actions, and email drafting with your review before sending.

### Smart AI Context
When you ask a question, Brinsharp gathers relevant context in priority order:
1. **Explicit Mentions**: Notes, folders, or PDFs you tag with `@`.
2. **Active Note**: The note you are currently viewing or editing, including unsaved changes.
3. **Open Tabs**: Relevant context from your other open tabs.
4. **Linked Notes**: Backlinks and outgoing links connected to your current note.
5. **Saved Memory**: Your preferred tone, background, and facts you have asked the assistant to remember.

### Careful, Targeted Edits
When the assistant updates a note for you, it targets the specific section you asked to change instead of rewriting your entire document, keeping your formatting and other sections untouched.

### Collapsible Reasoning
When the assistant works through a complex question, its reasoning steps appear in a single collapsible block with a live timer so the final answer stays clean and easy to read.

### Multi-Language & Bidirectional Writing
Brinsharp supports 28 interface languages and full right-to-left (RTL) writing for Dari, Persian, Arabic, Urdu, and Hebrew alongside Latin and East Asian scripts, without ever altering or auto-translating your personal notes.

---

## 4. Good to Know

- **Very Large Files**: Extremely large text files (over ~2 MB) are skipped during deep semantic indexing to keep search fast and memory light. Splitting very large documents into smaller chapter notes gives the best search experience.
- **One Workspace per Window**: Each Brinsharp window works with one workspace folder at a time. You can organize separate areas as top-level folders inside your workspace or switch workspaces from the title bar.
- **Local Model Speed**: Running Ollama locally depends on your computer's memory and graphics hardware; larger models may take a few seconds to warm up on first use.

---

## 5. Glossary

- **Wikilink**: A link between notes written as `[[Note Name]]`.
- **Backlink**: An automatic reference showing which other notes link to the note you are currently reading.
- **Canvas**: An infinite visual board for arranging cards, sketches, notes, and connectors.
- **Zen Mode**: A distraction-free writing mode that hides sidebars and toolbars.
- **Command Palette**: A quick keyboard launcher (`Ctrl+K` / `Cmd+K`) to jump to notes or run any command.
- **Daily Digest**: An optional scheduled summary sent via the Telegram Bot listing recent updates and upcoming reminders.

---

## 6. Roadmap

### In-Document AI Workflows
- **One-Click Summaries & Study Cards**: Turn long research notes into structured summaries, key takeaways, and flashcards.
- **Diagram Extraction**: Turn written steps or relationships into Canvas boards or Mermaid diagrams automatically.
- **Cross-Folder Task Rollup**: Collect open `- [ ]` tasks across project folders into one actionable list.

### Next-Generation Spatial Canvas
- **Deeper Two-Way Note Cards**: Tighter linking between Canvas cards and workspace notes.
- **Nested Frames & Swimlanes**: Group complex diagrams and project boards into structured containers.
- **More Auto-Layout Options**: One-click clean layouts for large boards.

### Multi-Workspace Connections
- **Cross-Workspace Search & Links**: Search and connect ideas across separate personal, work, and archive workspaces.
- **Bridge Discovery**: Surface hidden connections between separate topics in your notes.

### Note History & Local Snapshots
- **Visual Comparison**: See how a note evolved over time side by side.
- **Automatic Local Snapshots**: Lightweight recovery points saved locally without manual setup.
