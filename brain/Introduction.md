# Introduction

Lumina is a local-first workspace for notes, PDFs, diagrams, and research. Everything you write is stored directly on your computer as plain Markdown and `.canvas` files—no accounts required, no cloud lock-in, and full offline support.

## Core Workspace

### Markdown Editor
Write in plain Markdown with live formatting as you type:
- **Inline Formatting**: Bold, italic, strikethrough, `==highlights==`, inline code, math, and comments. Select any word or paragraph and type `*`, `=`, `~`, `` ` ``, quotes, or brackets to wrap it instead of replacing it.
- **Interactive Tables**: Edit cells directly with a floating formatting toolbar, column sorting, drag-and-drop reordering, and scroll-locked undo/redo.
- **Task Lists, Quotes & Callouts**: Checkable `- [ ]` tasks, collapsible blockquotes, callout boxes, Mermaid diagrams, and LaTeX math.
- **Image Albums, Lightbox & Mermaid Carousel**: Group consecutive images into one Instagram-style carousel with swipe, inline rename, album-wide align/resize, and `+ Add images`. Click any image for a borderless lightbox with pointer drag-to-reorder (even for separated images across paragraphs), or click any Mermaid diagram to browse every diagram in the note full-screen.
- **Note Properties & Covers**: Add structured fields (dates, tags, checkboxes, links, numbers) and optional cover banners at the top of any note.

### Connected Notes & Graph
Type `[[` anywhere to link one note to another. Open the **Knowledge Graph** (`Ctrl + G`) or **Local Graph** (`Alt + G`) to see how your notes connect and spot orphan pages.

### 3-Section File Explorer
Your sidebar cleanly separates **Notes** (`.md`), **Canvases** (`.canvas`), and **PDFs** (`.pdf`) into drag-resizable sections with hover `+` quick-create buttons, theme-aware Canvas previews, and section-aware drag-and-drop.

### Built-in PDF Reader & Search
Open PDFs directly in tabs beside your notes. Lumina indexes pages locally in the background so you can search across your PDFs or reference them in AI chat with page citations.

### Lumina Canvas Studio
Create `.canvas` files for flowcharts, architecture diagrams, mind maps, freehand art, and slide decks. Drag-to-place shapes, sticky notes, knowledge cards, stickers, and coloring pages; draw with expressive brushes (**Pen**, **Marker**, **Crayon**, **Magic** + Mirror symmetry); apply per-canvas Paper Tints; embed live canvases in notes via `![[diagram.canvas]]`; present Section Frames as slides; and export to PNG, SVG, Excalidraw, or multi-page landscape PDF.

### Lumina AI, Email Composer & Live Voice
- **Detached Side Dock**: Lumina AI lives in an always-available, draggable side frame (`Ctrl + Shift + \`) on the right or left edge—even in Zen Mode. Ask questions about your notes and PDFs using `@mentions`, summarize long documents, or generate editable `.canvas` diagrams.
- **AI Email Drafting & Gmail Send**: Ask Lumina to write an email to any contact. Lumina looks up saved addresses in Memory, renders a clean inline card, and opens an editable borderless compose modal so you can review and send formatted HTML emails through your signed-in Google account.
- **Voice Dictation & Live Voice**: Press `Shift + Alt + V` to dictate notes or prompts, or `Shift + Alt + L` for hands-free Real-Time Live Voice inline inside Lumina Chat (with Quiet-Listen and silent note-capture modes across all AI models).
- **Built-In Telegram Bot**: Connect your own `@BotFather` bot in **Settings → Bot** to manage notes, create `.canvas` diagrams, search and download local PC files, run tools across all AI providers, confirm destructive actions with inline buttons, and receive scheduled reminders or daily digests — with your token encrypted at rest.

### Focus, Shortcuts & Themes
- **Zen Mode** (`Ctrl + .`): Hides sidebars, tabs, title bar, and status bar in one step. Press `Ctrl + .` again to restore your layout.
- **Command Palette** (`Ctrl + P` for notes, `Ctrl + Shift + P` or `>` for commands and settings): Jump to any file, toggle settings, or run actions without touching the mouse.
- **Customizable Shortcuts**: Every shortcut—including Markdown formatting, headings, lists, and navigation—can be rebound in **Settings → Keyboard Shortcuts**.
- **Themes & Backups**: Choose from light, dark, and warm themes, export notes to PDF/Word/HTML, or back up your workspace to Google Drive.

## Quick Start

1. Press `Ctrl + N` to create a new note.
2. Press `Ctrl + P` to search notes, or `Ctrl + Shift + P` to search commands and settings.
3. Type `[[` to link to another note, or `/` to insert tables, callouts, and blocks.
4. Press `Shift + Alt + V` whenever you want to dictate instead of typing.
5. Open **Settings → Keyboard Shortcuts** (`Ctrl + ,`) to customize any keybinding.

## Next

- [Keyboard Shortcuts](shortcuts.md)
- [Prompt Engineering](how-to-ask-lumina.md)
- [Terminal](terminal.md)
- [Telegram Bot Integration](telegram-bot.md)
- [Markdown Syntax Reference](references/01-basic-syntax.md)
