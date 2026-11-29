# Tables & Task Lists

Tables and task lists provide structured formats for data presentation, checklists, and project roadmap tracking.

---

## Tables

Tables are created using pipes (`|`) for columns and hyphens (`-`) for separator rows.

```markdown
| Feature | Supported | Description |
|---------|:---------:|-------------|
| Wikilinks | Yes | Bidirectional cross-note links |
| Mermaid | Yes | Interactive diagram rendering |
| LaTeX Math | Yes | Inline and display KaTeX math |
| Tables | Yes | Live interactive table editor |
```

### Renders As:

| Feature | Supported | Description |
|---------|:---------:|-------------|
| Wikilinks | Yes | Bidirectional cross-note links |
| Mermaid | Yes | Interactive diagram rendering |
| LaTeX Math | Yes | Inline and display KaTeX math |
| Tables | Yes | Live interactive table editor |

---

## Column Alignment

Control alignment using colons (`:`) in the separator row:

- `:---` Left align
- `:---:` Center align
- `---:` Right align

```markdown
| Left Aligned | Center Aligned | Right Aligned |
|:-------------|:--------------:|--------------:|
| Items | Count | Price |
| Lumina Core | 1 | $0.00 |
| Cloud Sync | 3 | $12.50 |
```

---

## Formatting Inside Tables

You can format table cells with **bold**, *italic*, ~~strikethrough~~, ==highlight==, `inline code`, wikilinks, and external links:

```markdown
| Component | Status | Details |
|-----------|--------|---------|
| `useHighlight.ts` | ==Active== | Highlighting & inline comments |
| `useQuote.ts` | **Active** | Collapsible blockquotes |
| `useCallout.ts` | **Active** | Admonitions & Callout cards |
| [[Architecture]] | *Reviewed* | System overview |
```

### Smart Table Cell Editing in Lumina

- **Auto-Wrap Selection:** Double-click or select any text inside a table cell and press `` ` ``, `"`, `'`, `(`, `[`, `{`, `*`, `_`, `~`, or `=` to wrap the selection cleanly instead of replacing it (`=` wraps in `==highlight==`; pressing `*` twice upgrades `*word*` to `**word**`).
- **Floating Formatting Toolbar & Shortcuts:** Selecting text inside a cell reveals a theme-native floating bar (**Bold**, **Italic**, **Strikethrough**, **Highlight**, **Inline Code**). You can also press `Ctrl + B`, `Ctrl + I`, `Ctrl + Shift + H`, `Ctrl + E`, or `Ctrl + Shift + X` directly inside any cell.
- **Scroll-Safe Undo (`Ctrl + Z`):** Undoing or redoing edits inside a table keeps your scroll position and active cell locked in place without jumping to the top of the note.
- **Islands Table Menus:** Right-click any cell or use the table header controls (**Search**, **Table / Source** toggle, **More Options**, **Rename**) for quick row/column actions, sorting, CSV/JSON/Markdown copy, and export.

---

## Task Lists (Checklists)

Task lists allow interactive checking and unchecking:

```markdown
- [x] Complete modular hook extractions
- [x] Integrate Markdown Reference Guide into Documentation
- [ ] Implement table sorting
- [ ] Export note as PDF
  - [x] Generate print stylesheet
  - [ ] Add header/footer pagination
```

### Renders As:

- [x] Complete modular hook extractions
- [x] Integrate Markdown Reference Guide into Documentation
- [ ] Implement table sorting
- [ ] Export note as PDF
  - [x] Generate print stylesheet
  - [ ] Add header/footer pagination

### Smart Task Editing in Lumina

- **Toggle or convert (`Ctrl + Shift + X` / `⌘ + Shift + X`):** Toggles `- [ ]` ↔ `- [x]` on the current line or multi-line selection, and converts plain lines, bullets, or ordered items into tasks (preserving indentation and blockquote prefixes like `> - [ ]`).
- **Smart continuation & nested exit (`Enter`):** Pressing `Enter` on a task continues with a fresh unchecked `- [ ] `. Pressing `Enter` on an empty indented task outdents one level; pressing `Enter` on an empty root task exits the list cleanly.
- **Soft continuation (`Shift + Enter`):** Adds an aligned continuation line inside a task item without starting a new checkbox.
- **One-press clear (`Backspace`):** Pressing `Backspace` right after an empty `- [ ] ` outdents if nested or clears the entire checkbox marker in one keystroke.
