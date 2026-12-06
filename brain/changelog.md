# Lumina v3.3.7 — Changelog

## New Features
- **Live Mermaid Preview While Editing**: Editing inside any ` ```mermaid ` fence now renders a blazing-fast, zero-shake live preview directly below the block (matching KaTeX UX), keeping the last valid diagram visible with a subtle status indicator while typing incomplete syntax.
- **Publication-Grade Transparent HD Mermaid Export**: Upgraded **Copy as Image** on Mermaid diagrams to export pure-transparent 3×–4× vector-native HD PNGs (no background card or border) with crisp inlined typography — ready to paste directly into theses, papers, and slides.
- **Automatic External Agent Markdown Normalization (MCP)**: Notes created or updated by external MCP agents (Claude, Cursor, OpenCode, etc.) via `lumina_create_note` / `lumina_update_note` are automatically normalized to Lumina's native format — preserving existing YAML frontmatter (`id`, `title`, `createdAt`, `tags`), stripping conflicting `%%{init: ...}%%` Mermaid theme overrides, and normalizing line endings and spacing.

## Improvements
- **High-Performance Multi-Mermaid & Code Block Rendering**: Added lazy offscreen Mermaid rendering (`IntersectionObserver` with `beforeprint` flush), replaced per-widget React roots with lightweight native DOM buttons in both Mermaid and Code Block headers, shared a single batched `ResizeObserver` across diagrams, added frame-yielding between queued renders, and capped the SVG cache with a 120-entry LRU.
- **Seamless Hover-Only Code & Mermaid Headers**: Removed the header divider border and matched header/body surfaces on both Mermaid and fenced code block wrappers — language labels and action buttons stay hidden at rest and fade in smoothly on hover.
- **Studio Mermaid Typography & Gantt Support**: Upgraded Mermaid to `theme: 'base'` with full-contrast titles, subgraphs, edge-line label pills, clean ER/Class table hairlines, and dedicated Gantt chart theming.
- **Flush Side Docks & Flexible Narrow Browser Resize**: Removed outer left/right window gaps on docked Lumina AI and Browser panels while keeping crisp `6px` Island UI gaps between Editor, Lumina, and Browser, and lowered the Browser dock minimum width to `220px` so small-screen layouts never snap back wider on release.

## Fixed
- **Sidebar Notes Turning Into PDFs on Scroll (Duplicate Key Bug)**: Deduplicated note paths and disambiguated colliding note IDs in `workspaceStore`, scoped `react-virtuoso` item keys by item type + path (`ExplorerVirtuosoList`), and included `snippet.type` in `SortableListItem` memoization — completely eliminating React duplicate-key recycling bugs when scrolling the Explorer.
- **Workspace Re-Add Not Indexing**: Moved the initial indexing guard inside the `setTimeout` callback in `MainLayout` so React StrictMode double-mount cleanup no longer cancels workspace indexing after removing and re-adding a workspace.
- **Blank Gantt Mermaid Diagrams**: Passed a sized offscreen scratch container for width-dependent Mermaid diagrams (`gantt`, `journey`, `timeline`) and switched `.mermaid-content` to full-width flex so Gantt charts never collapse to `0px` wide.
- **Mermaid Syntax Leaking Into Note Metadata**: Added `is_likely_yaml_block` and `is_likely_toml_block` validation in `lumina_core::scanner` so Markdown horizontal rules (`---`) in the note body are never mistaken for YAML frontmatter.
- **Editor Selection & Arrow Navigation Around Mermaid/Code Blocks**: Fixed multi-line selection jumping inside ` ```mermaid ` blocks, fixed `ArrowUp`/`ArrowDown` ejecting the cursor out of actively edited ` ```mermaid ` fences, fixed heading drag-selection freeze in `inlinePreview` and mid-drag widget rebuilds in `Quote`/`Callout`, and eliminated CSS margin collapse on Mermaid/Table block widgets.
- **Backdrop Sliders Dragging the ActivityBar Icon**: Stopped pointer/mouse event propagation inside `BackdropControls` so sliding Padding, Radius, Blur, and Dim never triggers ActivityBar icon dragging.
