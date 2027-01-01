# Brinsharp: Your Personal Thinking Environment

Brinsharp is a local-first workspace built for writing, reading, diagramming, and thinking without cloud lock-in or noisy dashboards.

---

## 1. Our Philosophy

Most productivity software feels built for enterprise admins rather than people who just want to write and think. You end up fighting complex menus, opaque sync databases, and subscriptions that hold your own notes behind a login.

Brinsharp is built around three straightforward promises:

1. **You Own Your Words Forever**
   Every note you write is saved directly on your computer as a standard plain-text Markdown file (`.md`). There is no proprietary database lock-in. Years from now, every note you wrote will still open in any text editor on any machine.

2. **Your Privacy Stays Yours**
   Your notes, journals, and research stay on your computer. Brinsharp works completely offline with no telemetry or tracking. When you choose to use AI, requests only go to the provider you configure, or stay completely local via Ollama.

3. **Calm Focus**
   Finding notes, linking ideas, reading PDFs, dictating thoughts, and sketching diagrams all happen in one fast workspace without constant popups or clutter.

---

## 2. A Tour of Your Workspace

### Writing in Markdown
Writing in Brinsharp feels like a clean notebook with modern formatting when you need it:
- **Distraction-Free Editor**: Live formatting as you type, with no noisy toolbars getting in your way.
- **Task Checklists**: Create `- [ ]` to-do lists with custom Brinsharp checkboxes that scale cleanly with editor zoom.
- **Interactive Tables**: Edit cells directly, resize columns, sort, filter, add `Shift + Enter` line breaks, embed images, and manage links with a compact popover.
- **Callout Boxes**: Highlight notes, tips, warnings, or quotes with `[!NOTE]`, `[!TIP]`, and `[!IMPORTANT]` blocks.
- **Covers, Icons & Properties**: Add cover images, profile icons, structured properties (Status, Priority, Due Date, URL, Done, Author), and pinnable Note Actions (**Ask AI**, **Voice Dictation**, **Live Voice**, **Drive Push**, **Progress**, and **Local Graph**) arranged across 1 to 3 columns.

---

### Connected Notes & Knowledge Graph
Ideas rarely fit cleanly into a single folder tree.
- **Wikilinks**: Type `[[` anywhere in a note to link to another note.
- **Knowledge Graph (`Ctrl + G`)**: View your workspace as an interactive 2D or 3D network of notes, tags, and mentions. Trace shortest paths, isolate neighborhoods, inspect clusters, and turn unresolved links into real notes with one click.
- **External AI Agent Sync (MCP)**: Connect **Claude** (Desktop and Claude Code), **Antigravity**, or **Codex** directly to your local Brinsharp workspace over MCP, automatically tracking your active workspace without restarts.

---

### An AI Sidekick That Remembers Context
Brinsharp's AI panel (`Ctrl + Shift + \`) docks on the right or left edge of your window and stays available even in Zen Mode:
- **Persistent Memory**: Remembers your name, contacts, goals, writing style, and project details so you do not have to repeat background context every session.
- **Draft & Send Emails via Gmail**: Ask Brinsharp to draft an email to any contact. It looks up saved addresses in Memory, renders an inline preview card, and opens an editable compose modal (From, To, Subject, and HTML body) so you always review before sending through your connected Google account.
- **Workspace Indexing (`/index`)**: Query notes by tag, folder, or link with clickable results.
- **Diagnostics (`/doctor`)**: Run a quick health check on your workspace database, storage, and sync.
- **Inline Editing (`Ctrl + K`)**: Highlight any paragraph and ask the AI to expand, shorten, or tighten it right in place.

---

### Voice Dictation & Live Voice
When speaking is faster than typing, switch to voice:
- **Voice Dictation (`Shift + Alt + V`)**: Transcribe directly into your note or chat composer using either free offline local **Hex** (**Settings -> Voice**, installed inside Brinsharp with live progress) or automatic cloud fallback. Transcripts are cleaned up for grammar, punctuation, and accidental repeats before inserting.
- **Real-Time Live Voice (`Shift + Alt + L`)**: Start a hands-free two-way voice conversation inside Brinsharp Chat, or open the compact **Spotlight** wave (`Ctrl + Space`). Includes echo-cancelled barge-in (talk over Brinsharp to interrupt), smooth audio streaming, Quiet-Listen mode, and silent note-capture.

---

### Built-In PDF Reader
Keep your research in the same window as your notes:
- Open PDF books, papers, and guides in tabs right next to your Markdown files.
- Background local indexing makes pages searchable and citable in AI chat with `[p. X]` references.

---

### Infinite Canvas (`.canvas`)
When a linear page is not enough, switch to an open whiteboard:
- **Shapes & Cards**: Rectangles, cylinders, actors, clouds, callout bubbles, decision diamonds, sticky notes, and knowledge cards with live Markdown text.
- **Smart Connectors**: Lines that snap to shape ports and route around obstacles with orthogonal elbows, curves, or straight paths.
- **Drag-and-Drop**: Pull notes, PDFs, or images straight from the sidebar onto the board.
- **MiniMap & Marquee Selection**: Zoom from 10% to 500% with an overview radar, or drag a selection box to align and distribute cards in bulk.

---

### Google Drive Backup
Keep a personal backup without giving up local files:
- Click **Push** to upload your notes to your own Google Drive while preserving your exact folder structure.

---

### Themes, Languages & Customization
- **18 Built-In Themes (`Ctrl + T`)**: Light, dark, and warm themes (including Parchment, Cozy Slate, Catppuccin Mocha, Tokyo Night, Nord, Dracula, Gruvbox, Obsidian, Minimal Light, and Porcelain) with consistent layered surfaces.
- **28 Interface Languages**: Switch the UI language live from the Title Bar without ever altering your notes.
- **ActivityBar & Mail**: Quick access to Notes, Daily Notes, Knowledge Graph, Canvas, App Backdrop, Screen Recorder, and the draggable Brinsharp Mail window.
- **Quiet Status Bar**: Shows word count, reading time, and cursor position without clutter, plus a subtle Caps Lock indicator and non-blocking diagnostics popover.

---

## 3. How to Start

1. **Create a Note**: Press `Ctrl + N` or click **+** in the ActivityBar.
2. **Open Canvas**: Click the Canvas icon in the ActivityBar to start a visual board.
3. **Search Anything**: Press `Ctrl + Space` for Spotlight, or `Ctrl + P` for notes.
4. **Connect Two Notes**: Type `[[` and pick a note.
5. **Explore the Graph**: Press `Ctrl + G` to see how your notes connect.
6. **Open Brinsharp AI**: Press `Ctrl + Shift + \` to open the AI side dock.

---

## 4. Helpful Guides

- [[Introduction]] - Getting started with Brinsharp.
- [[shortcuts]] - Full keyboard shortcut reference.
- [Formatting Cheat Sheet](references/01-basic-syntax.md) - Markdown syntax guide.
