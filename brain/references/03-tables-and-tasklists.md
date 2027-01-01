# Tables & Task Lists

Tables and task lists let you organize structured data, comparisons, and checklists directly in plain Markdown.

---

## Tables

Build tables with pipes (`|`) for columns and hyphens (`-`) for the header separator row:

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

Set column alignment with colons (`:`) in the separator row:

- `:---` Left align
- `:---:` Center align
- `---:` Right align

```markdown
| Left Aligned | Center Aligned | Right Aligned |
|:-------------|:--------------:|--------------:|
| Items | Count | Price |
| Brinsharp Core | 1 | $0.00 |
| Cloud Sync | 3 | $12.50 |
```

---

## Formatting Inside Tables

Table cells support **bold**, *italic*, ~~strikethrough~~, ==highlight==, `inline code`, wikilinks, external links, inline images, and multi-line breaks (`<br>`):

```markdown
| Component | Status | Details |
|-----------|--------|---------|
| `useHighlight.ts` | ==Active== | Highlighting & inline comments |
| `useQuote.ts` | **Active** | Collapsible blockquotes |
| `useCallout.ts` | **Active** | Admonitions & Callout cards |
| [[Architecture]] | *Reviewed* | System overview |
```

### Interactive Table Editing in Brinsharp

- **Line Breaks in Cells (`Shift + Enter`)**: Press `Shift + Enter` inside any cell to insert a `<br>` line break without leaving the cell.
- **Auto-Wrap Selection**: Select text inside a cell and press `` ` ``, `"`, `'`, `(`, `[`, `{`, `*`, `_`, `~`, or `=` to wrap it instead of replacing it (`=` wraps in `==highlight==`; pressing `*` twice turns `*word*` into `**word**`).
- **Floating Formatting Toolbar & Shortcuts**: Selecting text inside a cell shows a compact formatting bar (**Bold**, **Italic**, **Strikethrough**, **Highlight**, **Inline Code**, **Link**). Clicking the Link icon opens a compact two-button menu (`Add` / `Remove`), and `Ctrl + Click` (`Cmd + Click` on macOS) opens links directly.
- **Inline Images**: Paste or drop images into cells, resize them smoothly within the column width, and click any table image to rename its caption in the lightbox.
- **Column Resizing & Freeze**: Drag column borders directly to resize, hover the table title to reveal the rename pencil, toggle **Table / Source** without layout shift, or open the table options menu to freeze the first column, sort, filter, or copy/export as CSV, JSON, or Markdown.
- **Scroll-Safe Undo (`Ctrl + Z`)**: Undoing or redoing edits keeps your scroll position and active cell in place instead of jumping to the top of the note.

---

## Task Lists (Checklists)

Create interactive checklists with `- [ ]` and `- [x]`:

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

### Smart Task Editing in Brinsharp

- **Toggle or convert (`Ctrl + Shift + X` / `Cmd + Shift + X`)**: Toggles `- [ ]` and `- [x]` on the current line or multi-line selection, and converts plain lines, bullets, or numbered items into tasks (keeping indentation and blockquote prefixes like `> - [ ]`).
- **Continuation & nested exit (`Enter`)**: Pressing `Enter` on a task starts a fresh `- [ ] `. Pressing `Enter` on an empty indented task outdents one level; pressing `Enter` on an empty root task exits the list.
- **Soft continuation (`Shift + Enter`)**: Adds an aligned continuation line inside a task item without starting a new checkbox.
- **One-press clear (`Backspace`)**: Pressing `Backspace` right after an empty `- [ ] ` outdents if nested or removes the checkbox marker in one press.
