# Introduction

Brinsharp is a local-first workspace for notes, PDFs, diagrams, and research. Everything you write is stored directly on your computer as plain Markdown and `.canvas` files. There is no account requirement, no cloud lock-in, and everything works offline.

## Core Workspace

### Markdown Editor
Write in plain Markdown with live formatting as you type:
- **Inline Formatting**: Bold, italic, strikethrough, `==highlights==`, inline code, math, and comments. Select any word or passage and type `*`, `=`, `~`, `` ` ``, quotes, or brackets to wrap it instead of replacing it.
- **Interactive Tables**: Edit cells directly with a floating formatting toolbar, column sorting, drag-and-drop reordering, `Shift + Enter` line breaks, inline images, compact link menus, and scroll-locked undo/redo.
- **Task Lists, Quotes & Callouts**: Checkable `- [ ]` tasks with custom checkboxes, collapsible blockquotes, callout boxes, Mermaid diagrams, and LaTeX math.
- **Image Albums, Lightbox & Mermaid Carousel**: Group consecutive images into a swipeable carousel or side-by-side column grid, rename captions inline, and drag to reorder. Click any image for a borderless lightbox, or click any Mermaid diagram to browse all diagrams in the note full-screen.
- **Note Properties & Covers**: Add structured fields (dates, tags, checkboxes, links, numbers) and optional cover banners at the top of any note.

### Connected Notes & Knowledge Graph
Type `[[` anywhere to link one note to another. Open the **Knowledge Graph** (`Ctrl + G`) or **Local Graph** (`Alt + G`) to see how your notes connect, trace shortest paths, and spot orphan pages in 2D or 3D.

### File Explorer
The sidebar splits your workspace into **Notes** (`.md`), **Canvas** (`.canvas`), **PDF** (`.pdf`), and **Images** tabs, with drag-to-reorder sorting, quick-create buttons, theme-aware Canvas previews, and drag-and-drop straight into the editor.

### Built-in PDF Reader & Search
Open PDFs in tabs right beside your notes. Brinsharp indexes pages locally in the background so you can search across PDFs or reference them in AI chat with page citations.

### Brinsharp Canvas Studio
Create `.canvas` files for flowcharts, architecture diagrams, mind maps, freehand sketches, and slide decks. Place shapes, sticky notes, knowledge cards, and stickers; draw with Pen, Marker, Crayon, or Magic brushes (with mirror symmetry); embed live canvases in notes via `![[diagram.canvas]]`; present Section Frames as slides; and export to PNG, SVG, Excalidraw, or multi-page landscape PDF.

### Brinsharp AI, Email Drafting & Live Voice
- **Side Dock**: Open Brinsharp AI (`Ctrl + Shift + \`) on the right or left edge, even in Zen Mode. Ask questions about your notes and PDFs using `@mentions`, summarize long documents, or generate editable `.canvas` diagrams.
- **Email Drafting & Gmail Send**: Ask Brinsharp to draft an email to any contact. It looks up saved addresses in Memory, renders an inline preview card, and opens an editable compose dialog so you can review and send formatted HTML emails through your signed-in Google account.
- **Voice Dictation & Live Voice**: Press `Shift + Alt + V` to dictate notes or prompts, or `Shift + Alt + L` for hands-free two-way Live Voice inside Brinsharp Chat (including Quiet-Listen and silent note-capture modes).
- **Built-In Telegram Bot**: Connect your own `@BotFather` bot in **Settings -> Bot** to manage notes, create `.canvas` diagrams, search local files, confirm destructive actions with inline buttons, and receive scheduled reminders or daily digests. Your bot token is encrypted at rest.

### Focus, Shortcuts, Themes & Languages
- **Zen Mode** (`Ctrl + .`): Hides sidebars, tabs, title bar, and status bar in one step. Press `Ctrl + .` again to restore your layout.
- **Command Palette** (`Ctrl + P` for notes, `Ctrl + Shift + P` or `>` for commands and settings): Jump to any file, toggle settings, or run actions from the keyboard.
- **Customizable Shortcuts**: Every shortcut (Markdown formatting, headings, lists, and navigation) can be rebound in **Settings -> Keyboard Shortcuts**.
- **Themes, Languages & Backups**: Choose from 18 built-in themes and 28 interface languages, export notes to PDF/Word/HTML, or back up your workspace to Google Drive.

## Quick Start

1. Press `Ctrl + N` to create a new note.
2. Press `Ctrl + P` to search notes, or `Ctrl + Shift + P` to search commands and settings.
3. Type `[[` to link to another note, or `/` to insert tables, callouts, and blocks.
4. Press `Shift + Alt + V` whenever you want to dictate instead of typing.
5. Open **Settings -> Keyboard Shortcuts** (`Ctrl + ,`) to customize any keybinding.

## Next

- [Installation](installation.md)
- [Keyboard Shortcuts](shortcuts.md)
- [Prompt Engineering](how-to-ask-lumina.md)
- [Smart PDFs & Canvas](pdf-and-ai-canvas.md)
- [Knowledge Graph](knowledge-graph.md)
- [Telegram Bot Integration](telegram-bot.md)
- [Markdown Syntax Reference](references/01-basic-syntax.md)
